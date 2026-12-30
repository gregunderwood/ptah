// Draws a recorded terminal session frame by frame in Chrome and encodes it with the reel's frame size, rate and H.264 settings.
// Usage: node tools/showcase/terminal-render.mjs <session folder>, from ptah terminal

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { escapeHtml } from './html-text.mjs';
import { delayOutput } from './terminal-marks.mjs';
import {
  SESSION_FILES,
  formatSeconds,
  roundToMilliseconds,
} from './terminal-session.mjs';
import { ANSI_COLOURS, TerminalScreen } from './terminal-screen.mjs';
import { measureMediaSeconds } from './video-assembly.mjs';
import {
  renderCaptionsVtt,
  toOutputMilliseconds,
} from './walkthrough-timeline.mjs';
import {
  ACCENT,
  CAPTION_INK,
  FONT,
  describeTimelapseBadge,
} from '../walkthrough/overlays.mjs';
import {
  FRAMES_PER_SECOND,
  FRAME_SIZE,
  H264_OPTIONS,
  readFfmpegPath,
} from './video-encoding.mjs';

export const FRAME_STEP_SECONDS = 0.1;
export const LAST_FRAME_HOLD_SECONDS = 3;
export const CAPTIONS_FILE = 'captions.vtt';

const FRAMES_FOLDER = 'frames';
const FRAME_LIST_FILE = 'frames.txt';
const BACKGROUND = ANSI_COLOURS[0];
const FOREGROUND = ANSI_COLOURS[7];
const FONT_SIZE_PIXELS = 28;
const LINE_HEIGHT_PIXELS = 34;
const DIM_OPACITY = 0.6;
// A clip with captions draws the terminal smaller, leaving a band under it for the caption.
const CAPTIONED_FONT_SIZE_PIXELS = 24;
const CAPTIONED_LINE_HEIGHT_PIXELS = 29;
const CAPTIONED_TERMINAL_TOP_PIXELS = 36;
const CAPTION_BOTTOM_PIXELS = 48;
const CAPTION_WIDEST_PIXELS = 1600;
const CAPTION_FONT_PIXELS = 34;
const BADGE_INSET_PIXELS = 28;
const MILLISECONDS_PER_SECOND = 1000;
const STILL_LINES_AT_LEAST = 3;
const LONG_VIDEO_SECONDS = 60;
const NO_MARKS = { captions: [], timelapses: [] };

// Events close together share a frame, and a frame that looks like the one before is not drawn again.
export function planFrames(session) {
  const screen = new TerminalScreen({
    columns: session.columns,
    rows: session.rows,
  });
  const frames = [];
  for (const group of groupEventsByFrame(session.events)) {
    for (const event of group.events) {
      if (event.type === 'o') screen.write(event.text);
    }
    const rows = screen.readStyledRows();
    if (frames.length > 0 && isSameScreen(frames.at(-1).rows, rows)) continue;
    frames.push({ seconds: group.seconds, rows });
  }
  return frames.map((frame, index) => ({
    ...frame,
    duration: describeFrameDuration(frames, index),
  }));
}

function groupEventsByFrame(events) {
  const groups = [];
  for (const event of events) {
    const seconds = roundToFrameStep(event.seconds);
    if (groups.at(-1)?.seconds === seconds) groups.at(-1).events.push(event);
    else groups.push({ seconds, events: [event] });
  }
  return groups;
}

function roundToFrameStep(seconds) {
  return roundToMilliseconds(
    Math.floor(seconds / FRAME_STEP_SECONDS) * FRAME_STEP_SECONDS,
  );
}

function describeFrameDuration(frames, index) {
  const next = frames[index + 1];
  if (!next) return LAST_FRAME_HOLD_SECONDS;
  return roundToMilliseconds(next.seconds - frames[index].seconds);
}

function isSameScreen(rows, otherRows) {
  return JSON.stringify(rows) === JSON.stringify(otherRows);
}

export function hasMarks(marks = NO_MARKS) {
  return marks.captions.length > 0 || marks.timelapses.length > 0;
}

// The mp4 plays its first frame from 0 s, so frames and marks are moved onto its clock, by the time the session first printed.
export function startAtFirstFrame(frames, marks) {
  const firstSeconds = frames[0]?.seconds ?? 0;
  const firstMilliseconds = Math.round(firstSeconds * MILLISECONDS_PER_SECOND);
  const moveBack = (milliseconds) =>
    Math.max(0, milliseconds - firstMilliseconds);
  return {
    frames: frames.map((frame) => ({
      ...frame,
      seconds: roundToMilliseconds(frame.seconds - firstSeconds),
    })),
    marks: {
      captions: marks.captions.map((caption) => ({
        ...caption,
        fromMilliseconds: moveBack(caption.fromMilliseconds),
      })),
      timelapses: marks.timelapses.map((timelapse) => ({
        ...timelapse,
        fromMilliseconds: moveBack(timelapse.fromMilliseconds),
        toMilliseconds: moveBack(timelapse.toMilliseconds),
      })),
      ...(marks.cut
        ? {
            cut: {
              startMilliseconds: moveBack(marks.cut.startMilliseconds ?? 0),
              ...(marks.cut.stopMilliseconds === undefined
                ? {}
                : { stopMilliseconds: moveBack(marks.cut.stopMilliseconds) }),
            },
          }
        : {}),
    },
  };
}

// Only what is between the marks is left, on a clock that starts at the first; what was on the screen by then stays on it.
export function cutToMarks(frames, marks) {
  if (!marks.cut) return { frames, marks };
  const lastFrame = frames.at(-1);
  const endMilliseconds = toMilliseconds(
    lastFrame.seconds + lastFrame.duration,
  );
  const { stopMilliseconds = endMilliseconds } = marks.cut;
  // Output that changed nothing on the screen draws no frame, so a start after the last one shows that one.
  const startMilliseconds = Math.min(
    marks.cut.startMilliseconds,
    toMilliseconds(lastFrame.seconds),
  );
  const isStopped = stopMilliseconds < endMilliseconds;
  const moveBack = (milliseconds) =>
    Math.max(0, milliseconds - startMilliseconds);
  const captions = marks.captions
    .filter((caption) => caption.fromMilliseconds < stopMilliseconds)
    .map((caption) => ({
      ...caption,
      fromMilliseconds: moveBack(caption.fromMilliseconds),
    }));
  return {
    frames: cutFramesAt(
      frames,
      [startMilliseconds, stopMilliseconds].map(toSeconds),
    )
      .filter(
        (frame) =>
          toMilliseconds(frame.seconds) >= startMilliseconds &&
          toMilliseconds(frame.seconds) < stopMilliseconds,
      )
      .map((frame, index, keptFrames) => ({
        ...frame,
        seconds: toSeconds(moveBack(toMilliseconds(frame.seconds))),
        duration:
          isStopped && index === keptFrames.length - 1
            ? frame.duration + LAST_FRAME_HOLD_SECONDS
            : frame.duration,
      })),
    marks: {
      captions: captions.slice(findLastIndexAtStart(captions)),
      timelapses: marks.timelapses
        .filter(
          (timelapse) =>
            timelapse.toMilliseconds > startMilliseconds &&
            timelapse.fromMilliseconds < stopMilliseconds,
        )
        .map((timelapse) => ({
          ...timelapse,
          fromMilliseconds: moveBack(timelapse.fromMilliseconds),
          toMilliseconds: moveBack(timelapse.toMilliseconds),
        })),
    },
  };
}

// The line in force as the video starts is shown from its start; the ones before it were cut.
function findLastIndexAtStart(captions) {
  return Math.max(
    captions.findLastIndex((caption) => caption.fromMilliseconds === 0),
    0,
  );
}

function toMilliseconds(seconds) {
  return Math.round(seconds * MILLISECONDS_PER_SECOND);
}

// The first picture with something printed under its command, so a video is never announced by how it ends.
export function findStillIndex(frames) {
  const countFilledRows = (frame) =>
    frame.rows.filter((runs) => runs.some((run) => run.text.trim() !== ''))
      .length;
  const index = frames.findIndex(
    (frame) => countFilledRows(frame) >= STILL_LINES_AT_LEAST,
  );
  return Math.max(index, 0);
}

// Frames are cut where a caption or timelapse starts or ends, so each shows one caption and one label, then retimed as the timelapses squeeze them.
export function placeMarksOnFrames(frames, marks) {
  const cutSeconds = [
    ...marks.captions.map((caption) => caption.fromMilliseconds),
    ...marks.timelapses.flatMap((timelapse) => [
      timelapse.fromMilliseconds,
      timelapse.toMilliseconds,
    ]),
  ].map(toSeconds);
  return cutFramesAt(frames, cutSeconds)
    .map((frame) => {
      const fromMilliseconds = toOutput(frame.seconds, marks);
      const toMilliseconds = toOutput(frame.seconds + frame.duration, marks);
      return {
        seconds: toSeconds(fromMilliseconds),
        rows: frame.rows,
        duration: toSeconds(toMilliseconds - fromMilliseconds),
        caption: findShownCaption(marks.captions, frame.seconds),
        badge: findTimelapseAt(marks.timelapses, frame.seconds),
      };
    })
    .filter((frame) => frame.duration > 0);
}

function cutFramesAt(frames, cutSeconds) {
  return frames.flatMap((frame) => {
    const endSeconds = frame.seconds + frame.duration;
    const starts = [
      frame.seconds,
      ...[...new Set(cutSeconds)]
        .filter((cut) => cut > frame.seconds && cut < endSeconds)
        .sort((first, second) => first - second),
    ];
    return starts.map((start, index) => ({
      ...frame,
      seconds: start,
      duration: (starts[index + 1] ?? endSeconds) - start,
    }));
  });
}

function findShownCaption(captions, seconds) {
  const shown = captions.filter(
    (caption) => toSeconds(caption.fromMilliseconds) <= seconds,
  );
  return shown.at(-1)?.text ?? null;
}

function findTimelapseAt(timelapses, seconds) {
  const timelapse = timelapses.find(
    (candidate) =>
      toSeconds(candidate.fromMilliseconds) <= seconds &&
      seconds < toSeconds(candidate.toMilliseconds),
  );
  return timelapse?.label ?? null;
}

function toOutput(seconds, marks) {
  return toOutputMilliseconds(
    Math.round(seconds * MILLISECONDS_PER_SECOND),
    marks.timelapses,
  );
}

function toSeconds(milliseconds) {
  return roundToMilliseconds(milliseconds / MILLISECONDS_PER_SECOND);
}

// Each caption stays up until the next one, or the clip's end, in the squeezed video's time; frames and marks come from startAtFirstFrame.
export function renderTerminalCaptionsVtt(frames, marks) {
  const lastFrame = frames.at(-1);
  const endMilliseconds =
    (lastFrame.seconds + lastFrame.duration) * MILLISECONDS_PER_SECOND;
  const cues = marks.captions.map((caption, index) => ({
    text: caption.text,
    fromMilliseconds: caption.fromMilliseconds,
    toMilliseconds:
      marks.captions[index + 1]?.fromMilliseconds ?? endMilliseconds,
  }));
  return renderCaptionsVtt(cues, marks.timelapses);
}

// overlay holds the caption and the timelapse label shown on the frame; hasCaptionBand keeps every frame of a captioned clip the same size.
export function renderFrameHtml(rows, overlay = {}) {
  const { caption = null, badge = null, hasCaptionBand = false } = overlay;
  const lines = rows.map((runs) => runs.map(renderRun).join('')).join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: ${FRAME_SIZE.width}px; height: ${FRAME_SIZE.height}px; background: ${BACKGROUND}; }
body { display: flex; align-items: center; justify-content: center; }
pre { margin: 0; color: ${FOREGROUND}; font-family: 'JetBrains Mono', 'DejaVu Sans Mono', 'Courier New', monospace; font-size: ${FONT_SIZE_PIXELS}px; line-height: ${LINE_HEIGHT_PIXELS}px; white-space: pre; }
${hasCaptionBand ? describeCaptionBandStyle() : ''}
.badge { position: fixed; top: ${BADGE_INSET_PIXELS}px; right: ${BADGE_INSET_PIXELS}px; ${describeTimelapseBadge()}; }
</style></head><body><pre>${lines}</pre>${caption ? `<div class="caption">${escapeHtml(caption)}</div>` : ''}${badge ? `<span class="badge">${escapeHtml(badge)}</span>` : ''}</body></html>`;
}

function describeCaptionBandStyle() {
  return `body { align-items: flex-start; padding-top: ${CAPTIONED_TERMINAL_TOP_PIXELS}px; box-sizing: border-box; }
pre { font-size: ${CAPTIONED_FONT_SIZE_PIXELS}px; line-height: ${CAPTIONED_LINE_HEIGHT_PIXELS}px; }
.caption { position: fixed; left: 50%; bottom: ${CAPTION_BOTTOM_PIXELS}px; transform: translateX(-50%); box-sizing: border-box; width: max-content; max-width: ${CAPTION_WIDEST_PIXELS}px; padding: 16px 28px; border-radius: 12px; border-left: 4px solid ${ACCENT}; background: ${CAPTION_INK}; color: #fff; font: 500 ${CAPTION_FONT_PIXELS}px/1.4 ${FONT}; text-align: center; }`;
}

function renderRun(run) {
  const css = describeRunStyle(run.style);
  const text = escapeHtml(run.text);
  return css ? `<span style="${css}">${text}</span>` : text;
}

export function describeRunStyle(style) {
  const [foreground, background] = style.isInverse
    ? [style.background ?? BACKGROUND, style.foreground ?? FOREGROUND]
    : [style.foreground, style.background];
  return [
    foreground ? `color:${foreground}` : '',
    background ? `background:${background}` : '',
    style.isBold ? 'font-weight:700' : '',
    style.isDim ? `opacity:${DIM_OPACITY}` : '',
    style.isItalic ? 'font-style:italic' : '',
    style.isUnderline ? 'text-decoration:underline' : '',
  ]
    .filter(Boolean)
    .join(';');
}

// The concat demuxer needs the last picture named twice for its duration to count.
export function buildFrameList(frames, frameFile) {
  const entries = frames.flatMap((frame, index) => [
    `file '${frameFile(index)}'`,
    `duration ${frame.duration}`,
  ]);
  return [...entries, `file '${frameFile(frames.length - 1)}'`, ''].join('\n');
}

async function renderVideo(
  sessionDir,
  { frames: recordedFrames, marks },
  videoFile,
) {
  const frames = hasMarks(marks)
    ? placeMarksOnFrames(recordedFrames, marks)
    : recordedFrames;
  const framesDir = join(sessionDir, FRAMES_FOLDER);
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  await drawFrames(frames, framesDir, marks.captions.length > 0);
  writeFileSync(
    join(framesDir, FRAME_LIST_FILE),
    buildFrameList(frames, (index) =>
      join(framesDir, describeFrameFile(index)),
    ),
  );
  encodeVideo(framesDir, frames, join(sessionDir, videoFile));
  return frames;
}

// What was cut stays one click away, and a recording with nothing cut keeps no second video.
async function renderWholeVideo(sessionDir, recorded) {
  if (!recorded.marks.cut) {
    rmSync(join(sessionDir, SESSION_FILES.whole), { force: true });
    return;
  }
  await renderVideo(sessionDir, recorded, SESSION_FILES.whole);
}

async function drawFrames(frames, framesDir, hasCaptionBand) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: FRAME_SIZE });
    for (const [index, frame] of frames.entries()) {
      await page.setContent(
        renderFrameHtml(frame.rows, {
          caption: frame.caption,
          badge: frame.badge,
          hasCaptionBand,
        }),
      );
      await page.screenshot({
        path: join(framesDir, describeFrameFile(index)),
      });
    }
  } finally {
    await browser.close();
  }
}

function describeFrameFile(index) {
  return `${String(index + 1).padStart(5, '0')}.png`;
}

// The picture named a second time plays as long again, so the video is ended when its frames do.
function encodeVideo(framesDir, frames, output) {
  execFileSync(
    readFfmpegPath(),
    [
      '-v',
      'error',
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      join(framesDir, FRAME_LIST_FILE),
      '-vf',
      `fps=${FRAMES_PER_SECOND},format=yuv420p`,
      '-t',
      String(frames.reduce((seconds, frame) => seconds + frame.duration, 0)),
      ...H264_OPTIONS,
      output,
    ],
    { stdio: 'inherit' },
  );
}

async function renderSession(sessionDir) {
  const session = JSON.parse(
    readFileSync(join(sessionDir, SESSION_FILES.data), 'utf8'),
  );
  const events = delayOutput(session.events, session.marks?.outputDelays);
  const recorded = startAtFirstFrame(
    planFrames({ ...session, events }),
    session.marks ?? NO_MARKS,
  );
  const shown = cutToMarks(recorded.frames, recorded.marks);
  const drawnFrames = await renderVideo(sessionDir, shown, SESSION_FILES.mp4);
  copyFileSync(
    join(
      sessionDir,
      FRAMES_FOLDER,
      describeFrameFile(findStillIndex(drawnFrames)),
    ),
    join(sessionDir, SESSION_FILES.poster),
  );
  await renderWholeVideo(sessionDir, recorded);
  writeCaptions(sessionDir, shown.frames, shown.marks);
  const silentVideoSeconds = measureMediaSeconds(
    join(sessionDir, SESSION_FILES.mp4),
  );
  writeFileSync(
    join(sessionDir, SESSION_FILES.data),
    `${JSON.stringify({ ...session, silentVideoSeconds, isStillFromStart: true }, null, 2)}\n`,
  );
  console.log(
    `  ${formatSeconds(session.seconds)} recorded, ${formatSeconds(silentVideoSeconds)} of video`,
  );
  if (silentVideoSeconds > LONG_VIDEO_SECONDS) {
    console.warn(
      `warning: the video runs ${formatSeconds(silentVideoSeconds)}. If only part of it matters, put a start and a stop round that part in its steps`,
    );
  }
}

// A recording placed again without captions keeps no captions file from before.
function writeCaptions(sessionDir, recordedFrames, marks) {
  const captionsFile = join(sessionDir, CAPTIONS_FILE);
  if (marks.captions.length === 0) {
    rmSync(captionsFile, { force: true });
    return;
  }
  writeFileSync(captionsFile, renderTerminalCaptionsVtt(recordedFrames, marks));
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  const [sessionDir] = process.argv.slice(2);
  if (!sessionDir) {
    console.error('Usage: terminal-render.mjs <session folder>');
    process.exit(2);
  }
  renderSession(sessionDir).catch((error) => {
    console.error(`terminal: ${error.message}`);
    process.exit(1);
  });
}
