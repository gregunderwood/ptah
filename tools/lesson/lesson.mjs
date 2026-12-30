// Plays a lesson's actions on the real app and shoots each state it passes through, with where everything is. The voice and the video are made from these afterwards.

import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test as playwrightTest } from '@playwright/test';
import { WALKTHROUGH_TIMEOUT_MILLISECONDS } from '../walkthrough/recording-settings.mjs';
import { readControlOnScreen } from './control-names.mjs';
import { LESSON_FILES } from './lesson-files.mjs';
import { assertLessonScript, listLessonLines } from './lesson-script.mjs';
import { PAGE_SIZE } from './lesson-timeline.mjs';

export {
  change,
  choose,
  goTo,
  line,
  outline,
  press,
  runCommand,
  step,
  typeText,
} from './lesson-script.mjs';

// Sharp when the camera is close: a view half the page wide still has more pixels than the video.
const SHOT_SCALE = 3;
const DEFAULT_RECORDINGS_FOLDER = 'dist/showcase/walkthroughs';
const SETTLE_MILLISECONDS = 500;
const TYPED_SHOTS_AT_MOST = 16;
const CONTEXT_OPTIONS_KEPT = [
  'baseURL',
  'colorScheme',
  'extraHTTPHeaders',
  'httpCredentials',
  'ignoreHTTPSErrors',
  'locale',
  'storageState',
  'timezoneId',
];

const ACTION_PLAYERS = {
  outline: playOutline,
  press: playPress,
  choose: playChoose,
  typeText: playTyping,
  change: playChange,
  goTo: playGoTo,
};

export async function recordLesson(browser, script, projectUse = {}) {
  assertLessonScript(script);
  const folder = resolve(
    process.env['PTAH_RECORDINGS_FOLDER'] ?? DEFAULT_RECORDINGS_FOLDER,
    script.name,
  );
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(join(folder, LESSON_FILES.shots), { recursive: true });

  const context = await browser.newContext({
    ...pickContextOptions(projectUse),
    viewport: PAGE_SIZE,
    deviceScaleFactor: SHOT_SCALE,
  });
  try {
    const page = await context.newPage();
    await script.preparePage?.(page);
    await page.goto(script.startAt);
    const camera = new StillCamera(page, folder);
    const lines = [];
    for (const lessonLine of listLessonLines(script)) {
      lines.push(await playLine(camera, lessonLine));
    }
    writeRecording(folder, script, lines);
    console.log(
      `${script.name}: ${lines.length} lines and ${camera.countPictures()} pictures, in ${folder}`,
    );
  } finally {
    await context.close();
  }
}

function pickContextOptions(projectUse) {
  return Object.fromEntries(
    CONTEXT_OPTIONS_KEPT.filter(
      (option) => projectUse[option] !== undefined,
    ).map((option) => [option, projectUse[option]]),
  );
}

function writeRecording(folder, script, lines) {
  const recording = {
    name: script.name,
    title: script.title,
    steps: script.steps.map(({ title, hint }) => ({ title, hint })),
    words: script.words.map(({ word, meaning }) => ({ word, meaning })),
    notYet: script.notYet
      ? { lead: script.notYet.lead, detail: script.notYet.detail ?? '' }
      : null,
    lines,
  };
  writeFileSync(
    join(folder, LESSON_FILES.recording),
    `${JSON.stringify(recording, null, 2)}\n`,
  );
}

async function playLine(camera, lessonLine) {
  if (lessonLine.card) return lessonLine;
  const opening = await camera.shoot();
  const actions = [];
  for (const action of lessonLine.actions) {
    actions.push(await playAction(camera, lessonLine, action));
  }
  return { ...lessonLine, opening, actions };
}

async function playAction(camera, lessonLine, action) {
  try {
    const played = await ACTION_PLAYERS[action.verb](camera, action);
    return {
      verb: action.verb,
      at: action.at,
      boxes: [],
      results: [],
      ...played,
    };
  } catch (error) {
    throw new Error(
      `${lessonLine.id} (“${lessonLine.say}”) could not ${action.verb}: ${error.message}`,
    );
  }
}

async function playOutline(camera, action) {
  return camera.shootTargets(action.target);
}

async function playPress(camera, action) {
  const pointedAt = await camera.shootControl(action.target);
  await action.target(camera.page).click();
  await action.until?.(camera.page).waitFor();
  return { ...pointedAt, results: [await camera.shoot()] };
}

async function playChoose(camera, action) {
  const pointedAt = await camera.shootControl(action.target);
  await action.target(camera.page).selectOption(action.option);
  return { ...pointedAt, results: [await camera.shoot()] };
}

async function playTyping(camera, action) {
  const pointedAt = await camera.shootControl(action.target);
  const field = action.target(camera.page);
  await field.click();
  const results = [];
  let typedCharacters = 0;
  for (const piece of splitForTyping(action.text)) {
    await field.pressSequentially(piece);
    typedCharacters += piece.length;
    results.push({ ...(await camera.shoot()), typedCharacters });
  }
  return { ...pointedAt, text: action.text, results };
}

function splitForTyping(text) {
  const pieceLength = Math.ceil(text.length / TYPED_SHOTS_AT_MOST);
  const pieces = [];
  for (let start = 0; start < text.length; start += pieceLength) {
    pieces.push(text.slice(start, start + pieceLength));
  }
  return pieces;
}

async function playChange(camera, action) {
  await action.act(camera.page);
  return { results: [await camera.shoot()] };
}

async function playGoTo(camera, action) {
  await camera.page.goto(action.address);
  return { results: [await camera.shoot()] };
}

class StillCamera {
  constructor(page, folder) {
    this.page = page;
    this.folder = folder;
    this.picturesByContent = new Map();
  }

  async shootTargets(target) {
    const locators = [target].flat().map((findTarget) => findTarget(this.page));
    for (const locator of locators) {
      await locator.waitFor();
      await locator.scrollIntoViewIfNeeded();
    }
    const before = await this.shoot();
    const boxes = await Promise.all(
      locators.map((locator) => locator.boundingBox()),
    );
    return { before, boxes };
  }

  async shootControl(target) {
    const pointedAt = await this.shootTargets(target);
    const control = await target(this.page).evaluate(readControlOnScreen);
    return { ...pointedAt, ...control };
  }

  // The real pointer is parked in a corner, since the lesson draws its own.
  async shoot() {
    await this.page.mouse.move(PAGE_SIZE.width - 1, PAGE_SIZE.height - 1);
    await this.page.waitForLoadState();
    await this.page.evaluate(() => document.fonts.ready);
    await this.page.waitForTimeout(SETTLE_MILLISECONDS);
    const pixels = await this.page.screenshot({ animations: 'disabled' });
    return {
      picture: this.keepPicture(pixels),
      pageState: await this.describePageState(),
    };
  }

  // A screen that has not changed keeps its first name, so the video redraws nothing for it.
  keepPicture(pixels) {
    const content = createHash('sha256').update(pixels).digest('hex');
    if (!this.picturesByContent.has(content)) {
      const shotNumber = this.picturesByContent.size + 1;
      const picture = `shot-${String(shotNumber).padStart(3, '0')}`;
      writeFileSync(
        join(this.folder, LESSON_FILES.shots, `${picture}.png`),
        pixels,
      );
      this.picturesByContent.set(content, picture);
    }
    return this.picturesByContent.get(content);
  }

  countPictures() {
    return this.picturesByContent.size;
  }

  async describePageState() {
    return this.page.evaluate(() => {
      const openDialogs = document.querySelectorAll(
        'dialog[open], [role="dialog"], [role="alertdialog"]',
      ).length;
      return `${location.href} scrolled to ${scrollX},${scrollY} with ${openDialogs} dialogs`;
    });
  }
}

// A project whose setup needs fixtures of its own passes its own test, as a walkthrough does.
export function lesson(script, options = {}) {
  assertLessonScript(script);
  const test = options.test ?? playwrightTest;
  test.describe(script.title, () => {
    test.describe.configure({ timeout: WALKTHROUGH_TIMEOUT_MILLISECONDS });

    test.beforeAll(({ browser }, { project }) =>
      script.prepare?.({ browser, baseURL: project.use.baseURL }),
    );

    test.afterAll(({ browser }, { project }) =>
      script.cleanUp?.({ browser, baseURL: project.use.baseURL }),
    );

    test(script.name, async ({ browser }, { project }) => {
      await recordLesson(browser, script, project.use);
    });
  });
}
