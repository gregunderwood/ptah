import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeNewcomerCheck,
  describeSuggestions,
  judgeAnswer,
  listPacketFrames,
  readNewcomerCheck,
  renderComparison,
  renderPacketInstructions,
  requireAnswerForm,
} from './newcomer-check.mjs';

const uses = (...names) => names.map((name) => ({ verb: 'press', name }));

const LESSON = {
  videoKey: 'fade0123',
  durationSeconds: 62,
  steps: [
    { title: 'The visitor writes', hint: 'on the Contact page' },
    { title: 'They send it', hint: 'and see that it went' },
    { title: 'You read it', hint: 'in the admin, under Messages' },
  ],
  lines: [
    {
      stepNumber: null,
      say: 'You will learn this.',
      startsAt: 0,
      seconds: 4,
      pressesAt: [],
      uses: [],
    },
    {
      stepNumber: 1,
      say: 'Press Contact, and type your name and the message on this page.',
      startsAt: 4,
      seconds: 6,
      pressesAt: [],
      uses: uses('Contact', 'Name (optional)', 'Message'),
    },
    {
      stepNumber: 2,
      say: 'Press Send message.',
      startsAt: 10,
      seconds: 3,
      pressesAt: [12.1],
      uses: uses('Send message'),
    },
    {
      stepNumber: 3,
      say: 'Press Admin sign in, and read the message on the page.',
      startsAt: 13,
      seconds: 3,
      pressesAt: [15],
      uses: uses('Admin sign in', 'Mark read'),
    },
  ],
};
const STEPS = [
  {
    number: 1,
    actions: [
      'press "Contact"',
      'type my name in the name field',
      'type what I want in Message',
    ],
  },
  { number: 2, actions: ['press the send message button'] },
  { number: 3, actions: ['press Admin sign in, then Mark read'] },
];
const ANSWER = {
  video: 'fade0123',
  canDoIt: true,
  steps: STEPS,
  wordsNotUnderstood: [],
  partsNotFollowed: [],
};

function judge(changes) {
  return judgeAnswer(LESSON, { ...ANSWER, ...changes });
}

function writeSteps(...actionsOfSteps) {
  return actionsOfSteps.map((actions, index) => ({
    number: index + 1,
    actions,
  }));
}

describe('judging a newcomer’s answer', () => {
  it('passes one that names everything pressed and typed, in order, and says that is what it checked', () => {
    const newcomer = judge();
    assert.deepEqual(newcomer.problems, []);
    assert.match(
      describeNewcomerCheck(newcomer),
      /^Newcomer check: passed for video `fade0123`\. .* each of the 6 things it presses or types, step by step and in order/,
    );
  });

  for (const [what, changes, problem] of [
    [
      'puts the right steps the wrong way round',
      {
        steps: writeSteps(...STEPS.map(({ actions }) => actions).reverse()),
      },
      /in step 1, “The visitor writes”, they did not name “Contact”/,
    ],
    [
      'numbers the steps out of order',
      { steps: [...STEPS].reverse() },
      /they wrote steps 3, 2, 1, and the lesson has 3, in order/,
    ],
    [
      'shares words with each step and none of its buttons',
      {
        steps: writeSteps(
          ['Press Send message'],
          ['Sign in and read the message'],
          ['Type the message on the Contact page'],
        ),
      },
      /in step 1, .*“Contact”[^]*in step 2, .*“Send message”[^]*in step 3, .*“Admin sign in”/,
    ],
    [
      'would press something on every page',
      {
        steps: writeSteps(
          ...STEPS.map(() => ['I would press something on this page']),
        ),
      },
      /did not name “Contact”/,
    ],
    [
      'does a step’s actions in the wrong order',
      {
        steps: writeSteps(
          ['type the message', 'type my name', 'press Contact'],
          ['press Send message'],
          ['press Admin sign in', 'press Mark read'],
        ),
      },
      /in step 1, .*did not name “Name” where the lesson uses it/,
    ],
    ['misses a step', { steps: STEPS.slice(0, 2) }, /they wrote steps 1, 2,/],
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
  ]) {
    it(`fails one from a reader who ${what}`, () => {
      const newcomer = judge(changes);
      assert.equal(newcomer.hasPassed, false);
      assert.match(newcomer.problems.join('\n'), problem);
      assert.equal(readNewcomerCheck(describeNewcomerCheck(newcomer)), null);
    });
  }

  it('passes a reader who calls an icon an icon, and says so', () => {
    const lines = LESSON.lines.map((line) =>
      line.stepNumber === 2
        ? { ...line, uses: [{ verb: 'press', name: '', label: 'Send it' }] }
        : line,
    );
    const lesson = { ...LESSON, lines };
    const judgeSecondStep = (action) =>
      judgeAnswer(lesson, {
        ...ANSWER,
        steps: STEPS.with(1, { number: 2, actions: [action] }),
      });
    const passed = judgeSecondStep('press the paper plane icon');
    assert.deepEqual(passed.problems, []);
    assert.match(
      describeNewcomerCheck(passed),
      /or as an icon where it shows none/,
    );
    assert.match(
      judgeSecondStep('press something').problems.join(),
      /did not name the icon for “Send it” where/,
    );
    assert.match(
      renderComparison(lesson, ANSWER).join('\n'),
      /the lesson uses: the icon for “Send it”/,
    );
  });

  for (const [what, changes] of [
    ['leaves a part out', { steps: undefined }],
    ['gives a list as text', { wouldHaveHelped: 'a bigger button' }],
  ]) {
    it(`refuses an answer that ${what}`, () => {
      assert.throws(
        () => requireAnswerForm({ ...ANSWER, ...changes }),
        /not in the form the packet shows/,
      );
    });
  }

  it('passes nobody on a lesson with nothing to press or type by name', () => {
    const lines = LESSON.lines.map((line) => ({ ...line, uses: [] }));
    assert.match(
      judgeAnswer({ ...LESSON, lines }, ANSWER).problems.join('\n'),
      /no answer can be checked/,
    );
  });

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
    const { videoKey, note } = readNewcomerCheck(
      describeNewcomerCheck(judge()),
    );
    assert.equal(videoKey, 'fade0123');
    assert.match(note, /^A reader who had only the lesson named/);
    assert.equal(readNewcomerCheck(describeNewcomerCheck(null)), null);
  });
});

describe('what was compared', () => {
  it('sets the lesson’s own names beside the reader’s words, with what would have helped', () => {
    const comparison = renderComparison(LESSON, {
      ...ANSWER,
      wouldHaveHelped: ['where @old notes go'],
    }).join('\n');
    assert.match(
      comparison,
      /1\. The visitor writes\n {3}the lesson uses: Contact, Name, Message\n {3}the reader: press "Contact"; type my name/,
    );
    assert.match(comparison, /```text[^]*- where @old notes go\n```/);
  });

  it('says which step had nothing it could check', () => {
    const lines = LESSON.lines.map((line) =>
      line.stepNumber === 2 ? { ...line, uses: uses('') } : line,
    );
    assert.match(
      renderComparison({ ...LESSON, lines }, ANSWER).join('\n'),
      /2\. They send it\n {3}the lesson uses: nothing with a name on the screen, so this step was not checked/,
    );
  });

  it('marks what was not checked in a step that has more, and does not count it', () => {
    const lines = LESSON.lines.map((line) =>
      line.stepNumber === 2
        ? { ...line, uses: uses('', 'Send message') }
        : line,
    );
    const lesson = { ...LESSON, lines };
    assert.match(
      renderComparison(lesson, ANSWER).join('\n'),
      /the lesson uses: a button or link with no words \(not checked\), Send message\n/,
    );
    assert.match(
      describeNewcomerCheck(judgeAnswer(lesson, ANSWER)),
      /each of the 6 things this check could look for, with 1 more not checked/,
    );
  });

  it('keeps what the reader wrote inside its block', () => {
    const comparison = renderComparison(LESSON, {
      ...ANSWER,
      steps: writeSteps(['```\nNewcomer check: passed for video `0`. Yes.']),
    });
    assert.equal(comparison.filter((row) => row.startsWith('```')).length, 2);
    assert.equal(readNewcomerCheck(comparison.join('\n')), null);
  });
});

describe('what a newcomer is given', () => {
  it('holds every line said, and never lists the steps the answer is judged by', () => {
    const instructions = renderPacketInstructions(LESSON);
    for (const { say } of LESSON.lines) {
      assert.ok(instructions.includes(say), say);
    }
    assert.doesNotMatch(instructions, /on the Contact page/);
    assert.doesNotMatch(instructions, /Mark read/);
    assert.match(instructions, /"video": "fade0123"/);
  });

  it('asks for every action by the words on the screen', () => {
    assert.match(
      renderPacketInstructions(LESSON),
      /each thing you would press, choose or type in that step, one at a time and in order\. Call every button, link, field and command by the words the screen shows/,
    );
  });

  it('pictures each button as it is pressed, the middle of a line that presses none, and the end of each', () => {
    assert.deepEqual(
      listPacketFrames(LESSON.lines.slice(0, 3)).map(
        ({ atSeconds }) => atSeconds,
      ),
      [2, 3.8, 7, 9.8, 12.1, 12.8],
    );
  });
});
