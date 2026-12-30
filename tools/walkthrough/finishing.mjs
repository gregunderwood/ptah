import { findCaptionsCoveringSubjects } from '../showcase/caption-placement.mjs';
import { execFileSync } from 'node:child_process';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  listPlayedTimelapses,
  titleCardMilliseconds,
} from '../showcase/fast-scenes.mjs';
import { findBudgetOverruns } from '../showcase/pacing.mjs';
import {
  buildChapters,
  buildTimelapseFilter,
  listPosterSeconds,
  renderCaptionsVtt,
  toOutputMilliseconds,
} from '../showcase/walkthrough-timeline.mjs';
import {
  FRAMES_PER_SECOND,
  H264_OPTIONS,
  readFfmpegPath,
} from '../showcase/video-encoding.mjs';
import { drawCloseUps, hasCloseUps } from './close-ups.mjs';
import { renderTimelapseBadgePage } from './overlays.mjs';
import { RECORDING_FILES, findFinalVideo } from './recording-folder.mjs';

const MILLISECONDS_PER_SECOND = 1000;
const BADGE_DEVICE_SCALE = 1.5;
const CLOSE_UPS_FILE = 'close-ups.mp4';

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

// Rendered by the browser, so the badge has the same fonts, and the emoji, as the captions.
async function renderBadges(browser, timelapses, folder) {
  const page = await browser.newPage({ deviceScaleFactor: BADGE_DEVICE_SCALE });
  try {
    const badgeFiles = [];
    for (const [index, timelapse] of timelapses.entries()) {
      const badgeFile = join(folder, `timelapse-badge-${index + 1}.png`);
      await page.setContent(renderTimelapseBadgePage(timelapse.label));
      await page
        .locator('.badge')
        .screenshot({ path: badgeFile, omitBackground: true });
      badgeFiles.push(badgeFile);
    }
    return badgeFiles;
  } finally {
    await page.close();
  }
}

function squeezeTimelapses(
  realtimeVideo,
  badgeFiles,
  { timelapses, endMilliseconds },
  videoFile,
) {
  const filter = buildTimelapseFilter(
    timelapses,
    endMilliseconds,
    FRAMES_PER_SECOND,
  );
  execFileSync(readFfmpegPath(), [
    '-v',
    'error',
    '-y',
    '-i',
    realtimeVideo,
    ...badgeFiles.flatMap((badgeFile) => ['-i', badgeFile]),
    '-filter_complex',
    filter,
    '-map',
    '[walkthrough]',
    ...H264_OPTIONS,
    videoFile,
  ]);
}

// With nothing to squeeze, the real-time video is the final one, not encoded a second time.
async function makeFinalVideo(
  browser,
  playback,
  folder,
  realtimeVideo,
  videoFile,
) {
  if (playback.timelapses.length === 0) {
    renameSync(realtimeVideo, videoFile);
    return;
  }
  const badgeFiles = await renderBadges(browser, playback.timelapses, folder);
  squeezeTimelapses(realtimeVideo, badgeFiles, playback, videoFile);
}

// The real-time video is kept untouched beside a recording with close-ups, to be rendered again from.
async function frameRecording(browser, recording, folder) {
  if (!hasCloseUps(recording.timeline)) {
    return { framedVideo: recording.realtimeVideo, closeUpPlacements: [] };
  }
  const framedVideo = join(folder, CLOSE_UPS_FILE);
  const closeUpPlacements = await drawCloseUps(browser, {
    ...recording,
    folder,
    output: framedVideo,
  });
  return { framedVideo, closeUpPlacements };
}

function capturePosters(videoFile, posterSeconds, folder) {
  return posterSeconds.map((seconds, index) => {
    const posterFile = join(folder, `poster-${index + 1}.png`);
    execFileSync(readFfmpegPath(), [
      '-v',
      'error',
      '-y',
      '-ss',
      String(seconds),
      '-i',
      videoFile,
      '-frames:v',
      '1',
      posterFile,
    ]);
    return posterFile;
  });
}

function measureScenes(scenes, timelapses) {
  return scenes.map((scene) => ({
    title: scene.title,
    milliseconds:
      toOutputMilliseconds(scene.toMilliseconds, timelapses) -
      toOutputMilliseconds(scene.fromMilliseconds, timelapses),
  }));
}

export async function finishWalkthrough(
  browser,
  { name, title },
  folder,
  realtimeVideo,
  timeline,
  tempo,
) {
  const videoFile = findFinalVideo(folder, name);
  const timelapses = listPlayedTimelapses(timeline, tempo);
  const { framedVideo, closeUpPlacements } = await frameRecording(
    browser,
    { realtimeVideo, timeline, captionFontPixels: tempo.captionFontPixels },
    folder,
  );
  await makeFinalVideo(
    browser,
    { timelapses, endMilliseconds: timeline.endMilliseconds },
    folder,
    framedVideo,
    videoFile,
  );
  if (framedVideo !== realtimeVideo) rmSync(framedVideo, { force: true });

  const chapters = buildChapters(timeline.chapters, timelapses);
  const durationSeconds =
    toOutputMilliseconds(timeline.endMilliseconds, timelapses) /
    MILLISECONDS_PER_SECOND;
  const cardSeconds = titleCardMilliseconds(tempo) / MILLISECONDS_PER_SECOND;
  const posterFiles = capturePosters(
    videoFile,
    listPosterSeconds(chapters, cardSeconds, durationSeconds),
    folder,
  );
  const warnings = [
    ...findBudgetOverruns(measureScenes(timeline.scenes, timelapses)),
    ...findCaptionsCoveringSubjects([
      ...timeline.captionPlacements,
      ...closeUpPlacements,
    ]),
  ];

  writeJson(join(folder, RECORDING_FILES.chapters), chapters);
  writeFileSync(
    join(folder, RECORDING_FILES.captions),
    renderCaptionsVtt(timeline.captions, timelapses),
  );
  writeJson(join(folder, RECORDING_FILES.walkthrough), {
    name,
    title,
    tempo: tempo.name,
    durationSeconds,
  });
  writeJson(join(folder, RECORDING_FILES.timeline), {
    tempo: tempo.name,
    ...timeline,
    warnings,
  });
  return { videoFile, posterFiles, warnings, durationSeconds };
}
