import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeMarks,
  hasMarkSteps,
  placeSteps,
  readPrintedText,
} from './terminal-marks.mjs';
import { parseTypedSteps } from './typed-steps.mjs';

function printed(seconds, text) {
  return { seconds, type: 'o', text };
}

// A prompt, ls typed and answered, then a slow command whose echo readline wraps, then a menu answered by a key.
const RECORDED_EVENTS = [
  printed(0.2, '\u001b[?2004h\u001b[1;32m$\u001b[0m '),
  printed(0.8, 'ls -l'),
  printed(1.1, '\r\n'),
  printed(1.2, 'a.txt\r\n$ '),
  printed(2.6, 'sleep 9; ec'),
  printed(2.7, 'h \ro done'),
  printed(3, '\r\n'),
  printed(11, 'done\r\n'),
  printed(11.1, 'Pick one: <Ok>'),
  printed(13.1, '\u001b[7mjoin\u001b[0m'),
];

const STEPS = `wait $
say Lists the files.
type ls -l
wait a.txt
pause 1
say Then a slow one.
type sleep 9; echo done
timelapse done
wait <Ok>
pause 2
key Down
say Picked.
`;

function place(stepsText, events = RECORDED_EVENTS) {
  return placeSteps({ events }, parseTypedSteps(stepsText).steps);
}

describe('reading what a recording printed', () => {
  it('drops colour codes and readline’s line redrawing, keeping where each character came from', () => {
    const text = readPrintedText([
      printed(0, '\u001b[1;32m$\u001b[0m ec'),
      printed(1, 'h \ro'),
      { seconds: 2, type: 'i', text: 'typed' },
    ]);
    assert.equal(text.text, '$ echo');
    assert.deepEqual(text.eventIndexes, [0, 0, 0, 0, 1, 1]);
  });
});

describe('placing a step script on a recording', () => {
  it('says each caption where the step before it was seen, after its pauses', () => {
    assert.deepEqual(
      place(STEPS).captions.map((caption) => [
        caption.fromMilliseconds,
        caption.text,
        caption.line,
      ]),
      [
        [200, 'Lists the files.', 2],
        [2200, 'Then a slow one.', 6],
        [13100, 'Picked.', 12],
      ],
    );
  });

  it('squeezes a long timelapse from the Enter’s new line until its text appears, with the walkthroughs’ label', () => {
    assert.deepEqual(place(STEPS).timelapses, [
      {
        fromMilliseconds: 3000,
        toMilliseconds: 11000,
        speed: 4,
        label: '⏩ 8 s later',
        line: 8,
      },
    ]);
  });

  it('finds a typed answer in its echo and Enter, not in the menu printed before it', () => {
    const steps =
      'wait Choose\nsay Picks the first.\ntype 1\nsay Picked.\ntimelapse installed\n';
    const marks = place(steps, [
      printed(0.5, 'Choose:\r\n'),
      printed(0.6, ' 1) new\r\n 2) join\r\n> '),
      printed(4, '1'),
      printed(4.3, '\r\n'),
      printed(9.3, 'installed\r\n'),
    ]);
    assert.deepEqual(
      marks.captions.map((caption) => caption.fromMilliseconds),
      [500, 4000],
    );
    assert.deepEqual(
      marks.timelapses.map((timelapse) => [
        timelapse.fromMilliseconds,
        timelapse.toMilliseconds,
      ]),
      [[4300, 9300]],
    );
  });

  it('places a secret, which is not echoed, at the first output once its pauses have passed', () => {
    const marks = place(
      'wait Password:\npause 1\ntype-secret DEMO_PASSWORD\nsay Signed in.\n',
      [
        printed(0.5, 'Password: '),
        printed(2, '\r\n'),
        printed(2.4, 'Signed in.\r\n'),
      ],
    );
    assert.deepEqual(
      marks.captions.map((caption) => caption.fromMilliseconds),
      [2000],
    );
  });

  it('plays a timelapse too short to squeeze as recorded, and says so', () => {
    const steps = 'type sleep 9; echo done\ntimelapse done\n';
    const events = [
      printed(0, 'sleep 9; echo done'),
      printed(0.3, '\r\n'),
      printed(2.3, 'done\r\n'),
    ];
    const marks = place(steps, events);
    assert.deepEqual(marks.timelapses, []);
    assert.deepEqual(describeMarks(marks, parseTypedSteps(steps).steps), [
      '  line 2: timelapse too short to squeeze, played as recorded',
    ]);
  });

  it('describes each mark in the order of its steps', () => {
    const marks = place(STEPS);
    assert.deepEqual(describeMarks(marks, parseTypedSteps(STEPS).steps), [
      '  line 2: say at 0.2 s  “Lists the files.”',
      '  line 6: say at 2.2 s  “Then a slow one.”',
      '  line 8: timelapse from 3.0 s to 11.0 s, squeezed with "⏩ 8 s later"',
      '  line 12: say at 13.1 s  “Picked.”',
    ]);
  });
});

describe('refusing steps the recording does not match', () => {
  it('names the line of a type whose echo is not there', () => {
    assert.throws(
      () => place('wait $\ntype rm -rf build\n'),
      /^Error: line 2: type "rm -rf build" is not in the recording after line 1, seen at 0\.2 s, so the steps do not match it$/,
    );
  });

  it('refuses a wait whose text was printed only before the step before it', () => {
    assert.throws(
      () => place('wait done\nwait a.txt\n'),
      /line 2: wait "a\.txt" is not in the recording after line 1, seen at/,
    );
  });

  it('names the start of the recording when the first step is not found', () => {
    assert.throws(
      () => place('wait Password:\n'),
      /line 1: wait "Password:" is not in the recording from its start/,
    );
  });
});

describe('knowing whether a script has marks to place', () => {
  it('needs a say or a timelapse', () => {
    assert.equal(
      hasMarkSteps(parseTypedSteps('wait $\ntype ls\n').steps),
      false,
    );
    assert.equal(hasMarkSteps(parseTypedSteps('say Hello.\n').steps), true);
    assert.equal(hasMarkSteps(parseTypedSteps('timelapse $\n').steps), true);
  });
});
