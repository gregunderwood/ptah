import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_APP_NAME,
  applyDefaults,
  resolveDemoFilesFolder,
  describeShellVariables,
  findApp,
  findConfigFile,
  listAppNames,
  listRemoteDevBoxes,
  loadProjectConfig,
  loadProjectConfigSync,
  resolveDemoPrefix,
  resolveMediaPrefix,
  validateProjectConfig,
} from './project-config.mjs';

const MINIMAL_CONFIG = {
  name: 'notes-app',
  evidenceKinds: ['terminal'],
  gate: { commands: ['npm test'] },
  media: { stackName: 'notes-pr-media', region: 'us-east-2' },
};

const EVERY_KEY_CONFIG = {
  name: 'notes-app',
  repository: 'notes-app',
  evidenceKinds: [
    'screenshots',
    'api-examples',
    'walkthrough',
    'scenario-comparison',
  ],
  gate: { commands: ['npm test'], checkName: 'gate' },
  codeMap: [{ area: 'pages', paths: ['src/pages/'] }],
  safety: { doc: 'docs/Safety.md', triggers: ['src/rules/'] },
  app: {
    start: 'npm start',
    stop: 'npm run stop',
    ports: {
      screenshots: { server: 8001, web: 8000 },
      apiExamples: { server: 8011, web: 8010 },
    },
    readyPath: '/',
    apiReadyPath: '/api/health',
    apiPrefix: '/api',
    curlBaseUrl: 'http://notes.local',
  },
  routes: {
    pages: ['notes'],
    apiRoutes: [{ method: 'GET', path: '/api/notes' }],
    fromSources: {
      pageFiles: [{ file: 'src/routes.ts', prefix: '' }],
      controllerFolder: 'src/api',
      controllerSuffix: '.controller.ts',
      apiPrefix: '/api',
    },
    discover: 'node tools/routes.mjs',
  },
  walkthroughs: {
    folder: 'e2e/walkthroughs',
    suffix: '.walk.ts',
    record: 'npx playwright test',
    recordingsFolder: 'dist/walkthroughs',
  },
  demos: {
    folder: 'e2e/demos',
    suffix: '.demo.ts',
    record: 'npx playwright test --config e2e/playwright.demo.config.ts',
    recordingsFolder: 'dist/demos',
    devBoxes: ['bench-box'],
    filesFolder: 'showcase/demos',
  },
  video: { record: 'npx playwright test', videosFolder: 'dist/videos' },
  redGreen: {
    projectMarker: 'package.json',
    projectFolders: ['apps/'],
    sharedPaths: ['libs/'],
  },
  scenarios: {
    folder: 'scenarios',
    suffix: '.json',
    capture: 'tools/scenarios.sh',
    runCommand: 'tools/scenario.sh',
    safetySet: ['cold-start'],
    safetySetTriggers: ['src/rules/'],
  },
  terminal: { refusedHosts: ['production-box'] },
  doctor: { allowedCopies: ['tools/lib/console.sh'] },
  evidenceDependencies: { screenshots: ['src/'] },
  media: {
    stackName: 'notes-pr-media',
    region: 'us-east-2',
    profile: 'media',
    prefix: 'pr',
    demoPrefix: 'videos',
    retentionDays: 90,
  },
  narration: {
    provider: 'auto',
    polly: { voiceId: 'Ruth', engine: 'neural', region: 'us-east-1' },
  },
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

  it('refuses a misspelt key inside a section, so a typo never moves the media', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        media: { ...MINIMAL_CONFIG.media, prefx: 'pr' },
      }),
      ['media has a key it does not take: prefx'],
    );
  });

  it('refuses a misspelt key at any depth, naming where it is', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        evidenceKinds: ['screenshots'],
        app: {
          start: 'npm start',
          strat: 'npm start',
          ports: { screenshots: { server: 8001, web: 8000, wbe: 8002 } },
        },
        routes: {
          apiRoutes: [{ method: 'GET', path: '/api/notes', pth: '/x' }],
          fromSources: { pageFiles: [{ file: 'routes.ts', prefx: 'admin' }] },
        },
        codeMap: [{ area: 'pages', path: ['src/'] }],
        evidenceDependencies: { screenshot: ['src/'] },
        narration: { voice: 'Ruth' },
      }),
      [
        'codeMap[0] has a key it does not take: path',
        'app has a key it does not take: strat',
        'app.ports.screenshots has a key it does not take: wbe',
        'routes.apiRoutes[0] has a key it does not take: pth',
        'routes.fromSources.pageFiles[0] has a key it does not take: prefx',
        'evidenceDependencies has a key it does not take: screenshot',
        'narration has a key it does not take: voice',
      ],
    );
  });

  it('takes every key the README documents', () => {
    assert.deepEqual(validateProjectConfig(EVERY_KEY_CONFIG), []);
  });

  it('points a Polly setting left directly under narration to narration.polly', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        narration: { voiceId: 'Ruth' },
      }),
      [
        'narration has a key it does not take: voiceId',
        'narration.voiceId now goes under narration.polly',
      ],
    );
  });

  it('refuses a narration provider it does not know, and a Polly setting it does not take', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        narration: { provider: 'elevenlabs', polly: { voice: 'Ruth' } },
      }),
      [
        'narration.polly has a key it does not take: voice',
        'narration.provider: "elevenlabs" is not one of polly, chatterbox, auto',
      ],
    );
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

  it('needs every part of the demos section, and the dev boxes by name', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        demos: { folder: 'e2e/demos', suffix: '.demo.ts' },
      }),
      [
        'demos.record is missing',
        'demos.recordingsFolder is missing',
        'demos.devBoxes must list the dev boxes a demo may record on, by name',
      ],
    );
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        demos: { ...EVERY_KEY_CONFIG.demos, devBoxes: [] },
      }),
      ['demos.devBoxes must list the dev boxes a demo may record on, by name'],
    );
  });

  it('lists dev boxes for typed sessions without recording any demo script', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        demos: { devBoxes: ['bench-box'] },
        terminal: { refusedHosts: ['production-box'] },
      }),
      [],
    );
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        demos: { devBoxes: ['production-box'] },
        terminal: { refusedHosts: ['production-box'] },
      }),
      [
        'demos.devBoxes: production-box is also in terminal.refusedHosts, so it is a production box',
      ],
    );
  });

  it('lists no dev box when the adapter has no demos section', () => {
    assert.deepEqual(listRemoteDevBoxes({ demos: null }), []);
  });

  it('leaves loopback names out of the dev boxes a terminal recording keeps local', () => {
    assert.deepEqual(
      listRemoteDevBoxes({
        demos: {
          devBoxes: ['localhost', 'LocalHost', 'ip6-localhost', 'bench-box'],
        },
      }),
      ['bench-box'],
    );
  });

  it('refuses a dev box given by number, under .local, or one the adapter also calls production', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        demos: {
          ...EVERY_KEY_CONFIG.demos,
          devBoxes: [
            '192.168.1.50',
            '1234',
            '127.1',
            'bench-box.local',
            'Production-Box',
          ],
        },
        terminal: { refusedHosts: ['production-box'] },
      }),
      [
        'demos.devBoxes: 192.168.1.50 is a number; name the box instead',
        'demos.devBoxes: 1234 is a number; name the box instead',
        'demos.devBoxes: 127.1 is a number; name the box instead',
        'demos.devBoxes: bench-box.local ends in .local; list the box without it, which an address may still carry',
        'demos.devBoxes: Production-Box is also in terminal.refusedHosts, so it is a production box',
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

  it('takes a demos section that only names where demo files are, for a project that joins demos but records none on a box', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        demos: { filesFolder: 'showcase/demos' },
      }),
      [],
    );
    assert.deepEqual(
      validateProjectConfig({ ...MINIMAL_CONFIG, demos: { filesFolder: '' } }),
      ['demos.filesFolder must name the folder that holds the demo files'],
    );
  });

  it('takes the command that plays one scenario, and refuses an empty one', () => {
    const withRunCommand = (runCommand) =>
      validateProjectConfig({
        ...EVERY_KEY_CONFIG,
        scenarios: { ...EVERY_KEY_CONFIG.scenarios, runCommand },
      });
    assert.deepEqual(withRunCommand(undefined), []);
    assert.deepEqual(withRunCommand('tools/scenario.sh'), []);
    assert.deepEqual(withRunCommand(''), [
      'scenarios.runCommand must be the command that plays one scenario, such as tools/scenario.sh',
    ]);
  });

  it('refuses an allowed copy that names no path', () => {
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        doctor: { allowedCopies: [''] },
      }),
      ['doctor.allowedCopies must be a list of strings'],
    );
  });
});

describe('the demo prefix', () => {
  const validateMedia = (media) =>
    validateProjectConfig({
      ...MINIMAL_CONFIG,
      media: { ...MINIMAL_CONFIG.media, ...media },
    });

  it('must not share its top folder with the PR media, which expire', () => {
    const [problem] = validateMedia({ demoPrefix: 'pr/{repository}/demo' });
    assert.match(problem, /media\.demoPrefix must not be under pr\//);
    assert.match(
      validateMedia({ prefix: 'demo/media' })[0],
      /media\.demoPrefix must not be under demo\//,
    );
    assert.deepEqual(validateMedia({ demoPrefix: 'videos' }), []);
  });

  it('must not share it once the repository’s name is filled in, wherever that name comes from', () => {
    const config = {
      ...MINIMAL_CONFIG,
      media: { ...MINIMAL_CONFIG.media, demoPrefix: '{repository}/demo' },
    };
    const { repository, ...configWithoutRepository } = config;

    assert.deepEqual(validateProjectConfig(config, 'notes-app'), []);
    for (const problems of [
      validateProjectConfig({ ...config, repository: 'pr' }),
      validateProjectConfig(configWithoutRepository, 'pr'),
    ]) {
      assert.match(problems[0], /media\.demoPrefix must not be under pr\//);
    }
  });

  it('is checked with the name of the folder when the config names no repository', () => {
    projectRoot = mkdtempSync(join(tmpdir(), 'ptah-config-'));
    const folderNamedPr = join(projectRoot, 'pr');
    mkdirSync(folderNamedPr);
    writeFileSync(
      join(folderNamedPr, 'ptah.config.json'),
      JSON.stringify({
        ...MINIMAL_CONFIG,
        media: { ...MINIMAL_CONFIG.media, demoPrefix: '{repository}/demo' },
      }),
    );
    assert.throws(
      () => loadProjectConfigSync(folderNamedPr),
      /media\.demoPrefix must not be under pr\//,
    );
  });

  it('must be a folder', () => {
    assert.deepEqual(validateMedia({ demoPrefix: '' }), [
      'media.demoPrefix must be a folder such as demo/{repository}',
    ]);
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

  it('gives demos a folder of their own beside the PR media, named for the repository', () => {
    assert.equal(
      resolveDemoPrefix(applyDefaults(MINIMAL_CONFIG, PROJECT)),
      'demo/notes-app',
    );
    assert.equal(
      resolveDemoPrefix(applyDefaults(EVERY_KEY_CONFIG, PROJECT)),
      'videos',
    );
  });

  it('defaults the gate check, the narration voice in the media region, and the red-green marker', () => {
    const config = applyDefaults(MINIMAL_CONFIG, PROJECT);
    assert.equal(config.gate.checkName, 'gate');
    assert.deepEqual(config.narration, {
      provider: 'polly',
      isProviderNamed: false,
      polly: { voiceId: 'Ruth', engine: 'neural', region: 'us-east-2' },
    });
    assert.equal(config.redGreen.projectMarker, 'package.json');
    assert.deepEqual(config.terminal.refusedHosts, []);
    assert.deepEqual(config.doctor.allowedCopies, []);
    assert.equal(config.demos, null);
    assert.equal(findApp(config).apiReadyPath, '/');
  });

  it('finds demo files in demos.filesFolder, else beside the demo scripts, else in demos', () => {
    const withDemos = (demos) =>
      resolveDemoFilesFolder(
        applyDefaults({ ...MINIMAL_CONFIG, demos }, PROJECT),
      );
    assert.equal(
      withDemos({ filesFolder: 'showcase/demos' }),
      'showcase/demos',
    );
    assert.equal(withDemos(EVERY_KEY_CONFIG.demos), 'showcase/demos');
    assert.equal(
      withDemos({ ...EVERY_KEY_CONFIG.demos, filesFolder: undefined }),
      'e2e/demos',
    );
    assert.equal(
      resolveDemoFilesFolder(applyDefaults(MINIMAL_CONFIG, PROJECT)),
      'demos',
    );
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
    assert.match(shellVariables, /^PTAH_MEDIA_DEMO_PREFIX='demo\/notes-app'$/m);
  });

  it('gives the shell the demos section, and leaves it empty when there is none', () => {
    const withDemos = describeShellVariables(
      applyDefaults(EVERY_KEY_CONFIG, PROJECT),
    );
    assert.match(withDemos, /^PTAH_DEMOS_FOLDER='e2e\/demos'$/m);
    assert.match(withDemos, /^PTAH_DEMOS_SUFFIX='\.demo\.ts'$/m);
    assert.match(
      withDemos,
      /^PTAH_DEMOS_RECORD='npx playwright test --config e2e\/playwright\.demo\.config\.ts'$/m,
    );
    assert.match(withDemos, /^PTAH_DEMOS_RECORDINGS_FOLDER='dist\/demos'$/m);
    const withoutDemos = describeShellVariables(
      applyDefaults(MINIMAL_CONFIG, PROJECT),
    );
    assert.match(withoutDemos, /^PTAH_DEMOS_RECORD=''$/m);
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

  it('reads either file without waiting', () => {
    const jsonRoot = writeProject(
      'ptah.config.json',
      JSON.stringify(MINIMAL_CONFIG),
    );
    assert.equal(loadProjectConfigSync(jsonRoot).media.retentionDays, 180);
    rmSync(jsonRoot, { recursive: true });
    const moduleRoot = writeProject(
      'ptah.config.mjs',
      `export default ${JSON.stringify(MINIMAL_CONFIG)};`,
    );
    assert.equal(loadProjectConfigSync(moduleRoot).name, 'notes-app');
  });

  it('says when a module config cannot be loaded without waiting', () => {
    const root = writeProject(
      'ptah.config.mjs',
      `export default await Promise.resolve(${JSON.stringify(MINIMAL_CONFIG)});`,
    );
    assert.throws(
      () => loadProjectConfigSync(root),
      /^Error: cannot load .*ptah\.config\.mjs without waiting for it: /,
    );
  });

  it('names every problem in an invalid config without waiting', () => {
    const root = writeProject(
      'ptah.config.json',
      JSON.stringify({ name: 'Notes' }),
    );
    assert.throws(
      () => loadProjectConfigSync(root),
      /ptah\.config\.json is not a valid ptah config:\n- name must be the project name in kebab-case/,
    );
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

describe('a project with more than one app', () => {
  const TWO_APP_CONFIG = {
    ...MINIMAL_CONFIG,
    evidenceKinds: ['screenshots', 'walkthrough'],
    apps: {
      notes: {
        start: 'npm start',
        ports: { screenshots: { server: 8001, web: 8000 } },
        routes: { pages: ['notes'] },
        evidenceDependencies: { screenshots: ['src/notes/'] },
      },
      admin: {
        start: 'npm run admin',
        stop: 'npm run admin:stop',
        ports: { screenshots: { server: 8101, web: 8100 } },
        readyPath: '/people',
        routes: { pages: ['people', 'audit'] },
        walkthroughs: {
          folder: 'admin/walkthroughs',
          suffix: '.walk.mjs',
          record: 'npm run admin-walkthroughs --',
          recordingsFolder: 'dist/admin-walkthroughs',
        },
        evidenceDependencies: {
          screenshots: ['admin/'],
          walkthrough: ['admin/'],
        },
      },
    },
  };

  it('takes named apps, each with its own start, ports, routes, walkthroughs and evidence dependencies', () => {
    assert.deepEqual(validateProjectConfig(TWO_APP_CONFIG), []);
  });

  it('fills in each app’s defaults, and makes the first app the default', () => {
    const config = applyDefaults(TWO_APP_CONFIG, PROJECT);
    assert.equal(config.defaultApp, 'notes');
    assert.deepEqual(Object.keys(config.apps), ['notes', 'admin']);
    assert.equal(config.apps.admin.apiReadyPath, '/people');
    assert.equal(config.apps.notes.walkthroughs, null);
    assert.deepEqual(config.apps.notes.routes.apiRoutes, []);
    assert.deepEqual(config.apps.admin.evidenceDependencies.walkthrough, [
      'admin/',
    ]);
    assert.equal(config.app, undefined);
  });

  it('reads a config with one unnamed app as a project whose only app is the default', () => {
    const config = applyDefaults(EVERY_KEY_CONFIG, PROJECT);
    assert.equal(config.defaultApp, DEFAULT_APP_NAME);
    assert.deepEqual(listAppNames(config), [DEFAULT_APP_NAME]);
    const app = findApp(config);
    assert.equal(app.start, 'npm start');
    assert.deepEqual(app.routes.pages, ['notes']);
    assert.equal(app.walkthroughs.folder, 'e2e/walkthroughs');
    assert.deepEqual(config.evidenceDependencies, { screenshots: ['src/'] });
  });

  it('finds an app by name, the default when none is given, and refuses one the config lacks', () => {
    const config = applyDefaults(TWO_APP_CONFIG, PROJECT);
    assert.equal(findApp(config).name, 'notes');
    assert.equal(findApp(config, 'admin').stop, 'npm run admin:stop');
    assert.throws(
      () => findApp(config, 'reports'),
      /notes-app has no app "reports"; its ptah config names notes, admin/,
    );
  });

  it('gives the shell the named app’s start command, ports and walkthroughs', () => {
    const config = applyDefaults(TWO_APP_CONFIG, PROJECT);
    const adminVariables = describeShellVariables(config, 'admin');
    assert.match(adminVariables, /^PTAH_APP_NAME='admin'$/m);
    assert.match(adminVariables, /^PTAH_APP_NAMES='notes admin'$/m);
    assert.match(adminVariables, /^PTAH_APP_START='npm run admin'$/m);
    assert.match(adminVariables, /^PTAH_SCREENSHOTS_WEB_PORT='8100'$/m);
    assert.match(
      adminVariables,
      /^PTAH_WALKTHROUGHS_FOLDER='admin\/walkthroughs'$/m,
    );
    const defaultVariables = describeShellVariables(config);
    assert.match(defaultVariables, /^PTAH_APP_NAME='notes'$/m);
    assert.match(defaultVariables, /^PTAH_WALKTHROUGHS_FOLDER=''$/m);
  });

  it('refuses a misspelt key inside a named app, naming the app', () => {
    const config = structuredClone(TWO_APP_CONFIG);
    config.apps.admin.strat = 'npm run admin';
    config.apps.admin.ports.screenshots.wbe = 8100;
    config.apps.admin.evidenceDependencies.terminal = ['admin/'];
    assert.deepEqual(validateProjectConfig(config), [
      'apps.admin has a key it does not take: strat',
      'apps.admin.ports.screenshots has a key it does not take: wbe',
      'apps.admin.evidenceDependencies has a key it does not take: terminal',
    ]);
  });

  it('refuses the single-app sections beside apps, and an app name that is not kebab-case', () => {
    const problems = validateProjectConfig({
      ...TWO_APP_CONFIG,
      routes: { pages: ['notes'] },
      apps: { ...TWO_APP_CONFIG.apps, 'Admin Two': {} },
    });
    assert.deepEqual(problems, [
      'routes goes inside each app under apps, since apps is set',
      'apps: Admin Two must be named in kebab-case, such as web',
    ]);
  });

  it('checks each app for what it gives, and needs some app to capture each kind', () => {
    const problems = validateProjectConfig({
      ...MINIMAL_CONFIG,
      evidenceKinds: ['screenshots', 'walkthrough'],
      apps: {
        notes: { start: 'npm start' },
        admin: {
          routes: { pages: ['people'] },
          walkthroughs: { folder: 'admin/walkthroughs' },
        },
      },
    });
    assert.deepEqual(problems, [
      'apps.notes.ports.screenshots must give the server and web ports',
      'apps.admin.walkthroughs.suffix is missing',
      'apps.admin.walkthroughs.record is missing',
      'apps.admin.walkthroughs.recordingsFolder is missing',
    ]);
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        evidenceKinds: ['screenshots', 'walkthrough'],
        apps: { notes: { routes: { pages: ['notes'] } } },
      }),
      [
        'screenshots is in evidenceKinds, so an app under apps needs a start command',
        'walkthrough is in evidenceKinds, so an app under apps needs a walkthroughs section',
      ],
    );
  });
});
