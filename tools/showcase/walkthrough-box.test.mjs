import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WALKTHROUGH_TOOL = fileURLToPath(
  new URL('./walkthrough.sh', import.meta.url),
);
const DEV_BOX = 'http://bench-box:8080';
const RECORDER_LOG = 'recorder-ran.txt';
const REFUSED = 1;

// Stands in for the project's demo recorder: says what it was given, and leaves an mp4 per demo.
const RECORDER_STUB = `
{
  echo "box=$PTAH_BOX_URL"
  echo "recordings=$PTAH_RECORDINGS_FOLDER"
  echo "scripts=$*"
} > ${RECORDER_LOG}
for script in "$@"; do
  name="$(basename "$script" .demo.mjs)"
  mkdir -p "$PTAH_RECORDINGS_FOLDER/$name"
  touch "$PTAH_RECORDINGS_FOLDER/$name/$name.mp4"
done
`;
const FFMPEG_STUB = '#!/usr/bin/env bash\ntouch "${@: -1}"\n';

let projectRoot;

function writeExecutable(path, content) {
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function writeDemoProject() {
  projectRoot = mkdtempSync(join(tmpdir(), 'ptah-walkthrough-box-'));
  mkdirSync(join(projectRoot, 'demos'));
  mkdirSync(join(projectRoot, 'walkthroughs'));
  writeFileSync(join(projectRoot, 'demos', 'add-note.demo.mjs'), '');
  writeFileSync(join(projectRoot, 'walkthroughs', 'notes-tour.walk.mjs'), '');
  writeFileSync(join(projectRoot, 'record-demos.sh'), RECORDER_STUB);
  writeExecutable(join(projectRoot, 'ffmpeg'), FFMPEG_STUB);
  writeFileSync(
    join(projectRoot, 'ptah.config.json'),
    JSON.stringify({
      name: 'notes-app',
      evidenceKinds: ['walkthrough'],
      gate: { commands: ['npm test'] },
      walkthroughs: {
        folder: 'walkthroughs',
        suffix: '.walk.mjs',
        record: 'true',
        recordingsFolder: 'dist/walkthroughs',
      },
      demos: {
        folder: 'demos',
        suffix: '.demo.mjs',
        record: 'bash record-demos.sh',
        recordingsFolder: 'dist/demos',
        devBoxes: ['bench-box'],
      },
      terminal: { refusedHosts: ['production-box'] },
      media: { stackName: 'notes-pr-media', region: 'us-east-2' },
    }),
  );
}

function runWalkthrough(...toolArguments) {
  return spawnSync('bash', [WALKTHROUGH_TOOL, ...toolArguments], {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      PTAH_PROJECT_ROOT: projectRoot,
      FFMPEG: join(projectRoot, 'ffmpeg'),
    },
  });
}

function hasRecorderRun() {
  return existsSync(join(projectRoot, RECORDER_LOG));
}

function assertRefusedBeforeRecording(run, reason) {
  assert.equal(run.status, REFUSED, run.stderr);
  assert.match(run.stderr, reason);
  assert.equal(hasRecorderRun(), false);
}

beforeEach(writeDemoProject);

afterEach(() => {
  rmSync(projectRoot, { recursive: true, force: true });
});

describe('ptah walkthrough --box', () => {
  it('records the named demos on a dev box, with an mp4 and a GIF for each and nothing posted', () => {
    const run = runWalkthrough('--local', '--box', DEV_BOX, 'add-note');
    assert.equal(run.status, 0, run.stderr);
    const recordings = join(projectRoot, 'dist', 'demos');
    assert.equal(
      readFileSync(join(projectRoot, RECORDER_LOG), 'utf8'),
      `box=${DEV_BOX}\nrecordings=${recordings}\nscripts=demos/add-note.demo.mjs\n`,
    );
    assert.ok(existsSync(join(recordings, 'add-note', 'add-note.mp4')));
    assert.ok(existsSync(join(recordings, 'add-note', 'add-note.gif')));
    assert.match(run.stdout, /Nothing posted or uploaded/);
  });

  it('refuses a box without --local, so a demo on a real box never reaches a PR', () => {
    assertRefusedBeforeRecording(
      runWalkthrough('--box', DEV_BOX, '12'),
      /a box records only under --local/,
    );
  });

  it('refuses a showcase plan with a box', () => {
    writeFileSync(join(projectRoot, 'plan.json'), '{}');
    assertRefusedBeforeRecording(
      runWalkthrough('--local', '--plan', 'plan.json', '--box', DEV_BOX),
      /a box records demos by name/,
    );
  });

  it('refuses a box the adapter does not allow before the recorder runs', () => {
    assertRefusedBeforeRecording(
      runWalkthrough(
        '--local',
        '--box',
        'http://production-box:8080',
        'add-note',
      ),
      /refusing to record: production-box:8080 names production-box, a production box/,
    );
  });

  it('refuses a stack walkthrough, which sets up and clears its own data', () => {
    assertRefusedBeforeRecording(
      runWalkthrough('--local', '--box', DEV_BOX, 'notes-tour'),
      /notes-tour is a stack walkthrough/,
    );
  });

  it('refuses a demo that does not exist', () => {
    assertRefusedBeforeRecording(
      runWalkthrough('--local', '--box', DEV_BOX, 'missing-demo'),
      /there is no demo demos\/missing-demo\.demo\.mjs/,
    );
  });

  it('refuses a demo given as a path, which could reach outside the recordings', () => {
    assertRefusedBeforeRecording(
      runWalkthrough('--local', '--box', DEV_BOX, '../demos/add-note'),
      /\.\.\/demos\/add-note is a path/,
    );
  });

  it('needs at least one demo', () => {
    const run = runWalkthrough('--local', '--box', DEV_BOX);
    assert.equal(run.status, 2);
    assert.match(run.stderr, /^Usage: ptah walkthrough/);
    assert.equal(hasRecorderRun(), false);
  });
});
