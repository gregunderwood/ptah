import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findProjectRoot } from '../config/project-root.mjs';
import {
  PLUGIN_KEY,
  findClaudeFolder,
  findProjectSettingsPath,
  findUserSettingsPath,
  readFetchedTag,
  readInstalledPlugins,
  readMarketplaceSource,
} from './claude-pins.mjs';
import {
  findDocLines,
  findUncommittedMoves,
  moveDocLines,
  movePin,
} from './pinned-files.mjs';
import {
  PTAH_REPOSITORY,
  isOlderTag,
  isReleaseTag,
  tagOfVersion,
} from './release-tags.mjs';

const USAGE = `Usage:
  ptah upgrade <tag>           shows what moving ptah to that release would change, and changes nothing
  ptah upgrade <tag> --apply   moves the tools, your pin, the plugin and this project's pin and docs`;
const APPLY_OPTION = '--apply';
const UPGRADE_TOOL = 'tools/release/upgrade.mjs';
const REPOSITORY_URL = `https://github.com/${PTAH_REPOSITORY}`;
const MOVE_BY_HAND_GUIDE = `${REPOSITORY_URL}#moving-by-hand`;
const EXIT_USAGE = 2;

class UsageError extends Error {}

function parseArguments(commandArguments) {
  const shouldApply = commandArguments.includes(APPLY_OPTION);
  const [tag, ...extraArguments] = commandArguments.filter(
    (argument) => argument !== APPLY_OPTION,
  );
  if (!tag || extraArguments.length > 0) throw new UsageError(USAGE);
  if (!isReleaseTag(tag)) {
    throw new UsageError(
      `${tag} is not a release tag, such as v0.9.0.\n${USAGE}`,
    );
  }
  return { tag, shouldApply };
}

function readMachine() {
  const projectRoot = findProjectRootIfAny();
  const claudeFolder = findClaudeFolder();
  const userSettingsPath = findUserSettingsPath(claudeFolder);
  const projectSettingsPath =
    projectRoot && findProjectSettingsPath(projectRoot);
  return {
    projectRoot,
    userSettingsPath,
    projectSettingsPath,
    toolsTag: readInstalledToolsTag(),
    userSource: readMarketplaceSource(userSettingsPath),
    projectSource:
      projectSettingsPath && readMarketplaceSource(projectSettingsPath),
    fetchedTag: readFetchedTag(claudeFolder),
    plugins: readInstalledPlugins(claudeFolder, projectRoot),
  };
}

function findProjectRootIfAny() {
  try {
    return findProjectRoot();
  } catch {
    return null;
  }
}

function findInstalledToolsFolder() {
  return join(readOutput('npm', ['root', '--global']), 'ptah');
}

function readInstalledToolsTag() {
  const packageFile = join(findInstalledToolsFolder(), 'package.json');
  if (!existsSync(packageFile)) return null;
  return tagOfVersion(JSON.parse(readFileSync(packageFile, 'utf8')).version);
}

function requirePtahsOwnMarketplace({
  userSource,
  userSettingsPath,
  projectSource,
  projectSettingsPath,
}) {
  for (const [source, settingsPath] of [
    [userSource, userSettingsPath],
    [projectSource, projectSettingsPath],
  ]) {
    if (source && source.repo !== PTAH_REPOSITORY) {
      throw new Error(
        `${settingsPath} takes the ptah marketplace from ${source.repo ?? source.source}, not from ${PTAH_REPOSITORY}, so nothing was changed. Move that one by hand.`,
      );
    }
  }
}

function requirePublishedTag(tag) {
  const outcome = spawnSync(
    'git',
    ['ls-remote', '--exit-code', REPOSITORY_URL, `refs/tags/${tag}`],
    { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
  );
  if (outcome.status === 0) return;
  throw new Error(
    outcome.stderr.trim()
      ? `could not ask ${REPOSITORY_URL} for its tags, so nothing was changed: ${outcome.stderr.trim()}`
      : `${REPOSITORY_URL} has no tag ${tag}, so nothing was changed.`,
  );
}

// In the order they run: the install that can fail goes first, and Claude Code refuses a tag its settings do not name yet.
function planSteps(machine, tag) {
  return [
    ...planTools(machine, tag),
    ...planUserPin(machine, tag),
    ...planProject(machine, tag),
    ...planPlugin(machine, tag),
  ];
}

function planTools({ toolsTag }, tag) {
  if (toolsTag === tag) return [];
  return [
    planCommand(`the tools, ${describeMove(toolsTag, tag)}`, [
      'npm',
      'install',
      '--global',
      `github:${PTAH_REPOSITORY}#${tag}`,
    ]),
  ];
}

function planUserPin({ userSource, userSettingsPath }, tag) {
  if (!userSource || userSource.ref === tag) return [];
  return [
    {
      description: `your pin, ${describeMove(userSource.ref, tag)}, in ${userSettingsPath}`,
      run: () => movePin(userSettingsPath, tag),
    },
  ];
}

// The docs go before the pin, since a second run finds them by the tag the pin still names.
function planProject({ projectRoot, projectSource, projectSettingsPath }, tag) {
  if (!projectSource || projectSource.ref === tag) return [];
  const pinnedTag = projectSource.ref;
  const docLines = isReleaseTag(pinnedTag)
    ? findDocLines(projectRoot, pinnedTag)
    : [];
  return [
    ...docLines.map((docLine) => ({
      description: `this project's docs, ${describeMove(pinnedTag, tag)}, on line ${docLine.lineNumber} of ${docLine.path}: ${docLine.line.trim()}`,
      projectFile: docLine.path,
      run: () => moveDocLines(projectRoot, [docLine], pinnedTag, tag),
    })),
    {
      description: `this project's pin, ${describeMove(pinnedTag, tag)}, in ${projectSettingsPath}`,
      projectFile: relative(projectRoot, projectSettingsPath),
      run: () => movePin(projectSettingsPath, tag),
    },
  ];
}

function planPlugin({ plugins, fetchedTag, projectRoot }, tag) {
  const lateInstalls = plugins.filter((plugin) => plugin.tag !== tag);
  if (lateInstalls.length === 0) return [];
  const fetch =
    fetchedTag === tag
      ? []
      : [
          planCommand(`Claude Code's copy, ${describeMove(fetchedTag, tag)}`, [
            'claude',
            'plugin',
            'marketplace',
            'add',
            `${PTAH_REPOSITORY}#${tag}`,
          ]),
        ];
  return [
    ...fetch,
    ...lateInstalls.map((plugin) =>
      planCommand(
        `the plugin at ${plugin.scope} scope, ${describeMove(plugin.tag, tag)}`,
        ['claude', 'plugin', 'update', PLUGIN_KEY, '--scope', plugin.scope],
        projectRoot,
      ),
    ),
  ];
}

function planCommand(subject, command, folder) {
  return {
    description: `${subject}, with ${command.join(' ')}`,
    run: () => runCommand(command, folder),
  };
}

function describeMove(previousTag, tag) {
  return previousTag ? `${previousTag} to ${tag}` : `to ${tag}`;
}

function runCommand([command, ...commandArguments], folder) {
  const outcome = spawnSync(command, commandArguments, {
    cwd: folder ?? undefined,
    encoding: 'utf8',
  });
  if (outcome.error) throw outcome.error;
  if (outcome.status !== 0) {
    throw new Error((outcome.stderr || outcome.stdout).trim());
  }
}

function readOutput(command, commandArguments) {
  const outcome = spawnSync(command, commandArguments, { encoding: 'utf8' });
  if (outcome.status !== 0) {
    throw new Error(
      `${command} ${commandArguments.join(' ')} failed: ${(outcome.stderr ?? outcome.error?.message ?? '').trim()}`,
    );
  }
  return outcome.stdout.trim();
}

function showSteps(steps, machine, tag) {
  console.log(`ptah upgrade ${tag} would move, and has not moved:`);
  steps.forEach(({ description }) => console.log(`  ${description}`));
  warnAboutOlderTag(machine, tag);
  console.log(
    `Nothing has changed. To move them: ptah upgrade ${tag} ${APPLY_OPTION}`,
  );
}

function applySteps(steps, tag) {
  for (const [index, { description, run }] of steps.entries()) {
    try {
      run();
    } catch (error) {
      throw new Error(
        `stopped at ${description}\n${error.message}\n${index} of ${steps.length} steps are done. ${describeHowToFinish(steps.slice(index), tag)}`,
      );
    }
    console.log(`  moved ${description}`);
  }
}

// The tools this machine now has can be an older release, from before ptah upgrade.
function describeHowToFinish(stepsLeft, tag) {
  if (existsSync(join(findInstalledToolsFolder(), UPGRADE_TOOL))) {
    return `Once that is put right, run ptah upgrade ${tag} ${APPLY_OPTION} again, which does only what is left.`;
  }
  return [
    `The tools are now at ${readInstalledToolsTag()}, which has no ptah upgrade. Once that is put right, finish by hand, as ${MOVE_BY_HAND_GUIDE} shows. What is left:`,
    ...stepsLeft.map(({ description }) => `  ${description}`),
  ].join('\n');
}

function requireEverythingMoved(tag) {
  const stepsLeft = planSteps(readMachine(), tag);
  if (stepsLeft.length === 0) return;
  throw new Error(
    [
      `every step ran without an error, but this machine still has these to move to ${tag}:`,
      ...stepsLeft.map(({ description }) => `  ${description}`),
    ].join('\n'),
  );
}

// An earlier run that stopped part way can have moved files this one had no step for.
function describeProjectChanges(steps, { projectRoot }, tag) {
  const changedFiles = new Set([
    ...(projectRoot ? findUncommittedMoves(projectRoot, tag) : []),
    ...steps.map(({ projectFile }) => projectFile).filter(Boolean),
  ]);
  if (changedFiles.size === 0) return [];
  return [
    `This project's changes are not committed: ${[...changedFiles].join(', ')}. Open them as a PR.`,
  ];
}

function warnAboutOlderTag({ toolsTag }, tag) {
  if (!isOlderTag(tag, toolsTag)) return;
  console.log(
    `${tag} is older than the tools here, ${toolsTag}, and every project on this machine shares them.`,
  );
}

function describeWhatIsMissing({ userSource, projectSource, plugins }) {
  return [
    !userSource && 'Your Claude Code settings do not pin ptah.',
    plugins.length === 0 &&
      "The ptah plugin is not installed; ptah's README says how.",
    !projectSource && 'There is no project here that pins ptah.',
  ].filter(Boolean);
}

function main() {
  const { tag, shouldApply } = parseArguments(process.argv.slice(2));
  const machine = readMachine();
  requirePtahsOwnMarketplace(machine);
  requirePublishedTag(tag);
  const steps = planSteps(machine, tag);
  if (steps.length === 0) {
    console.log(`Everything found here is already at ${tag}.`);
  } else if (shouldApply) {
    warnAboutOlderTag(machine, tag);
    applySteps(steps, tag);
    requireEverythingMoved(tag);
    console.log(
      `Everything found here is at ${tag}. Restart Claude Code, since a running session keeps the plugin it started with.`,
    );
    describeProjectChanges(steps, machine, tag).forEach((line) =>
      console.log(line),
    );
  } else {
    showSteps(steps, machine, tag);
  }
  describeWhatIsMissing(machine).forEach((line) => console.log(line));
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  try {
    main();
  } catch (error) {
    console.error(
      error instanceof UsageError
        ? error.message
        : `ptah upgrade: ${error.message}`,
    );
    process.exit(error instanceof UsageError ? EXIT_USAGE : 1);
  }
}
