---
name: open-pr
description: Open a pull request the way the shared cycle expects. Covers the project's gate, the PR body, capturing the evidence the issue's showcase plan lists with the ptah tools, naming what was not captured, and a PR stacked on another open PR. Use when a branch's work is done and is ready for a PR, when a PR's evidence needs capturing or refreshing, or when the PR below a stacked one changes or merges.
---

# Open a PR

The work is on its own branch, `<issue#>-<short-slug>`, for one issue. If that branch came off
another open PR's branch, read [A stacked PR](#a-stacked-pr) too. Read the project's adapter first,
since the gate, the ports and the capture commands come from it:

```bash
ptah config show
```

Follow these steps in order.

## 1. Run the gate

Run every command in the adapter's `gate.commands`, in order, before opening the PR, not after.
The project's AGENTS.md or CLAUDE.md may say more about running them, such as what they need
running first or how to run them in a second worktree. If anything fails, fix it before going on.

## 2. Commit and push

- Use a conventional-commit subject (`feat(web):`, `fix(server):`, `docs:`) with a body that says why.
- Sign off every commit, merges included, from the address the shared rules ask for.
- **Never add a `Co-Authored-By` trailer or any other AI attribution.**

## 3. Open the PR

Write the body in this shape:

```markdown
Closes #N.

<One paragraph on why the change was needed.>

## What changed

- **A bold sentence for each change.** Then any detail.

## Verified locally

<The gate, plus anything run on real hardware or a real stack.>

## Not captured

<Only when a planned item was not captured: one bullet per item, `**<id>**: <the reason>.`>

## After merge

<Deploys and hardware steps still to do. Say what is deliberately left out and which issue tracks it.>
```

Leave out `## Presentation`: `ptah present publish` adds it above What changed once review ends. When
you rewrite the body of a PR that has one, start from the body as it is now and keep that section
with its two marker comments.

If the branch has been deployed to a real host for a bench test, say so under Verified locally,
because the host is then running code `main` does not have. A bench run proves a planned safety item
only when its bullet opens with the host and then its result, `passed` or `failed` and no other
word, in exactly this form, followed by what was seen:

```markdown
- **Bench run on <host>: passed.** Cut the power twice, and both lines held their level.
- **Bench run on <host>: failed.** The third line stayed on after the restart.
```

`present` reads nothing else in the bullet, so write `passed` only when the whole run did. A host
proves an item only when every `Bench run on <host>` bullet for it is a stated `passed`. One that
says `failed`, or that has any other form, stops them all, and the draft names it. Once the fault is
fixed and the run repeated, replace that bullet with the new result. Never open a bullet with
`Bench run on <host>` for anything but a result, such as what the host did before the change.

If the branch was reviewed before the PR opened, copy those rounds from the issue to the PR now, but
only those by people who can write to the repository. The `ptah:review-round` skill says how, under
Post the round.

## 4. Capture what the showcase plan lists

Read the plan on the issue the PR closes:

```bash
ptah plan read <issue>
```

Run each item's tool from the PR's pushed, clean head. Each posts one comment on the PR and updates
it on a rerun, so rerun it after pushing commits that change what it shows. The tools that read
the plan find it through the PR body's `Closes #N`; for a PR that is only `Part of #N`, save the
plan with `ptah plan read <issue> > dist/showcase/plans/<issue>.json` and pass `--plan` to the
tool.

| `kind`                | Command                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `screenshots`         | `ptah screenshots <pr>`: every `screenshots` item, each with its own pages, mode and history, in a comment of its own.                                       |
| `walkthrough`         | `ptah walkthrough <pr>`: every `walkthrough` item's script, under its id.                                                                                    |
| `api-examples`        | `ptah api-examples <pr>`: every `api-examples` item.                                                                                                         |
| `red-green`           | `ptah red-green <pr>`: every `red-green` item.                                                                                                               |
| `scenario-comparison` | The adapter's `scenarios.capture` command, given `<pr>`. Slow: run it in the background, and keep the time each side took in the PR body.                    |
| `safety`              | No tool. Its proof is the red-green spec it names, a `**Bench run on <host>: passed.**` bullet under Verified locally, or a scenario or recording, as below. |
| the plan's `lesson`   | `ptah lesson <pr>`, then the newcomer check below. A plan with none, or that says why there is none, needs nothing.                                          |
| `terminal`            | `ptah terminal <pr> <id> -- <command>`, once per item, with the command its `setup` names. A credential goes in as `env NAME=value` before the command.      |
| `event-timeline`      | No tool yet. Name the item under Not captured, and put anything checked by hand under Verified locally.                                                      |

Every `ptah` command here takes `--plan <file>` before `<pr>` when the body says `Part of #N`. To
capture one screenshots item again, `ptah screenshots --item <id> <pr>` takes just that item.
Capture walkthroughs again all together, since they share one comment and a run posts only its own.

- **A walkthrough or terminal recording speaks its captions in its video**, in the adapter's voice. If
  the run warns that the video is silent, do what it says: add lines, name a voice in
  `narration.provider`, or sign in. Then capture it again, or name it under Not captured as silent.
- **A lesson is ready once a newcomer has followed it.** Watch the video first: every line must match what
  is on screen. Then run `ptah lesson packet <pr>` and give the folder it prints, and nothing else, to
  a fresh reader, such as an agent started with no other context, told only to follow
  `read-me-first.md`. Record what they wrote, unchanged, with `ptah lesson answer <pr> <answer.json>`.
  If it does not pass, change what the answer names, record the lesson again and ask somebody else.
  Never write the answer yourself: you know the change.
- **An item that names an `app` is captured by the same command.** Each tool starts that app's
  stack, with its own start command and ports, or runs that app's walkthrough recorder, one app
  after another, so a plan with items from two apps needs nothing more. Pages or walkthroughs
  given by hand, outside the plan, take `--app <name>` for an app other than the default.
- **A safety item is also proven by a scenario or a recording it names.** A scenario counts once it
  passes at head in the scenario comparison, or, played by hand, from a Verified locally bullet that
  opens `**Scenario run of <name>: passed.**`, then says what was seen, under the same rules as a
  bench run's. A `terminal` item of the plan counts once its recording is current and exited 0. Any
  of them failing at head shows the proof as failed.
- **A screenshot `setup` that starts with `Stub:`** is a state the app cannot reach by itself.
  Shoot it from the project's stubbed responses, as its own docs describe, then post the images
  with `ptah screenshots --images <folder> --item <id> <pr>`. The folder holds each page's PNGs under
  the names the tool gives its own, such as `users-ada-desktop-after.png` and
  `users-ada-phone-after.png`. `ptah screenshots <pr>` leaves such an item out, and says so.
- **Each stack takes one run at a time, and the tools queue for it.** The screenshots and the API
  examples start the item's app on the ports in its `ports`; the walkthroughs and the video run
  the adapter's recorders. A tool whose stack is busy prints once which PR and worktree hold it
  and waits its turn, so run it in the background and wait for it to finish rather than retrying
  by hand. It refuses only after 45 minutes (`SHOWCASE_LOCK_WAIT`, in seconds), naming the holder,
  or when something outside the tools holds a port, naming the port: put either reason under Not
  captured.
- **The uploads need AWS credentials.** Sign in first with `aws login`. The tools use the
  adapter's `media.profile` unless `AWS_PROFILE` is already set.
- **A terminal session never records a credential or a real host.** `ptah terminal` masks the
  value of any variable whose name looks like a credential, any bearer token or JWT and any
  password in a URL, and refuses a command naming a host in the adapter's
  `terminal.refusedHosts`. Give a planned demo credential a made-up value, and pass it through the
  environment or as `env NAME=value sh -c '... $NAME ...'`, never typed inside a script, which is
  refused.
- **`present` does not count an ordinary spec or a CI job as proof of a safety item**, however green:
  the page calls the item planned. In a project that records terminal sessions, plan its command as a
  `terminal` item and give that item's id, alone, as the proof: the recording counts. Otherwise run the
  command by hand at the head and write the result under Verified locally. Either way, run it again
  with the invariant broken on purpose, and write there what you broke and that it failed.
- **A red-green spec that cannot load at the base**, because the code did not exist yet, shows that the
  behaviour is new, not that the spec catches a fault. For new behaviour, also break it on purpose at
  the head, see the spec fail, and write that under Verified locally. For a bug fix, write a spec that
  loads at the base and fails there on the bug.
- **A `"capture": "now"` item** was taken before any code changed, so no tool posts it on the PR.
  Put what it showed under Verified locally in a plain bullet, or name it under Not captured. It
  shows the state before the change, so it never takes the form that counts as a bench proof.
- **What each tool does** is in [the showcase reference](${CLAUDE_PLUGIN_ROOT}/reference/showcase.md).

**If the issue has no plan**, as for one started before plans, post screenshots before and after
for a page the PR changes, naming the pages, and a video if the PR is about interaction or adds or
changes an end-to-end spec, when the adapter has a `video` recorder:

```bash
ptah screenshots [--after-only] [--history] <pr> <page>...
ptah video <pr> [spec...]
```

## 5. Name what was not captured

Every planned item not shown on the PR, by its comment or a Verified locally bullet, goes under
`## Not captured` in the PR body, with the reason: no tool for its kind yet, an AWS sign-in that
has expired, a state that could not be reached. Update the body with
`gh api -X PATCH repos/{owner}/{repo}/pulls/<pr> -F body=@<file>`, since `gh pr edit` fails in a
repo with classic Projects. The reviewer rates missing evidence with no reason as important.

## 6. Hand over to review

Review then follows the `ptah:review-round` skill, run by someone other than the author. Start the
first reviewer on the plan's `models.firstReviewer.model` when it has one, otherwise on
`models.reviewer.model`; with no plan, choose by the `ptah:plan-showcase` skill's step 5 and say
which model and why. Merging is the user's call: never merge your own PR,
and never push to `main`.

## A stacked PR

A stacked PR has the branch of another open PR, the lower PR, as its base. The shared rules say when
to stack. The capture tools read the PR's own base, so "before" is the lower branch and the evidence
shows only this PR's change.

**Open it** with `gh pr create --base <lower branch>`, and put
`Stacked on #<lower PR>; merge that first.` at the top of the body, above `Closes #N.`

**When the lower PR gains commits**, merge its branch into yours with `git merge --signoff`, as often
as it happens. Take `main`'s changes the same way, through the lower branch, never from `main`
directly. Then run the gate, push, and [refresh the evidence](#refresh-the-evidence).

**When the lower PR merges**, take every step below before yours is merged. Until its base is `main`,
your PR would merge into the lower branch, never reach `main`, and leave its issue open. If the lower
branch was deleted, GitHub has already changed the base, but nothing else: take the steps all the same.

Run one command block at a time, and go on only once its merge is committed.

1. Merge in the lower PR's last commit, in case it gained some you never took. Otherwise step 3 can
   undo them:

   ```bash
   git fetch origin +pull/<lower PR>/head:refs/stacked/<lower PR>
   git merge --signoff refs/stacked/<lower PR>
   ```

   A conflict here is a real one, between the lower PR's last change and yours. Keep both, and finish
   with `git commit -s`. If you deleted what it changed, move its change to wherever that now lives, or
   keep the deletion if nothing needs it. Then note your commit for step 4. This prints it, and prints
   nothing until the merge is committed:

   ```bash
   git merge-base --is-ancestor refs/stacked/<lower PR> HEAD && git rev-parse HEAD
   ```

2. Merge `main` in. Never rebase instead: it replaces the commits the review rounds and the evidence
   name.

   ```bash
   git fetch origin main
   git merge --signoff origin/main
   ```

3. Resolve any conflict, and finish with `git commit -s`. After a squash merge, `main` holds the lower
   PR's lines as one new commit, so git can report a conflict on lines step 1 already settled. Keep
   your side of those, and keep both sides of any other change on `main`.
4. Check that only your PR's change is left, by comparing it before and after the merge. This works
   however often the lower branch was merged in:

   ```bash
   list_change() { git diff --no-renames --name-status "$1"; git diff --no-renames "$1" | grep '^[-+]'; }
   diff <(list_change refs/stacked/<lower PR>...<your noted commit>) <(list_change origin/main...HEAD)
   ```

   No output means nothing else is left. Read any line it prints: it should come only from a line, or
   a binary file, that both you and another change on `main` touched. The merge can also undo your
   change without a conflict: a file you deleted comes back when the squash added it. Fix that,
   commit and check again.

5. Run the gate. If `main` brought new dependencies, run the project's install first.
6. Change the base and push straight after, since between the two the PR shows the lower PR's changes
   as its own:

   ```bash
   gh api -X PATCH repos/{owner}/{repo}/pulls/<pr> -f base=main
   git push
   ```

   Then edit the PR body to take out its `Stacked on` line.

7. [Refresh the evidence](#refresh-the-evidence). If the PR was already presented, present it again.
   This is not a new review round.

### Refresh the evidence

Capture again what `ptah present stale <pr>` lists. Skip this when the plan has no showcase: there is
nothing to capture, and the command refuses.
