# Showcase reference

## What it is

A PR's showcase is the evidence that tells its story to developers and product owners: what hurt
before, what changes, and why it can be trusted. It is decided when the issue starts, not when the
PR opens, so the implementation can build what the evidence needs, such as a stubbed state the app
cannot reach by itself.

Four pieces make a showcase, each run by a skill:

1. **Plan**, when the issue starts: `ptah:plan-showcase` posts one plan comment on the issue.
2. **Capture**, before review: `ptah:open-pr` runs the tool for each planned item, which posts it
   on the PR. A planned item that was not captured is named in the PR body with the reason.
3. **Review**: `ptah:review-round` checks the evidence against the plan. Missing planned evidence
   is important, and evidence that shows wrong behaviour is blocking. The reviewer may add items
   to the plan.
4. **Present**, after review: `ptah:present` builds one page from the plan and the evidence,
   publishes it to the PR's media folder, and puts its link in the PR's description. It opens on a
   short [lesson](#the-lesson) for somebody new, with the reviewer's proof below it. The same
   storyboard also renders to a reel that plays by itself.

Every tool is `ptah <command>`, from the ptah tools installed once per machine, run in the
project's checkout. Each reads the project's adapter, `ptah.config.json` or `ptah.config.mjs` at
the checkout's root. `ptah config show` prints it with its defaults filled in. The ptah README
describes every key.

## Evidence kinds

The signal in the issue decides the evidence. One change can raise several signals, and each gets
its own item. A project captures only the kinds its adapter lists in `evidenceKinds`.

| Signal in the issue                           | Evidence                                                                          | `kind`                |
| --------------------------------------------- | --------------------------------------------------------------------------------- | --------------------- |
| A page shows something new                    | Before and after screenshots at desktop and phone                                 | `screenshots`         |
| The user does something                       | A paced walkthrough                                                               | `walkthrough`         |
| A REST endpoint is new or changed             | API examples: the happy path and each error code                                  | `api-examples`        |
| Socket or message changes                     | An event timeline captured during the walkthrough                                 | `event-timeline`      |
| A bug fix                                     | A red-green proof: the regression spec fails at the merge-base and passes at head | `red-green`           |
| A rule or control change                      | A scenario comparison: the same scenarios on the base and the branch              | `scenario-comparison` |
| Anything the adapter's `safety.triggers` name | A safety scene, always: the invariant, plus the test or bench run that proves it  | `safety`              |
| Reports or charts                             | Screenshots with seeded history                                                   | `screenshots`         |
| Install or command-line work                  | A terminal session                                                                | `terminal`            |
| Docs, refactor or CI only                     | No showcase                                                                       | none                  |

## The plan

`ptah:plan-showcase` posts one comment on the issue. It starts with the marker
`<!-- showcase-plan -->`, then the readable sections (the story, the cycle, the lesson, the evidence table,
what to capture now, the build obligations), then a fenced block tagged `json showcase-plan`
holding:

```json
{
  "version": 1,
  "issue": 12,
  "audience": "developers and product owners",
  "kindOfWork": "docs-only | code",
  "size": { "rating": "small | normal | large", "reason": "one line" },
  "models": {
    "builder": { "model": "sonnet | opus", "reason": "one line" },
    "reviewer": { "model": "sonnet | opus", "reason": "one line" },
    "firstReviewer": {
      "model": "fable",
      "reason": "one line, for a large issue only"
    }
  },
  "noShowcase": false,
  "story": {
    "before": "…pain before…",
    "change": "…what changes…",
    "why": "…why it matters…"
  },
  "lesson": {
    "audience": "who it teaches",
    "outcome": "what they will be able to do",
    "words": ["up to three words to explain first"],
    "steps": ["what a person does", "in order"],
    "script": "<walkthroughs.folder>/<name>.lesson<walkthroughs.suffix>",
    "app": "left out, the default app"
  },
  "evidence": [
    {
      "id": "kebab-case-id",
      "kind": "screenshots | walkthrough | api-examples | red-green | event-timeline | scenario-comparison | safety | terminal",
      "app": "an app under the adapter's apps, on screenshots, walkthrough and api-examples only; left out, the default app",
      "proves": "one sentence",
      "setup": "what state it needs, or empty",
      "capture": "pre-review | now",
      "details": {}
    }
  ],
  "buildObligations": ["one sentence each"]
}
```

`details` depends on the kind:

| `kind`                | `details`                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `screenshots`         | `{ "pages": ["users/ada", "reports=reports/monthly"], "mode": "before-after \| after-only", "history": false }`                   |
| `walkthrough`         | `{ "script": "<walkthroughs.folder>/<name><walkthroughs.suffix>" }`, from the item's app                                          |
| `api-examples`        | `{ "requests": [{ "name": "…", "method": "GET\|POST\|PUT\|PATCH\|DELETE", "path": "/api/…", "body": {}, "expectStatus": 200 }] }` |
| `red-green`           | `{ "specs": ["packages/api/src/…/x.spec.ts"] }`, Vitest specs run by their project                                                |
| `safety`              | `{ "invariant": "…", "provenBy": ["spec, scenario, terminal item or bench run"] }`                                                |
| `scenario-comparison` | `{ "scenarios": ["cold-start"] }`, names of files in the adapter's `scenarios.folder`                                             |
| `event-timeline`      | `{}` for now, described in `proves` and `setup`                                                                                   |
| `terminal`            | `{}` for a typed session, or `{ "steps": ["say …", "timelapse …"] }` for a plain command's lines; `setup` names the command       |

`lesson` may instead be `{ "whyNone": "one sentence" }`, when a person does nothing differently.
`check` and `post` ask every plan with a showcase for one or the other. A plan posted before
lessons still reads, and its PR is still captured and presented, with no lesson.

Three conventions the format leaves to prose:

- **A `setup` starting with `Stub:`** is a state the app cannot reach by itself, such as a
  refusal. It is shot from stubbed responses, and the plan lists the stub as a build obligation.
  `ptah screenshots --images` posts the images.
- **A `screenshots` item can add `clock` and `colorScheme`** to its `details`, when its page changes
  on a date or is shown in the dark. [Screenshots](#screenshots) says how each is written.
- **A path segment in braces**, such as `/api/users/{ada}/settings`, is a value the capture tool
  looks up: here, the id of the entity in `/api/users` whose slug, name or id is `ada`.

`kindOfWork` sizes the cycle: a `docs-only` plan has `"noShowcase": true` and at most 2 review
rounds; `code` has up to 3. `ptah present` refuses any plan with `"noShowcase": true`. `size` rates the
issue, which decides the least model each role may run on and whether its design is checked before it
is built. A plan posted before ratings has no `size` and still reads. `models` names the model the
builder and the reviewers run on, chosen as the `ptah:plan-showcase` skill's step 5 says. The comment's
Cycle section reads, for a docs-only plan, "No presentation, at most 2 review rounds, reviewers on
Sonnet", then each role's model with its reason.

### Evidence from a second app

A project whose adapter names more than one app under `apps` plans each app's evidence the same
way. A `screenshots`, `walkthrough` or `api-examples` item that shows a second app says so with
`"app": "<name>"`; one that leaves it out captures the default app, the first under `apps`, or the
only app of a config with one unnamed `app`, so every plan written before apps had names still
reads. Its pages are that app's pages, its script sits in that app's `walkthroughs.folder`, and its
requests start with that app's `apiPrefix`. One plan can hold items from several apps.

`capture: "now"` is for a before state that cannot be rebuilt from the merge-base later, such as
real hardware or production. The plan lists those under "Capture now", to be taken before any code
changes.

### Posting and reading a plan

```bash
ptah plan check <plan.json>          # refuses an invalid plan or one the adapter does not allow, warns about unknown pages, routes and scenarios
ptah plan render <plan.json>         # prints the comment
ptah plan post <issue> <plan.json>   # posts it, or updates the issue's plan comment
ptah plan read <issue>               # prints the issue's plan as JSON
ptah plan ready <issue>              # fails while a large issue's design is not checked, so run it before building
```

- **Both halves of the comment are rendered from the JSON**, so they cannot disagree. Change the
  plan by changing the file and posting again, never by editing the comment.
- **The check refuses** an unknown kind, a missing field, a plan without `kindOfWork` or `models` or
  with a model its role or its `size` does not allow, a large issue without a `firstReviewer` or any
  other with one, a showcase with no `lesson` nor a reason for none, a lesson that names an issue, a
  commit or a test, a docs-only plan with a showcase, an id that is not kebab-case or is repeated, a
  key the plan does not take, a screenshot page written as a route pattern, a kind the adapter's
  `evidenceKinds` leaves out, an `app` the adapter does not name or on a kind that takes none, an
  app with no start command for screenshots or API examples, and a walkthrough script outside its
  app's `walkthroughs.folder` or a request outside its app's `apiPrefix`.
- **`post` refuses a new plan with no `size`**, and an update that drops it. `check` only warns, since
  a plan posted before ratings has none.
- **`ready` reads the issue's comments** for the last `## Design` and a `## Design check` after it with
  nothing blocking, in the shape the `ptah:plan-showcase` skill's step 11 gives. It does not
  notice a design edited after its check, so post a changed design as a new comment and have it checked
  again. An issue that is not `large` is always ready.
- **It warns** about a screenshot page or request no route in its own app's `routes` matches,
  naming that app when the project has several, and a scenario with no file in
  `scenarios.folder`. That is right only when the issue adds it. An app whose adapter names no
  routes is not checked for them. The warnings come first, even when the check then refuses.

### Whose comments count

Anyone can comment on a public repository, so the tools read a showcase plan, a review round, an
answer to one, `Nits addressed`, a design and its check, captured evidence, a presentation note and a
handoff only from somebody who can write to the repository.

- **The repository's owner always counts.** For anyone else the tools ask GitHub which permission they
  have now: `admin` and `write` count, which take in the maintain role. GitHub calls people members,
  collaborators and contributors who can only read, so that label settles nothing.
- **A comment in one of those shapes from anyone else is ignored and named** in the output, with its
  link. A bot counts as anyone else, since GitHub gives its permission as none: a capture tool
  run as one posts a new comment each time, and `ptah present` reads none of them.
- **When GitHub does not say, the tool stops**, naming the person and the comment, rather than guess. It
  tells only people who can write to the repository, so `gh` has to be signed in as one of them.
- **A capture tool updates only a trusted comment**, so a stranger's comment that opens with its marker
  never becomes the evidence.

## The evidence manifest

Each capture tool adds or replaces its own items in `dist/showcase/<pr>/manifest.json`, matched by
`id`, and keeps everyone else's:

```json
{
  "pullRequest": 265,
  "items": [
    {
      "id": "kebab-case-id",
      "kind": "api-examples",
      "commit": "abc1234",
      "capturedAt": "2026-12-02T06:00:00Z",
      "commentMarker": "<!-- showcase-api-examples -->",
      "files": { "data": "https://…/api.json" },
      "summary": "one line"
    }
  ]
}
```

`present` reads the plan and the manifest. An item is stale only when a commit since its capture
changed a file it shows, read from `git diff --name-only --no-renames <capture> <head>`. Every kind
counts `package-lock.json`, since a dependency bump changes what is captured.
The files each kind shows are the adapter's `evidenceDependencies`; a kind it names none for counts
the whole checkout. A screenshots, walkthrough or API capture of an app with its own
`evidenceDependencies` counts that app's files instead, so a change to one app leaves another
app's captures fresh. A capture's app is the one its plan item names, or the one it recorded. A red-green proof counts its spec, the spec's project under one of
`redGreen.projectFolders`, and `redGreen.sharedPaths`. A terminal session counts the whole
checkout, since its command can run anything. Markdown files never count, and specs count only for
the red-green proof that runs them. `ptah present stale <pr>` lists stale items, with why and
the command for each, at any point in review. The manifest lives only in the checkout that
captured, so `present` elsewhere reads the same items back from the PR's marked comments.

A Screenshots comment carries its plan item's id in its marker, `<!-- pr-screenshots:<id> -->`, and
a walkthrough recorded for a plan item names it in its section, so a page built from comments reads
the same ids as one built from the manifest. An older unnamed `<!-- pr-screenshots -->` comment is
still read, as the item `pr-screenshots`, matched to plan items by page; a page it shares with a
capture under its plan item's id, as after a reshoot from the plan, is dropped from it, so the page
is shown once. One capture read from both its comment and the manifest under two ids is one item:
screenshots that share an image, or a walkthrough with the same script and mp4, are kept under the
id the plan has. Screenshots are matched to plan items by id first, and by page only when no plan
item has their id, so two items over one page keep their own headlines.

## Capturing

Every capture tool runs from the PR's pushed, clean head, refuses otherwise, and reads the plan of
the issue the PR body closes (`Closes #N`). `--plan <file>` reads a plan file instead. Each posts
one comment, updated on a rerun, and uploads its media to the PR media bucket.

### Screenshots

```bash
ptah screenshots 138                               # every screenshots item in the plan
ptah screenshots --item users-listed 138           # only this item, shot again
ptah screenshots --plan dist/showcase/plans/12.json 140   # a Part of #N PR
ptah screenshots 138 dashboard users users/ada     # pages given by hand, not from the plan
ptah screenshots --after-only 138 reports/new      # a page that did not exist before
ptah screenshots --history 139 reports/monthly     # with seeded history
ptah screenshots 192 reports=reports/monthly       # a page that moved: <before>=<after>
ptah screenshots --app admin 138 people            # pages of a second app, given by hand
ptah screenshots --images dist/refused --item users-refused 138   # images shot elsewhere, as an item's evidence
```

- **With no pages, it shoots the plan's `screenshots` items**, each item's `pages`, with only the
  after side when its `mode` is `after-only` and seeded history when its `history` is true.
  `--item <id>`, repeatable, shoots only those items. Pages given on the command line win, with
  `--after-only` and `--history`, and are posted under the unnamed `<!-- pr-screenshots -->`
  marker as the item `pr-screenshots`, shot on `--app`'s app or the default one.
- **Each item is shot on its own app**, one app's stack at a time: its `start` and `stop`, its
  `readyPath` and its `ports.screenshots`, under the lock on those ports. With one app, `app` below
  is that app; with several, it is the item's app under `apps`, and `PTAH_APP` names it.

- **A `Stub:` item is left out**, since its page shot from the app would show another state. The run
  names it, with the command that posts its images, and has nothing to shoot when every item is one. `--item <id>` alone shoots it all the same, for an
  app whose start command answers with the stub.
- **`--images <folder> --item <id>` posts ready-made images** as that item's evidence, and starts no
  app. The folder holds a PNG for each page, width and side, named as the tool names its own:
  `<page>-<desktop|phone>-<before|after>.png`, with the page's slashes as dashes, such as
  `users-ada-phone-after.png`. An `after-only` item needs no `before`. A missing image, one that is
  a link, over 10 MB or not a whole PNG, one shot given for both widths, or a picture the item does not
  have is refused by name, and nothing is posted. The comment, the manifest, the page and the reel say
  the images were made elsewhere, never which commit, clock or colour scheme they show, since ptah
  cannot know.
- **`details.clock` sets the time an item is shot at**, a date and time with its UTC offset, such as
  `2027-01-01T09:00:00-07:00`. The page's own clock starts there and keeps running, at that offset
  whatever the machine's own is, for `Date` and `Intl` alike; a worker and `Temporal` keep the real
  time. Each clock gets an app of its own.
- **The app's server uses the clock only if the app reads it.** The start command gets it as
  `PTAH_CLOCK`, empty for an item with none. An app that uses it copies it to the file
  `PTAH_CLOCK_CONFIRMATION` names, before or as it starts:

  ```bash
  printf %s "$PTAH_CLOCK" >"$PTAH_CLOCK_CONFIRMATION"
  ```

  Without that, on either side, the comment says the clock was set in the browser only. The
  confirmation covers the moment, not the timezone: a server that works out a day does so in its own,
  the machine's unless the start command sets one, so make it the clock's offset too.

- **The clock's offset is used all year**, with no daylight saving. A page that shows a date from the
  other half of the year can show it an hour off, and near midnight on the day before or after.
- **`details.colorScheme` is `light` or `dark`**, what the browser says its user prefers. An item with
  neither is shot as before.
- **A run that is stopped part way clears up after its app**, however it ends: a watcher stops the
  app's processes and runs `app.stop`, so a start command that starts containers has `app.stop`
  remove them.

- **Each side runs the adapter's `app.start`** in its own checkout: the merge-base in a temporary
  worktree for "before", then head. It is started in its own process group with `PTAH_SIDE`
  (`before` or `after`), `PTAH_CHECKOUT`, `PTAH_PULL_REQUEST`, `PTAH_SERVER_PORT`, `PTAH_WEB_PORT`
  (from `app.ports.screenshots`), `PTAH_WORK_DIR`, `PTAH_SEED_HISTORY` (`1` with `--history`),
  `PTAH_CLOCK` and `PTAH_CLOCK_CONFIRMATION`,
  and is ready when `http://localhost:<web port><app.readyPath>` answers. After the shots its
  process group is stopped, and `app.stop`, if set, runs with the same variables before the next
  app starts. Items with seeded history and items without each get an app of their own.
- **Each page is shot at 1280 px and 390 px, the full height of the page**, with headless Chrome
  over its DevTools protocol. It needs Node 22.4 or later.
- **One "Screenshots" comment per item**, marked `<!-- pr-screenshots:<id> -->`, a Before and
  After table per page, is posted or updated. Each item's images go in a media folder named for
  its id, so two items over one page never share a file, and each is recorded in the manifest
  under its id.
- **A run turned away by a busy stack leaves the other run alone.** It reads the plan before it
  waits for the stack, and tears down only once it holds the stack and has found its ports free,
  so it never warns about ports another run is using.

### Walkthroughs and the PR video

```bash
ptah walkthrough 270                      # the plan's walkthroughs, posted on PR #270
ptah walkthrough 270 user-settings        # only this one, by file name or plan id
ptah walkthrough --plan dist/showcase/plans/12.json 140   # a Part of #N PR
ptah walkthrough --local                  # every walkthrough, recorded with the player, posted nowhere
ptah walkthrough --local --voiced         # the same, speaking their captions
ptah walkthrough --local --plan plan.json # the plan's walkthroughs, posted nowhere
ptah walkthrough --local --app admin      # every walkthrough of a second app, posted nowhere
ptah walkthrough --local --box http://bench-box:8080 install   # a demo on a dev box, posted nowhere
ptah walkthrough --local --fast-scenes <recording folder> "Add the beans"   # a recording again, with that scene fast
ptah video 164 [spec...]                  # the end-to-end specs at test speed
```

- **With no names, it records the plan's `walkthrough` items**, each item's `script`, and none
  of the other walkthroughs in the folder. A name given on the command line wins: a plan item's
  id, or a walkthrough's file name without the adapter's `walkthroughs.suffix`. Either way each is
  recorded under the plan id whose `script` it is, or under its own name when no plan item has it.
  The walkthroughs share one comment, which holds only the run's own, so record them again all
  together.
- **Each plan item is recorded by its own app**, from that app's `walkthroughs.folder` with that
  app's `walkthroughs.record`, one app after another, and they all share the one player and
  comment. A file name given on the command line is `--app`'s, or the default app's. Two apps'
  walkthroughs need different file names, since their recordings are gathered by name.
- **A walkthrough is a Playwright test written with `ptah/walkthrough`.** Its scenes use only the
  verbs `caption`, `click`, `type`, `choose`, `waitFor` and `emphasis`, and `walkthrough(script)`
  makes it a test that records a paced screencast with chapter cards, captions placed clear of
  their subject, a drawn cursor, spotlights and time-lapses. Every pause comes from the pacing
  module, so a script never writes a wait.
- **A step can move the picture in on what it is about**: `type(field, 'Mend the trellis', { zoom: true })`,
  and the same on `caption`, `click`, `choose`, `waitFor` and `emphasis`. The part is shown up to twice as
  large from the moment the step starts, and the picture goes back to the whole page as it ends, or
  straight to the next part when the next step zooms too. A caption zooms on what the step after it
  acts on, or shows the whole page, with a warning, when that is not on the page yet. A `waitFor` zooms
  once its target is on the page, and keeps in view both where that starts and where it ends up. One that
  is over at once holds its close-up, after its timeout, until it can be seen. Give `zoom` a locator, `{ zoom: (page) => page.getByRole('dialog') }`, to show more or
  something else. In a scene that zooms, the captions are drawn on the finished picture, so none is
  enlarged or cut off, and one sits at the top where the part shown would be under it. Zoom wherever
  the app's own text has to be read: at the whole page's size it cannot be, on a phone or in a
  window. A walkthrough with no zoom comes out as it always has.
- **A `waitFor` has one timeout for its target and its text**, 30 s unless the step gives
  `timeoutMilliseconds`, so a target that appears only later, such as a list shown after signing
  in, needs no longer `actionTimeout` for the whole script. The two waits share that timeout, so a
  step that gives a short one must leave room for the target to appear and its text to arrive.
  Scrolling to the target and waiting for the page to settle use it up too. `zoom: true` uses up none
  of it, and a zoom on a part of its own finds and scrolls to that part within it. `0` waits without
  limit. `timelapse: true` squeezes the wait for the target too.
- **A scene that repeats an earlier one can play fast**: `scene(title, description, steps,
{ fast: true })`. Its title card keeps its full length; the steps after it play sped up, under a
  badge with the speed, so the whole scene takes about 8 s at the review tempo. The speed stops at
  4×, so the pointer can still be followed. A caption that would go before it can be read holds the
  frame it was read on until it has been, so a scene with a lot to read runs longer. A wait with
  `timelapse: true` inside it is squeezed once, as it is anywhere. The chapters, captions, posters
  and length warnings are all timed by the video as played, and the run prints each scene's
  recorded and played length and each caption's time on screen.
- **`--fast-scenes <recording folder> [scene title...]` renders a finished recording again** with
  exactly the scenes named playing fast, and with none named, every scene at normal speed. It
  works from the folder's real-time video and `timeline.json`, so it visits no app or box, and an
  older recording works too. The video, chapters, captions, posters and GIF are made beside the
  folder and replace its files only once all are made. A title the recording does not have is
  refused with the titles it does, and a title several scenes share speeds up all of them, so a
  first scene to keep at normal speed needs a title of its own. It does not touch the player page
  `ptah walkthrough` wrote.
- **A recording with anything sped up or zoomed keeps its real-time video**, `<name>.realtime.mp4`, beside
  the final one, since rendering it again needs it. `ptah demo` passes over it.
- **`choose(label, option)` finds the select by its accessible name**, in the open dialog when
  there is one and on the page otherwise. A native `<select>` gets its option chosen directly,
  since the browser draws its list outside the page; an ARIA combobox is clicked open and its
  option clicked. An app whose selects or dialogs have no accessible role or name, or whose fixed
  header covers the top of the page, passes `pageParts` with its own `findOpenDialog`,
  `findSelect`, `findOption` and `headerPixels`.
- **The recording needs a fixed size and a long timeout.** The screencast is 1920 × 1080, which
  takes a 1280 × 720 viewport at `deviceScaleFactor` 1.5 and the launch argument
  `--force-device-scale-factor=1.5`: spread `RECORDING_USE` from `ptah/walkthrough/settings` into
  the Playwright config's `use`. The recorder checks the size before it starts and stops within
  seconds, naming what to set, if the page or the frames are any other size. A paced recording
  and its finishing take minutes, so `walkthrough()` gives its tests
  `WALKTHROUGH_TIMEOUT_MILLISECONDS` (10 minutes); set it as the config's `timeout` too, and in any
  test that calls `recordWalkthrough` itself.
- **A walkthrough whose setup needs the project's own fixtures** passes its own `test`, or calls
  `recordWalkthrough(page, browser, script)` from one. `PTAH_WALKTHROUGH_TEMPO=present` records
  at the slower presenting tempo.
- **`ptah/...` resolves to this machine's install in what `ptah walkthrough` and `ptah lesson` run**,
  and in any other command run as `ptah exec -- <command>`. It needs Node 22.15 or later. The ptah README's "Scripts
  that import ptah" says how to keep these files out of a CI typecheck.
- **The adapter's `walkthroughs.record` runs them.** It gets the script paths as arguments, with
  `FFMPEG` and `PTAH_RECORDINGS_FOLDER` set, and is usually `npx playwright test --config <its
config>` with the app started by the config's `webServer` or by the project's own stack script.
  The recorder writes one folder per walkthrough there (the video, `chapters.json`,
  `captions.vtt`, `poster-<n>.png`, `walkthrough.json`, `timeline.json`). The fixture project's
  [walkthroughs](https://github.com/gregunderwood/ptah/tree/main/fixture/walkthroughs) are a small
  working example, including a native select on the page, one in a dialog, and an ARIA combobox.
- **`ptah walkthrough` posts them** with one player page, the mp4s, GIFs, captions and posters, and
  one comment marked `<!-- showcase-walkthrough -->`, whose section for a plan item names it:
  ``For the showcase plan's `<id>` item.`` It records a `walkthrough` item per walkthrough in the
  manifest, under its plan id.
- **`--box <address>` records demos on a real dev box**, not walkthroughs on the stack. A demo
  script, which records a demo, is written with `ptah/walkthrough`, in the adapter's `demos.folder` with its
  `demos.suffix`, recorded by `demos.record` with `PTAH_BOX_URL` set to the box and
  `PTAH_RECORDINGS_FOLDER` to `demos.recordingsFolder`. It takes no stack lock, starts no app and
  resets nothing: the demo drives the box's own app and leaves it as the demo left it. Each demo
  gets an mp4 and a GIF side by side in its folder, which the run prints; it writes no player
  page and uploads and posts nothing. Give each demo by name, not a path; a stack walkthrough's
  name is refused, and so is any script with `prepare` or `cleanUp` while `PTAH_BOX_URL` is set,
  since those set up and clear data a real box must keep.
- **A box records only under `--local`**, so a demo on a real box never reaches a PR.
- **The box must be a dev box the adapter lists**, in `demos.devBoxes`, checked before anything
  records. An address is refused when it is not an http or https address, carries a username or
  password, gives the box by number, has a production box's name from `terminal.refusedHosts` as
  any of its labels, or names a box the list does not have. An address may add `.local` to a
  listed name, as mDNS gives it; the list itself names each box without it, and never by
  number. The demo's Playwright config can check again before a browser opens:
  `await requireDevBox(process.env.PTAH_BOX_URL)` from `ptah/showcase/dev-box-rule.mjs` returns
  the address or throws the refusal. A config Playwright loads as CommonJS, as it does a `.ts` one
  in a project without `"type": "module"`, cannot await, so it calls `requireDevBoxSync` instead.
  That needs Node 22.12 or later; an earlier one fails with `ERR_REQUIRE_ESM`, and upgrading Node
  is the fix, not the `import()` the error suggests. ptah must resolve to a path under a
  `node_modules` folder, as an installed copy or a link to one does. A link to a checkout fails
  with `Cannot use 'import.meta' outside a module`, since Playwright rewrites files outside
  `node_modules`, unless `NODE_OPTIONS=--preserve-symlinks` is set. The adapter may be a
  `ptah.config.mjs`, but not one with a top-level `await` or `import.meta`, which it refuses to
  load.
  The fixture's
  [demos](https://github.com/gregunderwood/ptah/tree/main/fixture/demos) record against
  `localhost`, a dev box it lists beside `bench-box`, with the fixture app started by hand.
- **The adapter's `video.record` records the specs** with `PTAH_VIDEOS_FOLDER` set, writing each
  test's webm in run order. `ptah video` joins each spec's tests into one mp4 and posts them with a
  player. It needs ffmpeg: `$FFMPEG`, or `ffmpeg` on the `PATH`.

### Videos that speak their captions

A walkthrough or terminal video on a PR speaks its own captions, in the adapter's `narration` voice,
as each step happens. The words come from a walkthrough's `caption` verbs, a typed session's `say`
steps, and [the lines given to a plain command](#lines-for-a-plain-command).

- **A step is held until its line has been said**, as in `ptah demo`: the frame stops while the
  caption is still shown, so no line is cut or runs into the next. A sped-up wait stays sped up,
  under its line. The captions file, the chapters and the length are moved to match.
- **The voice is added at capture**, so the player page and the mp4 have it. On the presentation's
  page a recording starts muted, since only the lesson is there to be listened to.
  A clip is named by a hash of its words and voice and kept in
  `dist/showcase/<pr>/spoken-captions/`, so a recapture during review voices only captions whose
  words changed.
- **A capture speaks only in a voice somebody chose.** With neither the adapter's
  `narration.provider` nor `PTAH_NARRATION_PROVIDER` set, the video is silent and the run says which
  to set, since the default voice is paid. A reel and a demo still use that default.
- **A video with no lines warns**, saying where to add them.
- **A capture never fails for want of a voice.** When any caption cannot be voiced, as with an
  expired AWS sign-in, the run warns and posts the video silent, with its captions. Run it again
  once a voice can run; `ptah voice check` says what can.
- **`spoken-captions.json` beside the video** gives each line's step, when it is spoken, and how
  long its step was held, with the length of the silent video, of the spoken one and, for a terminal
  recording, of the session itself.
- **The inline GIF is silent** and holds no step for its line, so it may be shorter than the mp4. The
  comment says the player and the mp4 have sound.
- **A `--local` recording is silent unless given `--voiced`**, since `ptah demo` speaks its clips
  itself. A demo on a box takes no `--voiced`.

### API examples

```bash
ptah api-examples <pr>
ptah api-examples --local origin/main --plan dist/showcase/plans/<issue>.json   # post and upload nothing
```

- **Each side runs `app.start`** as for the screenshots, on `app.ports.apiExamples`, and is ready
  when `http://127.0.0.1:<server port><app.apiReadyPath>` answers. An app that also has
  `ports.screenshots` serves pages, so its `http://localhost:<web port><app.readyPath>` must answer
  too: a start command that sets the app up through its own API starts the web last, and no request
  is sent before then. Whether a side serves pages is read from its own config, so a base from before
  the app had a web is captured by its server alone. Each item's requests go to its own app, one app's
  stack at a time, and all of them are posted in one comment.
- **An app that is not ready 4 minutes after it was started stops the run**, its server and its web
  together, or after `SHOWCASE_START_WAIT` seconds, for screenshots too. The message says what the
  address last answered and which setting names it.
- **A braced path segment is looked up** in the collection before it, under `app.apiPrefix`. When
  nothing matches, or that side has no such route, the text in the braces is used as it is.
- **A route the base lacks answers 404**, and that is the "before" of a new endpoint.
- **Each request records** the curl line, against `app.curlBaseUrl`, the status, the error code
  from the body's `code`, and the response. A status other than the plan's `expectStatus` is
  flagged and warned about, but does not stop the run.
- **Secrets are redacted**: any field whose name has a secret word, such as `token`, `password` or
  `apiKey`; any bearer token or JWT; and the password in a URL.

### Red-green proof

```bash
ptah red-green <pr>
ptah red-green <pr> packages/api/src/rules/limits.spec.ts   # only these specs
ptah red-green --local 948a1fc^ packages/api/src/rules/limits.spec.ts
```

- **Each spec, as it is at head, is copied into a worktree at the merge-base** and run there with
  its project's own Vitest config: the nearest folder holding `redGreen.projectMarker`
  (`package.json` by default). Then it is run at head.
- **It must fail at the base and pass at head.** A spec that passes at the base proves nothing,
  and one that fails at head is an error: the tool prints the report, posts nothing and exits 3.

### Scenario comparison

A project with scenarios names its own capture command in `scenarios.capture`, given the PR
number, and keeps the comparison's report in the project, since what a scenario measures belongs
to it. ptah checks the plan's scenario names against `scenarios.folder` and lists the
`scenarios.safetySet` the planner must include.

`present` reads the comparison back from the manifest or from a comment, as it does other
evidence, so the project's tool writes:

- **A manifest item for each plan item**, of kind `scenario-comparison`, with its `commit` and
  `files.data`, the URL of a `scenarios.json`.
- **One comment opening `<!-- showcase-scenarios -->`** that says `` this PR's head, `<commit>` ``,
  links `[scenarios.json](<url>)` and has a `` ### `<id>` `` heading for each plan item.
- **`scenarios.json`** with `items`, each with its plan item's `id` and its `scenarios`, each of
  those with its name as `scenario` and its `outcome`. An outcome of `passes-on-both-sides`, `passes-only-at-head` or
  `passes-at-head-unplayed-at-base` has passed at head; `fails-at-head` and `unplayed-at-head` have
  failed. Any other proves nothing.

A comparison is stale once a file under `evidenceDependencies.scenario-comparison` changes, or
anything in the checkout when the adapter names none, and `scenarios.capture` plays it again.

### Terminal sessions

```bash
ptah terminal <pr> <id> -- <command>...                    # posts it on the PR
ptah terminal --plan <file> <pr> <id> -- <command>...      # for a PR that says "Part of #N"
ptah terminal --steps <file> <pr> <id> -- <command>...     # with lines for a plain command, instead of the plan's
ptah terminal --local <id> -- <command>...                 # into dist/showcase/local/terminal/<id>/
ptah terminal --local --voiced <id> -- <command>...        # the same, speaking its captions
ptah terminal --local --replace-steps <id> <steps file>    # the captions placed again
```

- **script(1) from util-linux records it**, in a pty sized 100 × 28, and ptah turns its logs into
  an asciicast, `terminal.cast`, opening with the command at a `$` prompt. A pause longer than
  2 s is cut to 2 s. The command runs in the checkout, through `env`, so leading `NAME=value` words
  set variables.
- **It is drawn by ptah's own renderer** in Chrome and encoded to an mp4, a GIF and a still, the first
  picture with something printed under the command.
- **A credential never reaches the recording.** Any variable whose name has a secret word has its
  value replaced with `[redacted]` wherever it is printed, and so does any bearer token, JWT and
  password in a URL. A credential under 4 characters is refused instead. One set inside an
  `sh -c` script is refused, since it could not be masked.
- **A command that names a host in the adapter's `terminal.refusedHosts` is refused**, in any case
  and inside an address, even under `--local`.
- **A command that gives a host by number is refused**, even under `--local`, since it could be any
  box. The rule catches an accident, such as recording `ssh 10.0.0.50`, not somebody hiding an
  address. A typed session's text is held to it too. It refuses:
  - **a whole address anywhere in the text**, inside quotes and scripts too: four numbers with
    dots, in decimal, octal or hexadecimal, or an IPv6 address, such as `[fe80::1]` or
    `::ffff:10.0.0.50`. A version such as `1.2.3.4` reads the same, so it is refused too;
  - **one to three numbers, such as `10.50` or `167772210`, only where a host stands**: after
    `://`; after `user@` when it is a single number or a colon follows; in `/dev/tcp/` and
    `/dev/udp/`; in a `socat` address such as `TCP:10.50:80`; as the value of `--host`,
    `--hostname`, `--proxy`, `--preproxy`, a `--socks` option, `-connect`, `HostName` or
    `ProxyJump`; as the value of the one-letter host or proxy option of a client the rule lists,
    such as `ssh -J`, `curl -x` or `psql -h`; or as the first operand of a listed client that takes
    a host there, such as `ssh`, `scp`, `rsync`, `ping`, `curl` or `nc`.
    `tools/showcase/short-addresses.mjs` has the list. A number after an option counts as that
    operand too, unless the option is one listed there as taking a decimal, such as `curl -m`, so
    `curl --silent 10.50` is refused, and so is a decimal after an option not listed or after
    joined ones, such as `curl -sm 2.5`.
- **What still records:** a loopback address, such as `127.0.0.1` or `::1`; `0.0.0.0` and `::`, by
  which a server listens on its own machine; and a decimal anywhere else, such as
  `mosquitto_pub -m 21.5` or `ssh bench-box sleep 1.5`.
- **What the rule does not see:** one to three numbers held in a variable, in a here-document,
  inside a forwarding such as `-L`, after a first operand, as in `scp notes.txt 10.50:` or
  `dig notes.example @10.50`, or given to a client it does not list, such as
  `git clone 167772210:notes`; an address a script builds from parts or breaks up with quotes; an
  IPv6 address with no digit in it outside a URL, which reads as a name such as `db::add`; and what
  a script file the command runs does. For a number that is no host but is refused, put the command
  in a script and record that.
- **A dev box, one the adapter lists in `demos.devBoxes`, is reached only under `--local`**, which
  uploads and posts nothing. A PR recording that names one is refused. A loopback name such as
  `localhost` is this machine, never a dev box for this rule, so a PR recording against the local
  stack still works where the adapter lists `localhost` for demos.
- **ptah terminal tells the command how it is recorded.** It sets `PTAH_TERMINAL_RECORDING` to
  `local` or `pull-request`. It writes the names of the variables it will mask, each with a
  digest of its value, to a file only you can read in its own work folder, removed when it ends,
  and sets `PTAH_TERMINAL_MASKED_VARIABLES_FILE` to that file's path, so nothing derived from a
  secret is in the command's environment. The recording masks each digest as it masks the value.
  A command whose words set either variable is refused.
- **Only the command's own words are checked.** A wrapper, such as a script that runs other
  commands, is trusted: what it does inside, such as reaching a host, exporting another
  `PTAH_TERMINAL_RECORDING` or setting a credential, is not seen, so record a wrapper only when you
  know what it does. `env -S` (`--split-string`) builds variables from text the check cannot read,
  so a command whose own words run it is refused; inside a wrapper it is trusted like the rest.
- **A command that fails is still posted**, with its exit code, since a refusal can be the point.
- **The comment**, marked `<!-- showcase-terminal:<id> -->`, one per item, gives the plan's proof,
  the command, how long it ran and how it exited, what was masked, the GIF, the player, the mp4,
  the asciicast and the transcript's end.

### Lines for a plain command

A command that runs by itself takes lines too, each tied to a mark in its output, never to a clock
time. Give them in the plan item's `details.steps`, or in a file with `--steps <file>`, which wins
over the plan's:

```json
"details": {
  "steps": [
    "say The server is packaged for production, which takes about two minutes.",
    "timelapse Bundle written",
    "say Its production dependencies are installed.",
    "wait Package ready",
    "say The package is ready."
  ]
}
```

They are a typed session's `say`, `wait`, `timelapse`, `start`, `stop` and `pause` steps, as the table
below describes. The first `say` shows from the start, and each later one from where the text before it was
printed. `timelapse` speeds up a long stretch while the line before it is on screen and spoken, so
every long wait needs a `say` ahead of it. A step that types is refused before anything runs. When a
text is not in the output the recording is kept without its lines, saying which was missing, so try
them first on a `--local` recording with `--replace-steps`, which runs nothing. A typed session
takes none of these: its lines are in its own steps file.

**Show only the part that matters.** `start` and `stop`, each on its own line after the `wait` for what it
follows, cut the video to what happened between them:

```json
"steps": ["wait Bundle written", "start", "say The package is checked.", "wait Package ready", "stop"]
```

The video opens with what was on the screen by the first mark, under the line in force there, and rests
on the second. Either may be left out. The whole recording is kept beside it, silent, and the comment and
the presentation say how much is shown and link to it. A `say` cut away is never seen or heard, and the
console names it. When both land on one moment, as when a command prints everything at once, nothing is
cut and the console names the line. A video over a minute long with neither is warned about.

Marks printed close together, as a script prints in bursts, are pulled apart in the video, for a
typed session too: each caption is up for at least a second, and spoken, before the output after its
line appears. The asciicast and the transcript keep the session as it was recorded. The comment gives
the session's own length, how long output was held back, and how long the video runs.

### Typed sessions

```bash
ptah terminal --local <id> -- ptah typed-session <steps file>   # on a dev box, or locally
ptah terminal <pr> <id> -- ptah typed-session <steps file>      # a local shell only
```

A typed session plays a step script in a pty of its own, 100 × 28 like the recording, so an
interactive setup with prompts and menus can be recorded and re-recorded on demand. It opens a
plain local `bash`, or, with a `host` line, `ssh -tt` with `BatchMode` to that host, which must be
a dev box. It types at the review tempo, a key at a time, pasting a line too long to type, and
prints everything the session shows, which `ptah terminal` records like any command. The command
that runs it is not shown above it, since the session shows its own prompt.

A step script, `<name>.steps`, has one step a line; `#` starts a comment:

| Step                 | What it does                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `host <name>`        | Opens over ssh on that dev box. At most one, before the first step; without it the shell is local.                                      |
| `type <text>`        | Types the text as written, then presses Enter.                                                                                          |
| `type-secret <NAME>` | Types the value of the environment variable `NAME`, then presses Enter.                                                                 |
| `wait <text>`        | Waits until the text is printed after the last key pressed, colour codes aside.                                                         |
| `timelapse <text>`   | Waits like `wait`, and squeezes the stretch from the last key pressed until the text appears.                                           |
| `say <text>`         | Shows the text as a caption under the terminal from this moment. Types nothing.                                                         |
| `start`, `stop`      | Where the video starts and stops: what was printed before the one or after the other is cut from it. One of each at most.               |
| `key <key> [count]`  | Presses a key, such as `key Down 2`: `Enter`, `Tab`, `Space`, `Escape`, `Backspace`, `Up`, `Down`, `Left`, `Right`, `Ctrl-C`, `Ctrl-D`. |
| `pause <seconds>`    | Waits that long, such as `pause 1.5`.                                                                                                   |
| `timeout <seconds>`  | How long each later `wait` waits, 30 s until set.                                                                                       |

- **A wait that never sees its text fails the session**, naming the step's line and the screen's
  last lines, and so does a step after the session has ended. Once every step is done, the runner
  exits with the session's own exit code.
- **Where it opens is checked twice**, by `ptah terminal` before anything records and by the
  runner itself, which also checks a session started from inside a wrapper. The runner trusts the
  recording mode it is given, so it holds a wrapper to the rules only as far as the wrapper leaves
  that mode alone. A session
  on a host in `terminal.refusedHosts` is refused everywhere, one on a host `demos.devBoxes` does
  not list is refused, and one on a dev box records only under `--local`. Typing the name of any
  other listed host is refused, so a session stays on its own host. The steps file may be named
  after the box it opens on.
- **A credential is typed with `type-secret`** from a variable whose name looks like one, such as
  `DEMO_PASSWORD`, so the recording masks it wherever it is echoed. Give it to `ptah terminal`
  through its environment or as `env NAME=value` before the command. The runner types it only when
  that file lists the variable with that value, so one a wrapper sets or changes, such as a
  password a script fetches, is refused before anything is typed. Run by hand, outside
  `ptah terminal`, the runner refuses every `type-secret` step, since nothing would mask it. A `type` that
  sets one, such as `export DEMO_PASSWORD=…`, is refused, and so is a `type-secret` whose variable
  is unset, does not look like a credential, or whose value names a listed host.
- **A full-screen program is drawn as it was seen.** The terminal screen keeps the alternate screen
  (CSI `?47`, `?1047` and `?1049` `h` and `l`), so a menu draws over the shell and the shell comes
  back as it was when the menu leaves; the transcript keeps the lines above a full-screen program
  that never left. It also follows scrolling regions and cursor saves, as `apt` draws its
  progress bar.

- **A `say` caption lasts until the next one or the clip's end.** It is drawn under the terminal,
  which a captioned clip draws smaller to leave room, and written to `captions.vtt` beside
  `terminal.mp4`, which the PR's video speaks, as does `ptah demo`. A clip with no `say` steps is drawn as before.
- **A `timelapse` is squeezed as a walkthrough's is**, into about 2 s with a `⏩ N s later` label,
  from the first thing printed after the last key, such as its Enter's new line, until the text
  appears. N counts the recording's own time, after pauses over 2 s were cut, so a wait that prints
  nothing is already short and a stretch under 3 s plays as recorded. The console says which.
- **Captions and timelapses are placed after the session has run**, by lining the steps up with
  what the recording printed: a `type` with its echo, starting a word, printed once the runner
  could have begun typing and followed by the Enter's new line, readline's redrawing at the right
  margin aside; a `wait` or
  `timelapse` with its text, each in order; a `key` when it was pressed, once the pauses before it
  had passed; a `type-secret`, which is not echoed, at the first output once it was typed; a
  `say` where the step before it was seen, plus its pauses. Captions and timelapses are timed by the mp4, which starts at the
  session's first output.
  When a session's own steps do not line up, the recording is kept without them, saying so.
- **`--replace-steps` places a steps file on a recording made already**, in
  `dist/showcase/local/terminal/<id>/`, and renders its mp4, GIF and `captions.vtt` again, running
  nothing, so a recording on a dev box can gain captions without the box being set up again. It
  refuses a steps file whose `type`, `wait` or `timelapse` is not found in order, naming its line,
  and leaves the recording as it was. A steps file that marks nothing renders it
  plain. It works only with `--local`.

The fixture's
[typed-sessions](https://github.com/gregunderwood/ptah/tree/main/fixture/typed-sessions) list the
notes with captions and a timelapse, answer a `whiptail` menu, sign in with a masked password, and
open on its dev box and its refused host.

## Waiting for a stack

Each throwaway stack takes one run at a time: the screenshots and the API examples are named by
their server port, each app's by its own, and the walkthroughs and the PR video share the `e2e`
stack. When several
agents reach capture together, the tools queue instead of refusing.

- **Each stack has a lock**, `$XDG_RUNTIME_DIR/<project name>/<stack>.lock`, or under
  `/tmp/ptah-<user id>` without that variable, held with `flock` for the whole run. The folder is the
  user's alone, and one that belongs to somebody else is refused.
- **A run that has to wait says once who it waits for**: the PR and the worktree.
- **A run that dies frees the stack, however it ends**, even killed: a small watcher stops the
  process groups the run started and runs its app's stop command, as the project's config gives it,
  then lets the lock go. One that could not be run is tried again by the next run, which names it if it
  still cannot be.
- **It gives up after 45 minutes**, or `SHOWCASE_LOCK_WAIT` seconds, naming the holder.
- **The port check still follows the lock**, for anything outside the tools holding a port.
- **A tool started by another** runs in its caller's turn: `PTAH_HELD_STACK_LOCKS` names the stacks
  its caller holds. A project's own recorder that sources ptah's `tools/lib/stack-lock.sh` takes
  part in the same queue.

## Where PR media is stored

Screenshots, GIFs, mp4s, players and presentations go to an S3 bucket and are served from S3's own HTTPS
address. Nothing is committed to git.

- **The adapter's `media` names the bucket's CloudFormation stack, its region and the AWS
  profile.** `ptah media-deploy` creates or updates it from ptah's template.
- **Each repo uploads under its own prefix**, `pr/<repository>` unless `media.prefix` says
  otherwise, so PR numbers from different repos never share a folder. Each run uploads to
  `<prefix>/<pr>/<commit>-<time>/`, never replacing a file. A PR's presentation is the one exception: it
  lives in `<prefix>/<pr>/deck/` with `no-cache`, so a rerun replaces it under the same URL.
- **A lifecycle rule deletes PR media `media.retentionDays` days after upload**, 180 by default. Demos
  have a folder of their own, `media.demoPrefix`, and are never expired.
- **The media is public by URL**, since GitHub fetches comment images through its own proxy.
  Nothing can list the bucket. Keep real hosts, addresses and names out of the frames.
- **Uploading needs AWS credentials.** Sign in with `aws login`; the tools use `media.profile`
  unless `AWS_PROFILE` is set.

## The lesson

```bash
ptah lesson --local [name]                # records, voices and renders it, into dist/showcase/local/lesson/; posts nothing
ptah lesson <pr>                          # the same for the plan's lesson, uploaded and posted on the PR
ptah lesson packet <pr>                   # what a newcomer is given: the lesson's pictures and words, and nothing else
ptah lesson answer <pr> <answer.json>     # judges what they wrote, and records it on the PR
```

A lesson is one spoken video, three minutes at most, that teaches somebody who has never seen the
project one task. Its steps are taught in full, once, and it says nothing a viewer would need the
code or the issue to follow.

Its script sits beside the walkthroughs, as `<name>.lesson<walkthroughs.suffix>`, and is played by the
same `walkthroughs.record` command, so a project that records walkthroughs needs no new section:

```js
import { lesson, line, outline, press, step, typeText } from 'ptah/lesson';

lesson({
  name: 'add-a-note',
  title: 'Add a note to your list',
  startAt: '/notes',
  outcome: 'In the next minute, you’ll learn how to add a note to your list.',
  words: [
    {
      word: 'A note',
      meaning: 'One thing to remember.',
      say: 'A note is one thing to remember.',
    },
  ],
  overview: 'It takes two steps. Type the note. Then add it.',
  steps: [
    step('Type the note', 'in the field under the list', [
      line('Under the list, type the note. We’ll type: Mend the trellis.', [
        typeText(newNoteField, 'Mend the trellis', { at: 'Mend' }),
      ]),
    ]),
    step('Add it', 'and see it join the list', [
      line('Now press Add note.', [press(addNoteButton)]),
      line('And there it is, at the end of the list.', [
        outline(lastNote, { at: 'there' }),
      ]),
    ]),
  ],
  trouble: [
    line('If nothing is added, the field was empty.', [
      outline(newNoteField, { at: 'field' }),
    ]),
  ],
  recap: 'So: type the note. Then add it.',
});
```

- **It always runs in one order**: what you will learn, the words to know, the steps in short, each
  step, what to do when it goes wrong, and a recap. `notYet` adds a plain notice before the first step
  when part of it does not work yet, and the page shows it too.
- **The words are written first, and the picture is made to fit them.** Each `line` is a sentence or two
  about one thing, voiced as one clip. An action happens on the words its `at` names: `outline` draws
  round what is being named, `typeText` types, `choose` picks from a list, `change` runs what something
  outside the page would do, and `goTo` opens an address. `press` waits until its line has been said,
  then shows what the press did. `runCommand` draws a terminal, alone on its line.
- **The camera moves by itself** to what a line is about, and cuts to the whole page when a press opens
  another page or a dialog. `line(say, actions, { wholePage: true })` keeps it back.
- **The sentence being said is always on screen**, in a bar under the picture, beside the step it
  belongs to. One too long for the bar is refused. The title shows alone, unspoken, for a moment first,
  so a browser's own controls cover no words before the video plays.
- **A lesson is refused** when it would run past three minutes, when a line or a card names an issue, a
  pull request, a commit or a test, and when an action is timed to words its line never says.
- **It has to be spoken.** With no voice named in `narration.provider` or `PTAH_NARRATION_PROVIDER` it
  stops and says so. Its clips are kept as the captured videos' are, so recording it again voices only
  lines whose words changed.
- **When a word is said is worked out from the pauses in its clip**, since a voice on this machine does
  not say. It is usually within a fifth of a second, so time an action to a phrase that starts a
  clause where it must be exact.

### The newcomer check

A lesson is ready when somebody who has only the lesson can say how to do the task.
`ptah lesson packet` makes a folder with pictures of every line, the words said, and an answer to
fill in. Give that folder, and nothing else, to a fresh reader: a person new to the project, or an
agent started with no other context.

They write, for each numbered step, every thing they would press, choose or type, in order, by the
words on the screen. `ptah lesson answer` sets that beside what the lesson itself presses and types,
and fails an answer that leaves one out, puts one out of order or stays vague. It also fails a reader
who could not do it, met a word they did not understand, or lost the thread.

- **It checks names and order, and nothing else.** Whether the reader understood why is for a person
  to judge, so the PR comment sets the lesson's own names beside the reader's words, step by step.
- **A control goes by the words a reader can see on it or beside it.** Text hidden for screen readers
  and the words an icon font turns into a picture do not count.
- **An icon with no words is named by calling it an icon**, or by a telling word of its label, so “the
  menu icon” is right for a button labelled “Open menu”. That it is the right icon is not checked, so
  the comment gives its label for you to compare.
- **A field with no words to see, or an icon with no label, is not checked**, and the comment
  marks it so. A lesson with nothing to check never passes.
- **An answer in another form than the packet shows is refused**, and nothing is saved or posted.
- **What would only have helped them fails nothing.** It is printed, and shown on the PR, for you to
  judge.
- **The answer is about one video**, so a lesson recorded again is checked again. `ptah present
publish` waits for a pass.

## Presenting a PR

```bash
ptah present <pr> [--fresh]          # checks, then writes the storyboard and the page
ptah present publish --local <pr>    # renders the page again; uploads nothing
ptah present publish <pr>            # checks a newcomer followed the lesson, renders, uploads to the PR's deck/ folder and puts it in the PR's description
ptah present stale <pr>              # lists stale evidence with the commands that capture it again
ptah present offline <stub.json>     # builds the storyboard and page from a stub PR and manifest, touching neither GitHub nor S3
```

- **The page opens on the lesson**, with a button for the start, each step and what to do when it goes
  wrong, and a plain notice of anything that does not work yet. Playing the lesson plays nothing
  else. With no lesson it says so, with the plan's reason, and opens on the proof.
- **"Proof for reviewers" is below it, under its own heading**: what changes, before and after side
  by side, the recordings, which start muted, the API and test tables, one table of safety rules
  with the proof of each, or that it is not proven yet, what was checked, what review found and what
  comes next. Each picture is shown whole, however tall, and opens at full size. An issue number, a commit or a test's name appears only there.
- **`publish` refuses a lesson nobody new has followed**, and a plan whose lesson is not on the PR.
- **It runs only once review has ended, with the gate green at head**: the check named
  `gate.checkName` must have passed on GitHub at the PR's head.
- **The presenter's words go in `dist/showcase/<pr>/narration.json`**, never in the storyboard.
- **`--draft` builds it before review ends**, and `publish --draft <pr>` uploads its page to
  the PR's `deck-draft/` folder, posting nothing.
- **The storyboard** follows one arc: Problem, Change, See it (screenshots, walkthroughs, terminal
  sessions), Under the hood (API examples), Proof (red-green, the safety invariant, the gate and the
  other checks under "Verified locally", bench runs marked), Hardened in review, and What's next
  ("After merge").
- **A scene with no evidence is left out, never faked.** Planned items nothing captured, and
  captures nothing could be shown from, are listed on the page as not captured, each with why.
- **A Verified locally bullet that opens by saying its check was not made is never shown as
  verified**, such as "Not run on a real host", "The phone layout was not checked" or "I could not
  test on hardware". It is printed instead. A bullet whose check ran stays, even if it goes on to
  mention one that did not. One that could be either, such as "A cancelled job was not run", stays
  and is named for the presenter to judge.
- **A safety proof stays planned until the PR shows it ran.** Each of the plan's `provenBy` counts
  only through one of these, never from other prose:
  - **A spec**, at exactly the path it names, green at head in the red-green proof.
  - **A scenario**, named by the adapter's command for playing it, `<scenarios.runCommand> <name>`,
    and passing at head in a current comparison, or played by hand and written in the form below.
  - **A terminal item of the same plan**, whose recording is current and whose command exited 0.
    Since the command may run specs, a changed spec makes a recording used as a proof stale.
    The proof is the item's id, `<id>: <what it shows>`, has `(<id>)` in it, or is exactly the
    command recorded.
  - **A bench run**, on the host it names, written in the form below.
- **A proof that ran and failed is shown as failed**, never planned or proven: a scenario that fails
  or does not play at head, a current recording whose command exited with anything but 0, or a run by
  hand that states `failed`. The page says so beside the rule and the proof, with why.
- **Everything a proof names must have passed.** That is every host, scenario, recording and spec that
  the PR has evidence for or the adapter lists, wherever the proof says its name, after the colon
  and beside a recording's id included. One that failed fails the proof. Separate several runs with
  "and" or a comma, and put what they show after a colon. A part ptah cannot find on the PR, or a
  spec, check or hyphenated name after the colon that it does not know, keeps the proof planned.
- **Write one proof for each host.** ptah hears a one-word host beside another only when the adapter
  lists it (`demos.devBoxes`, `terminal.refusedHosts`), the PR has a bullet that opens
  `Bench run on <host>`, or the proof says "on `<host>`" and the PR reports a bench run there. Any other
  host goes unheard, and the proof can read proven without it, or even beside its failure:
  `the mistral bench run as well as the valley bench run` with nothing on the PR for valley, or
  `bench run on mistral: holds; valley too` when valley's failure opens `Second bench run on valley:`.
- **A proof still planned though the PR has evidence for something it names is named in the draft**,
  with why. A spec counts only as a proof of its own, with nothing but its path, or beside a scenario
  or a recording.
- **A run by hand proves a safety item only from one exact form**, under "Verified locally":
  `**Bench run on <host>: passed.**` or `**Scenario run of <name>: passed.**`, followed by what was
  seen. The only results are `passed` and `failed`, and no other word in the bullet is read. A host
  or a scenario proves an item only when everything there that seems to report a run of it is a
  stated `passed`, in a bullet of its own: a `failed`, or any other form or place, such as
  `**Bench run on <host>:**`, `Scenario run for <name>` or a nested or numbered item, stops them
  all, a pass in the comparison included. The draft names each of those, with the form to write.
  Below a fence, `<pre>`, `<details>` or comment that is never closed, a failed run is still heard and
  a pass never counts.
- **A planned proof the PR has no evidence for is printed too**, so the presenter can capture it or
  leave it. The page calls it planned, and its rule not proven yet.
- **Before and after are shown at the part that changed**, cropped to the same area of both, with each
  whole page one click away. The two pictures are compared, from the top down and from the foot up, so
  what an added part only pushed down is not called changed. No change is cut: a tall one is shown whole,
  up to three changes far apart are each shown and counted, and with more the whole page is shown, saying
  in how many places it changed. Between pages of different heights all that lies between the first
  change and the last is one part. Set `content.crop` in `narration.json` to choose the area, in the
  picture's own pixels, or to `null` for the whole page, on both sizes or on one:
  `{ "desktop": { "x": 0, "y": 640, "width": 900, "height": 400 }, "phone": null }`. It also crops a page
  with nothing before it. An area outside the picture stops `ptah present`.
- **A video fills the page's width and opens on its first meaningful picture**, never on how it ends, with
  its chapters out of sight until asked for. A recording cut to its marks says how much of it is shown.
- **A part with only a title that speaks for over ten seconds is warned about**, since a reel says it
  aloud over nothing but words.
- **Every other full-page screenshot and terminal recording is listed as shrunk to fit** until
  `narration.json` points the page at a crop in its `crops/` folder: `content.focus` for a
  screenshot, `content.picture` for a recording.
- **`offline`** takes a JSON file naming `pullRequest` (number, title, body, headSha, headBranch,
  url), `plan` and `manifest` (files beside it), and `comments`. A relative media path in the
  manifest is read from the page's folder, as the page loads it.
- **The page is linked from the PR's description**, in a `## Presentation` section between
  `<!-- showcase-presentation:start sha256=… -->` and `<!-- showcase-presentation:end -->`, before
  `## What changed`. With no such heading it goes before the first heading, and with none at the end.
  A rerun replaces the section where it is and nothing else. Headings in code, comments, quotes and
  `<details>` do not count.
- **A section ptah cannot prove is its own is left alone.** It replaces what is between one start
  marker and one end marker only when that still matches the checksum in the start marker, which
  an edit breaks and a release that words the section differently does not. Otherwise it changes
  nothing, says what to repair and exits with a failure, with the page already published. A section
  with no markers is replaced only when a line of it opens with a link to this PR's own page.
- **Presentations published before lessons were slide decks.** Each is a page of its own under the same
  URL, and stays as it was until its PR is published again.

## A reel that plays by itself

```bash
ptah reel --local <pr>                # previews it only, into dist/showcase/<pr>/reel/player/
ptah reel <pr>                        # renders, uploads, and posts the Reel comment
ptah reel --comment-on <other> <pr>   # posts it on another PR
```

A 1920 × 1080, 30 fps mp4 of about one to two minutes, made from the storyboard with
`narration.json` applied, each scene's narration voiced in the adapter's voice. A video that speaks its own captions is
heard in its own voice instead. It stays under two minutes, keeping the
title, the story, the first walkthrough and the end card, then the rest by priority. It needs the
system ffmpeg and ffprobe, and refuses a storyboard not built at the PR's head.

## Voices

The lesson, the reel, `ptah demo` and the videos captured for a PR are voiced through one choice, the
adapter's `narration.provider`. Left unset, captures stay silent, a lesson is refused, and the rest
use Polly:

| `provider`     | The voice                                                                                                             | Cost                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `polly`, unset | Amazon Polly, in `narration.polly`'s `voiceId`, `engine` and `region` (Ruth, neural, the media region)                | $16 a million characters, and an AWS sign-in                      |
| `chatterbox`   | Chatterbox Turbo on this machine or its voice server, cloned from its voice sample, or in its stock voice without one | Free, and about 5 s of compute a second of speech on a laptop CPU |
| `auto`         | A free voice this machine can run, never a paid one                                                                   | Free                                                              |

- **`auto` weighs the speech still to voice**, leaving out clips already voiced, against what the
  machine can spare. It picks Chatterbox when its voice server is ready, or when it is installed
  here, 6 GB of memory is free, and the speech should take under 20 minutes to voice. Otherwise a local render stays muted and a
  published one fails. Each run prints the voice, why auto chose it, and what it cost.
- **A machine keeps its own voice settings**, never in the committed config: Chatterbox in
  `~/.local/share/ptah/chatterbox/`, the voice sample in `~/.local/share/ptah/voice/sample.wav`
  (or the file `PTAH_VOICE_SAMPLE` names), and `PTAH_NARRATION_PROVIDER`, which overrides
  `narration.provider` for one run.
- **The voice sample is 10 to 30 seconds of one person reading aloud**, such as
  `timeout 30 pw-record --channels 1 --rate 48000 sample.wav`. A clip's name includes a hash of the
  sample, so a new sample voices every clip again.

```bash
ptah voice setup [--sample <wav>]   # installs Chatterbox Turbo for this machine through uv, and keeps a voice sample
ptah voice setup --host <ssh host> [--sample <wav>]   # installs it on another machine, and voices there from now on
ptah voice setup --host none        # voices on this machine again
ptah voice check                    # which voices can run here, the voice sample, the voice server, and what auto picks
```

### A voice server

Chatterbox is slow without an NVIDIA card, so a machine can have it run on another one that has a
card. A cloned voice took 0.43 s of compute a second of speech on a GTX 1650 with 4 GB. The project
still chooses the voice, and nothing about the server goes in `ptah.config`, so a project voices the
same for people who have none.

- **The server needs** the NVIDIA driver, about 10 GB of disk, five minutes or so for the first download, and SSH access from this machine with a
  key, since ptah never answers a password prompt. Setup installs the rest in
  `~/.local/share/ptah-voice-server`, apart from any ptah that machine uses itself, with this machine's `uv` if the server has none and is the same kind of machine.
- **`--host` takes what `ssh` takes**: a host name, `user@host` or an alias from `~/.ssh/config`. It is
  kept in `~/.local/share/ptah/voice/server.json`, and `PTAH_VOICE_HOST` overrides it for one run,
  `none` for no server.
- **The voice sample is copied there**, readable only by your account and named by a hash of its
  content, so one voice never speaks for another. After changing the sample, run the setup again: a
  server without it is not used. The old one stays until the folder is removed.
- **A clip has the same name wherever it was voiced**, so clips voiced in one place are reused in the
  other.
- **A server that does not answer, or has under 3.5 GB of GPU memory free, is not used**, and the run
  says why. The narration is then voiced on this machine if `auto` would allow it here. Otherwise the
  run stops, or under `--local` stays muted. It never turns to Polly.
- **A connection lost partway keeps the finished clips**, and the rest are voiced the same way.
- **One narration has the card at a time.** Another waits, saying so, and so does setup before it
  loads the model.
- **To take it all off the server**, run `ptah voice setup --host none`, then the `ssh` command it
  prints. It removes that one folder, which holds everything setup put there.

A new provider is one module under `tools/showcase/voices/` and one entry in `VOICE_PROVIDERS`:
it says whether it can run here, voices text into a clip, names its voice for the clip key, and
describes what a run cost. Its `settingKeys` are what `ptah.config` may set in its own section
under `narration`, and the config check takes them from there.

## A narrated demo of a project

```bash
ptah demo --local <name>   # renders it only, into dist/showcase/demos/<name>/
ptah demo <name>           # renders it and publishes it with a player page; posts nothing
ptah demo --remove <name>  # takes a published demo down
```

A demo belongs to no PR, such as how to install a project: several recordings joined into one
video to share as one link. A demo script records one of its clips on a dev box; a demo file
joins its clips, from that or any other local recording, into the one video. It is made from the
same recordings and tools as PR evidence, and looks and sounds like a reel.

- **A demo file describes it**: `<name>.demo.json` in the adapter's `demos.filesFolder`, which
  defaults to `demos.folder`, beside the demo scripts, or else to `demos`. A project that records
  no demo on a box sets `filesFolder` alone. Its `title` goes on the opening card. Its `chapters`, in order, each have a `card`,
  the words on the card shown before it; `narration`, the words spoken over it, which may be left
  out; and `clips`, the recordings it shows, each a path under the project's
  `dist/showcase/local/`. A folder holding one recording names it, such as `terminal/notes-listed` from
  `ptah terminal --local notes-listed`. A folder holding several, such as `walkthrough-player`
  from `ptah walkthrough --local`, needs the file named: `walkthrough-player/notes-tour.mp4`. A
  demo script recorded on a box lands in its own folder under `demos.recordingsFolder`, such as
  `demos/add-note` when that is `dist/showcase/local/demos`; the real-time video a sped-up
  recording keeps there does not count. A clip whose captions are not meant to
  be read aloud is an object instead: `{ "recording": "walkthrough-player/notes-tour.mp4",
"areCaptionsSpoken": false }`.

  ```json
  {
    "title": "Getting started with the notes app",
    "chapters": [
      {
        "card": "List the notes from a terminal",
        "narration": "Start at the command line.",
        "clips": ["terminal/notes-listed"]
      },
      {
        "card": "Find the notes in the browser",
        "narration": "Then open the app. The notes are one click away.",
        "clips": ["walkthrough-player/notes-tour.mp4"]
      }
    ]
  }
  ```

- **A clip never recorded is refused before anything is rendered or voiced**, naming the chapter
  and the folder, since voicing costs money or compute time.
- **The video opens on the title card and puts a card before each chapter**, then plays the
  chapter's clips at their recorded pace. It is a 1920 × 1080, 30 fps mp4 with the reel's cards
  and encoding, and has no length limit.
- **A chapter's narration starts on its card and runs on over its clips**, in the adapter's
  `narration` voice. When it outlasts them, the last clip's final frame holds until it ends. A
  chapter whose clips speak their captions holds its card until the narration ends instead.
- **A walkthrough or terminal clip speaks its captions**, each from its `captions.vtt` cue, in the
  same voice; a terminal clip's come from its typed session's `say` steps.
  When a caption's speech would outlast the caption itself, the gap before the next cue, or the
  clip's end, the frame holds while the caption is still shown until the speech ends, so no line
  is cut, plays over an empty screen, or overlaps the next.
  The video gets longer; the demo speeds nothing up itself. A terminal clip with no `say` steps has no captions
  and plays as recorded. The report lists each spoken caption's start and any hold.
- **Every spoken clip is named by a hash of its words and voice** and kept in the demo's
  `narration/` folder, so a rerun voices only words that changed. With `--local`, narration the
  voice cannot voice stays muted.
- **Publishing replaces the demo's folder** in the media bucket, `<demo prefix>/<name>/` with
  `no-cache`, such as `demo/notes-app/getting-started/`, and removes files the last one no longer has.
  The demo prefix is the adapter's `media.demoPrefix`, `demo/{repository}` by default.
  The link stays the same across reruns and is printed, and nothing is posted on GitHub.
- **A demo lasts until it is removed**, with `ptah demo --remove <name>`. Its folder is outside the PR
  media's, which the bucket's expiry rule covers, and the config check refuses a demo prefix inside it.
- **The media stack has to serve the demo prefix's top folder.** `ptah demo` stops before it renders
  when the stack was deployed without it: `ptah media-deploy` adds it. Running `media-deploy` from an
  older ptah, one with no `ptah demo --remove`, takes it away again: the files stay, but no published
  demo opens, in any project that shares the stack, until a newer ptah deploys it.
