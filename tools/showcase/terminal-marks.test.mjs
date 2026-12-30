import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CAPTION_SHOWN_MILLISECONDS_AT_LEAST,
  delayOutput,
  describeMarks,
  hasMarkSteps,
  placeSteps,
  readPrintedText,
} from './terminal-marks.mjs';
import { buildSession } from './terminal-session.mjs';
import { parseCommandLines, parseTypedSteps } from './typed-steps.mjs';

function printed(seconds, text) {
  return { seconds, type: 'o', text };
}

// A prompt, ls typed and answered, then a slow command whose echo readline wraps, then a menu answered by a key.
const RECORDED_EVENTS = [
  printed(0.2, '\u001b[?2004h\u001b[1;32m$\u001b[0m '),
  printed(0.8, 'ls -l'),
  printed(1.1, '\r\n'),
  printed(1.2, 'a.txt\r\n$ '),
  printed(2.7, 'sleep 9; ec'),
  printed(2.8, 'h \ro done'),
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
      printed(0.5, 'sleep 9; echo done'),
      printed(0.8, '\r\n'),
      printed(2.8, 'done\r\n'),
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

// Recorded in a 100-column bash pty: echo and x's typed a key at a time or pasted, so that $ and the line end just before, at or after the right margin.
function readMarginRecording(lineLength, howEntered) {
  return JSON.parse(
    readFileSync(
      new URL(
        `./terminal-marks-recordings/margin-${lineLength}-${howEntered}.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  );
}

describe('a typed line in a real recording', () => {
  const marginCases = [97, 98, 99].flatMap((lineLength) =>
    ['typed', 'pasted'].map((howEntered) => ({ lineLength, howEntered })),
  );
  for (const { lineLength, howEntered } of marginCases) {
    it(`finds a ${howEntered} line of ${lineLength} characters after the prompt, which readline redraws when it ends at the margin`, () => {
      const typedLine = `echo ${'x'.repeat(lineLength - 'echo '.length)}`;
      const session = readMarginRecording(lineLength, howEntered);
      const marks = placeSteps(
        session,
        parseTypedSteps(`wait $\ntype ${typedLine}\nsay Echoed.\n`).steps,
      );
      const enterEvent = session.events.find((event) =>
        event.text.includes('\r\n'),
      );
      assert.ok(marks.captions[0].fromMilliseconds < enterEvent.seconds * 1000);
      assert.ok(marks.captions[0].fromMilliseconds > 500);
    });
  }
});

describe('a line a program redraws', () => {
  it('keeps the first character of a line drawn after moving up and clearing, as a progress line is', () => {
    const marks = place('type ./build\nwait Done: 3 files\nsay Built.\n', [
      printed(0.6, './build'),
      printed(0.9, '\r\n'),
      printed(1, 'Working 1/3\r\n'),
      printed(2, '\u001b[A\u001b[KDone: 3 files\r\n'),
    ]);
    assert.deepEqual(
      marks.captions.map((caption) => caption.fromMilliseconds),
      [2000],
    );
  });
});

describe('a key that prints nothing', () => {
  it('is placed when it was pressed, so the line typed after it is still found', () => {
    const marks = place(
      'wait Name:\nkey Tab\nsay Tabbed.\ntype bob\nsay Named.\n',
      [
        printed(0.5, 'Name: '),
        printed(1, 'b'),
        printed(1.1, 'o'),
        printed(1.2, 'b'),
        printed(1.5, '\r\n'),
      ],
    );
    assert.deepEqual(
      marks.captions.map((caption) => caption.fromMilliseconds),
      [500, 1500],
    );
  });
});

describe('a short typed answer', () => {
  it('is not found at the end of a word printed before it was typed', () => {
    const marks = place(
      'wait Wipe the disk?\nsay Asks first.\ntype y\nsay Answered.\ntimelapse wiped\n',
      [
        printed(0.5, 'Wipe the disk?\r\n'),
        printed(
          0.6,
          'This erases everything on the gateway\r\nType y to go on: ',
        ),
        printed(4, 'y'),
        printed(4.3, '\r\n'),
        printed(9.3, 'wiped\r\n'),
      ],
    );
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

  it('is not found in output printed before the runner could have typed it', () => {
    assert.throws(
      () =>
        place('wait Ready\ntype go\n', [
          printed(0.5, 'Ready\r\n'),
          printed(0.6, 'go\r\n'),
        ]),
      /line 2: type "go" is not in the recording after line 1/,
    );
  });
});

describe('start and stop', () => {
  const CUT_STEPS =
    'say It lists.\nwait a.txt\nstart\nsay It works.\nwait done\nstop\nsay Never seen.\n';

  it('mark the stretch that plays, each at the step before it', () => {
    assert.deepEqual(place(CUT_STEPS).cut, {
      startMilliseconds: 1200,
      startLine: 3,
      stopMilliseconds: 2800,
      stopLine: 6,
    });
  });

  for (const [moment, stepsText, message] of [
    [
      'the start',
      'start\nwait a.txt\nstop\n',
      /line 3: warning: .* the moment line 1 starts it, so nothing is cut/,
    ],
    [
      'the recording’s own start',
      'stop\n',
      /line 1: warning: .* the moment the recording starts, so nothing is cut/,
    ],
  ]) {
    it(`cut nothing when the stop lands on the moment of ${moment}, naming the line`, () => {
      const { steps } = parseTypedSteps(stepsText);
      const session = { events: [printed(0.5, 'a.txt\r\ndone\r\n')] };

      const marks = placeSteps(session, steps);

      assert.equal(marks.cut, undefined);
      assert.match(describeMarks(marks, steps).join('\n'), message);
    });
  }

  it('name the lines they cut away', () => {
    const described = describeMarks(
      place(CUT_STEPS),
      parseTypedSteps(CUT_STEPS).steps,
    ).join('\n');

    assert.match(described, /line 1: .*“It lists\.”, cut away/);
    assert.match(described, /line 3: the video starts at 1\.2 s/);
    assert.match(described, /line 6: the video stops at 2\.8 s/);
    assert.match(described, /line 7: .*“Never seen\.”, cut away/);
    assert.doesNotMatch(described, /“It works\.”, cut away/);
  });

  for (const [problem, stepsText, message] of [
    ['a second start', 'start\nstart\n', /line 2: a recording has one start/],
    ['a stop first', 'stop\nstart\n', /line 1: stop comes after start/],
    ['words after one', 'start here\n', /line 1: start takes nothing after it/],
  ]) {
    it(`refuse ${problem}`, () => {
      assert.throws(() => parseTypedSteps(stepsText), message);
    });
  }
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

describe('placing lines on a plain command', () => {
  it('never takes a word of the command shown above the output for a mark in it', () => {
    const session = buildSession({
      id: 'package',
      commandWords: ['make', 'package'],
      recording: {
        exitCode: 0,
        events: [printed(0.5, 'compiling\r\n'), printed(2, 'package\r\n')],
      },
      environment: {},
      startedAt: '2026-01-01T00:00:00.000Z',
    });
    const { steps } = parseTypedSteps(
      'say It is packaged.\nwait package\nsay Done.\n',
    );
    assert.deepEqual(
      placeSteps(session, steps).captions.map(
        (caption) => caption.fromMilliseconds,
      ),
      [0, 3000],
    );
  });

  it('refuses a step that types or presses, naming its line', () => {
    assert.throws(
      () => parseCommandLines('say Starts.\ntype ls\n'),
      /line 2: type is for a typed session/,
    );
  });
});

describe('marks printed together', () => {
  const BURST_STEPS =
    'wait one\nsay One.\nwait two\nsay Two.\nwait three\nsay Three.\n';

  // What the screen has been given by the time each caption's own time ends.
  function listOutputUnderEachCaption(events, stepsText) {
    const { captions, outputDelays } = place(stepsText, events);
    const shownEvents = delayOutput(events, outputDelays);
    return captions.map((caption, index) => {
      const endsAt = captions[index + 1]?.fromMilliseconds ?? Infinity;
      assert.ok(
        endsAt - caption.fromMilliseconds >=
          CAPTION_SHOWN_MILLISECONDS_AT_LEAST,
      );
      return shownEvents
        .filter((event) => event.seconds * 1000 < endsAt)
        .map((event) => event.text)
        .join('');
    });
  }

  it('gives each caption its own time, holding back what is printed after its line', () => {
    assert.deepEqual(
      listOutputUnderEachCaption(
        [
          printed(1, 'one: 200\r\n'),
          printed(1.005, 'two: 403\r\n'),
          printed(1.006, 'three: 410\r\n'),
          printed(5, 'end\r\n'),
        ],
        BURST_STEPS,
      ),
      [
        'one: 200\r\n',
        'one: 200\r\ntwo: 403\r\n',
        'one: 200\r\ntwo: 403\r\nthree: 410\r\nend\r\n',
      ],
    );
  });

  it('splits one write that holds them all, after each one’s line', () => {
    assert.deepEqual(
      listOutputUnderEachCaption(
        [printed(1, 'start\r\none: 200\r\ntwo: 403\r\nthree: 410\r\nend')],
        BURST_STEPS,
      ),
      [
        'start\r\none: 200\r\n',
        'start\r\none: 200\r\ntwo: 403\r\n',
        'start\r\none: 200\r\ntwo: 403\r\nthree: 410\r\nend',
      ],
    );
  });

  it('finishes a line written in pieces when it was printed, before holding anything back', () => {
    const events = [
      printed(1, 'one'),
      printed(1.1, ' ok'),
      printed(1.2, '\r\n'),
      printed(1.205, 'two: 403\r\n'),
    ];
    const { outputDelays } = place(
      'wait one\nsay One.\nwait two\nsay Two.\n',
      events,
    );
    assert.deepEqual(
      delayOutput(events, outputDelays).map(({ seconds, text }) => [
        seconds,
        text,
      ]),
      [
        [1, 'one'],
        [1.1, ' ok'],
        [1.2, '\r\n'],
        [2, 'two: 403\r\n'],
      ],
    );
  });

  it('parts two marks written one after the other on one line', () => {
    assert.deepEqual(
      listOutputUnderEachCaption(
        [printed(1, 'one '), printed(1.1, 'two '), printed(1.2, 'three\r\n')],
        BURST_STEPS,
      ),
      ['one ', 'one two ', 'one two three\r\n'],
    );
  });

  it('shows two captions placed at one mark one after the other', () => {
    assert.deepEqual(
      place('say First.\nsay Second.\n').captions.map(
        (caption) => caption.fromMilliseconds,
      ),
      [200, 200 + CAPTION_SHOWN_MILLISECONDS_AT_LEAST],
    );
  });

  it('delays a later timelapse with the output it squeezes', () => {
    const { timelapses } = place(
      'wait one\nsay One.\nwait two\nsay Two.\ntimelapse end\n',
      [
        printed(1, 'one\r\n'),
        printed(1.4, 'two\r\n'),
        printed(2, 'a\r\n'),
        printed(9, 'end\r\n'),
      ],
    );
    assert.deepEqual(
      timelapses.map(({ fromMilliseconds, toMilliseconds }) => [
        fromMilliseconds,
        toMilliseconds,
      ]),
      [[2600, 9600]],
    );
  });

  it('delays nothing when every caption already has time', () => {
    assert.deepEqual(place(STEPS).outputDelays, []);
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
