import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PTAH = join(REPOSITORY_ROOT, 'bin/ptah');
const AWS_STAND_IN_FOLDER = join(
  REPOSITORY_ROOT,
  'fixture/stand-ins/demo-bucket',
);
const DEMO_FOLDER = 'demo/notes-app/install';

const CONFIG = {
  name: 'notes-app',
  repository: 'notes-app',
  evidenceKinds: ['terminal'],
  gate: { commands: ['npm test'] },
  codeMap: [{ area: 'pages', paths: ['src/'] }],
  media: { stackName: 'notes-pr-media', region: 'us-east-2' },
};
const DEMO = {
  title: 'Installing the notes app',
  chapters: [{ card: 'Install it', clips: ['install.mp4'] }],
};

let projectRoot;
let bucket;

function writeFileIn(root, file, content) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

function listFolder(folder) {
  return readdirSync(join(bucket, folder)).sort();
}

function run(command, commandArguments, variables = {}) {
  const { status, stdout, stderr } = spawnSync(command, commandArguments, {
    encoding: 'utf8',
    cwd: projectRoot,
    env: {
      ...process.env,
      PATH: `${AWS_STAND_IN_FOLDER}:${process.env.PATH}`,
      PTAH_PROJECT_ROOT: projectRoot,
      STAND_IN_BUCKET: bucket,
      FFMPEG: process.execPath,
      FFPROBE: process.execPath,
      ...variables,
    },
  });
  return { status, output: stdout + stderr };
}

beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), 'ptah-published-demo-'));
  bucket = join(projectRoot, 'bucket');
  writeFileIn(projectRoot, 'ptah.config.json', JSON.stringify(CONFIG));
  writeFileIn(projectRoot, 'demos/install.demo.json', JSON.stringify(DEMO));
  writeFileIn(projectRoot, 'dist/showcase/local/install.mp4', 'a recording');
});

afterEach(() => rmSync(projectRoot, { recursive: true, force: true }));

describe('taking a published demo down', () => {
  it('removes that demo’s folder and leaves every other demo and PR media', () => {
    writeFileIn(bucket, `${DEMO_FOLDER}/index.html`, 'player');
    writeFileIn(bucket, `${DEMO_FOLDER}/narration/line.mp3`, 'voice');
    writeFileIn(bucket, `${DEMO_FOLDER}-on-a-pi/index.html`, 'player');
    writeFileIn(bucket, 'pr/notes-app/7/abc1234/video.mp4', 'evidence');

    const { status, output } = run(PTAH, ['demo', '--remove', 'install']);

    assert.equal(status, 0, output);
    assert.match(
      output,
      /media\.example\/demo\/notes-app\/install\/index\.html/,
    );
    assert.deepEqual(listFolder('demo/notes-app'), ['install-on-a-pi']);
    assert.ok(existsSync(join(bucket, 'pr/notes-app/7/abc1234/video.mp4')));
  });

  it('refuses a demo that is not published, even when another’s name starts the same', () => {
    writeFileIn(bucket, `${DEMO_FOLDER}-on-a-pi/index.html`, 'player');

    const { status, output } = run(PTAH, ['demo', '--remove', 'install']);

    assert.equal(status, 1);
    assert.match(output, /no demo named install is published/);
    assert.deepEqual(listFolder('demo/notes-app'), ['install-on-a-pi']);
  });

  it('says how to add the demo folder when the stack serves none', () => {
    const { status, output } = run(PTAH, ['demo', '--remove', 'install'], {
      STAND_IN_DEMO_ROOT: 'None',
    });

    assert.equal(status, 1);
    assert.match(output, /does not serve demos from demo\/.*ptah media-deploy/);
  });

  it('refuses a name that could reach another folder', () => {
    assert.equal(run(PTAH, ['demo', '--remove', '../7']).status, 2);
  });
});

describe('publishing a demo', () => {
  it('stops before it renders when the stack serves no demo folder, and says how to add it', () => {
    const { status, output } = run(PTAH, ['demo', 'install'], {
      STAND_IN_DEMO_ROOT: 'None',
    });

    assert.equal(status, 1);
    assert.match(output, /does not serve demos from demo\/.*ptah media-deploy/);
    assert.ok(!existsSync(join(projectRoot, 'dist/showcase/demos')));
  });

  it('replaces the demo’s folder outside the PR media, dropping files it no longer has', () => {
    writeFileIn(bucket, `${DEMO_FOLDER}/narration/reworded.mp3`, 'old voice');
    writeFileIn(projectRoot, 'rendered/index.html', 'player');
    writeFileIn(projectRoot, 'rendered/narration/line.mp3', 'voice');

    const { status, output } = run('bash', [
      '-c',
      `set -euo pipefail
      TOOLS_ROOT="$0"
      TOOL_NAME=demo
      source "$TOOLS_ROOT/tools/lib/project.sh"
      source "$TOOLS_ROOT/tools/lib/console.sh"
      source "$TOOLS_ROOT/tools/lib/failure.sh"
      source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
      find_media_storage
      use_demo_media_folder install
      publish_replaceable_folder rendered
      remove_files_dropped_from rendered`,
      REPOSITORY_ROOT,
    ]);

    assert.equal(status, 0, output);
    assert.deepEqual(listFolder(DEMO_FOLDER), ['index.html', 'narration']);
    assert.deepEqual(listFolder(`${DEMO_FOLDER}/narration`), ['line.mp3']);
  });
});
