import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { addChangedAreas } from './changed-area.mjs';
import { renderDeck } from './deck.mjs';
import { canPlayInChrome, removeFolder } from './spoken-recording-fixtures.mjs';
import { buildStoryboard } from './storyboard.mjs';
import {
  API_ITEM,
  HEAD,
  LESSON_DATA,
  LESSON_ITEM,
  RED_GREEN_ITEM,
  SCREENSHOTS_COMMENT,
  TERMINAL_ITEM,
  WALKTHROUGH_ITEM,
  buildInputs,
} from './storyboard-fixtures.mjs';
import { readEvidenceFromComments } from './evidence-comments.mjs';

const LAPTOP = { width: 1366, height: 768 };
const PHONE = { width: 390, height: 844 };
const LESSON_SECONDS = 6;
const SECOND_STEP_SECONDS = 4;
const MEDIA_FILES = {
  lesson: 'lesson.mp4',
  walkthrough: 'walkthrough.mp4',
  terminal: 'terminal.mp4',
  picture: 'picture.png',
};
const CHANGED_PART = { x: 500, y: 1400, width: 300, height: 120 };
const REMOTE_MEDIA = /"https:\/\/media\.example\/[^"]*\.(mp4|png|gif)"/g;

function makeVideo(file, seconds) {
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y'],
    ...['-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30:d=${seconds}`],
    ...['-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`],
    ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '15'],
    ...['-c:a', 'aac', '-movflags', '+faststart', file],
  ]);
}

function makePicture(file) {
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi'],
    ...['-i', 'testsrc2=size=1280x2400', '-frames:v', '1', file],
  ]);
}

// The changed part is green before and red after, so what each side shows can be read from its colour.
function makeChangedPage(file, colour) {
  const { x, y, width, height } = CHANGED_PART;
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i'],
    `color=c=white:size=1280x2400,drawbox=x=${x}:y=${y}:w=${width}:h=${height}:color=${colour}:t=fill`,
    ...['-frames:v', '1', file],
  ]);
}

async function writeCroppedPage(folder) {
  mkdirSync(folder, { recursive: true });
  makeChangedPage(join(folder, 'before.png'), 'lime');
  makeChangedPage(join(folder, 'after.png'), 'red');
  const storyboard = buildPageStoryboard({ hasLesson: false });
  const scene = storyboard.scenes.find(
    ({ layout }) => layout === 'screenshots',
  );
  scene.content.desktop = { before: 'before.png', after: 'after.png' };
  scene.content.phone = { before: null, after: null };
  writePage(
    folder,
    await addChangedAreas({ ...storyboard, scenes: [scene] }, folder),
  );
}

function buildPageStoryboard({ hasLesson }) {
  const inputs = buildInputs();
  return buildStoryboard({
    ...inputs,
    evidence: [
      ...(hasLesson ? [LESSON_ITEM] : []),
      ...readEvidenceFromComments([{ body: SCREENSHOTS_COMMENT }]),
      WALKTHROUGH_ITEM,
      { ...TERMINAL_ITEM, commit: HEAD },
      API_ITEM,
      RED_GREEN_ITEM,
    ],
    evidenceData: {
      ...inputs.evidenceData,
      [LESSON_ITEM.files.data]: {
        ...LESSON_DATA,
        durationSeconds: LESSON_SECONDS,
        chapters: [
          { key: 'outcome', title: 'What you will learn', seconds: 0 },
          { key: 'step-1', title: '1. Choose a level', seconds: 2 },
          { key: 'step-2', title: '2. Send it', seconds: SECOND_STEP_SECONDS },
        ],
      },
    },
  });
}

// The page's own files stand in for the ones it would load from the media bucket.
function pointAtLocalMedia(page) {
  return page.replace(REMOTE_MEDIA, (address, extension) => {
    if (extension !== 'mp4') return `"${MEDIA_FILES.picture}"`;
    if (address.includes(LESSON_DATA.name)) return `"${MEDIA_FILES.lesson}"`;
    return address.includes('terminal')
      ? `"${MEDIA_FILES.terminal}"`
      : `"${MEDIA_FILES.walkthrough}"`;
  });
}

function writePage(folder, storyboard) {
  mkdirSync(folder, { recursive: true });
  const { 'index.html': page, 'deck.css': styles } = renderDeck(storyboard);
  writeFileSync(join(folder, 'index.html'), pointAtLocalMedia(page));
  writeFileSync(join(folder, 'deck.css'), styles);
  makeVideo(join(folder, MEDIA_FILES.lesson), LESSON_SECONDS);
  makeVideo(join(folder, MEDIA_FILES.walkthrough), 2);
  makeVideo(join(folder, MEDIA_FILES.terminal), 2);
  makePicture(join(folder, MEDIA_FILES.picture));
}

describe('the presentation in a browser', { skip: !canPlayInChrome() }, () => {
  let workFolder;
  let browser;

  before(async () => {
    workFolder = mkdtempSync(join(tmpdir(), 'presentation-'));
    writePage(
      join(workFolder, 'taught'),
      buildPageStoryboard({ hasLesson: true }),
    );
    writePage(
      join(workFolder, 'untaught'),
      buildPageStoryboard({ hasLesson: false }),
    );
    await writeCroppedPage(join(workFolder, 'cropped'));
    writePage(
      join(workFolder, 'missing'),
      buildPageStoryboard({ hasLesson: true }),
    );
    rmSync(join(workFolder, 'missing', MEDIA_FILES.lesson));
    browser = await chromium.launch({
      channel: 'chrome',
      args: ['--autoplay-policy=document-user-activation-required'],
    });
  });

  after(async () => {
    await browser?.close();
    if (workFolder) removeFolder(workFolder);
  });

  async function openPage(name, viewport) {
    const page = await browser.newPage({ viewport });
    await page.goto(pathToFileURL(join(workFolder, name, 'index.html')).href);
    return page;
  }

  function readPlayers(page) {
    return page.evaluate(() =>
      [...document.querySelectorAll('video')].map((video) => ({
        isLesson: video.id === 'lesson',
        isPlaying: !video.paused,
        isSilent: video.muted,
        seconds: video.currentTime,
      })),
    );
  }

  async function waitForLesson(page, seconds) {
    await page.waitForFunction((reached) => {
      const lesson = document.getElementById('lesson');
      return !lesson.paused && lesson.currentTime > reached;
    }, seconds);
  }

  it('opens on the lesson, as wide as the page, above the proof', async () => {
    const page = await openPage('taught', LAPTOP);
    const lesson = await page.locator('#lesson').boundingBox();
    const proof = await page.locator('#proof').boundingBox();
    assert.ok(lesson.width > 1000, `${lesson.width} px wide`);
    assert.ok(lesson.y < 200 && proof.y > lesson.y + lesson.height);
    await page.close();
  });

  it('starts each step from its own button', async () => {
    const page = await openPage('taught', LAPTOP);
    await page.getByRole('button', { name: '2. Send it' }).click();
    await waitForLesson(page, SECOND_STEP_SECONDS);
    const [lesson] = await readPlayers(page);
    assert.ok(
      lesson.seconds < SECOND_STEP_SECONDS + 1.5,
      `${lesson.seconds} s in`,
    );
    await page.close();
  });

  it('plays the lesson to its end with sound, and starts nothing else', async () => {
    const page = await openPage('taught', LAPTOP);
    await page.getByRole('button', { name: '1. Choose a level' }).click();
    await page.waitForFunction(() => document.getElementById('lesson').ended);
    const players = await readPlayers(page);
    const proofPlayers = players.filter(({ isLesson }) => !isLesson);
    assert.equal(players.find(({ isLesson }) => isLesson).isSilent, false);
    assert.equal(proofPlayers.length, 2);
    for (const player of proofPlayers) {
      assert.deepEqual(player, {
        isLesson: false,
        isPlaying: false,
        isSilent: true,
        seconds: 0,
      });
    }
    await page.close();
  });

  for (const [device, viewport] of Object.entries({ LAPTOP, PHONE })) {
    it(`shows every picture whole on a ${device.toLowerCase()}, however tall it is`, async () => {
      const page = await openPage('taught', viewport);
      const pictures = page.locator('.shots img');
      for (const picture of await pictures.all()) {
        await picture.scrollIntoViewIfNeeded();
        await picture.evaluate((image) => image.decode());
      }
      const shapes = await pictures.evaluateAll((images) =>
        images.map((image) => ({
          drawn: image.clientHeight / image.clientWidth,
          whole: image.naturalHeight / image.naturalWidth,
        })),
      );
      assert.ok(shapes.length > 0);
      for (const { drawn, whole } of shapes) {
        assert.ok(Math.abs(drawn - whole) < 0.02, `${drawn} of ${whole}`);
      }
      await page.close();
    });
  }

  it('says so when the lesson’s video is missing, with a way to open it', async () => {
    const page = await openPage('missing', LAPTOP);
    await page.getByRole('button', { name: '2. Send it' }).click();
    const problem = page.getByRole('alert');
    await problem.waitFor();
    assert.match(await problem.innerText(), /could not be played here/);
    assert.equal(
      await problem.getByRole('link').getAttribute('href'),
      MEDIA_FILES.lesson,
    );
    await page.close();
    const working = await openPage('taught', LAPTOP);
    assert.equal(await working.getByRole('alert').count(), 0);
    await working.close();
  });

  for (const name of ['taught', 'untaught']) {
    it(`keeps the ${name} page inside a phone's screen, its tables scrolling on their own`, async () => {
      const page = await openPage(name, PHONE);
      const tooWide = await page.evaluate(() =>
        [...document.querySelectorAll('main *')]
          .filter((element) => !element.closest('.scroll table'))
          .filter(
            (element) => element.getBoundingClientRect().right > innerWidth,
          )
          .map((element) => element.outerHTML.slice(0, 80)),
      );
      assert.deepEqual(tooWide, []);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        PHONE.width,
      );
      await page.close();
    });
  }

  it('stacks before above after on a phone, each as wide as the screen allows', async () => {
    const page = await openPage('taught', PHONE);
    const [first, second] = await page
      .locator('.shots.desktop.pair figure')
      .evaluateAll((figures) =>
        figures.map((figure) => {
          const { x, y, width, height } = figure.getBoundingClientRect();
          return { x, width, top: y, bottom: y + height };
        }),
      );
    assert.equal(first.x, second.x);
    assert.ok(second.top >= first.bottom);
    assert.ok(first.width > 340);
    await page.close();
  });

  for (const [screen, viewport] of [
    ['a laptop', LAPTOP],
    ['a phone', PHONE],
  ]) {
    it(`shows the same changed part of both pages, large enough to read, on ${screen}`, async () => {
      const page = await openPage('cropped', viewport);
      const crops = page.locator('.crop');
      assert.equal(await crops.count(), 2);
      const [before, after] = await crops.evaluateAll((windows) =>
        windows.map((shownWindow) => {
          const frame = shownWindow.getBoundingClientRect();
          const picture = shownWindow
            .querySelector('img')
            .getBoundingClientRect();
          return {
            width: frame.width,
            height: frame.height,
            pictureScale: picture.width / 1280,
            leftShown: frame.x - picture.x,
            topShown: frame.y - picture.y,
          };
        }),
      );
      assert.deepEqual(before, after);
      assert.ok(before.pictureScale > 0.9, `${before.pictureScale}`);
      const centre = {
        x: CHANGED_PART.x + CHANGED_PART.width / 2,
        y: CHANGED_PART.y + CHANGED_PART.height / 2,
      };
      const shownAt = {
        x: centre.x * before.pictureScale - before.leftShown,
        y: centre.y * before.pictureScale - before.topShown,
      };
      assert.ok(shownAt.x > 0 && shownAt.x < before.width);
      assert.ok(shownAt.y > 0 && shownAt.y < before.height);
      await page.close();
    });
  }

  it('opens an older pull request on its proof, saying there is no lesson', async () => {
    const page = await openPage('untaught', LAPTOP);
    assert.match(
      await page.locator('.notice').innerText(),
      /No lesson\. This pull request was planned without one/,
    );
    const proof = await page.locator('#proof').boundingBox();
    assert.ok(proof.y < LAPTOP.height);
    await page.close();
  });
});
