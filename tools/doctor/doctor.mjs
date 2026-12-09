import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, matchesGlob, normalize, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CONFIG_FILE_NAMES,
  loadProjectConfig,
} from '../config/project-config.mjs';
import { findProjectRoot } from '../config/project-root.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PLUGIN_FOLDER = 'plugins/ptah';
const MARKETPLACE_FILE = '.claude-plugin/marketplace.json';
const TOOLS_FOLDER = 'tools';
const PROJECT_SKILLS_FOLDER = '.claude/skills';
const PROJECT_SETTINGS_FILE = '.claude/settings.json';
const EXCLUDED_MARK = '!';
const SEND_CHANGES_TO_PTAH = 'propose any change to it in a ptah issue';

export function examineProject({
  projectRoot,
  packageRoot = PACKAGE_ROOT,
  allowedCopies = [],
}) {
  const allowedPaths = new Set(allowedCopies.map(normalizeProjectPath));
  const copies = [
    ...findCopiedSkills(projectRoot, packageRoot),
    ...findCopiedTools(projectRoot, packageRoot),
  ];
  const copiedPaths = new Set(copies.map((copy) => copy.path));
  return {
    problems: [
      ...copies.filter((copy) => !allowedPaths.has(copy.path)),
      ...findStaleAllowedCopies(allowedPaths, copiedPaths),
      ...findPluginSettingsProblems(projectRoot, packageRoot),
    ],
    allowedCopies: [...copiedPaths].filter((path) => allowedPaths.has(path)),
  };
}

function findStaleAllowedCopies(allowedPaths, copiedPaths) {
  return [...allowedPaths]
    .filter((path) => !copiedPaths.has(path))
    .map((path) => ({
      path: 'ptah.config',
      remedy: `doctor.allowedCopies names ${path}, which is not a copy of a ptah skill or tool. Remove it, so a copy that comes back later is refused.`,
    }));
}

function normalizeProjectPath(path) {
  return normalize(path).replace(/\/$/, '');
}

function findCopiedSkills(projectRoot, packageRoot) {
  return listSkillNames(packageRoot)
    .map((skillName) => ({
      skillName,
      path: join(PROJECT_SKILLS_FOLDER, skillName),
    }))
    .filter(({ skillName, path }) =>
      isCopy(
        join(projectRoot, path),
        join(packageRoot, PLUGIN_FOLDER, 'skills', skillName),
      ),
    )
    .map(({ skillName, path }) => ({
      path,
      remedy: `a copy of the ptah:${skillName} skill. Delete it, since the ptah plugin ships it, and ${SEND_CHANGES_TO_PTAH}.`,
    }));
}

function findCopiedTools(projectRoot, packageRoot) {
  return listToolFiles(packageRoot)
    .map((toolFile) => join(TOOLS_FOLDER, toolFile))
    .filter((path) => isCopy(join(projectRoot, path), join(packageRoot, path)))
    .map((path) => ({
      path,
      remedy: `a copy of ptah's ${path}. Delete it, use the one the ptah package ships, and ${SEND_CHANGES_TO_PTAH}.`,
    }));
}

function findPluginSettingsProblems(projectRoot, packageRoot) {
  const { pluginKey, marketplaceName } = readPluginIdentity(packageRoot);
  const settings = readProjectSettings(projectRoot);
  if (settings.problem) return [settings.problem];
  if (!isPlainObject(settings.values)) {
    return [
      {
        path: PROJECT_SETTINGS_FILE,
        remedy:
          "is not a JSON object, so it does not enable the ptah plugin. Make it one, as ptah's README shows.",
      },
    ];
  }
  const problems = [];
  if (!settings.values.extraKnownMarketplaces?.[marketplaceName]?.source) {
    problems.push({
      path: PROJECT_SETTINGS_FILE,
      remedy: `does not declare the ${marketplaceName} marketplace. Add it under extraKnownMarketplaces, as ptah's README shows.`,
    });
  }
  if (settings.values.enabledPlugins?.[pluginKey] !== true) {
    problems.push({
      path: PROJECT_SETTINGS_FILE,
      remedy: `does not enable the ptah plugin. Set "enabledPlugins": { "${pluginKey}": true }, as ptah's README shows.`,
    });
  }
  return problems;
}

function listSkillNames(packageRoot) {
  return readdirSync(join(packageRoot, PLUGIN_FOLDER, 'skills'), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function listToolFiles(packageRoot) {
  const toolsRoot = join(packageRoot, TOOLS_FOLDER);
  const unshippedPatterns = readUnshippedPatterns(packageRoot);
  return readdirSync(toolsRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(toolsRoot, join(entry.parentPath, entry.name)))
    .filter(
      (toolFile) =>
        !isUnshipped(join(TOOLS_FOLDER, toolFile), unshippedPatterns),
    )
    .sort();
}

// A folder is matched by prefix, since a glob's ** skips dot-folders such as .claude.
function isUnshipped(path, unshippedPatterns) {
  return unshippedPatterns.some((pattern) =>
    pattern.endsWith('/')
      ? path.startsWith(pattern)
      : matchesGlob(path, pattern),
  );
}

// The package's own exclusions, so ptah's checkout and an installed package give a project one answer.
function readUnshippedPatterns(packageRoot) {
  const { files = [] } = readJson(join(packageRoot, 'package.json'));
  return files
    .filter((pattern) => pattern.startsWith(EXCLUDED_MARK))
    .map((pattern) => pattern.slice(EXCLUDED_MARK.length));
}

// A project run from ptah's own checkout reaches the shipped files themselves, which are not copies.
function isCopy(projectPath, shippedPath) {
  return (
    existsSync(projectPath) &&
    realpathSync(projectPath) !== realpathSync(shippedPath)
  );
}

function readPluginIdentity(packageRoot) {
  const pluginName = readJson(
    join(packageRoot, PLUGIN_FOLDER, '.claude-plugin/plugin.json'),
  ).name;
  const marketplaceName = readJson(join(packageRoot, MARKETPLACE_FILE)).name;
  return { pluginKey: `${pluginName}@${marketplaceName}`, marketplaceName };
}

function readProjectSettings(projectRoot) {
  const settingsPath = join(projectRoot, PROJECT_SETTINGS_FILE);
  if (!existsSync(settingsPath)) {
    return {
      problem: {
        path: PROJECT_SETTINGS_FILE,
        remedy:
          "missing, so the project does not enable the ptah plugin. Commit one that declares the marketplace and enables the plugin, as ptah's README shows.",
      },
    };
  }
  try {
    return { values: readJson(settingsPath) };
  } catch (error) {
    return {
      problem: {
        path: PROJECT_SETTINGS_FILE,
        remedy: `cannot be read as JSON (${error.message}), so it does not enable the ptah plugin.`,
      },
    };
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function describeExamination(projectName, { problems, allowedCopies }) {
  if (problems.length === 0) {
    return `ptah doctor: ${projectName} enables the ptah plugin and holds no copy of a ptah skill or tool${describeAllowedCopies(allowedCopies)}.`;
  }
  return [
    `ptah doctor: ${projectName} has ${problems.length} problem${problems.length === 1 ? '' : 's'}. Process changes go to a ptah issue, never to a project's copy.`,
    ...problems.map(({ path, remedy }) => `  ${path}: ${remedy}`),
  ].join('\n');
}

function describeAllowedCopies(allowedCopies) {
  if (allowedCopies.length === 0) return '';
  return ` beyond the ${allowedCopies.length} its ptah.config allows: ${allowedCopies.join(', ')}`;
}

async function main() {
  const projectRoot = findProjectRoot();
  const examination = examineProject({
    projectRoot,
    allowedCopies: await readAllowedCopies(projectRoot),
  });
  const report = describeExamination(basename(projectRoot), examination);
  if (examination.problems.length === 0) {
    console.log(report);
    return;
  }
  console.error(report);
  process.exitCode = 1;
}

async function readAllowedCopies(projectRoot) {
  const hasConfig = CONFIG_FILE_NAMES.some((fileName) =>
    existsSync(join(projectRoot, fileName)),
  );
  if (!hasConfig) return [];
  return (await loadProjectConfig(projectRoot)).doctor.allowedCopies;
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`ptah doctor: ${error.message}`);
    process.exit(1);
  });
}
