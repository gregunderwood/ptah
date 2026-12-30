// Moves a finished recording's picture in on the part each zooming step is about, and draws that scene's captions over it, whole.

import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fitView, placeInView } from '../showcase/camera-view.mjs';
import {
  chooseCaptionSpot,
  findCaptionBandPixels,
  listCaptionSpots,
  overlaps,
} from '../showcase/caption-placement.mjs';
import {
  FRAMES_PER_SECOND,
  H264_OPTIONS,
  readFfmpegPath,
} from '../showcase/video-encoding.mjs';
import { renderCaptionPage } from './overlays.mjs';
import {
  RECORDING_DEVICE_SCALE,
  RECORDING_VIEWPORT,
} from './recording-settings.mjs';

export const CAMERA_MOVE_MILLISECONDS = 600;
// Two zooms this close together are one: the picture goes straight from the first part to the next.
const EASING_OUT_WORTH_IT_FROM_MILLISECONDS = 700;
const NARROWEST_VIEW_PIXELS = 640;
const VIEW_MARGIN_PIXELS = 32;
const CAPTION_SHADOW_PIXELS = 48;
const MILLISECONDS_PER_SECOND = 1000;
const WHOLE_PAGE = { x: 0, y: 0, ...RECORDING_VIEWPORT };

export function hasCloseUps(timeline) {
  return (timeline.zooms ?? []).length > 0;
}

// Each zoom's own view, and when the picture starts to move to it, and back to the whole page.
export function planCamera(zooms, captionFontPixels) {
  const clearBelowShare =
    findCaptionBandPixels(captionFontPixels) / RECORDING_VIEWPORT.height;
  return zooms.flatMap((zoom, index) => {
    const nextZoom = zooms[index + 1];
    const isNextRightAfter =
      nextZoom !== undefined &&
      nextZoom.fromMilliseconds - zoom.toMilliseconds <
        EASING_OUT_WORTH_IT_FROM_MILLISECONDS;
    const moveIn = {
      atMilliseconds: zoom.fromMilliseconds,
      view: fitView([zoom.box], {
        frame: RECORDING_VIEWPORT,
        narrowestWidth: NARROWEST_VIEW_PIXELS,
        marginPixels: VIEW_MARGIN_PIXELS,
        clearBelowShare,
      }),
    };
    if (isNextRightAfter) return [moveIn];
    return [moveIn, { atMilliseconds: zoom.toMilliseconds, view: WHOLE_PAGE }];
  });
}

// A caption noted while the picture is close stays at the foot or the head of it, clear of the part shown large.
export function placeDrawnLaterCaptions(captions, zooms, moves) {
  return captions.map((caption) => {
    const shownViews = zooms
      .filter(
        (zoom) =>
          zoom.fromMilliseconds < caption.toMilliseconds &&
          caption.fromMilliseconds < zoom.toMilliseconds,
      )
      .map((zoom) =>
        placeInView(
          zoom.box,
          moves.find(
            ({ atMilliseconds }) => atMilliseconds === zoom.fromMilliseconds,
          ).view,
          RECORDING_VIEWPORT,
        ),
      );
    const subjectBoxes =
      shownViews.length > 0 ? shownViews : [caption.subjectBox].filter(Boolean);
    const box =
      shownViews.length > 0
        ? chooseCaptionSpot(
            listCaptionSpots(RECORDING_VIEWPORT, caption.wideSize, null, null),
            subjectBoxes,
          ).box
        : caption.box;
    return { ...caption, box, subjectBoxes };
  });
}

export function listPlacementsOf(placedCaptions) {
  return placedCaptions.flatMap(({ text, box, subjectBoxes }) => {
    const coveredBox = subjectBoxes.find((subject) => overlaps(box, subject));
    return coveredBox
      ? [{ text, captionBox: box, subjectBox: coveredBox }]
      : [];
  });
}

// The camera's path as one ffmpeg expression for each corner: where it starts, plus each move's share of the way.
export function buildCloseUpFilter(moves, placedCaptions) {
  const corner = (readPixels) => {
    const positions = [WHOLE_PAGE, ...moves.map(({ view }) => view)].map(
      (view) => readPixels(view) * RECORDING_DEVICE_SCALE,
    );
    const shares = moves.map(
      ({ atMilliseconds }, index) =>
        `+(${(positions[index + 1] - positions[index]).toFixed(2)})*${describeShare(atMilliseconds)}`,
    );
    return `'${positions[0].toFixed(2)}${shares.join('')}'`;
  };
  const left = corner((view) => view.x);
  const right = corner((view) => view.x + view.width);
  const top = corner((view) => view.y);
  const bottom = corner((view) => view.y + view.height);
  const camera = `[0:v]fps=${FRAMES_PER_SECOND},perspective=x0=${left}:y0=${top}:x1=${right}:y1=${top}:x2=${left}:y2=${bottom}:x3=${right}:y3=${bottom}:sense=source:interpolation=cubic:eval=frame[picture0]`;
  const captions = placedCaptions.map((caption, index) => {
    const { x, y } = describeCaptionClip(caption.box);
    return `[picture${index}][${index + 1}:v]overlay=x=${Math.round(x * RECORDING_DEVICE_SCALE)}:y=${Math.round(y * RECORDING_DEVICE_SCALE)}:enable='between(t,${toSeconds(caption.fromMilliseconds)},${toSeconds(caption.toMilliseconds)})'[picture${index + 1}]`;
  });
  return {
    filter: [camera, ...captions].join(';'),
    output: `[picture${placedCaptions.length}]`,
  };
}

function describeShare(atMilliseconds) {
  const elapsed = `(on/${FRAMES_PER_SECOND}-${toSeconds(atMilliseconds)})/${toSeconds(CAMERA_MOVE_MILLISECONDS)}`;
  return `(st(0,clip(${elapsed},0,1))*0+ld(0)*ld(0)*(3-2*ld(0)))`;
}

function toSeconds(milliseconds) {
  return (milliseconds / MILLISECONDS_PER_SECOND).toFixed(3);
}

// Room round the caption for its shadow, kept on the page.
function describeCaptionClip(box) {
  const x = Math.max(0, Math.floor(box.x) - CAPTION_SHADOW_PIXELS);
  const y = Math.max(0, Math.floor(box.y) - CAPTION_SHADOW_PIXELS);
  return {
    x,
    y,
    width:
      Math.min(
        RECORDING_VIEWPORT.width,
        Math.ceil(box.x + box.width) + CAPTION_SHADOW_PIXELS,
      ) - x,
    height:
      Math.min(
        RECORDING_VIEWPORT.height,
        Math.ceil(box.y + box.height) + CAPTION_SHADOW_PIXELS,
      ) - y,
  };
}

async function shootCaptions(browser, placedCaptions, fontPixels, folder) {
  const page = await browser.newPage({
    viewport: RECORDING_VIEWPORT,
    deviceScaleFactor: RECORDING_DEVICE_SCALE,
  });
  try {
    const files = [];
    for (const [index, caption] of placedCaptions.entries()) {
      const file = join(folder, `drawn-caption-${index + 1}.png`);
      await page.setContent(
        renderCaptionPage(caption.text, fontPixels, caption.box),
      );
      await page.screenshot({
        path: file,
        omitBackground: true,
        clip: describeCaptionClip(caption.box),
      });
      files.push(file);
    }
    return files;
  } finally {
    await page.close();
  }
}

export async function drawCloseUps(
  browser,
  { realtimeVideo, timeline, captionFontPixels, folder, output },
) {
  const moves = planCamera(timeline.zooms, captionFontPixels);
  const placedCaptions = placeDrawnLaterCaptions(
    timeline.drawnLaterCaptions,
    timeline.zooms,
    moves,
  );
  const captionFiles = await shootCaptions(
    browser,
    placedCaptions,
    captionFontPixels,
    folder,
  );
  const { filter, output: picture } = buildCloseUpFilter(moves, placedCaptions);
  execFileSync(readFfmpegPath(), [
    '-v',
    'error',
    '-y',
    '-i',
    realtimeVideo,
    ...captionFiles.flatMap((file) => ['-i', file]),
    '-filter_complex',
    filter,
    '-map',
    picture,
    ...H264_OPTIONS,
    output,
  ]);
  captionFiles.forEach((file) => rmSync(file));
  return listPlacementsOf(placedCaptions);
}
