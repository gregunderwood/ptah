import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  areClipCaptionsSpoken,
  describeDemoPaths,
  findClipVideos,
  listDemoNames,
  readDemoFile,
  requireEveryClip,
  validateDemo,
} from './demo-file.mjs';

const GETTING_STARTED = {
  title: 'Getting started with the notes app',
  chapters: [
    {
      card: 'List the notes from a terminal',
      narration: 'One command lists every note.',
      clips: ['terminal/notes-listed'],
    },
    {
      card: 'Find the notes in the browser',
      narration: 'The notes are one click away.',
      clips: ['walkthrough-player/notes-tour.mp4'],
    },
  ],
};

let projectRoot;
let paths;

function writeDemoFile(name, demo) {
  mkdirSync(paths.demoFilesDir, { recursive: true });
  writeFileSync(
    join(projectRoot, 'demos', `${name}.demo.json`),
    typeof demo === 'string' ? demo : JSON.stringify(demo),
  );
}

function recordClip(relativeFile) {
  const file = join(paths.recordingsDir, relativeFile);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, 'a recording');
}

beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), 'ptah-demo-'));
  paths = describeDemoPaths({
    projectRoot,
    demoFilesFolder: 'demos',
    name: 'getting-started',
  });
});

afterEach(() => rmSync(projectRoot, { recursive: true, force: true }));

describe('reading a demo file', () => {
  it('reads a valid demo file: its title and its chapters in order', () => {
    writeDemoFile('getting-started', GETTING_STARTED);
    assert.deepEqual(readDemoFile(paths), GETTING_STARTED);
  });

  it('finds the file by name in the adapter’s folder, and renders into dist/showcase/demos/<name>', () => {
    assert.equal(
      paths.demoFile,
      join(projectRoot, 'demos', 'getting-started.demo.json'),
    );
    assert.equal(
      paths.video,
      join(
        projectRoot,
        'dist/showcase/demos/getting-started/getting-started.mp4',
      ),
    );
  });

  it('names the demos there when the one asked for is missing', () => {
    writeDemoFile('install', GETTING_STARTED);
    writeDemoFile('missing-clip', GETTING_STARTED);
    assert.throws(
      () => readDemoFile(paths),
      /there is no demos\/getting-started\.demo\.json\. The demos there: install, missing-clip\./,
    );
    assert.deepEqual(listDemoNames(paths.demoFilesDir), [
      'install',
      'missing-clip',
    ]);
  });

  it('refuses a file that is not JSON', () => {
    writeDemoFile('getting-started', '{ "title": ');
    assert.throws(() => readDemoFile(paths), /cannot read .* as JSON/);
  });

  it('names every problem in an invalid demo file', () => {
    assert.deepEqual(
      validateDemo({
        title: '',
        chapters: [
          { card: 'Install it', clips: [] },
          { card: '', narration: 3, clips: ['../elsewhere'], caption: 'x' },
        ],
        theme: 'dark',
      }),
      [
        'the demo has a key it does not take: theme',
        'title must be the demo’s title',
        'chapter 1: clips must list the recordings it shows, by folder under dist/showcase/local',
        'chapter 2 has a key it does not take: caption',
        'chapter 2: card must be the words on its card',
        'chapter 2: narration must be the words spoken over it',
        'chapter 2: clip "../elsewhere" must be a folder under dist/showcase/local, such as terminal/notes-listed',
      ],
    );
  });

  it('takes a clip that keeps its captions silent, and names a problem in one', () => {
    assert.deepEqual(
      validateDemo({
        title: 'A demo',
        chapters: [
          {
            card: 'Tour it',
            clips: [
              {
                recording: 'walkthrough-player/notes-tour.mp4',
                areCaptionsSpoken: false,
              },
              {
                recording: '../elsewhere',
                areCaptionsSpoken: 'no',
                loud: true,
              },
            ],
          },
        ],
      }),
      [
        'chapter 1: clip {"recording":"../elsewhere","areCaptionsSpoken":"no","loud":true} has a key it does not take: loud',
        'chapter 1: clip {"recording":"../elsewhere","areCaptionsSpoken":"no","loud":true}: areCaptionsSpoken must be true or false',
        'chapter 1: clip {"recording":"../elsewhere","areCaptionsSpoken":"no","loud":true} must be a folder under dist/showcase/local, such as terminal/notes-listed',
      ],
    );
  });

  it('speaks a clip’s captions unless it says not to', () => {
    assert.equal(
      areClipCaptionsSpoken('walkthrough-player/notes-tour.mp4'),
      true,
    );
    assert.equal(
      areClipCaptionsSpoken({ recording: 'terminal/install' }),
      true,
    );
    assert.equal(
      areClipCaptionsSpoken({
        recording: 'terminal/install',
        areCaptionsSpoken: false,
      }),
      false,
    );
  });

  it('needs at least one chapter', () => {
    assert.deepEqual(validateDemo({ title: 'A demo', chapters: [] }), [
      'chapters must list the demo’s chapters in order',
    ]);
  });

  it('takes a chapter with no narration, which plays silent', () => {
    assert.deepEqual(
      validateDemo({
        title: 'A demo',
        chapters: [{ card: 'Install it', clips: ['terminal/install'] }],
      }),
      [],
    );
  });
});

describe('finding the recorded clips', () => {
  it('finds a folder’s one recording, and a recording named by its file', () => {
    recordClip('terminal/notes-listed/terminal.mp4');
    recordClip('terminal/notes-listed/terminal.gif');
    recordClip('walkthrough-player/notes-tour.mp4');
    recordClip('walkthrough-player/choosing-options.mp4');
    assert.deepEqual(requireEveryClip(GETTING_STARTED, paths.recordingsDir), [
      [join(paths.recordingsDir, 'terminal/notes-listed/terminal.mp4')],
      [join(paths.recordingsDir, 'walkthrough-player/notes-tour.mp4')],
    ]);
  });

  it('refuses a clip never recorded, naming the chapter and the folder, before anything is voiced', () => {
    recordClip('walkthrough-player/notes-tour.mp4');
    assert.throws(
      () => requireEveryClip(GETTING_STARTED, paths.recordingsDir),
      {
        message:
          'the demo is missing a clip, so nothing was rendered or voiced:\n- chapter 1, "List the notes from a terminal": nothing is recorded at dist/showcase/local/terminal/notes-listed. Record it first, with ptah terminal --local or ptah walkthrough --local.',
      },
    );
  });

  it('asks for the file when a folder holds several recordings', () => {
    recordClip('walkthrough-player/notes-tour.mp4');
    recordClip('walkthrough-player/choosing-options.mp4');
    const { problems } = findClipVideos(
      {
        title: 'A demo',
        chapters: [{ card: 'Tour it', clips: ['walkthrough-player'] }],
      },
      paths.recordingsDir,
    );
    assert.equal(problems.length, 1);
    assert.match(
      problems[0],
      /^chapter 1, "Tour it": dist\/showcase\/local\/walkthrough-player holds 2 recordings, so name one, such as dist\/showcase\/local\/walkthrough-player\/\S+\.mp4$/,
    );
  });

  it('takes a sped-up recording by its folder, past the real-time video kept beside it', () => {
    recordClip('demos/add-note/add-note.mp4');
    recordClip('demos/add-note/add-note.realtime.mp4');
    const { videos, problems } = findClipVideos(
      {
        title: 'A demo',
        chapters: [{ card: 'Add a note', clips: ['demos/add-note'] }],
      },
      paths.recordingsDir,
    );
    assert.deepEqual(problems, []);
    assert.deepEqual(videos, [
      [join(paths.recordingsDir, 'demos/add-note/add-note.mp4')],
    ]);
  });

  it('refuses a folder that holds no recording', () => {
    mkdirSync(join(paths.recordingsDir, 'terminal/notes-listed'), {
      recursive: true,
    });
    const { problems } = findClipVideos(
      {
        title: 'A demo',
        chapters: [{ card: 'List them', clips: ['terminal/notes-listed'] }],
      },
      paths.recordingsDir,
    );
    assert.match(problems[0], /nothing is recorded at/);
  });
});
