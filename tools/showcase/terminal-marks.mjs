// Places a step script's say and timelapse steps on a recorded terminal session, by lining its type, wait and key steps up with what the recording printed.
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
} from './terminal-session.mjs';
import { parseCommandLines, parseTypedSteps } from './typed-steps.mjs';

const MILLISECONDS_PER_SECOND = 1000;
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
};

const USAGE = `Usage, from ptah terminal:
  terminal-marks.mjs place --session-dir <dir> --steps <steps file>
  terminal-marks.mjs check-lines --steps <steps file> -- <command>...
  terminal-marks.mjs place-recorded --session-dir <dir> [--steps <steps file>] -- <command>...`;

export function hasMarkSteps(steps) {
  return steps.some((step) => step.kind === 'say' || step.kind === 'timelapse');
}

// The text the session printed, colour codes and line redrawing aside, with the output event each character came from.
export function readPrintedText(events) {
  const outputEvents = events.filter((event) => event.type === 'o');
  const raw = outputEvents.map((event) => event.text).join('');
  const rawEventIndexes = outputEvents.flatMap((event, eventIndex) =>
    new Array(event.text.length).fill(eventIndex),
  );
  const printed = { text: '', eventIndexes: [], outputEvents };
  let copiedUpTo = 0;
  const copyUpTo = (end) => {
    printed.text += raw.slice(copiedUpTo, end);
    for (let position = copiedUpTo; position < end; position += 1) {
      printed.eventIndexes.push(rawEventIndexes[position]);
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
  };
  for (const step of steps) {
    STEP_PLACERS[step.kind]?.(step, placing);
  }
  return { captions: placing.captions, timelapses: placing.timelapses };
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
  const fromSeconds = findFirstOutputAfterCursor(placing);
  placeFoundText(step, placing);
  const realMilliseconds = toMilliseconds(placing.cursor.seconds - fromSeconds);
  const timelapse = planTimelapse(realMilliseconds);
  if (!timelapse) return;
  placing.timelapses.push({
    fromMilliseconds: toMilliseconds(fromSeconds),
    toMilliseconds: toMilliseconds(placing.cursor.seconds),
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

function placeCaption(step, placing) {
  const seconds =
    placing.cursor.seconds +
    Math.min(placing.pausedSeconds, PAUSE_SECONDS_AT_MOST);
  placing.captions.push({
    fromMilliseconds: toMilliseconds(seconds),
    text: step.text,
    line: step.line,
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
      description: `say at ${formatMilliseconds(caption.fromMilliseconds)}  ${shortenText(caption.text)}`,
    })),
    ...marks.timelapses.map((timelapse) => ({
      line: timelapse.line,
      description: `timelapse from ${formatMilliseconds(timelapse.fromMilliseconds)} to ${formatMilliseconds(timelapse.toMilliseconds)}, squeezed with "${timelapse.label}"`,
    })),
    ...unsqueezed,
  ]
    .sort((first, second) => first.line - second.line)
    .map((mark) => `  line ${mark.line}: ${mark.description}`);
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
      : '  no say or timelapse steps: the recording plays plain',
  );
}

// A steps file with no say or timelapse steps still has to match, and leaves the recording plain.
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
      `terminal: the captions and timelapses were not placed: ${error.message}. The recording is kept without them; fix the steps, trying them on a --local recording with --replace-steps.`,
    );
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
