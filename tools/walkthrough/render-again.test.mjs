import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BROWSER_STAND_IN, useFfmpegStandIn } from './finishing-stand-ins.mjs';
import {
  markFastScenes,
  renderRecordingAgain,
  replaceRecording,
} from './render-again.mjs';

const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
const FIXTURE_PROJECT = fileURLToPath(
  new URL('../../fixture', import.meta.url),
);
const REFUSED = 1;
const REAL_TIME = 'the video in real time';
// As the recorder wrote it before a scene could be marked fast.
const OLDER_TIMELINE = {
  tempo: 'review',
  chapters: [
    { title: 'Add one', description: '', atMilliseconds: 0 },
    { title: 'Add another', description: '', atMilliseconds: 40_000 },
  ],
  captions: [],
  captionPlacements: [],
  timelapses: [],
  actions: [],
  scenes: [
    { title: 'Add one', fromMilliseconds: 0, toMilliseconds: 40_000 },
    { title: 'Add another', fromMilliseconds: 40_000, toMilliseconds: 80_000 },
  ],
  endMilliseconds: 80_000,
  warnings: [
    'scene "Add one" runs 40.0 s, over 30.0 s: split it or cut a step',
    'scene "Add another" runs 40.0 s, over 30.0 s: split it or cut a step',
  ],
};
const WAIT = {
  fromMilliseconds: 10_000,
  toMilliseconds: 20_000,
  speed: 5,
  label: '⏩ 10 s later',
};

let scratchDir;
let folder;
let workDir;

const openBrowser = async () => ({
  ...BROWSER_STAND_IN,
  close: async () => {},
});

function writeRecording(files, timeline = OLDER_TIMELINE) {
  writeFileSync(join(folder, 'timeline.json'), JSON.stringify(timeline));
  writeFileSync(
    join(folder, 'walkthrough.json'),
    JSON.stringify({ name: 'add-both', title: 'Adding both' }),
  );
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(join(folder, file), content);
  }
}

function readFolder(dir) {
  return Object.fromEntries(
    readdirSync(dir).map((file) => [
      file,
      readFileSync(join(dir, file), 'utf8'),
    ]),
  );
}

function renderAgain(...fastTitles) {
  return renderRecordingAgain(openBrowser, folder, workDir, fastTitles);
}

function runFastScenes(...toolArguments) {
  return spawnSync(PTAH, ['walkthrough', ...toolArguments], {
    encoding: 'utf8',
    env: { ...process.env, PTAH_PROJECT_ROOT: FIXTURE_PROJECT },
  });
}

beforeEach(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'ptah-render-again-'));
  folder = join(scratchDir, 'recording');
  workDir = join(scratchDir, 'work');
  mkdirSync(folder);
  mkdirSync(workDir);
  useFfmpegStandIn(scratchDir);
});

afterEach(() => {
  delete process.env['FFMPEG'];
  rmSync(scratchDir, { recursive: true, force: true });
});

describe('rendering a recording again', () => {
  it('speeds up the scenes named in a recording that had nothing sped up, keeping its video as the real-time one', async () => {
    writeRecording({ 'add-both.mp4': REAL_TIME });

    const finished = await renderAgain('Add another');
    replaceRecording(folder, workDir);

    const files = readFolder(folder);
    assert.equal(files['add-both.realtime.mp4'], REAL_TIME);
    assert.notEqual(files['add-both.mp4'], REAL_TIME);
    assert.deepEqual(
      JSON.parse(files['timeline.json']).scenes.map((scene) => scene.isFast),
      [undefined, true],
    );
    assert.equal(finished.durationSeconds, 40 + 3.1 + 36.9 / 4);
    assert.ok(files['timelapse-badge-1.png'].includes('⏩ 4×'));
  });

  it('speeds up every scene of a title that several share', () => {
    const [firstScene] = OLDER_TIMELINE.scenes;
    const timeline = { ...OLDER_TIMELINE, scenes: [firstScene, firstScene] };

    const { scenes } = markFastScenes(timeline, ['Add one']);

    assert.deepEqual(
      scenes.map((scene) => scene.isFast),
      [true, true],
    );
  });

  it('counts the length warnings as played', async () => {
    writeRecording({ 'add-both.mp4': REAL_TIME });

    const { warnings } = await renderAgain('Add another');

    assert.deepEqual(warnings, [OLDER_TIMELINE.warnings[0]]);
  });

  it('starts from the real-time video when a wait was already sped up', async () => {
    writeRecording(
      { 'add-both.mp4': 'sped up', 'add-both.realtime.mp4': REAL_TIME },
      { ...OLDER_TIMELINE, timelapses: [WAIT] },
    );

    await renderAgain('Add another');

    assert.equal(readFolder(workDir)['add-both.realtime.mp4'], REAL_TIME);
  });

  it('plays every scene as recorded when none is named, and drops what only a fast one needed', async () => {
    writeRecording({ 'add-both.mp4': REAL_TIME });
    await renderAgain('Add another');
    replaceRecording(folder, workDir);

    await renderAgain();
    replaceRecording(folder, workDir);

    const files = readFolder(folder);
    assert.equal(files['add-both.mp4'], REAL_TIME);
    assert.equal('add-both.realtime.mp4' in files, false);
    assert.equal('timelapse-badge-1.png' in files, false);
  });

  it('leaves files it did not make', async () => {
    writeRecording({ 'add-both.mp4': REAL_TIME, 'notes.txt': 'mine' });

    await renderAgain('Add another');
    replaceRecording(folder, workDir);

    assert.equal(readFolder(folder)['notes.txt'], 'mine');
  });

  it('refuses a recording that lost its real-time video, rather than speeding it up twice', async () => {
    writeRecording(
      { 'add-both.mp4': 'sped up' },
      { ...OLDER_TIMELINE, timelapses: [WAIT] },
    );

    await assert.rejects(
      renderAgain('Add another'),
      /lost its real-time video/,
    );
  });
});

describe('ptah walkthrough --local --fast-scenes', () => {
  it('refuses a scene the recording does not have, naming its scenes and leaving it as it was', () => {
    writeRecording({ 'add-both.mp4': REAL_TIME });
    const filesBefore = readFolder(folder);

    const run = runFastScenes('--local', '--fast-scenes', folder, 'Add two');

    assert.equal(run.status, REFUSED);
    assert.match(
      run.stderr,
      /the recording has no scene "Add two"\. Its scenes: "Add one", "Add another"/,
    );
    assert.deepEqual(readFolder(folder), filesBefore);
    assert.deepEqual(readdirSync(scratchDir).filter(isLeftover), []);
  });

  it('refuses a folder that holds no recording', () => {
    const run = runFastScenes('--local', '--fast-scenes', folder);

    assert.equal(run.status, REFUSED);
    assert.match(run.stderr, /there is no recording in \S+: it has no/);
  });

  it('refuses to run without --local, and with a box', () => {
    const posted = runFastScenes('--fast-scenes', folder, 'Add another');
    const onBox = runFastScenes(
      ...['--local', '--box', 'http://localhost:8610'],
      ...['--fast-scenes', folder],
    );

    assert.match(posted.stderr, /only under --local/);
    assert.match(onBox.stderr, /with no plan, app or box/);
    assert.equal(existsSync(join(folder, 'timeline.json')), false);
  });
});

function isLeftover(file) {
  return file.startsWith('.rendering-again');
}
