import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STATUS_LINE_SCRIPT = fileURLToPath(
  new URL('./statusline.sh', import.meta.url),
);
const PTAH_COMMAND = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
const HAND_MADE_SETTINGS = fileURLToPath(
  new URL('../../fixture/statusline/hand-made-settings.json', import.meta.url),
);
const GREEN = '\u001b[32m';
const YELLOW = '\u001b[33m';
const RED = '\u001b[31m';
const RESET = '\u001b[0m';
const PRIVATE_FILE_MODE = 0o600;
const GROUP_WRITABLE_FILE_MODE = 0o664;
const PERMISSION_BITS = 0o777;
const HAND_OFF_PROMPT = 'hand off and start fresh';
const PTAH_STATUS_LINE_SETTING = {
  type: 'command',
  command: '~/.claude/ptah/statusline.sh',
  padding: 0,
};

let scratchDir;

function assertIncludes(output, expected) {
  assert.ok(
    output.includes(expected),
    `${JSON.stringify(output)} should include ${JSON.stringify(expected)}`,
  );
}

function runStatusLine(session) {
  const result = spawnSync(STATUS_LINE_SCRIPT, {
    input: JSON.stringify(session),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function sessionWithContext(contextTokens, workingDir = scratchDir) {
  return {
    model: { display_name: 'Opus' },
    workspace: { current_dir: workingDir },
    context_window: {
      total_input_tokens: contextTokens,
      current_usage: {
        input_tokens: 10,
        output_tokens: 500,
        cache_creation_input_tokens: 1000,
        cache_read_input_tokens: contextTokens - 1010,
      },
    },
  };
}

function findTool(toolName) {
  return spawnSync('bash', ['-c', `command -v ${toolName}`], {
    encoding: 'utf8',
  }).stdout.trim();
}

function makeGitCheckout(branchName) {
  const checkoutDir = mkdtempSync(join(scratchDir, 'checkout-'));
  spawnSync('git', [
    'init',
    '--quiet',
    '--initial-branch',
    branchName,
    checkoutDir,
  ]);
  return checkoutDir;
}

function makeHome() {
  return mkdtempSync(join(scratchDir, 'home-'));
}

function runInstall(homeDir) {
  return spawnSync(PTAH_COMMAND, ['statusline', 'install'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: homeDir },
  });
}

function settingsPathIn(homeDir) {
  return join(homeDir, '.claude', 'settings.json');
}

function writeSettings(homeDir, text) {
  mkdirSync(join(homeDir, '.claude'), { recursive: true });
  writeFileSync(settingsPathIn(homeDir), text);
}

function readSettings(homeDir) {
  return JSON.parse(readFileSync(settingsPathIn(homeDir), 'utf8'));
}

before(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'ptah-statusline-'));
});

after(() => {
  rmSync(scratchDir, { recursive: true, force: true });
});

describe('the status line', () => {
  it('shows the context in green under 100k', () => {
    const output = runStatusLine(sessionWithContext(99_999));
    assertIncludes(output, `${GREEN}ctx 99k`);
    assert.equal(output.includes(HAND_OFF_PROMPT), false);
  });

  it('turns yellow at 100k', () => {
    const output = runStatusLine(sessionWithContext(100_000));
    assertIncludes(output, `${YELLOW}ctx 100k`);
    assert.equal(output.includes(HAND_OFF_PROMPT), false);
  });

  it('stays yellow just under 150k', () => {
    const output = runStatusLine(sessionWithContext(149_999));
    assertIncludes(output, `${YELLOW}ctx 149k`);
    assert.equal(output.includes(HAND_OFF_PROMPT), false);
  });

  it('turns red at 150k and says to hand off', () => {
    const output = runStatusLine(sessionWithContext(150_000));
    assertIncludes(output, `${RED}ctx 150k`);
    assertIncludes(output, `${RED}— ${HAND_OFF_PROMPT}`);
  });

  it('reads the total input tokens while there is no current usage, as after /compact', () => {
    const session = sessionWithContext(0);
    session.context_window = {
      total_input_tokens: 123_456,
      current_usage: null,
    };
    assertIncludes(runStatusLine(session), `${YELLOW}ctx 123k`);
  });

  it('reads the total input tokens while the current usage is all zeros, as after /compact', () => {
    const session = sessionWithContext(0);
    session.context_window = {
      total_input_tokens: 123_456,
      current_usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
      },
    };
    assertIncludes(runStatusLine(session), `${YELLOW}ctx 123k`);
  });

  it('says the context size is unknown without jq, rather than showing a light session', () => {
    const toolsWithoutJq = mkdtempSync(join(scratchDir, 'tools-without-jq-'));
    for (const toolName of ['bash', 'cat', 'git']) {
      symlinkSync(findTool(toolName), join(toolsWithoutJq, toolName));
    }
    const result = spawnSync('bash', [STATUS_LINE_SCRIPT], {
      input: JSON.stringify(sessionWithContext(160_000)),
      encoding: 'utf8',
      env: { ...process.env, PATH: toolsWithoutJq },
    });
    assertIncludes(result.stdout, 'ctx ? (needs jq)');
    assert.equal(result.stdout.includes(HAND_OFF_PROMPT), false);
  });

  it('says the context size is unknown when the session cannot be read', () => {
    const result = spawnSync(STATUS_LINE_SCRIPT, {
      input: 'not json',
      encoding: 'utf8',
    });
    assertIncludes(result.stdout, `ctx ?${RESET}`);
    assert.equal(result.stdout.includes('needs jq'), false);
  });

  it('shows 0k before the first response', () => {
    const session = sessionWithContext(0);
    delete session.context_window;
    assertIncludes(runStatusLine(session), `${GREEN}ctx 0k`);
  });

  it('shows the model and the branch of the working directory', () => {
    const output = runStatusLine(
      sessionWithContext(5_000, makeGitCheckout('7-status-line')),
    );
    assert.match(output, /^Opus .*7-status-line .*ctx 5k/);
  });

  it('says there is no branch outside a git checkout', () => {
    assert.match(runStatusLine(sessionWithContext(5_000)), /no branch/);
  });
});

describe('ptah statusline install', () => {
  it('installs the script and registers it where there were no settings', () => {
    const homeDir = makeHome();
    const result = runInstall(homeDir);
    assert.equal(result.status, 0, result.stderr);
    const installedScript = join(homeDir, '.claude', 'ptah', 'statusline.sh');
    assert.deepEqual(
      readFileSync(installedScript),
      readFileSync(STATUS_LINE_SCRIPT),
    );
    assert.equal(statSync(installedScript).mode & 0o111, 0o111);
    assert.deepEqual(readSettings(homeDir), {
      statusLine: PTAH_STATUS_LINE_SETTING,
    });
  });

  it('replaces a hand-made status line, keeping every other setting in its place', () => {
    const homeDir = makeHome();
    writeSettings(homeDir, readFileSync(HAND_MADE_SETTINGS, 'utf8'));
    const result = runInstall(homeDir);
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /replaced the status line that ran ~\/\.claude\/statusline\.sh/,
    );
    const expected = JSON.parse(readFileSync(HAND_MADE_SETTINGS, 'utf8'));
    expected.statusLine = PTAH_STATUS_LINE_SETTING;
    assert.deepEqual(readSettings(homeDir), expected);
    assert.deepEqual(Object.keys(readSettings(homeDir)), Object.keys(expected));
  });

  it('changes nothing when run again', () => {
    const homeDir = makeHome();
    writeSettings(homeDir, readFileSync(HAND_MADE_SETTINGS, 'utf8'));
    runInstall(homeDir);
    const settingsAfterFirstRun = readFileSync(settingsPathIn(homeDir), 'utf8');
    const result = runInstall(homeDir);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /already installed: nothing changed/);
    assert.equal(
      readFileSync(settingsPathIn(homeDir), 'utf8'),
      settingsAfterFirstRun,
    );
  });

  it('puts the script back when it was edited, without rewriting the settings', () => {
    const homeDir = makeHome();
    runInstall(homeDir);
    const installedScript = join(homeDir, '.claude', 'ptah', 'statusline.sh');
    writeFileSync(installedScript, '#!/usr/bin/env bash\necho edited\n');
    const result = runInstall(homeDir);
    assert.match(result.stdout, /Installed the status line script/);
    assert.doesNotMatch(result.stdout, /Registered/);
    assert.deepEqual(
      readFileSync(installedScript),
      readFileSync(STATUS_LINE_SCRIPT),
    );
  });

  it('writes through a settings file that links into a dotfiles checkout', () => {
    const homeDir = makeHome();
    const dotfilesSettings = join(homeDir, 'dotfiles-settings.json');
    writeFileSync(dotfilesSettings, readFileSync(HAND_MADE_SETTINGS, 'utf8'));
    mkdirSync(join(homeDir, '.claude'));
    symlinkSync(dotfilesSettings, settingsPathIn(homeDir));
    runInstall(homeDir);
    assert.equal(lstatSync(settingsPathIn(homeDir)).isSymbolicLink(), true);
    assert.deepEqual(
      JSON.parse(readFileSync(dotfilesSettings, 'utf8')).statusLine,
      PTAH_STATUS_LINE_SETTING,
    );
  });

  for (const fileMode of [PRIVATE_FILE_MODE, GROUP_WRITABLE_FILE_MODE]) {
    it(`keeps the settings file's ${fileMode.toString(8)} permissions`, () => {
      const homeDir = makeHome();
      writeSettings(homeDir, readFileSync(HAND_MADE_SETTINGS, 'utf8'));
      chmodSync(settingsPathIn(homeDir), fileMode);
      runInstall(homeDir);
      assert.equal(
        statSync(settingsPathIn(homeDir)).mode & PERMISSION_BITS,
        fileMode,
      );
    });
  }

  it('keeps options the user added to its status line, and names no replacement', () => {
    const homeDir = makeHome();
    runInstall(homeDir);
    const settings = readSettings(homeDir);
    settings.statusLine.refreshInterval = 5;
    writeSettings(homeDir, JSON.stringify(settings));
    const result = runInstall(homeDir);
    assert.match(result.stdout, /already installed: nothing changed/);
    assert.equal(readSettings(homeDir).statusLine.refreshInterval, 5);
  });

  it('puts its own command back in an entry the user pointed elsewhere, keeping their padding', () => {
    const homeDir = makeHome();
    writeSettings(
      homeDir,
      JSON.stringify({
        statusLine: { type: 'command', command: '~/my-line.sh', padding: 2 },
      }),
    );
    const result = runInstall(homeDir);
    assert.match(
      result.stdout,
      /replaced the status line that ran ~\/my-line\.sh/,
    );
    assert.deepEqual(readSettings(homeDir).statusLine, {
      ...PTAH_STATUS_LINE_SETTING,
      padding: 2,
    });
  });

  it('fills in a status line entry that is null, naming no replacement', () => {
    const homeDir = makeHome();
    writeSettings(homeDir, JSON.stringify({ model: 'opus', statusLine: null }));
    const result = runInstall(homeDir);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /replaced/);
    assert.deepEqual(readSettings(homeDir), {
      model: 'opus',
      statusLine: PTAH_STATUS_LINE_SETTING,
    });
  });

  it('names an entry with no command by its settings', () => {
    const homeDir = makeHome();
    writeSettings(homeDir, JSON.stringify({ statusLine: { type: 'command' } }));
    const result = runInstall(homeDir);
    assert.match(
      result.stdout,
      /replaced the status line that ran \{"type":"command"\}/,
    );
  });

  it('leaves settings that are not valid JSON alone', () => {
    const homeDir = makeHome();
    const brokenSettings = '{ "model": "opus",';
    writeSettings(homeDir, brokenSettings);
    const result = runInstall(homeDir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not valid JSON, so it was left alone/);
    assert.equal(readFileSync(settingsPathIn(homeDir), 'utf8'), brokenSettings);
    assert.equal(
      existsSync(join(homeDir, '.claude', 'ptah', 'statusline.sh')),
      false,
    );
  });

  it('refuses a command other than install', () => {
    const result = spawnSync(PTAH_COMMAND, ['statusline', 'remove'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: makeHome() },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ptah statusline install/);
  });
});
