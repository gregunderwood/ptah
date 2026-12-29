// Finished recordings made for a spec from a known timeline: each step's frames are one flat colour and each voiced line one tone, so a spec can read from the video alone which step shows while a line is heard.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describeClipPath } from './narration-audio.mjs';
import { TEMPOS, planTimelapse } from './pacing.mjs';
import { FRAMES_PER_SECOND, FRAME_SIZE } from './video-encoding.mjs';
import { buildVoice } from './voices/voice-providers.mjs';
import { toOutputMilliseconds } from './walkthrough-timeline.mjs';
import { finishWalkthrough } from '../walkthrough/finishing.mjs';

export const NARRATION = { provider: 'chatterbox', isProviderNamed: true };

const CHROME = '/opt/google/chrome/chrome';
const SILENCE_THRESHOLD = '-40dB';
const SHORTEST_SILENCE_SECONDS = 0.2;
const MILLISECONDS_PER_SECOND = 1000;
const STRIP_DIFFERENCE_AT_MOST = 1;
const COLOURS_BY_CHANNEL = ['red', 'lime', 'blue'];

export function canMakeRecordings() {
  return ['ffmpeg', 'ffprobe'].every(
    (program) => spawnSync(program, ['-version']).status === 0,
  );
}

export function canPlayInChrome() {
  return canMakeRecordings() && existsSync(CHROME);
}

// A machine with no voice installed, so a line with no clip kept can never be voiced for real.
export function describeVoicelessMachine(dataDir) {
  return { env: {}, freeMemoryBytes: 0, dataDir };
}

export function keepVoicedClip(clipsDir, text, seconds, machine) {
  const voice = buildVoice(NARRATION.provider, NARRATION, machine);
  const clip = join(clipsDir, describeClipPath(text, voice));
  mkdirSync(dirname(clip), { recursive: true });
  makeTone(clip, seconds);
  return clip;
}

export function makeTone(file, seconds) {
  runFfmpegQuietly([
    ...generate(`sine=frequency=440:duration=${seconds}`),
    '-ac',
    '1',
    file,
  ]);
}

function makeColourVideo(file, steps) {
  const { width, height } = FRAME_SIZE;
  runFfmpegQuietly([
    ...steps.flatMap((step) =>
      generate(
        `color=c=${step.colour}:size=${width}x${height}:rate=${FRAMES_PER_SECOND}:duration=${step.seconds}`,
      ),
    ),
    '-filter_complex',
    `${steps.map((step, index) => `[${index}:v]`).join('')}concat=n=${steps.length}:v=1:a=0[video]`,
    '-map',
    '[video]',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    file,
  ]);
}

function generate(source) {
  return ['-f', 'lavfi', '-i', source];
}

// steps are { colour, seconds, caption, isTimelapsed }, finished by the walkthrough recorder's own code.
export async function makeWalkthroughRecording(folder, name, steps) {
  mkdirSync(folder, { recursive: true });
  const realtimeVideo = join(folder, `${name}.realtime.mp4`);
  makeColourVideo(realtimeVideo, steps);
  const timeline = describeTimeline(steps);
  await finishWalkthrough(
    BADGE_BROWSER,
    { name, title: 'A made-up walkthrough' },
    folder,
    realtimeVideo,
    timeline,
    TEMPOS.review,
  );
  return timeline;
}

function describeTimeline(steps) {
  let endMilliseconds = 0;
  const placedSteps = steps.map((step) => {
    const fromMilliseconds = endMilliseconds;
    endMilliseconds += step.seconds * MILLISECONDS_PER_SECOND;
    return {
      isTimelapsed: step.isTimelapsed,
      title: step.caption,
      fromMilliseconds,
      toMilliseconds: endMilliseconds,
    };
  });
  return {
    chapters: placedSteps.map(({ title, fromMilliseconds }) => ({
      title,
      description: '',
      atMilliseconds: fromMilliseconds,
    })),
    captions: placedSteps.map(
      ({ title, fromMilliseconds, toMilliseconds }) => ({
        text: title,
        fromMilliseconds,
        toMilliseconds,
      }),
    ),
    captionPlacements: [],
    scenes: placedSteps,
    timelapses: placedSteps
      .filter((step) => step.isTimelapsed)
      .map(({ fromMilliseconds, toMilliseconds }) => ({
        fromMilliseconds,
        toMilliseconds,
        ...planTimelapse(toMilliseconds - fromMilliseconds),
      })),
    endMilliseconds,
  };
}

// The badge is the only thing finishing asks a browser for, so one small picture stands in for it.
const BADGE_BROWSER = {
  newPage: async () => ({
    setContent: async () => {},
    locator: () => ({
      screenshot: async ({ path }) =>
        runFfmpegQuietly([
          ...generate('color=c=white:size=40x20'),
          '-frames:v',
          '1',
          path,
        ]),
    }),
    close: async () => {},
  }),
};

// The step times recorded, on the final video's clock: squeezed as the video was, then moved past every hold before them.
export function placeRecordedSteps({ captions, timelapses }, holds) {
  const toPlayedSeconds = (recordedMilliseconds) => {
    const seconds =
      toOutputMilliseconds(recordedMilliseconds, timelapses) /
      MILLISECONDS_PER_SECOND;
    return holds
      .filter((hold) => hold.atSeconds < seconds)
      .reduce((sum, hold) => sum + hold.seconds, seconds);
  };
  return captions.map((caption) => ({
    text: caption.text,
    fromSeconds: toPlayedSeconds(caption.fromMilliseconds),
    toSeconds: toPlayedSeconds(caption.toMilliseconds),
  }));
}

// Read from the soundtrack itself, never from what the tool says it did.
export function listHeardStretches(video) {
  const { stderr } = spawnSync(
    'ffmpeg',
    [
      '-i',
      video,
      '-af',
      `silencedetect=noise=${SILENCE_THRESHOLD}:d=${SHORTEST_SILENCE_SECONDS}`,
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8' },
  );
  const silenceStarts = readSeconds(stderr, /silence_start: (-?[\d.]+)/g);
  const silenceEnds = readSeconds(stderr, /silence_end: ([\d.]+)/g);
  return silenceStarts.slice(1).map((toSeconds, index) => ({
    fromSeconds: silenceEnds[index],
    toSeconds,
  }));
}

function readSeconds(text, pattern) {
  return [...text.matchAll(pattern)].map((match) => Number(match[1]));
}

export function readColourAt(video, seconds) {
  const channels = [
    ...execFileSync('ffmpeg', [
      '-v',
      'error',
      '-ss',
      String(seconds),
      '-i',
      video,
      '-frames:v',
      '1',
      '-vf',
      'crop=2:2:900:600,scale=1:1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ]),
  ];
  return COLOURS_BY_CHANNEL[channels.indexOf(Math.max(...channels))];
}

// The strip a terminal video draws its captions in, small and grey, so two moments can be compared by what is written there.
export function readCaptionStripAt(video, seconds) {
  return execFileSync('ffmpeg', [
    '-v',
    'error',
    '-ss',
    String(seconds),
    '-i',
    video,
    '-frames:v',
    '1',
    '-vf',
    'crop=1920:120:0:920,scale=480:30',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    '-',
  ]);
}

export function isSameStrip(strip, otherStrip) {
  const difference = strip.reduce(
    (sum, brightness, index) => sum + Math.abs(brightness - otherStrip[index]),
    0,
  );
  return difference / strip.length < STRIP_DIFFERENCE_AT_MOST;
}

export function hasSound(video) {
  return execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type',
      '-of',
      'csv=p=0',
      video,
    ],
    { encoding: 'utf8' },
  ).includes('audio');
}

export function writeTerminalSession(folder, session) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'terminal.json'), JSON.stringify(session));
}

export function removeFolder(folder) {
  rmSync(folder, { recursive: true, force: true });
}

function runFfmpegQuietly(ffmpegArguments) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...ffmpegArguments]);
}
