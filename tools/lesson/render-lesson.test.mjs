import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measureMediaSeconds } from '../showcase/video-assembly.mjs';
import {
  NARRATION,
  canPlayInChrome,
  describeVoicelessMachine,
  keepVoicedClip,
  removeFolder,
} from '../showcase/spoken-recording-fixtures.mjs';
import { parseCaptionsVtt } from '../showcase/clip-captions.mjs';
import { LESSON_FILES } from './lesson-files.mjs';
import { buildLessonScript } from './lesson-fixtures.mjs';
import { listLessonLines } from './lesson-script.mjs';
import { paintLesson } from './frame-painter.mjs';
import { renderLesson } from './render-lesson.mjs';
import { SAMPLES_PER_SECOND, readClipSamples } from './word-times.mjs';

const SPOKEN_SECONDS = 1.2;
const LISTENED_SAMPLES = 0.05 * SAMPLES_PER_SECOND;
const QUIET_SAMPLE = 300;
const PRESSED_LINE = 'step-2-1';
const BUTTON = { x: 600, y: 300, width: 80, height: 40 };
const COLOURS = { before: 'red', after: 'blue' };
const FRAME_CENTRE = { x: 960, y: 200 };
const SILENT_TITLE_SECONDS = 1.5;
const BAR = { x: 0, y: 950, width: 1920, height: 130 };
const PALEST_EMPTY_BAR = 90;
const ORANGE = { red: 255, green: 138, blue: 0 };

function makeShot(folder, name, colour) {
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i'],
    ...[`color=c=${colour}:size=3840x1890`, '-frames:v', '1'],
    join(folder, LESSON_FILES.shots, `${name}.png`),
  ]);
}

// What the recorder would have left: one line presses a button that turns a red page blue.
function describeRecordedLine(lessonLine) {
  if (lessonLine.card) return lessonLine;
  const showing = (picture) => ({ picture, pageState: 'notes' });
  const isPress = lessonLine.id === PRESSED_LINE;
  return {
    ...lessonLine,
    opening: showing(isPress ? 'before' : 'after'),
    actions: isPress
      ? [
          {
            verb: 'press',
            name: 'Add note',
            at: null,
            before: showing('before'),
            boxes: [BUTTON],
            results: [showing('after')],
          },
        ]
      : [],
  };
}

function writeRecording(folder) {
  const script = buildLessonScript();
  const lines = listLessonLines(script).map(describeRecordedLine);
  mkdirSync(join(folder, LESSON_FILES.shots), { recursive: true });
  for (const [name, colour] of Object.entries(COLOURS)) {
    makeShot(folder, name, colour);
  }
  writeFileSync(
    join(folder, LESSON_FILES.recording),
    JSON.stringify({
      name: script.name,
      title: script.title,
      steps: script.steps.map(({ title, hint }) => ({ title, hint })),
      words: [],
      notYet: null,
      lines,
    }),
  );
  return lines;
}

function readPixels(video, atSeconds, { x, y, width, height }) {
  return execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-ss', String(atSeconds), '-i', video],
      ...['-frames:v', '1', '-vf', `crop=${width}:${height}:${x}:${y}`],
      ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    ],
    { maxBuffer: Infinity },
  );
}

function readColour(video, atSeconds, point) {
  const [red, , blue] = readPixels(video, atSeconds, {
    ...point,
    width: 2,
    height: 2,
  });
  return red > blue ? 'red' : 'blue';
}

function hasOutline(video, atSeconds) {
  const pixels = readPixels(video, atSeconds, {
    x: 0,
    y: 0,
    width: 1920,
    height: 940,
  });
  for (let index = 0; index < pixels.length; index += 3) {
    const isOrange =
      Math.abs(pixels[index] - ORANGE.red) < 30 &&
      Math.abs(pixels[index + 1] - ORANGE.green) < 30 &&
      pixels[index + 2] < 60;
    if (isOrange) return true;
  }
  return false;
}

describe('rendering a lesson', { skip: !canPlayInChrome() }, () => {
  let folder;
  let lines;
  let lesson;
  let video;

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'lesson-'));
    const clipsDir = join(folder, 'clips');
    const machine = describeVoicelessMachine(folder);
    lines = writeRecording(folder);
    for (const { say } of lines) {
      keepVoicedClip(clipsDir, say, SPOKEN_SECONDS, machine);
    }
    lesson = await renderLesson({
      folder,
      clipsDir,
      narration: NARRATION,
      machine,
    });
    video = join(folder, `${lesson.name}.mp4`);
  });

  after(() => {
    if (folder) removeFolder(folder);
  });

  function findLine(lineId) {
    return lesson.lines.find(({ id }) => id === lineId);
  }

  it('makes the video exactly as long as its lines', () => {
    const { startsAt, seconds } = lesson.lines.at(-1);
    assert.ok(Math.abs(lesson.durationSeconds - startsAt - seconds) < 0.001);
    assert.ok(
      Math.abs(measureMediaSeconds(video) - lesson.durationSeconds) < 0.1,
    );
  });

  it('gives every part a chapter, and each step its own', () => {
    assert.deepEqual(
      lesson.chapters.map(({ title }) => title),
      [
        'What you will learn',
        'Words to know',
        'The steps',
        '1. Type it',
        '2. Add it',
        'If something goes wrong',
        'Recap',
      ],
    );
    assert.equal(
      lesson.chapters.find(({ key }) => key === 'step-2').seconds,
      findLine(PRESSED_LINE).startsAt,
    );
  });

  it('outlines the button before it is pressed, and shows what the press did only after', () => {
    const { startsAt, seconds, pressesAt } = findLine(PRESSED_LINE);
    const [beforePress] = pressesAt;
    assert.equal(hasOutline(video, startsAt + 0.05), false);
    assert.equal(hasOutline(video, beforePress), true);
    assert.equal(readColour(video, beforePress, FRAME_CENTRE), 'red');
    assert.equal(
      readColour(video, startsAt + seconds - 0.1, FRAME_CENTRE),
      'blue',
    );
  });

  it('says which button each line presses, for the newcomer check', () => {
    assert.deepEqual(findLine(PRESSED_LINE).uses, [
      { verb: 'press', name: 'Add note' },
    ]);
  });

  it('opens on its title with no words where a browser draws its controls', () => {
    const hasWordsAt = (seconds) =>
      readPixels(video, seconds, BAR).some((level) => level > PALEST_EMPTY_BAR);
    assert.equal(hasWordsAt(0), false);
    assert.equal(hasWordsAt(SILENT_TITLE_SECONDS + 0.1), true);
  });

  it('speaks each line from the moment its pictures start, the first once its title has been seen, and only then', () => {
    const samples = readClipSamples(video);
    const isHeardAt = (seconds) => {
      const start = Math.round(seconds * SAMPLES_PER_SECOND);
      const heard = samples.subarray(start, start + LISTENED_SAMPLES);
      return heard.some((sample) => Math.abs(sample) > QUIET_SAMPLE);
    };
    assert.equal(isHeardAt(SILENT_TITLE_SECONDS - 0.2), false);
    for (const { id, startsAt } of lesson.lines) {
      const speaksFrom =
        id === 'outcome' ? startsAt + SILENT_TITLE_SECONDS : startsAt;
      assert.equal(isHeardAt(speaksFrom + 0.1), true, id);
      assert.equal(isHeardAt(speaksFrom + SPOKEN_SECONDS + 0.1), false, id);
    }
  });

  it('captions every sentence while it is said', () => {
    const captions = parseCaptionsVtt(
      readFileSync(join(folder, LESSON_FILES.captions), 'utf8'),
    );
    assert.equal(captions[0].text, lines[0].say);
    const pressed = captions.find(({ text }) => text === 'Press Add note.');
    assert.ok(
      Math.abs(pressed.fromSeconds - findLine(PRESSED_LINE).startsAt) < 0.01,
    );
  });
});

describe('the bar under the picture', { skip: !canPlayInChrome() }, () => {
  it('refuses a sentence it could not show whole', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'lesson-bar-'));
    const text = 'Every one of these words has to be read. '.repeat(7).trim();
    try {
      await assert.rejects(
        paintLesson({
          composedLines: [
            {
              line: { label: 'If something goes wrong' },
              composed: { frames: 0, sentences: [{ atSeconds: 0, text }] },
            },
          ],
          folder,
          output: join(folder, 'silent.mp4'),
        }),
        /split it into shorter sentences: “Every one of these/,
      );
    } finally {
      removeFolder(folder);
    }
  });
});
