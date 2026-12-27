import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listPlayedTimelapses, titleCardMilliseconds } from './fast-scenes.mjs';
import { TEMPOS, dwellMilliseconds } from './pacing.mjs';
import {
  buildChapters,
  buildTimelapseFilter,
  renderCaptionsVtt,
  toOutputMilliseconds,
} from './walkthrough-timeline.mjs';

const { review, present } = TEMPOS;
const LATEST_CARD = titleCardMilliseconds(review) + 500;
const FAST_SCENE_START = 20_000;
const LONG_CAPTION =
  'The peas need a net before the birds find them, and the net goes on today.';
const HALF_A_FRAME = 1000 / 60;

function timelineOf({
  fastSceneMilliseconds,
  captions = [],
  timelapses = [],
  isFast = true,
}) {
  const fastSceneEnd = FAST_SCENE_START + fastSceneMilliseconds;
  const starts = [0, FAST_SCENE_START, fastSceneEnd];
  const ends = [FAST_SCENE_START, fastSceneEnd, fastSceneEnd + 10_000];
  const titles = ['Add one', 'Add another', 'See them both'];
  return {
    scenes: titles.map((title, index) => ({
      title,
      fromMilliseconds: starts[index],
      toMilliseconds: ends[index],
      ...(isFast && index === 1 ? { isFast } : {}),
    })),
    chapters: titles.map((title, index) => ({
      title,
      description: '',
      atMilliseconds: starts[index],
    })),
    captions,
    timelapses,
    endMilliseconds: ends.at(-1),
  };
}

function captionFrom(fromMilliseconds, milliseconds, text = LONG_CAPTION) {
  return {
    text,
    fromMilliseconds,
    toMilliseconds: fromMilliseconds + milliseconds,
  };
}

function findReadingEnd({ text, fromMilliseconds }) {
  return fromMilliseconds + dwellMilliseconds(text, review);
}

function measurePlayed({ fromMilliseconds, toMilliseconds }, timelapses) {
  return (
    toOutputMilliseconds(toMilliseconds, timelapses) -
    toOutputMilliseconds(fromMilliseconds, timelapses)
  );
}

function assertClose(actual, expected, tolerance = 0.001) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} is not ${expected}`,
  );
}

function measureFilteredVideo(filter) {
  return filter.split(';').reduce((total, part) => {
    const trim = part.match(/trim=start=([\d.]+):end=([\d.]+)/);
    if (!trim) return total;
    const speed = part.match(/\(PTS-STARTPTS\)\/([\d.]+)/)?.[1] ?? 1;
    const held = part.match(/stop_duration=([\d.]+)/)?.[1] ?? 0;
    return total + (trim[2] - trim[1]) / speed + Number(held);
  }, 0);
}

describe('listPlayedTimelapses', () => {
  it('leaves a recording with no fast scene its timelapsed waits, as they are', () => {
    const wait = {
      fromMilliseconds: 24_000,
      toMilliseconds: 34_000,
      speed: 5,
      label: '⏩ 10 s later',
    };
    const timeline = timelineOf({
      fastSceneMilliseconds: 20_000,
      timelapses: [wait],
      isFast: false,
    });

    assert.deepEqual(listPlayedTimelapses(timeline, review), [wait]);
  });

  it('plays a fast scene in its target length, its title card at normal speed even when drawn late', () => {
    const timeline = timelineOf({ fastSceneMilliseconds: 16_000 });
    const timelapses = listPlayedTimelapses(timeline, review);

    assert.equal(timelapses.length, 1);
    assert.equal(
      timelapses[0].fromMilliseconds,
      FAST_SCENE_START + LATEST_CARD,
    );
    assertClose(measurePlayed(timeline.scenes[1], timelapses), 8_000);
    assertClose(measurePlayed(timeline.scenes[0], timelapses), 20_000);
    assertClose(measurePlayed(timeline.scenes[2], timelapses), 10_000);
  });

  it('takes the target length at the presenting tempo, whose card is longer too', () => {
    const timeline = timelineOf({ fastSceneMilliseconds: 24_000 });
    const timelapses = listPlayedTimelapses(timeline, present);

    assertClose(measurePlayed(timeline.scenes[1], timelapses), 10_800);
  });

  it('stops speeding up at the ceiling, so a long scene runs past its target', () => {
    const timeline = timelineOf({
      fastSceneMilliseconds: LATEST_CARD + 40_000,
    });
    const timelapses = listPlayedTimelapses(timeline, review);

    assert.equal(timelapses[0].speed, 4);
    assert.equal(timelapses[0].label, '⏩ 4×');
    assertClose(
      measurePlayed(timeline.scenes[1], timelapses),
      LATEST_CARD + 10_000,
    );
  });

  it('plays a scene already near its target as recorded', () => {
    const timeline = timelineOf({ fastSceneMilliseconds: 8_200 });

    assert.deepEqual(listPlayedTimelapses(timeline, review), []);
  });

  it('holds a frame of each caption that would go before it can be read', () => {
    const captions = [
      captionFrom(FAST_SCENE_START + 2_900, 8_000),
      captionFrom(FAST_SCENE_START + 10_900, 9_000, 'Net the peas.'),
      captionFrom(FAST_SCENE_START + 19_900, 7_000),
    ];
    const timeline = timelineOf({ fastSceneMilliseconds: 27_000, captions });
    const timelapses = listPlayedTimelapses(timeline, review);
    const held = timelapses.filter((timelapse) => timelapse.heldMilliseconds);

    assert.deepEqual(
      held.map((timelapse) => timelapse.toMilliseconds),
      [captions[0], captions[2]].map(findReadingEnd),
    );
    for (const caption of captions) {
      const playedMilliseconds = measurePlayed(caption, timelapses);
      const readingMilliseconds = dwellMilliseconds(caption.text, review);
      assert.ok(playedMilliseconds >= readingMilliseconds, caption.text);
    }
  });

  it('holds the page as it was while the caption was read, not as the click after it changes the view', () => {
    const caption = captionFrom(FAST_SCENE_START + 2_900, 8_000);
    const nextStepStarts = findReadingEnd(caption) + 100;
    const timeline = timelineOf({
      fastSceneMilliseconds: 27_000,
      captions: [caption],
    });
    const [held] = listPlayedTimelapses(timeline, review).filter(
      (timelapse) => timelapse.heldMilliseconds,
    );

    assert.ok(held.toMilliseconds > caption.fromMilliseconds);
    assert.ok(held.toMilliseconds < nextStepStarts);
  });

  it('leaves the captions of a scene at normal speed alone', () => {
    const captions = [captionFrom(3_000, 1_300)];
    const timeline = timelineOf({ fastSceneMilliseconds: 16_000, captions });
    const timelapses = listPlayedTimelapses(timeline, review);

    assertClose(measurePlayed(captions[0], timelapses), 1_300);
  });

  it('squeezes a wait inside a fast scene once, and speeds up only what is around it', () => {
    const wait = {
      fromMilliseconds: FAST_SCENE_START + 8_000,
      toMilliseconds: FAST_SCENE_START + 28_000,
      speed: 10,
      label: '⏩ 20 s later',
    };
    const timeline = timelineOf({
      fastSceneMilliseconds: 34_000,
      timelapses: [wait],
    });
    const timelapses = listPlayedTimelapses(timeline, review);

    assert.deepEqual(timelapses[1], wait);
    assert.deepEqual(
      timelapses.map(({ fromMilliseconds, toMilliseconds }) => [
        fromMilliseconds,
        toMilliseconds,
      ]),
      [
        [FAST_SCENE_START + LATEST_CARD, wait.fromMilliseconds],
        [wait.fromMilliseconds, wait.toMilliseconds],
        [wait.toMilliseconds, FAST_SCENE_START + 34_000],
      ],
    );
    assertClose(measurePlayed(wait, timelapses), 2_000);
    assertClose(measurePlayed(timeline.scenes[1], timelapses), 8_000);
  });

  it('never plays a wait slower than the fast scene around it', () => {
    const wait = {
      fromMilliseconds: FAST_SCENE_START + 10_000,
      toMilliseconds: FAST_SCENE_START + 14_000,
      speed: 2,
      label: '⏩ 4 s later',
    };
    const timeline = timelineOf({
      fastSceneMilliseconds: 50_000,
      timelapses: [wait],
    });
    const timelapses = listPlayedTimelapses(timeline, review);

    assert.deepEqual(timelapses[1], { ...wait, speed: 4 });
  });

  it('takes a wait that starts before the title card has faded', () => {
    const wait = {
      fromMilliseconds: FAST_SCENE_START + LATEST_CARD - 100,
      toMilliseconds: FAST_SCENE_START + 12_600,
      speed: 5,
      label: '⏩ 10 s later',
    };
    const timeline = timelineOf({
      fastSceneMilliseconds: 30_000,
      timelapses: [wait],
    });
    const timelapses = listPlayedTimelapses(timeline, review);

    assert.equal(timelapses.length, 2);
    assert.equal(timelapses[1].fromMilliseconds, wait.toMilliseconds);
  });
});

describe('a recording with a fast scene', () => {
  const captions = [
    captionFrom(FAST_SCENE_START + 2_900, 8_000),
    captionFrom(FAST_SCENE_START + 27_500, 3_000, 'See them both.'),
  ];
  const timeline = timelineOf({ fastSceneMilliseconds: 27_000, captions });
  const timelapses = listPlayedTimelapses(timeline, review);

  it('ends its chapters and captions where its video does', () => {
    const endMilliseconds = toOutputMilliseconds(
      timeline.endMilliseconds,
      timelapses,
    );
    const filter = buildTimelapseFilter(
      timelapses,
      timeline.endMilliseconds,
      30,
    );
    const videoMilliseconds = measureFilteredVideo(filter) * 1000;
    const [, , lastChapter] = buildChapters(timeline.chapters, timelapses);

    assertClose(videoMilliseconds, endMilliseconds, HALF_A_FRAME);
    assertClose(
      lastChapter.seconds * 1000,
      videoMilliseconds - 10_000,
      HALF_A_FRAME,
    );
  });

  it('starts the caption after a fast scene as long after its chapter as it was recorded', () => {
    const [, , lastChapter] = buildChapters(timeline.chapters, timelapses);
    const lastCue = renderCaptionsVtt(captions, timelapses)
      .split('\n')
      .find((line) => line.includes('-->') && line > '00:00:28');
    const lastCueSeconds = Number(lastCue.slice(6, 12));

    assertClose(lastCueSeconds, lastChapter.seconds + 0.5, 0.011);
  });
});
