import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isGivenByNumber, normalizeHostname } from './given-by-number.mjs';
import { findProjectRoot, findRepositoryName } from './project-root.mjs';
import { KINDS_TAKING_AN_APP } from '../showcase/showcase-plan.mjs';
import {
  POLLY_VOICE,
  pollyProvider,
} from '../showcase/voices/polly-provider.mjs';
import {
  DEFAULT_PROVIDER,
  listProviderChoices,
  listProviderSettingKeys,
} from '../showcase/voices/voice-providers.mjs';

export const CONFIG_FILE_NAMES = ['ptah.config.json', 'ptah.config.mjs'];
export const EVIDENCE_KINDS = [
  'screenshots',
  'walkthrough',
  'api-examples',
  'red-green',
  'event-timeline',
  'scenario-comparison',
  'safety',
  'terminal',
];
export const KINDS_NEEDING_THE_APP = ['screenshots', 'api-examples'];
// A config with one unnamed app reads as a project whose only app has this name.
export const DEFAULT_APP_NAME = 'default';
export const REPOSITORY_PLACEHOLDER = '{repository}';
export const DEFAULT_MEDIA_PREFIX = `pr/${REPOSITORY_PLACEHOLDER}`;
export const DEFAULT_DEMO_PREFIX = `demo/${REPOSITORY_PLACEHOLDER}`;
export const DEFAULT_GATE_CHECK_NAME = 'gate';
export const DEFAULT_MEDIA_RETENTION_DAYS = 180;
export const DEFAULT_DEMO_FILES_FOLDER = 'demos';
export const WHOLE_CHECKOUT = '';

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PORT_HIGHEST = 65535;
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const SINGLE_APP_SECTIONS = ['app', 'routes', 'walkthroughs'];
const TOP_LEVEL_KEYS = [
  'name',
  'repository',
  'evidenceKinds',
  'gate',
  'codeMap',
  'safety',
  ...SINGLE_APP_SECTIONS,
  'apps',
  'demos',
  'video',
  'redGreen',
  'scenarios',
  'terminal',
  'doctor',
  'evidenceDependencies',
  'media',
  'narration',
];
const APP_KEYS = [
  'start',
  'stop',
  'ports',
  'readyPath',
  'apiReadyPath',
  'apiPrefix',
  'curlBaseUrl',
];
const WALKTHROUGHS_KEYS = ['folder', 'suffix', 'record', 'recordingsFolder'];
const NAMED_APP_KEYS = [
  ...APP_KEYS,
  'routes',
  'walkthroughs',
  'evidenceDependencies',
];
const PORTS_KEYS_BY_SECTION = {
  ports: ['screenshots', 'apiExamples'],
  'ports.screenshots': ['server', 'web'],
  'ports.apiExamples': ['server', 'web'],
};
const ROUTES_AND_WALKTHROUGHS_KEYS_BY_SECTION = {
  routes: ['pages', 'apiRoutes', 'fromSources', 'discover'],
  'routes.apiRoutes[]': ['method', 'path'],
  'routes.fromSources': [
    'pageFiles',
    'controllerFolder',
    'controllerSuffix',
    'apiPrefix',
  ],
  'routes.fromSources.pageFiles[]': ['file', 'prefix'],
  walkthroughs: WALKTHROUGHS_KEYS,
};
const EACH_ENTRY = '*';

// Every section's keys, so a misspelt key anywhere is refused rather than quietly ignored.
const KEYS_BY_SECTION = {
  gate: ['commands', 'checkName'],
  'codeMap[]': ['area', 'paths'],
  safety: ['doc', 'triggers'],
  app: APP_KEYS,
  ...placeSectionsUnder('app', PORTS_KEYS_BY_SECTION),
  ...ROUTES_AND_WALKTHROUGHS_KEYS_BY_SECTION,
  [`apps.${EACH_ENTRY}`]: NAMED_APP_KEYS,
  ...placeSectionsUnder(`apps.${EACH_ENTRY}`, {
    ...PORTS_KEYS_BY_SECTION,
    ...ROUTES_AND_WALKTHROUGHS_KEYS_BY_SECTION,
    evidenceDependencies: KINDS_TAKING_AN_APP,
  }),
  demos: [
    'folder',
    'suffix',
    'record',
    'recordingsFolder',
    'devBoxes',
    'filesFolder',
  ],
  video: ['record', 'videosFolder'],
  redGreen: ['projectMarker', 'projectFolders', 'sharedPaths'],
  scenarios: [
    'folder',
    'suffix',
    'capture',
    'runCommand',
    'safetySet',
    'safetySetTriggers',
  ],
  terminal: ['refusedHosts'],
  doctor: ['allowedCopies'],
  evidenceDependencies: EVIDENCE_KINDS,
  media: [
    'stackName',
    'region',
    'profile',
    'prefix',
    'demoPrefix',
    'retentionDays',
  ],
};
const LIST_MARK = '[]';
const DEMO_COMMAND_KEYS = ['folder', 'suffix', 'record', 'recordingsFolder'];
export const LOCAL_DOMAIN_SUFFIX = '.local';
const LOOPBACK_NAMES = [
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
];

export async function loadProjectConfig(projectRoot = findProjectRoot()) {
  const configFile = findConfigFile(projectRoot);
  const rawConfig = isModule(configFile)
    ? (await import(pathToFileURL(configFile).href)).default
    : readJsonConfig(configFile);
  return completeConfig(rawConfig, { configFile, projectRoot });
}

// For a caller that cannot wait, such as a Playwright config loaded as CommonJS.
export function loadProjectConfigSync(projectRoot = findProjectRoot()) {
  const configFile = findConfigFile(projectRoot);
  const rawConfig = isModule(configFile)
    ? requireModuleConfig(configFile)
    : readJsonConfig(configFile);
  return completeConfig(rawConfig, { configFile, projectRoot });
}

function completeConfig(rawConfig, { configFile, projectRoot }) {
  const repositoryName =
    rawConfig?.repository ?? findRepositoryName(projectRoot);
  const problems = validateProjectConfig(rawConfig, repositoryName);
  if (problems.length > 0) {
    throw new Error(
      `${configFile} is not a valid ptah config:\n- ${problems.join('\n- ')}`,
    );
  }
  return applyDefaults(rawConfig, { projectRoot, repositoryName });
}

export function findConfigFile(projectRoot) {
  const configFile = CONFIG_FILE_NAMES.map((fileName) =>
    join(projectRoot, fileName),
  ).find((candidate) => existsSync(candidate));
  if (!configFile) {
    throw new Error(
      `${projectRoot} has no ${CONFIG_FILE_NAMES.join(' or ')}. Write one as the ptah README describes.`,
    );
  }
  return configFile;
}

function isModule(configFile) {
  return configFile.endsWith('.mjs');
}

// Node loads a module without waiting only from 22.12, and never one with a top-level await.
function requireModuleConfig(configFile) {
  try {
    return createRequire(configFile)(configFile).default;
  } catch (error) {
    throw new Error(
      `cannot load ${configFile} without waiting for it: ${error.message}`,
    );
  }
}

function readJsonConfig(configFile) {
  try {
    return JSON.parse(readFileSync(configFile, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${configFile} as JSON: ${error.message}`);
  }
}

export function validateProjectConfig(
  config,
  repositoryName = config?.repository ?? REPOSITORY_PLACEHOLDER,
) {
  if (!isPlainObject(config)) return ['the config must be an object'];
  const evidenceKinds = config.evidenceKinds ?? [];
  return [
    ...findUnexpectedKeys(config, TOP_LEVEL_KEYS, 'the config'),
    ...findUnexpectedSectionKeys(config),
    ...checkName(config.name),
    ...checkEvidenceKinds(evidenceKinds),
    ...checkGate(config.gate),
    ...checkMedia(config.media, repositoryName),
    ...(config.apps === undefined
      ? checkSingleApp(config, evidenceKinds)
      : checkNamedApps(config, evidenceKinds)),
    ...checkCommandSection(
      evidenceKinds,
      'scenario-comparison',
      'scenarios',
      config.scenarios,
      ['folder', 'suffix', 'capture'],
    ),
    ...checkScenarioRunCommand(config.scenarios?.runCommand),
    ...checkDemos(config.demos, config.terminal?.refusedHosts),
    ...checkNarrationProvider(config.narration?.provider),
    ...pointToPollySection(config.narration),
    ...checkStringList(config.terminal?.refusedHosts, 'terminal.refusedHosts'),
    ...checkStringList(config.doctor?.allowedCopies, 'doctor.allowedCopies', {
      allowEmpty: false,
    }),
  ];
}

function checkName(name) {
  return isFilledString(name) && KEBAB_CASE.test(name)
    ? []
    : ['name must be the project name in kebab-case, such as my-project'];
}

function checkEvidenceKinds(evidenceKinds) {
  if (!Array.isArray(evidenceKinds) || evidenceKinds.length === 0) {
    return [
      `evidenceKinds must list the kinds this project captures, from ${EVIDENCE_KINDS.join(', ')}`,
    ];
  }
  return evidenceKinds
    .filter((kind) => !EVIDENCE_KINDS.includes(kind))
    .map(
      (kind) =>
        `evidenceKinds: "${kind}" is not one of ${EVIDENCE_KINDS.join(', ')}`,
    );
}

function checkGate(gate) {
  if (!isPlainObject(gate) || !isListOfFilledStrings(gate.commands)) {
    return ['gate.commands must list the commands that make up the gate'];
  }
  return [];
}

function checkMedia(media, repositoryName) {
  if (!isPlainObject(media)) {
    return ['media must name the stack, region and profile that hold PR media'];
  }
  const missing = ['stackName', 'region']
    .filter((key) => !isFilledString(media[key]))
    .map((key) => `media.${key} is missing`);
  const prefixProblems =
    media.prefix === undefined || isFilledString(media.prefix)
      ? []
      : ['media.prefix must be a folder such as pr/{repository}'];
  return [
    ...missing,
    ...prefixProblems,
    ...checkDemoPrefix(media, repositoryName),
  ];
}

// The bucket deletes everything under the media prefix's top folder, however a demo's own folder is named.
function checkDemoPrefix(
  { prefix = DEFAULT_MEDIA_PREFIX, demoPrefix = DEFAULT_DEMO_PREFIX },
  repositoryName,
) {
  if (!isFilledString(demoPrefix)) {
    return ['media.demoPrefix must be a folder such as demo/{repository}'];
  }
  if (!isFilledString(prefix)) return [];
  const mediaRoot = readTopFolder(fillInRepository(prefix, repositoryName));
  const demoRoot = readTopFolder(fillInRepository(demoPrefix, repositoryName));
  return demoRoot === mediaRoot
    ? [
        `media.demoPrefix must not be under ${mediaRoot}/, the top folder of media.prefix, since what is there expires`,
      ]
    : [];
}

function readTopFolder(prefix) {
  return prefix.split('/')[0];
}

function checkSingleApp(config, evidenceKinds) {
  return [
    ...checkAppFor(evidenceKinds, config.app),
    ...checkRoutes(config.routes, 'routes'),
    ...checkCommandSection(
      evidenceKinds,
      'walkthrough',
      'walkthroughs',
      config.walkthroughs,
      WALKTHROUGHS_KEYS,
    ),
  ];
}

// Each app is checked for what it gives, since one app may only serve pages and another only record walkthroughs.
function checkNamedApps(config, evidenceKinds) {
  if (!isPlainObject(config.apps) || Object.keys(config.apps).length === 0) {
    return ['apps must name at least one app, such as { "web": { … } }'];
  }
  const misplacedSections = SINGLE_APP_SECTIONS.filter(
    (key) => config[key] !== undefined,
  ).map((key) => `${key} goes inside each app under apps, since apps is set`);
  const appProblems = Object.entries(config.apps).flatMap(([appName, app]) =>
    checkNamedApp(appName, app, evidenceKinds),
  );
  return [
    ...misplacedSections,
    ...appProblems,
    ...checkEveryKindHasAnApp(config.apps, evidenceKinds),
  ];
}

function checkNamedApp(appName, app, evidenceKinds) {
  const label = `apps.${appName}`;
  if (!KEBAB_CASE.test(appName)) {
    return [`apps: ${appName} must be named in kebab-case, such as web`];
  }
  if (!isPlainObject(app)) return [`${label} must be an object`];
  const startsTheApp = app.start !== undefined || app.ports !== undefined;
  return [
    ...(startsTheApp ? checkAppFor(evidenceKinds, app, label) : []),
    ...checkRoutes(app.routes, `${label}.routes`),
    ...(app.walkthroughs === undefined
      ? []
      : checkRequiredKeys(
          app.walkthroughs,
          `${label}.walkthroughs`,
          WALKTHROUGHS_KEYS,
        )),
  ];
}

function checkEveryKindHasAnApp(apps, evidenceKinds) {
  const namedApps = Object.values(apps).filter(isPlainObject);
  const kindsWithNoApp = evidenceKinds.filter((kind) => {
    if (KINDS_NEEDING_THE_APP.includes(kind)) {
      return !namedApps.some((app) => isFilledString(app.start));
    }
    if (kind === 'walkthrough') {
      return !namedApps.some((app) => app.walkthroughs !== undefined);
    }
    return false;
  });
  return kindsWithNoApp.map((kind) =>
    kind === 'walkthrough'
      ? 'walkthrough is in evidenceKinds, so an app under apps needs a walkthroughs section'
      : `${kind} is in evidenceKinds, so an app under apps needs a start command`,
  );
}

function checkAppFor(evidenceKinds, app, label = 'app') {
  const kindsNeedingApp = evidenceKinds.filter((kind) =>
    KINDS_NEEDING_THE_APP.includes(kind),
  );
  if (kindsNeedingApp.length === 0) return [];
  if (!isPlainObject(app) || !isFilledString(app.start)) {
    return [
      `${label}.start must say how to start the app, since ${kindsNeedingApp.join(' and ')} need it`,
    ];
  }
  return kindsNeedingApp.flatMap((kind) =>
    checkPorts(
      app.ports?.[portsKeyFor(kind)],
      `${label}.ports.${portsKeyFor(kind)}`,
    ),
  );
}

export function portsKeyFor(kind) {
  return kind === 'api-examples' ? 'apiExamples' : kind;
}

function checkPorts(ports, label) {
  if (!isPlainObject(ports))
    return [`${label} must give the server and web ports`];
  return ['server', 'web']
    .filter((side) => !isPort(ports[side]))
    .map((side) => `${label}.${side} must be a port number`);
}

function checkRoutes(routes, label) {
  if (routes === undefined) return [];
  if (!isPlainObject(routes)) return [`${label} must be an object`];
  const apiRouteProblems = (routes.apiRoutes ?? [])
    .filter(
      (route) =>
        !HTTP_METHODS.includes(route?.method) || !isFilledString(route?.path),
    )
    .map(
      (route) =>
        `${label}.apiRoutes: ${JSON.stringify(route)} needs a method and a path`,
    );
  return [
    ...checkStringList(routes.pages, `${label}.pages`, { allowEmpty: true }),
    ...apiRouteProblems,
  ];
}

function checkCommandSection(evidenceKinds, kind, key, section, requiredKeys) {
  if (!evidenceKinds.includes(kind)) return [];
  if (!isPlainObject(section))
    return [`${key} must be set, since evidenceKinds has ${kind}`];
  return checkRequiredKeys(section, key, requiredKeys);
}

function checkScenarioRunCommand(runCommand) {
  if (runCommand === undefined || isFilledString(runCommand)) return [];
  return [
    'scenarios.runCommand must be the command that plays one scenario, such as tools/scenario.sh',
  ];
}

function checkRequiredKeys(section, label, requiredKeys) {
  if (!isPlainObject(section)) return [`${label} must be an object`];
  return requiredKeys
    .filter((requiredKey) => !isFilledString(section[requiredKey]))
    .map((requiredKey) => `${label}.${requiredKey} is missing`);
}

function checkNarrationProvider(provider) {
  if (provider === undefined || listProviderChoices().includes(provider)) {
    return [];
  }
  return [
    `narration.provider: "${provider}" is not one of ${listProviderChoices().join(', ')}`,
  ];
}

// Polly's settings sat directly under narration before there were other providers.
function pointToPollySection(narration) {
  if (!isPlainObject(narration)) return [];
  return pollyProvider.settingKeys
    .filter((key) => key in narration)
    .map((key) => `narration.${key} now goes under narration.polly`);
}

// A demo or a typed session records on a real box, so the box it may use must never also be one the adapter calls production.
function checkDemos(demos, refusedHosts) {
  if (demos === undefined) return [];
  if (!isPlainObject(demos)) return ['demos must be an object'];
  return [
    ...checkDemoFilesFolder(demos.filesFolder),
    ...(isRecordingDemoScripts(demos) ? checkDemoCommands(demos) : []),
    ...checkDevBoxes(demos, refusedHosts),
  ];
}

function checkDemoFilesFolder(filesFolder) {
  return filesFolder === undefined || isFilledString(filesFolder)
    ? []
    : ['demos.filesFolder must name the folder that holds the demo files'];
}

// A project may join recorded clips into demos, or list dev boxes for typed sessions, without recording any demo script itself.
function isRecordingDemoScripts(demos) {
  return DEMO_COMMAND_KEYS.some((key) => demos[key] !== undefined);
}

function checkDemoCommands(demos) {
  return DEMO_COMMAND_KEYS.filter((key) => !isFilledString(demos[key])).map(
    (key) => `demos.${key} is missing`,
  );
}

function checkDevBoxes(demos, refusedHosts) {
  if (demos.devBoxes === undefined && !isRecordingDemoScripts(demos)) return [];
  if (!isListOfFilledStrings(demos.devBoxes)) {
    return [
      'demos.devBoxes must list the dev boxes a demo may record on, by name',
    ];
  }
  const productionNames = listLowerCaseNames(refusedHosts);
  return demos.devBoxes.flatMap((box) => {
    if (isGivenByNumber(normalizeHostname(box))) {
      return [`demos.devBoxes: ${box} is a number; name the box instead`];
    }
    if (box.toLowerCase().endsWith(LOCAL_DOMAIN_SUFFIX)) {
      return [
        `demos.devBoxes: ${box} ends in ${LOCAL_DOMAIN_SUFFIX}; list the box without it, which an address may still carry`,
      ];
    }
    if (productionNames.includes(box.toLowerCase())) {
      return [
        `demos.devBoxes: ${box} is also in terminal.refusedHosts, so it is a production box`,
      ];
    }
    return [];
  });
}

function listLowerCaseNames(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(isFilledString).map((name) => name.toLowerCase());
}

function checkStringList(list, label, { allowEmpty = true } = {}) {
  if (list === undefined) return [];
  if (
    !Array.isArray(list) ||
    list.some(
      (entry) => typeof entry !== 'string' || (!allowEmpty && entry === ''),
    )
  ) {
    return [`${label} must be a list of strings`];
  }
  return [];
}

export function applyDefaults(config, { projectRoot, repositoryName }) {
  return {
    ...withoutSingleAppSections(config),
    projectRoot,
    repository: repositoryName,
    gate: { checkName: DEFAULT_GATE_CHECK_NAME, ...config.gate },
    codeMap: config.codeMap ?? [],
    safety: { doc: null, triggers: [], ...config.safety },
    ...resolveApps(config),
    demos: config.demos ?? null,
    video: config.video ?? null,
    redGreen: {
      projectMarker: 'package.json',
      projectFolders: [],
      sharedPaths: [],
      ...config.redGreen,
    },
    scenarios: config.scenarios
      ? {
          runCommand: null,
          safetySet: [],
          safetySetTriggers: [],
          ...config.scenarios,
        }
      : null,
    terminal: { refusedHosts: [], ...config.terminal },
    doctor: { allowedCopies: [], ...config.doctor },
    evidenceDependencies: config.evidenceDependencies ?? {},
    media: {
      prefix: DEFAULT_MEDIA_PREFIX,
      demoPrefix: DEFAULT_DEMO_PREFIX,
      profile: null,
      retentionDays: DEFAULT_MEDIA_RETENTION_DAYS,
      ...config.media,
    },
    narration: {
      provider: config.narration?.provider ?? DEFAULT_PROVIDER,
      isProviderNamed: Boolean(config.narration?.provider),
      polly: {
        voiceId: POLLY_VOICE.voiceId,
        engine: POLLY_VOICE.engine,
        region: config.media.region,
        ...config.narration?.polly,
      },
    },
  };
}

function withoutSingleAppSections(config) {
  return Object.fromEntries(
    Object.entries(config).filter(
      ([key]) => !SINGLE_APP_SECTIONS.includes(key),
    ),
  );
}

// The first app is the default, which a plan item that names no app captures.
function resolveApps(config) {
  const namedApps = config.apps ?? {
    [DEFAULT_APP_NAME]: {
      ...config.app,
      routes: config.routes,
      walkthroughs: config.walkthroughs,
    },
  };
  const apps = Object.fromEntries(
    Object.entries(namedApps).map(([appName, app]) => [
      appName,
      withAppDefaults(app),
    ]),
  );
  return { defaultApp: Object.keys(apps)[0], apps };
}

function withAppDefaults({
  routes,
  walkthroughs,
  evidenceDependencies,
  ...app
}) {
  const readyPath = app.readyPath ?? '/';
  return {
    readyPath,
    apiReadyPath: readyPath,
    apiPrefix: '/api',
    curlBaseUrl: 'http://localhost:3000',
    ports: {},
    ...app,
    routes: { pages: [], apiRoutes: [], ...routes },
    walkthroughs: walkthroughs ?? null,
    evidenceDependencies: evidenceDependencies ?? {},
  };
}

export function listAppNames(config) {
  return Object.keys(config.apps);
}

export function hasSeveralApps(config) {
  return listAppNames(config).length > 1;
}

// Leaving the name out means the default app, as for a plan item that names none.
export function findApp(config, appName) {
  const name = appName ?? config.defaultApp;
  const app = config.apps[name];
  if (!app) throw new Error(describeUnknownApp(config, name));
  return { name, ...app };
}

export function describeUnknownApp(config, appName) {
  return `${config.name} has no app "${appName}"; its ptah config names ${listAppNames(config).join(', ')}`;
}

// Demo files sit beside the demo scripts unless the adapter names a folder of their own.
export function resolveDemoFilesFolder(config) {
  return (
    config.demos?.filesFolder ??
    config.demos?.folder ??
    DEFAULT_DEMO_FILES_FOLDER
  );
}

// The repository's name is in the prefix so two repos' PR numbers never share a folder.
export function resolveMediaPrefix(config) {
  return fillInRepository(config.media.prefix, config.repository);
}

export function resolveDemoPrefix(config) {
  return fillInRepository(config.media.demoPrefix, config.repository);
}

function fillInRepository(prefix, repositoryName) {
  return prefix.replaceAll(REPOSITORY_PLACEHOLDER, repositoryName);
}

export function describeShellVariables(config, appName) {
  const app = findApp(config, appName);
  const variables = {
    PTAH_PROJECT_NAME: config.name,
    PTAH_REPOSITORY: config.repository,
    PTAH_EVIDENCE_KINDS: config.evidenceKinds.join(' '),
    PTAH_MEDIA_STACK_NAME: config.media.stackName,
    PTAH_MEDIA_STACK_REGION: config.media.region,
    PTAH_MEDIA_PROFILE: config.media.profile ?? '',
    PTAH_MEDIA_PREFIX: resolveMediaPrefix(config),
    PTAH_MEDIA_DEMO_PREFIX: resolveDemoPrefix(config),
    PTAH_MEDIA_RETENTION_DAYS: String(config.media.retentionDays),
    PTAH_APP_NAME: app.name,
    PTAH_APP_NAMES: listAppNames(config).join(' '),
    PTAH_APP_START: app.start ?? '',
    PTAH_APP_STOP: app.stop ?? '',
    PTAH_APP_READY_PATH: app.readyPath,
    PTAH_APP_API_READY_PATH: app.apiReadyPath,
    PTAH_SCREENSHOTS_SERVER_PORT: String(app.ports.screenshots?.server ?? ''),
    PTAH_SCREENSHOTS_WEB_PORT: String(app.ports.screenshots?.web ?? ''),
    PTAH_API_EXAMPLES_SERVER_PORT: String(app.ports.apiExamples?.server ?? ''),
    PTAH_API_EXAMPLES_WEB_PORT: String(app.ports.apiExamples?.web ?? ''),
    PTAH_WALKTHROUGHS_FOLDER: app.walkthroughs?.folder ?? '',
    PTAH_WALKTHROUGHS_SUFFIX: app.walkthroughs?.suffix ?? '',
    PTAH_WALKTHROUGHS_RECORD: app.walkthroughs?.record ?? '',
    PTAH_WALKTHROUGHS_RECORDINGS_FOLDER:
      app.walkthroughs?.recordingsFolder ?? '',
    PTAH_DEMOS_FOLDER: config.demos?.folder ?? '',
    PTAH_DEMOS_SUFFIX: config.demos?.suffix ?? '',
    PTAH_DEMOS_RECORD: config.demos?.record ?? '',
    PTAH_DEMOS_RECORDINGS_FOLDER: config.demos?.recordingsFolder ?? '',
    PTAH_VIDEO_RECORD: config.video?.record ?? '',
    PTAH_VIDEO_FOLDER: config.video?.videosFolder ?? '',
  };
  return Object.entries(variables)
    .map(([name, value]) => `${name}=${quoteForShell(value)}`)
    .join('\n');
}

function quoteForShell(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

// The providers are read at each check, so a provider's own settings need no change here.
function listKeysBySection() {
  const settingKeysByProvider = listProviderSettingKeys();
  return {
    ...KEYS_BY_SECTION,
    narration: ['provider', ...Object.keys(settingKeysByProvider)],
    ...placeSectionsUnder('narration', settingKeysByProvider),
  };
}

function findUnexpectedSectionKeys(config) {
  return Object.entries(listKeysBySection()).flatMap(
    ([sectionPath, allowedKeys]) =>
      findSections(config, sectionPath.split('.'), '')
        .filter((section) => isPlainObject(section.value))
        .flatMap((section) =>
          findUnexpectedKeys(section.value, allowedKeys, section.label),
        ),
  );
}

// A segment ending in [] is a list and * is every entry of a map; each entry is a section of its own.
function findSections(value, segments, label) {
  if (segments.length === 0) return [{ label, value }];
  const [segment, ...remainingSegments] = segments;
  if (segment === EACH_ENTRY) {
    if (!isPlainObject(value)) return [];
    return Object.entries(value).flatMap(([key, child]) =>
      findSections(child, remainingSegments, `${label}.${key}`),
    );
  }
  const isList = segment.endsWith(LIST_MARK);
  const key = isList ? segment.slice(0, -LIST_MARK.length) : segment;
  const child = isPlainObject(value) ? value[key] : undefined;
  const childLabel = label ? `${label}.${key}` : key;
  if (!isList) return findSections(child, remainingSegments, childLabel);
  if (!Array.isArray(child)) return [];
  return child.flatMap((entry, index) =>
    findSections(entry, remainingSegments, `${childLabel}[${index}]`),
  );
}

function placeSectionsUnder(parentPath, keysBySection) {
  return Object.fromEntries(
    Object.entries(keysBySection).map(([sectionPath, allowedKeys]) => [
      `${parentPath}.${sectionPath}`,
      allowedKeys,
    ]),
  );
}

function findUnexpectedKeys(object, allowedKeys, label) {
  return Object.keys(object)
    .filter((key) => !allowedKeys.includes(key))
    .map((key) => `${label} has a key it does not take: ${key}`);
}

// A loopback name is this machine, which a PR recording against the local stack reaches by design, so it is never a dev box a terminal recording must keep local.
export function listRemoteDevBoxes(config) {
  return (config.demos?.devBoxes ?? []).filter((box) => !isLoopbackName(box));
}

export function isLoopbackName(hostname) {
  return LOOPBACK_NAMES.includes(hostname.toLowerCase());
}

function isPort(value) {
  return Number.isInteger(value) && value > 0 && value <= PORT_HIGHEST;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFilledString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isListOfFilledStrings(value) {
  return (
    Array.isArray(value) && value.length > 0 && value.every(isFilledString)
  );
}
