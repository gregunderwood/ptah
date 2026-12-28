import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test as playwrightTest } from '@playwright/test';
import { findTempo } from '../showcase/pacing.mjs';
import { findBoxHookRefusal } from './box-hooks.mjs';
import { Director } from './director.mjs';
import { finishWalkthrough } from './finishing.mjs';
import { choosePageParts } from './page-parts.mjs';
import {
  WALKTHROUGH_TIMEOUT_MILLISECONDS,
  findRecordingSettingsProblem,
} from './recording-settings.mjs';
import { findRealtimeVideo } from './recording-folder.mjs';
import { summarizeScenes } from './scene-summary.mjs';
import { ScreencastRecorder } from './screencast-recorder.mjs';

const DEFAULT_RECORDINGS_FOLDER = 'dist/showcase/walkthroughs';
const DEFAULT_TEMPO = 'review';

export {
  caption,
  choose,
  click,
  emphasis,
  scene,
  type,
  waitFor,
} from './script.mjs';
export { ACCESSIBLE_PAGE_PARTS } from './page-parts.mjs';
export {
  RECORDING_USE,
  WALKTHROUGH_TIMEOUT_MILLISECONDS,
} from './recording-settings.mjs';

// ptah walkthrough sets PTAH_RECORDINGS_FOLDER; run by hand, the recordings land in the project's dist.
function findOutputFolder(name, environment = process.env) {
  const root =
    environment['PTAH_RECORDINGS_FOLDER'] ?? DEFAULT_RECORDINGS_FOLDER;
  return resolve(root, name);
}

async function requireRecordingSize(page) {
  const problem = findRecordingSettingsProblem(
    page.viewportSize(),
    await page.evaluate(() => devicePixelRatio),
  );
  if (problem) throw new Error(problem);
}

export async function recordWalkthrough(page, browser, script, options = {}) {
  const tempo = findTempo(
    process.env['PTAH_WALKTHROUGH_TEMPO'] ?? DEFAULT_TEMPO,
  );
  const folder = findOutputFolder(script.name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  await requireRecordingSize(page);
  await script.preparePage?.(page);
  await page.goto(script.startAt);
  const recorder = new ScreencastRecorder(page, join(folder, 'frames'));
  await recorder.start();
  await recorder.requireFramesOfRecordingSize();
  const director = new Director(
    page,
    tempo,
    () => recorder.elapsedMilliseconds(),
    choosePageParts(options.pageParts),
  );
  const timeline = await director.play(script.scenes);
  await recorder.stop();

  const realtimeVideo = findRealtimeVideo(folder, script.name);
  await recorder.encode(realtimeVideo);
  const finished = await finishWalkthrough(
    browser,
    script,
    folder,
    realtimeVideo,
    timeline,
    tempo,
  );
  console.log(
    `${script.name}: ${finished.durationSeconds.toFixed(1)} s at the ${tempo.name} tempo, ${recorder.droppedFrames()} early frames dropped, in ${folder}`,
  );
  summarizeScenes(folder).forEach((line) => console.log(`  ${line}`));
  finished.warnings.forEach((warning) => console.warn(`  ${warning}`));
}

// A project whose setup needs fixtures of its own passes its own test, or calls recordWalkthrough from one.
export function walkthrough(script, options = {}) {
  const boxHookRefusal = findBoxHookRefusal(script);
  if (boxHookRefusal) throw new Error(boxHookRefusal);
  const test = options.test ?? playwrightTest;
  test.describe(script.title, () => {
    // A paced recording, its setup and its finishing take minutes, far past Playwright's default.
    test.describe.configure({ timeout: WALKTHROUGH_TIMEOUT_MILLISECONDS });

    test.beforeAll(({ browser }, { project }) =>
      script.prepare?.({ browser, baseURL: project.use.baseURL }),
    );

    test.afterAll(({ browser }, { project }) =>
      script.cleanUp?.({ browser, baseURL: project.use.baseURL }),
    );

    test(script.name, async ({ page, browser }) => {
      await recordWalkthrough(page, browser, script, options);
    });
  });
}
