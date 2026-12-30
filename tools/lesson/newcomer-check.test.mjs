import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeNewcomerCheck,
  describeSuggestions,
  judgeAnswer,
  listPacketFrames,
  readNewcomerCheck,
  renderPacketInstructions,
} from './newcomer-check.mjs';

const LESSON = {
  videoKey: 'fade0123',
  durationSeconds: 62,
  steps: [
    { title: 'Type the note', hint: 'in the field under the list' },
    { title: 'Add it', hint: 'and see it join the list' },
  ],
  lines: [
    {
      stepNumber: null,
      say: 'You will learn this.',
      startsAt: 0,
      seconds: 4,
      pressesAt: [],
    },
    {
      stepNumber: 1,
      say: 'Type the note here.',
      startsAt: 4,
      seconds: 6,
      pressesAt: [],
    },
    {
      stepNumber: 2,
      say: 'Press Add note.',
      startsAt: 10,
      seconds: 3,
      pressesAt: [12.1],
    },
  ],
};
const ANSWER = {
  video: 'fade0123',
  canDoIt: true,
  steps: ['Write my note in the box', 'Press the Add button'],
  wordsNotUnderstood: [],
  partsNotFollowed: [],
};

function judge(changes) {
  return judgeAnswer(LESSON, { ...ANSWER, ...changes });
}

describe('judging a newcomer’s answer', () => {
  it('passes one that names every step in order, in their own words', () => {
    const newcomer = judge();
    assert.equal(newcomer.hasPassed, true);
    assert.match(
      describeNewcomerCheck(newcomer),
      /^Newcomer check: passed for video `fade0123`\. .* all 2 steps, in order/,
    );
  });

  for (const [what, changes, problem] of [
    ['misses a step', { steps: ['Write my note'] }, /they named one step/],
    [
      'puts the steps the wrong way round',
      { steps: ['Press the button', 'Look in the field'] },
      /their step 2, “Look in the field”, is not “Add it”/,
    ],
    [
      'met a word they did not know',
      { wordsNotUnderstood: ['trellis'] },
      /did not understand “trellis”/,
    ],
    [
      'lost the thread',
      { partsNotFollowed: ['0:10, where the button is'] },
      /lost the thread: 0:10/,
    ],
    ['could not do it', { canDoIt: false }, /could not do it themselves/],
    [
      'watched an earlier video',
      { video: '00000000' },
      /the lesson is now fade0123, so ask again/,
    ],
    ['left a part out', { steps: undefined }, /the answer needs video/],
  ]) {
    it(`fails one from a reader who ${what}`, () => {
      const newcomer = judge(changes);
      assert.equal(newcomer.hasPassed, false);
      assert.match(newcomer.problems.join('\n'), problem);
      assert.equal(readNewcomerCheck(describeNewcomerCheck(newcomer)), null);
    });
  }

  it('passes one from a reader who managed and says what would have helped, and passes that on', () => {
    const wouldHaveHelped = ['0:12, what happens to old notes'];
    assert.equal(judge({ wouldHaveHelped }).hasPassed, true);
    assert.match(
      describeSuggestions({ ...ANSWER, wouldHaveHelped }),
      /managed without it:\n- 0:12, what happens to old notes$/,
    );
    assert.equal(describeSuggestions(ANSWER), '');
  });

  it('reads a pass back from the comment, with the video it was for', () => {
    assert.deepEqual(readNewcomerCheck(describeNewcomerCheck(judge())), {
      hasPassed: true,
      videoKey: 'fade0123',
      note: 'A reader who had only the lesson named all 2 steps, in order, and met no word they did not understand.',
    });
    assert.equal(readNewcomerCheck(describeNewcomerCheck(null)), null);
  });
});

describe('what a newcomer is given', () => {
  it('holds every line said, and never lists the steps the answer is judged by', () => {
    const instructions = renderPacketInstructions(LESSON);
    for (const { say } of LESSON.lines) {
      assert.ok(instructions.includes(say), say);
    }
    assert.doesNotMatch(instructions, /in the field under the list/);
    assert.match(instructions, /"video": "fade0123"/);
  });

  it('asks for one entry a numbered step, so a careful reader is not failed for splitting one', () => {
    assert.match(
      renderPacketInstructions(LESSON),
      /one entry for each number, holding everything you would do in it/,
    );
  });

  it('pictures each button as it is pressed, the middle of a line that presses none, and the end of each', () => {
    assert.deepEqual(
      listPacketFrames(LESSON.lines).map(({ atSeconds }) => atSeconds),
      [2, 3.8, 7, 9.8, 12.1, 12.8],
    );
  });
});
