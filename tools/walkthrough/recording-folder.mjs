// The files of one finished recording, by the names the recorder gives them.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REALTIME_VIDEO_SUFFIX } from '../showcase/video-encoding.mjs';

export const RECORDING_FILES = {
  captions: 'captions.vtt',
  chapters: 'chapters.json',
  timeline: 'timeline.json',
  walkthrough: 'walkthrough.json',
};

export function findFinalVideo(folder, name) {
  return join(folder, `${name}.mp4`);
}

export function findRealtimeVideo(folder, name) {
  return join(folder, `${name}${REALTIME_VIDEO_SUFFIX}`);
}

export function readRecordingJson(folder, fileName) {
  const file = join(folder, fileName);
  if (!existsSync(file)) {
    throw new Error(
      `there is no recording in ${folder}: it has no ${fileName}`,
    );
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}
