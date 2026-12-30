// What a lesson's script is made of: the words said, in five parts, and what the picture does as they are said.

import { findUnteachableWords } from './lesson-words.mjs';
import { splitSentences } from '../showcase/markdown-text.mjs';
import { countWords } from '../showcase/pacing.mjs';
import { splitWords } from './word-times.mjs';

export const LESSON_SECONDS_AT_MOST = 180;
export const WORDS_SAID_PER_SECOND = 2.7;

export const LESSON_PARTS = {
  outcome: 'outcome',
  words: 'words',
  overview: 'overview',
  notice: 'notice',
  step: 'step',
  trouble: 'trouble',
  recap: 'recap',
};

const PART_LABELS = {
  [LESSON_PARTS.notice]: 'Before you start',
  [LESSON_PARTS.trouble]: 'If something goes wrong',
  [LESSON_PARTS.recap]: 'Recap',
};

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const WORDS_EXPLAINED_AT_MOST = 3;

// say is one spoken line, a sentence or two about one thing; actions are what the picture does while it is said.
export function line(say, actions = [], options = {}) {
  return { say, actions, isWholePage: options.wholePage ?? false };
}

export function step(title, hint, lines) {
  return { title, hint, lines };
}

// target finds what is outlined, or is a list of them when a line names more than one.
// at names the words an action happens on. Left out, it happens as the line starts, or for a press, once it has been said.
export function outline(target, options = {}) {
  return { verb: 'outline', target, at: options.at ?? null };
}

export function press(target, options = {}) {
  return {
    verb: 'press',
    target,
    at: options.at ?? null,
    until: options.until ?? null,
  };
}

export function typeText(target, text, options = {}) {
  return { verb: 'typeText', target, text, at: options.at ?? null };
}

export function choose(target, option, options = {}) {
  return { verb: 'choose', target, option, at: options.at ?? null };
}

// Changes the page as something outside it would, such as another person's click, and shows what that did.
export function change(act, options = {}) {
  return { verb: 'change', act, at: options.at ?? null };
}

export function goTo(address, options = {}) {
  return { verb: 'goTo', address, at: options.at ?? null };
}

// A drawn terminal, since a lesson never opens one of its own.
export function runCommand(command, options = {}) {
  return {
    verb: 'runCommand',
    command,
    title: options.title ?? 'In a terminal',
    prompt: options.prompt ?? '$',
    output: options.output ?? '',
    at: options.at ?? null,
    outputAt: options.outputAt ?? null,
  };
}

// Every spoken line in the order it plays, each with its part, its label in the bar and its card, if it is said over one.
export function listLessonLines(script) {
  return [
    {
      id: 'outcome',
      part: LESSON_PARTS.outcome,
      ...describeCardLine(script.outcome, {
        kind: 'title',
        title: script.title,
        subtitle: script.subtitle ?? 'A short lesson',
      }),
    },
    ...script.words.map((word, index) => ({
      id: `word-${index + 1}`,
      part: LESSON_PARTS.words,
      ...describeCardLine(word.say, {
        kind: 'word',
        word: word.word,
        meaning: word.meaning,
        boxes: word.boxes ?? [],
      }),
    })),
    {
      id: 'overview',
      part: LESSON_PARTS.overview,
      ...describeCardLine(script.overview, {
        kind: 'steps',
        title: script.overviewTitle ?? describeStepCount(script.steps.length),
        items: listStepItems(script.steps),
      }),
    },
    ...(script.notYet ? [describeNotice(script.notYet)] : []),
    ...script.steps.flatMap((lessonStep, stepIndex) =>
      lessonStep.lines.map((stepLine, lineIndex) => ({
        id: `step-${stepIndex + 1}-${lineIndex + 1}`,
        part: LESSON_PARTS.step,
        stepNumber: stepIndex + 1,
        label: `Step ${stepIndex + 1} of ${script.steps.length}`,
        ...describePictureLine(stepLine),
      })),
    ),
    ...script.trouble.map((troubleLine, index) => ({
      id: `trouble-${index + 1}`,
      part: LESSON_PARTS.trouble,
      label: PART_LABELS[LESSON_PARTS.trouble],
      ...describePictureLine(troubleLine),
    })),
    {
      id: 'recap',
      part: LESSON_PARTS.recap,
      ...describeCardLine(script.recap, {
        kind: 'steps',
        title: script.recapTitle ?? script.title,
        items: listStepItems(script.steps),
      }),
      label: PART_LABELS[LESSON_PARTS.recap],
    },
  ];
}

// A line that runs a command is said over a drawn terminal, not over the page.
function describePictureLine(pictureLine) {
  const command = pictureLine.actions.find(isCommand);
  if (!command) return pictureLine;
  const { title, prompt, output } = command;
  return {
    ...pictureLine,
    isWholePage: true,
    card: { kind: 'terminal', title, prompt, command: command.command, output },
  };
}

function isCommand(action) {
  return action.verb === 'runCommand';
}

function describeCardLine(say, card) {
  return { label: '', say, actions: [], isWholePage: true, card };
}

function describeNotice(notYet) {
  return {
    id: 'notice',
    part: LESSON_PARTS.notice,
    ...describeCardLine(notYet.say, {
      kind: 'notice',
      title: PART_LABELS[LESSON_PARTS.notice],
      lead: notYet.lead,
      detail: notYet.detail ?? '',
    }),
    label: PART_LABELS[LESSON_PARTS.notice],
  };
}

function listStepItems(steps) {
  return steps.map(({ title, hint }) => ({ title, hint }));
}

const COUNTS_IN_WORDS = [
  '',
  'One step',
  'Two steps',
  'Three steps',
  'Four steps',
  'Five steps',
];

function describeStepCount(count) {
  return COUNTS_IN_WORDS[count] ?? `${count} steps`;
}

// Everything a viewer hears or reads that the script wrote, for the check on what a lesson may name.
function listShownTexts(script) {
  return listLessonLines(script).flatMap((lessonLine) => [
    { where: lessonLine.id, text: lessonLine.say },
    ...listCardTexts(lessonLine.card).map((text) => ({
      where: `${lessonLine.id}'s card`,
      text,
    })),
  ]);
}

function listCardTexts(card) {
  if (!card) return [];
  return [
    card.title,
    card.command,
    card.output,
    card.subtitle,
    card.word,
    card.meaning,
    card.lead,
    card.detail,
    ...(card.items ?? []).flatMap(({ title, hint }) => [title, hint]),
    ...(card.boxes ?? []).flatMap(({ name, does }) => [name, does]),
  ].filter(Boolean);
}

export function assertLessonScript(script) {
  const shapeProblems = findShapeProblems(script);
  const problems =
    shapeProblems.length > 0
      ? shapeProblems
      : [
          ...listShownTexts(script).flatMap(({ where, text }) =>
            findUnteachableWords(text).map((problem) => `${where} ${problem}`),
          ),
          ...listLessonLines(script).flatMap(findTimingProblems),
          ...listLessonLines(script).flatMap(findActionProblems),
          ...findListProblems(script),
          ...findLengthProblems(script),
        ];
  if (problems.length === 0) return script;
  throw new Error(
    `the lesson ${script?.name ?? ''} cannot be recorded:\n- ${problems.join('\n- ')}`,
  );
}

function findShapeProblems(script) {
  const problems = [];
  if (!KEBAB_CASE.test(script.name ?? '')) {
    problems.push('name must be kebab-case, such as add-a-note');
  }
  for (const field of ['title', 'startAt', 'outcome', 'overview', 'recap']) {
    if (!isFilledString(script[field])) problems.push(`${field} is missing`);
  }
  if (
    !Array.isArray(script.words) ||
    script.words.length > WORDS_EXPLAINED_AT_MOST
  ) {
    problems.push(
      `words must list the words to know, ${WORDS_EXPLAINED_AT_MOST} at most, or none`,
    );
  }
  for (const word of script.words ?? []) {
    if (![word.word, word.meaning, word.say].every(isFilledString)) {
      problems.push('each word needs word, meaning and say');
    }
  }
  if (!isFilledList(script.steps)) problems.push('steps must list the task');
  for (const lessonStep of script.steps ?? []) {
    if (!isFilledString(lessonStep.title) || !isFilledList(lessonStep.lines)) {
      problems.push('each step needs a title and at least one line');
    }
  }
  if (!isFilledList(script.trouble)) {
    problems.push(
      'trouble must say what can go wrong, and what to do about it',
    );
  }
  if (
    script.notYet &&
    ![script.notYet.say, script.notYet.lead].every(isFilledString)
  ) {
    problems.push('notYet needs say and lead');
  }
  return problems;
}

function findActionProblems({ id, actions }) {
  if (!actions.some(isCommand) || actions.length === 1) return [];
  return [
    `${id} runs a command and does something else, so split it into two lines`,
  ];
}

function findTimingProblems({ id, say, actions }) {
  return actions
    .flatMap((action) => [action.at, action.outputAt])
    .filter((phrase) => phrase && findPhrasePosition(say, phrase) === -1)
    .map(
      (phrase) => `${id} never says “${phrase}”, so nothing can happen on it`,
    );
}

// Counts in words, so a phrase is found whatever its capitals or punctuation.
export function findPhrasePosition(say, phrase) {
  const saidWords = splitWords(say).map(({ word }) => word.toLowerCase());
  const phraseWords = splitWords(phrase).map(({ word }) => word.toLowerCase());
  if (phraseWords.length === 0) return -1;
  return saidWords.findIndex((unused, position) =>
    phraseWords.every(
      (phraseWord, offset) => saidWords[position + offset] === phraseWord,
    ),
  );
}

// Each step in a list appears as its own sentence starts, so the list needs one for each.
function findListProblems(script) {
  return ['overview', 'recap']
    .filter(
      (field) => splitSentences(script[field]).length < script.steps.length,
    )
    .map(
      (field) =>
        `${field} needs a sentence for each of the ${script.steps.length} steps, since each appears as its sentence is said`,
    );
}

function findLengthProblems(script) {
  const wordCount = listLessonLines(script).reduce(
    (sum, { say }) => sum + countWords(say),
    0,
  );
  const seconds = Math.round(wordCount / WORDS_SAID_PER_SECOND);
  if (seconds <= LESSON_SECONDS_AT_MOST) return [];
  return [
    `its ${wordCount} words take about ${seconds} s to say, over the ${LESSON_SECONDS_AT_MOST} s a lesson may run`,
  ];
}

function isFilledString(candidate) {
  return typeof candidate === 'string' && candidate.trim() !== '';
}

function isFilledList(candidate) {
  return Array.isArray(candidate) && candidate.length > 0;
}
