// Turns a command recorded by script(1) into a masked asciicast, its transcript, the Terminal comment and the manifest item, for ptah terminal.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  BEARER_OR_JWT,
  COMMENT_LENGTH_AT_MOST,
  CREDENTIALS_IN_URL,
  REDACTED,
  isSecretLookingName,
} from './api-examples.mjs';
import { readCapturePlan, selectEvidence } from './capture-plan.mjs';
import { capitalize } from './markdown-text.mjs';
import { SPOKEN_CAPTIONS_FILE, SPOKEN_VIDEO_NOTE } from './spoken-captions.mjs';
import { TerminalScreen } from './terminal-screen.mjs';
import {
  ASSIGNMENT_INSIDE_WORD,
  RECORDER_VARIABLES,
  describeHostRefusals,
  describeMaskedVariableDigests,
  describeTypedScriptRefusals,
  listWithDigests,
  parseMaskedVariableDigests,
} from './recording-rules.mjs';
import { parseTypedSteps } from './typed-steps.mjs';
import {
  listRemoteDevBoxes,
  loadProjectConfig,
} from '../config/project-config.mjs';

export const TERMINAL_KIND = 'terminal';
export const TERMINAL_MARKER_PREFIX = '<!-- showcase-terminal:';
export const TERMINAL_SIZE = { columns: 100, rows: 28 };
export const TERMINAL_TYPE = 'xterm-256color';
export const PAUSE_SECONDS_AT_MOST = 2;
export const PROMPT_SECONDS = 1;
export const SHORTEST_MASKABLE_VALUE = 4;
export const SESSION_FILES = {
  cast: 'terminal.cast',
  data: 'terminal.json',
  mp4: 'terminal.mp4',
  whole: 'terminal.whole.mp4',
  gif: 'terminal.gif',
  poster: 'terminal.png',
  player: 'index.html',
  playerData: 'videos.json',
};

const ASCIICAST_VERSION = 2;
const MILLISECONDS_PER_SECOND = 1000;
const PROMPT = '\u001b[1;32m$\u001b[0m ';
const LINE_END = '\r\n';
const LINE_END_AS_PRINTED = /\r?\n/g;
const GIF_WIDTH = 800;
const TRANSCRIPT_LINES_IN_COMMENT = 200;
// Leaves room under GitHub's limit for the rest of the comment.
const TRANSCRIPT_CHARACTERS_IN_COMMENT = COMMENT_LENGTH_AT_MOST - 5_000;
const TIMING_ENTRY = /^([IO]) (\d+(?:\.\d+)?) (\d+)$/;
const EXIT_CODE_ENTRY = /^H \S+ EXIT_CODE (-?\d+)$/;
const SHELL_SAFE_WORD = /^[\w@%+=:,./-]+$/;
const SHELL_SAFE_STAND_IN = 'x';
const ASSIGNMENT_WORD = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/;
const ENV_COMMAND = 'env';
const ENV_OPTION = /^-/;
const SPLIT_STRING_OPTION = /^(?:-[A-Za-z0-9]*S|--split-string)/;
const ENV_OPTIONS_TAKING_A_WORD = new Set(['-u', '--unset', '-C', '--chdir']);
const BACKTICK_RUN = /`+/g;
const SHORTEST_FENCE = 3;
const STREAM_TYPES = { O: 'o', I: 'i' };
const TYPED_SESSION_RUNNER = /(?:^|\/)typed-session(?:\.mjs)?$/;
// Each pattern masks only its secret part, so a URL keeps its user and host as the API examples do.
const CREDENTIAL_PATTERNS = [
  {
    description: 'a bearer token or JWT',
    pattern: BEARER_OR_JWT,
    findSecret: (match) => ({ start: 0, end: match[0].length }),
  },
  {
    description: 'a password in a URL',
    pattern: CREDENTIALS_IN_URL,
    findSecret: (match) => ({
      start: match[1].length,
      end: match[0].length - '@'.length,
    }),
  },
];

const USAGE = `Usage, from ptah terminal:
  terminal-session.mjs check [--local] -- <command>...
  terminal-session.mjs masked-variables -- <command>...
  terminal-session.mjs plan-item (--pull-request <pr> | --plan <file>) --id <id> --out <item.json> --steps-out <steps file>
  terminal-session.mjs convert --timing <file> --io <file> --id <id> --out-dir <dir> -- <command>...
  terminal-session.mjs report --item <item.json> --out-dir <dir> --pull-request <pr> --commit <sha> --media-url <url>`;

export function formatCommandLine(commandWords) {
  return commandWords.map(quoteForShell).join(' ');
}

function quoteForShell(word) {
  if (isShellSafe(word)) return word;
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

// The mask stands in for a value, so it never by itself makes a word need quoting.
function isShellSafe(word) {
  return SHELL_SAFE_WORD.test(word.replaceAll(REDACTED, SHELL_SAFE_STAND_IN));
}

// Each word is masked before it is quoted, since quoting rewrites an apostrophe in the value it would have to match.
export function formatMaskedCommandLine(commandWords, secretVariables) {
  const maskedWords = commandWords.map((word) =>
    maskSecrets([word], secretVariables),
  );
  return {
    commandLine: formatCommandLine(
      maskedWords.map((maskedWord) => maskedWord.texts[0]),
    ),
    maskedVariables: listUnique(
      maskedWords.flatMap((maskedWord) => maskedWord.maskedVariables),
    ),
    maskedPatterns: listUnique(
      maskedWords.flatMap((maskedWord) => maskedWord.maskedPatterns),
    ),
  };
}

// The environment's secret-looking variables, plus any NAME=value the command line itself sets.
export function findSecretVariables(environment, commandWords = []) {
  const fromEnvironment = Object.entries(environment).map(([name, value]) => ({
    name,
    value,
  }));
  const { assignments } = splitLeadingAssignments(commandWords);
  return [...fromEnvironment, ...assignments].filter(
    (variable) => variable.value !== '' && isSecretLookingName(variable.name),
  );
}

// env sets variables only from the NAME=value words before the command; one inside a script is the script's own text.
export function splitLeadingAssignments(commandWords) {
  const runsThroughEnv = commandWords[0] === ENV_COMMAND;
  const assignments = [];
  let index = runsThroughEnv ? 1 : 0;
  while (index < commandWords.length) {
    const word = commandWords[index];
    const assignment = ASSIGNMENT_WORD.exec(word);
    if (assignment) {
      assignments.push({ name: assignment[1], value: assignment[2] });
      index += 1;
    } else if (runsThroughEnv && ENV_OPTION.test(word)) {
      index += ENV_OPTIONS_TAKING_A_WORD.has(word) ? 2 : 1;
    } else {
      break;
    }
  }
  return { assignments, commandAfterThem: commandWords.slice(index) };
}

// A value typed inside a script is printed under no name the masking knows, so it would be recorded in clear.
export function findCredentialsTypedInCommand(commandWords) {
  const { commandAfterThem } = splitLeadingAssignments(commandWords);
  const names = commandAfterThem.flatMap((word) =>
    [...word.matchAll(ASSIGNMENT_INSIDE_WORD)].map((match) => match[1]),
  );
  return listUnique(names.filter(isSecretLookingName));
}

// A value this short would mask ordinary words, so the run is refused instead of recording it.
export function findUnmaskableVariables(secretVariables) {
  return secretVariables.filter(
    (variable) => variable.value.length < SHORTEST_MASKABLE_VALUE,
  );
}

// The adapter names the real hosts and the dev boxes; a typed session's steps file is read here, so the host it opens on and the text it types are held to the same rules as a command.
export function describeRefusals(
  environment,
  commandWords,
  {
    refusedHosts = [],
    devBoxes = [],
    isLocal = false,
    readStepsFile = readUtf8,
  } = {},
) {
  const hostRules = { refusedHosts, devBoxes, isLocal };
  const typedSession = findTypedSession(commandWords);
  const typedSessionRefusals = typedSession
    ? describeTypedSessionRefusals(typedSession, {
        ...hostRules,
        ...describeSessionEnvironment(environment, commandWords),
        readStepsFile,
      })
    : [];
  return [
    ...describeHostRefusals(
      typedSession ? typedSession.wordsAroundIt : commandWords,
      hostRules,
    ),
    ...describeCredentialsTypedInCommand(commandWords),
    ...describeUnmaskableVariables(environment, commandWords),
    ...describeRecorderVariablesSet(commandWords),
    ...describeEnvSplitString(commandWords),
    ...typedSessionRefusals,
  ];
}

function describeCredentialsTypedInCommand(commandWords) {
  const typedInCommand = findCredentialsTypedInCommand(commandWords);
  if (typedInCommand.length === 0) return [];
  return [
    `${typedInCommand.join(', ')} is set inside the command, where its value cannot be masked. Pass it as env NAME=value before the command, or through the environment.`,
  ];
}

function describeUnmaskableVariables(environment, commandWords) {
  const unmaskable = findUnmaskableVariables(
    findSecretVariables(environment, commandWords),
  );
  if (unmaskable.length === 0) return [];
  return [
    `${unmaskable.map((variable) => variable.name).join(', ')} looks like a credential but is shorter than ${SHORTEST_MASKABLE_VALUE} characters, too short to mask. Unset it for the recording.`,
  ];
}

function describeRecorderVariablesSet(commandWords) {
  const variablesSet = RECORDER_VARIABLES.filter((variable) =>
    commandWords.some((word) => word.includes(variable)),
  );
  if (variablesSet.length === 0) return [];
  return [
    `the command sets ${variablesSet.join(', ')}, which only ptah terminal sets.`,
  ];
}

// env -S builds variables from text the check cannot read, so it counts as a wrapper the recording refuses rather than trusts.
function describeEnvSplitString(commandWords) {
  if (!isSplittingStringWithEnv(commandWords)) return [];
  return [
    'the command runs env -S, which sets variables the check cannot see. Give each as NAME=value before the command instead.',
  ];
}

function isSplittingStringWithEnv(commandWords) {
  return commandWords.some(
    (word, position) =>
      basename(word) === ENV_COMMAND &&
      listOptionsAfter(commandWords, position).some(isSplitStringOption),
  );
}

function listOptionsAfter(commandWords, position) {
  const options = [];
  let index = position + 1;
  while (index < commandWords.length && ENV_OPTION.test(commandWords[index])) {
    options.push(commandWords[index]);
    index += ENV_OPTIONS_TAKING_A_WORD.has(commandWords[index]) ? 2 : 1;
  }
  return options;
}

function isSplitStringOption(word) {
  return SPLIT_STRING_OPTION.test(word);
}

// What the typed session will see: ptah terminal's environment with the command's leading NAME=value words, and the variables it will mask.
function describeSessionEnvironment(environment, commandWords) {
  const { assignments } = splitLeadingAssignments(commandWords);
  return {
    environment: {
      ...environment,
      ...Object.fromEntries(
        assignments.map((assignment) => [assignment.name, assignment.value]),
      ),
    },
    maskedVariables: parseMaskedVariableDigests(
      describeMaskedVariableDigests(
        findSecretVariables(environment, commandWords),
      ),
    ),
  };
}

// The steps file is left out of the words checked for hosts, so it may be named after the dev box it opens on.
export function findTypedSession(commandWords) {
  const runnerPosition = commandWords.findIndex((word) =>
    TYPED_SESSION_RUNNER.test(word),
  );
  if (runnerPosition === -1) return null;
  const stepsPosition = runnerPosition + 1;
  return {
    stepsFile: commandWords[stepsPosition],
    wordsAroundIt: commandWords.filter(
      (word, position) => position !== stepsPosition,
    ),
  };
}

function describeTypedSessionRefusals(
  typedSession,
  { readStepsFile, ...rules },
) {
  if (!typedSession.stepsFile) {
    return ['the typed session names no steps file.'];
  }
  let stepsText;
  try {
    stepsText = readStepsFile(typedSession.stepsFile);
  } catch (error) {
    return [
      `cannot read the steps file ${typedSession.stepsFile} (${error.code ?? error.message}).`,
    ];
  }
  return describeTypedScriptRefusals(parseTypedSteps(stepsText), rules);
}

function readUtf8(file) {
  return readFileSync(file, 'utf8');
}

// script(1)'s advanced timing log gives each chunk's delay since the one before and its length in bytes of the I/O log.
export function readScriptRecording(timingLog, ioLog) {
  let offset = ioLog.indexOf('\n') + 1;
  let seconds = 0;
  let exitCode = null;
  const decoders = { o: new TextDecoder(), i: new TextDecoder() };
  const events = [];
  for (const line of timingLog.split('\n')) {
    const exitCodeEntry = EXIT_CODE_ENTRY.exec(line);
    if (exitCodeEntry) exitCode = Number(exitCodeEntry[1]);
    const entry = TIMING_ENTRY.exec(line);
    if (!entry) continue;
    const [, stream, delay, byteCount] = entry;
    const type = STREAM_TYPES[stream];
    const bytes = ioLog.subarray(offset, offset + Number(byteCount));
    offset += Number(byteCount);
    seconds += Number(delay);
    const text = decoders[type].decode(bytes, { stream: true });
    if (text !== '') events.push({ seconds, type, text });
  }
  return { events, exitCode };
}

export function shortenPauses(
  events,
  pauseSecondsAtMost = PAUSE_SECONDS_AT_MOST,
) {
  let previousSeconds = 0;
  let shortenedSeconds = 0;
  return events.map((event) => {
    shortenedSeconds += Math.min(
      event.seconds - previousSeconds,
      pauseSecondsAtMost,
    );
    previousSeconds = event.seconds;
    return { ...event, seconds: shortenedSeconds };
  });
}

// Masked across the whole stream, so a secret split between two chunks is still caught and named.
export function maskSecrets(texts, secretVariables) {
  const wholeText = texts.join('');
  const variableRanges = secretVariables.flatMap((variable) =>
    listPrintedForms(variable.value).flatMap((printedForm) =>
      findOccurrences(wholeText, printedForm).map((range) => ({
        ...range,
        variableName: variable.name,
      })),
    ),
  );
  const patternRanges = CREDENTIAL_PATTERNS.flatMap((credential) =>
    findPatternMatches(wholeText, credential).map((range) => ({
      ...range,
      patternDescription: credential.description,
    })),
  );
  const ranges = mergeRanges([...variableRanges, ...patternRanges]);
  let start = 0;
  const maskedTexts = texts.map((text) => {
    const end = start + text.length;
    const masked = maskSpan(wholeText, start, end, ranges);
    start = end;
    return masked;
  });
  return {
    texts: maskedTexts,
    maskedVariables: listUnique(
      variableRanges.map((range) => range.variableName),
    ),
    maskedPatterns: listUnique(
      patternRanges.map((range) => range.patternDescription),
    ),
  };
}

function listUnique(names) {
  return [...new Set(names)];
}

// The pty writes each line end a command prints as \r\n, so a multi-line value is also looked for in that form.
function listPrintedForms(value) {
  return listUnique([value, value.replace(LINE_END_AS_PRINTED, LINE_END)]);
}

function findOccurrences(text, value) {
  const ranges = [];
  for (
    let found = text.indexOf(value);
    found !== -1;
    found = text.indexOf(value, found + value.length)
  ) {
    ranges.push({ start: found, end: found + value.length });
  }
  return ranges;
}

function findPatternMatches(text, { pattern, findSecret }) {
  return [...text.matchAll(new RegExp(pattern.source, 'g'))].map((match) => {
    const secret = findSecret(match);
    return { start: match.index + secret.start, end: match.index + secret.end };
  });
}

function mergeRanges(ranges) {
  const merged = [];
  for (const range of [...ranges].sort(
    (first, second) => first.start - second.start,
  )) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }
  return merged;
}

function maskSpan(wholeText, spanStart, spanEnd, ranges) {
  let masked = '';
  for (let position = spanStart; position < spanEnd; position += 1) {
    const range = ranges.find(
      (candidate) => position >= candidate.start && position < candidate.end,
    );
    if (!range) masked += wholeText[position];
    else if (position === range.start) masked += REDACTED;
  }
  return masked;
}

export function buildSession({
  id,
  commandWords,
  recording,
  environment,
  startedAt,
}) {
  const secretVariables = listWithDigests(
    findSecretVariables(environment, commandWords),
  );
  const maskedCommand = formatMaskedCommandLine(commandWords, secretVariables);
  const commandLine = maskedCommand.commandLine;
  const outputEvents = shortenPauses(recording.events);
  const commandShown = findTypedSession(commandWords)
    ? []
    : [{ seconds: 0, type: 'o', text: showCommand(commandLine) }];
  const outputStartsAt = commandShown.length > 0 ? PROMPT_SECONDS : 0;
  const maskedOutput = maskSecrets(
    outputEvents.map((event) => event.text),
    secretVariables,
  );
  // A typed session shows its own prompt, so the command that runs it is not shown above it.
  const events = [
    ...commandShown,
    ...outputEvents.map((event, index) => ({
      ...event,
      seconds: roundToMilliseconds(event.seconds + outputStartsAt),
      text: maskedOutput.texts[index],
    })),
  ];
  return {
    id,
    commandLine,
    exitCode: recording.exitCode,
    seconds: events.at(-1).seconds,
    startedAt,
    ...TERMINAL_SIZE,
    maskedVariables: combineMasked(
      maskedCommand,
      maskedOutput,
      'maskedVariables',
    ).sort(),
    maskedPatterns: combineMasked(
      maskedCommand,
      maskedOutput,
      'maskedPatterns',
    ),
    events,
    transcript: readTranscript(events),
  };
}

function showCommand(commandLine) {
  return `${PROMPT}${commandLine}${LINE_END}`;
}

export function isOpeningWithCommand({ commandLine, events }) {
  return events[0]?.text === showCommand(commandLine);
}

function combineMasked(maskedCommand, maskedOutput, field) {
  return [...new Set([...maskedCommand[field], ...maskedOutput[field]])];
}

// What the deck names as masked: each variable by name, and each kind of token found without one.
export function listMaskedCredentials(session) {
  return [
    ...(session.maskedVariables ?? []),
    ...(session.maskedPatterns ?? []),
  ];
}

export function readTranscript(events) {
  const screen = new TerminalScreen(TERMINAL_SIZE);
  for (const event of events) {
    if (event.type === 'o') screen.write(event.text);
  }
  return screen.readTranscript();
}

export function renderAsciicast(session) {
  const header = {
    version: ASCIICAST_VERSION,
    width: session.columns,
    height: session.rows,
    timestamp: Math.floor(
      Date.parse(session.startedAt) / MILLISECONDS_PER_SECOND,
    ),
    title: session.commandLine,
    env: { TERM: TERMINAL_TYPE },
  };
  return (
    [
      JSON.stringify(header),
      ...session.events.map((event) =>
        JSON.stringify([event.seconds, event.type, event.text]),
      ),
    ].join('\n') + '\n'
  );
}

export function describeTerminalMarker(id) {
  return `${TERMINAL_MARKER_PREFIX}${id} -->`;
}

export function describeMediaFiles(mediaUrl, { isCut = false } = {}) {
  return {
    data: `${mediaUrl}/${SESSION_FILES.data}`,
    cast: `${mediaUrl}/${SESSION_FILES.cast}`,
    mp4: `${mediaUrl}/${SESSION_FILES.mp4}`,
    ...(isCut ? { whole: `${mediaUrl}/${SESSION_FILES.whole}` } : {}),
    gif: `${mediaUrl}/${SESSION_FILES.gif}`,
    poster: `${mediaUrl}/${SESSION_FILES.poster}`,
    player: `${mediaUrl}/${SESSION_FILES.player}`,
  };
}

export function isCutToMarks(session) {
  return Boolean(session?.marks?.cut);
}

// How long the part between the marks ran, before any wait in it was squeezed.
export function countShownSeconds(session) {
  const { startMilliseconds = 0, stopMilliseconds } = session.marks.cut;
  const endSeconds =
    stopMilliseconds === undefined
      ? session.seconds
      : stopMilliseconds / MILLISECONDS_PER_SECOND;
  return endSeconds - startMilliseconds / MILLISECONDS_PER_SECOND;
}

export function renderTerminalComment({
  session,
  planItem,
  commit,
  mediaUrl,
  spokenVideoSeconds = null,
}) {
  const files = describeMediaFiles(mediaUrl, { isCut: isCutToMarks(session) });
  const isSpoken = spokenVideoSeconds !== null;
  return [
    describeTerminalMarker(session.id),
    `## Terminal: \`${session.id}\``,
    '',
    planItem.proves,
    '',
    fence('console', `$ ${session.commandLine}`),
    '',
    `Recorded at \`${commit}\` by \`ptah terminal\`: ${describeRun(session, spokenVideoSeconds)} ${describeMasking(session)}`,
    '',
    `<img src="${files.gif}" width="${GIF_WIDTH}">`,
    '',
    ...(isSpoken ? [SPOKEN_VIDEO_NOTE, ''] : []),
    `**[Watch in the player](${files.player})**, with speed from 0.25× to 2× and frame stepping.`,
    '',
    ...(files.whole ? [describeWhole(session, files.whole), ''] : []),
    `**[Download the mp4](${files.mp4})**, 1920 × 1080. The recording as an asciicast: [${SESSION_FILES.cast}](${files.cast}). The session and its whole transcript: [${SESSION_FILES.data}](${files.data}).`,
    '',
    renderTranscriptDetails(session.transcript),
    '',
  ].join('\n');
}

function describeWhole(session, wholeUrl) {
  return `Only the ${formatSeconds(countShownSeconds(session))} between its marks are shown, of ${formatSeconds(session.seconds)} recorded. **[Watch the whole recording](${wholeUrl})**, without sound.`;
}

export function describeRun(session, spokenVideoSeconds = null) {
  const exit =
    session.exitCode === null
      ? 'its exit code was not recorded'
      : `exited ${session.exitCode}`;
  return [
    `it ran for ${formatSeconds(session.seconds)} as recorded and ${exit}.`,
    `${describeRetiming(session.marks)}.`,
    describeVideoLength(session.silentVideoSeconds, spokenVideoSeconds),
  ]
    .filter(Boolean)
    .join(' ');
}

// Everything that makes the video's time differ from the session's own.
function describeRetiming({ timelapses = [], outputDelays = [] } = {}) {
  return [
    `A pause longer than ${PAUSE_SECONDS_AT_MOST} s is cut to ${PAUSE_SECONDS_AT_MOST} s`,
    ...(timelapses.length > 0 ? [describeSqueezedStretches(timelapses)] : []),
    ...(outputDelays.length > 0 ? [describeHeldBackOutput(outputDelays)] : []),
  ].join(', and ');
}

function describeHeldBackOutput(outputDelays) {
  const heldBackMilliseconds = outputDelays.reduce(
    (sum, delay) => sum + delay.milliseconds,
    0,
  );
  return `output printed close together is held back, ${formatSeconds(heldBackMilliseconds / MILLISECONDS_PER_SECOND)} in all, so each caption can be read`;
}

function describeVideoLength(silentVideoSeconds, spokenVideoSeconds) {
  if (!silentVideoSeconds) return '';
  const silentLength = formatSeconds(silentVideoSeconds);
  if (spokenVideoSeconds === null) {
    return `The video runs for ${silentLength}, resting on its last frame.`;
  }
  return `The GIF runs for ${silentLength}, resting on its last frame, and the video for ${formatSeconds(spokenVideoSeconds)}, holding each step until its line is said.`;
}

// The mp4 plays each timelapse's stretch at its speed, so it is shown shorter than it ran.
function describeSqueezedStretches(timelapses) {
  const ranMilliseconds = timelapses.reduce(
    (sum, timelapse) =>
      sum + timelapse.toMilliseconds - timelapse.fromMilliseconds,
    0,
  );
  const shownMilliseconds = timelapses.reduce(
    (sum, timelapse) =>
      sum +
      (timelapse.toMilliseconds - timelapse.fromMilliseconds) / timelapse.speed,
    0,
  );
  const stretches =
    timelapses.length === 1
      ? 'a timelapse squeezes'
      : `${timelapses.length} timelapses squeeze`;
  return `${stretches} ${formatSeconds(ranMilliseconds / MILLISECONDS_PER_SECOND)} of it into ${formatSeconds(shownMilliseconds / MILLISECONDS_PER_SECOND)}, labelled in the video`;
}

export function describeMasking(session) {
  const maskedPatterns = session.maskedPatterns ?? [];
  if (session.maskedVariables.length === 0 && maskedPatterns.length === 0) {
    return 'Nothing it printed looked like a credential.';
  }
  return [
    describeMaskedVariables(session.maskedVariables),
    describeMaskedPatterns(maskedPatterns),
  ]
    .filter(Boolean)
    .join(' ');
}

function describeMaskedVariables(variableNames) {
  if (variableNames.length === 0) return '';
  const names = variableNames.map((name) => `\`${name}\``).join(', ');
  return `The value of ${names}, which looks like a credential, was masked as \`${REDACTED}\` wherever it was printed.`;
}

function describeMaskedPatterns(patternDescriptions) {
  if (patternDescriptions.length === 0) return '';
  const described = capitalize(patternDescriptions.join(' and '));
  return `${described} in the recording ${patternDescriptions.length === 1 ? 'was' : 'were'} masked as \`${REDACTED}\`.`;
}

function renderTranscriptDetails(transcript) {
  const lines = transcript.split('\n');
  const shownLines = lines.slice(-TRANSCRIPT_LINES_IN_COMMENT);
  const shownText = shownLines
    .join('\n')
    .slice(-TRANSCRIPT_CHARACTERS_IN_COMMENT);
  const isCut = shownText.length < transcript.length;
  return [
    '<details><summary>Transcript</summary>',
    '',
    ...(isCut
      ? [
          `Only its end is shown here; the whole transcript is in ${SESSION_FILES.data}.`,
          '',
        ]
      : []),
    fence('text', shownText),
    '',
    '</details>',
  ].join('\n');
}

// A fence longer than any run of backticks inside, so printed backticks cannot close it.
function fence(language, text) {
  const longestRun = Math.max(
    0,
    ...[...text.matchAll(BACKTICK_RUN)].map((run) => run[0].length),
  );
  const marks = '`'.repeat(Math.max(SHORTEST_FENCE, longestRun + 1));
  return `${marks}${language}\n${text}\n${marks}`;
}

export function buildTerminalManifestItem({
  session,
  commit,
  capturedAt,
  mediaUrl,
  isSpoken = false,
}) {
  return {
    id: session.id,
    kind: TERMINAL_KIND,
    commit,
    capturedAt,
    commentMarker: describeTerminalMarker(session.id),
    command: session.commandLine,
    ...(isSpoken ? { isSpoken: true } : {}),
    files: {
      ...describeMediaFiles(mediaUrl, { isCut: isCutToMarks(session) }),
    },
    summary: `$ ${session.commandLine}: ${formatSeconds(session.seconds)}, exit ${session.exitCode}`,
  };
}

// The player reads spec, file and steps, as it does for the walkthroughs.
export function buildPlayerData({
  session,
  pullRequest,
  commit,
  isSpoken = false,
}) {
  return {
    pullRequest,
    commit,
    kind: TERMINAL_KIND,
    videos: [
      {
        spec: session.id,
        title: `$ ${session.commandLine}`,
        file: SESSION_FILES.mp4,
        ...(isSpoken ? { isSpoken: true } : {}),
        steps: [{ title: 'The command starts', seconds: 0 }],
      },
    ],
  };
}

export function formatSeconds(seconds) {
  return `${(Math.round(seconds * 10) / 10).toFixed(1)} s`;
}

export function roundToMilliseconds(seconds) {
  return (
    Math.round(seconds * MILLISECONDS_PER_SECOND) / MILLISECONDS_PER_SECOND
  );
}

// Prints the command as it will be recorded, masked, so the console never shows a credential typed on it.
async function checkCommand(options, commandWords) {
  const config = await loadProjectConfig();
  const refusals = describeRefusals(process.env, commandWords, {
    refusedHosts: config.terminal.refusedHosts,
    devBoxes: listRemoteDevBoxes(config),
    isLocal: options.local,
  });
  if (refusals.length > 0) {
    throw new Error(`refusing to record: ${refusals.join(' Also, ')}`);
  }
  const { commandLine } = formatMaskedCommandLine(
    commandWords,
    findSecretVariables(process.env, commandWords),
  );
  console.log(commandLine);
}

// The names and value digests of what the recording will mask, for the typed session runner to check its type-secret steps against.
function printMaskedVariables(options, commandWords) {
  process.stdout.write(
    describeMaskedVariableDigests(
      findSecretVariables(process.env, commandWords),
    ),
  );
}

async function writePlanItem(options) {
  const plan = await readCapturePlan({
    pullRequest: options['pull-request'],
    planFile: options.plan,
  });
  const terminalItems = selectEvidence(plan, TERMINAL_KIND);
  const planItem = terminalItems.find((item) => item.id === options.id);
  if (!planItem) {
    const plannedIds =
      terminalItems.map((item) => item.id).join(', ') || 'none';
    throw new Error(
      `the plan for #${plan.issue} has no ${TERMINAL_KIND} item ${options.id}. Its ${TERMINAL_KIND} items: ${plannedIds}.`,
    );
  }
  writeJson(options.out, {
    id: planItem.id,
    proves: planItem.proves,
    issue: plan.issue,
  });
  if (planItem.details.steps) {
    writeFileSync(
      options['steps-out'],
      `${planItem.details.steps.join('\n')}\n`,
    );
  }
}

function convertRecording(options, commandWords) {
  const recording = readScriptRecording(
    readFileSync(options.timing, 'utf8'),
    readFileSync(options.io),
  );
  const session = buildSession({
    id: options.id,
    commandWords,
    recording,
    environment: process.env,
    startedAt: new Date().toISOString(),
  });
  writeJson(join(options['out-dir'], SESSION_FILES.data), session);
  writeFileSync(
    join(options['out-dir'], SESSION_FILES.cast),
    renderAsciicast(session),
  );
  process.stdout.write(`${session.transcript}\n`);
  const maskedCredentials = listMaskedCredentials(session);
  if (maskedCredentials.length > 0) {
    console.error(`terminal: masked ${maskedCredentials.join(', ')}`);
  }
}

function writeReport(options) {
  const outDir = options['out-dir'];
  const session = readJson(join(outDir, SESSION_FILES.data));
  const planItem = readJson(options.item);
  const commit = options.commit.slice(0, 7);
  const mediaUrl = options['media-url'];
  const spokenVideoSeconds = readSpokenVideoSeconds(outDir);
  const isSpoken = spokenVideoSeconds !== null;
  writeFileSync(
    join(outDir, 'comment.md'),
    renderTerminalComment({
      session,
      planItem,
      commit,
      mediaUrl,
      spokenVideoSeconds,
    }),
  );
  writeJson(join(outDir, 'manifest-items.json'), [
    buildTerminalManifestItem({
      session,
      commit,
      capturedAt: new Date().toISOString(),
      mediaUrl,
      isSpoken,
    }),
  ]);
  writeJson(
    join(outDir, SESSION_FILES.playerData),
    buildPlayerData({
      session,
      pullRequest: Number(options['pull-request']),
      commit,
      isSpoken,
    }),
  );
}

function readSpokenVideoSeconds(outDir) {
  const spokenCaptionsFile = join(outDir, SPOKEN_CAPTIONS_FILE);
  if (!existsSync(spokenCaptionsFile)) return null;
  return readJson(spokenCaptionsFile).playedSeconds;
}

const COMMANDS = {
  check: checkCommand,
  'masked-variables': printMaskedVariables,
  'plan-item': writePlanItem,
  convert: convertRecording,
  report: writeReport,
};

const OPTIONS = {
  'pull-request': { type: 'string' },
  plan: { type: 'string' },
  id: { type: 'string' },
  out: { type: 'string' },
  'steps-out': { type: 'string' },
  timing: { type: 'string' },
  io: { type: 'string' },
  'out-dir': { type: 'string' },
  item: { type: 'string' },
  commit: { type: 'string' },
  'media-url': { type: 'string' },
  local: { type: 'boolean', default: false },
};

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

async function main() {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2),
    options: OPTIONS,
    allowPositionals: true,
  });
  const [commandName, ...commandWords] = positionals;
  const command = COMMANDS[commandName];
  if (!command) throw new Error(USAGE);
  await command(values, commandWords);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`terminal: ${error.message}`);
    process.exit(1);
  });
}
