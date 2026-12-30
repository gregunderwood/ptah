import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECK_TOOLS_HOOK = fileURLToPath(
  new URL('./check-tools.sh', import.meta.url),
);
const PTAH_COMMAND = fileURLToPath(
  new URL('../../../bin/ptah', import.meta.url),
);
const PLUGIN_VERSION = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../.claude-plugin/plugin.json', import.meta.url)),
    'utf8',
  ),
).version;
const SYSTEM_PATH = '/usr/bin:/bin';
const EXECUTABLE_FILE_MODE = 0o755;
const SYSTEM_COMMANDS_FOLDER = '/usr/bin';
const HOOK_AND_PTAH_COMMANDS_BESIDES_TIMEOUT = [
  'bash',
  'dirname',
  'sed',
  'readlink',
];
const INSTALL_COMMAND = `npm install -g github:gregunderwood/ptah#v${PLUGIN_VERSION}`;
const LAUNCHER_INSTALL_COMMAND = `mkdir -p ~/.local/bin && docker run --rm ghcr.io/gregunderwood/ptah:v${PLUGIN_VERSION} cat /ptah/launcher > ~/.local/bin/ptah.new && test -s ~/.local/bin/ptah.new && chmod +x ~/.local/bin/ptah.new && mv -f ~/.local/bin/ptah.new ~/.local/bin/ptah`;

let pathFolder;

afterEach(() => {
  if (pathFolder) rmSync(pathFolder, { recursive: true, force: true });
  pathFolder = null;
});

function runHookWithPathFolder() {
  return spawnSync('bash', [CHECK_TOOLS_HOOK], {
    encoding: 'utf8',
    env: { PATH: `${pathFolder}:${SYSTEM_PATH}` },
  });
}

function runHookWithOnlyTheCommandsItNeeds() {
  for (const command of HOOK_AND_PTAH_COMMANDS_BESIDES_TIMEOUT) {
    symlinkSync(
      join(SYSTEM_COMMANDS_FOLDER, command),
      join(pathFolder, command),
    );
  }
  return spawnSync(join(SYSTEM_COMMANDS_FOLDER, 'bash'), [CHECK_TOOLS_HOOK], {
    encoding: 'utf8',
    env: { PATH: pathFolder },
  });
}

function makePathFolder() {
  pathFolder = mkdtempSync(join(tmpdir(), 'ptah-check-tools-'));
}

function writeStandInPtah(script) {
  writeStandIn('ptah', script);
}

function writeStandIn(name, script) {
  const standIn = join(pathFolder, name);
  writeFileSync(standIn, `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(standIn, EXECUTABLE_FILE_MODE);
}

describe('the session start check of the ptah tools', () => {
  it('says nothing when the ptah on the PATH is the plugin version', () => {
    makePathFolder();
    symlinkSync(PTAH_COMMAND, join(pathFolder, 'ptah'));
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(outcome.stdout, '');
  });

  it('names the install command for the plugin tag when no ptah is on the PATH', () => {
    makePathFolder();
    writeStandIn('npm', '');
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.match(
      outcome.stdout,
      /the ptah tools are not on this machine's PATH/,
    );
    assert.match(
      outcome.stdout,
      /Never run it through npx, which fetches an unrelated public package named ptah\./,
    );
    assert.ok(outcome.stdout.includes(`\`${INSTALL_COMMAND}\``));
  });

  it('names both versions and the install command when the tools are another version', () => {
    makePathFolder();
    writeStandIn('npm', '');
    writeStandInPtah('echo 0.1.9');
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(
      outcome.stdout.includes(
        `the ptah tools on the PATH are 0.1.9, but the ptah plugin is ${PLUGIN_VERSION}`,
      ),
    );
    assert.ok(outcome.stdout.includes(`\`${INSTALL_COMMAND}\``));
  });

  it('names the launcher install where there is no npm', () => {
    makePathFolder();
    const outcome = runHookWithOnlyTheCommandsItNeeds();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(outcome.stdout.includes(`\`${LAUNCHER_INSTALL_COMMAND}\``));
  });

  it('names the launcher install where the ptah on the PATH is the launcher, npm or not', () => {
    makePathFolder();
    writeStandIn('npm', '');
    writeStandInPtah('echo 0.1.9 # from ghcr.io/gregunderwood/ptah:v0.1.9');
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(outcome.stdout.includes(`\`${LAUNCHER_INSTALL_COMMAND}\``));
  });

  it('reads the version where coreutils timeout is missing, as on macOS', () => {
    makePathFolder();
    symlinkSync(PTAH_COMMAND, join(pathFolder, 'ptah'));
    const outcome = runHookWithOnlyTheCommandsItNeeds();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(outcome.stdout, '');
  });

  it('counts tools that cannot say their version as another version', () => {
    makePathFolder();
    writeStandInPtah('echo "Usage: ptah <command>" >&2; exit 2');
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.match(
      outcome.stdout,
      /the ptah tools on the PATH are from a release without `ptah --version`/,
    );
  });
});

describe('ptah --version', () => {
  it("prints the installed package's version", () => {
    const outcome = spawnSync(PTAH_COMMAND, ['--version'], {
      encoding: 'utf8',
    });
    const { version } = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../../package.json', import.meta.url)),
        'utf8',
      ),
    );
    assert.equal(outcome.status, 0);
    assert.equal(outcome.stdout, `${version}\n`);
  });
});
