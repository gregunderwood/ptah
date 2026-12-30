import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeClaudeFolder } from '../release/machine-stand-ins.mjs';
import { describeExamination, examineProject } from './doctor.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PTAH = join(PACKAGE_ROOT, 'bin/ptah');
const FIXTURES = join(PACKAGE_ROOT, 'tools/doctor/fixtures');
const PROJECT_SETTINGS_FILE = '.claude/settings.json';

const INSTALLED_TAG = `v${JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version}`;

let scratchFolders = [];

afterEach(() => {
  for (const folder of scratchFolders) {
    rmSync(folder, { recursive: true, force: true });
  }
  scratchFolders = [];
});

// Reads an empty Claude folder unless given one, so this machine's own pins never decide a result.
function runDoctorIn(projectRoot, environment = {}) {
  return spawnSync(PTAH, ['doctor'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PTAH_PROJECT_ROOT: projectRoot,
      CLAUDE_CONFIG_DIR: makeScratchFolder(),
      ...environment,
    },
  });
}

function writeFiles(root, filesByPath) {
  for (const [path, content] of Object.entries(filesByPath)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

function settingsPinnedTo(source) {
  return {
    extraKnownMarketplaces: { ptah: { source } },
    enabledPlugins: { 'ptah@ptah': true },
  };
}

function makeScratchFolder() {
  const folder = mkdtempSync(join(tmpdir(), 'ptah-doctor-'));
  scratchFolders.push(folder);
  return folder;
}

// A copy whose marketplace is pinned to the release under test, so a version bump needs no fixture edit.
function copyPinnedFixture(fixturePath, projectRoot) {
  cpSync(fixturePath, projectRoot, { recursive: true });
  const settingsPath = join(projectRoot, PROJECT_SETTINGS_FILE);
  if (!existsSync(settingsPath)) return projectRoot;
  const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
  const marketplaceSource = settings.extraKnownMarketplaces?.ptah?.source;
  if (marketplaceSource) marketplaceSource.ref = INSTALLED_TAG;
  writeFileSync(settingsPath, JSON.stringify(settings));
  return projectRoot;
}

function copyPinnedFixtureToScratch(fixturePath) {
  return copyPinnedFixture(
    fixturePath,
    join(makeScratchFolder(), basename(fixturePath)),
  );
}

describe('ptah doctor', () => {
  it('passes a project that enables the plugin and keeps only its own skills and tools', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'clean')),
    );
    assert.equal(outcome.status, 0);
    assert.equal(
      outcome.stdout,
      'ptah doctor: clean enables the ptah plugin, keeps ptah out of its package.json and CI, and holds no copy of a ptah skill or tool.\n',
    );
  });

  it("passes ptah's own fixture project", () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(PACKAGE_ROOT, 'fixture')),
    );
    assert.equal(outcome.status, 0, outcome.stderr);
  });

  it('fails a project holding a skill named like one the plugin ships, naming it and what to do', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'copied-skill')),
    );
    assert.equal(outcome.status, 1);
    assert.match(outcome.stderr, /copied-skill has 1 problem:/);
    assert.match(
      outcome.stderr,
      /\.claude\/skills\/review-round: a copy of the ptah:review-round skill\. Delete it, .* propose any change to it in a ptah issue\./,
    );
  });

  it('fails a project holding a tool at the path the package ships it, naming it and what to do', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'copied-tool')),
    );
    assert.equal(outcome.status, 1);
    assert.match(
      outcome.stderr,
      /tools\/showcase\/deck\.mjs: a copy of ptah's tools\/showcase\/deck\.mjs\. Delete it/,
    );
  });

  it('fails a project whose checked-in settings neither declare the marketplace nor enable the plugin', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'plugin-not-enabled')),
    );
    assert.equal(outcome.status, 1);
    assert.match(
      outcome.stderr,
      /\.claude\/settings\.json: does not declare the ptah marketplace/,
    );
    assert.match(
      outcome.stderr,
      /\.claude\/settings\.json: does not enable the ptah plugin\. Set "enabledPlugins": \{ "ptah@ptah": true \}/,
    );
  });

  it('names every problem of a drifted project, including settings it never committed', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'drifted')),
    );
    assert.equal(outcome.status, 1);
    assert.deepEqual(
      outcome.stderr
        .split('\n')
        .filter((line) => line.startsWith('  '))
        .map((line) => line.trim().split(':')[0]),
      [
        '.claude/skills/review-round',
        'tools/pr-screenshots.sh',
        'tools/showcase/deck.mjs',
        '.claude/settings.json',
      ],
    );
    assert.match(outcome.stderr, /\.claude\/settings\.json: missing/);
  });

  it('fails a marketplace pinned to no release, naming the tag of the tools it runs from', () => {
    const projectRoot = makeScratchFolder();
    writeFiles(projectRoot, {
      '.claude/settings.json': JSON.stringify(
        settingsPinnedTo({ source: 'github', repo: 'gregunderwood/ptah' }),
      ),
    });
    const { problems } = examineProject({ projectRoot });
    assert.deepEqual(
      problems.map((problem) => problem.path),
      [PROJECT_SETTINGS_FILE],
    );
    assert.match(
      problems[0].remedy,
      new RegExp(
        `^does not pin the ptah marketplace to a release.* Add "ref": "${INSTALLED_TAG}" to its source`,
      ),
    );
  });

  it('names settings that are JSON but not an object', () => {
    const projectRoot = makeScratchFolder();
    writeFiles(projectRoot, { '.claude/settings.json': 'null' });
    const { problems } = examineProject({ projectRoot });
    assert.equal(problems.length, 1);
    assert.match(problems[0].remedy, /^is not a JSON object/);
  });

  it('names settings that are not JSON', () => {
    const projectRoot = makeScratchFolder();
    writeFiles(projectRoot, {
      '.claude/settings.json': '{ "enabledPlugins": ',
    });
    const { problems } = examineProject({ projectRoot });
    assert.equal(problems.length, 1);
    assert.match(problems[0].remedy, /^cannot be read as JSON/);
  });
});

describe('what doctor counts as ptah in CI', () => {
  const KEEP_PER_MACHINE =
    /ptah is installed once per machine and runs only in the project's local gate, never in CI/;

  it('fails a project that lists ptah in package.json and runs it in a workflow, naming the line', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'runs-in-ci')),
    );
    assert.equal(outcome.status, 1);
    assert.match(
      outcome.stderr,
      /  package\.json: lists ptah in devDependencies\. Remove it: /,
    );
    assert.match(
      outcome.stderr,
      /  \.github\/workflows\/gate\.yml: names ptah on line 14\. Take it out: /,
    );
    assert.match(outcome.stderr, KEEP_PER_MACHINE);
  });

  it('finds ptah under another name, by the git specifier it is installed from', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      'package.json': JSON.stringify({
        optionalDependencies: { 'cycle-tools': 'github:gregunderwood/ptah' },
      }),
    });
    assert.deepEqual(
      examineProject({ projectRoot }).problems.map(({ path, remedy }) => [
        path,
        remedy.split('.')[0],
      ]),
      [['package.json', 'lists ptah in optionalDependencies']],
    );
  });

  it("reads a composite action's steps as well as the workflows, and passes over comments", () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      '.github/workflows/release.yml':
        '# Never install ptah here.\non: push\njobs:\n  test:\n    steps:\n      - run: npm test # ptah runs on each machine, not here\n',
      '.github/actions/install/action.yaml':
        'runs:\n  using: composite\n  steps:\n    - run: npm install -g github:gregunderwood/ptah\n',
    });
    assert.deepEqual(
      examineProject({ projectRoot }).problems.map(({ path, remedy }) => [
        path,
        remedy.split('.')[0],
      ]),
      [['.github/actions/install/action.yaml', 'names ptah on line 4']],
    );
  });

  it('reads past a # inside quotes, which does not start a comment', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      '.github/workflows/gate.yml':
        'steps:\n  - run: echo "## Gate #1" >> "$GITHUB_STEP_SUMMARY" && ptah doctor\n',
    });
    assert.match(
      examineProject({ projectRoot }).problems[0].remedy,
      /^names ptah on line 2\./,
    );
  });

  it('names every line of a workflow that names ptah', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      '.github/workflows/gate.yml':
        'steps:\n  - run: npm install -g github:gregunderwood/ptah\n  - run: ptah doctor\n',
    });
    assert.match(
      examineProject({ projectRoot }).problems[0].remedy,
      /^names ptah on lines 2, 3\./,
    );
  });

  it('leaves a package.json that is not JSON to npm', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, { 'package.json': '{ "devDependencies": ' });
    assert.deepEqual(examineProject({ projectRoot }).problems, []);
  });
});

describe('what doctor counts as a copy', () => {
  it('reads the skills and tools from the package it runs from, so new ones are covered without a change', () => {
    const packageFolder = makeScratchFolder();
    const packageRoot = join(packageFolder, 'package');
    cpSync(
      join(PACKAGE_ROOT, 'package.json'),
      join(packageRoot, 'package.json'),
    );
    cpSync(
      join(PACKAGE_ROOT, '.claude-plugin'),
      join(packageRoot, '.claude-plugin'),
      { recursive: true },
    );
    cpSync(
      join(PACKAGE_ROOT, 'plugins/ptah/.claude-plugin'),
      join(packageRoot, 'plugins/ptah/.claude-plugin'),
      { recursive: true },
    );
    writeFiles(packageRoot, {
      'plugins/ptah/skills/tidy-up/SKILL.md': 'A skill added later.',
      'tools/tidy/sweep.sh': 'A tool added later.',
    });
    const projectRoot = join(packageFolder, 'project');
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      '.claude/skills/tidy-up/SKILL.md': 'A copy.',
      'tools/tidy/sweep.sh': 'A copy.',
    });
    const { problems } = examineProject({ projectRoot, packageRoot });
    assert.deepEqual(
      problems.map((problem) => problem.path),
      ['.claude/skills/tidy-up', 'tools/tidy/sweep.sh'],
    );
  });

  it("does not count ptah's own files as copies of themselves", () => {
    const { problems } = examineProject({ projectRoot: PACKAGE_ROOT });
    assert.deepEqual(
      problems.filter((problem) => problem.path !== PROJECT_SETTINGS_FILE),
      [],
    );
  });

  it('does not count a symlink into the installed package as a copy', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    mkdirSync(join(projectRoot, 'tools/showcase'), { recursive: true });
    symlinkSync(
      join(PACKAGE_ROOT, 'plugins/ptah/skills/review-round'),
      join(projectRoot, '.claude/skills/review-round'),
    );
    symlinkSync(
      join(PACKAGE_ROOT, 'tools/showcase/deck.mjs'),
      join(projectRoot, 'tools/showcase/deck.mjs'),
    );
    assert.deepEqual(examineProject({ projectRoot }).problems, []);
  });

  it("counts only the tools the package ships, so ptah's checkout and an install agree", () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      'tools/showcase/deck.test.mjs': 'A test the package does not ship.',
      'tools/doctor/fixtures/clean/.claude/settings.json':
        'A fixture file in a dot-folder.',
      'tools/doctor/fixtures/clean/tools/release.sh':
        'A fixture it does not ship.',
    });
    assert.deepEqual(examineProject({ projectRoot }).problems, []);
  });

  it('names an allowed copy that is no longer there, so the exemption does not linger', () => {
    const { problems } = examineProject({
      projectRoot: copyPinnedFixtureToScratch(join(FIXTURES, 'clean')),
      allowedCopies: ['tools/lib/console.sh'],
    });
    assert.deepEqual(
      problems.map((problem) => problem.path),
      ['ptah.config'],
    );
    assert.match(
      problems[0].remedy,
      /names tools\/lib\/console\.sh, which is not a copy/,
    );
  });

  it("passes a copy the project's ptah.config allows, and says so", () => {
    const examination = examineProject({
      projectRoot: copyPinnedFixtureToScratch(join(FIXTURES, 'copied-tool')),
      allowedCopies: ['./tools/showcase/deck.mjs'],
    });
    assert.deepEqual(examination, {
      problems: [],
      allowedCopies: ['tools/showcase/deck.mjs'],
    });
    assert.equal(
      describeExamination('copied-tool', examination),
      'ptah doctor: copied-tool enables the ptah plugin, keeps ptah out of its package.json and CI, and holds no copy of a ptah skill or tool beyond the 1 its ptah.config allows: tools/showcase/deck.mjs.',
    );
  });

  it('reads the allowed copies from the project ptah.config', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'copied-tool'), projectRoot);
    writeFiles(projectRoot, {
      'ptah.config.json': JSON.stringify({
        name: 'notes-app',
        evidenceKinds: ['terminal'],
        gate: { commands: ['npm test'] },
        media: { stackName: 'notes-pr-media', region: 'us-east-2' },
        repository: 'notes-app',
        doctor: { allowedCopies: ['tools/showcase/deck.mjs'] },
      }),
    });
    const outcome = runDoctorIn(projectRoot);
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.match(outcome.stdout, /beyond the 1 its ptah\.config allows/);
  });
});

describe('one release of ptah, in every place that names one', () => {
  const NEWER_TAG = 'v99.0.0';

  function writePinnedProject(ref) {
    const projectRoot = makeScratchFolder();
    writeFiles(projectRoot, {
      [PROJECT_SETTINGS_FILE]: JSON.stringify(
        settingsPinnedTo({ source: 'github', repo: 'gregunderwood/ptah', ref }),
      ),
    });
    return projectRoot;
  }

  function writeClaudeFolderAt(tag, plugins) {
    const claudeFolder = makeScratchFolder();
    writeClaudeFolder(claudeFolder, tag, plugins);
    return claudeFolder;
  }

  function pluginAt(tag, details = { scope: 'user' }) {
    return { ...details, version: tag.slice(1) };
  }

  it('passes when the tools, both pins and the plugin agree', () => {
    const outcome = runDoctorIn(
      copyPinnedFixtureToScratch(join(FIXTURES, 'clean')),
      {
        CLAUDE_CONFIG_DIR: writeClaudeFolderAt(INSTALLED_TAG, [
          pluginAt(INSTALLED_TAG),
        ]),
      },
    );
    assert.equal(outcome.status, 0, outcome.stderr);
  });

  it('fails when any one of them is behind, naming each and the command that moves them', () => {
    const projectRoot = writePinnedProject(INSTALLED_TAG);
    for (const [userTag, pluginTag] of [
      ['v0.1.9', INSTALLED_TAG],
      [INSTALLED_TAG, 'v0.1.9'],
    ]) {
      const claudeFolder = writeClaudeFolderAt(userTag, [pluginAt(pluginTag)]);
      const { problems } = examineProject({ projectRoot, claudeFolder });
      assert.deepEqual(problems, [
        {
          path: 'ptah',
          remedy: `is at more than one release here, so the skills and the tools may disagree: the tools: ${INSTALLED_TAG}; this project's pin: ${INSTALLED_TAG}; your pin in ${join(claudeFolder, 'settings.json')}: ${userTag}; the plugin installed at user scope: ${pluginTag}. Run ptah upgrade ${INSTALLED_TAG} --apply, then restart Claude Code; without --apply it only shows what would move.`,
        },
      ]);
    }
  });

  it('says to move a pin that takes ptah from elsewhere by hand, since ptah upgrade refuses it', () => {
    const projectRoot = writePinnedProject(INSTALLED_TAG);
    const claudeFolder = makeScratchFolder();
    writeFiles(claudeFolder, {
      'settings.json': JSON.stringify({
        extraKnownMarketplaces: {
          ptah: { source: { source: 'directory', path: '/srv/ptah' } },
        },
      }),
    });
    const [{ remedy }] = examineProject({ projectRoot, claudeFolder }).problems;
    assert.match(
      remedy,
      /ptah upgrade leaves your pin in .* alone, since it takes ptah from a directory source\. Point it at gregunderwood\/ptah and a release by hand/,
    );
    assert.doesNotMatch(remedy, /[Rr]un ptah upgrade/);
  });

  it('moves the machine up to a project pinned to a newer release', () => {
    const { problems } = examineProject({
      projectRoot: writePinnedProject(NEWER_TAG),
    });
    assert.equal(problems.length, 1);
    assert.match(problems[0].remedy, /Run ptah upgrade v99\.0\.0 --apply/);
  });

  it('offers both ways when the project is behind the tools', () => {
    const { problems } = examineProject({
      projectRoot: writePinnedProject('v0.1.9'),
    });
    assert.equal(problems.length, 1);
    assert.ok(
      problems[0].remedy.includes(`Run ptah upgrade ${INSTALLED_TAG} --apply`),
    );
    assert.match(
      problems[0].remedy,
      /for every project on it, with ptah upgrade v0\.1\.9 --apply\.$/,
    );
  });

  it('counts a plugin installed for this project, and none installed for another', () => {
    const projectRoot = writePinnedProject(INSTALLED_TAG);
    const findProblemsWithPluginFor = (projectPath) =>
      examineProject({
        projectRoot,
        claudeFolder: writeClaudeFolderAt(INSTALLED_TAG, [
          pluginAt('v0.1.9', { scope: 'project', projectPath }),
        ]),
      }).problems;
    assert.deepEqual(findProblemsWithPluginFor(makeScratchFolder()), []);
    assert.equal(findProblemsWithPluginFor(projectRoot).length, 1);
  });
});
