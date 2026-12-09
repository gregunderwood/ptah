import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findProjectRoot, findRepositoryName } from './project-root.mjs';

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
export const REPOSITORY_PLACEHOLDER = '{repository}';
export const DEFAULT_MEDIA_PREFIX = `pr/${REPOSITORY_PLACEHOLDER}`;
export const DEFAULT_GATE_CHECK_NAME = 'gate';
export const DEFAULT_NARRATION_VOICE = { voiceId: 'Ruth', engine: 'neural' };
export const DEFAULT_MEDIA_RETENTION_DAYS = 180;
export const WHOLE_CHECKOUT = '';

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PORT_HIGHEST = 65535;
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const TOP_LEVEL_KEYS = [
  'name',
  'repository',
  'evidenceKinds',
  'gate',
  'codeMap',
  'safety',
  'app',
  'routes',
  'walkthroughs',
  'video',
  'redGreen',
  'scenarios',
  'terminal',
  'evidenceDependencies',
  'media',
  'narration',
];

export async function loadProjectConfig(projectRoot = findProjectRoot()) {
  const configFile = findConfigFile(projectRoot);
  const rawConfig = await readConfigFile(configFile);
  const problems = validateProjectConfig(rawConfig);
  if (problems.length > 0) {
    throw new Error(
      `${configFile} is not a valid ptah config:\n- ${problems.join('\n- ')}`,
    );
  }
  return applyDefaults(rawConfig, {
    projectRoot,
    repositoryName: rawConfig.repository ?? findRepositoryName(projectRoot),
  });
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

async function readConfigFile(configFile) {
  if (configFile.endsWith('.mjs')) {
    return (await import(pathToFileURL(configFile).href)).default;
  }
  try {
    return JSON.parse(await readFile(configFile, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${configFile} as JSON: ${error.message}`);
  }
}

export function validateProjectConfig(config) {
  if (!isPlainObject(config)) return ['the config must be an object'];
  const evidenceKinds = config.evidenceKinds ?? [];
  return [
    ...findUnexpectedKeys(config, TOP_LEVEL_KEYS, 'the config'),
    ...checkName(config.name),
    ...checkEvidenceKinds(evidenceKinds),
    ...checkGate(config.gate),
    ...checkMedia(config.media),
    ...checkAppFor(evidenceKinds, config.app),
    ...checkRoutes(config.routes),
    ...checkCommandSection(
      evidenceKinds,
      'walkthrough',
      'walkthroughs',
      config.walkthroughs,
      ['folder', 'suffix', 'record', 'recordingsFolder'],
    ),
    ...checkCommandSection(
      evidenceKinds,
      'scenario-comparison',
      'scenarios',
      config.scenarios,
      ['folder', 'suffix', 'capture'],
    ),
    ...checkStringList(config.terminal?.refusedHosts, 'terminal.refusedHosts'),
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

function checkMedia(media) {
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
  return [...missing, ...prefixProblems];
}

function checkAppFor(evidenceKinds, app) {
  const kindsNeedingApp = evidenceKinds.filter((kind) =>
    KINDS_NEEDING_THE_APP.includes(kind),
  );
  if (kindsNeedingApp.length === 0) return [];
  if (!isPlainObject(app) || !isFilledString(app.start)) {
    return [
      `app.start must say how to start the app, since ${kindsNeedingApp.join(' and ')} need it`,
    ];
  }
  return kindsNeedingApp.flatMap((kind) =>
    checkPorts(
      app.ports?.[portsKeyFor(kind)],
      `app.ports.${portsKeyFor(kind)}`,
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

function checkRoutes(routes) {
  if (routes === undefined) return [];
  if (!isPlainObject(routes)) return ['routes must be an object'];
  const apiRouteProblems = (routes.apiRoutes ?? [])
    .filter(
      (route) =>
        !HTTP_METHODS.includes(route?.method) || !isFilledString(route?.path),
    )
    .map(
      (route) =>
        `routes.apiRoutes: ${JSON.stringify(route)} needs a method and a path`,
    );
  return [
    ...checkStringList(routes.pages, 'routes.pages', { allowEmpty: true }),
    ...apiRouteProblems,
  ];
}

function checkCommandSection(evidenceKinds, kind, key, section, requiredKeys) {
  if (!evidenceKinds.includes(kind)) return [];
  if (!isPlainObject(section))
    return [`${key} must be set, since evidenceKinds has ${kind}`];
  return requiredKeys
    .filter((requiredKey) => !isFilledString(section[requiredKey]))
    .map((requiredKey) => `${key}.${requiredKey} is missing`);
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
    ...config,
    projectRoot,
    repository: repositoryName,
    gate: { checkName: DEFAULT_GATE_CHECK_NAME, ...config.gate },
    codeMap: config.codeMap ?? [],
    safety: { doc: null, triggers: [], ...config.safety },
    app: withAppDefaults(config.app),
    routes: { pages: [], apiRoutes: [], ...config.routes },
    walkthroughs: config.walkthroughs ?? null,
    video: config.video ?? null,
    redGreen: {
      projectMarker: 'package.json',
      projectFolders: [],
      sharedPaths: [],
      ...config.redGreen,
    },
    scenarios: config.scenarios
      ? { safetySet: [], safetySetTriggers: [], ...config.scenarios }
      : null,
    terminal: { refusedHosts: [], ...config.terminal },
    evidenceDependencies: config.evidenceDependencies ?? {},
    media: {
      prefix: DEFAULT_MEDIA_PREFIX,
      profile: null,
      retentionDays: DEFAULT_MEDIA_RETENTION_DAYS,
      ...config.media,
    },
    narration: {
      ...DEFAULT_NARRATION_VOICE,
      region: config.media.region,
      ...config.narration,
    },
  };
}

function withAppDefaults(app = {}) {
  const readyPath = app.readyPath ?? '/';
  return {
    readyPath,
    apiReadyPath: readyPath,
    apiPrefix: '/api',
    curlBaseUrl: 'http://localhost:3000',
    ports: {},
    ...app,
  };
}

// The repository's name is in the prefix so two repos' PR numbers never share a folder.
export function resolveMediaPrefix(config) {
  return config.media.prefix.replaceAll(
    REPOSITORY_PLACEHOLDER,
    config.repository,
  );
}

export function describeShellVariables(config) {
  const variables = {
    PTAH_PROJECT_NAME: config.name,
    PTAH_REPOSITORY: config.repository,
    PTAH_EVIDENCE_KINDS: config.evidenceKinds.join(' '),
    PTAH_MEDIA_STACK_NAME: config.media.stackName,
    PTAH_MEDIA_STACK_REGION: config.media.region,
    PTAH_MEDIA_PROFILE: config.media.profile ?? '',
    PTAH_MEDIA_PREFIX: resolveMediaPrefix(config),
    PTAH_MEDIA_RETENTION_DAYS: String(config.media.retentionDays),
    PTAH_APP_START: config.app.start ?? '',
    PTAH_APP_STOP: config.app.stop ?? '',
    PTAH_APP_READY_PATH: config.app.readyPath,
    PTAH_APP_API_READY_PATH: config.app.apiReadyPath,
    PTAH_SCREENSHOTS_SERVER_PORT: String(
      config.app.ports.screenshots?.server ?? '',
    ),
    PTAH_SCREENSHOTS_WEB_PORT: String(config.app.ports.screenshots?.web ?? ''),
    PTAH_API_EXAMPLES_SERVER_PORT: String(
      config.app.ports.apiExamples?.server ?? '',
    ),
    PTAH_API_EXAMPLES_WEB_PORT: String(config.app.ports.apiExamples?.web ?? ''),
    PTAH_WALKTHROUGHS_FOLDER: config.walkthroughs?.folder ?? '',
    PTAH_WALKTHROUGHS_SUFFIX: config.walkthroughs?.suffix ?? '',
    PTAH_WALKTHROUGHS_RECORD: config.walkthroughs?.record ?? '',
    PTAH_WALKTHROUGHS_RECORDINGS_FOLDER:
      config.walkthroughs?.recordingsFolder ?? '',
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

function findUnexpectedKeys(object, allowedKeys, label) {
  return Object.keys(object)
    .filter((key) => !allowedKeys.includes(key))
    .map((key) => `${label} has a key it does not take: ${key}`);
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
