import { findCaptionsCoveringSubjects } from '../showcase/caption-placement.mjs';
import { execFileSync } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  chapterCardMilliseconds,
  chapterCrossfadeMilliseconds,
  findBudgetOverruns,
} from '../showcase/pacing.mjs';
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
import { renderTimelapseBadgePage } from './overlays.mjs';

const MILLISECONDS_PER_SECOND = 1000;
const BADGE_DEVICE_SCALE = 1.5;

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

// Rendered by the browser, so the badge has the same fonts, and the emoji, as the captions.
async function renderBadges(browser, timeline, folder) {
  const page = await browser.newPage({ deviceScaleFactor: BADGE_DEVICE_SCALE });
  try {
    const badgeFiles = [];
    for (const [index, timelapse] of timeline.timelapses.entries()) {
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

function squeezeTimelapses(realtimeVideo, badgeFiles, timeline, videoFile) {
  const filter = buildTimelapseFilter(
    timeline.timelapses,
    timeline.endMilliseconds,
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
  timeline,
  folder,
  realtimeVideo,
  videoFile,
) {
  if (timeline.timelapses.length === 0) {
    renameSync(realtimeVideo, videoFile);
    return;
  }
  const badgeFiles = await renderBadges(browser, timeline, folder);
  squeezeTimelapses(realtimeVideo, badgeFiles, timeline, videoFile);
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

function measureScenes(timeline) {
  return timeline.scenes.map((scene) => ({
    title: scene.title,
    milliseconds:
      toOutputMilliseconds(scene.toMilliseconds, timeline.timelapses) -
      toOutputMilliseconds(scene.fromMilliseconds, timeline.timelapses),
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
  const videoFile = join(folder, `${name}.mp4`);
  await makeFinalVideo(browser, timeline, folder, realtimeVideo, videoFile);

  const chapters = buildChapters(timeline.chapters, timeline.timelapses);
  const durationSeconds =
    toOutputMilliseconds(timeline.endMilliseconds, timeline.timelapses) /
    MILLISECONDS_PER_SECOND;
  const cardSeconds =
    (chapterCardMilliseconds(tempo) + chapterCrossfadeMilliseconds()) /
    MILLISECONDS_PER_SECOND;
  const posterFiles = capturePosters(
    videoFile,
    listPosterSeconds(chapters, cardSeconds, durationSeconds),
    folder,
  );
  const warnings = [
    ...findBudgetOverruns(measureScenes(timeline)),
    ...findCaptionsCoveringSubjects(timeline.captionPlacements),
  ];

  writeJson(join(folder, 'chapters.json'), chapters);
  writeFileSync(
    join(folder, 'captions.vtt'),
    renderCaptionsVtt(timeline.captions, timeline.timelapses),
  );
  writeJson(join(folder, 'walkthrough.json'), {
    name,
    title,
    tempo: tempo.name,
    durationSeconds,
  });
  writeJson(join(folder, 'timeline.json'), {
    tempo: tempo.name,
    ...timeline,
    warnings,
  });
  return { videoFile, posterFiles, warnings, durationSeconds };
}
