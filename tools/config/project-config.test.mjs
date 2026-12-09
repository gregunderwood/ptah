import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyDefaults,
  describeShellVariables,
  findConfigFile,
  loadProjectConfig,
  resolveMediaPrefix,
  validateProjectConfig,
} from './project-config.mjs';

const MINIMAL_CONFIG = {
  name: 'notes-app',
  evidenceKinds: ['terminal'],
  gate: { commands: ['npm test'] },
  media: { stackName: 'notes-pr-media', region: 'us-east-2' },
};

const PROJECT = { projectRoot: '/work/notes-app', repositoryName: 'notes-app' };

let projectRoot;

function writeProject(fileName, content) {
  projectRoot = mkdtempSync(join(tmpdir(), 'ptah-config-'));
  writeFileSync(join(projectRoot, fileName), content);
  return projectRoot;
}

afterEach(() => {
  if (projectRoot) rmSync(projectRoot, { recursive: true, force: true });
  projectRoot = null;
});

describe('validating a project config', () => {
  it('accepts the smallest config: a name, the kinds, the gate and the media stack', () => {
    assert.deepEqual(validateProjectConfig(MINIMAL_CONFIG), []);
  });

  it('names every missing part of an empty config', () => {
    const problems = validateProjectConfig({});
    assert.ok(problems.some((problem) => problem.startsWith('name ')));
    assert.ok(problems.some((problem) => problem.startsWith('evidenceKinds ')));
    assert.ok(problems.some((problem) => problem.startsWith('gate.commands ')));
    assert.ok(problems.some((problem) => problem.startsWith('media ')));
  });

  it('refuses a kind the tools do not know', () => {
    assert.deepEqual(
      validateProjectConfig({ ...MINIMAL_CONFIG, evidenceKinds: ['podcast'] }),
      [
        'evidenceKinds: "podcast" is not one of screenshots, walkthrough, api-examples, red-green, event-timeline, scenario-comparison, safety, terminal',
      ],
    );
  });

  it('refuses a key it does not take, so a misspelt section is never ignored', () => {
    assert.deepEqual(validateProjectConfig({ ...MINIMAL_CONFIG, medai: {} }), [
      'the config has a key it does not take: medai',
    ]);
  });

  it('needs the app and its ports when screenshots or API examples are captured', () => {
    const problems = validateProjectConfig({
      ...MINIMAL_CONFIG,
      evidenceKinds: ['screenshots', 'api-examples'],
    });
    assert.deepEqual(problems, [
      'app.start must say how to start the app, since screenshots and api-examples need it',
    ]);
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        evidenceKinds: ['screenshots'],
        app: { start: 'npm start', ports: { screenshots: { server: 8001 } } },
      }),
      ['app.ports.screenshots.web must be a port number'],
    );
  });

  it('needs the walkthroughs section when walkthroughs are captured', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        evidenceKinds: ['walkthrough'],
        walkthroughs: { folder: 'e2e/walkthroughs', suffix: '.walk.ts' },
      }),
      [
        'walkthroughs.record is missing',
        'walkthroughs.recordingsFolder is missing',
      ],
    );
  });

  it('refuses an API route with no method', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        routes: { apiRoutes: [{ path: '/api/notes' }] },
      }),
      ['routes.apiRoutes: {"path":"/api/notes"} needs a method and a path'],
    );
  });
});

describe('filling in the defaults', () => {
  it('puts the repository name in the media prefix, so PR numbers from two repos never share a folder', () => {
    const config = applyDefaults(MINIMAL_CONFIG, PROJECT);
    assert.equal(resolveMediaPrefix(config), 'pr/notes-app');
  });

  it('keeps a prefix the project sets, so its existing media URLs keep working', () => {
    const config = applyDefaults(
      { ...MINIMAL_CONFIG, media: { ...MINIMAL_CONFIG.media, prefix: 'pr' } },
      PROJECT,
    );
    assert.equal(resolveMediaPrefix(config), 'pr');
  });

  it('defaults the gate check, the narration voice in the media region, and the red-green marker', () => {
    const config = applyDefaults(MINIMAL_CONFIG, PROJECT);
    assert.equal(config.gate.checkName, 'gate');
    assert.deepEqual(config.narration, {
      voiceId: 'Ruth',
      engine: 'neural',
      region: 'us-east-2',
    });
    assert.equal(config.redGreen.projectMarker, 'package.json');
    assert.deepEqual(config.terminal.refusedHosts, []);
    assert.equal(config.app.apiReadyPath, '/');
  });
});

describe('the config as shell variables', () => {
  it('quotes each value so a command with spaces and quotes survives eval', () => {
    const config = applyDefaults(
      {
        ...MINIMAL_CONFIG,
        app: { start: "npm run serve -- --name 'notes'" },
      },
      PROJECT,
    );
    const shellVariables = describeShellVariables(config);
    assert.match(
      shellVariables,
      /^PTAH_APP_START='npm run serve -- --name '\\''notes'\\'''$/m,
    );
    assert.match(shellVariables, /^PTAH_MEDIA_PREFIX='pr\/notes-app'$/m);
  });
});

describe('loading the config from the project', () => {
  it('reads ptah.config.json and fills in the defaults', async () => {
    const root = writeProject(
      'ptah.config.json',
      JSON.stringify(MINIMAL_CONFIG),
    );
    const config = await loadProjectConfig(root);
    assert.equal(config.name, 'notes-app');
    assert.equal(config.projectRoot, root);
    assert.equal(config.media.retentionDays, 180);
  });

  it('reads a ptah.config.mjs default export', async () => {
    const root = writeProject(
      'ptah.config.mjs',
      `export default ${JSON.stringify({ ...MINIMAL_CONFIG, repository: 'notes' })};`,
    );
    const config = await loadProjectConfig(root);
    assert.equal(resolveMediaPrefix(config), 'pr/notes');
  });

  it('names the file and every problem in an invalid config', async () => {
    const root = writeProject(
      'ptah.config.json',
      JSON.stringify({ name: 'Notes' }),
    );
    await assert.rejects(
      loadProjectConfig(root),
      /ptah\.config\.json is not a valid ptah config:\n- name must be the project name in kebab-case/,
    );
  });

  it('says how to start when the project has no config', () => {
    projectRoot = mkdtempSync(join(tmpdir(), 'ptah-config-'));
    assert.throws(
      () => findConfigFile(projectRoot),
      /has no ptah\.config\.json or ptah\.config\.mjs/,
    );
  });
});
