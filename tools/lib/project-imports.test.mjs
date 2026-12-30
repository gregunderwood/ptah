import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SHIPPED_PATHS = ['package.json', 'bin', 'tools', 'plugins'];
const PLAYWRIGHT_PACKAGES = [
  '@playwright/test',
  'playwright',
  'playwright-core',
];
const PLAYWRIGHT_COMMAND = 'node_modules/@playwright/test/cli.js';
const EXECUTABLE_FILE_MODE = 0o755;
const EXIT_USAGE = 2;
const EXIT_ON_SIGNAL = 42;
const WAITS_FOR_SIGNAL = `
  process.on('SIGTERM', () => process.exit(${EXIT_ON_SIGNAL}));
  setInterval(() => {}, 1000);
  console.log(process.pid);
`;

const TYPESCRIPT_CONFIG = `import { defineConfig } from '@playwright/test';
import { RECORDING_USE } from 'ptah/walkthrough/settings';
export default defineConfig({ testDir: '.', testMatch: '**/*.walk.ts', use: RECORDING_USE });
`;
const TYPESCRIPT_WALKTHROUGH = `import { caption, scene, walkthrough, type Target } from 'ptah/walkthrough';
export const notesList: Target = (page) => page.getByRole('list');
walkthrough({ name: 'typed-tour', title: 'A typed tour', startAt: '/', scenes: [scene('Open', 'It opens.', [caption('Hello.')])] });
`;

let scratchFolder;
let installedPtah;
let projectRoot;

// Installed as npm install -g leaves it: under a node_modules folder, with no @playwright/test in reach.
function installPtah() {
  const packageFolder = join(scratchFolder, 'prefix/lib/node_modules/ptah');
  for (const path of SHIPPED_PATHS) {
    cpSync(join(PACKAGE_ROOT, path), join(packageFolder, path), {
      recursive: true,
    });
  }
  linkPackage('playwright-core', packageFolder);
  return join(packageFolder, 'bin/ptah');
}

function linkPackage(packageName, folder) {
  const link = join(folder, 'node_modules', packageName);
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(PACKAGE_ROOT, 'node_modules', packageName), link);
}

function writeProject() {
  const folder = join(scratchFolder, 'notes app');
  cpSync(join(PACKAGE_ROOT, 'fixture'), folder, {
    recursive: true,
    filter: (path) => !path.includes('/fixture/dist'),
  });
  PLAYWRIGHT_PACKAGES.forEach((packageName) =>
    linkPackage(packageName, folder),
  );
  writeTypedWalkthrough(join(folder, 'typed-commonjs'), 'commonjs');
  writeTypedWalkthrough(join(folder, 'typed-esm'), 'module');
  commitNothing(folder);
  return folder;
}

// ptah walkthrough names its recordings by the checkout's commit.
function commitNothing(folder) {
  for (const gitArguments of [
    ['init', '--quiet'],
    [
      '-c',
      'user.name=Notes',
      '-c',
      'user.email=notes@example.com',
      'commit',
      '--quiet',
      '--allow-empty',
      '--message=start',
    ],
  ]) {
    const outcome = spawnSync('git', ['-C', folder, ...gitArguments], {
      encoding: 'utf8',
    });
    assert.equal(outcome.status, 0, outcome.stderr);
  }
}

function writeTypedWalkthrough(folder, moduleType) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'package.json'),
    JSON.stringify({ type: moduleType }),
  );
  writeFileSync(join(folder, 'playwright.config.ts'), TYPESCRIPT_CONFIG);
  writeFileSync(join(folder, 'typed-tour.walk.ts'), TYPESCRIPT_WALKTHROUGH);
}

function run(command, commandArguments, environment = {}) {
  return spawnSync(command, commandArguments, {
    cwd: projectRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_OPTIONS: '',
      PTAH_PROJECT_ROOT: projectRoot,
      ...environment,
    },
  });
}

function stopIfRunning(processId) {
  try {
    process.kill(processId, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

function listTests(config) {
  return ['node', PLAYWRIGHT_COMMAND, 'test', '--list', '--config', config];
}

function runWithPtah(...command) {
  return run(installedPtah, ['exec', '--', ...command]);
}

before(() => {
  scratchFolder = realpathSync(mkdtempSync(join(tmpdir(), 'ptah-imports-')));
  installedPtah = installPtah();
  projectRoot = writeProject();
});

after(() => rmSync(scratchFolder, { recursive: true, force: true }));

describe("ptah's modules in a project that does not install ptah", () => {
  const FIXTURE_CONFIG = 'walkthroughs/playwright.config.mjs';

  it('are out of reach of a plain run', () => {
    const [command, ...commandArguments] = listTests(FIXTURE_CONFIG);
    const outcome = run(command, commandArguments);
    assert.notEqual(outcome.status, 0);
    assert.match(
      outcome.stdout + outcome.stderr,
      /Cannot find package 'ptah' imported from/,
    );
  });

  it("are out of reach of the fixture too, inside ptah's own checkout", () => {
    const outcome = spawnSync(
      'node',
      ['--input-type=module', '-e', "await import('ptah/walkthrough')"],
      {
        cwd: join(PACKAGE_ROOT, 'fixture'),
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '' },
      },
    );
    assert.match(outcome.stderr, /ERR_MODULE_NOT_FOUND/);
  });

  for (const [kind, config, title] of [
    ['JavaScript modules', FIXTURE_CONFIG, 'Finding the notes'],
    [
      'TypeScript run as CommonJS',
      'typed-commonjs/playwright.config.ts',
      'A typed tour',
    ],
    [
      'TypeScript run as modules',
      'typed-esm/playwright.config.ts',
      'A typed tour',
    ],
  ]) {
    it(`load in ${kind}, sharing the project's Playwright`, () => {
      const outcome = runWithPtah(...listTests(config));
      assert.equal(outcome.status, 0, outcome.stdout + outcome.stderr);
      assert.ok(outcome.stdout.includes(title), outcome.stdout);
    });
  }

  for (const [moduleName, recordCommand] of [
    ['walkthrough', ['walkthrough', '--local', 'notes-tour']],
    ['lesson', ['lesson', '--local']],
  ]) {
    it(`load in the recorder ptah ${moduleName} runs`, () => {
      const evidence = join(projectRoot, 'recorder-ran.txt');
      rmSync(evidence, { force: true });
      writeFileSync(
        join(projectRoot, 'record.mjs'),
        `import { writeFileSync } from 'node:fs';
import { ${moduleName} } from 'ptah/${moduleName}';
writeFileSync('recorder-ran.txt', typeof ${moduleName});
process.exit(1);
`,
      );
      const configPath = join(projectRoot, 'ptah.config.json');
      const config = JSON.parse(readFileSync(configPath, 'utf8'));
      config.walkthroughs.record = 'node record.mjs';
      writeFileSync(configPath, JSON.stringify(config));
      const outcome = run(installedPtah, recordCommand, {
        FFMPEG: '/bin/true',
        FFPROBE: '/bin/true',
      });
      assert.ok(existsSync(evidence), outcome.stderr);
      assert.equal(readFileSync(evidence, 'utf8'), 'function');
    });
  }
});

describe('ptah exec', () => {
  it("keeps the caller's NODE_OPTIONS and the command's exit code", () => {
    const outcome = run(
      installedPtah,
      ['exec', '--', 'node', '-e', 'process.exit(globalThis.gc ? 7 : 1)'],
      { NODE_OPTIONS: '--expose-gc' },
    );
    assert.equal(outcome.status, 7, outcome.stderr);
  });

  it('passes a signal sent to ptah alone on to the command', async () => {
    const ptah = spawn(
      installedPtah,
      ['exec', '--', 'node', '-e', WAITS_FOR_SIGNAL],
      { cwd: projectRoot, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const [readyLine] = await once(ptah.stdout, 'data');
    const commandProcessId = Number(readyLine);
    try {
      ptah.kill('SIGTERM');
      const [exitCode] = await once(ptah, 'exit');
      assert.equal(exitCode, EXIT_ON_SIGNAL);
      assert.throws(() => process.kill(commandProcessId, 0), { code: 'ESRCH' });
    } finally {
      stopIfRunning(commandProcessId);
    }
  });

  it('names a command it cannot find or run, and nothing of its own source', () => {
    writeFileSync(join(projectRoot, 'notes.txt'), 'Sow the beans');
    for (const [command, exitCode, message] of [
      ['nosuchcommand', 127, 'ptah exec: nosuchcommand was not found\n'],
      [
        './notes.txt',
        126,
        'ptah exec: ./notes.txt is not a program that can be run\n',
      ],
    ]) {
      const outcome = run(installedPtah, ['exec', '--', command]);
      assert.equal(outcome.stderr, message);
      assert.equal(outcome.status, exitCode);
    }
  });

  it('says nothing of its own when the command is killed', () => {
    const outcome = run(installedPtah, [
      'exec',
      '--',
      'sh',
      '-c',
      'kill -9 $$',
    ]);
    assert.equal(outcome.signal, 'SIGKILL');
    assert.equal(outcome.stderr, '');
  });

  it('shows its usage with no command', () => {
    const outcome = run(installedPtah, ['exec', '--']);
    assert.equal(outcome.status, EXIT_USAGE);
    assert.match(outcome.stderr, /^Usage: ptah exec -- <command>/);
  });

  it('names the Node it needs on one without import hooks, and runs nothing', () => {
    const olderNodeFolder = join(scratchFolder, 'older-node');
    mkdirSync(olderNodeFolder);
    const olderNode = join(olderNodeFolder, 'node');
    writeFileSync(
      olderNode,
      '#!/usr/bin/env bash\n[[ "$1" != --version ]] || { echo v22.14.0; exit 0; }\nexit 1\n',
    );
    chmodSync(olderNode, EXECUTABLE_FILE_MODE);
    const outcome = run(installedPtah, ['exec', '--', 'echo', 'it ran'], {
      PATH: `${olderNodeFolder}${delimiter}${process.env.PATH}`,
    });
    assert.equal(outcome.status, 1);
    assert.equal(outcome.stdout, '');
    assert.match(
      outcome.stderr,
      /need Node 22\.15 or later, and this is v22\.14\.0/,
    );
  });
});
