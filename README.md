# ptah

ptah, after the patron god of craftsmen and builders, is the standard every project is built to,
shared rather than copied: the rules, the cycle of issue, showcase plan, build, PR, review rounds
and presentation, and the tools that capture and present each PR's evidence.

It comes in two parts, both installed once per machine and pinned to the same release tag, so the
skills and the tools they call always agree:

- **A Claude Code plugin**, from this repo as its own marketplace. It gives every session the
  shared rules and the development cycle, and the five skills that run it: `ptah:plan-showcase`,
  `ptah:open-pr`, `ptah:review-round`, `ptah:present` and `ptah:handoff`.
- **A Node package of the tools**, installed globally and run as `ptah <command>` from the `PATH`.

A small adapter in each project, `ptah.config.json`, tells both what that project is: how to start
its app, which pages and routes it has, which kinds of evidence apply, and where its PR media goes.

**ptah is private and never runs in CI.** No project lists it in its `package.json`, in any
dependency field, and no workflow installs it, runs it or holds a token for it. The projects that
adopt ptah can be public, and a runner could not fetch it anyway. Its checks run in each project's
local gate instead, on a machine that has it installed.

## Install it on a machine

Once per machine, for every project on it. Each step names the release tag; use the same one in
both, and in each project's settings below.

### 1. The tools

```bash
npm install -g github:gregunderwood/ptah#v0.3.0
ptah --version
```

Always run the tools as `ptah`, never as `npx ptah`. npm's registry has an unrelated public package
named `ptah`, so on a machine without these tools `npx ptah` fetches and runs that package, without
asking when its input is not a terminal, as in a script or an agent's shell. `ptah` on its own can
only run what this command installed, and a missing install fails with `ptah: command not found`.

The tools need:

- Node 22.5 or later, `git`, the `gh` CLI signed in, and util-linux's `script` and `flock`;
- Chrome, for screenshots, terminal sessions, walkthroughs, the reel and demos;
- `@playwright/test` in the project, for walkthroughs, which are Playwright tests written with
  `ptah/walkthrough`. A per-machine install does not yet make that import resolve in a project:
  [#25](https://github.com/gregunderwood/ptah/issues/25);
- ffmpeg and ffprobe, for video;
- the AWS CLI signed in with `aws login`, for uploads and narration.

`ptah` with no command lists every command. Each capture command is described in the plugin's
[showcase reference](plugins/ptah/reference/showcase.md), and `doctor` below.

### 2. The plugin

From a shell, pinned to the same tag with `#<tag>`:

```bash
claude plugin marketplace add gregunderwood/ptah#v0.3.0
claude plugin install ptah@ptah
```

Or in Claude Code, with `/plugin marketplace add gregunderwood/ptah#v0.3.0`, then
`/plugin install ptah@ptah`.

Then `/ptah:plan-showcase`, `/ptah:open-pr`, `/ptah:review-round`, `/ptah:present` and
`/ptah:handoff` are available, and Claude uses them when the work calls for them.

**How the rules reach every session.** A plugin cannot ship a CLAUDE.md, so the plugin has a
`SessionStart` hook, [plugins/ptah/hooks/hooks.json](plugins/ptah/hooks/hooks.json), that prints
[plugins/ptah/rules.md](plugins/ptah/rules.md) at startup, on resume, after `/clear` and after
compaction. Claude Code adds what a `SessionStart` hook prints to the session's context, so the
rules travel with every project that enables the plugin rather than living in one machine's
`~/.claude/CLAUDE.md`. A project's own AGENTS.md or CLAUDE.md adds to them.

**How a session knows the tools match.** The same hook runs `ptah --version` and compares it with
the plugin's version. When `ptah` is missing, or is another version, it tells the session the
`npm install -g` command for the plugin's tag, so Claude asks for that instead of reaching for
npx.

### Moving to a new release

Move the tag on purpose, in every place at once: run both install steps again with the new tag,
and change `ref` in each project's `.claude/settings.json`. Until they match, the session start
check names a plugin that differs from the tools, and `ptah doctor` a project pinned to another
release.

## Adopt it in a project

### 1. Enable the plugin

Commit the marketplace, pinned to the release tag, and the plugin in the project's
`.claude/settings.json`, so a teammate who trusts the folder is offered the same plugin:

```json
{
  "extraKnownMarketplaces": {
    "ptah": {
      "source": {
        "source": "github",
        "repo": "gregunderwood/ptah",
        "ref": "v0.3.0"
      }
    }
  },
  "enabledPlugins": { "ptah@ptah": true }
}
```

`claude plugin install ptah@ptah --scope project` writes the `enabledPlugins` half.

### 2. Write the adapter

Write `ptah.config.json`, as [Write the adapter](#write-the-adapter) describes, and check it:

```bash
ptah config check
```

### 3. The media bucket

PR media goes to an S3 bucket the adapter names. Once per AWS account:

```bash
ptah media-deploy
```

It creates or updates the CloudFormation stack named in `media.stackName`. Several repos can share
one bucket: each uploads under its own prefix, `pr/<repository>` by default, so their PR numbers
never collide.

### 4. The doctor, in the local gate

Add `ptah doctor` to the project's local gate, in `gate.commands` in its ptah.config, and never to
a workflow:

```json
{ "gate": { "commands": ["npm test", "ptah doctor"] } }
```

It exits non-zero, naming each path and what to do, when the project:

- **holds a skill the plugin ships**: a folder under `.claude/skills/` with the name of any skill
  in [plugins/ptah/skills](plugins/ptah/skills);
- **holds a tool the package ships**: a file at the same path under the project's `tools/` as one
  the package ships under its [tools/](tools), such as `tools/showcase/deck.mjs`; ptah's tests and
  fixtures are not shipped, so they do not count. A project's own tools at other paths are its
  business;
- **does not enable the plugin** in its checked-in `.claude/settings.json`: the `ptah` marketplace
  under `extraKnownMarketplaces` and `"ptah@ptah": true` under `enabledPlugins`, as in step 1;
- **pins the marketplace to no release, or to another one** than the tools on the machine: its
  `ref` must be the tag of the installed tools, `v` and `ptah --version`;
- **lists ptah in its `package.json`**, in any dependency field, by name or by a specifier that
  names ptah;
- **names ptah in CI**: on any line of a file under `.github/workflows/` or `.github/actions/`
  other than a comment.

Both lists are read from the installed package each run, so a skill or tool ptah adds is covered
without a change in the project. A clean project gets one line saying so. A copy kept on purpose,
such as a shell helper the project's own scripts source, goes in `doctor.allowedCopies`, and the
pass line names it. An entry that names no copy fails, so the exemption cannot outlast its file.

A copy drifts: it gets edited in place and stops matching what every other project runs. A change
to a skill or tool is a ptah issue instead, so it reaches every project at once.

## The context-size status line

Every turn re-reads the whole context, so a long session spends most of the usage limit going over
the same tokens again. ptah's status line shows the model, the branch and how much context each
turn re-reads, so the moment to hand off and start fresh is plain:

- **green** under 100k tokens;
- **yellow** from 100k;
- **red** from 150k, with "hand off and start fresh".

Install it once per machine, after the tools:

```bash
ptah statusline install
```

It copies the script to `~/.claude/ptah/statusline.sh` and sets `statusLine` in
`~/.claude/settings.json` to run it, keeping every other setting. Running it again changes nothing,
or brings the script up to the installed ptah's version. Options added to its entry, such as
`refreshInterval`, are kept. A status line it replaces is named, and its script left where it
was; a settings file that is not valid JSON is left alone. The script needs `jq`, and shows
`ctx ?` without it. The thresholds are named constants at the top of
[tools/statusline/statusline.sh](tools/statusline/statusline.sh). The context size comes from the
`context_window` Claude Code sends the status line, so it needs no transcript reading.

## Write the adapter

`ptah.config.json` at the project's root, or `ptah.config.mjs` default-exporting the same object.
`ptah config check` says whether it is valid, naming every problem, including a misspelt key
in any section, and
`ptah config show` prints it with the defaults filled in. The smallest one:

```json
{
  "name": "notes-app",
  "evidenceKinds": ["terminal"],
  "gate": { "commands": ["npm test"] },
  "media": {
    "stackName": "shared-pr-media",
    "region": "us-east-2",
    "profile": "media"
  }
}
```

[fixture/ptah.config.json](fixture/ptah.config.json) is a complete small one.

| Key                    | Required                             | What it says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                 | yes                                  | The project, in kebab-case. Names its stack locks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `repository`           | no                                   | The repo's name, for the media prefix. Read from the `origin` remote when left out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `evidenceKinds`        | yes                                  | The kinds this project captures, from `screenshots`, `walkthrough`, `api-examples`, `red-green`, `event-timeline`, `scenario-comparison`, `safety`, `terminal`. A plan using any other is refused.                                                                                                                                                                                                                                                                                                                                                                               |
| `gate`                 | yes                                  | `commands`, the gate run before a PR opens; `checkName`, the GitHub check `present` waits for, `gate` by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `codeMap`              | no                                   | `[{ "area": "pages", "paths": ["src/pages/"] }]`: where the planner looks for what a change touches.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `safety`               | no                                   | `doc`, the safety doc to read first, and `triggers`, what a change must touch to need a safety item.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `app`                  | for `screenshots` and `api-examples` | `start`, the command that starts the app in a checkout; `stop`, one that clears what it left, run after each app it started stops; `ports.screenshots` and `ports.apiExamples`, each `{ "server": …, "web": … }`; `readyPath` (`/`) on the web port and `apiReadyPath` on the server port; `apiPrefix` (`/api`); `curlBaseUrl`, shown in the curl lines.                                                                                                                                                                                                                         |
| `routes`               | no                                   | What exists, for the plan's check: `pages` and `apiRoutes` (`{ "method", "path" }`) listed; `fromSources`, Angular-style `pageFiles: [{ "file", "prefix" }]` and Nest-style `controllerFolder`, `controllerSuffix` and `apiPrefix`, read from source; or `discover`, a command printing `{ "pages", "apiRoutes" }` as JSON.                                                                                                                                                                                                                                                      |
| `walkthroughs`         | for `walkthrough`                    | `folder` and `suffix` of the scripts; `record`, the command that runs the scripts it is given, such as `npx playwright test --config walkthroughs/playwright.config.mjs`, a config that spreads `RECORDING_USE` from `ptah/walkthrough/settings` into `use` and sets `timeout` to `WALKTHROUGH_TIMEOUT_MILLISECONDS`; `recordingsFolder`, where it writes them.                                                                                                                                                                                                                  |
| `demos`                | for `ptah walkthrough --box`         | A demo script records a demo; a demo file joins recordings into one. `folder` and `suffix` of the demo scripts; `record`, the command that runs the demo scripts it is given against the box in `PTAH_BOX_URL`; `recordingsFolder`, where it writes them; `devBoxes`, the boxes a demo may record on, by name, none of them a number or in `terminal.refusedHosts`. `filesFolder`, where `ptah demo` finds each `<name>.demo.json`, `folder` or else `demos` by default; a section with only `filesFolder` records nothing. The demo file's format is in the showcase reference. |
| `video`                | for `ptah video`                     | `record`, the command that runs the end-to-end specs it is given and writes each test's webm into `$PTAH_VIDEOS_FOLDER`; `videosFolder`.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `redGreen`             | no                                   | `projectMarker`, the file marking a spec's project, `package.json` by default; `projectFolders` and `sharedPaths`, what a spec's staleness counts.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `scenarios`            | for `scenario-comparison`            | `folder` and `suffix` of the scenario files; `capture`, the project's own comparison command; `safetySet`, the scenarios a change to `safetySetTriggers` must play.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `terminal`             | no                                   | `refusedHosts`, real hosts a recorded command may never name, and a demo may never record on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `doctor`               | no                                   | `allowedCopies`, the paths of copies of ptah skills or tools the project keeps on purpose, such as `tools/lib/console.sh`; `ptah doctor` passes them and names them.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `evidenceDependencies` | no                                   | Per kind, the files and folders (ending in `/`) whose change makes its evidence stale. A kind left out counts the whole checkout.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `media`                | yes                                  | `stackName`, `region`, `profile`; `prefix`, `pr/{repository}` by default; `retentionDays`, 180 by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `narration`            | no                                   | The Polly voice: `voiceId` (`Ruth`), `engine` (`neural`), `region` (the media region).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### Starting the app

`app.start` runs in a checkout of each side, in its own process group, with these variables:

| Variable            | Holds                                                  |
| ------------------- | ------------------------------------------------------ |
| `PTAH_SIDE`         | `before` or `after`                                    |
| `PTAH_CHECKOUT`     | the side's checkout                                    |
| `PTAH_PULL_REQUEST` | the PR number, or `local`                              |
| `PTAH_SERVER_PORT`  | the server port for this tool                          |
| `PTAH_WEB_PORT`     | the web port for this tool                             |
| `PTAH_WORK_DIR`     | a scratch folder for the run                           |
| `PTAH_SEED_HISTORY` | `1` for screenshots with seeded history, otherwise `0` |

It keeps running until ptah stops its process group, so it should build, migrate and seed whatever
the side needs, then serve. A project whose stack needs a database or an emulated device wraps that in a
script of its own and names the script here.

### Moving a project that already has the cycle

A project that had its own copy of these tools keeps its existing media URLs working by setting
`"media": { "prefix": "pr" }`, and keeps evidence only it can judge, such as a scenario
comparison, by pointing `scenarios.capture` at its own tool.

## Try it on the fixture

[fixture/](fixture/) is a tiny notes app with its own adapter, so the tools can be run outside any
real project, without GitHub or AWS:

```bash
export PTAH_PROJECT_ROOT="$PWD/fixture"
bin/ptah plan check fixture/showcase/plan.json
bin/ptah plan render fixture/showcase/plan.json
bin/ptah terminal --local notes-listed -- node app/list-notes.mjs
bin/ptah walkthrough --local --plan fixture/showcase/plan.json
(cd fixture && node app/serve.mjs &)   # the fixture's dev box, on localhost:8610
bin/ptah walkthrough --local --box http://localhost:8610 add-note
bin/ptah doctor
bin/ptah present offline fixture/showcase/stub-pull-request.json
```

The last builds `fixture/dist/showcase/101/deck/index.html` from the stub manifest in
[fixture/showcase](fixture/showcase).

The fixture's demo files are in [fixture/demos](fixture/demos). `record-clips.sh` records the
terminal session they name and generates stand-ins for their walkthroughs; `missing-clip` names a
clip that is never recorded, so it is refused:

```bash
fixture/stand-ins/record-clips.sh
AWS_PROFILE=<profile> bin/ptah demo --local getting-started   # muted without AWS
bin/ptah demo --local missing-clip
```

A tool that posts on a PR runs on the fixture too, from a clean checkout, with
[fixture/stand-ins](fixture/stand-ins) ahead on the `PATH` in place of `gh` and the AWS CLI. They
answer as if the checkout's HEAD were the PR's head, and keep each comment and upload in
`fixture/dist/stand-ins`:

```bash
PATH="$PWD/fixture/stand-ins:$PATH" bin/ptah screenshots --plan fixture/showcase/plan.json 1
```

## Work on ptah

```bash
npm install
npm run gate           # formatting, every tool test, and the check for project-specific strings
npm run check:plugin   # claude plugin validate, on the marketplace and the plugin
```

`scripts/check-project-strings.sh` searches the package, the plugin and the fixture for the paths,
names, ports, buckets and domain words of the project the cycle was extracted from. Anything
specific to a project belongs in that project's adapter.

ptah runs its own cycle: [ptah.config.json](ptah.config.json) at the root is its adapter, capturing
terminal evidence, and the [Gate workflow](.github/workflows/gate.yml) runs `npm run gate` on every
PR as the `gate` check that `ptah present` waits for.

**A release** is its own PR, `chore(release): <version>`. It moves the version in `package.json`,
`package-lock.json` and the plugin's
[plugin.json](plugins/ptah/.claude-plugin/plugin.json), which the session start check compares
with `ptah --version`, and the tag everywhere this README names it and in
[fixture/.claude/settings.json](fixture/.claude/settings.json). The merge commit is tagged
`v<version>`.
