// Whether somebody who has only the lesson can say how to do the task: what they are given, and how their answer is judged.

import { formatClock } from '../showcase/walkthrough-media.mjs';
import {
  describeAllControls,
  describeControl,
  findNameOf,
  isCheckable,
  listNamedControls,
} from './control-names.mjs';

export const PACKET_FOLDER = 'newcomer-packet';
export const NEWCOMER_FILE = 'newcomer.json';

const FRAMES_PER_SHEET = 4;
const FRAME_FROM_EDGE_SECONDS = 0.2;
const PASSED_NOTE = /^Newcomer check: passed for video `([0-9a-f]+)`\. (.+)$/m;

const ANSWER_FORM = {
  canDoIt: true,
  steps: [
    { number: 1, actions: ['press …', 'type … in …'] },
    { number: 2, actions: ['press …'] },
  ],
  wordsNotUnderstood: [],
  partsNotFollowed: [],
  wouldHaveHelped: [],
};

// Each button as it is pressed, or the middle of a line that presses none, and the line's end, when what it did shows.
export function listPacketFrames(lines) {
  return lines.flatMap(({ startsAt, seconds, pressesAt, say }) => {
    const middle = startsAt + seconds / 2;
    const end = startsAt + seconds - FRAME_FROM_EDGE_SECONDS;
    const beforeTheEnd = pressesAt.length > 0 ? pressesAt : [middle];
    return [...beforeTheEnd, end].map((atSeconds) => ({ atSeconds, say }));
  });
}

export function buildSheetArguments({ framePattern, sheetPattern }) {
  return [
    ...['-v', 'error', '-y', '-framerate', '1', '-i', framePattern],
    ...['-vf', 'scale=960:-2,tile=2x2:padding=16:color=white', sheetPattern],
  ];
}

// It never says what the steps are: a reader who has to be told has not been taught.
export function renderPacketInstructions(lesson) {
  const frames = listPacketFrames(lesson.lines);
  const spokenLines = lesson.lines.map(
    ({ startsAt, say }) => `- ${formatClock(startsAt)} “${say}”`,
  );
  return [
    `# Watch this lesson as somebody new to it`,
    '',
    'You know nothing about this product or how it is built. Use only what is in this folder: the pictures and the words below. Do not open the code, the issue or the pull request.',
    '',
    `The lesson is ${formatClock(lesson.durationSeconds)} long. \`sheet-01.png\` and those after it hold ${frames.length} pictures from it, ${FRAMES_PER_SHEET} to a sheet, left to right and then down. The dark bar at the bottom of each shows the words being said.`,
    '',
    '## What is said',
    '',
    ...spokenLines,
    '',
    '## Then answer',
    '',
    'Write your answer as JSON, in this form:',
    '',
    '```json',
    JSON.stringify({ video: lesson.videoKey, ...ANSWER_FORM }, null, 2),
    '```',
    '',
    '- `canDoIt`: whether you could now do this yourself, without asking anybody.',
    '- `steps`: one entry for each numbered step the dark bar shows, in order. In `actions`, write each thing you would press, choose or type in that step, one at a time and in order. Call every button, link, field and command by the words the screen shows on it or beside it. When it shows only a picture, call it an icon and say what it looks like, as in “press the menu icon”.',
    '- `wordsNotUnderstood`: every word the lesson used and did not explain, that you did not know.',
    '- `partsNotFollowed`: every place where you lost the thread and could not tell what to do, with its time and what was missing.',
    '- `wouldHaveHelped`: anything else you missed or wondered about, though you could do the task without it. These do not count against the lesson.',
    '',
  ].join('\n');
}

// It checks what the reader would press or type. Whether the rest of what they wrote makes sense is for a person to read.
export function judgeAnswer(lesson, answer) {
  const controls = listAllControls(lesson);
  const problems = [
    ...findWrongVideo(lesson, answer),
    ...findNothingToJudge(controls),
    ...findStepProblems(lesson, answer.steps),
    ...answer.wordsNotUnderstood.map(
      (word) => `they did not understand “${word}”`,
    ),
    ...answer.partsNotFollowed.map((part) => `they lost the thread: ${part}`),
    ...(answer.canDoIt ? [] : ['they could not do it themselves']),
  ];
  return {
    hasPassed: problems.length === 0,
    videoKey: lesson.videoKey,
    problems,
    judgedCount: controls.length,
    uncheckedCount: countUnchecked(lesson),
    iconCount: controls.filter(({ name }) => name === '').length,
  };
}

export function requireAnswerForm(answer) {
  const isInForm =
    typeof answer?.video === 'string' &&
    typeof answer.canDoIt === 'boolean' &&
    Array.isArray(answer.steps) &&
    answer.steps.every(
      (entry) => Number.isInteger(entry?.number) && isTextList(entry.actions),
    ) &&
    isTextList(answer.wordsNotUnderstood) &&
    isTextList(answer.partsNotFollowed) &&
    isTextList(answer.wouldHaveHelped ?? []);
  if (isInForm) return;
  throw new Error(
    'the answer is not in the form the packet shows, so it was not judged and nothing was saved. It needs video, canDoIt, steps with a number and actions each, and the lists wordsNotUnderstood, partsNotFollowed and wouldHaveHelped',
  );
}

function isTextList(candidate) {
  return (
    Array.isArray(candidate) &&
    candidate.every((entry) => typeof entry === 'string')
  );
}

function findWrongVideo(lesson, answer) {
  if (answer.video === lesson.videoKey) return [];
  return [
    `the answer is about video ${answer.video}, and the lesson is now ${lesson.videoKey}, so ask again`,
  ];
}

function listAllControls(lesson) {
  return lesson.steps.flatMap((unused, index) =>
    listStepControls(lesson, index + 1),
  );
}

function listStepControls(lesson, stepNumber) {
  return listNamedControls(listStepLines(lesson, stepNumber));
}

function listStepLines(lesson, stepNumber) {
  return lesson.lines.filter((line) => line.stepNumber === stepNumber);
}

function countUnchecked(lesson) {
  return lesson.steps
    .flatMap((unused, index) => listStepLines(lesson, index + 1))
    .flatMap(({ uses }) => uses)
    .filter((control) => !isCheckable(control)).length;
}

function findNothingToJudge(controls) {
  if (controls.length > 0) return [];
  return [
    'the lesson presses and types nothing that has a name on the screen, so no answer can be checked against it',
  ];
}

function findStepProblems(lesson, answeredSteps) {
  const numbers = answeredSteps.map(({ number }) => number);
  const isEveryStepInOrder =
    numbers.length === lesson.steps.length &&
    numbers.every((number, index) => number === index + 1);
  if (!isEveryStepInOrder) {
    return [
      `they wrote steps ${numbers.join(', ') || 'none'}, and the lesson has ${lesson.steps.length}, in order: ${lesson.steps.map(({ title }) => title).join('; ')}`,
    ];
  }
  return lesson.steps.flatMap(({ title }, index) => {
    const missed = findFirstMissed(
      listStepControls(lesson, index + 1),
      answeredSteps[index].actions,
    );
    if (!missed) return [];
    return [
      `in step ${index + 1}, “${title}”, they did not name ${missed} where the lesson uses it`,
    ];
  });
}

// Each name is looked for after the one before it, so the right names in the wrong order are not enough.
function findFirstMissed(controls, actions) {
  let rest = actions.join('\n');
  for (const control of controls) {
    const found = findNameOf(control, rest);
    if (found === null) {
      return control.name ? `“${control.name}”` : describeControl(control);
    }
    rest = rest.slice(found.end);
  }
  return null;
}

// What was compared, for whoever wants to judge the reader's words for themselves. A code block, so nothing they wrote is a mention or a link.
export function renderComparison(lesson, answer) {
  if (!answer) return [];
  return [
    '<details><summary>What the lesson does, and what the reader wrote</summary>',
    '',
    '```text',
    ...lesson.steps.flatMap(({ title }, index) => [
      `${index + 1}. ${title}`,
      `   the lesson uses: ${describeStepControls(lesson, index + 1)}`,
      `   the reader: ${flattenText(answer.steps[index]?.actions.join('; ') ?? 'nothing')}`,
    ]),
    ...renderSuggestionsInBlock(answer),
    '```',
    '',
    '</details>',
    '',
  ];
}

function describeStepControls(lesson, stepNumber) {
  if (listStepControls(lesson, stepNumber).length === 0) {
    return 'nothing with a name on the screen, so this step was not checked';
  }
  return describeAllControls(listStepLines(lesson, stepNumber)).join(', ');
}

function renderSuggestionsInBlock({ wouldHaveHelped = [] }) {
  if (wouldHaveHelped.length === 0) return [];
  return [
    '',
    'What would have helped them, though they managed without it:',
    ...wouldHaveHelped.map((suggestion) => `- ${flattenText(suggestion)}`),
  ];
}

function flattenText(text) {
  return text.replace(/\s+/g, ' ').replaceAll('`', "'").trim();
}

export function describeSuggestions({ wouldHaveHelped = [] }) {
  if (wouldHaveHelped.length === 0) return '';
  return [
    'What would have helped them, though they managed without it:',
    ...wouldHaveHelped.map((suggestion) => `- ${suggestion}`),
  ].join('\n');
}

export function describeNewcomerCheck(newcomer) {
  if (!newcomer) {
    return 'Newcomer check: not done yet, so the presentation cannot be published.';
  }
  if (!newcomer.hasPassed) {
    return `Newcomer check: not passed. ${newcomer.problems.join('; ')}.`;
  }
  return `Newcomer check: passed for video \`${newcomer.videoKey}\`. ${describePass(newcomer)}`;
}

export function describePass({
  judgedCount,
  iconCount = 0,
  uncheckedCount = 0,
}) {
  const what =
    uncheckedCount === 0
      ? 'it presses or types'
      : `this check could look for, with ${uncheckedCount} more not checked`;
  const named =
    judgedCount === 1
      ? `the one thing ${what}`
      : `each of the ${judgedCount} things ${what}, step by step and in order`;
  const byWhat =
    iconCount === 0
      ? 'by the words on the screen'
      : 'by the words on the screen, or as an icon where it shows none';
  return `A reader who had only the lesson named ${named}, ${byWhat}, and says they could do it themselves.`;
}

export function readNewcomerCheck(commentText) {
  const passed = PASSED_NOTE.exec(commentText);
  if (!passed) return null;
  return { hasPassed: true, videoKey: passed[1], note: passed[2] };
}
