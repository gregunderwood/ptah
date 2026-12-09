// What the reel and a demo share in assembling one video: shooting card pages, measuring clips, encoding, and joining the parts under their narration.

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  buildJoinArguments,
  buildSoundtrackArguments,
  renderConcatList,
} from './reel-filters.mjs';
import {
  FRAME_SIZE,
  readFfmpegPath,
  readFfprobePath,
} from './video-encoding.mjs';

export const PLAYER_TEMPLATE = fileURLToPath(
  new URL('../pr-video/player.html', import.meta.url),
);

const SEGMENT_LIST_FILE = 'segments.txt';
const SILENT_VIDEO_FILE = 'silent.mp4';

// Shot by the same Chrome the walkthroughs record with, so cards and captions share their fonts.
export async function shootPictures(pictures) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: FRAME_SIZE });
    for (const picture of pictures) {
      await page.setContent(picture.html);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: picture.file,
        omitBackground: picture.isOverlay,
      });
    }
  } finally {
    await browser.close();
  }
}

export function measureMediaSeconds(file) {
  const output = execFileSync(
    readFfprobePath(),
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { encoding: 'utf8' },
  );
  return Number(output.trim());
}

// Every segment is encoded alike, so they join without encoding again; the narration is then laid over the joined video.
export function joinUnderNarration({
  segmentFiles,
  segmentsDir,
  placements,
  output,
}) {
  const listFile = join(segmentsDir, SEGMENT_LIST_FILE);
  writeFileSync(listFile, renderConcatList(segmentFiles));
  const silentVideo = join(segmentsDir, SILENT_VIDEO_FILE);
  runFfmpeg(buildJoinArguments({ listFile, output: silentVideo }));
  if (placements.length === 0) {
    copyFileSync(silentVideo, output);
    return;
  }
  runFfmpeg(
    buildSoundtrackArguments({ video: silentVideo, placements, output }),
  );
}

export function runFfmpeg(ffmpegArguments) {
  execFileSync(readFfmpegPath(), ffmpegArguments, {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
}

export function numberFile(index, name, extension) {
  return `${String(index + 1).padStart(2, '0')}-${name}.${extension}`;
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}
