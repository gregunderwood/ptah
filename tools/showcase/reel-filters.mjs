// The ffmpeg command lines that turn each planned reel segment into a clip, and the clips into one reel.

import { FADE_SECONDS, SCREENSHOT_TIMING } from './reel-plan.mjs';
import {
  FRAME_SIZE,
  FRAMES_PER_SECOND,
  H264_OPTIONS,
} from './video-encoding.mjs';

const PAN_PIXELS_PER_SECOND = 150;
const BACKDROP_COLOUR = '0x0f151e';
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const SECONDS_DECIMALS = 3;
const MILLISECONDS_PER_SECOND = 1000;
const SOUNDTRACK_SAMPLE_RATE = 48000;
const SOUNDTRACK_OPTIONS = ['-c:a', 'aac', '-b:a', '160k'];

export function readPngSize(bytes) {
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return null;
  }
  return {
    width: bytes.readUInt32BE(PNG_WIDTH_OFFSET),
    height: bytes.readUInt32BE(PNG_HEIGHT_OFFSET),
  };
}

// A screenshot fills the frame's width, so a tall page pans and a short one sits on the backdrop.
export function toFrameHeight(imageSize) {
  const scaled = (imageSize.height * FRAME_SIZE.width) / imageSize.width;
  return Math.max(FRAME_SIZE.height, Math.round(scaled / 2) * 2);
}

// Before and after pan the same distance, so the wipe compares the same part of the page.
export function findPanDistance(imageSizes, seconds) {
  const shortestHeight = Math.min(...imageSizes.map(toFrameHeight));
  const overflow = shortestHeight - FRAME_SIZE.height;
  return Math.max(
    0,
    Math.min(overflow, Math.round(seconds * PAN_PIXELS_PER_SECOND)),
  );
}

// Eased, so a pan starts and settles gently rather than at a constant crawl.
export function buildPanExpression({ fromY, toY, startSeconds, seconds }) {
  const progress = `clip((t-${formatSeconds(startSeconds)})/${formatSeconds(seconds)},0,1)`;
  return `${fromY}+(${toY - fromY})*${progress}*${progress}*(3-2*${progress})`;
}

export function buildFadeFilter(seconds) {
  const fadeOutStart = formatSeconds(Math.max(seconds - FADE_SECONDS, 0));
  return `fade=t=in:st=0:d=${FADE_SECONDS},fade=t=out:st=${fadeOutStart}:d=${FADE_SECONDS}`;
}

function buildFramedScreenshotFilter(panExpression) {
  return [
    `scale=${FRAME_SIZE.width}:-2:flags=lanczos`,
    `pad=${FRAME_SIZE.width}:'max(ih,${FRAME_SIZE.height})':0:0:color=${BACKDROP_COLOUR}`,
    `crop=${FRAME_SIZE.width}:${FRAME_SIZE.height}:0:'${panExpression}'`,
    'setsar=1',
  ].join(',');
}

function buildEncodeArguments(output) {
  return [
    '-map',
    '[segment]',
    '-r',
    String(FRAMES_PER_SECOND),
    '-an',
    ...H264_OPTIONS,
    output,
  ];
}

function loopImage(image, seconds) {
  return [
    '-loop',
    '1',
    '-framerate',
    String(FRAMES_PER_SECOND),
    '-t',
    formatSeconds(seconds),
    '-i',
    image,
  ];
}

export function buildCardArguments({ image, seconds, output }) {
  return [
    '-v',
    'error',
    '-y',
    ...loopImage(image, seconds),
    '-filter_complex',
    `[0:v]setsar=1,${buildFadeFilter(seconds)},format=yuv420p[segment]`,
    ...buildEncodeArguments(output),
  ];
}

// Inputs: 0 the before shot, 1 the after shot, 2 and 3 their overlays. Before pans down, the wipe shows after, and after pans back up and holds while narration runs on.
export function buildWipeArguments({
  before,
  after,
  beforeOverlay,
  afterOverlay,
  panDistance,
  afterSeconds = SCREENSHOT_TIMING.afterSeconds,
  output,
}) {
  const { beforeSeconds, wipeSeconds } = SCREENSHOT_TIMING;
  const totalSeconds = beforeSeconds + wipeSeconds + afterSeconds;
  const panDown = buildPanExpression({
    fromY: 0,
    toY: panDistance,
    startSeconds: 0,
    seconds: beforeSeconds,
  });
  const panUp = buildPanExpression({
    fromY: panDistance,
    toY: 0,
    startSeconds: wipeSeconds,
    seconds: SCREENSHOT_TIMING.afterSeconds,
  });
  const filter = [
    `[0:v]${buildFramedScreenshotFilter(panDown)}[beforeShot]`,
    '[beforeShot][2:v]overlay=0:0[before]',
    `[1:v]${buildFramedScreenshotFilter(panUp)}[afterShot]`,
    '[afterShot][3:v]overlay=0:0[after]',
    `[before][after]xfade=transition=wipeleft:duration=${formatSeconds(wipeSeconds)}:offset=${formatSeconds(beforeSeconds)},${buildFadeFilter(totalSeconds)},format=yuv420p[segment]`,
  ].join(';');
  return [
    '-v',
    'error',
    '-y',
    ...loopImage(before, beforeSeconds + wipeSeconds),
    ...loopImage(after, wipeSeconds + afterSeconds),
    '-i',
    beforeOverlay,
    '-i',
    afterOverlay,
    '-filter_complex',
    filter,
    ...buildEncodeArguments(output),
  ];
}

// Inputs: 0 the shot, 1 its overlay.
export function buildPanArguments({
  image,
  overlay,
  seconds,
  panDistance,
  output,
}) {
  const panDown = buildPanExpression({
    fromY: 0,
    toY: panDistance,
    startSeconds: 0,
    seconds,
  });
  const filter = [
    `[0:v]${buildFramedScreenshotFilter(panDown)}[shot]`,
    `[shot][1:v]overlay=0:0,${buildFadeFilter(seconds)},format=yuv420p[segment]`,
  ].join(';');
  return [
    '-v',
    'error',
    '-y',
    ...loopImage(image, seconds),
    '-i',
    overlay,
    '-filter_complex',
    filter,
    ...buildEncodeArguments(output),
  ];
}

// Inputs: 0 the walkthrough as recorded, 1 its overlay. Only the fades and the overlay are added; the clip keeps its own pace, holding a frame wherever holds says, and its last frame holds while narration runs on.
export function buildClipArguments({
  clip,
  overlay,
  seconds,
  recordedSeconds = seconds,
  holds = [],
  output,
}) {
  const filter = [
    ...buildHeldClipFilters({ seconds, recordedSeconds, holds }),
    `[clip][1:v]overlay=0:0,${buildFadeFilter(seconds)},format=yuv420p[segment]`,
  ].join(';');
  return [
    '-v',
    'error',
    '-y',
    '-i',
    clip,
    '-i',
    overlay,
    '-filter_complex',
    filter,
    ...buildEncodeArguments(output),
  ];
}

// The recording as it was made, with nothing drawn over it, holding a frame wherever a line needs longer to be said.
export function buildHeldVideoArguments({
  video,
  seconds,
  recordedSeconds,
  holds,
  output,
}) {
  const filter = [
    ...buildHeldClipFilters({ seconds, recordedSeconds, holds }),
    '[clip]format=yuv420p[segment]',
  ].join(';');
  return [
    '-v',
    'error',
    '-y',
    '-i',
    video,
    '-filter_complex',
    filter,
    ...buildEncodeArguments(output),
  ];
}

// The clip is cut at each hold inside it, each piece's last frame held, and the pieces joined again; a hold at its end is the end hold.
function buildHeldClipFilters({ seconds, recordedSeconds, holds }) {
  const holdsInside = holds.filter((hold) => hold.atSeconds < recordedSeconds);
  const heldInsideSeconds = holdsInside.reduce(
    (sum, hold) => sum + hold.seconds,
    0,
  );
  const endHoldSeconds = Math.max(
    seconds - recordedSeconds - heldInsideSeconds,
    0,
  );
  const framed = `[0:v]fps=${FRAMES_PER_SECOND},scale=${FRAME_SIZE.width}:${FRAME_SIZE.height},setsar=1`;
  if (holdsInside.length === 0)
    return [`${framed}${buildHold(endHoldSeconds)}[clip]`];
  const pieces = listHeldPieces(holdsInside, endHoldSeconds);
  const pieceLabels = pieces.map((piece, index) => `[piece${index}]`);
  return [
    `${framed},split=${pieces.length}${pieces.map((piece, index) => `[whole${index}]`).join('')}`,
    ...pieces.map(
      (piece, index) =>
        `[whole${index}]trim=${describeTrim(piece)},setpts=PTS-STARTPTS${buildHold(piece.holdSeconds)}${pieceLabels[index]}`,
    ),
    `${pieceLabels.join('')}concat=n=${pieces.length}:v=1:a=0[clip]`,
  ];
}

function listHeldPieces(holds, endHoldSeconds) {
  const pieces = holds.map((hold, index) => ({
    fromSeconds: index === 0 ? 0 : holds[index - 1].atSeconds,
    toSeconds: hold.atSeconds,
    holdSeconds: hold.seconds,
  }));
  return [
    ...pieces,
    {
      fromSeconds: holds.at(-1).atSeconds,
      toSeconds: null,
      holdSeconds: endHoldSeconds,
    },
  ];
}

function describeTrim(piece) {
  const start = `start=${formatSeconds(piece.fromSeconds)}`;
  if (piece.toSeconds === null) return start;
  return `${start}:end=${formatSeconds(piece.toSeconds)}`;
}

function buildHold(holdSeconds) {
  if (holdSeconds <= 0) return '';
  return `,tpad=stop_mode=clone:stop_duration=${formatSeconds(holdSeconds)}`;
}

export function renderConcatList(files) {
  return files
    .map((file) => `file '${file.replaceAll("'", "'\\''")}'`)
    .join('\n')
    .concat('\n');
}

// Every segment is encoded alike, so they join without encoding again.
export function buildJoinArguments({ listFile, output }) {
  return [
    '-v',
    'error',
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listFile,
    '-c',
    'copy',
    '-movflags',
    '+faststart',
    output,
  ];
}

// Inputs: 0 the silent reel, then one per clip. Each clip is delayed to its part's start; the parts are long enough that no two overlap.
export function buildSoundtrackArguments({ video, placements, output }) {
  const delayedClips = placements.map(
    (placement, index) =>
      `[${index + 1}:a]adelay=delays=${Math.round(placement.startsAt * MILLISECONDS_PER_SECOND)}:all=1[voice${index}]`,
  );
  const mix = `${placements.map((placement, index) => `[voice${index}]`).join('')}amix=inputs=${placements.length}:normalize=0:duration=longest,aresample=${SOUNDTRACK_SAMPLE_RATE},apad[soundtrack]`;
  return [
    '-v',
    'error',
    '-y',
    '-i',
    video,
    ...placements.flatMap((placement) => ['-i', placement.file]),
    '-filter_complex',
    [...delayedClips, mix].join(';'),
    '-map',
    '0:v',
    '-map',
    '[soundtrack]',
    '-c:v',
    'copy',
    ...SOUNDTRACK_OPTIONS,
    '-shortest',
    '-movflags',
    '+faststart',
    output,
  ];
}

export function buildPosterArguments({ video, atSeconds, output }) {
  return [
    '-v',
    'error',
    '-y',
    '-ss',
    formatSeconds(atSeconds),
    '-i',
    video,
    '-frames:v',
    '1',
    output,
  ];
}

function formatSeconds(seconds) {
  return String(Number(seconds.toFixed(SECONDS_DECIMALS)));
}
