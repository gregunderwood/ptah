import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';
import { TEMPOS } from '../showcase/pacing.mjs';
import {
  canPlayInChrome,
  removeFolder,
} from '../showcase/spoken-recording-fixtures.mjs';
import { FRAMES_PER_SECOND, FRAME_SIZE } from '../showcase/video-encoding.mjs';
import { placeDrawnLaterCaptions, planCamera } from './close-ups.mjs';
import { Director } from './director.mjs';
import { finishWalkthrough } from './finishing.mjs';
import { choosePageParts } from './page-parts.mjs';
import { findFinalVideo, findRealtimeVideo } from './recording-folder.mjs';
import { caption, click, scene, type } from './script.mjs';

const RECORDING = { name: 'close-up', title: 'A close-up' };
const FONT_PIXELS = TEMPOS.review.captionFontPixels;
const WHOLE_PAGE = { x: 0, y: 0, width: 1280, height: 720 };
const FIELD = { x: 500, y: 200, width: 100, height: 40 };
const RECORDED_FIELD_WIDTH = 150;
const ZOOM = { box: FIELD, fromMilliseconds: 2000, toMilliseconds: 4000 };
const CAPTION = {
  text: 'The note is typed here.',
  box: { x: 490, y: 625, width: 300, height: 59 },
  wideSize: { width: 300, height: 59 },
  subjectBox: FIELD,
  fromMilliseconds: 1500,
  toMilliseconds: 4500,
};
const CAPTION_ROW = 960;
const BACKGROUND = { red: 0, green: 0, blue: 254 };

function describeTimeline(changes = {}) {
  return {
    chapters: [{ title: 'Type', description: '', atMilliseconds: 0 }],
    captions: [CAPTION],
    captionPlacements: [],
    timelapses: [],
    zooms: [ZOOM],
    drawnLaterCaptions: [CAPTION],
    actions: [],
    scenes: [{ title: 'Type', fromMilliseconds: 0, toMilliseconds: 6000 }],
    endMilliseconds: 6000,
    ...changes,
  };
}

// A blue page with one green field, at the size a walkthrough records.
function makeRealtimeVideo(file) {
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i'],
    `color=c=blue:size=${FRAME_SIZE.width}x${FRAME_SIZE.height}:rate=${FRAMES_PER_SECOND}:duration=6,drawbox=x=750:y=300:w=150:h=60:color=lime:t=fill`,
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
    file,
  ]);
}

function readRow(video, atSeconds, y) {
  const row = execFileSync('ffmpeg', [
    ...['-v', 'error', '-ss', String(atSeconds), '-i', video],
    ...[
      '-frames:v',
      '1',
      '-vf',
      `format=rgb24,crop=${FRAME_SIZE.width}:1:0:${y}`,
    ],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
  ]);
  return Array.from({ length: FRAME_SIZE.width }, (unused, x) => ({
    red: row[3 * x],
    green: row[3 * x + 1],
    blue: row[3 * x + 2],
  }));
}

// The field is found by its colour, since the picture moves under it.
function measureFieldWidth(video, atSeconds) {
  const widths = [];
  for (let y = 60; y < 800; y += 60) {
    const greenPixels = readRow(video, atSeconds, y).filter(
      ({ green, blue }) => green > 180 && blue < 90,
    );
    widths.push(greenPixels.length);
  }
  return Math.max(...widths, 0);
}

function countCaptionPixels(video, atSeconds) {
  return readRow(video, atSeconds, CAPTION_ROW).filter(
    ({ blue }) => BACKGROUND.blue - blue > 100,
  ).length;
}

describe('the camera of a zooming step', () => {
  it('moves in as the step starts, and back to the whole page as it ends', () => {
    const moves = planCamera([ZOOM], FONT_PIXELS);

    assert.deepEqual(
      moves.map(({ atMilliseconds }) => atMilliseconds),
      [2000, 4000],
    );
    assert.equal(moves[0].view.width, 640);
    assert.deepEqual(moves[1].view, WHOLE_PAGE);
  });

  it('goes straight to the next part when the next step zooms too', () => {
    const next = {
      box: { ...FIELD, x: 900 },
      fromMilliseconds: 4100,
      toMilliseconds: 6000,
    };

    const moves = planCamera([ZOOM, next], FONT_PIXELS);

    assert.deepEqual(
      moves.map(({ atMilliseconds }) => atMilliseconds),
      [2000, 4100, 6000],
    );
  });

  it('shows all of a part too large for the closest view', () => {
    const wideBox = { x: 100, y: 100, width: 900, height: 100 };

    const [{ view }] = planCamera([{ ...ZOOM, box: wideBox }], FONT_PIXELS);

    assert.ok(view.x <= wideBox.x);
    assert.ok(view.x + view.width >= wideBox.x + wideBox.width);
    assert.ok(view.width < WHOLE_PAGE.width);
  });

  it('puts the caption at the head of the picture when the part is at the foot of the page', () => {
    const lowBox = { x: 500, y: 670, width: 100, height: 40 };
    const zoom = { ...ZOOM, box: lowBox };

    const [placed] = placeDrawnLaterCaptions(
      [CAPTION],
      [zoom],
      planCamera([zoom], FONT_PIXELS),
    );

    assert.ok(placed.box.y < 100);
  });

  it('refuses a caption that zooms on a next step with nothing to show', () => {
    assert.throws(
      () => scene('Read', '', [caption('Read this.', { zoom: true })]),
      /the caption "Read this\." zooms on what the step after it acts on, and there is none/,
    );
  });
});

describe('a walkthrough with a close-up', { skip: !canPlayInChrome() }, () => {
  let browser;
  let folder;
  let video;

  before(async () => {
    browser = await chromium.launch({ channel: 'chrome' });
    folder = join(mkdtempSync(join(tmpdir(), 'ptah-close-ups-')), 'recording');
    mkdirSync(folder);
    const realtimeVideo = findRealtimeVideo(folder, RECORDING.name);
    makeRealtimeVideo(realtimeVideo);
    await finishWalkthrough(
      browser,
      RECORDING,
      folder,
      realtimeVideo,
      describeTimeline(),
      TEMPOS.review,
    );
    video = findFinalVideo(folder, RECORDING.name);
  });

  after(async () => {
    await browser?.close();
    removeFolder(dirname(folder));
  });

  it('shows the whole page until the step starts, and again once it has ended', () => {
    for (const seconds of [1.9, 4.8]) {
      const width = measureFieldWidth(video, seconds);
      assert.ok(Math.abs(width - RECORDED_FIELD_WIDTH) <= 4, `${width}`);
    }
  });

  it('shows the part twice as large while the step runs', () => {
    for (const seconds of [2.7, 3.9]) {
      const width = measureFieldWidth(video, seconds);
      assert.ok(Math.abs(width - 2 * RECORDED_FIELD_WIDTH) <= 6, `${width}`);
    }
  });

  it('keeps the caption whole and the same size throughout', () => {
    const [before, during, after] = [1.8, 3, 4.4].map((seconds) =>
      countCaptionPixels(video, seconds),
    );

    assert.ok(before > 250, `${before}`);
    assert.equal(during, before);
    assert.equal(after, before);
    assert.equal(countCaptionPixels(video, 5), 0);
  });

  it('keeps the real-time video, so it can be rendered again, and nothing else it made on the way', () => {
    assert.ok(existsSync(findRealtimeVideo(folder, RECORDING.name)));
    assert.ok(!existsSync(join(folder, 'close-ups.mp4')));
    assert.ok(!existsSync(join(folder, 'drawn-caption-1.png')));
  });
});

describe('a zooming step on a page', { skip: !canPlayInChrome() }, () => {
  it('starts and ends its close-up with the step, and one that opens another page ends it at the press', async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 720 },
      });
      await page.route('http://notes.test/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<label>Note <input></label> <a href="/notes">See</a>',
        }),
      );
      await page.goto('http://notes.test/');
      const startedAt = Date.now();
      const director = new Director(
        page,
        TEMPOS.review,
        () => Date.now() - startedAt,
        choosePageParts(),
      );

      const { zooms, actions, drawnLaterCaptions, captionPlacements } =
        await director.play([
          scene('Type', '', [
            caption('Type a note.', { zoom: true }),
            type((shown) => shown.getByLabel('Note'), 'Mend'),
            click((shown) => shown.getByRole('link'), {
              navigates: true,
              zoom: true,
            }),
          ]),
        ]);

      const [readsCaption, , pressesLink] = actions;
      assert.equal(zooms.length, 2);
      assert.ok(
        zooms[0].fromMilliseconds >= readsCaption.startedAtMilliseconds,
      );
      assert.ok(
        Math.abs(zooms[0].toMilliseconds - readsCaption.endedAtMilliseconds) <
          20,
      );
      assert.ok(zooms[1].toMilliseconds < pressesLink.endedAtMilliseconds);
      assert.ok(drawnLaterCaptions.length >= 1);
      assert.ok(
        drawnLaterCaptions.every(({ toMilliseconds }) => toMilliseconds > 0),
      );
      assert.deepEqual(captionPlacements, []);
    } finally {
      await browser.close();
    }
  });
});
