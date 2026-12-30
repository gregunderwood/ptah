// Finds the part of a page that a before and after pair shows changed, so both sides can be shown large and cropped alike.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { keepWithin } from './camera-view.mjs';
import { readFfmpegPath } from './video-encoding.mjs';
import { FORM_FACTORS } from '../lib/full-page-screenshot.mjs';

const WEB_ADDRESS = /^https?:/;
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const NOTICEABLE_DIFFERENCE = 12;
const MARGIN_PIXELS = 24;
const NARROWEST_AREA_PIXELS = 360;
const SHORTEST_AREA_PIXELS = 160;
const TALLEST_AREA_TO_WIDTH = 1.25;
const WHOLE_PAGE_SHARE = 0.9;

// Pictures are { width, height, pixels }, one grey byte a pixel. Null when nothing changed, or nearly all of the page did.
export function findChangedArea(before, after) {
  const rows = findChangedRows(before, after);
  if (!rows) return null;
  const columns = findChangedColumns(before, after, rows);
  const page = {
    width: Math.max(before.width, after.width),
    height: Math.max(before.height, after.height),
  };
  const area = widenArea({ ...rows, ...columns }, page);
  return isNearlyWholePage(area, page) ? null : area;
}

// Rows match from the top down and from the foot up, so what only moved below an added part is not called changed.
function findChangedRows(before, after) {
  const shorterHeight = Math.min(before.height, after.height);
  let sameAtTop = 0;
  while (
    sameAtTop < shorterHeight &&
    isSameRow(before, sameAtTop, after, sameAtTop)
  ) {
    sameAtTop += 1;
  }
  if (sameAtTop === shorterHeight && before.height === after.height) {
    return null;
  }
  let sameAtFoot = 0;
  while (
    sameAtFoot < shorterHeight - sameAtTop &&
    isSameRow(
      before,
      before.height - 1 - sameAtFoot,
      after,
      after.height - 1 - sameAtFoot,
    )
  ) {
    sameAtFoot += 1;
  }
  return {
    top: sameAtTop,
    bottom: Math.max(before.height, after.height) - sameAtFoot,
  };
}

function isSameRow(before, beforeRow, after, afterRow) {
  if (before.width !== after.width) return false;
  const beforeStart = beforeRow * before.width;
  const afterStart = afterRow * after.width;
  for (let column = 0; column < before.width; column += 1) {
    if (
      isNoticeable(
        before.pixels[beforeStart + column],
        after.pixels[afterStart + column],
      )
    ) {
      return false;
    }
  }
  return true;
}

function isNoticeable(level, otherLevel) {
  return Math.abs(level - otherLevel) > NOTICEABLE_DIFFERENCE;
}

function findChangedColumns(before, after, { top, bottom }) {
  const width = Math.max(before.width, after.width);
  let left = width;
  let right = 0;
  for (let row = top; row < bottom; row += 1) {
    for (let column = 0; column < width; column += 1) {
      if (
        !isNoticeable(
          readLevel(before, row, column),
          readLevel(after, row, column),
        )
      )
        continue;
      left = Math.min(left, column);
      right = Math.max(right, column + 1);
    }
  }
  return right === 0 ? { left: 0, right: width } : { left, right };
}

// Past a picture's edge there is nothing, which differs from anything drawn there.
function readLevel(picture, row, column) {
  if (row >= picture.height || column >= picture.width) return -Infinity;
  return picture.pixels[row * picture.width + column];
}

function widenArea({ left, right, top, bottom }, page) {
  const width = Math.min(
    page.width,
    Math.max(NARROWEST_AREA_PIXELS, right - left + 2 * MARGIN_PIXELS),
  );
  const height = Math.min(
    page.height,
    width * TALLEST_AREA_TO_WIDTH,
    Math.max(SHORTEST_AREA_PIXELS, bottom - top + 2 * MARGIN_PIXELS),
  );
  const isWholeChangeShown = bottom - top + 2 * MARGIN_PIXELS <= height;
  const y = isWholeChangeShown
    ? (top + bottom - height) / 2
    : top - MARGIN_PIXELS;
  return {
    x: Math.round(
      keepWithin((left + right - width) / 2, 0, page.width - width),
    ),
    y: Math.round(keepWithin(y, 0, page.height - height)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function isNearlyWholePage(area, page) {
  return (
    area.width * area.height >= WHOLE_PAGE_SHARE * page.width * page.height
  );
}

// Kept in the storyboard with each picture's size, which the page needs to place the same area of both.
export async function addChangedAreas(storyboard, deckDir) {
  const scenes = [];
  for (const scene of storyboard.scenes) {
    scenes.push(
      scene.layout === 'screenshots'
        ? await addChangedAreaToScene(scene, deckDir)
        : scene,
    );
  }
  return { ...storyboard, scenes };
}

async function addChangedAreaToScene(scene, deckDir) {
  const content = { ...scene.content };
  for (const formFactor of Object.keys(FORM_FACTORS)) {
    const pair = content[formFactor];
    if (!pair.before || !pair.after) continue;
    content[formFactor] = {
      ...pair,
      ...(await comparePictures(pair, deckDir, scene.id)),
    };
  }
  return { ...scene, content };
}

async function comparePictures(pair, deckDir, sceneId) {
  try {
    const before = await readGreyPicture(pair.before, deckDir);
    const after = await readGreyPicture(pair.after, deckDir);
    return {
      changedArea: findChangedArea(before, after),
      sizes: { before: describeSize(before), after: describeSize(after) },
    };
  } catch (error) {
    console.warn(
      `warning: the pictures of ${sceneId} could not be compared, so they are shown whole: ${error.message}`,
    );
    return {};
  }
}

function describeSize({ width, height }) {
  return { width, height };
}

async function readGreyPicture(url, deckDir) {
  const png = await readPictureBytes(url, deckDir);
  const pixels = execFileSync(
    readFfmpegPath(),
    [
      ...['-v', 'error', '-i', 'pipe:0', '-frames:v', '1'],
      ...['-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
    ],
    { input: png, maxBuffer: Infinity },
  );
  return {
    width: png.readUInt32BE(PNG_WIDTH_OFFSET),
    height: png.readUInt32BE(PNG_HEIGHT_OFFSET),
    pixels,
  };
}

async function readPictureBytes(url, deckDir) {
  if (!WEB_ADDRESS.test(url)) return readFileSync(resolve(deckDir, url));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
