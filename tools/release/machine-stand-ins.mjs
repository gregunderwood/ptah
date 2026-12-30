import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

const EXECUTABLE_FILE_MODE = 0o755;
const RELEASE_WITHOUT_UPGRADE = '0.8.1';
const REPOSITORY = 'gregunderwood/ptah';

// Answers as npm does for a global install, for the package in this machine's own folder.
const NPM_STAND_IN = `#!/usr/bin/env node
const { mkdirSync, rmSync, writeFileSync, appendFileSync } = require('node:fs');
const machine = process.env.PTAH_TEST_MACHINE;
const commandArguments = process.argv.slice(2);
if (commandArguments[0] === 'root') {
  console.log(machine + '/npm');
  process.exit(0);
}
appendFileSync(machine + '/commands.log', 'npm ' + commandArguments.join(' ') + '\\n');
if (process.env.PTAH_TEST_NPM_FAILS) {
  console.error('npm error network');
  process.exit(1);
}
const version = commandArguments.at(-1).split('#v')[1];
rmSync(machine + '/npm/ptah', { recursive: true, force: true });
mkdirSync(machine + '/npm/ptah/tools/release', { recursive: true });
if (version !== '${RELEASE_WITHOUT_UPGRADE}') writeFileSync(machine + '/npm/ptah/tools/release/upgrade.mjs', '');
writeFileSync(machine + '/npm/ptah/package.json', JSON.stringify({ version }));
`;

// Refuses what Claude Code refuses: a marketplace at a tag the user's settings do not name.
const CLAUDE_STAND_IN = `#!/usr/bin/env node
const { readFileSync, writeFileSync, appendFileSync } = require('node:fs');
const claudeFolder = process.env.CLAUDE_CONFIG_DIR;
const [, action, ...rest] = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(claudeFolder + '/' + path, 'utf8'));
const write = (path, content) => writeFileSync(claudeFolder + '/' + path, JSON.stringify(content));
appendFileSync(process.env.PTAH_TEST_MACHINE + '/commands.log', 'claude plugin ' + [action, ...rest].join(' ') + '\\n');
if (process.env.PTAH_TEST_CLAUDE === 'does nothing') process.exit(0);
if (process.env.PTAH_TEST_CLAUDE === 'fails') {
  console.error('claude: could not fetch');
  process.exit(1);
}
const fetched = read('plugins/known_marketplaces.json');
if (action === 'marketplace') {
  const ref = rest[1].split('#')[1];
  if (read('settings.json').extraKnownMarketplaces.ptah.source.ref !== ref) {
    console.error("its source doesn't match its extraKnownMarketplaces entry");
    process.exit(1);
  }
  fetched.ptah.source.ref = ref;
  write('plugins/known_marketplaces.json', fetched);
} else {
  const installed = read('plugins/installed_plugins.json');
  for (const plugin of installed.plugins['ptah@ptah']) {
    if (plugin.scope === rest.at(-1)) plugin.version = fetched.ptah.source.ref.slice(1);
  }
  write('plugins/installed_plugins.json', installed);
}
`;

export function marketplaceAt(ref, repo = REPOSITORY) {
  return {
    extraKnownMarketplaces: {
      ptah: { source: { source: 'github', repo, ref } },
    },
  };
}

export function writeJson(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(content, null, 2)}\n`);
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Pins, plugins and tools as one release's install leaves them, all under one folder.
export function writeClaudeFolder(claudeFolder, tag, plugins) {
  writeJson(join(claudeFolder, 'settings.json'), {
    model: 'opus',
    ...marketplaceAt(tag),
  });
  writeJson(
    join(claudeFolder, 'plugins/known_marketplaces.json'),
    marketplaceAt(tag).extraKnownMarketplaces,
  );
  writeJson(join(claudeFolder, 'plugins/installed_plugins.json'), {
    version: 2,
    plugins: { 'ptah@ptah': plugins },
  });
}

export function writeCommandStandIns(machine) {
  const commandsFolder = join(machine, 'commands');
  mkdirSync(commandsFolder, { recursive: true });
  for (const [command, script] of [
    ['npm', NPM_STAND_IN],
    ['claude', CLAUDE_STAND_IN],
  ]) {
    writeFileSync(join(commandsFolder, command), script);
    chmodSync(join(commandsFolder, command), EXECUTABLE_FILE_MODE);
  }
}

// ptah asks GitHub for the tag, so git is pointed at a repository of this machine's own instead.
export function describeMachineEnvironment(machine) {
  return {
    PATH: `${join(machine, 'commands')}${delimiter}${process.env.PATH}`,
    HOME: machine,
    CLAUDE_CONFIG_DIR: join(machine, 'claude'),
    PTAH_TEST_MACHINE: machine,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${join(machine, 'github')}.insteadOf`,
    GIT_CONFIG_VALUE_0: `https://github.com/${REPOSITORY}`,
  };
}

export function publishTags(machine, tags) {
  const repository = join(machine, 'github');
  runGit(machine, 'init', '--quiet', repository);
  commitAll(repository, '--allow-empty');
  tags.forEach((tag) => runGit(repository, 'tag', tag));
}

export function commitAll(repository, ...options) {
  runGit(repository, 'add', '--all');
  runGit(
    repository,
    '-c',
    'user.name=Notes',
    '-c',
    'user.email=notes@example.com',
    'commit',
    '--quiet',
    '--message=start',
    ...options,
  );
}

export function runGit(folder, ...gitArguments) {
  const outcome = spawnSync('git', ['-C', folder, ...gitArguments], {
    encoding: 'utf8',
  });
  if (outcome.status !== 0) throw new Error(outcome.stderr);
  return outcome.stdout;
}
