import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  describeBoxAddressRefusals,
  describeProjectBoxRefusals,
  readBoxName,
  requireDevBox,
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
    assert.deepEqual(
      describeBoxAddressRefusals('http://bench-box:8080', BOXES),
      [],
    );
    assert.deepEqual(
      describeBoxAddressRefusals('https://bench-box', BOXES),
      [],
    );
    assert.deepEqual(
      describeBoxAddressRefusals('http://localhost:8610', BOXES),
      [],
    );
  });

  it('allows a dev box under .local, as mDNS names it', () => {
    assert.deepEqual(
      describeBoxAddressRefusals('http://bench-box.local:8080', BOXES),
      [],
    );
    assert.equal(readBoxName('http://Bench-Box.local:8080'), 'bench-box');
  });

  it('refuses what is not an address', () => {
    assert.deepEqual(describeBoxAddressRefusals('bench-box', BOXES), [
      'the box address is not an address. Give a dev box by name, such as http://bench-box.',
    ]);
  });

  it('refuses an address with a username or password in it', () => {
    assert.deepEqual(
      describeBoxAddressRefusals('http://user:secret@bench-box:8080', BOXES),
      [
        'the box address carries a username or password. Give the box by name alone.',
      ],
    );
  });

  it('refuses an address that is not http or https', () => {
    assert.deepEqual(describeBoxAddressRefusals('ssh://bench-box', BOXES), [
      'the box address is not a web address. Give one such as http://bench-box.',
    ]);
  });

  it('refuses a box given by number, which could be any box', () => {
    for (const address of [
      'http://127.0.0.1:8610',
      'http://2130706433:8610',
      'http://[::1]:8610',
    ]) {
      const [refusal] = describeBoxAddressRefusals(address, BOXES);
      assert.match(refusal, /gives the box by number, which could be any box/);
    }
  });

  it('refuses a production box named anywhere in the address', () => {
    assert.deepEqual(
      describeBoxAddressRefusals('http://production-box:8080', BOXES),
      [
        'production-box:8080 names production-box, a production box. A demo records only on a dev box: bench-box, localhost.',
      ],
    );
    const [refusal] = describeBoxAddressRefusals(
      'http://bench-box.barn.example:8080',
      BOXES,
    );
    assert.match(refusal, /names barn, a production box/);
  });

  it('refuses a box the adapter does not list', () => {
    assert.deepEqual(
      describeBoxAddressRefusals('http://other-box:8080', BOXES),
      [
        'other-box:8080 is not a dev box the adapter lists in demos.devBoxes: bench-box, localhost.',
      ],
    );
    const [refusal] = describeBoxAddressRefusals(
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
    assert.deepEqual(
      await describeProjectBoxRefusals('http://bench-box:8080', projectRoot),
      [],
    );
    const [refusal] = await describeProjectBoxRefusals(
      'http://production-box:8080',
      projectRoot,
    );
    assert.match(refusal, /a production box/);
  });

  it('refuses every box when the adapter has no demos section', async () => {
    writeProject({});
    assert.deepEqual(
      await describeProjectBoxRefusals('http://bench-box:8080', projectRoot),
      ['ptah.config has no demos section, so it lists no dev boxes.'],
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
});
