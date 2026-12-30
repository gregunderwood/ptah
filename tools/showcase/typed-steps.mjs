// Reads a typed session's step script, for ptah typed-session and the host rule in recording-rules.mjs.

import { isHostGivenByNumber } from './numbered-hosts.mjs';

export const WAIT_SECONDS_BY_DEFAULT = 30;
export const KEYS = {
  Enter: '\r',
  Tab: '\t',
  Space: ' ',
  Escape: '\u001b',
  Backspace: '\u007f',
  Up: '\u001b[A',
  Down: '\u001b[B',
  Right: '\u001b[C',
  Left: '\u001b[D',
  'Ctrl-C': '\u0003',
  'Ctrl-D': '\u0004',
};

const COMMAND_LINE_KINDS = [
  'say',
  'wait',
  'timelapse',
  'start',
  'stop',
  'pause',
];
const COMMENT = /^\s*#/;
const STEP_LINE = /^(\S+)(?:\s+(.*))?$/;
const POSITIVE_NUMBER = /^\d+(?:\.\d+)?$/;
const WHOLE_NUMBER = /^[1-9]\d*$/;
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HOST_NAME = /^[a-z0-9][a-z0-9.-]*$/;

const STEP_READERS = {
  host: readHost,
  type: readType,
  'type-secret': readTypeSecret,
  wait: readWait,
  timelapse: readTimelapse,
  say: readSay,
  start: readStart,
  stop: readStop,
  key: readKey,
  pause: readPause,
  timeout: readTimeout,
};

export function parseTypedSteps(text) {
  let host = null;
  const steps = [];
  text.split('\n').forEach((rawLine, index) => {
    const line = rawLine.trimEnd();
    if (line.trim() === '' || COMMENT.test(line)) return;
    const lineNumber = index + 1;
    const [, keyword, argument = ''] = STEP_LINE.exec(line.trimStart());
    if (!Object.hasOwn(STEP_READERS, keyword)) {
      failOnLine(
        lineNumber,
        `unknown step "${keyword}". Steps: ${Object.keys(STEP_READERS).join(', ')}`,
      );
    }
    const step = {
      ...STEP_READERS[keyword](argument, lineNumber),
      line: lineNumber,
    };
    if (step.kind !== 'host') {
      steps.push(step);
      return;
    }
    if (host !== null) failOnLine(lineNumber, 'a session has one host');
    if (steps.length > 0) {
      failOnLine(lineNumber, 'the host comes before the first step');
    }
    host = step.name;
  });
  requireOneCut(steps);
  return { host, steps };
}

// The video plays one stretch, so it has at most one start and one stop, in that order.
function requireOneCut(steps) {
  const [starts, stops] = ['start', 'stop'].map((kind) =>
    steps.filter((step) => step.kind === kind),
  );
  for (const marks of [starts, stops]) {
    if (marks.length > 1) {
      failOnLine(marks[1].line, `a recording has one ${marks[1].kind}`);
    }
  }
  if (starts[0]?.line > stops[0]?.line) {
    failOnLine(stops[0].line, 'stop comes after start');
  }
}

// Lines for a command that ran by itself: what to say and which output each line waits for, with nothing to type or press.
export function parseCommandLines(text) {
  const { host, steps } = parseTypedSteps(text);
  if (host !== null) throw new Error('a plain command takes no host line');
  const typingStep = steps.find(
    (step) => !COMMAND_LINE_KINDS.includes(step.kind),
  );
  if (typingStep) {
    failOnLine(
      typingStep.line,
      `${typingStep.kind} is for a typed session; a plain command takes ${COMMAND_LINE_KINDS.join(', ')}`,
    );
  }
  return steps;
}

export function listTypedTexts(script) {
  return script.steps
    .filter((step) => step.kind === 'type')
    .map((step) => step.text);
}

export function listTypedSecrets(script) {
  return script.steps
    .filter((step) => step.kind === 'type-secret')
    .map((step) => step.variable);
}

// An address is read as a host here, so the host rule can refuse it and say why.
function readHost(argument, lineNumber) {
  if (!HOST_NAME.test(argument) && !isHostGivenByNumber(argument)) {
    failOnLine(lineNumber, `"${argument}" is not a host name`);
  }
  return { kind: 'host', name: argument };
}

function readType(argument, lineNumber) {
  requireArgument(argument, lineNumber, 'type needs the text to type');
  return { kind: 'type', text: argument };
}

function readTypeSecret(argument, lineNumber) {
  if (!VARIABLE_NAME.test(argument)) {
    failOnLine(
      lineNumber,
      'type-secret needs the name of the environment variable that holds the text',
    );
  }
  return { kind: 'type-secret', variable: argument };
}

function readWait(argument, lineNumber) {
  requireArgument(argument, lineNumber, 'wait needs the text to wait for');
  return { kind: 'wait', text: argument };
}

function readTimelapse(argument, lineNumber) {
  requireArgument(argument, lineNumber, 'timelapse needs the text to wait for');
  return { kind: 'timelapse', text: argument };
}

function readSay(argument, lineNumber) {
  requireArgument(argument, lineNumber, 'say needs the caption to show');
  return { kind: 'say', text: argument };
}

function readStart(argument, lineNumber) {
  return readCutMark('start', argument, lineNumber);
}

function readStop(argument, lineNumber) {
  return readCutMark('stop', argument, lineNumber);
}

function readCutMark(kind, argument, lineNumber) {
  if (argument !== '') {
    failOnLine(
      lineNumber,
      `${kind} takes nothing after it: put it on its own line, after the wait for what it follows`,
    );
  }
  return { kind };
}

function readKey(argument, lineNumber) {
  const [name, count = '1', ...rest] = argument.split(/\s+/);
  if (
    !Object.hasOwn(KEYS, name) ||
    rest.length > 0 ||
    !WHOLE_NUMBER.test(count)
  ) {
    failOnLine(
      lineNumber,
      `key needs a key and an optional count, such as "key Down 2". Keys: ${Object.keys(KEYS).join(', ')}`,
    );
  }
  return { kind: 'key', name, count: Number(count) };
}

function readPause(argument, lineNumber) {
  return { kind: 'pause', seconds: readSeconds(argument, lineNumber, 'pause') };
}

function readTimeout(argument, lineNumber) {
  return {
    kind: 'timeout',
    seconds: readSeconds(argument, lineNumber, 'timeout'),
  };
}

function readSeconds(argument, lineNumber, keyword) {
  if (!POSITIVE_NUMBER.test(argument) || Number(argument) === 0) {
    failOnLine(lineNumber, `${keyword} needs a number of seconds above 0`);
  }
  return Number(argument);
}

function requireArgument(argument, lineNumber, message) {
  if (argument.trim() === '') failOnLine(lineNumber, message);
}

function failOnLine(lineNumber, message) {
  throw new Error(`line ${lineNumber}: ${message}`);
}
