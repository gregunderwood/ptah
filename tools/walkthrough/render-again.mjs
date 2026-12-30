// Renders a finished recording again with the scenes named marked fast, from its real-time video and timeline alone, visiting no app or box.
// Usage, from ptah walkthrough --local --fast-scenes:
//   render-again.mjs render <recording folder> <work folder> [scene title...]    makes every file again in the work folder; with no titles, every scene plays as recorded
//   render-again.mjs replace <recording folder> <work folder>                    puts them in the recording's place

import {
  copyFileSync,
  existsSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { listPlayedTimelapses } from '../showcase/fast-scenes.mjs';
import { findTempo } from '../showcase/pacing.mjs';
import { REALTIME_VIDEO_SUFFIX } from '../showcase/video-encoding.mjs';
import { hasCloseUps } from './close-ups.mjs';
import { finishWalkthrough } from './finishing.mjs';
import {
  RECORDING_FILES,
  findFinalVideo,
  findRealtimeVideo,
  readRecordingJson,
} from './recording-folder.mjs';
import { summarizeScenes } from './scene-summary.mjs';

const MADE_ONLY_FOR_SOME_RECORDINGS =
  /^(poster-\d+\.png|timelapse-badge-\d+\.png|.+\.realtime\.mp4)$/;

const USAGE = `Usage, from ptah walkthrough --local --fast-scenes:
  render-again.mjs render <recording folder> <work folder> [scene title...]
  render-again.mjs replace <recording folder> <work folder>`;

const COMMANDS = {
  render: renderInBrowser,
  replace: replaceRecording,
};

export function markFastScenes(timeline, fastTitles) {
  const titles = timeline.scenes.map((scene) => scene.title);
  const unknownTitles = fastTitles.filter((title) => !titles.includes(title));
  if (unknownTitles.length > 0) {
    throw new Error(
      `the recording has no scene ${quoteEach(unknownTitles)}. Its scenes: ${quoteEach(titles)}`,
    );
  }
  return {
    ...timeline,
    scenes: timeline.scenes.map(({ isFast, ...scene }) =>
      fastTitles.includes(scene.title) ? { ...scene, isFast: true } : scene,
    ),
  };
}

function quoteEach(titles) {
  return titles.map((title) => `"${title}"`).join(', ');
}

// A recording with nothing sped up and no close-up has only its final video, which is then the real-time one.
export function findRecordedVideo(folder, name, timeline) {
  const realtimeVideo = findRealtimeVideo(folder, name);
  if (existsSync(realtimeVideo)) return realtimeVideo;
  const finalVideo = findFinalVideo(folder, name);
  if (!existsSync(finalVideo)) {
    throw new Error(
      `there is no recording in ${folder}: it has no ${name}.mp4`,
    );
  }
  const isChanged =
    listPlayedTimelapses(timeline, findTempo(timeline.tempo)).length > 0 ||
    hasCloseUps(timeline);
  if (isChanged) {
    throw new Error(
      `${folder} has lost its real-time video, ${name}${REALTIME_VIDEO_SUFFIX}, and its final one is already sped up or zoomed, so record it again`,
    );
  }
  return finalVideo;
}

export async function renderRecordingAgain(
  openBrowser,
  folder,
  workDir,
  fastTitles,
) {
  const recorded = readRecordingJson(folder, RECORDING_FILES.timeline);
  const { name, title } = readRecordingJson(
    folder,
    RECORDING_FILES.walkthrough,
  );
  const timeline = markFastScenes(recorded, fastTitles);
  const recordedVideo = findRecordedVideo(folder, name, recorded);
  const realtimeVideo = findRealtimeVideo(workDir, name);
  copyFileSync(recordedVideo, realtimeVideo);
  const browser = await openBrowser();
  try {
    return await finishWalkthrough(
      browser,
      { name, title },
      workDir,
      realtimeVideo,
      timeline,
      findTempo(timeline.tempo),
    );
  } finally {
    await browser.close();
  }
}

async function renderInBrowser(folder, workDir, ...fastTitles) {
  const { durationSeconds: secondsBefore } = readRecordingJson(
    folder,
    RECORDING_FILES.walkthrough,
  );
  const finished = await renderRecordingAgain(
    () => chromium.launch({ channel: 'chrome' }),
    folder,
    workDir,
    fastTitles,
  );
  console.log(
    `  ${secondsBefore.toFixed(1)} s before, ${finished.durationSeconds.toFixed(1)} s now`,
  );
  for (const line of [...summarizeScenes(workDir), ...finished.warnings]) {
    console.log(`  ${line}`);
  }
}

// The real-time video goes first, so the recording can be rendered again even if the rest is cut short.
export function replaceRecording(folder, workDir) {
  const madeFiles = readdirSync(workDir).sort(
    (first, second) => isRealtimeVideo(second) - isRealtimeVideo(first),
  );
  for (const file of madeFiles) {
    renameSync(join(workDir, file), join(folder, file));
  }
  readdirSync(folder)
    .filter(
      (file) =>
        MADE_ONLY_FOR_SOME_RECORDINGS.test(file) && !madeFiles.includes(file),
    )
    .forEach((file) => rmSync(join(folder, file)));
}

function isRealtimeVideo(file) {
  return file.endsWith(REALTIME_VIDEO_SUFFIX);
}

async function main() {
  const [commandName, folder, workDir, ...rest] = process.argv.slice(2);
  const command = COMMANDS[commandName];
  if (!command || !folder || !workDir) throw new Error(USAGE);
  await command(folder, workDir, ...rest);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`walkthrough: ${error.message}`);
    process.exit(1);
  });
}
