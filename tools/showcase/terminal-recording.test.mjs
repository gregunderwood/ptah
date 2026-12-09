import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
const FIXTURE_ROOT = fileURLToPath(new URL('../../fixture', import.meta.url));
const CHROME = '/opt/google/chrome/chrome';
const MADE_UP_PASSWORD = 'hunter2x';
const PASSWORD_DIGEST = createHash('sha256')
  .update(MADE_UP_PASSWORD)
  .digest('hex');

function canRun(command, commandArguments) {
  return spawnSync(command, commandArguments).status === 0;
}

const canRecord =
  canRun('script', ['--version']) &&
  canRun('ffmpeg', ['-version']) &&
  existsSync(CHROME);

describe('a whole local terminal recording', { skip: !canRecord }, () => {
  let projectRoot;

  before(() => {
    projectRoot = mkdtempSync(join(tmpdir(), 'terminal-recording-'));
    copyFileSync(
      join(FIXTURE_ROOT, 'ptah.config.json'),
      join(projectRoot, 'ptah.config.json'),
    );
    copyFileSync(
      join(FIXTURE_ROOT, 'typed-sessions/sign-in.steps'),
      join(projectRoot, 'sign-in.steps'),
    );
  });

  after(() => rmSync(projectRoot, { recursive: true, force: true }));

  function recordLocally(id, commandWords, environment = {}) {
    const run = spawnSync(
      PTAH,
      ['terminal', '--local', id, '--', ...commandWords],
      {
        encoding: 'utf8',
        timeout: 120_000,
        env: {
          ...process.env,
          ...environment,
          PATH: `${fileURLToPath(new URL('../../bin', import.meta.url))}:${process.env.PATH}`,
          PTAH_PROJECT_ROOT: projectRoot,
        },
      },
    );
    assert.equal(run.status, 0, run.stderr);
    return readFileSync(
      join(projectRoot, 'dist/showcase/local/terminal', id, 'terminal.json'),
      'utf8',
    );
  }

  it('records the environment with neither a secret nor its digest', () => {
    const recorded = recordLocally('environment', ['printenv'], {
      DEMO_PASSWORD: MADE_UP_PASSWORD,
    });
    assert.match(recorded, /PTAH_TERMINAL_MASKED_VARIABLES_FILE=/);
    assert.doesNotMatch(recorded, new RegExp(MADE_UP_PASSWORD));
    assert.doesNotMatch(recorded, new RegExp(PASSWORD_DIGEST));
  });

  it('masks a secret a typed session types, given as env NAME=value', () => {
    const recorded = recordLocally('signed-in', [
      'env',
      `FIXTURE_PASSWORD=${MADE_UP_PASSWORD}`,
      'ptah',
      'typed-session',
      'sign-in.steps',
    ]);
    assert.match(recorded, /Signed in\./);
    assert.doesNotMatch(recorded, new RegExp(MADE_UP_PASSWORD));
    assert.doesNotMatch(recorded, new RegExp(PASSWORD_DIGEST));
  });
});
