// Draws a lesson's frames in Chrome and pipes them to one encode. A frame that shows what the one before showed is sent again, not drawn again.

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import {
  FRAMES_PER_SECOND,
  FRAME_SIZE,
  H264_OPTIONS,
  readFfmpegPath,
} from '../showcase/video-encoding.mjs';
import { LESSON_FILES } from './lesson-files.mjs';
import { renderCard } from './lesson-cards.mjs';
import {
  BAR_HEIGHT,
  PAGE_SIZE,
  PICTURE_SIZE,
  countCardStates,
  describeFrame,
  nameCardPicture,
} from './lesson-timeline.mjs';

// The studio is a page of its own address, so the canvas may read back the pictures it draws.
const STUDIO_ADDRESS = 'http://lesson.invalid/';
const CARD_SCALE = FRAME_SIZE.width / PAGE_SIZE.width;
const PICTURES_KEPT_DECODED = 3;
const FRAME_JPEG_QUALITY = 0.95;

const FRAME_LAYOUT = {
  frame: FRAME_SIZE,
  pageWidth: PAGE_SIZE.width,
  picture: PICTURE_SIZE,
  bar: {
    height: BAR_HEIGHT,
    colour: '#0f1b33',
    left: 60,
    chipColour: '#0b57d0',
    chipHeight: 58,
    chipPadding: 24,
    chipFont: '700 30px Inter, "Noto Sans", sans-serif',
    gap: 38,
    textColour: '#ffffff',
    textFont: '400 35px Inter, "Noto Sans", sans-serif',
    lineHeight: 46,
    rowsAtMost: 2,
  },
  outline: { colour: '#ff8a00', width: 6, margin: 8, radius: 16 },
  pointer: {
    corners: [
      [0, 0],
      [0, 42],
      [10, 34],
      [17, 50],
      [25, 46],
      [17, 31],
      [31, 31],
    ],
    fill: '#111111',
    edge: '#ffffff',
    edgeWidth: 3,
  },
  pressRing: { from: 12, to: 58, width: 8 },
  jpegQuality: FRAME_JPEG_QUALITY,
  picturesKept: PICTURES_KEPT_DECODED,
  address: STUDIO_ADDRESS,
};

export async function shootCards(lines, folder) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({
      viewport: PAGE_SIZE,
      deviceScaleFactor: CARD_SCALE,
    });
    for (const { id, card } of lines.filter((line) => line.card)) {
      for (let state = 0; state < countCardStates(card); state += 1) {
        await page.setContent(renderCard(card, state));
        await page.evaluate(() => document.fonts.ready);
        await requireCardFits(page, id);
        await page.screenshot({
          path: join(folder, `${nameCardPicture(id, state)}.png`),
        });
      }
    }
  } finally {
    await browser.close();
  }
}

async function requireCardFits(page, lineId) {
  const isCutOff = await page.evaluate(() =>
    [...document.body.children].some((element) => {
      const { top, bottom, right } = element.getBoundingClientRect();
      return top < 0 || bottom > innerHeight || right > innerWidth;
    }),
  );
  if (isCutOff) {
    throw new Error(
      `the card for ${lineId} holds more than fits on the screen; use fewer words on it`,
    );
  }
}

// composedLines are the lines in order, each with its frame count, as composeLine gives them.
export async function paintLesson({ composedLines, folder, output }) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const encoder = startEncoder(output);
  try {
    const page = await openStudio(browser, folder);
    await requireSentencesFit(page, composedLines);
    let shownFrame = null;
    let pixels = null;
    for (const { line, composed } of composedLines) {
      for (let index = 0; index < composed.frames; index += 1) {
        const frame = describeFrame(
          composed,
          line.label,
          index / FRAMES_PER_SECOND,
        );
        const frameKey = JSON.stringify(frame);
        if (frameKey !== shownFrame) {
          pixels = await drawFrame(page, frame);
          shownFrame = frameKey;
        }
        await encoder.write(pixels);
      }
    }
    await encoder.finish();
  } finally {
    encoder.stop();
    await browser.close();
  }
}

async function requireSentencesFit(page, composedLines) {
  const spoken = composedLines.flatMap(({ line, composed }) =>
    composed.sentences.map(({ text }) => ({ label: line.label, text })),
  );
  const rowsNeeded = await page.evaluate(
    (sentences) => sentences.map(globalThis.countBarRows),
    spoken,
  );
  const tooLong = spoken.filter(
    (unused, index) => rowsNeeded[index] > FRAME_LAYOUT.bar.rowsAtMost,
  );
  if (tooLong.length === 0) return;
  throw new Error(
    `too long to show whole while it is said, so split it into shorter sentences: ${tooLong.map(({ text }) => `“${text}”`).join('; ')}`,
  );
}

function startEncoder(output) {
  const ffmpeg = spawn(
    readFfmpegPath(),
    [
      ...['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg'],
      ...['-framerate', String(FRAMES_PER_SECOND), '-i', '-'],
      ...['-vf', 'scale=out_range=tv,setsar=1', ...H264_OPTIONS, output],
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const ended = new Promise((resolveEnd, rejectEnd) => {
    ffmpeg.once('error', rejectEnd);
    ffmpeg.once('close', (exitCode) =>
      exitCode === 0
        ? resolveEnd()
        : rejectEnd(new Error(`ffmpeg ended with ${exitCode}`)),
    );
  });
  ended.catch(() => {});
  ffmpeg.stdin.on('error', () => {});
  return {
    async write(pixels) {
      if (ffmpeg.stdin.write(pixels)) return;
      await Promise.race([once(ffmpeg.stdin, 'drain'), ended]);
    },
    async finish() {
      ffmpeg.stdin.end();
      await ended;
    },
    stop() {
      if (ffmpeg.exitCode === null) ffmpeg.kill('SIGKILL');
    },
  };
}

async function openStudio(browser, folder) {
  const page = await browser.newPage();
  await page.route(`${STUDIO_ADDRESS}**`, (route) =>
    answerStudioRequest(route, folder),
  );
  await page.goto(STUDIO_ADDRESS);
  await page.evaluate(setUpStudio, FRAME_LAYOUT);
  return page;
}

function answerStudioRequest(route, folder) {
  const { pathname } = new URL(route.request().url());
  if (pathname === '/') {
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><canvas></canvas>',
    });
  }
  const subfolder = pathname.startsWith('/card-')
    ? LESSON_FILES.cards
    : LESSON_FILES.shots;
  return route.fulfill({
    contentType: 'image/png',
    body: readFileSync(join(folder, subfolder, pathname.slice(1))),
  });
}

async function drawFrame(page, frame) {
  const encoded = await page.evaluate(
    (shownFrame) => globalThis.drawLessonFrame(shownFrame),
    frame,
  );
  return Buffer.from(encoded, 'base64');
}

// Runs inside the studio page, so everything it needs is given to it or defined in it.
async function setUpStudio(layout) {
  const canvas = document.querySelector('canvas');
  canvas.width = layout.frame.width;
  canvas.height = layout.frame.height;
  const paint = canvas.getContext('2d', { alpha: false });
  const decodedPictures = new Map();
  await Promise.all([
    document.fonts.load(layout.bar.chipFont),
    document.fonts.load(layout.bar.textFont),
  ]);

  async function findPicture(name) {
    if (!decodedPictures.has(name)) {
      const answer = await fetch(`${layout.address}${name}.png`);
      decodedPictures.set(name, await createImageBitmap(await answer.blob()));
      while (decodedPictures.size > layout.picturesKept) {
        const [oldestName] = decodedPictures.keys();
        decodedPictures.get(oldestName).close();
        decodedPictures.delete(oldestName);
      }
    }
    return decodedPictures.get(name);
  }

  function paintPicture(picture, view) {
    const scale = picture.width / layout.pageWidth;
    paint.imageSmoothingEnabled = true;
    paint.imageSmoothingQuality = 'high';
    paint.drawImage(
      picture,
      view.x * scale,
      view.y * scale,
      view.width * scale,
      view.height * scale,
      0,
      0,
      layout.picture.width,
      layout.picture.height,
    );
  }

  function paintOutline(box, toFrame, zoom) {
    const { colour, width, margin, radius } = layout.outline;
    const [left, top] = toFrame(box);
    paint.strokeStyle = colour;
    paint.lineWidth = width;
    paint.beginPath();
    paint.roundRect(
      left - margin,
      top - margin,
      box.width * zoom + 2 * margin,
      box.height * zoom + 2 * margin,
      radius,
    );
    paint.stroke();
  }

  function paintPressRing([left, top], progress) {
    const { from, to, width } = layout.pressRing;
    paint.strokeStyle = layout.outline.colour;
    paint.lineWidth = Math.max(1, width * (1 - progress));
    paint.beginPath();
    paint.arc(left, top, from + (to - from) * progress, 0, 2 * Math.PI);
    paint.stroke();
  }

  function paintPointer([left, top]) {
    const { corners, fill, edge, edgeWidth } = layout.pointer;
    paint.beginPath();
    for (const [across, down] of corners) {
      paint.lineTo(left + across, top + down);
    }
    paint.closePath();
    paint.lineJoin = 'round';
    paint.strokeStyle = edge;
    paint.lineWidth = edgeWidth * 2;
    paint.stroke();
    paint.fillStyle = fill;
    paint.fill();
  }

  function wrapSentence(sentence, widthAtMost) {
    const rows = [''];
    for (const word of sentence.split(' ')) {
      const longer = `${rows.at(-1)} ${word}`.trim();
      const isTooLong = paint.measureText(longer).width > widthAtMost;
      if (isTooLong) rows.push(word);
      else rows[rows.length - 1] = longer;
    }
    return rows;
  }

  function measureChip(label) {
    paint.font = layout.bar.chipFont;
    return paint.measureText(label).width + 2 * layout.bar.chipPadding;
  }

  function findTextLeft(label) {
    const { bar } = layout;
    return label ? bar.left + measureChip(label) + bar.gap : bar.left;
  }

  function wrapBarText(label, sentence) {
    const { bar, frame } = layout;
    const textLeft = findTextLeft(label);
    paint.font = bar.textFont;
    return wrapSentence(sentence, frame.width - bar.left - textLeft);
  }

  function paintChip(label, middle) {
    const { bar } = layout;
    const width = measureChip(label);
    paint.fillStyle = bar.chipColour;
    paint.beginPath();
    paint.roundRect(
      bar.left,
      middle - bar.chipHeight / 2,
      width,
      bar.chipHeight,
      bar.chipHeight / 2,
    );
    paint.fill();
    paint.fillStyle = bar.textColour;
    paint.fillText(label, bar.left + bar.chipPadding, middle);
  }

  function paintBar(label, sentence) {
    const { bar } = layout;
    const middle = layout.picture.height + bar.height / 2;
    paint.fillStyle = bar.colour;
    paint.fillRect(0, layout.picture.height, layout.frame.width, bar.height);
    paint.textBaseline = 'middle';
    if (label) paintChip(label, middle);
    const textLeft = findTextLeft(label);
    const rows = wrapBarText(label, sentence);
    paint.fillStyle = bar.textColour;
    rows.forEach((row, index) =>
      paint.fillText(
        row,
        textLeft,
        middle + (index - (rows.length - 1) / 2) * bar.lineHeight,
      ),
    );
  }

  globalThis.countBarRows = ({ label, text }) =>
    wrapBarText(label, text).length;

  async function encodeFrame() {
    const encoded = await new Promise((resolveBlob) =>
      canvas.toBlob(resolveBlob, 'image/jpeg', layout.jpegQuality),
    );
    const reader = new FileReader();
    reader.readAsDataURL(encoded);
    await new Promise((resolveRead) => (reader.onload = resolveRead));
    return reader.result.split(',')[1];
  }

  globalThis.drawLessonFrame = async (frame) => {
    const { view } = frame;
    const zoom = layout.picture.width / view.width;
    const toFrame = (point) => [
      (point.x - view.x) * zoom,
      (point.y - view.y) * zoom,
    ];
    paintPicture(await findPicture(frame.picture), view);
    for (const box of frame.outlines) paintOutline(box, toFrame, zoom);
    if (frame.pointer && frame.pressProgress !== null) {
      paintPressRing(toFrame(frame.pointer), frame.pressProgress);
    }
    if (frame.pointer) paintPointer(toFrame(frame.pointer));
    paintBar(frame.label, frame.sentence);
    return encodeFrame();
  };
}
