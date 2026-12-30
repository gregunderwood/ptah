// Places a step script's say, timelapse, start and stop steps on a recorded terminal session, by lining its type, wait and key steps up with what the recording printed.
// Usage, from ptah terminal:
//   terminal-marks.mjs place --session-dir <dir> --steps <steps file>     refuse a steps file the recording does not match
//   terminal-marks.mjs check-lines --steps <steps file> -- <command>...     refuse lines a plain command cannot take, before it runs
//   terminal-marks.mjs place-recorded --session-dir <dir> [--steps <steps file>] -- <command>...
//                                                                         place a plain command's lines, or a typed session's own steps, warning when they do not match

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { planTimelapse } from './pacing.mjs';
import {
  BEAT_BEFORE_TYPING_MILLISECONDS,
  ESCAPE_SEQUENCE,
} from './typed-session.mjs';
import {
  PAUSE_SECONDS_AT_MOST,
  SESSION_FILES,
  findTypedSession,
  formatSeconds,
  isOpeningWithCommand,
  roundToMilliseconds,
} from './terminal-session.mjs';
import { parseCommandLines, parseTypedSteps } from './typed-steps.mjs';

const MILLISECONDS_PER_SECOND = 1000;
// Marks printed in one burst leave a caption no time of its own, so the output after it waits this long: enough to see it, and a frame to hold while it is spoken.
export const CAPTION_SHOWN_MILLISECONDS_AT_LEAST = 1000;
// Event times are kept to the millisecond, so output may land a hair before the runner's pauses add up.
const TIMING_SLACK_SECONDS = 0.05;
// Readline draws a wrapped line as a space and a carriage return, which the typed text never holds.
const READLINE_WRAP = / \r(?![\r\n])/;
// When a typed line ends at the right margin, readline's Enter goes back up and draws its last character again, just before the new line.
const READLINE_REDRAW_AT_MARGIN =
  /\u001b\[A(?:\u001b\[\d*C)*\u001b\[K[^\r\n\u001b](?=\r\n)/;
const CARRIAGE_RETURN = /\r/;
const NOT_PRINTED = new RegExp(
  [
    READLINE_REDRAW_AT_MARGIN.source,
    ESCAPE_SEQUENCE.source,
    READLINE_WRAP.source,
    CARRIAGE_RETURN.source,
  ].join('|'),
  'g',
);
const LINES_NOT_PLACED_EXIT_CODE = 3;
const WORD_CHARACTER = /\w/;
const SHOWN_TEXT_CHARACTERS = 60;

// Enter's new line, as it is left once the carriage returns are dropped.
const ENTER_ECHO = '\n';

const STEP_PLACERS = {
  type: placeTypedText,
  'type-secret': placeSecret,
  wait: placeFoundText,
  timelapse: placeTimelapse,
  key: placeKey,
  pause: addPause,
  say: placeCaption,
  start: placeStart,
  stop: placeStop,
};

const MARK_STEPS = ['say', 'timelapse', 'start', 'stop'];

const USAGE = `Usage, from ptah terminal:
  terminal-marks.mjs place --session-dir <dir> --steps <steps file>
  terminal-marks.mjs check-lines --steps <steps file> -- <command>...
  terminal-marks.mjs place-recorded --session-dir <dir> [--steps <steps file>] -- <command>...`;

export function hasMarkSteps(steps) {
  return steps.some((step) => MARK_STEPS.includes(step.kind));
}

// The text the session printed, colour codes and line redrawing aside, with the output event each character came from.
export function readPrintedText(events) {
  const outputEvents = events.filter((event) => event.type === 'o');
  const raw = outputEvents.map((event) => event.text).join('');
  const rawPlaces = outputEvents.flatMap((event, eventIndex) =>
    Array.from({ length: event.text.length }, (unused, offset) => ({
      eventIndex,
      offset,
    })),
  );
  const printed = {
    text: '',
    eventIndexes: [],
    offsetsInEvent: [],
    outputEvents,
  };
  let copiedUpTo = 0;
  const copyUpTo = (end) => {
    printed.text += raw.slice(copiedUpTo, end);
    for (let position = copiedUpTo; position < end; position += 1) {
      printed.eventIndexes.push(rawPlaces[position].eventIndex);
      printed.offsetsInEvent.push(rawPlaces[position].offset);
    }
  };
  for (const match of raw.matchAll(NOT_PRINTED)) {
    copyUpTo(match.index);
    copiedUpTo = match.index + match[0].length;
  }
  copyUpTo(raw.length);
  return printed;
}

// Each step moves a cursor through the recording: a type to its echo, a wait to its text, a key to the first output after the pauses before it.
export function placeSteps(session, steps) {
  const printed = readPrintedText(session.events);
  const placing = {
    printed,
    cursor: findStart(session, printed),
    pausedSeconds: 0,
    captions: [],
    timelapses: [],
    cut: {},
    outputDelays: [],
    delayedMilliseconds: 0,
    previousCaptionSeenAt: null,
  };
  for (const step of steps) {
    STEP_PLACERS[step.kind]?.(step, placing);
  }
  const { captions, timelapses, outputDelays, cut } = placing;
  return {
    captions,
    timelapses,
    outputDelays,
    ...describeCut(cut, toMilliseconds(printed.outputEvents[0]?.seconds ?? 0)),
  };
}

// Marks at one moment, as when a command prints everything in one burst, leave nothing to show, so nothing is cut.
function describeCut(cut, firstPrintedMilliseconds) {
  if (Object.keys(cut).length === 0) return {};
  const { startMilliseconds = firstPrintedMilliseconds, stopMilliseconds } =
    cut;
  const isNothingBetween = stopMilliseconds <= startMilliseconds;
  return isNothingBetween ? { emptyCut: cut } : { cut };
}

// A plain command is shown above its output, and a word of it is not a mark in what it printed.
function findStart(session, printed) {
  const start = { textIndex: 0, eventIndex: -1, seconds: 0, line: null };
  if (!isOpeningWithCommand(session)) return start;
  const outputStartsAt = printed.eventIndexes.findIndex(
    (eventIndex) => eventIndex > 0,
  );
  return {
    ...start,
    textIndex: outputStartsAt === -1 ? printed.text.length : outputStartsAt,
    eventIndex: 0,
  };
}

function placeFoundText(step, placing) {
  const foundAt = findTextAfterCursor(step, step.text, placing);
  moveCursorPast(placing, foundAt + step.text.length, step.line);
}

// A typed line is its echo, printed once the runner started typing, starting a word and followed by the Enter's new line, so a short answer such as y is not found in the output before it.
function placeTypedText(step, placing) {
  const typingStartedSeconds = findActionSeconds(
    placing,
    BEAT_BEFORE_TYPING_MILLISECONDS / MILLISECONDS_PER_SECOND,
  );
  const foundAt = findTextAfterCursor(
    step,
    `${step.text}${ENTER_ECHO}`,
    placing,
    (candidate) =>
      isPrintedFrom(placing.printed, candidate, typingStartedSeconds) &&
      startsWord(placing.printed.text, candidate, step.text),
  );
  moveCursorPast(placing, foundAt + step.text.length, step.line);
}

function isPrintedFrom(printed, textIndex, seconds) {
  return (
    printed.outputEvents[printed.eventIndexes[textIndex]].seconds >=
    seconds - TIMING_SLACK_SECONDS
  );
}

function startsWord(text, textIndex, word) {
  return !(
    WORD_CHARACTER.test(word[0]) &&
    WORD_CHARACTER.test(text[textIndex - 1] ?? '')
  );
}

// When the runner acted: the step before it plus the pauses and beat since, as the recording cut them to PAUSE_SECONDS_AT_MOST.
function findActionSeconds(placing, beatSeconds = 0) {
  return (
    placing.cursor.seconds +
    Math.min(placing.pausedSeconds + beatSeconds, PAUSE_SECONDS_AT_MOST)
  );
}

function moveCursorPast(placing, textIndex, line) {
  const eventIndex = placing.printed.eventIndexes[textIndex - 1];
  placing.cursor = {
    textIndex,
    eventIndex,
    seconds: placing.printed.outputEvents[eventIndex].seconds,
    line,
  };
  placing.pausedSeconds = 0;
}

// The stretch runs from the first thing printed after the last key, such as the Enter's new line, until the text appears.
function placeTimelapse(step, placing) {
  const firstOutputMilliseconds = toDelayedMilliseconds(
    findFirstOutputAfterCursor(placing),
    placing,
  );
  const fromMilliseconds = Math.max(
    firstOutputMilliseconds,
    placing.captions.at(-1)?.fromMilliseconds ?? 0,
  );
  placeFoundText(step, placing);
  const foundMilliseconds = toDelayedMilliseconds(
    placing.cursor.seconds,
    placing,
  );
  const realMilliseconds = foundMilliseconds - fromMilliseconds;
  const timelapse = planTimelapse(realMilliseconds);
  if (!timelapse) return;
  placing.timelapses.push({
    fromMilliseconds,
    toMilliseconds: foundMilliseconds,
    speed: timelapse.speed,
    label: timelapse.label,
    line: step.line,
  });
}

// A key prints nothing to find, so it is placed when it was pressed, and what follows is searched from the first output after that.
function placeKey(step, placing) {
  const pressedSeconds = findActionSeconds(placing);
  moveCursorToOutputFrom(placing, pressedSeconds, step.line);
  placing.cursor.seconds = pressedSeconds;
}

// A secret is not echoed, so it is placed at the first output once the runner typed it, which is its Enter's new line.
function placeSecret(step, placing) {
  moveCursorToOutputFrom(
    placing,
    findActionSeconds(
      placing,
      BEAT_BEFORE_TYPING_MILLISECONDS / MILLISECONDS_PER_SECOND,
    ),
    step.line,
  );
}

function moveCursorToOutputFrom(placing, seconds, line) {
  const { printed, cursor } = placing;
  const eventIndex = printed.outputEvents.findIndex(
    (event, index) =>
      index > cursor.eventIndex &&
      event.seconds >= seconds - TIMING_SLACK_SECONDS,
  );
  placing.pausedSeconds = 0;
  if (eventIndex === -1) {
    placing.cursor = { ...cursor, seconds, line };
    return;
  }
  const firstCharacter = printed.eventIndexes.findIndex(
    (characterEvent) => characterEvent >= eventIndex,
  );
  placing.cursor = {
    textIndex: Math.max(
      cursor.textIndex,
      firstCharacter === -1 ? printed.text.length : firstCharacter,
    ),
    eventIndex: eventIndex - 1,
    seconds: printed.outputEvents[eventIndex].seconds,
    line,
  };
}

function addPause(step, placing) {
  placing.pausedSeconds += step.seconds;
}

function placeStart(step, placing) {
  placing.cut.startMilliseconds = toDelayedMilliseconds(
    findMarkSeconds(placing),
    placing,
  );
  placing.cut.startLine = step.line;
}

function placeStop(step, placing) {
  placing.cut.stopMilliseconds = toDelayedMilliseconds(
    findMarkSeconds(placing),
    placing,
  );
  placing.cut.stopLine = step.line;
}

function findMarkSeconds(placing) {
  return Math.max(
    findActionSeconds(placing),
    placing.printed.outputEvents[0]?.seconds ?? 0,
  );
}

function placeCaption(step, placing) {
  const seconds = findMarkSeconds(placing);
  delayOutputForPreviousCaption(
    toDelayedMilliseconds(seconds, placing),
    placing,
  );
  placing.captions.push({
    fromMilliseconds: toDelayedMilliseconds(seconds, placing),
    text: step.text,
    line: step.line,
  });
  placing.previousCaptionSeenAt = Math.max(placing.cursor.textIndex - 1, 0);
}

function delayOutputForPreviousCaption(nextCaptionMilliseconds, placing) {
  const previousCaption = placing.captions.at(-1);
  if (!previousCaption) return;
  const milliseconds =
    previousCaption.fromMilliseconds +
    CAPTION_SHOWN_MILLISECONDS_AT_LEAST -
    nextCaptionMilliseconds;
  if (milliseconds <= 0) return;
  placing.outputDelays.push({
    ...findEndOfPreviousCaptionLine(placing),
    milliseconds,
  });
  placing.delayedMilliseconds += milliseconds;
}

// The rest of the line a mark is on belongs with it, even when written in pieces, so a caption never shows half a line.
function findEndOfPreviousCaptionLine(placing) {
  const { printed, cursor, previousCaptionSeenAt } = placing;
  const lineEndsAt = printed.text.indexOf('\n', previousCaptionSeenAt);
  const isWholeBeforeNextMark =
    lineEndsAt !== -1 && lineEndsAt < cursor.textIndex;
  if (!isWholeBeforeNextMark) return findEndOfWrite(placing);
  return {
    eventIndex: printed.eventIndexes[lineEndsAt],
    offset: printed.offsetsInEvent[lineEndsAt] + 1,
  };
}

// Two marks on one line: it is cut only where one write ended, or at its own end.
function findEndOfWrite({ printed, previousCaptionSeenAt }) {
  const eventIndex = printed.eventIndexes[previousCaptionSeenAt] ?? 0;
  const eventText = printed.outputEvents[eventIndex]?.text ?? '';
  const lineEndsAt = eventText.indexOf(
    '\n',
    printed.offsetsInEvent[previousCaptionSeenAt] ?? 0,
  );
  return {
    eventIndex,
    offset: lineEndsAt === -1 ? eventText.length : lineEndsAt + 1,
  };
}

function toDelayedMilliseconds(seconds, { delayedMilliseconds }) {
  return toMilliseconds(seconds) + delayedMilliseconds;
}

// The session as it is shown: what was printed after a crowded caption's own line comes later, an event split where one write held both.
export function delayOutput(events, outputDelays = []) {
  let outputIndex = -1;
  let delayedMilliseconds = 0;
  const delayed = (event, text) => ({
    ...event,
    seconds: roundToMilliseconds(
      event.seconds + delayedMilliseconds / MILLISECONDS_PER_SECOND,
    ),
    text,
  });
  return events.flatMap((event) => {
    if (event.type !== 'o') return [delayed(event, event.text)];
    outputIndex += 1;
    const pieces = [];
    let shownUpTo = 0;
    for (const delay of outputDelays) {
      if (delay.eventIndex !== outputIndex) continue;
      pieces.push(delayed(event, event.text.slice(shownUpTo, delay.offset)));
      shownUpTo = delay.offset;
      delayedMilliseconds += delay.milliseconds;
    }
    pieces.push(delayed(event, event.text.slice(shownUpTo)));
    return pieces.filter((piece) => piece.text !== '');
  });
}

function findTextAfterCursor(step, text, placing, isAcceptable = () => true) {
  const { printed, cursor } = placing;
  let foundAt = printed.text.indexOf(text, cursor.textIndex);
  while (foundAt !== -1 && !isAcceptable(foundAt)) {
    foundAt = printed.text.indexOf(text, foundAt + 1);
  }
  if (foundAt === -1) {
    throw new Error(
      `line ${step.line}: ${step.kind} "${step.text}" is not in the recording ${describeCursor(cursor)}, so the steps do not match it`,
    );
  }
  return foundAt;
}

function findFirstOutputAfterCursor({ printed, cursor }) {
  return printed.outputEvents[cursor.eventIndex + 1]?.seconds ?? cursor.seconds;
}

function describeCursor(cursor) {
  if (cursor.line === null) return 'from its start';
  return `after line ${cursor.line}, seen at ${formatSeconds(cursor.seconds)}`;
}

function toMilliseconds(seconds) {
  return Math.max(0, Math.round(seconds * MILLISECONDS_PER_SECOND));
}

// What was placed where, in the order of the steps, naming a timelapse too short to squeeze.
export function describeMarks(marks, steps) {
  const squeezedLines = new Set(
    marks.timelapses.map((timelapse) => timelapse.line),
  );
  const unsqueezed = steps
    .filter(
      (step) => step.kind === 'timelapse' && !squeezedLines.has(step.line),
    )
    .map((step) => ({
      line: step.line,
      description: 'timelapse too short to squeeze, played as recorded',
    }));
  return [
    ...marks.captions.map((caption) => ({
      line: caption.line,
      description: `say at ${formatMilliseconds(caption.fromMilliseconds)}  ${shortenText(caption.text)}${isCutAway(caption, marks) ? ', cut away, so never seen or heard' : ''}`,
    })),
    ...marks.timelapses.map((timelapse) => ({
      line: timelapse.line,
      description: `timelapse from ${formatMilliseconds(timelapse.fromMilliseconds)} to ${formatMilliseconds(timelapse.toMilliseconds)}, squeezed with "${timelapse.label}"`,
    })),
    ...unsqueezed,
    ...describeCutMarks(marks.cut),
    ...describeEmptyCut(marks.emptyCut),
  ]
    .sort((first, second) => first.line - second.line)
    .map((mark) => `  line ${mark.line}: ${mark.description}`);
}

// A line is seen from the start only when no later one had replaced it by then.
function isCutAway(caption, { captions, cut = {} }) {
  const { startMilliseconds = 0, stopMilliseconds = Infinity } = cut;
  if (caption.fromMilliseconds >= stopMilliseconds) return true;
  const nextCaption = captions[captions.indexOf(caption) + 1];
  return (
    nextCaption !== undefined &&
    nextCaption.fromMilliseconds <= startMilliseconds
  );
}

function describeCutMarks({
  startMilliseconds,
  startLine,
  stopMilliseconds,
  stopLine,
} = {}) {
  return [
    ...(startLine === undefined
      ? []
      : [
          {
            line: startLine,
            description: `the video starts at ${formatMilliseconds(startMilliseconds)}`,
          },
        ]),
    ...(stopLine === undefined
      ? []
      : [
          {
            line: stopLine,
            description: `the video stops at ${formatMilliseconds(stopMilliseconds)}`,
          },
        ]),
  ];
}

function describeEmptyCut(emptyCut) {
  if (!emptyCut) return [];
  const { stopMilliseconds, startLine, stopLine } = emptyCut;
  const videoStart =
    startLine === undefined
      ? 'the recording starts'
      : `line ${startLine} starts it`;
  return [
    {
      line: stopLine,
      description: `warning: the video would stop at ${formatMilliseconds(stopMilliseconds)}, the moment ${videoStart}, so nothing is cut and the whole recording is shown`,
    },
  ];
}

function formatMilliseconds(milliseconds) {
  return formatSeconds(milliseconds / MILLISECONDS_PER_SECOND);
}

function shortenText(text) {
  if ([...text].length <= SHOWN_TEXT_CHARACTERS) return `“${text}”`;
  return `“${[...text].slice(0, SHOWN_TEXT_CHARACTERS - 1).join('')}…”`;
}

function readSession(sessionDir) {
  return JSON.parse(readFileSync(join(sessionDir, SESSION_FILES.data), 'utf8'));
}

function writeSession(sessionDir, session) {
  writeFileSync(
    join(sessionDir, SESSION_FILES.data),
    `${JSON.stringify(session, null, 2)}\n`,
  );
}

function markSession(sessionDir, steps) {
  const session = readSession(sessionDir);
  const marks = placeSteps(session, steps);
  writeSession(sessionDir, { ...session, marks });
  const described = describeMarks(marks, steps);
  console.log(
    described.length > 0
      ? described.join('\n')
      : '  no say, timelapse, start or stop steps: the recording plays plain',
  );
}

// A steps file that marks nothing still has to match, and leaves the recording plain.
function placeStepsFile(options) {
  const { steps } = parseTypedSteps(readFileSync(options.steps, 'utf8'));
  markSession(options['session-dir'], steps);
}

// The session already ran, so steps that no longer line up leave the recording as it is, to be placed again with --replace-steps.
function placeRecordedSteps(options, commandWords) {
  const stepsFile =
    options.steps ?? findTypedSession(commandWords)?.stepsFile ?? null;
  if (stepsFile === null) return;
  try {
    const { steps } = parseTypedSteps(readFileSync(stepsFile, 'utf8'));
    if (hasMarkSteps(steps)) markSession(options['session-dir'], steps);
  } catch (error) {
    console.error(
      `terminal: the captions and timelapses were not placed: ${error.message}. The recording is kept without them, so its video is silent; fix the steps, trying them on a --local recording with --replace-steps.`,
    );
    process.exitCode = LINES_NOT_PLACED_EXIT_CODE;
  }
}

// Read before the command runs, so a long recording is not made only to find its lines cannot be used.
function checkLines(options, commandWords) {
  if (findTypedSession(commandWords)) {
    throw new Error(
      "a typed session's lines are the say steps of its own steps file, so it takes no others",
    );
  }
  parseCommandLines(readFileSync(options.steps, 'utf8'));
}

const COMMANDS = {
  'check-lines': checkLines,
  place: placeStepsFile,
  'place-recorded': placeRecordedSteps,
};

function main() {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      'session-dir': { type: 'string' },
      steps: { type: 'string' },
    },
    allowPositionals: true,
  });
  const [commandName, ...commandWords] = positionals;
  const command = COMMANDS[commandName];
  if (!command || !(values['session-dir'] || values.steps))
    throw new Error(USAGE);
  command(values, commandWords);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  try {
    main();
  } catch (error) {
    console.error(`terminal: ${error.message}`);
    process.exit(1);
  }
}
