import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  chmodSync,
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
import { readPtahCommands } from './ptah-uses.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const PTAH = join(PACKAGE_ROOT, 'bin/ptah');
const FIXTURES = join(PACKAGE_ROOT, 'tools/doctor/fixtures');
const PROJECT_SETTINGS_FILE = '.claude/settings.json';

const MANY_OPTIONS = 40;
const DOCTOR_TIME_LIMIT_MILLISECONDS = 10_000;
const NO_ACCESS_MODE = 0o000;
const OWNER_ACCESS_MODE = 0o700;
const NX_ROOT_VARIABLE = 'NX_WORKSPACE_ROOT_PATH';
const INSTALLED_TAG = `v${JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version}`;

let scratchFolders = [];

afterEach(() => {
  for (const folder of scratchFolders) {
    rmSync(folder, { recursive: true, force: true });
  }
  scratchFolders = [];
});

// Reads an empty Claude folder unless given one, so this machine's own pins never decide a result.
function runDoctorIn(projectRoot, environment = {}, timeout = undefined) {
  const inherited = { ...process.env };
  delete inherited[NX_ROOT_VARIABLE];
  return spawnSync(PTAH, ['doctor'], {
    encoding: 'utf8',
    timeout,
    env: {
      ...inherited,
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

describe('nx in the checkout doctor runs in', () => {
  function findProblemsWithNxAt(projectRoot, nxRoot) {
    return examineProject({
      projectRoot,
      environment: { [NX_ROOT_VARIABLE]: nxRoot },
    }).problems;
  }

  function makeNxProject() {
    const projectRoot = copyPinnedFixtureToScratch(join(FIXTURES, 'clean'));
    writeFiles(projectRoot, { 'nx.json': '{}' });
    return projectRoot;
  }

  it('fails while the variable points at another checkout, saying how to clear it', () => {
    const projectRoot = makeNxProject();
    const mainCheckout = makeScratchFolder();
    const outcome = runDoctorIn(projectRoot, {
      [NX_ROOT_VARIABLE]: mainCheckout,
    });
    assert.equal(outcome.status, 1);
    assert.ok(
      outcome.stderr.includes(
        `NX_WORKSPACE_ROOT_PATH: is ${mainCheckout}, outside this checkout, so nx here builds and tests that folder`,
      ),
      outcome.stderr,
    );
    assert.match(
      outcome.stderr,
      /in the same command as nx, as in unset NX_WORKSPACE_ROOT_PATH && npx nx run-many,/,
    );
  });

  it('fails on a checkout whose path only starts like this one', () => {
    const projectRoot = makeNxProject();
    assert.equal(
      findProblemsWithNxAt(projectRoot, `${projectRoot}-main`).length,
      1,
    );
  });

  it('fails on another worktree kept inside this checkout', () => {
    const projectRoot = makeNxProject();
    const nestedWorktree = '.claude/worktrees/other-branch';
    writeFiles(projectRoot, {
      [`${nestedWorktree}/.git`]: 'gitdir: elsewhere',
      [`${nestedWorktree}/web/nx.json`]: '{}',
    });
    for (const nxRoot of [nestedWorktree, `${nestedWorktree}/web`]) {
      assert.equal(
        findProblemsWithNxAt(projectRoot, join(projectRoot, nxRoot)).length,
        1,
        nxRoot,
      );
    }
  });

  it('fails where only a folder of the project is an nx workspace', () => {
    const projectRoot = copyPinnedFixtureToScratch(join(FIXTURES, 'clean'));
    writeFiles(projectRoot, { 'web/nx.json': '{}' });
    assert.equal(
      findProblemsWithNxAt(projectRoot, makeScratchFolder()).length,
      1,
    );
  });

  it('passes in a project without nx, whatever its packages or other worktrees hold', () => {
    const projectRoot = copyPinnedFixtureToScratch(join(FIXTURES, 'clean'));
    writeFiles(projectRoot, {
      'node_modules/notes/nx.json': '{}',
      'worktrees/other-branch/.git': 'gitdir: elsewhere',
      'worktrees/other-branch/nx.json': '{}',
    });
    assert.deepEqual(
      findProblemsWithNxAt(projectRoot, makeScratchFolder()),
      [],
    );
  });

  it('passes over a folder it may not read, in a project without nx', () => {
    const projectRoot = copyPinnedFixtureToScratch(join(FIXTURES, 'clean'));
    const lockedFolder = join(projectRoot, 'database');
    mkdirSync(lockedFolder);
    chmodSync(lockedFolder, NO_ACCESS_MODE);
    try {
      const problems = findProblemsWithNxAt(projectRoot, makeScratchFolder());
      assert.deepEqual(problems, []);
    } finally {
      chmodSync(lockedFolder, OWNER_ACCESS_MODE);
    }
  });

  it('passes when it is unset, or names this checkout or a workspace inside it', () => {
    const projectRoot = makeNxProject();
    writeFiles(projectRoot, { '.git': 'gitdir: main', 'web/nx.json': '{}' });
    const linkToProject = join(makeScratchFolder(), 'linked-checkout');
    symlinkSync(projectRoot, linkToProject);
    for (const nxRoot of [
      undefined,
      '',
      projectRoot,
      `${projectRoot}/`,
      linkToProject,
      join(projectRoot, 'web'),
    ]) {
      assert.deepEqual(findProblemsWithNxAt(projectRoot, nxRoot), [], nxRoot);
    }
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
      /  \.github\/workflows\/gate\.yml: uses ptah on line 14\. Take it out: /,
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
      [['.github/actions/install/action.yaml', 'uses ptah on line 4']],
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
      /^uses ptah on line 2\./,
    );
  });

  it('names every line of a workflow that uses ptah', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, {
      '.github/workflows/gate.yml':
        'steps:\n  - run: npm install -g github:gregunderwood/ptah\n  - run: ptah doctor\n',
    });
    assert.match(
      examineProject({ projectRoot }).problems[0].remedy,
      /^uses ptah on lines 2, 3\./,
    );
  });

  it('passes a workflow that only names ptah among other projects', () => {
    assert.deepEqual(
      [
        'for project in notes-app ptah; do gh repo view "$project"; done',
        'for project in ptah notes-app; do gh repo view "$project"; done',
        'projects: [notes-app, ptah]',
        '- ptah',
        "repository: ['gregunderwood/notes-app', 'gregunderwood/ptah']",
        'npm ci && echo "the ptah project"',
        '- name: Check that ptah doctor stays local',
        'run: npx ptah-notes video',
        'run: npx prettier --check ptah.config.json',
        'run: npx nx run-many -p ptah,web',
        'run: npx cypress run --spec ptah/notes.cy.ts',
        'run: npx -w ptah prettier --check .',
        'run: npm install --prefix ptah',
        'run: npm install --registry https://registry.example.com/ptah',
        'run: npm install @notes/ptah gregunderwood/ptah-notes',
        'run: npm install https://github.com/gregunderwood/ptah-notes.git',
        'run: npm install ptah.config.json notes@ptah',
        'run: npx gh-lists --repo gregunderwood/ptah',
        'run: npx prettier --check docs/ptah',
        'run: npm ci && gh issue list --repo https://github.com/gregunderwood/ptah',
        'run: gh issue list --repo gregunderwood/ptah --limit 5',
        'run: gh issue list --repo gregunderwood/ptah',
      ].filter(isRefusedInWorkflow),
      [],
    );
  });

  it('fails each way a workflow installs, fetches or runs ptah', () => {
    assert.deepEqual(
      [
        'run: ptah doctor',
        'run: npm test && ptah plan check plan.json',
        'run: "$HOME/bin/ptah" --version',
        "- run: bash -c 'ptah present stale 12'",
        'run: npx ptah',
        'run: npx --yes ptah@latest doctor',
        'run: npx --package ptah notes',
        'run: npx --package=ptah@1.2.3 notes',
        'run: npx --registry https://registry.example.com -p ptah notes',
        'run: npm exec -- ptah',
        'run: npm install -g ptah',
        'run: npm install --global prettier "ptah"',
        'run: yarn global add ptah',
        'run: npm install -g gregunderwood/ptah',
        'run: npm install -g "gregunderwood/ptah#v0.9.0"',
        'run: npm install -g https://github.com/gregunderwood/ptah.git',
        'run: npm install -g https://github.com/gregunderwood/ptah.git#v0.9.0',
        'run: npm install -g https://github.com/gregunderwood/ptah',
        'run: npm install -g git@github.com:gregunderwood/ptah.git',
        'run: npm install -g ssh://git@github.com/gregunderwood/ptah.git',
        'run: npm install -g tools@gregunderwood/ptah',
        'run: npm install -g tools@npm:ptah@1.2.3',
        'run: npx gregunderwood/ptah',
        'run: npx --yes gregunderwood/ptah#v0.9.0 doctor',
        'run: npx -p gregunderwood/ptah notes',
        'run: npx --package=https://github.com/gregunderwood/ptah.git notes',
        'run: pnpm dlx gregunderwood/ptah',
        'run: npm --silent i ptah@1.2.3',
        'run: pnpm dlx ptah',
        'PTAH_SOURCE: github:gregunderwood/ptah#v0.9.0',
        'run: npm i git+https://github.com/gregunderwood/ptah.git',
        'run: git clone https://github.com/gregunderwood/ptah',
        'run: git submodule add https://github.com/gregunderwood/ptah',
        'run: curl -L https://github.com/gregunderwood/ptah/archive/refs/tags/v0.9.0.tar.gz',
        'run: ptah',
        'run: ptah --help',
        'ptah "$COMMAND"',
        'npm test && ptah',
        'run: claude plugin marketplace add gregunderwood/ptah',
        '- uses: gregunderwood/ptah/.github/workflows/gate.yml@v0.9.0',
        "- { uses: actions/checkout@v5, with: { repository: 'gregunderwood/ptah' } }",
        'repository: gregunderwood/ptah',
      ].filter((line) => !isRefusedInWorkflow(line)),
      [],
    );
  });

  it('answers in good time on a line with many options', () => {
    const projectRoot = copyPinnedFixtureToScratch(join(FIXTURES, 'clean'));
    const manyOptions = ['-w web', '-C web', '--prefix web', '-p web', '--yes']
      .map((option) => `  ${option}`.repeat(MANY_OPTIONS))
      .flatMap((options) => [
        `run: npx${options}  notes`,
        `run: npm${options}  test`,
        `run: npm install${options}  notes`,
      ]);
    writeFiles(projectRoot, {
      '.github/workflows/gate.yml': `${manyOptions.join('\n')}\n`,
    });
    const outcome = runDoctorIn(
      projectRoot,
      {},
      DOCTOR_TIME_LIMIT_MILLISECONDS,
    );
    assert.equal(outcome.error, undefined);
    assert.equal(outcome.status, 0, outcome.stderr);
  });

  it("knows every command the package's own list has", () => {
    const usage = spawnSync(PTAH, [], { encoding: 'utf8' }).stderr;
    const listedCommands = new Set(
      [...usage.matchAll(/^ {2}([a-z][a-z-]*) /gm)].map(([, name]) => name),
    );
    assert.ok(listedCommands.has('doctor'));
    assert.deepEqual(
      [...listedCommands].filter(
        (command) => !readPtahCommands(PACKAGE_ROOT).includes(command),
      ),
      [],
    );
  });

  it('leaves a package.json that is not JSON to npm', () => {
    const projectRoot = makeScratchFolder();
    copyPinnedFixture(join(FIXTURES, 'clean'), projectRoot);
    writeFiles(projectRoot, { 'package.json': '{ "devDependencies": ' });
    assert.deepEqual(examineProject({ projectRoot }).problems, []);
  });
});

function isRefusedInWorkflow(line) {
  const projectRoot = copyPinnedFixtureToScratch(join(FIXTURES, 'clean'));
  writeFiles(projectRoot, { '.github/workflows/gate.yml': `${line}\n` });
  return examineProject({ projectRoot }).problems.length > 0;
}

describe('what doctor counts as a copy', () => {
  it('reads the skills and tools from the package it runs from, so new ones are covered without a change', () => {
    const packageFolder = makeScratchFolder();
    const packageRoot = join(packageFolder, 'package');
    cpSync(
      join(PACKAGE_ROOT, 'package.json'),
      join(packageRoot, 'package.json'),
    );
    cpSync(join(PACKAGE_ROOT, 'bin'), join(packageRoot, 'bin'), {
      recursive: true,
    });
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
