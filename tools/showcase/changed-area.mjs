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
const COLOURS_PER_PIXEL = 3;
const NOTICEABLE_DIFFERENCE = 12;
const MARGIN_PIXELS = 24;
const NARROWEST_AREA_PIXELS = 360;
const SHORTEST_AREA_PIXELS = 160;
const SEPARATE_PARTS_GAP_PIXELS = 160;
const WHOLE_PAGE_SHARE = 0.9;

// Pictures are { width, height, pixels }, with red, green and blue bytes a pixel. Empty when nothing changed, or nearly all of the page did.
export function findChangedAreas(before, after) {
  const page = {
    width: Math.max(before.width, after.width),
    height: Math.max(before.height, after.height),
  };
  const areas = listChangedBands(before, after).map((rows) =>
    widenArea({ ...rows, ...findChangedColumns(before, after, rows) }, page),
  );
  return areNearlyWholePage(areas, page) ? [] : areas;
}

// Between pages of one height each row has its counterpart, so what changed far apart is told apart. Past an added part none has.
function listChangedBands(before, after) {
  const rows = findChangedRows(before, after);
  if (!rows) return [];
  if (before.height !== after.height) return [rows];
  const bands = [];
  for (let row = rows.top; row < rows.bottom; row += 1) {
    if (isSameRow(before, row, after, row)) continue;
    const band = bands.at(-1);
    if (band && row - band.bottom < SEPARATE_PARTS_GAP_PIXELS) {
      band.bottom = row + 1;
    } else bands.push({ top: row, bottom: row + 1 });
  }
  return bands;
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
  const rowBytes = before.width * COLOURS_PER_PIXEL;
  const beforeStart = beforeRow * rowBytes;
  const afterStart = afterRow * rowBytes;
  for (let offset = 0; offset < rowBytes; offset += 1) {
    if (
      isNoticeable(
        before.pixels[beforeStart + offset],
        after.pixels[afterStart + offset],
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
      if (isSamePixel(before, after, row, column)) continue;
      left = Math.min(left, column);
      right = Math.max(right, column + 1);
    }
  }
  return right === 0 ? { left: 0, right: width } : { left, right };
}

// Past a picture's edge there is nothing, which differs from anything drawn there.
function isSamePixel(before, after, row, column) {
  if (!isInPicture(before, row, column) || !isInPicture(after, row, column)) {
    return false;
  }
  const beforeStart = (row * before.width + column) * COLOURS_PER_PIXEL;
  const afterStart = (row * after.width + column) * COLOURS_PER_PIXEL;
  for (let colour = 0; colour < COLOURS_PER_PIXEL; colour += 1) {
    if (
      isNoticeable(
        before.pixels[beforeStart + colour],
        after.pixels[afterStart + colour],
      )
    ) {
      return false;
    }
  }
  return true;
}

function isInPicture(picture, row, column) {
  return row < picture.height && column < picture.width;
}

function widenArea({ left, right, top, bottom }, page) {
  const width = Math.min(
    page.width,
    Math.max(NARROWEST_AREA_PIXELS, right - left + 2 * MARGIN_PIXELS),
  );
  const height = Math.min(
    page.height,
    Math.max(SHORTEST_AREA_PIXELS, bottom - top + 2 * MARGIN_PIXELS),
  );
  return {
    x: Math.round(
      keepWithin((left + right - width) / 2, 0, page.width - width),
    ),
    y: Math.round(
      keepWithin((top + bottom - height) / 2, 0, page.height - height),
    ),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function areNearlyWholePage(areas, page) {
  const shownPixels = areas.reduce(
    (total, area) => total + area.width * area.height,
    0,
  );
  return shownPixels >= WHOLE_PAGE_SHARE * page.width * page.height;
}

// Kept in the storyboard with each picture's size, which the page needs to place the same area of both.
export async function addChangedAreas(storyboard, deckDir) {
  const scenes = [];
  for (const scene of storyboard.scenes) {
    scenes.push(
      scene.layout === 'screenshots'
        ? await addChangedAreasToScene(scene, deckDir)
        : scene,
    );
  }
  return { ...storyboard, scenes };
}

async function addChangedAreasToScene(scene, deckDir) {
  const content = { ...scene.content };
  for (const formFactor of Object.keys(FORM_FACTORS)) {
    const shots = content[formFactor];
    const chosenArea = content.crop?.[formFactor];
    const isPair = Boolean(shots.before && shots.after);
    if (!isPair && !chosenArea) continue;
    const measured = await measurePictures(shots, deckDir, scene.id);
    if (chosenArea) {
      requireAreaInPicture(chosenArea, measured.sizes, scene.id, formFactor);
    }
    content[formFactor] = { ...shots, ...measured };
  }
  return { ...scene, content };
}

async function measurePictures({ before, after }, deckDir, sceneId) {
  try {
    const beforePicture = before && (await readPicture(before, deckDir));
    const afterPicture = after && (await readPicture(after, deckDir));
    return {
      ...(beforePicture && afterPicture
        ? { changedAreas: findChangedAreas(beforePicture, afterPicture) }
        : {}),
      sizes: {
        ...(beforePicture ? { before: describeSize(beforePicture) } : {}),
        ...(afterPicture ? { after: describeSize(afterPicture) } : {}),
      },
    };
  } catch (error) {
    console.warn(
      `warning: the pictures of ${sceneId} could not be read, so they are shown whole: ${error.message}`,
    );
    return {};
  }
}

function requireAreaInPicture(area, sizes, sceneId, formFactor) {
  if (!sizes) return;
  const pictures = Object.values(sizes);
  const width = Math.max(...pictures.map((size) => size.width));
  const height = Math.max(...pictures.map((size) => size.height));
  const isInPictures =
    area.x >= 0 &&
    area.y >= 0 &&
    area.width > 0 &&
    area.height > 0 &&
    area.x + area.width <= width &&
    area.y + area.height <= height;
  if (isInPictures) return;
  throw new Error(
    `content.crop.${formFactor} of ${sceneId} is not inside its picture, which is ${width} by ${height} pixels: ${JSON.stringify(area)}`,
  );
}

function describeSize({ width, height }) {
  return { width, height };
}

async function readPicture(url, deckDir) {
  const png = await readPictureBytes(url, deckDir);
  const pixels = execFileSync(
    readFfmpegPath(),
    [
      ...['-v', 'error', '-i', 'pipe:0', '-frames:v', '1'],
      ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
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
