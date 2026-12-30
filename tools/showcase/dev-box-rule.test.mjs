import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  describeBoxAddressRefusal,
  describeProjectBoxRefusal,
  readBoxName,
  requireDevBox,
  requireDevBoxSync,
} from './dev-box-rule.mjs';

const BOXES = {
  devBoxes: ['bench-box', 'localhost'],
  productionBoxes: ['production-box', 'barn'],
};

const DEMOS_SECTION = {
  folder: 'demos',
  suffix: '.demo.mjs',
  record: 'npx playwright test --config demos/playwright.config.mjs',
  recordingsFolder: 'dist/demos',
  devBoxes: ['bench-box'],
};

function writeProject(config) {
  projectRoot = mkdtempSync(join(tmpdir(), 'ptah-dev-box-'));
  writeFileSync(
    join(projectRoot, 'ptah.config.json'),
    JSON.stringify({
      name: 'notes-app',
      evidenceKinds: ['terminal'],
      gate: { commands: ['npm test'] },
      media: { stackName: 'notes-pr-media', region: 'us-east-2' },
      ...config,
    }),
  );
  return projectRoot;
}

let projectRoot;

afterEach(() => {
  if (projectRoot) rmSync(projectRoot, { recursive: true, force: true });
  projectRoot = null;
});

describe('the box a demo may record on', () => {
  it('allows a dev box the adapter lists, with or without its port', () => {
    assert.equal(
      describeBoxAddressRefusal('http://bench-box:8080', BOXES),
      null,
    );
    assert.equal(describeBoxAddressRefusal('https://bench-box', BOXES), null);
    assert.equal(
      describeBoxAddressRefusal('http://localhost:8610', BOXES),
      null,
    );
  });

  it('allows a dev box under .local, as mDNS names it', () => {
    assert.equal(
      describeBoxAddressRefusal('http://bench-box.local:8080', BOXES),
      null,
    );
    assert.equal(readBoxName('http://Bench-Box.local:8080'), 'bench-box');
  });

  it('refuses what is not an address', () => {
    assert.equal(
      describeBoxAddressRefusal('bench-box', BOXES),
      'the box address is not an address. Give a dev box by name, such as http://bench-box.',
    );
  });

  it('refuses an address with a username or password in it', () => {
    assert.equal(
      describeBoxAddressRefusal('http://user:secret@bench-box:8080', BOXES),
      'the box address carries a username or password. Give the box by name alone.',
    );
  });

  it('refuses an address that is not http or https', () => {
    assert.equal(
      describeBoxAddressRefusal('ssh://bench-box', BOXES),
      'the box address is not a web address. Give one such as http://bench-box.',
    );
  });

  it('refuses a box given by number, which could be any box', () => {
    for (const address of [
      'http://127.0.0.1:8610',
      'http://2130706433:8610',
      'http://[::1]:8610',
    ]) {
      const refusal = describeBoxAddressRefusal(address, BOXES);
      assert.match(refusal, /gives the box by number, which could be any box/);
    }
  });

  it('refuses a production box named anywhere in the address', () => {
    assert.equal(
      describeBoxAddressRefusal('http://production-box:8080', BOXES),
      'production-box:8080 names production-box, a production box. A demo records only on a dev box: bench-box, localhost.',
    );
    const refusal = describeBoxAddressRefusal(
      'http://bench-box.barn.example:8080',
      BOXES,
    );
    assert.match(refusal, /names barn, a production box/);
  });

  it('refuses a box the adapter does not list', () => {
    assert.equal(
      describeBoxAddressRefusal('http://other-box:8080', BOXES),
      'other-box:8080 is not a dev box the adapter lists in demos.devBoxes: bench-box, localhost.',
    );
    const refusal = describeBoxAddressRefusal(
      'http://bench-box.example.com',
      BOXES,
    );
    assert.match(refusal, /is not a dev box the adapter lists/);
  });
});

describe('the box rule read from the adapter', () => {
  it('reads the dev boxes from demos and the production boxes from terminal.refusedHosts', async () => {
    writeProject({
      demos: DEMOS_SECTION,
      terminal: { refusedHosts: ['production-box'] },
    });
    assert.equal(
      await describeProjectBoxRefusal('http://bench-box:8080', projectRoot),
      null,
    );
    const refusal = await describeProjectBoxRefusal(
      'http://production-box:8080',
      projectRoot,
    );
    assert.match(refusal, /a production box/);
  });

  it('refuses every box when the adapter has no demos section', async () => {
    writeProject({});
    assert.equal(
      await describeProjectBoxRefusal('http://bench-box:8080', projectRoot),
      'ptah.config has no demos section, so it lists no dev boxes.',
    );
  });

  it('throws before a demo config can open a browser on a refused box', async () => {
    writeProject({ demos: DEMOS_SECTION });
    assert.equal(
      await requireDevBox('http://bench-box:8080', projectRoot),
      'http://bench-box:8080',
    );
    await assert.rejects(
      requireDevBox('http://other-box:8080', projectRoot),
      /^Error: refusing to record: other-box:8080 is not a dev box/,
    );
  });

  it('refuses without waiting, for a config that cannot await', () => {
    writeProject({
      demos: DEMOS_SECTION,
      terminal: { refusedHosts: ['production-box'] },
    });
    assert.equal(
      requireDevBoxSync('http://bench-box:8080', projectRoot),
      'http://bench-box:8080',
    );
    assert.throws(
      () => requireDevBoxSync('http://production-box:8080', projectRoot),
      /^Error: refusing to record: production-box:8080 names production-box, a production box/,
    );
  });
});

const PTAH_ROOT = fileURLToPath(new URL('../..', import.meta.url));

// Copied under a node_modules folder, as npm install -g does, since Playwright loads a package there as it is and rewrites any other file.
function installPackagesGlobally() {
  const globalPackages = join(projectRoot, 'global/node_modules');
  const installedPtah = join(globalPackages, 'ptah');
  mkdirSync(join(globalPackages, '@playwright'), { recursive: true });
  for (const folder of ['tools', 'plugins']) {
    cpSync(join(PTAH_ROOT, folder), join(installedPtah, folder), {
      recursive: true,
    });
  }
  copyFileSync(
    join(PTAH_ROOT, 'package.json'),
    join(installedPtah, 'package.json'),
  );
  symlinkSync(
    join(PTAH_ROOT, 'node_modules/@playwright/test'),
    join(globalPackages, '@playwright/test'),
  );
  return globalPackages;
}

describe('a Playwright config loaded as CommonJS', () => {
  function listDemosOn(boxAddress) {
    writeProject({ demos: DEMOS_SECTION });
    writeFileSync(join(projectRoot, 'package.json'), '{"name":"notes-app"}');
    writeFileSync(
      join(projectRoot, 'playwright.demo.config.ts'),
      `import { defineConfig } from '@playwright/test';
import { requireDevBoxSync } from 'ptah/showcase/dev-box-rule.mjs';

export default defineConfig({
  testMatch: '**/*.demo.ts',
  use: { baseURL: requireDevBoxSync(process.env.PTAH_BOX_URL, __dirname) },
});
`,
    );
    writeFileSync(
      join(projectRoot, 'notes.demo.ts'),
      "import { test } from '@playwright/test';\ntest('adds a note', () => {});\n",
    );
    return spawnSync(
      'node',
      [
        join(PTAH_ROOT, 'node_modules/@playwright/test/cli.js'),
        'test',
        '--list',
        '--config',
        'playwright.demo.config.ts',
      ],
      {
        cwd: projectRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          NODE_PATH: installPackagesGlobally(),
          PTAH_BOX_URL: boxAddress,
        },
      },
    );
  }

  it('lists its demos on a dev box', () => {
    const run = listDemosOn('http://bench-box:8080');
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /adds a note/);
  });

  it('is refused on any other box, with one ptah call', () => {
    const run = listDemosOn('http://other-box:8080');
    assert.equal(run.status, 1);
    assert.match(
      run.stdout + run.stderr,
      /refusing to record: other-box:8080 is not a dev box the adapter lists/,
    );
  });
});

describe('the types of the box rule', () => {
  function typecheck(source) {
    writeProject({});
    mkdirSync(join(projectRoot, 'node_modules'));
    symlinkSync(PTAH_ROOT, join(projectRoot, 'node_modules/ptah'));
    writeFileSync(join(projectRoot, 'package.json'), '{"name":"notes-app"}');
    writeFileSync(
      join(projectRoot, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
        files: ['demo-box.ts'],
      }),
    );
    writeFileSync(join(projectRoot, 'demo-box.ts'), source);
    return spawnSync(
      'node',
      [join(PTAH_ROOT, 'node_modules/typescript/bin/tsc'), '-p', projectRoot],
      { encoding: 'utf8' },
    );
  }

  it('typechecks the import in a strict CommonJS project', () => {
    const run = typecheck(
      `import { requireDevBox, requireDevBoxSync } from 'ptah/showcase/dev-box-rule.mjs';
declare const givenAddress: string | undefined;
export const boxAddress: string = requireDevBoxSync(givenAddress);
export const awaited: Promise<string> = requireDevBox(givenAddress);
`,
    );
    assert.equal(run.status, 0, run.stdout);
  });

  it('refuses a box given as anything but text', () => {
    const run = typecheck(
      `import { requireDevBoxSync } from 'ptah/showcase/dev-box-rule.mjs';
requireDevBoxSync(8080);
`,
    );
    assert.notEqual(run.status, 0);
    assert.match(run.stdout, /'number' is not assignable to .*'string/);
  });
});
