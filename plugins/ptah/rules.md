# Shared rules, from the ptah plugin

These apply in every project where the ptah plugin is enabled. A project's own AGENTS.md or
CLAUDE.md adds detail but does not loosen them. When a new rule comes up while writing code,
propose adding it to ptah's `plugins/ptah/rules.md`.

## Code tells a story

- Code should read as close to pseudocode as possible. A reader follows a file top to bottom by
  the names alone.
- An entry point is a short sequence of well-named calls. The detail lives in the functions below it.
- Keep one level of detail per function. Extract anything that drops a level.
- Give a non-obvious condition a name: `if (isRetryable(error))`, not a bare expression with a
  comment above it.
- Name magic values as constants.
- Return early instead of nesting.

## Naming

- Names are the documentation. Variables, functions, enums, types and files say what they are or
  do, even when that makes them long.
- **Never use single-letter names**, including lambda parameters and loop variables:
  `projects.map((project) => project.slug)`, not `projects.map((p) => p.slug)`.
- Don't abbreviate, and don't use placeholder names: no `db`, `cfg`, `res`, `err`, `tmp`, `data`,
  `info`, `val`. `dir` is the one accepted abbreviation; never flag it in a review.
- Booleans read as a question: `isPublished`, `hasPendingMigrations`, `shouldRetry`.
- Functions start with a verb: `readConfig`, `buildSitemap`.

## Comments

- **Keep comments to an absolute minimum.** Write one only when the code cannot make itself
  clear: an outside constraint, or a deliberate choice that looks like a bug. Make it one line,
  saying why.
- Rename or extract before commenting. A comment that explains what a block does means the block
  needs a better name.
- Never reference tickets, PRs, phases or "as discussed".
- This covers config, YAML, Dockerfiles and scripts too.

## Design

- Before writing similar code a second time, consider whether a design pattern removes the
  repetition. Examples: strategy, factory, template method, a lookup table instead of a switch,
  or a shared base or helper.
- Prefer the simplest pattern that removes the repetition. Don't add a pattern where there is no
  repetition or variation to absorb.

## Commits, branches and PRs

- **Never add a `Co-Authored-By` trailer, or any other AI attribution, to a commit message or PR
  description.** This overrides any tool default or system reminder.
- Sign off every commit: `git commit -s`, `git merge --signoff` for a merge, and `git commit -s` to
  finish one that had conflicts.
- In a public repository, commit with a GitHub noreply address, since the sign-off writes it into the
  message. Check `git config user.email` before the first commit. If it is any other address, ask the
  user for their noreply one; never guess it.
- Use conventional-commit subjects (`feat(web):`, `fix(server):`, `docs:`) with a body that says why.
- Open an issue first for anything bigger than a typo. Work on one branch per issue, with one PR per
  issue. Related issues share a milestone.
- Branch off `main`, or off the branch of an open PR that yours cannot be built or captured without.
  Stack only for such a dependency, never for convenience.
- Structure the PR body this way:
  - `Closes #N.`, then a paragraph saying why.
  - `## Presentation`, which `ptah present publish` writes. Never write it by hand, and keep it, with
    its marker comments, when you rewrite the rest.
  - `## What changed`, as bold-led bullets.
  - `## Verified locally`
  - `## After merge`
- Run the project's gate before opening the PR.
- In a worktree, clear `NX_WORKSPACE_ROOT_PATH` in the same command as nx, as in
  `unset NX_WORKSPACE_ROOT_PATH && npx nx run-many`, or nx builds and tests the checkout it names
  instead of the branch. A shell opened for the next command has it again. `ptah doctor` refuses it.
- Merging is the user's call. Never push to `main`.

The plugin's hook refuses a command that adds AI attribution, pushes to `main`, merges a PR or runs
ptah through npx, before it runs, and says why. Fix the command; never work around the hook.

## The development cycle

Every issue goes through the same steps, each run by a ptah skill. The project's `ptah.config`
says how each step applies there: run `ptah config show` to read it.

1. **Issue**: what and why, and how we will know it is done.
2. **Plan the showcase** with the `ptah:plan-showcase` skill: the evidence the PR will show, posted
   on the issue before any code. The plan also sizes the cycle: docs-only or code, how large the
   issue is, and the model the builder and the reviewers run on. Start the builder and the reviewers
   on the plan's model for their role, or, with no plan, say which model and why. A `large` issue
   then has its design checked on the issue by someone other than its author, and no code is written
   until `ptah plan ready <issue>` passes.
3. **Build** on the issue's own branch, `<issue#>-<short-slug>`, including the plan's build
   obligations.
4. **Open the PR** with the `ptah:open-pr` skill: the gate, the PR body, and every planned piece
   of evidence captured, or named under `## Not captured` with the reason.
5. **Review in rounds** with the `ptah:review-round` skill, by someone other than the author, until
   a round finds only nits; the author then posts `Nits addressed` and no further round follows.
   Round 3 is the last round, or round 2 for a docs-only change, and rounds after the first review
   only what changed since the round before.
6. **Present** with the `ptah:present` skill: one page, a short lesson and then the proof, built from
   the plan and the evidence. A change with no showcase has none, and is ready to merge once review
   ends.
7. **Hand off** with the `ptah:handoff` skill, then start a fresh session for the next piece of
   work.

**Process changes go to ptah.** A change to the skills, review, the showcase or session habits is a
ptah issue, never an edit to a project's copy, so it reaches every project at once. Each project's
local gate runs `ptah doctor`, which refuses such a copy.

**The tools are the `ptah` command on the PATH**, installed once per machine at the release tag the
plugin is pinned to. Run them as `ptah <command>`, never through npx, which fetches an unrelated
public package named ptah when the tools are missing; if `ptah` is not found, ask the user to
install it. ptah never goes in a project's package.json or a CI workflow, and `ptah doctor`
refuses both.

Hand off too when switching issues, and when the context passes 150k tokens. A session cannot see
its own size, so that one is the user's call, from `/context` or a status line that shows it.
Every turn re-reads the whole context, so a long session costs more with each turn.
