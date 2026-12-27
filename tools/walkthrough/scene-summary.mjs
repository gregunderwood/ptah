// Says how each scene of a recording with fast scenes plays, read back from the files it left: its recorded and played length, and whether each caption stays up long enough to read.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCaptionsVtt } from '../showcase/clip-captions.mjs';
import {
  listPlayedTimelapses,
  titleCardMilliseconds,
} from '../showcase/fast-scenes.mjs';
import {
  describeSpeed,
  dwellMilliseconds,
  findTempo,
  formatSeconds,
} from '../showcase/pacing.mjs';
import { RECORDING_FILES, readRecordingJson } from './recording-folder.mjs';

const MILLISECONDS_PER_SECOND = 1000;

export function summarizeScenes(folder) {
  const timeline = readRecordingJson(folder, RECORDING_FILES.timeline);
  if (!timeline.scenes.some((scene) => scene.isFast)) return [];
  const chapters = readRecordingJson(folder, RECORDING_FILES.chapters);
  const { durationSeconds } = readRecordingJson(
    folder,
    RECORDING_FILES.walkthrough,
  );
  const captions = parseCaptionsVtt(
    readFileSync(join(folder, RECORDING_FILES.captions), 'utf8'),
  );
  const tempo = findTempo(timeline.tempo);
  const timelapses = listPlayedTimelapses(timeline, tempo);
  return timeline.scenes.flatMap((scene, sceneIndex) => {
    const startsAt = chapters[sceneIndex].seconds;
    const endsAt = chapters[sceneIndex + 1]?.seconds ?? durationSeconds;
    return [
      describeScene(scene, endsAt - startsAt, timelapses, tempo),
      ...captions
        .filter(
          (caption) =>
            caption.fromSeconds >= startsAt && caption.fromSeconds < endsAt,
        )
        .map((caption) => describeCaption(caption, tempo)),
    ];
  });
}

function describeScene(scene, playedSeconds, timelapses, tempo) {
  const recorded = formatSeconds(scene.toMilliseconds - scene.fromMilliseconds);
  const played = formatSeconds(playedSeconds * MILLISECONDS_PER_SECOND);
  const card = formatSeconds(titleCardMilliseconds(tempo));
  return `scene "${scene.title}": ${recorded} recorded, ${played} played ${describePace(scene, timelapses)}, ${card} of it the title card`;
}

function describePace(scene, timelapses) {
  const stretch = timelapses.find(
    (timelapse) =>
      timelapse.isFastScene &&
      timelapse.fromMilliseconds >= scene.fromMilliseconds &&
      timelapse.fromMilliseconds < scene.toMilliseconds,
  );
  return stretch
    ? `fast, at ${describeSpeed(stretch.speed)}`
    : 'at normal speed';
}

function describeCaption(caption, tempo) {
  const shown = formatSeconds(
    (caption.toSeconds - caption.fromSeconds) * MILLISECONDS_PER_SECOND,
  );
  const reading = formatSeconds(dwellMilliseconds(caption.text, tempo));
  return `  caption up ${shown}, takes ${reading} to read: "${caption.text}"`;
}
