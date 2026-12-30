// The lesson part of a showcase plan: who it teaches, what they will be able to do, and its steps, or one sentence on why there is none.

import { findUnteachableWords } from '../lesson/lesson-words.mjs';

const LESSON_KEYS = ['audience', 'outcome', 'words', 'steps', 'script', 'app'];
const NO_LESSON_KEYS = ['whyNone'];
const WORDS_AT_MOST = 3;
const STEPS_AT_MOST = 6;
const LOOKS_LIKE_PATH = /^[\w./-]+\/[\w.-]+$/;
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const HOW_TO_PLAN_A_LESSON =
  'give lesson its audience, outcome, words, steps and script, or { "whyNone": "one sentence" } when a person does nothing differently';

export function checkLesson(lesson) {
  if (lesson === undefined) return [];
  if (typeof lesson !== 'object' || lesson === null || Array.isArray(lesson)) {
    return [`lesson must be an object: ${HOW_TO_PLAN_A_LESSON}`];
  }
  return 'whyNone' in lesson
    ? checkNoLesson(lesson)
    : checkTaughtLesson(lesson);
}

// A plan written before lessons still reads, so only checking or posting one asks for its lesson.
export function findMissingLesson(plan) {
  const hasNothingToShow = plan.noShowcase === true;
  if (hasNothingToShow || plan.lesson !== undefined) return [];
  return [`lesson is missing: ${HOW_TO_PLAN_A_LESSON}`];
}

function checkNoLesson(lesson) {
  const problems = findUnexpectedKeys(lesson, NO_LESSON_KEYS);
  if (!isFilledString(lesson.whyNone) || lesson.whyNone.includes('\n')) {
    problems.push('lesson.whyNone must be one sentence');
  }
  return problems;
}

function checkTaughtLesson(lesson) {
  const problems = findUnexpectedKeys(lesson, LESSON_KEYS);
  if (!isFilledString(lesson.audience)) {
    problems.push('lesson.audience must say who it teaches');
  }
  if (!isFilledString(lesson.outcome)) {
    problems.push('lesson.outcome must say what they will be able to do');
  }
  if (
    !isListOfFilledStrings(lesson.words) ||
    lesson.words.length > WORDS_AT_MOST
  ) {
    problems.push(
      `lesson.words must list the words to explain first, ${WORDS_AT_MOST} at most, or none`,
    );
  }
  if (
    !isListOfFilledStrings(lesson.steps) ||
    lesson.steps.length === 0 ||
    lesson.steps.length > STEPS_AT_MOST
  ) {
    problems.push(
      `lesson.steps must list what a person does, in order, ${STEPS_AT_MOST} at most`,
    );
  }
  if (!isFilledString(lesson.script) || !LOOKS_LIKE_PATH.test(lesson.script)) {
    problems.push('lesson.script must be the path of the lesson script');
  }
  if (lesson.app !== undefined && !KEBAB_CASE.test(lesson.app)) {
    problems.push("lesson.app must name one of the project's apps");
  }
  if (problems.length > 0) return problems;
  return [lesson.outcome, ...lesson.words, ...lesson.steps]
    .flatMap(findUnteachableWords)
    .map((problem) => `lesson ${problem}, which a lesson never says`);
}

export function renderPlannedLesson(lesson) {
  if (lesson === undefined) return [];
  if (lesson.whyNone) return ['### Lesson', `None: ${lesson.whyNone}`];
  const words =
    lesson.words.length === 0
      ? 'It uses no word that needs explaining.'
      : `It first explains: ${lesson.words.join(', ')}.`;
  return [
    '### Lesson',
    `For ${lesson.audience}. **Afterwards they can:** ${lesson.outcome}`,
    lesson.steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
    `${words} Recorded by \`ptah lesson\` from \`${lesson.script}\`${lesson.app ? ` on the \`${lesson.app}\` app` : ''}.`,
  ];
}

function findUnexpectedKeys(lesson, allowedKeys) {
  return Object.keys(lesson)
    .filter((key) => !allowedKeys.includes(key))
    .map(
      (key) => `lesson has ${key}, but takes only ${allowedKeys.join(', ')}`,
    );
}

function isListOfFilledStrings(candidate) {
  return Array.isArray(candidate) && candidate.every(isFilledString);
}

function isFilledString(candidate) {
  return typeof candidate === 'string' && candidate.trim() !== '';
}
