import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, join, matchesGlob, normalize, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CONFIG_FILE_NAMES,
  loadProjectConfig,
} from '../config/project-config.mjs';
import { findProjectRoot } from '../config/project-root.mjs';
import { findNxWorkspaceProblems } from './nx-workspace.mjs';
import { buildPtahUseCheck, readPtahCommands } from './ptah-uses.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PLUGIN_FOLDER = 'plugins/ptah';
const MARKETPLACE_FILE = '.claude-plugin/marketplace.json';
const TOOLS_FOLDER = 'tools';
const PROJECT_SKILLS_FOLDER = '.claude/skills';
const PROJECT_SETTINGS_FILE = '.claude/settings.json';
const PROJECT_PACKAGE_FILE = 'package.json';
const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];
const CONTINUOUS_INTEGRATION_FOLDERS = ['.github/workflows', '.github/actions'];
const WORKFLOW_FILE = /\.ya?ml$/;
const COMMENT_MARK = '#';
const QUOTE_MARKS = new Set(["'", '"']);
const NAMES_PTAH = /\bptah\b/i;
const KEEP_PTAH_PER_MACHINE =
  "ptah is installed once per machine and runs only in the project's local gate, never in CI, as ptah's README shows";
const EXCLUDED_MARK = '!';
const SEND_CHANGES_TO_PTAH = 'propose any change to it in a ptah issue';

export function examineProject({
  projectRoot,
  packageRoot = PACKAGE_ROOT,
  allowedCopies = [],
  environment = {},
}) {
  const allowedPaths = new Set(allowedCopies.map(normalizeProjectPath));
  const copies = [
    ...findCopiedSkills(projectRoot, packageRoot),
    ...findCopiedTools(projectRoot, packageRoot),
  ];
  const copiedPaths = new Set(copies.map((copy) => copy.path));
  return {
    problems: [
      ...findNxWorkspaceProblems(projectRoot, environment),
      ...copies.filter((copy) => !allowedPaths.has(copy.path)),
      ...findStaleAllowedCopies(allowedPaths, copiedPaths),
      ...findPluginSettingsProblems(projectRoot, packageRoot),
      ...findPtahDependencies(projectRoot, packageRoot),
      ...findWorkflowsUsingPtah(projectRoot, packageRoot),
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
  const marketplaceSource =
    settings.values.extraKnownMarketplaces?.[marketplaceName]?.source;
  if (!marketplaceSource) {
    problems.push({
      path: PROJECT_SETTINGS_FILE,
      remedy: `does not declare the ${marketplaceName} marketplace. Add it under extraKnownMarketplaces, as ptah's README shows.`,
    });
  } else {
    problems.push(
      ...findPinProblems(marketplaceSource, marketplaceName, packageRoot),
    );
  }
  if (settings.values.enabledPlugins?.[pluginKey] !== true) {
    problems.push({
      path: PROJECT_SETTINGS_FILE,
      remedy: `does not enable the ptah plugin. Set "enabledPlugins": { "${pluginKey}": true }, as ptah's README shows.`,
    });
  }
  return problems;
}

function findPinProblems(marketplaceSource, marketplaceName, packageRoot) {
  const installedTag = `v${readJson(join(packageRoot, 'package.json')).version}`;
  if (!marketplaceSource.ref) {
    return [
      {
        path: PROJECT_SETTINGS_FILE,
        remedy: `does not pin the ${marketplaceName} marketplace to a release, so the skills follow ptah's main branch while the tools stay at a tag. Add "ref": "${installedTag}" to its source, the release of the ptah tools on this machine, as ptah's README shows.`,
      },
    ];
  }
  if (marketplaceSource.ref === installedTag) return [];
  return [
    {
      path: PROJECT_SETTINGS_FILE,
      remedy: `pins the ${marketplaceName} marketplace to ${marketplaceSource.ref}, but the ptah tools on this machine are ${installedTag}, so the skills and the tools may disagree. Install the tools at the pin${describeInstallCommand(marketplaceSource)}, or move the pin to ${installedTag}.`,
    },
  ];
}

function describeInstallCommand({ repo, ref }) {
  return repo ? `, with npm install -g github:${repo}#${ref}` : '';
}

function findPtahDependencies(projectRoot, packageRoot) {
  const packageName = readJson(join(packageRoot, 'package.json')).name;
  const projectPackage = readProjectPackage(projectRoot);
  return DEPENDENCY_FIELDS.filter((field) =>
    Object.entries(projectPackage[field] ?? {}).some(
      ([name, specifier]) =>
        name === packageName || NAMES_PTAH.test(String(specifier)),
    ),
  ).map((field) => ({
    path: PROJECT_PACKAGE_FILE,
    remedy: `lists ptah in ${field}. Remove it: ${KEEP_PTAH_PER_MACHINE}.`,
  }));
}

// A package.json npm cannot read is npm's to report, not doctor's.
function readProjectPackage(projectRoot) {
  try {
    return readJson(join(projectRoot, PROJECT_PACKAGE_FILE));
  } catch {
    return {};
  }
}

function findWorkflowsUsingPtah(projectRoot, packageRoot) {
  const isUseOfPtah = buildPtahUseCheck(readPtahCommands(packageRoot));
  return listWorkflowFiles(projectRoot)
    .map((path) => ({
      path,
      lineNumbers: findMatchingLines(join(projectRoot, path), isUseOfPtah),
    }))
    .filter(({ lineNumbers }) => lineNumbers.length > 0)
    .map(({ path, lineNumbers }) => ({
      path,
      remedy: `uses ptah on ${describeLines(lineNumbers)}. Take it out: ${KEEP_PTAH_PER_MACHINE}.`,
    }));
}

function listWorkflowFiles(projectRoot) {
  return CONTINUOUS_INTEGRATION_FOLDERS.filter((folder) =>
    existsSync(join(projectRoot, folder)),
  )
    .flatMap((folder) =>
      readdirSync(join(projectRoot, folder), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile() && WORKFLOW_FILE.test(entry.name))
        .map((entry) =>
          relative(projectRoot, join(entry.parentPath, entry.name)),
        ),
    )
    .sort();
}

function describeLines(lineNumbers) {
  return `line${lineNumbers.length === 1 ? '' : 's'} ${lineNumbers.join(', ')}`;
}

// A # starts a comment only outside quotes and at a line's start or after a space.
function removeYamlComment(line) {
  let openQuote = null;
  for (const [index, character] of [...line].entries()) {
    if (openQuote) {
      if (character === openQuote) openQuote = null;
    } else if (QUOTE_MARKS.has(character)) {
      openQuote = character;
    } else if (
      character === COMMENT_MARK &&
      (index === 0 || /\s/.test(line[index - 1]))
    ) {
      return line.slice(0, index);
    }
  }
  return line;
}

function findMatchingLines(workflowPath, isMatch) {
  return readFileSync(workflowPath, 'utf8')
    .split('\n')
    .map((line, index) => ({ line, lineNumber: index + 1 }))
    .filter(({ line }) => isMatch(removeYamlComment(line)))
    .map(({ lineNumber }) => lineNumber);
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
    return `ptah doctor: ${projectName} enables the ptah plugin, keeps ptah out of its package.json and CI, and holds no copy of a ptah skill or tool${describeAllowedCopies(allowedCopies)}.`;
  }
  return [
    `ptah doctor: ${projectName} has ${problems.length} problem${problems.length === 1 ? '' : 's'}:`,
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
    environment: process.env,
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
