import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRefusal } from './guard-commands.mjs';

const GUARD_HOOK = fileURLToPath(
  new URL('./guard-commands.mjs', import.meta.url),
);
const ISSUE_BRANCH = '42-guard-commands';

let scratchFolder;
let mainCheckout;
let issueCheckout;

before(() => {
  scratchFolder = mkdtempSync(join(tmpdir(), 'ptah-guard-commands-'));
  mainCheckout = makeCheckoutOn('main');
  issueCheckout = makeCheckoutOn(ISSUE_BRANCH);
});

after(() => rmSync(scratchFolder, { recursive: true, force: true }));

function makeCheckoutOn(branch) {
  const folder = join(scratchFolder, branch);
  execFileSync('git', ['init', '--quiet', '--initial-branch', branch, folder]);
  return folder;
}

function writeScratchFile(name, text) {
  const path = join(scratchFolder, name);
  writeFileSync(path, text);
  return path;
}

function assertRefused(command, folder, reasonPart) {
  const refusal = findRefusal(command, folder);
  assert.ok(refusal, `expected a refusal for: ${command}`);
  assert.match(refusal, reasonPart);
}

function assertAllowed(command, folder) {
  assert.equal(
    findRefusal(command, folder),
    null,
    `expected to allow: ${command}`,
  );
}

describe('refuses AI attribution', () => {
  it('in a commit message given with -m, as a literal \\n or a new line', () => {
    assertRefused(
      String.raw`git commit -m "feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"`,
      issueCheckout,
      /Co-Authored-By/,
    );
    assertRefused(
      'git commit -m "feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"',
      issueCheckout,
      /Co-Authored-By/,
    );
  });

  it('in a commit message written by a heredoc', () => {
    assertRefused(
      "git commit -s -F - <<'EOF'\nfeat: x\n\nCo-authored-by: Claude\nEOF",
      issueCheckout,
      /attribution/,
    );
  });

  it('in a commit message file', () => {
    const file = writeScratchFile(
      'message.txt',
      'fix: y\n\n🤖 Generated with Claude Code\n',
    );
    assertRefused(`git commit -F ${file}`, issueCheckout, /attribution/);
  });

  it('in a PR body file given to gh pr create', () => {
    const file = writeScratchFile(
      'body.md',
      'Closes #1.\n\nGenerated with [Claude Code](https://claude.ai)\n',
    );
    assertRefused(
      `gh pr create --title t --body-file ${file}`,
      issueCheckout,
      /attribution/,
    );
  });

  it('in a PR body patched through gh api', () => {
    const file = writeScratchFile('patched.md', 'Co-Authored-By: Claude\n');
    assertRefused(
      `gh api -X PATCH repos/owner/repo/pulls/7 -F body=@${file}`,
      issueCheckout,
      /attribution/,
    );
  });
});

describe('refuses a push to main', () => {
  it('named as the branch', () => {
    assertRefused(
      'git push origin main',
      issueCheckout,
      /never push to `main`/,
    );
  });

  it('named as a refspec target, forced or not', () => {
    assertRefused('git push origin HEAD:main', issueCheckout, /main/);
    assertRefused(
      'git push origin +feature:refs/heads/main',
      issueCheckout,
      /main/,
    );
  });

  it('as a bare push while main is checked out', () => {
    assertRefused('git push', mainCheckout, /main/);
    assertRefused('git push origin 2>&1', mainCheckout, /main/);
  });

  it('as HEAD while main is checked out', () => {
    assertRefused('git push -u origin HEAD', mainCheckout, /main/);
  });

  it('in a checkout named with git -C', () => {
    assertRefused(`git -C ${mainCheckout} push`, issueCheckout, /main/);
  });

  it('of every branch at once', () => {
    assertRefused('git push --all origin', issueCheckout, /main/);
    assertRefused('git push --mirror origin', issueCheckout, /main/);
  });

  it('that deletes main', () => {
    assertRefused('git push origin --delete main', issueCheckout, /main/);
  });

  it('after another command, or inside bash -c', () => {
    assertRefused('npm test && git push origin main', issueCheckout, /main/);
    assertRefused("bash -lc 'git push origin main'", issueCheckout, /main/);
  });
});

describe('refuses a merge', () => {
  it('through gh pr merge', () => {
    assertRefused(
      'gh pr merge 12 --squash',
      issueCheckout,
      /Merging is the user's call/,
    );
  });

  it("through gh api's merge endpoint", () => {
    assertRefused(
      'gh api -X PUT repos/owner/repo/pulls/12/merge',
      issueCheckout,
      /merge/,
    );
  });
});

describe('refuses ptah through npx', () => {
  it('as npx ptah, with or without flags', () => {
    assertRefused('npx ptah plan read 3', issueCheckout, /npx/);
    assertRefused('npx --yes ptah@0.5.0 doctor', issueCheckout, /npx/);
  });

  it('as npm exec ptah', () => {
    assertRefused('npm exec ptah -- doctor', issueCheckout, /npx/);
  });
});

describe('lets ordinary work run', () => {
  it('a push of the issue branch', () => {
    assertAllowed(`git push -u origin ${ISSUE_BRANCH}`, issueCheckout);
    assertAllowed('git push', issueCheckout);
    assertAllowed('git push origin HEAD', issueCheckout);
  });

  it('a branch whose name only contains main', () => {
    assertAllowed('git push origin 12-main-menu', issueCheckout);
  });

  it('a PR body that names the trailer in prose', () => {
    const file = writeScratchFile(
      'prose.md',
      'The hook refuses a `Co-Authored-By` trailer and "Generated with Claude Code".\n',
    );
    assertAllowed(`gh pr create --title t --body-file ${file}`, issueCheckout);
  });

  it('a commit that mentions co-authors in prose', () => {
    assertAllowed(
      'git commit -s -m "docs: thank the co-authors of the guide"',
      issueCheckout,
    );
  });

  it('fetching, pulling and merging main into a branch', () => {
    assertAllowed(
      'git fetch origin main && git merge origin/main',
      issueCheckout,
    );
    assertAllowed('git pull origin main', mainCheckout);
  });

  it('the ptah tools from the PATH', () => {
    assertAllowed('ptah plan read 42', issueCheckout);
    assertAllowed('npx prettier --check .', issueCheckout);
  });

  it('reading a PR, and echoing a refused command as text', () => {
    assertAllowed('gh pr view 12 --json state', issueCheckout);
    assertAllowed("echo 'git push origin main'", issueCheckout);
  });
});

describe('the hook', () => {
  function runHook(input) {
    return spawnSync('node', [GUARD_HOOK], { input, encoding: 'utf8' });
  }

  it('denies a refused command with its reason for the session', () => {
    const result = runHook(
      JSON.stringify({
        tool_name: 'Bash',
        cwd: issueCheckout,
        tool_input: { command: 'git push origin HEAD:main' },
      }),
    );
    const decision = JSON.parse(result.stdout).hookSpecificOutput;
    assert.equal(result.status, 0);
    assert.equal(decision.permissionDecision, 'deny');
    assert.match(decision.permissionDecisionReason, /never push to `main`/);
  });

  it('prints nothing for an allowed command, so it runs', () => {
    const result = runHook(
      JSON.stringify({
        tool_name: 'Bash',
        cwd: issueCheckout,
        tool_input: { command: 'git status' },
      }),
    );
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  });

  it('lets the command run when its input cannot be read', () => {
    const result = runHook('not json');
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  });
});
