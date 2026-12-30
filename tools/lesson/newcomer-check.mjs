// Whether somebody who has only the lesson can say how to do the task: what they are given, and how their answer is judged.

import { formatClock } from '../showcase/walkthrough-media.mjs';
import { splitWords } from './word-times.mjs';

export const PACKET_FOLDER = 'newcomer-packet';
export const NEWCOMER_FILE = 'newcomer.json';

const FRAMES_PER_SHEET = 4;
const SHORTEST_TELLING_WORD = 4;
const STEM_LENGTH = 5;
const FRAME_FROM_EDGE_SECONDS = 0.2;
const PASSED_NOTE = /^Newcomer check: passed for video `([0-9a-f]+)`\. (.+)$/m;

const ANSWER_FORM = {
  canDoIt: true,
  steps: ['what you would do first, in your own words', 'and next'],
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
    '- `steps`: every step, in order, in your own words. The lesson numbers its steps in the dark bar: write one entry for each number, holding everything you would do in it.',
    '- `wordsNotUnderstood`: every word the lesson used and did not explain, that you did not know.',
    '- `partsNotFollowed`: every place where you lost the thread and could not tell what to do, with its time and what was missing.',
    '- `wouldHaveHelped`: anything else you missed or wondered about, though you could do the task without it. These do not count against the lesson.',
    '',
  ].join('\n');
}

export function judgeAnswer(lesson, answer) {
  const problems = findAnswerShapeProblems(answer);
  if (problems.length === 0) {
    problems.push(
      ...findWrongVideo(lesson, answer),
      ...findStepProblems(lesson, answer.steps),
      ...answer.wordsNotUnderstood.map(
        (word) => `they did not understand “${word}”`,
      ),
      ...answer.partsNotFollowed.map((part) => `they lost the thread: ${part}`),
    );
    if (!answer.canDoIt) problems.push('they could not do it themselves');
  }
  return {
    hasPassed: problems.length === 0,
    videoKey: lesson.videoKey,
    problems,
    stepCount: lesson.steps.length,
  };
}

function findAnswerShapeProblems(answer) {
  const isAnswered =
    typeof answer?.video === 'string' &&
    typeof answer.canDoIt === 'boolean' &&
    [answer.steps, answer.wordsNotUnderstood, answer.partsNotFollowed].every(
      (list) =>
        Array.isArray(list) && list.every((entry) => typeof entry === 'string'),
    );
  if (isAnswered) return [];
  return [
    'the answer needs video, canDoIt, steps, wordsNotUnderstood and partsNotFollowed, as the packet shows',
  ];
}

function findWrongVideo(lesson, answer) {
  if (answer.video === lesson.videoKey) return [];
  return [
    `the answer is about video ${answer.video}, and the lesson is now ${lesson.videoKey}, so ask again`,
  ];
}

// In their own words, so a step is matched by what it is about rather than by how it was put.
function findStepProblems(lesson, answeredSteps) {
  if (answeredSteps.length !== lesson.steps.length) {
    return [
      `they named ${describeStepCount(answeredSteps.length)}, and the lesson teaches ${lesson.steps.length}: ${lesson.steps.map(({ title }) => title).join('; ')}`,
    ];
  }
  return lesson.steps.flatMap((lessonStep, index) =>
    isAboutSameStep(lesson, index, answeredSteps[index])
      ? []
      : [
          `their step ${index + 1}, “${answeredSteps[index]}”, is not “${lessonStep.title}”`,
        ],
  );
}

function describeStepCount(count) {
  return count === 1 ? 'one step' : `${count} steps`;
}

function isAboutSameStep(lesson, stepIndex, answeredStep) {
  const { title, hint } = lesson.steps[stepIndex];
  const spoken = lesson.lines
    .filter(({ stepNumber }) => stepNumber === stepIndex + 1)
    .map(({ say }) => say);
  const taughtWords = listTellingWords([title, hint, ...spoken].join(' '));
  return listTellingWords(answeredStep).some((word) =>
    taughtWords.includes(word),
  );
}

function listTellingWords(text) {
  return splitWords(text)
    .map(({ word }) => word.toLowerCase())
    .filter((word) => word.length >= SHORTEST_TELLING_WORD)
    .map((word) => word.slice(0, STEM_LENGTH));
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

export function describePass({ stepCount }) {
  const steps =
    stepCount === 1 ? 'its one step' : `all ${stepCount} steps, in order`;
  return `A reader who had only the lesson named ${steps}, and met no word they did not understand.`;
}

export function readNewcomerCheck(commentText) {
  const passed = PASSED_NOTE.exec(commentText);
  if (!passed) return null;
  return { hasPassed: true, videoKey: passed[1], note: passed[2] };
}
