import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD_HOOK = fileURLToPath(new URL('./run-guard.sh', import.meta.url));
const GUARD = fileURLToPath(new URL('./guard-commands.mjs', import.meta.url));
const COMMANDS_THE_HOOK_NEEDS = ['bash', 'dirname', 'cat'];
const REFUSED_INPUT = JSON.stringify({
  tool_name: 'Bash',
  tool_input: { command: 'gh pr merge 12' },
});

let pathFolder;

beforeEach(() => {
  pathFolder = mkdtempSync(join(tmpdir(), 'ptah-run-guard-'));
  for (const command of COMMANDS_THE_HOOK_NEEDS) {
    symlinkSync(join('/usr/bin', command), join(pathFolder, command));
  }
});

afterEach(() => rmSync(pathFolder, { recursive: true, force: true }));

function writeStandIn(name, script) {
  const standIn = join(pathFolder, name);
  writeFileSync(standIn, `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(standIn, 0o755);
}

function runHook() {
  return spawnSync('/usr/bin/bash', [GUARD_HOOK], {
    input: REFUSED_INPUT,
    encoding: 'utf8',
    env: { PATH: pathFolder },
  });
}

function assertWarnedAndNotStopped(outcome) {
  assert.equal(outcome.status, 0);
  assert.match(
    JSON.parse(outcome.stdout).systemMessage,
    /was not checked against the hard rules/,
  );
}

describe('the command guard hook', () => {
  it("runs the plugin's own guard with the host's node, and not the launcher", () => {
    symlinkSync(process.execPath, join(pathFolder, 'node'));
    writeStandIn('ptah', 'echo "the launcher ran"');
    const outcome = runHook();
    assert.equal(outcome.status, 0);
    assert.equal(
      JSON.parse(outcome.stdout).hookSpecificOutput.permissionDecision,
      'deny',
    );
  });

  it('hands its input to the launcher when there is no node', () => {
    writeStandIn('ptah', 'echo "$@"; cat');
    const outcome = runHook();
    assert.equal(outcome.status, 0);
    assert.equal(outcome.stdout, `guard-command\n${REFUSED_INPUT}`);
  });

  it('warns, and stops nothing, with neither node nor ptah', () => {
    assertWarnedAndNotStopped(runHook());
  });

  it('warns, and stops nothing, when an older ptah exits 2 for a command it lacks', () => {
    writeStandIn('ptah', 'echo "Usage: ptah <command>" >&2; exit 2');
    assertWarnedAndNotStopped(runHook());
  });

  it('is the guard ptah guard-command runs', () => {
    const outcome = spawnSync(
      fileURLToPath(new URL('../../../bin/ptah', import.meta.url)),
      ['guard-command'],
      { input: REFUSED_INPUT, encoding: 'utf8' },
    );
    const direct = spawnSync('node', [GUARD], {
      input: REFUSED_INPUT,
      encoding: 'utf8',
    });
    assert.equal(outcome.stdout, direct.stdout);
    assert.match(outcome.stdout, /never merge a PR/);
  });
});
