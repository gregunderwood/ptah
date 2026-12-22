import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

  it('as a message argument of its own, or only the trailer', () => {
    assertRefused(
      'git commit -m "fix: x" -m "Co-Authored-By: Claude <noreply@anthropic.com>"',
      issueCheckout,
      /attribution/,
    );
    assertRefused(
      "git commit -m 'Co-Authored-By: Claude'",
      issueCheckout,
      /attribution/,
    );
  });

  it('joined to its option in one word', () => {
    assertRefused(
      'git commit -m"Co-Authored-By: Claude"',
      issueCheckout,
      /attribution/,
    );
    assertRefused(
      'git commit --message="Co-Authored-By: Claude"',
      issueCheckout,
      /attribution/,
    );
    assertRefused(
      'git commit -am"Co-Authored-By: Claude"',
      issueCheckout,
      /attribution/,
    );
    assertRefused(
      'gh pr create --title t --body="Co-Authored-By: Claude"',
      issueCheckout,
      /attribution/,
    );
  });

  it('as a --trailer, in either form', () => {
    assertRefused(
      'git commit -m x --trailer "Co-authored-by: Claude <noreply@anthropic.com>"',
      issueCheckout,
      /attribution/,
    );
    assertRefused(
      'git commit -m x --trailer=Co-authored-by=Claude',
      issueCheckout,
      /attribution/,
    );
  });

  it('in a PR body given with --body', () => {
    assertRefused(
      'gh pr create --title t --body "Co-Authored-By: Claude"',
      issueCheckout,
      /attribution/,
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

  it('after a cd into a checkout on main', () => {
    assertRefused(`cd ${mainCheckout} && git push`, issueCheckout, /main/);
    assertRefused(
      `cd ${mainCheckout} && git push origin HEAD`,
      issueCheckout,
      /main/,
    );
  });

  it('after a heredoc whose body has an apostrophe', () => {
    assertRefused(
      "cat > notes <<'EOF'\nit's fine\nEOF\ngit push origin main",
      issueCheckout,
      /main/,
    );
  });

  it('inside a command substitution, quoted or not', () => {
    assertRefused('out="$(git push origin main 2>&1)"', issueCheckout, /main/);
    assertRefused('echo "$(gh pr merge 45)"', issueCheckout, /Merging/);
  });

  it('as @ while main is checked out, or after pushd', () => {
    assertRefused('git push origin @', mainCheckout, /main/);
    assertRefused(`pushd ${mainCheckout} && git push`, issueCheckout, /main/);
  });

  it('behind a prefix with options that take a value', () => {
    assertRefused('sudo -u greg git push origin main', issueCheckout, /main/);
    assertRefused(
      'timeout -s KILL 60 git push origin main',
      issueCheckout,
      /main/,
    );
  });

  it("behind sudo's flags that take no value", () => {
    for (const flag of ['-n', '-k', '-s']) {
      assertRefused(`sudo ${flag} git push origin main`, issueCheckout, /main/);
    }
  });

  it('behind sudo, timeout or backticks', () => {
    assertRefused('sudo git push origin main', issueCheckout, /main/);
    assertRefused('timeout 60 git push origin main', issueCheckout, /main/);
    assertRefused('echo `git push origin main`', issueCheckout, /main/);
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

  it('with a flag before merge', () => {
    assertRefused('gh pr -R owner/repo merge 45', issueCheckout, /Merging/);
  });

  it('through the GraphQL mergePullRequest mutation', () => {
    assertRefused(
      'gh api graphql -f query=\'mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }\'',
      issueCheckout,
      /Merging/,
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

  it('through npm exec, npm x, bunx, pnpm dlx and yarn dlx', () => {
    for (const runner of [
      'npm exec',
      'npm x',
      'bunx',
      'pnpm dlx',
      'yarn dlx',
    ]) {
      assertRefused(`${runner} ptah doctor`, issueCheckout, /npx/);
    }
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

  it('a heredoc body that quotes a refused command', () => {
    assertAllowed(
      "git commit -s -F - <<'EOF'\nfix: guard\n\ngh pr merge is refused now\nEOF",
      issueCheckout,
    );
    assertAllowed(
      "gh pr create --title t --body-file - <<'EOF'\ngit push origin main is refused\nEOF",
      issueCheckout,
    );
    assertAllowed(
      "cat > doc.md <<'EOF'\nnpx ptah doctor fetches the wrong package\nEOF",
      issueCheckout,
    );
  });

  it('a cd into an issue checkout before pushing', () => {
    assertAllowed(`cd ${issueCheckout} && git push`, mainCheckout);
  });

  it('a cd inside a subshell, which ends with it', () => {
    assertAllowed(
      `(cd ${mainCheckout} && git status) && git push`,
      issueCheckout,
    );
  });

  it('a substitution written as text, in single quotes or escaped', () => {
    assertAllowed(
      "git commit -m 'fix(hooks): search $(gh pr merge) inside quotes'",
      issueCheckout,
    );
    assertAllowed(
      'git commit -m "docs: \\$(npx ptah) is refused"',
      issueCheckout,
    );
    assertAllowed("echo '$(git push origin main)'", issueCheckout);
  });

  it('the text between two substitutions', () => {
    assertAllowed('echo "$(date) git push origin main $(pwd)"', issueCheckout);
  });

  it('a push with a shell comment that names main', () => {
    assertAllowed('git push origin feature # then a PR to main', issueCheckout);
    assertAllowed('git push -u origin HEAD # never main', issueCheckout);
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

  it('lets the command run, quietly, when a message file is a folder or a pipe', () => {
    const folder = join(scratchFolder, 'a-folder');
    mkdirSync(folder);
    const pipe = join(scratchFolder, 'a-pipe');
    execFileSync('mkfifo', [pipe]);
    for (const path of [folder, pipe]) {
      const result = runHook(
        JSON.stringify({
          tool_name: 'Bash',
          cwd: issueCheckout,
          tool_input: { command: `git commit -F ${path}` },
        }),
      );
      assert.equal(result.status, 0);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr, '');
    }
  });

  it('lets the command run when its input cannot be read', () => {
    const result = runHook('not json');
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  });
});
