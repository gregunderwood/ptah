import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCaptionsVtt } from './clip-captions.mjs';
import {
  delayPastHolds,
  retimeCaptionsVtt,
  retimeChapters,
} from './spoken-captions.mjs';
import { speakRecording } from './spoken-recording.mjs';
import {
  NARRATION,
  canMakeRecordings,
  canPlayInChrome,
  describeVoicelessMachine,
  hasSound,
  isSameStrip,
  keepVoicedClip,
  listHeardStretches,
  makeWalkthroughRecording,
  placeRecordedSteps,
  readCaptionStripAt,
  readColourAt,
  removeFolder,
  writeTerminalSession,
} from './spoken-recording-fixtures.mjs';
import { placeSteps } from './terminal-marks.mjs';
import { buildSession } from './terminal-session.mjs';
import { parseCommandLines } from './typed-steps.mjs';
import { measureMediaSeconds } from './video-assembly.mjs';

const TERMINAL_RENDERER = fileURLToPath(
  new URL('./terminal-render.mjs', import.meta.url),
);
const PACKAGE_COMMAND = fileURLToPath(
  new URL('../../fixture/stand-ins/package-server.sh', import.meta.url),
);
const PACKAGE_STEPS = fileURLToPath(
  new URL('../../fixture/stand-ins/package-server.steps', import.meta.url),
);
const WALKTHROUGH_NAME = 'made-up-tour';
const TIMING_SLACK_SECONDS = 0.15;
const LONG_LINE_SECONDS = 2.5;
const SHORT_LINE_SECONDS = 1;
const LAST_SCREEN_HELD_MILLISECONDS = 3000;

const WALKTHROUGH_STEPS = [
  {
    colour: 'red',
    seconds: 1.5,
    caption: 'This line outlasts its step.',
    lineSeconds: LONG_LINE_SECONDS,
  },
  {
    colour: 'lime',
    seconds: 6,
    caption: 'A long wait is sped up under its line.',
    lineSeconds: LONG_LINE_SECONDS,
    isTimelapsed: true,
  },
  {
    colour: 'blue',
    seconds: 3,
    caption: 'The last line has room to spare.',
    lineSeconds: SHORT_LINE_SECONDS,
  },
];

const TERMINAL_MARKS = {
  captions: [
    { fromMilliseconds: 1000, text: 'The command is typed.' },
    { fromMilliseconds: 2000, text: 'The slow part is sped up.' },
    { fromMilliseconds: 9000, text: 'Then it is done.' },
  ],
  timelapses: [
    {
      fromMilliseconds: 2200,
      toMilliseconds: 8200,
      speed: 3,
      label: '6 s later',
    },
  ],
};
const TERMINAL_LINE_SECONDS = [
  LONG_LINE_SECONDS,
  LONG_LINE_SECONDS,
  SHORT_LINE_SECONDS,
];
const TERMINAL_SESSION = {
  columns: 100,
  rows: 28,
  seconds: 9,
  events: [
    { seconds: 0, type: 'o', text: '$ ' },
    { seconds: 1, type: 'o', text: 'install\r\n' },
    { seconds: 8.2, type: 'o', text: 'half way\r\n' },
    { seconds: 9, type: 'o', text: 'done\r\n' },
  ],
  marks: TERMINAL_MARKS,
};

const HOLDS = [
  { atSeconds: 1.3, seconds: 2 },
  { atSeconds: 5, seconds: 1 },
];

function assertClose(actual, expected, what) {
  assert.ok(
    Math.abs(actual - expected) <= TIMING_SLACK_SECONDS,
    `${what}: ${actual} s, expected ${expected} s`,
  );
}

// Each line begins and ends while its own step shows, and only once the line before it is over.
function assertHeardOnTheirSteps(heardStretches, steps, lineSeconds) {
  assert.equal(heardStretches.length, steps.length);
  heardStretches.forEach((heard, index) => {
    const step = steps[index];
    assertClose(
      heard.toSeconds - heard.fromSeconds,
      lineSeconds[index],
      `"${step.text}" is heard whole`,
    );
    assert.ok(
      heard.fromSeconds >= step.fromSeconds,
      `"${step.text}" starts at ${heard.fromSeconds} s, before its step at ${step.fromSeconds} s`,
    );
    assert.ok(
      heard.toSeconds <= step.toSeconds,
      `"${step.text}" ends at ${heard.toSeconds} s, after its step at ${step.toSeconds} s`,
    );
    const previous = heardStretches[index - 1];
    if (previous) assert.ok(heard.fromSeconds > previous.toSeconds);
  });
}

describe('moving a recording’s times past the holds before them', () => {
  it('leaves a time before every hold, and delays each later one by the holds it is after', () => {
    assert.equal(delayPastHolds(1, HOLDS), 1);
    assert.equal(delayPastHolds(1.5, HOLDS), 3.5);
    assert.equal(delayPastHolds(6, HOLDS), 9);
  });

  it('keeps a caption up through its hold, words and markup as they were', () => {
    assert.equal(
      retimeCaptionsVtt(
        'WEBVTT\n\n1\n00:00:00.500 --> 00:00:01.500\n<v Guide>One &amp; two\n\n2\n00:00:01.500 --> 00:00:04.000\nThree\n',
        HOLDS,
      ),
      'WEBVTT\n\n1\n00:00:00.500 --> 00:00:03.500\n<v Guide>One &amp; two\n\n2\n00:00:03.500 --> 00:00:06.000\nThree\n',
    );
  });

  it('moves the chapters, keeping the rest of each', () => {
    assert.deepEqual(
      retimeChapters(
        [{ title: 'End', description: 'Last', seconds: 6 }],
        HOLDS,
      ),
      [{ title: 'End', description: 'Last', seconds: 9 }],
    );
  });
});

describe(
  'a recording that speaks its captions',
  { skip: !canMakeRecordings() },
  () => {
    let scratchDir;
    let machine;

    before(() => {
      scratchDir = mkdtempSync(join(tmpdir(), 'spoken-recording-'));
      machine = describeVoicelessMachine(join(scratchDir, 'no-voices'));
    });

    after(() => removeFolder(scratchDir));

    function speak(kindName, folder, clipsDir, options = {}) {
      return speakRecording({
        kindName,
        folder,
        clipsDir,
        narration: NARRATION,
        machine,
        ...options,
      });
    }

    it('is heard step by step in a walkthrough, holding a step whose line outlasts it, a sped-up wait included', async () => {
      const folder = join(scratchDir, 'walkthrough');
      const clipsDir = join(scratchDir, 'walkthrough-clips');
      const timeline = await makeWalkthroughRecording(
        folder,
        WALKTHROUGH_NAME,
        WALKTHROUGH_STEPS,
      );
      for (const step of WALKTHROUGH_STEPS) {
        keepVoicedClip(clipsDir, step.caption, step.lineSeconds, machine);
      }

      const spoken = await speak('walkthrough', folder, clipsDir);

      const video = join(folder, `${WALKTHROUGH_NAME}.mp4`);
      const heardStretches = listHeardStretches(video);
      const steps = placeRecordedSteps(timeline, spoken.holds);
      assertHeardOnTheirSteps(
        heardStretches,
        steps,
        WALKTHROUGH_STEPS.map((step) => step.lineSeconds),
      );
      heardStretches.forEach((heard, index) => {
        const { colour } = WALKTHROUGH_STEPS[index];
        assert.equal(readColourAt(video, heard.fromSeconds), colour);
        assert.equal(readColourAt(video, heard.toSeconds), colour);
      });
      assertClose(
        measureMediaSeconds(video),
        spoken.playedSeconds,
        'the video’s length',
      );
      assertCompanionsFollow(folder, spoken, steps, heardStretches);
    });

    function assertCompanionsFollow(folder, spoken, steps, heardStretches) {
      const readFile = (file) => readFileSync(join(folder, file), 'utf8');
      assert.equal(
        JSON.parse(readFile('walkthrough.json')).durationSeconds,
        spoken.playedSeconds,
      );
      assert.deepEqual(JSON.parse(readFile('spoken-captions.json')), spoken);
      const shownCaptions = parseCaptionsVtt(readFile('captions.vtt'));
      const chapters = JSON.parse(readFile('chapters.json'));
      steps.forEach((step, index) => {
        const { fromSeconds } = step;
        const line = spoken.lines[index];
        assertClose(shownCaptions[index].fromSeconds, fromSeconds, 'a cue');
        assertClose(chapters[index].seconds, fromSeconds, 'a chapter');
        assertClose(line.shownFromSeconds, fromSeconds, 'a line’s step');
        assertClose(
          line.spokenFromSeconds,
          heardStretches[index].fromSeconds,
          'where a line is said to be spoken',
        );
      });
    }

    it(
      'is heard mark by mark in a terminal recording, under its sped-up wait too',
      { skip: !canPlayInChrome() },
      async () => {
        const folder = join(scratchDir, 'terminal');
        const clipsDir = join(scratchDir, 'terminal-clips');
        writeTerminalSession(folder, TERMINAL_SESSION);
        execFileSync('node', [TERMINAL_RENDERER, folder]);
        TERMINAL_MARKS.captions.forEach((caption, index) =>
          keepVoicedClip(
            clipsDir,
            caption.text,
            TERMINAL_LINE_SECONDS[index],
            machine,
          ),
        );

        const spoken = await speak('terminal', folder, clipsDir);

        assertHeardOnTheirSteps(
          listHeardStretches(join(folder, 'terminal.mp4')),
          placeRecordedSteps(
            describeMarkedTimeline(TERMINAL_SESSION, TERMINAL_MARKS),
            spoken.holds,
          ),
          TERMINAL_LINE_SECONDS,
        );
      },
    );

    it(
      'is heard at its marks in a plain command that ran for over two minutes, each long stretch sped up under its line',
      { skip: !canPlayInChrome() },
      async () => {
        const folder = join(scratchDir, 'plain-command');
        const clipsDir = join(scratchDir, 'plain-command-clips');
        const session = buildPlainSession();
        const steps = parseCommandLines(readFileSync(PACKAGE_STEPS, 'utf8'));
        const marks = placeSteps(session, steps);
        writeTerminalSession(folder, { ...session, marks });
        execFileSync('node', [TERMINAL_RENDERER, folder]);
        const lineSeconds = marks.captions.map(() => LONG_LINE_SECONDS);
        for (const caption of marks.captions) {
          keepVoicedClip(clipsDir, caption.text, LONG_LINE_SECONDS, machine);
        }

        const spoken = await speak('terminal', folder, clipsDir);

        assert.ok(session.seconds > 120, `it ran for ${session.seconds} s`);
        assert.equal(marks.timelapses.length, 3);
        assert.ok(spoken.playedSeconds < 30);
        assert.equal(spoken.recordedSeconds, session.seconds);
        assertHeardOnTheirSteps(
          listHeardStretches(join(folder, 'terminal.mp4')),
          placeRecordedSteps(
            describeMarkedTimeline(session, marks),
            spoken.holds,
          ),
          lineSeconds,
        );
      },
    );

    const BURSTS = {
      'two marks printed 5 ms apart': [
        [1, 'the helper is back: 200\r\n'],
        [1.005, 'a second use: 403\r\n'],
        [4, 'done\r\n'],
      ],
      'four marks in a burst': [
        [1, 'the helper is back: 200\r\n'],
        [1.001, 'a second use: 403\r\n'],
        [1.003, 'cancelled: 404\r\n'],
        [1.004, 'expired: 410\r\n'],
      ],
      'marks on lines written in pieces': [
        [1, 'the helper is back'],
        [1.1, ': 200\r\n'],
        [1.105, 'a second use'],
        [1.2, ': 403\r\n'],
      ],
      'four marks in one write': [
        [
          1,
          'the helper is back: 200\r\na second use: 403\r\ncancelled: 404\r\nexpired: 410\r\n',
        ],
      ],
    };
    const BURST_LINES = {
      'helper is back': 'With the helper back, the code gives the login.',
      'second use': 'It works only once.',
      cancelled: 'A cancelled code is refused.',
      expired: 'So is one that has expired, however it was made.',
    };

    for (const [burstName, output] of Object.entries(BURSTS)) {
      it(
        `is heard under its own caption with ${burstName}`,
        { skip: !canPlayInChrome() },
        async () => {
          const folder = join(scratchDir, burstName.replaceAll(' ', '-'));
          const clipsDir = `${folder}-clips`;
          const session = buildCommandSession(output);
          const printedText = output.map(([, text]) => text).join('');
          const steps = Object.entries(BURST_LINES)
            .filter(([mark]) => printedText.includes(mark))
            .map(([mark, line]) => `wait ${mark}\nsay ${line}`);
          const marks = placeSteps(
            session,
            parseCommandLines(steps.join('\n')),
          );
          writeTerminalSession(folder, { ...session, marks });
          execFileSync('node', [TERMINAL_RENDERER, folder]);
          for (const caption of marks.captions) {
            keepVoicedClip(clipsDir, caption.text, LONG_LINE_SECONDS, machine);
          }

          const spoken = await speak('terminal', folder, clipsDir);

          assertLengthsAreTold(session, folder, spoken);
          const video = join(folder, 'terminal.mp4');
          const heardStretches = listHeardStretches(video);
          assertHeardOnTheirSteps(
            heardStretches,
            parseCaptionsVtt(
              readFileSync(join(folder, 'captions.vtt'), 'utf8'),
            ),
            steps.map(() => LONG_LINE_SECONDS),
          );
          assertEachHeardUnderOneCaption(video, heardStretches);
        },
      );
    }

    // The session's own length, the silent video's and the spoken one's are three different numbers, each as measured.
    function assertLengthsAreTold(session, folder, spoken) {
      const { silentVideoSeconds, seconds } = JSON.parse(
        readFileSync(join(folder, 'terminal.json'), 'utf8'),
      );
      const spokenVideoSeconds = measureMediaSeconds(
        join(folder, 'terminal.mp4'),
      );
      assert.equal(seconds, session.seconds);
      assert.equal(spoken.recordedSeconds, session.seconds);
      assertAboutEqual(silentVideoSeconds, spoken.silentSeconds);
      assertAboutEqual(spokenVideoSeconds, spoken.playedSeconds);
    }

    function assertAboutEqual(seconds, expectedSeconds) {
      assert.ok(
        Math.abs(seconds - expectedSeconds) <= TIMING_SLACK_SECONDS,
        `${seconds} s is not ${expectedSeconds} s`,
      );
    }

    // Read from the picture: the caption drawn stays the same while a line is heard, and is another for every other line.
    function assertEachHeardUnderOneCaption(video, heardStretches) {
      const strips = heardStretches.map((heard) => {
        const strip = readCaptionStripAt(video, heard.fromSeconds);
        assert.ok(
          isSameStrip(strip, readCaptionStripAt(video, heard.toSeconds)),
          `the caption changes while the line at ${heard.fromSeconds} s is heard`,
        );
        return strip;
      });
      strips.forEach((strip, index) =>
        strips
          .slice(index + 1)
          .forEach((laterStrip) => assert.ok(!isSameStrip(strip, laterStrip))),
      );
    }

    function buildCommandSession(output) {
      return buildSession({
        id: 'a-command',
        commandWords: ['npm', 'run', 'package'],
        recording: {
          exitCode: 0,
          events: output.map(([seconds, text]) => ({
            seconds,
            type: 'o',
            text,
          })),
        },
        environment: {},
        startedAt: '2026-01-01T00:00:00.000Z',
      });
    }

    // What the stand-in prints, at the second it prints it, without waiting for it.
    function buildPlainSession() {
      const printedLines = execFileSync(PACKAGE_COMMAND, {
        encoding: 'utf8',
        env: { ...process.env, SECONDS_A_LINE: '0' },
      })
        .trimEnd()
        .split('\n');
      return buildCommandSession(
        printedLines.map((line, index) => [index, `${line}\r\n`]),
      );
    }

    it('never voices in the paid default when nobody named a voice, and says which setting to add', async (test) => {
      const warn = test.mock.method(console, 'warn', () => {});
      const folder = join(scratchDir, 'unnamed');
      await makeWalkthroughRecording(
        folder,
        WALKTHROUGH_NAME,
        WALKTHROUGH_STEPS,
      );
      const voiceLines = test.mock.fn();

      const spoken = await speak('walkthrough', folder, scratchDir, {
        narration: { provider: 'polly', isProviderNamed: false },
        voiceLines,
      });

      assert.equal(spoken, null);
      assert.equal(voiceLines.mock.callCount(), 0);
      assert.match(
        warn.mock.calls[0].arguments[0],
        /Set narration\.provider in ptah\.config, or PTAH_NARRATION_PROVIDER/,
      );
    });

    // A say caption lasts until the next one, or until the last screen is no longer held.
    function describeMarkedTimeline(session, { captions, timelapses }) {
      const lastScreenEnds =
        session.seconds * 1000 + LAST_SCREEN_HELD_MILLISECONDS;
      return {
        timelapses,
        captions: captions.map((caption, index) => ({
          ...caption,
          toMilliseconds:
            captions[index + 1]?.fromMilliseconds ?? lastScreenEnds,
        })),
      };
    }

    it('stays as it was recorded, whole and silent, when a line cannot be voiced', async () => {
      const folder = join(scratchDir, 'voiceless');
      const clipsDir = join(scratchDir, 'voiceless-clips');
      await makeWalkthroughRecording(
        folder,
        WALKTHROUGH_NAME,
        WALKTHROUGH_STEPS,
      );
      keepVoicedClip(clipsDir, WALKTHROUGH_STEPS[0].caption, 1, machine);
      const video = join(folder, `${WALKTHROUGH_NAME}.mp4`);
      const captionsFile = join(folder, 'captions.vtt');
      const filesBefore = readdirSync(folder);
      const captionsBefore = readFileSync(captionsFile, 'utf8');
      const sizeBefore = statSync(video).size;

      const spoken = await speak('walkthrough', folder, clipsDir);

      assert.equal(spoken, null);
      assert.equal(hasSound(video), false);
      assert.equal(statSync(video).size, sizeBefore);
      assert.deepEqual(readdirSync(folder), filesBefore);
      assert.equal(readFileSync(captionsFile, 'utf8'), captionsBefore);
      assert.equal(existsSync(join(folder, 'spoken-captions.json')), false);
    });

    it('voices nothing again when it is captured again with the same words', async () => {
      const clipsDir = join(scratchDir, 'recaptured-clips');
      const clips = WALKTHROUGH_STEPS.map((step) =>
        keepVoicedClip(clipsDir, step.caption, 1, machine),
      );
      const listTimesMade = () => clips.map((clip) => statSync(clip).mtimeMs);
      const timesMade = listTimesMade();
      const firstCapture = join(scratchDir, 'first-capture');
      const secondCapture = join(scratchDir, 'second-capture');
      await makeWalkthroughRecording(
        firstCapture,
        WALKTHROUGH_NAME,
        WALKTHROUGH_STEPS,
      );
      cpSync(firstCapture, secondCapture, { recursive: true });
      for (const folder of [firstCapture, secondCapture]) {
        assert.notEqual(await speak('walkthrough', folder, clipsDir), null);
      }
      assert.deepEqual(listTimesMade(), timesMade);
    });
  },
);
