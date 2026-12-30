import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  commitAll,
  describeMachineEnvironment,
  marketplaceAt,
  publishTags,
  readJson,
  runGit,
  writeClaudeFolder,
  writeCommandStandIns,
  writeJson,
} from './machine-stand-ins.mjs';
import { moveRefInText } from './pinned-files.mjs';
import { isOlderTag } from './release-tags.mjs';

const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
const OLD_TAG = 'v0.8.1';
const NEW_TAG = 'v0.10.0';
const EXIT_USAGE = 2;
const PROJECT_SETTINGS = `{
  "extraKnownMarketplaces": {
    "other": { "source": { "source": "github", "repo": "notes/other", "ref": "${OLD_TAG}" } },
    "ptah": { "source": { "source": "github", "repo": "gregunderwood/ptah", "ref": "${OLD_TAG}" } }
  },
  "enabledPlugins": { "ptah@ptah": true }
}
`;
const GUIDE = `Install ptah with npm install -g github:gregunderwood/ptah#${OLD_TAG}, the tag of ptah we pin.
The notes format is ${OLD_TAG} too.
ptah ${OLD_TAG}-beta was never used.
`;

let machine;
let projectRoot;

function writeMachine() {
  machine = realpathSync(mkdtempSync(join(tmpdir(), 'ptah-upgrade-')));
  projectRoot = join(machine, 'notes-app');
  publishTags(machine, [OLD_TAG, NEW_TAG]);
  writeCommandStandIns(machine);
  writeJson(join(machine, 'npm/ptah/package.json'), { version: '0.8.1' });
  writeClaudeFolder(join(machine, 'claude'), OLD_TAG, [
    { scope: 'user', version: '0.8.1' },
    { scope: 'project', version: '0.8.1', projectPath: '/srv/other-project' },
  ]);
  writeJson(join(projectRoot, '.claude/settings.json'), {});
  writeFileSync(join(projectRoot, '.claude/settings.json'), PROJECT_SETTINGS);
  writeFileSync(join(projectRoot, 'GUIDE.md'), GUIDE);
  runGit(machine, 'init', '--quiet', projectRoot);
  commitAll(projectRoot);
}

function runUpgrade(commandArguments, { environment = {}, folder } = {}) {
  const inherited = { ...process.env };
  delete inherited.PTAH_PROJECT_ROOT;
  return spawnSync(PTAH, ['upgrade', ...commandArguments], {
    cwd: folder ?? projectRoot,
    encoding: 'utf8',
    env: {
      ...inherited,
      ...describeMachineEnvironment(machine),
      ...environment,
    },
  });
}

function readCommands() {
  const log = join(machine, 'commands.log');
  return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
}

function readTags() {
  const claudeFolder = join(machine, 'claude');
  return {
    tools: `v${readJson(join(machine, 'npm/ptah/package.json')).version}`,
    userPin: readPinnedTag(join(claudeFolder, 'settings.json')),
    projectPin: readPinnedTag(join(projectRoot, '.claude/settings.json')),
    plugin: `v${readJson(join(claudeFolder, 'plugins/installed_plugins.json')).plugins['ptah@ptah'][0].version}`,
  };
}

function readPinnedTag(settingsPath) {
  return readJson(settingsPath).extraKnownMarketplaces.ptah.source.ref;
}

function everythingAt(tag) {
  return { tools: tag, userPin: tag, projectPin: tag, plugin: tag };
}

beforeEach(writeMachine);

afterEach(() => rmSync(machine, { recursive: true, force: true }));

describe('ptah upgrade without --apply', () => {
  it('names every place that would move, and changes nothing', () => {
    const outcome = runUpgrade([NEW_TAG]);
    assert.equal(outcome.status, 0, outcome.stderr);
    for (const place of [
      'the tools, v0.8.1 to v0.10.0, with npm install --global github:gregunderwood/ptah#v0.10.0',
      `your pin, v0.8.1 to v0.10.0, in ${join(machine, 'claude/settings.json')}`,
      `this project's pin, v0.8.1 to v0.10.0, in ${join(projectRoot, '.claude/settings.json')}`,
      "this project's docs, v0.8.1 to v0.10.0, on line 1 of GUIDE.md: Install ptah with",
      'the plugin at user scope, v0.8.1 to v0.10.0, with claude plugin update ptah@ptah --scope user',
      'Nothing has changed. To move them: ptah upgrade v0.10.0 --apply',
    ]) {
      assert.ok(outcome.stdout.includes(place), `${place}\n${outcome.stdout}`);
    }
    assert.deepEqual(readTags(), everythingAt(OLD_TAG));
    assert.deepEqual(readCommands(), []);
    assert.equal(runGit(projectRoot, 'status', '--porcelain'), '');
  });

  it('says when the tag is older than the tools every project here shares', () => {
    runUpgrade([NEW_TAG, '--apply']);
    assert.match(
      runUpgrade([OLD_TAG]).stdout,
      /v0\.8\.1 is older than the tools here, v0\.10\.0, and every project on this machine shares them/,
    );
  });
});

describe('ptah upgrade --apply', () => {
  it('moves the tools, both pins and the plugin to one tag, and asks for a restart', () => {
    const outcome = runUpgrade([NEW_TAG, '--apply']);
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.deepEqual(readTags(), everythingAt(NEW_TAG));
    assert.match(outcome.stdout, /Restart Claude Code/);
    assert.deepEqual(readCommands(), [
      'npm install --global github:gregunderwood/ptah#v0.10.0',
      'claude plugin marketplace add gregunderwood/ptah#v0.10.0',
      'claude plugin update ptah@ptah --scope user',
    ]);
  });

  it("changes only the pin's own characters, and keeps the user's other settings", () => {
    runUpgrade([NEW_TAG, '--apply']);
    assert.equal(
      readFileSync(join(projectRoot, '.claude/settings.json'), 'utf8'),
      PROJECT_SETTINGS.replace(
        `"repo": "gregunderwood/ptah", "ref": "${OLD_TAG}"`,
        `"repo": "gregunderwood/ptah", "ref": "${NEW_TAG}"`,
      ),
    );
    assert.equal(readJson(join(machine, 'claude/settings.json')).model, 'opus');
  });

  it('moves the tag in docs only on lines that name ptah and that very tag', () => {
    runUpgrade([NEW_TAG, '--apply']);
    assert.equal(
      readFileSync(join(projectRoot, 'GUIDE.md'), 'utf8'),
      GUIDE.replace(`ptah#${OLD_TAG}`, `ptah#${NEW_TAG}`),
    );
  });

  it('moves a plugin installed for this project too, from the project', () => {
    writeClaudeFolder(join(machine, 'claude'), OLD_TAG, [
      { scope: 'user', version: '0.8.1' },
      { scope: 'project', version: '0.8.1', projectPath: projectRoot },
    ]);
    const outcome = runUpgrade([NEW_TAG, '--apply']);
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(
      readCommands().includes('claude plugin update ptah@ptah --scope project'),
    );
  });

  it('does nothing the second time', () => {
    runUpgrade([NEW_TAG, '--apply']);
    const commandsBefore = readCommands();
    const outcome = runUpgrade([NEW_TAG, '--apply']);
    assert.match(
      outcome.stdout,
      /^Everything found here is already at v0\.10\.0\./,
    );
    assert.deepEqual(readCommands(), commandsBefore);
  });

  it('changes no pin when the tools cannot be installed', () => {
    const outcome = runUpgrade([NEW_TAG, '--apply'], {
      environment: { PTAH_TEST_NPM_FAILS: '1' },
    });
    assert.equal(outcome.status, 1);
    assert.match(outcome.stderr, /npm error network/);
    assert.match(outcome.stderr, /0 of \d+ steps are done/);
    assert.deepEqual(readTags(), everythingAt(OLD_TAG));
  });

  it('moves only the machine outside a project', () => {
    const outcome = runUpgrade([NEW_TAG, '--apply'], { folder: machine });
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.deepEqual(readTags(), {
      ...everythingAt(NEW_TAG),
      projectPin: OLD_TAG,
    });
    assert.match(outcome.stdout, /There is no project here that pins ptah/);
  });
});

describe('what ptah upgrade refuses', () => {
  function assertNothingChanged(outcome, status, reason) {
    assert.equal(outcome.status, status, outcome.stdout);
    assert.match(outcome.stderr, reason);
    assert.deepEqual(readTags(), everythingAt(OLD_TAG));
    assert.deepEqual(readCommands(), []);
  }

  it('a tag that was never published', () => {
    assertNothingChanged(
      runUpgrade(['v0.11.0', '--apply']),
      1,
      /has no tag v0\.11\.0, so nothing was changed/,
    );
  });

  it('anything that is not a release tag, and no tag at all', () => {
    for (const commandArguments of [['main', '--apply'], [], ['--apply']]) {
      assertNothingChanged(
        runUpgrade(commandArguments),
        EXIT_USAGE,
        /ptah upgrade <tag>/,
      );
    }
  });

  it('a project that takes the ptah marketplace from another repository', () => {
    writeJson(
      join(projectRoot, '.claude/settings.json'),
      marketplaceAt(OLD_TAG, 'someone-else/ptah'),
    );
    assertNothingChanged(
      runUpgrade([NEW_TAG, '--apply']),
      1,
      /takes the ptah marketplace from someone-else\/ptah, not from gregunderwood\/ptah/,
    );
  });
});

describe('moving a pin', () => {
  it('adds a ref to a marketplace pinned to none', () => {
    const { extraKnownMarketplaces } = JSON.parse(
      moveRefInText(JSON.stringify(marketplaceAt(undefined)), NEW_TAG),
    );
    assert.equal(extraKnownMarketplaces.ptah.source.ref, NEW_TAG);
  });

  it('compares releases by number, not by text', () => {
    assert.equal(isOlderTag('v0.9.0', 'v0.10.0'), true);
    assert.equal(isOlderTag('v0.10.0', 'v0.9.0'), false);
    assert.equal(isOlderTag('v0.9.0', 'v0.9.0'), false);
    assert.equal(isOlderTag('main', 'v0.9.0'), false);
  });
});
