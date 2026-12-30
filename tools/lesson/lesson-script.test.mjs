import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { buildLessonScript, findField } from './lesson-fixtures.mjs';
import {
  assertLessonScript,
  findPhrasePosition,
  line,
  listLessonLines,
  outline,
  runCommand,
  step,
} from './lesson-script.mjs';

function buildScriptSaying(say, actions = []) {
  return buildLessonScript({
    steps: [step('Type it', 'here', [line(say, actions)])],
  });
}

describe('a lesson script', () => {
  it('plays the outcome, the words, the steps in short, each step, what can go wrong and the recap', () => {
    assert.deepEqual(
      listLessonLines(buildLessonScript()).map(({ id }) => id),
      [
        'outcome',
        'word-1',
        'overview',
        'step-1-1',
        'step-2-1',
        'step-2-2',
        'trouble-1',
        'recap',
      ],
    );
  });

  it('says plainly what does not work yet, before the first step', () => {
    const lines = listLessonLines(
      buildLessonScript({
        notYet: { say: 'The button is off for now.', lead: 'Not on yet.' },
      }),
    );
    assert.equal(lines[3].id, 'notice');
    assert.equal(lines[3].label, 'Before you start');
    assert.equal(lines[4].label, 'Step 1 of 2');
  });

  it('takes a script with every part', () => {
    const script = buildLessonScript();
    assert.equal(assertLessonScript(script), script);
  });

  for (const [what, say] of [
    ['an issue number', 'This closes #78 for good.'],
    ['a pull request', 'As pull request 78 says, press it.'],
    ['a commit id', 'Since 5e9683a you can press it.'],
    ['a test file', 'It is checked by notes.spec.ts today.'],
  ]) {
    it(`refuses a line that speaks ${what}`, () => {
      assert.throws(
        () => assertLessonScript(buildScriptSaying(say)),
        /step-1-1 (names|gives) /,
      );
    });
  }

  it('refuses an issue number written on a card but never spoken', () => {
    assert.throws(
      () =>
        assertLessonScript(
          buildLessonScript({
            notYet: { say: 'It is off for now.', lead: 'Waits for #187.' },
          }),
        ),
      /notice's card names #187/,
    );
  });

  it('refuses an action timed to words its line never says', () => {
    assert.throws(
      () =>
        assertLessonScript(
          buildScriptSaying('Type the note.', [
            outline(findField, { at: 'the button' }),
          ]),
        ),
      /step-1-1 never says “the button”/,
    );
  });

  it('refuses a command that shares its line with an action on the page', () => {
    assert.throws(
      () =>
        assertLessonScript(
          buildScriptSaying('Run this, then look.', [
            runCommand('notes list'),
            outline(findField),
          ]),
        ),
      /split it into two lines/,
    );
  });

  it('refuses a recap with fewer sentences than there are steps to show', () => {
    assert.throws(
      () => assertLessonScript(buildLessonScript({ recap: 'Add it.' })),
      /recap needs a sentence for each of the 2 steps/,
    );
  });

  it('refuses a script that takes over three minutes to say', () => {
    const longLine = 'word '.repeat(500).trim();
    assert.throws(
      () => assertLessonScript(buildScriptSaying(longLine)),
      /over the 180 s a lesson may run/,
    );
  });

  it('names every missing part at once', () => {
    assert.throws(
      () => assertLessonScript({ name: 'Add A Note' }),
      (error) =>
        ['kebab-case', 'title is missing', 'steps must', 'trouble must'].every(
          (part) => error.message.includes(part),
        ),
    );
  });
});

describe('findPhrasePosition', () => {
  it('counts in words, whatever the capitals and punctuation', () => {
    assert.equal(findPhrasePosition('Now, press “Add note”.', 'add note'), 2);
    assert.equal(findPhrasePosition('Now, press it.', 'add'), -1);
  });
});
