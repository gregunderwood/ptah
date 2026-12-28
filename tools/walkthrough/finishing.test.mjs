import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEMPOS } from '../showcase/pacing.mjs';
import { finishWalkthrough } from './finishing.mjs';
import { BROWSER_STAND_IN, useFfmpegStandIn } from './finishing-stand-ins.mjs';

const RECORDING = { name: 'notes-tour', title: 'Finding the notes' };
const RECORDINGS_WITH_NO_FAST_SCENE = [
  { name: 'nothing-sped-up', tempo: TEMPOS.review },
  { name: 'timelapsed-wait', tempo: TEMPOS.present },
];

let scratchDir;
let ffmpeg;

function readRecording(name, part) {
  return JSON.parse(
    readFileSync(
      new URL(`./finishing-recordings/${name}.${part}.json`, import.meta.url),
      'utf8',
    ),
  );
}

async function finish(timeline, tempo) {
  const folder = join(scratchDir, 'recording');
  mkdirSync(folder);
  const realtimeVideo = join(folder, `${RECORDING.name}.realtime.mp4`);
  writeFileSync(realtimeVideo, 'the real-time video');
  await finishWalkthrough(
    BROWSER_STAND_IN,
    RECORDING,
    folder,
    realtimeVideo,
    timeline,
    tempo,
  );
  return {
    ffmpegCalls: ffmpeg
      .readCalls()
      .map((call) => call.replaceAll(scratchDir, '<scratch>')),
    files: Object.fromEntries(
      readdirSync(folder)
        .sort()
        .map((file) => [file, readFileSync(join(folder, file), 'utf8')]),
    ),
  };
}

beforeEach(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'ptah-finishing-'));
  ffmpeg = useFfmpegStandIn(scratchDir);
});

afterEach(() => {
  delete process.env['FFMPEG'];
  rmSync(scratchDir, { recursive: true, force: true });
});

// The expected files were written by the recorder as it was before a scene could be marked fast.
describe('finishing a recording with no fast scene', () => {
  for (const { name, tempo } of RECORDINGS_WITH_NO_FAST_SCENE) {
    it(`makes the same video, chapters, captions, posters and warnings as ever: ${name}`, async () => {
      const finished = await finish(readRecording(name, 'timeline'), tempo);

      assert.deepEqual(finished, readRecording(name, 'finished'));
    });
  }
});
