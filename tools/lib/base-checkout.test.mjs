import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_CHECKOUT_LIBRARY = fileURLToPath(
  new URL('./base-checkout.sh', import.meta.url),
);
const MERGE_BASE = 'abc1234000000000';

let stubDir;

function writeStub(name, script) {
  const stubPath = join(stubDir, name);
  writeFileSync(stubPath, `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(stubPath, 0o755);
}

function findMergeBaseWith({ isGhWorking, isFetchWorking }) {
  writeStub('gh', isGhWorking ? 'echo main' : 'exit 1');
  writeStub(
    'git',
    [
      `if [[ " $* " == *" fetch "* ]]; then exit ${isFetchWorking ? 0 : 1}; fi`,
      `echo ${MERGE_BASE}`,
    ].join('\n'),
  );
  return spawnSync(
    'bash',
    [
      '-c',
      `set -euo pipefail; PROJECT_ROOT=/nowhere; source "$1"; merge_base="$(find_pull_request_merge_base 268)"; echo "$merge_base"`,
      'find-merge-base',
      BASE_CHECKOUT_LIBRARY,
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}` },
    },
  );
}

describe('finding a PR merge-base', () => {
  before(() => {
    stubDir = mkdtempSync(join(tmpdir(), 'base-checkout-stubs-'));
  });

  after(() => {
    rmSync(stubDir, { recursive: true, force: true });
  });

  it('gives the merge-base when gh and the fetch work', () => {
    const outcome = findMergeBaseWith({
      isGhWorking: true,
      isFetchWorking: true,
    });
    assert.equal(outcome.status, 0);
    assert.equal(outcome.stdout.trim(), MERGE_BASE);
  });

  it('stops when gh cannot name the base branch', () => {
    const outcome = findMergeBaseWith({
      isGhWorking: false,
      isFetchWorking: true,
    });
    assert.notEqual(outcome.status, 0);
    assert.equal(outcome.stdout, '');
  });

  it('stops when the fetch fails, rather than using a stale base', () => {
    const outcome = findMergeBaseWith({
      isGhWorking: true,
      isFetchWorking: false,
    });
    assert.notEqual(outcome.status, 0);
    assert.equal(outcome.stdout, '');
  });
});

describe('a base worktree the container cannot hold', () => {
  function requireBaseWorktreeWith(env) {
    return spawnSync(
      'bash',
      [
        '-c',
        'TOOL_NAME=red-green; source "$1/failure.sh"; source "$1/base-checkout.sh"; require_base_worktree_allowed',
        'require-base-worktree',
        dirname(BASE_CHECKOUT_LIBRARY),
      ],
      { encoding: 'utf8', env: { ...process.env, ...env } },
    );
  }

  it('is refused with the reason the launcher gives', () => {
    const outcome = requireBaseWorktreeWith({
      PTAH_BASE_WORKTREE_REFUSAL: 'the container does not have it.',
    });
    assert.equal(outcome.status, 1);
    assert.equal(
      outcome.stderr,
      'red-green: the container does not have it.\n',
    );
  });

  it('is allowed when there is none', () => {
    const outcome = requireBaseWorktreeWith({ PTAH_BASE_WORKTREE_REFUSAL: '' });
    assert.equal(outcome.status, 0, outcome.stderr);
  });
});

function runGit(folder, ...gitArguments) {
  return spawnSync('git', ['-C', folder, ...gitArguments], {
    encoding: 'utf8',
  });
}

function commitFile(folder, fileName, content) {
  writeFileSync(join(folder, fileName), content);
  runGit(folder, 'add', '.');
  runFixtureGit(folder, 'commit', '--quiet', '-m', `Change ${fileName}`);
}

function runFixtureGit(folder, ...gitArguments) {
  return runGit(
    folder,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.com',
    ...gitArguments,
  );
}

function readCommit(folder, reference) {
  return runGit(folder, 'rev-parse', reference).stdout.trim();
}

describe('finding the merge-base of a PR stacked on another branch', () => {
  let parentFolder;
  let originFolder;
  let checkoutFolder;

  before(() => {
    parentFolder = mkdtempSync(join(tmpdir(), 'stacked-pull-request-'));
    originFolder = join(parentFolder, 'origin');
    checkoutFolder = join(parentFolder, 'checkout');
    stubDir = join(parentFolder, 'stubs');
    mkdirSync(stubDir);
    writeStub('gh', 'echo lower');
    runGit(parentFolder, 'init', '--quiet', '-b', 'main', originFolder);
    commitFile(originFolder, 'main.txt', 'main');
    runGit(originFolder, 'switch', '--quiet', '-c', 'lower');
    commitFile(originFolder, 'lower.txt', 'first');
    runGit(parentFolder, 'clone', '--quiet', originFolder, checkoutFolder);
    runGit(checkoutFolder, 'switch', '--quiet', '-c', 'upper');
    commitFile(checkoutFolder, 'upper.txt', 'upper');
  });

  after(() => {
    rmSync(parentFolder, { recursive: true, force: true });
  });

  function findStackedMergeBase() {
    const outcome = spawnSync(
      'bash',
      [
        '-c',
        'set -euo pipefail; PROJECT_ROOT="$2"; source "$1"; find_pull_request_merge_base 268',
        'find-merge-base',
        BASE_CHECKOUT_LIBRARY,
        checkoutFolder,
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}` },
      },
    );
    assert.equal(outcome.status, 0, outcome.stderr);
    return outcome.stdout.trim();
  }

  function mergeLowerBranch() {
    runGit(checkoutFolder, 'fetch', '--quiet', 'origin');
    runFixtureGit(checkoutFolder, 'merge', '--quiet', 'origin/lower');
  }

  it('gives the lower branch, not main', () => {
    assert.equal(findStackedMergeBase(), readCommit(originFolder, 'lower'));
  });

  it('gives the lower commit last merged in, however often that was', () => {
    for (const content of ['second', 'third']) {
      commitFile(originFolder, 'lower.txt', content);
      mergeLowerBranch();
    }
    const lastMerged = readCommit(originFolder, 'lower');
    commitFile(originFolder, 'lower.txt', 'not merged in yet');
    assert.equal(findStackedMergeBase(), lastMerged);
  });
});

function checkOutBaseOf(projectRoot) {
  const outcome = spawnSync(
    'bash',
    [
      '-c',
      `set -euo pipefail; PROJECT_ROOT="$2"; source "$1"; check_out_base_worktree HEAD notes; echo "$BASE_WORKTREE"; echo "$BASE_CHECKOUT"`,
      'check-out-base',
      BASE_CHECKOUT_LIBRARY,
      projectRoot,
    ],
    { encoding: 'utf8' },
  );
  const [worktree, checkout] = outcome.stdout.trim().split('\n');
  return { outcome, worktree, checkout };
}

describe('checking out the base', () => {
  let parentFolder;
  let repositoryRoot;

  before(() => {
    parentFolder = mkdtempSync(join(tmpdir(), 'base-checkout-repository-'));
    repositoryRoot = join(parentFolder, 'monorepo');
    mkdirSync(join(repositoryRoot, 'projects', 'notes'), { recursive: true });
    writeFileSync(join(repositoryRoot, 'projects', 'notes', 'app.mjs'), '');
    runGit(parentFolder, 'init', '--quiet', repositoryRoot);
    runGit(repositoryRoot, 'add', '.');
    runFixtureGit(
      repositoryRoot,
      'commit',
      '--quiet',
      '-m',
      'Add the notes project',
    );
  });

  after(() => {
    rmSync(parentFolder, { recursive: true, force: true });
  });

  it('starts a project at the repo root at the base worktree root', () => {
    const { outcome, worktree, checkout } = checkOutBaseOf(repositoryRoot);
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(checkout, worktree);
    assert.equal(dirname(worktree), parentFolder);
  });

  it('starts a project in a subfolder in the same subfolder of the base, with the worktree beside the repo', () => {
    const { outcome, worktree, checkout } = checkOutBaseOf(
      join(repositoryRoot, 'projects', 'notes'),
    );
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.equal(checkout, join(worktree, 'projects', 'notes'));
    assert.equal(dirname(worktree), parentFolder);
    assert.ok(existsSync(join(checkout, 'app.mjs')));
  });
});
