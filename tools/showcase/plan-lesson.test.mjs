import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkLesson, findMissingLesson } from './plan-lesson.mjs';
import { renderPlanComment, validatePlan } from './showcase-plan.mjs';
import { PLAN as FULL_PLAN } from './storyboard-fixtures.mjs';

const PLAN = { ...FULL_PLAN, evidence: [FULL_PLAN.evidence[0]] };

const LESSON = {
  audience: 'Somebody who has never configured a node.',
  outcome: 'Choose a level and send it.',
  words: ['a node'],
  steps: ['Choose a level', 'Send it'],
  script: 'e2e/walkthroughs/configure-a-node.lesson.walk.ts',
};

describe('the lesson in a plan', () => {
  it('says who it is for, what they will be able to do and the steps', () => {
    const comment = renderPlanComment({ ...PLAN, lesson: LESSON });
    assert.match(comment, /### Lesson\n\nFor Somebody who has never/);
    assert.match(
      comment,
      /\*\*Afterwards they can:\*\* Choose a level and send it\./,
    );
    assert.match(comment, /1\. Choose a level\n2\. Send it/);
    assert.match(comment, /Recorded by `ptah lesson` from `e2e/);
  });

  it('may be one sentence on why there is none', () => {
    const lesson = { whyNone: 'Nothing a person does changes.' };
    assert.deepEqual(checkLesson(lesson), []);
    assert.match(
      renderPlanComment({ ...PLAN, lesson }),
      /### Lesson\n\nNone: Nothing a person does changes\./,
    );
    assert.deepEqual(checkLesson({ whyNone: '' }), [
      'lesson.whyNone must be one sentence',
    ]);
  });

  it('is asked for in a new plan, while a plan posted before lessons still reads', () => {
    assert.match(findMissingLesson(PLAN)[0], /^lesson is missing/);
    assert.deepEqual(validatePlan(PLAN), []);
    assert.doesNotMatch(renderPlanComment(PLAN), /### Lesson/);
  });

  it('is not asked for where there is no showcase', () => {
    assert.deepEqual(findMissingLesson({ ...PLAN, noShowcase: true }), []);
  });

  it('refuses an issue number, since a lesson never says one', () => {
    assert.match(
      checkLesson({ ...LESSON, outcome: 'Use what #78 added.' })[0],
      /lesson names #78/,
    );
  });

  it('names each part that is missing', () => {
    const problems = checkLesson({ steps: [], words: 'none' }).join('\n');
    for (const field of ['audience', 'outcome', 'words', 'steps', 'script']) {
      assert.match(problems, new RegExp(`lesson\\.${field} must`));
    }
  });
});
