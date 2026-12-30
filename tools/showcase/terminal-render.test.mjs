import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAST_FRAME_HOLD_SECONDS,
  buildFrameList,
  cutToMarks,
  describeRunStyle,
  findStillIndex,
  placeMarksOnFrames,
  planFrames,
  renderFrameHtml,
  renderTerminalCaptionsVtt,
  startAtFirstFrame,
} from './terminal-render.mjs';
import { ANSI_COLOURS } from './terminal-screen.mjs';

function buildSession(events) {
  return { columns: 20, rows: 3, events };
}

function readFrameText(frame) {
  return frame.rows
    .map((runs) =>
      runs
        .map((run) => run.text)
        .join('')
        .trimEnd(),
    )
    .join('|');
}

describe('planning a session’s frames', () => {
  it('draws one frame each time the screen changes, held until the next', () => {
    const frames = planFrames(
      buildSession([
        { seconds: 0, type: 'o', text: '$ x\r\n' },
        { seconds: 1, type: 'o', text: 'a\r\n' },
        { seconds: 2.5, type: 'o', text: 'b' },
      ]),
    );
    assert.deepEqual(
      frames.map((frame) => [
        frame.seconds,
        frame.duration,
        readFrameText(frame),
      ]),
      [
        [0, 1, '$ x||'],
        [1, 1.5, '$ x|a|'],
        [2.5, LAST_FRAME_HOLD_SECONDS, '$ x|a|b'],
      ],
    );
  });

  it('shares a frame between events a few milliseconds apart', () => {
    const frames = planFrames(
      buildSession([
        { seconds: 1.01, type: 'o', text: 'a' },
        { seconds: 1.02, type: 'o', text: 'b' },
      ]),
    );
    assert.equal(frames.length, 1);
    assert.equal(readFrameText(frames[0]), 'ab||');
  });

  it('draws no frame for output that changes nothing on screen', () => {
    const frames = planFrames(
      buildSession([
        { seconds: 0, type: 'o', text: 'a' },
        { seconds: 1, type: 'o', text: '\u001b[?25l' },
      ]),
    );
    assert.equal(frames.length, 1);
    assert.equal(frames[0].duration, LAST_FRAME_HOLD_SECONDS);
  });
});

const SLOW_SESSION_EVENTS = [
  { seconds: 0, type: 'o', text: '$ x\r\n' },
  { seconds: 1, type: 'o', text: 'a\r\n' },
  { seconds: 9, type: 'o', text: 'b' },
];
const MARKS = {
  captions: [
    { fromMilliseconds: 500, text: 'It starts.', line: 2 },
    { fromMilliseconds: 9000, text: 'It ends.', line: 5 },
  ],
  timelapses: [
    {
      fromMilliseconds: 1000,
      toMilliseconds: 9000,
      speed: 4,
      label: '⏩ 8 s later',
      line: 4,
    },
  ],
};

describe('placing captions and timelapses on the frames', () => {
  const frames = placeMarksOnFrames(
    planFrames(buildSession(SLOW_SESSION_EVENTS)),
    MARKS,
  );

  it('cuts a frame where a caption starts, so each piece shows one caption', () => {
    assert.deepEqual(
      frames.map((frame) => [
        frame.seconds,
        frame.duration,
        readFrameText(frame),
        frame.caption,
      ]),
      [
        [0, 0.5, '$ x||', null],
        [0.5, 0.5, '$ x||', 'It starts.'],
        [1, 2, '$ x|a|', 'It starts.'],
        [3, LAST_FRAME_HOLD_SECONDS, '$ x|a|b', 'It ends.'],
      ],
    );
  });

  it('squeezes the timelapse’s stretch to its speed and labels only that stretch', () => {
    assert.deepEqual(
      frames.map((frame) => frame.badge),
      [null, null, '⏩ 8 s later', null],
    );
  });

  it('writes each caption’s cue in the squeezed video’s time, up to the next caption or the clip’s end', () => {
    assert.equal(
      renderTerminalCaptionsVtt(
        planFrames(buildSession(SLOW_SESSION_EVENTS)),
        MARKS,
      ),
      [
        'WEBVTT',
        '',
        '1',
        '00:00:00.500 --> 00:00:03.000',
        'It starts.',
        '',
        '2',
        `00:00:03.000 --> 00:00:0${3 + LAST_FRAME_HOLD_SECONDS}.000`,
        'It ends.',
        '',
      ].join('\n'),
    );
  });
});

describe('cutting a clip to its marks', () => {
  const recorded = planFrames(buildSession(SLOW_SESSION_EVENTS));

  function cutBetween(cut, marks = MARKS) {
    return cutToMarks(recorded, { ...marks, cut });
  }

  it('starts at the first mark with what was on the screen by then, and rests on the second', () => {
    const { frames } = cutBetween({
      startMilliseconds: 500,
      stopMilliseconds: 5000,
    });

    assert.deepEqual(
      frames.map((frame) => [
        frame.seconds,
        frame.duration,
        readFrameText(frame),
      ]),
      [
        [0, 0.5, '$ x||'],
        [0.5, 4 + LAST_FRAME_HOLD_SECONDS, '$ x|a|'],
      ],
    );
  });

  it('keeps the line in force as it starts, and drops the ones never seen', () => {
    const captions = [
      { fromMilliseconds: 0, text: 'It is prepared.', line: 1 },
      { fromMilliseconds: 500, text: 'It builds.', line: 2 },
      { fromMilliseconds: 9000, text: 'It is built.', line: 5 },
      { fromMilliseconds: 9500, text: 'It is packed.', line: 6 },
    ];

    const { marks } = cutBetween(
      { startMilliseconds: 8000, stopMilliseconds: 9200 },
      { captions, timelapses: MARKS.timelapses },
    );

    assert.deepEqual(
      marks.captions.map(({ text, fromMilliseconds }) => [
        text,
        fromMilliseconds,
      ]),
      [
        ['It builds.', 0],
        ['It is built.', 1000],
      ],
    );
  });

  it('plays to the end with only a start, and leaves a clip with no marks alone', () => {
    const { frames } = cutBetween({ startMilliseconds: 9000 });

    assert.deepEqual(
      frames.map((frame) => [frame.seconds, frame.duration]),
      [[0, LAST_FRAME_HOLD_SECONDS]],
    );
    assert.equal(cutToMarks(recorded, MARKS).frames, recorded);
  });

  it('shows the last picture when it starts after the last thing drawn', () => {
    const { frames } = cutBetween({ startMilliseconds: 60_000 });

    assert.deepEqual(
      frames.map((frame) => frame.duration),
      [LAST_FRAME_HOLD_SECONDS],
    );
  });

  it('is announced by the first picture with something printed, not by the last', () => {
    const frames = planFrames(
      buildSession([
        { seconds: 0, type: 'o', text: '$ x\r\n' },
        { seconds: 1, type: 'o', text: 'a\r\n' },
        { seconds: 2, type: 'o', text: 'b' },
        { seconds: 3, type: 'o', text: 'c' },
      ]),
    );

    assert.equal(findStillIndex(frames), 2);
    assert.equal(findStillIndex(frames.slice(0, 1)), 0);
  });
});

describe('timing a clip by its own mp4', () => {
  it('moves frames, captions and timelapses back by the time of the first output', () => {
    const { frames, marks } = startAtFirstFrame(
      planFrames(
        buildSession([
          { seconds: 0.5, type: 'o', text: '$ x\r\n' },
          { seconds: 1.5, type: 'o', text: 'a\r\n' },
          { seconds: 9.5, type: 'o', text: 'b' },
        ]),
      ),
      {
        captions: [{ fromMilliseconds: 1000, text: 'It starts.', line: 1 }],
        timelapses: [
          {
            fromMilliseconds: 1500,
            toMilliseconds: 9500,
            speed: 4,
            label: '⏩ 8 s later',
            line: 2,
          },
        ],
      },
    );
    assert.deepEqual(
      frames.map((frame) => frame.seconds),
      [0, 1, 9],
    );
    assert.match(
      renderTerminalCaptionsVtt(frames, marks),
      new RegExp(
        `00:00:00\\.500 --> 00:00:0${3 + LAST_FRAME_HOLD_SECONDS}\\.000\nIt starts\\.`,
      ),
    );
    assert.deepEqual(
      placeMarksOnFrames(frames, marks).map((frame) => [
        frame.seconds,
        frame.caption,
        frame.badge,
      ]),
      [
        [0, null, null],
        [0.5, 'It starts.', null],
        [1, 'It starts.', '⏩ 8 s later'],
        [3, 'It starts.', null],
      ],
    );
  });
});

describe('drawing a frame', () => {
  it('draws a caption under the terminal and a timelapse label over it', () => {
    const html = renderFrameHtml([[{ text: '$', style: {} }]], {
      caption: 'Packages <download>',
      badge: '⏩ 8 s later',
      hasCaptionBand: true,
    });
    assert.match(html, /<div class="caption">Packages &lt;download&gt;<\/div>/);
    assert.match(html, /<span class="badge">⏩ 8 s later<\/span>/);
  });

  it('draws the terminal at full size with no caption band', () => {
    const html = renderFrameHtml([[{ text: '$', style: {} }]]);
    assert.doesNotMatch(html, /class="caption"|class="badge"|\.caption \{/);
  });

  it('escapes what was printed', () => {
    const html = renderFrameHtml([[{ text: '<b>&', style: {} }]]);
    assert.match(html, /<pre>&lt;b&gt;&amp;<\/pre>/);
  });

  it('swaps the colours of inverse text', () => {
    assert.equal(
      describeRunStyle({ isInverse: true, foreground: null, background: null }),
      `color:${ANSI_COLOURS[0]};background:${ANSI_COLOURS[7]}`,
    );
  });

  it('names the last frame twice, so its hold counts', () => {
    const list = buildFrameList(
      [{ duration: 1 }, { duration: LAST_FRAME_HOLD_SECONDS }],
      (index) => `/frames/${index}.png`,
    );
    assert.equal(
      list,
      [
        "file '/frames/0.png'",
        'duration 1',
        "file '/frames/1.png'",
        `duration ${LAST_FRAME_HOLD_SECONDS}`,
        "file '/frames/1.png'",
        '',
      ].join('\n'),
    );
  });
});
