---
name: review-round
description: Review a pull request in rated rounds, or answer one as its author. Covers how to rate findings as blocking, important or nit, checking the evidence against the issue's showcase plan, the Review round N comment and its answers, fixing between rounds, the Nits addressed clean-up that ends the loop, and presenting the PR after it. Use when asked to review a PR, or to address review findings on one.
---

# Review a PR in rounds

The review loop runs for at most three rounds, or two when the showcase plan's `kindOfWork` is
`docs-only`. It ends when a round finds nothing or only nits, or when the last round's blocking and
important findings are all answered fixed. There is never a round past that cap.

Start each round's reviewer on the plan's `models.reviewer.model`. With no plan, choose by the
`ptah:plan-showcase` skill's step 5 and say which model and why when starting it.

## As the reviewer

The reviewer must not be the author of the change. Review against the PR's issue, the shared
rules and the project's AGENTS.md or CLAUDE.md. Run `ptah config show`: if its `safety.doc` is
set and the change touches anything its `safety.triggers` name, read that doc first.

- **Review only the PR's own diff against its base**, `git diff origin/<base>...HEAD`. The base of a
  stacked PR is another PR's branch. A finding about that lower PR goes on the lower PR: in its next
  round, or in a plain comment if its review has ended. That comment reopens nothing, so if the
  finding is blocking or important, tell the user too.
- **Round 1 reviews the whole PR**, its evidence included.
- **Rounds 2 and 3 review only what changed since the previous round.** Review the commits
  pushed after the previous `Review round` comment, with any evidence captured again, and rule on
  each blocking and important finding's answer:
  - **`**Fixed.**`**: check that it is fixed. If it is not, raise it again at its rating.
  - **`**Partly fixed.**`, `**Declined.**` or `**Left.**`**: accept the reason and drop the
    finding, or raise it again at its rating, saying why the reason does not hold.
- Rate new findings in rounds 2 and 3 as usual. Do not go looking through the rest of the PR
  again, but report anything blocking or important you happen to see outside those commits.

### Check the evidence against the plan

Round 1 checks all of it; rounds 2 and 3 check only evidence captured again since the previous
round, and evidence the reviewer added to the plan. Read the showcase plan on the issue the PR
closes:

```bash
ptah plan read <issue>
```

Every planned item should have its comment on the PR, captured as the `ptah:open-pr` skill's
step 4 says, or be named under the PR body's `## Not captured` with a reason. Look at each piece:
compare screenshots before with after, watch each walkthrough and terminal session, read the API
examples and the red-green proof. A safety item is proven by the red-green spec it names or by a
Verified locally bullet that opens `**Bench run on <host>: passed.**`, then says what was seen. One
for that host that says `failed`, or has any other form, outweighs every pass on it. The tools read only
that result, so check that what the bullet says was seen agrees with it: a `passed` that the rest
of the bullet contradicts is **blocking**.

- **A safety item can also be proven** by the scenario it names passing at head in the Scenarios
  comment, by a bullet that opens `**Scenario run of <name>: passed.**`, read as a bench run's is,
  or by the plan's `terminal` item it names, recorded at head and exited 0. A proof that fails at
  head, or a scenario that did not play there, is **blocking**.
- **Planned evidence that is missing**, with no sound reason under Not captured, is **important**.
- **Evidence that shows wrong behaviour** is **blocking**, as the behaviour itself would be.

If the change needs evidence the plan lacks, add it to the plan, then rate its absence important.
Change the plan through its file, never by editing the comment, since both halves of the comment
are rendered from the JSON:

```bash
mkdir -p dist/showcase/plans
ptah plan read <issue> > dist/showcase/plans/<issue>.json
# add the item, keeping every existing id, and a lesson if the plan has none
ptah plan check dist/showcase/plans/<issue>.json
ptah plan post <issue> dist/showcase/plans/<issue>.json
```

`post` updates the issue's plan comment in place. A plan posted before lessons has no `lesson`, and
`check` asks for one: when the PR's author planned none, add `{ "whyNone": "…" }` with the true reason,
and rate a lesson the change plainly needs as a finding.

If the issue has no plan, check instead for screenshots if the PR changes what a page shows, and a
video if it is about interaction or adds or changes an end-to-end spec.

If the PR adds or changes an end-to-end spec the gate does not run, run it the way the project's
docs say.

### Rate each finding

| Rating        | Means                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **blocking**  | Wrong behaviour, including evidence that shows it, a safety regression, the issue not done, or the gate failing.                         |
| **important** | Should be fixed before merge but is not a bug, such as a missing spec for a real case, or planned evidence missing with no sound reason. |
| **nit**       | Style or taste.                                                                                                                          |

`dir` is an accepted abbreviation: never raise it as a finding.

### Post the round

Post **one** PR comment in this shape. `present` reads these comments to decide whether review has
ended and to show what review hardened, so keep to it:

```markdown
## Review round N

1. **blocking**: **What is wrong, in one sentence.** `path/to/file.ts:42`, and why it matters.
2. **important**: **What is wrong.** Where, and why.
3. **nit**: **What could be better.** Where.

Count: 1 blocking, 1 important, 1 nit.
```

- **One numbered item per finding**, numbered straight through the round, never restarting for each
  rating. The rating comes first, in bold, then a bold one-sentence summary, then the file and line.
- **The `Count:` line comes last**, with every rating in this order, zeros included. `present`
  refuses a round whose blocking or important count does not match the findings it reads.
- **A round with no findings** says so in a sentence, then `Count: 0 blocking, 0 important, 0 nits.`

## As the author, after a round with blocking or important findings

The author fixes and answers on the plan's `models.builder.model`. With no plan, say which model
and why when starting it.

1. Fix every blocking and important finding, or reply saying why it is declined.
2. Run the gate (see the `ptah:open-pr` skill, step 1) and push.
3. Capture again only what `ptah present stale <pr>` lists, with the commands it prints, and
   capture any item the reviewer added to the plan. A docs-only PR has no evidence to capture.
4. Post one comment answering the round, with an item per finding, numbered as in the round:

   ```markdown
   ## Round N addressed

   1. **Fixed.** What changed, in one sentence.
   2. **Declined.** Why.
   3. **Left.** Why it stays.
   ```

   Open each answer with `**Fixed.**`, `**Partly fixed.**`, `**Declined.**` or `**Left.**`. Keep
   the words blocking, important and nit out of an answer's first line, even as ordinary words:
   `present` reads one there as the answer's rating and matches it to the wrong finding.

5. After round 1 or 2, start the next round. After round 3, review has ended once every blocking
   and important finding is answered `**Fixed.**`: go to [Present the PR](#present-the-pr). For a
   docs-only PR, round 2 is the last: once its blocking and important findings are answered fixed,
   the PR is ready to merge.

## At the round cap

Round 3 is the last round, or round 2 for a docs-only PR. Fix every blocking and important finding
in it, and the cheap, clearly right nits in the same pass, then answer it as above. Do not decline a
finding at the cap into another round. If one should not be fixed, ask the user, and review stays
open until they decide:

- **They want it fixed**: fix it and answer `**Fixed.**`.
- **They want it left, or moved to an issue of its own**: open the issue if they want one, and
  answer `**Declined.**`, quoting their decision and naming the issue. `ptah present` never
  runs past a declined finding, so this PR goes to merge without a presentation.

When every blocking and important finding is answered fixed, the page shows that review stopped
at the round-3 cap.

## Once a round finds only nits

Clean them up in one pass, with no further review round:

1. Fix each nit that is cheap and clearly right.
2. Leave a nit only if it was already declined for a sound reason, would widen the PR's scope, or is wrong.
3. Run the gate and push.
4. Post one comment headed `## Nits addressed`, with an item per nit, numbered as in the round and
   opening `**Fixed.**` or `**Left.**`, with why.

The PR is then ready to merge. Merging is the user's call: never merge your own PR.

## Present the PR

A docs-only PR has no presentation: once its loop ends it is ready to merge, and `ptah present`
refuses it, saying whether review has ended.

Once the loop has ended for any other PR, with a round that found nothing, a `Nits addressed`, or
an answered round 3, build the presentation with the `ptah:present` skill. One with a round-3 finding
declined at the cap goes to merge without a presentation. One whose plan has no showcase is ready to
merge too, with no presentation. With no plan, the page tells the story from the PR body. Either way it shows the checks and what review
hardened. If `ptah present` says review has not ended, it names the round and why: fix the
comment's format or finish the loop, never present around it. Then, if a reel is wanted, make it
with `ptah reel`, as that skill's last step says.

The page's link goes in the PR's description, under `## Presentation`. If a commit follows it, even a
merge of the base branch, present again so the section names the current head.
