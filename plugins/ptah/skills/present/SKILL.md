---
name: present
description: Build a PR's presentation once review has ended, one page that opens on a short spoken lesson and keeps the reviewer's proof below it, publish it to the PR's media folder and put its link in the PR's description. Covers the storyboard, recapturing stale evidence, the newcomer check, the page's words, previewing and publishing it, and the PR's Presentation section. Use after "Nits addressed", or when asked to present a PR or refresh its presentation or deck.
---

# Present a PR

The presentation is one page. It opens on **a lesson for somebody new**, a short spoken video that
teaches them the task, with a button for each step. Below it, under "Proof for reviewers", is what a
reviewer needs: what changes, before and after, the recordings, the tables, the safety rules, the
checks and what review found. It is built from the showcase plan and the evidence already on the PR,
never from anything made up. How the pieces fit is in [the showcase
reference](${CLAUDE_PLUGIN_ROOT}/reference/showcase.md#presenting-a-pr). Follow these steps in order.

A PR whose showcase plan says `"kindOfWork": "docs-only"` is never presented. `ptah present`
refuses it, as it does any plan with `"noShowcase": true`, `--draft` and `stale` included, and says
whether its review has ended, at round 2 for docs-only at the latest. Tell the user it is ready to merge once it has, and stop.

The page is built by the builder agent `ptah plan agents <issue>` names, since presenting writes
rather than reviews. With no plan, say which agent and why when starting it.

## 1. Gather the evidence

```bash
ptah present <pr>
```

It refuses to run until:

- the review loop has ended: the latest `Review round N` has no findings, or has no blocking or
  important finding and a later `Nits addressed` or round answer follows it. It has also ended, at
  the `ptah:review-round` skill's round-3 cap, when the latest round is round 3 or later, is
  answered, and marks every blocking and important finding fixed; the page then says
  "Review stopped at the round-3 cap". For a docs-only PR the cap is round 2, and present reports
  it in its refusal. A declined or unanswered blocking or important finding never ends review;
- every review round is readable. If it says a round holds a rating it could not read, fix the
  round's format or tell the user; never present around it;
- the check the adapter names in `gate.checkName` has passed on GitHub at the PR's head. If it has
  not, say so and stop;
- the head is pushed, with no uncommitted changes on its branch here;
- there is no `storyboard.json` yet. One that exists is a draft: use `publish --local` to render
  the page from it, or pass `--fresh` to rebuild it from the evidence, which is how new
  evidence gets in. Neither touches `narration.json`, so your words are kept.

Then it writes:

- `dist/showcase/<pr>/storyboard.json`: the lesson, and the parts of the proof, each with its id, its
  heading (`onScreen`, 12 words at most), its words, its evidence and its length in the reel. Never
  edit it: `--fresh` rewrites it;
- `dist/showcase/<pr>/deck/index.html` and `deck.css`: the page, with any `narration.json`
  applied, which links each screenshot, still and video straight from the PR's media folder.

For a PR whose body says `Part of #N` rather than `Closes #N`, add `--plan <file>`, the plan saved
with `ptah plan read <issue>`, or the page has no story to tell from.

It reads the manifest in this checkout, or the PR's marked comments when there is none. It prints
as **stale** the evidence a commit since its capture changed a file of, with why, judged by the
files the adapter's `evidenceDependencies` name for each kind, any evidence it left out, and a
warning for any picture or video the media folder does not answer for, or any crop that is not in
`deck/crops/`. It also prints each Verified locally bullet that says something was not run, which
the page never shows as verified, each one that may say so, for you to judge, each bench or scenario
run that proves nothing, with why, each safety proof still planned, with why when the PR has evidence
for it, and each picture shrunk to fit the page, for step 3.

**If it says no newcomer has followed the lesson yet**, do the newcomer check now, as the
`ptah:open-pr` skill's step 4 describes, then gather again with `--fresh`. A PR planned before
lessons has none: the page says so and opens on the proof, and nothing more is needed.

To look at the page before review ends, `ptah present <pr> --draft` skips the review and gate
checks, and `ptah present publish --draft <pr>` uploads the page to the PR's
`deck-draft` folder without posting anything. A draft is never the PR's presentation: publish refuses it,
and gathering again once review ends replaces it.

## 2. Recapture stale evidence

Run each command it prints, from a clean checkout of the PR's head. They post fresh comments, so
run step 1 again afterwards and check nothing is stale. Present does not recapture by itself:
capture is slow and uses the shared stacks. If the AWS sign-in has expired, or you were asked not
to recapture, say so and present what there is: the page names what is stale, and when it was
captured.

## 3. Write the proof's words

The proof's words are drafted from the plan, the PR body and the review comments. Write
yours in `dist/showcase/<pr>/narration.json`, keyed by the scene's `id` from
`storyboard.json`, holding only the scenes you change and only `narration`, `onScreen` or `content`:

```json
{
  "problem": { "narration": "…", "onScreen": "…" },
  "review": { "content": { "findings": [ … ] } }
}
```

`onScreen` is the part's heading and `narration` the text under it, which the reel also says aloud. An
edit's `content` replaces only the fields it names. Every render, `--fresh` included,
applies the file, and one whose scene id is gone is printed as a warning and shown nowhere:
move it to the scene's new id or delete it.

Keep each text to a sentence or two that says what to look at. Tighten any `content` that reads badly:
a finding's `problem` and `fix`, and each `checks` lead, which come straight from the PR body's bold
leads. A lead that names what a check guards against ("A spec that proves nothing") reads like a defect;
say what was checked instead. Keep `onScreen` to 12 words; the render refuses more. Never add a claim
the evidence does not show: a safety proof no capture shows reads as planned, and its rule as not proven yet. A bench proof counts only
from a "Verified locally" bullet that opens `**Bench run on <host>: passed.**` for a proof naming
that host, with no bench run on it that `failed` or has another form, a scenario played by hand
from `**Scenario run of <name>: passed.**` in the same way, and a spec proof only from the red-green
spec at exactly its path; ask the author to write that form rather than reading a proof from prose.

When a red-green spec could not load at the base because the code did not exist yet, say the behaviour
is new, not that a bug was caught.

The lesson's words are not here: they are in its script, and changing one means recording it again.

A before and after pair is cropped by itself to the part that changed, the same on both sides. Where it
picked the wrong part, set the scene's `content.crop` in `narration.json`, as the showcase reference
describes, or to `null` for the whole page.

Step 1 names each other picture that is shrunk to fit. Where the part that matters is hard to read, crop it: download the shot from
its url, save the crop in `dist/showcase/<pr>/deck/crops/`, and set the scene's `content.focus` to
`{ "url": "crops/<file>", "alt": "…", "label": "…" }` in `narration.json`. The page then shows the
crop above the phone shot, and `publish` uploads the crop with the page. For a terminal recording,
set `content.picture` to `"crops/<file>"` instead: the page shows the crop until its video plays.

## 4. Look at the page

```bash
ptah present publish --local <pr>
```

It renders the storyboard with `narration.json` applied into `dist/showcase/<pr>/deck/index.html`, and
uploads and posts nothing. Open the page in a browser, or shoot it with Playwright, at a laptop's width
and a phone's. Watch the lesson once through, press each of its buttons, then read the proof as a
reviewer would. Fix what reads badly in `narration.json`, then render again.

## 5. Publish it

```bash
ptah present publish <pr>
```

It refuses a storyboard built before the PR's head, a lesson no newcomer has followed, and a plan whose
lesson is not on the PR. It renders the page again and uploads `index.html`, `deck.css` and any crops
in `crops/` to the PR's `deck/` folder under the adapter's media prefix. A rerun replaces the page
under the same URL.

It then puts a `## Presentation` section in the PR's description, after the opening text and before
`## What changed`: the page's link, what it opens on, the newcomer check's result, the commit it was
built at and when, and the stale and left-out evidence. An older Presentation comment becomes a pointer
to the description.

Publishing never removes text ptah did not write. The section sits between two marker comments, and
a rerun replaces it alone:

- **Edit nothing between the markers.** The start marker holds a checksum of what ptah wrote, so any
  change there, or a marker that is missing, doubled or out of order, stops the publish with a
  failure. The page is published by then and the message gives its link, but the description is left
  as it was. Make the repair the message names in the description, then run
  `ptah present publish <pr>` again.
- **A `## Presentation` section somebody wrote by hand is replaced only when it links to this PR's
  own page.** The heading and the line with the link go, and are printed. Anything else in it
  stays, below the new section.

Open the link from the description to check it: the lesson plays with sound, every picture shows, and
each opens at full size. Anyone who can read the PR can open it.

## 6. Make the reel, if asked

A reel is a short summary of the change that plays by itself, with the same `narration.json` applied
and voiced in the adapter's voice, each part held until its clip ends. Once those words are final:

```bash
ptah reel --local <pr>   # render it, then watch dist/showcase/<pr>/reel/player/reel.mp4
ptah reel <pr>           # upload it and post the Reel comment
```

Details are in [the showcase reference](${CLAUDE_PLUGIN_ROOT}/reference/showcase.md#a-reel-that-plays-by-itself).

The voice is the adapter's `narration.provider`, as the showcase reference's Voices describes, and each
run prints which it was and what it cost.

## 7. Hand off

The PR's cycle is done. Hand off with the `ptah:handoff` skill, so the next piece of work starts in
a fresh session.
