---
name: present
description: Build a deck that tells a PR's story from its showcase plan and evidence, once review has ended, publish it to the PR's media folder and put its link in the PR's description. Covers the storyboard, recapturing stale evidence, the narration, previewing and publishing the deck page, and the PR's Presentation section. Use after "Nits addressed", or when asked to present a PR or refresh its deck.
---

# Present a PR

The deck is for **developers and product owners**: about ten slides that take them from the
problem, through the change on screen and under the hood, to why it can be trusted and what review
hardened. It is built from the showcase plan and the evidence already on the PR, never from
anything made up. How the pieces fit is in [the showcase
reference](${CLAUDE_PLUGIN_ROOT}/reference/showcase.md#presenting-a-pr). Follow these steps in order.

A PR whose showcase plan says `"kindOfWork": "docs-only"` is never presented. `ptah present`
refuses it, as it does any plan with `"noShowcase": true`, `--draft` and `stale` included, and says
whether its review has ended, at round 2 for docs-only at the latest. Tell the user it is ready to merge once it has, and stop.

The deck is built by the builder agent `ptah plan agents <issue>` names, since presenting writes
rather than reviews. With no plan, say which agent and why when starting it.

## 1. Gather the evidence

```bash
ptah present <pr>
```

It refuses to run until:

- the review loop has ended: the latest `Review round N` has no findings, or has no blocking or
  important finding and a later `Nits addressed` or round answer follows it. It has also ended, at
  the `ptah:review-round` skill's round-3 cap, when the latest round is round 3 or later, is
  answered, and marks every blocking and important finding fixed; the verified slide then says
  "Review stopped at the round-3 cap". For a docs-only PR the cap is round 2, and present reports
  it in its refusal. A declined or unanswered blocking or important finding never ends review;
- every review round is readable. If it says a round holds a rating it could not read, fix the
  round's format or tell the user; never present around it;
- the check the adapter names in `gate.checkName` has passed on GitHub at the PR's head. If it has
  not, say so and stop;
- the head is pushed, with no uncommitted changes on its branch here;
- there is no `storyboard.json` yet. One that exists is a draft: use `publish --local` to render
  the deck page from it, or pass `--fresh` to rebuild it from the evidence, which is how new
  evidence gets in. Neither touches `narration.json`, so your words are kept.

Then it writes:

- `dist/showcase/<pr>/storyboard.json`: the drafted scenes, each with its id, its words on screen
  (12 at most), its narration, its evidence and its length. Never edit it: `--fresh` rewrites it;
- `dist/showcase/<pr>/deck/index.html` and `deck.css`: the deck page, with any `narration.json`
  applied, which links each screenshot, still and video straight from the PR's media folder.

For a PR whose body says `Part of #N` rather than `Closes #N`, add `--plan <file>`, the plan saved
with `ptah plan read <issue>`, or the deck has no story to tell from.

It reads the manifest in this checkout, or the PR's marked comments when there is none. It prints
as **stale** the evidence a commit since its capture changed a file of, with why, judged by the
files the adapter's `evidenceDependencies` name for each kind, any evidence it left out, and a
warning for any picture or video the media folder does not answer for, or any crop that is not in
`deck/crops/`. It also prints each Verified locally bullet that says something was not run, which
no slide shows as verified, each one that may say so, for you to judge, each bench or scenario
run that proves nothing and each safety proof still planned beside its evidence, with why, and each picture too small to read on its slide, for step 3.

To look at the deck before review ends, `ptah present <pr> --draft` skips the review and gate
checks, and `ptah present publish --draft <pr>` uploads the page, unvoiced, to the PR's
`deck-draft` folder without posting anything. A draft is never the PR's deck: publish refuses it,
and gathering again once review ends replaces it.

## 2. Recapture stale evidence

Run each command it prints, from a clean checkout of the PR's head. They post fresh comments, so
run step 1 again afterwards and check nothing is stale. Present does not recapture by itself:
capture is slow and uses the shared stacks. If the AWS sign-in has expired, or you were asked not
to recapture, say so and present what there is: each stale slide's footer says when it was
captured.

## 3. Write the narration

The storyboard's narration is drafted from the plan, the PR body and the review comments. Write
your words in `dist/showcase/<pr>/narration.json`, keyed by the scene's `id` from
`storyboard.json`, holding only the scenes you change and only `narration`, `onScreen` or `content`:

```json
{
  "problem": { "narration": "…", "onScreen": "…" },
  "review": { "content": { "findings": [ … ] } }
}
```

An edit's `content` replaces only the card fields it names. Every render, `--fresh` included,
applies the file, and one whose scene id is gone is printed as a warning and shown on no slide:
move it to the scene's new id or delete it.

On a slide with a video, the `narration` is an introduction, read before the video plays. Say in a
sentence or two **what to watch for, not what happens**: the video speaks its own captions as each
step happens.

Rewrite each other scene's `narration` for developers and product owners: what the slide shows, why it
matters, in plain sentences a presenter can say. Tighten `onScreen` too, and any card text in
`content` that reads badly: a finding's `problem`, `fix` and `location` (a finding that names no
file reads "the PR", so name what it is about, such as `#258 done-when`), and each `checks` lead on
the verified slide, which come straight from the PR body's bold leads. A lead that names what a
check guards against ("A spec that proves nothing") reads like a defect on screen; say what was
checked instead. Keep `onScreen` to 12 words; the render refuses more. Never add a claim the
evidence does not show: a safety proof marked not shown stays planned. A bench proof counts only
from a "Verified locally" bullet that opens `**Bench run on <host>: passed.**` for a proof naming
that host, with no bench run on it that `failed` or has another form, a scenario played by hand
from `**Scenario run of <name>: passed.**` in the same way, and a spec proof only from the red-green
spec at exactly its path; ask the author to write that form rather than reading a proof from prose.

When a red-green spec could not load at the base because the code did not exist yet, say the behaviour
is new, not that a bug was caught.

Step 1 names each picture that is too small to read on its slide. Crop it: download the shot from
its url, save the crop in `dist/showcase/<pr>/deck/crops/`, and set the scene's `content.focus` to
`{ "url": "crops/<file>", "alt": "…", "label": "…" }` in `narration.json`. The slide then shows the
crop beside the phone shot, and `publish` uploads the crop with the page. For a terminal recording,
set `content.picture` to `"crops/<file>"` instead: the slide shows the crop until its video plays.

## 4. Look at the deck

```bash
ptah present publish --local <pr>
```

It voices each slide's narration in the adapter's voice into `dist/showcase/<pr>/deck/narration/`, then
renders the storyboard with `narration.json` applied into `dist/showcase/<pr>/deck/index.html`, and
uploads and posts nothing. Where the voice cannot run, such as Polly without an AWS sign-in, it
warns and renders the deck muted. Open the
page in a browser, or shoot it with Playwright, and step through every slide: the arrow keys or a
swipe move between slides, and N shows the speaker notes. Fix what reads badly in
`narration.json`, then render again.

## 5. Publish the deck

```bash
ptah present publish <pr>
```

It refuses a storyboard built before the PR's head. It voices any slide whose words have no clip
yet, reusing the clips already published, renders the page again, uploads `index.html`,
`deck.css`, any crops in `crops/` and the clips in `narration/` to the PR's `deck/` folder under
the adapter's media prefix. A rerun replaces the deck under the same URL.

It then puts a `## Presentation` section in the PR's description, after the opening text and before
`## What changed`: the deck's link, its slides, the commit it was built at and when, and the stale
and left-out evidence. An older Presentation comment becomes a pointer to the description.

Publishing never removes text ptah did not write. The section sits between two marker comments, and
a rerun replaces it alone:

- **Edit nothing between the markers.** The start marker holds a checksum of what ptah wrote, so any
  change there, or a marker that is missing, doubled or out of order, stops the publish with a
  failure. The deck is published by then and the message gives its link, but the description is left
  as it was. Make the repair the message names in the description, then run
  `ptah present publish <pr>` again.
- **A `## Presentation` section somebody wrote by hand is replaced only when it links to this PR's
  own deck.** The heading and the line with the link go, and are printed. Anything else in it
  stays, below the new section.

Open the link from the description to check the published deck: every picture shows, and Play all
reads each introduction, then plays that slide's video with its own voice, before it turns. Anyone
who can read the PR can open it.

### The narration's voice and cost

Each run prints the voice, why `auto` chose it, the clips voiced and reused, and what voicing
cost. The voice is the adapter's `narration.provider`, as the showcase reference's Voices
describes: Polly's Ruth unless it says otherwise, at $16 a million characters, so a first publish
of a ten-slide deck costs a few cents; or Chatterbox on this machine, free, in a voice cloned from
the machine's sample, at about 5 seconds of compute a second of speech. A republish with no
narration edits voices nothing. Changing the voice or the sample voices every slide again;
`ptah voice check` shows what this machine can run.

## 6. Make the reel, if asked

A reel tells the same story without a presenter, with the same `narration.json` applied and the
deck's clips as its soundtrack, each part held until its clip ends. Once the narration is final:

```bash
ptah reel --local <pr>   # render it, then watch dist/showcase/<pr>/reel/player/reel.mp4
ptah reel <pr>           # upload it and post the Reel comment
```

Details are in [the showcase reference](${CLAUDE_PLUGIN_ROOT}/reference/showcase.md#a-reel-that-plays-by-itself).

## 7. Hand off

The PR's cycle is done. Hand off with the `ptah:handoff` skill, so the next piece of work starts in
a fresh session.
