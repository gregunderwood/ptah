import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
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

const SHOWS_USAGE_WITH_UPGRADE = 'echo "  upgrade <tag> [--apply]" >&2; exit 2';

let pathFolder;

beforeEach(() => {
  pathFolder = mkdtempSync(join(tmpdir(), 'ptah-check-tools-'));
  symlinkSync(process.execPath, join(pathFolder, 'node'));
});

afterEach(() => rmSync(pathFolder, { recursive: true, force: true }));

function runHookWithPathFolder() {
  return spawnSync('bash', [CHECK_TOOLS_HOOK], {
    encoding: 'utf8',
    env: {
      PATH: `${pathFolder}:${SYSTEM_PATH}`,
      CLAUDE_PROJECT_DIR: pathFolder,
    },
  });
}

function readHookMessage() {
  const outcome = runHookWithPathFolder();
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.stderr, '');
  return outcome.stdout;
}

function pinProjectTo(ref) {
  mkdirSync(join(pathFolder, '.claude'), { recursive: true });
  writeFileSync(
    join(pathFolder, '.claude/settings.json'),
    JSON.stringify({
      extraKnownMarketplaces: {
        ptah: {
          source: { source: 'github', repo: 'gregunderwood/ptah', ref },
        },
      },
    }),
  );
}

function writeUpgradablePtah(version) {
  writeStandInPtah(
    `[[ "\${1:-}" == --version ]] && { echo ${version}; exit 0; }\n${SHOWS_USAGE_WITH_UPGRADE}`,
  );
}

function describeUpgradeTo(version) {
  return `\`ptah upgrade v${version} --apply\``;
}

function writeStandInPtah(script) {
  const standIn = join(pathFolder, 'ptah');
  writeFileSync(standIn, `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(standIn, EXECUTABLE_FILE_MODE);
}

describe('the session start check of the ptah tools', () => {
  it('says nothing when the ptah on the PATH is the plugin version', () => {
    symlinkSync(PTAH_COMMAND, join(pathFolder, 'ptah'));
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(outcome.stdout, '');
  });

  it('names the install command for the plugin tag when no ptah is on the PATH', () => {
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
    writeStandInPtah('echo 0.1.9');
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(
      outcome.stdout.includes(
        `the ptah tools on the PATH are 0.1.9, the ptah plugin this session loaded is ${PLUGIN_VERSION}, so`,
      ),
    );
    assert.ok(outcome.stdout.includes(`\`${INSTALL_COMMAND}\``));
  });

  it('reads the version where coreutils timeout is missing, as on macOS', () => {
    symlinkSync(PTAH_COMMAND, join(pathFolder, 'ptah'));
    for (const command of HOOK_AND_PTAH_COMMANDS_BESIDES_TIMEOUT) {
      symlinkSync(
        join(SYSTEM_COMMANDS_FOLDER, command),
        join(pathFolder, command),
      );
    }
    const outcome = spawnSync(
      join(SYSTEM_COMMANDS_FOLDER, 'bash'),
      [CHECK_TOOLS_HOOK],
      {
        encoding: 'utf8',
        env: { PATH: pathFolder },
      },
    );
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(outcome.stdout, '');
  });

  it('counts tools that cannot say their version as another version', () => {
    writeStandInPtah('echo "Usage: ptah <command>" >&2; exit 2');
    const outcome = runHookWithPathFolder();
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.match(
      outcome.stdout,
      /the ptah tools on the PATH are from a release without `ptah --version`/,
    );
  });
});

describe('the session start check in a project that pins ptah', () => {
  it('says nothing when the tools, the plugin and the pin are one release', () => {
    writeUpgradablePtah(PLUGIN_VERSION);
    pinProjectTo(`v${PLUGIN_VERSION}`);
    assert.equal(readHookMessage(), '');
  });

  it("moves the machine up to the project's newer release, never the tools down to the plugin's", () => {
    writeUpgradablePtah('99.0.0');
    pinProjectTo('v99.0.0');
    const message = readHookMessage();
    assert.ok(message.includes('and this project pins 99.0.0'), message);
    assert.ok(message.includes(describeUpgradeTo('99.0.0')), message);
    assert.ok(!message.includes(`v${PLUGIN_VERSION}`), message);
  });

  it('names the pin even when the tools and the plugin agree', () => {
    writeUpgradablePtah(PLUGIN_VERSION);
    pinProjectTo('v99.0.0');
    assert.ok(readHookMessage().includes(describeUpgradeTo('99.0.0')));
  });

  it('offers both ways when the project is behind the machine, saying what going back costs', () => {
    writeUpgradablePtah(PLUGIN_VERSION);
    pinProjectTo('v0.0.9');
    const message = readHookMessage();
    assert.match(message, /take the tools back for every project here/);
    assert.ok(message.includes(describeUpgradeTo(PLUGIN_VERSION)), message);
    assert.ok(message.includes(describeUpgradeTo('0.0.9')), message);
  });

  it('gives the install command for the pin to tools without ptah upgrade', () => {
    writeStandInPtah('echo 0.1.9');
    pinProjectTo('v99.0.0');
    assert.ok(
      readHookMessage().includes(
        '`npm install -g github:gregunderwood/ptah#v99.0.0`',
      ),
    );
  });

  it('installs missing tools at the pin', () => {
    pinProjectTo('v99.0.0');
    assert.match(
      readHookMessage(),
      /install -g github:gregunderwood\/ptah#v99\.0\.0`/,
    );
  });

  it('never repeats a pin that is not a release tag', () => {
    writeUpgradablePtah('0.1.9');
    pinProjectTo('v1.0.0; rm -rf ~');
    const message = readHookMessage();
    assert.ok(!message.includes('rm -rf'), message);
    assert.ok(message.includes(describeUpgradeTo(PLUGIN_VERSION)), message);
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
