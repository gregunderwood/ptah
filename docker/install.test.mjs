import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const README = new URL('../README.md', import.meta.url);
const INSTALL_COMMAND = readFileSync(README, 'utf8').match(
  /^mkdir -p ~\/\.local\/bin && docker run.*$/m,
)[0];
const OLD_LAUNCHER = 'the launcher in place';
const NEW_LAUNCHER = 'the new launcher';
const EXECUTABLE_BY_OWNER = 0o100;

let scratchFolder;
let launcher;

beforeEach(() => {
  scratchFolder = mkdtempSync(join(tmpdir(), 'ptah-install-'));
  launcher = join(scratchFolder, '.local', 'bin', 'ptah');
  mkdirSync(join(scratchFolder, '.local', 'bin'), { recursive: true });
  writeFileSync(launcher, OLD_LAUNCHER);
});

afterEach(() => rmSync(scratchFolder, { recursive: true, force: true }));

function installWithDocker(dockerScript) {
  const docker = join(scratchFolder, 'docker');
  writeFileSync(docker, `#!/usr/bin/env bash\n${dockerScript}\n`);
  chmodSync(docker, 0o755);
  return spawnSync('bash', ['-c', INSTALL_COMMAND], {
    encoding: 'utf8',
    env: { HOME: scratchFolder, PATH: `${scratchFolder}:/usr/bin:/bin` },
  });
}

describe("the README's launcher install", () => {
  it('replaces the launcher with the one in the image', () => {
    const outcome = installWithDocker(`printf '%s' '${NEW_LAUNCHER}'`);
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(readFileSync(launcher, 'utf8'), NEW_LAUNCHER);
    assert.ok(statSync(launcher).mode & EXECUTABLE_BY_OWNER);
  });

  it('leaves the launcher in place when docker fails, part way or at once', () => {
    for (const dockerScript of ['exit 125', 'echo half; exit 1']) {
      assert.notEqual(installWithDocker(dockerScript).status, 0);
      assert.equal(readFileSync(launcher, 'utf8'), OLD_LAUNCHER);
    }
  });

  it('leaves the launcher in place when docker prints nothing', () => {
    assert.notEqual(installWithDocker('exit 0').status, 0);
    assert.equal(readFileSync(launcher, 'utf8'), OLD_LAUNCHER);
  });
});
