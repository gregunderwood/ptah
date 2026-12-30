# ptah

ptah, after the patron god of craftsmen and builders, is the standard every project is built to,
shared rather than copied: the rules, the cycle of issue, showcase plan, build, PR, review rounds
and presentation, and the tools that capture and present each PR's evidence.

It comes in two parts, both installed once per machine and pinned to the same release tag, so the
skills and the tools they call always agree:

- **A Claude Code plugin**, from this repo as its own marketplace. It gives every session the
  shared rules and the development cycle, the five skills that run it: `ptah:plan-showcase`,
  `ptah:open-pr`, `ptah:review-round`, `ptah:present` and `ptah:handoff`, and the builder and
  reviewer agents they start.
- **A Node package of the tools**, installed globally and run as `ptah <command>` from the `PATH`.

A small adapter in each project, `ptah.config.json`, tells both what that project is: how to start
its app, or each of its apps, which pages and routes each has, which kinds of evidence apply, and where its PR media goes.

**ptah never runs in a project's CI.** No project lists it in its `package.json`, in any dependency
field, and no workflow installs it, runs it or holds a token for it. Its checks run in each
project's local gate instead, on a machine that has it installed.

## Install it on a machine

Once per machine, for every project on it. Each step names the release tag; use the same one in
both, and in each project's settings below.

### 1. The tools

```bash
npm install -g github:gregunderwood/ptah#v0.10.0
ptah --version
```

Always run the tools as `ptah`, never as `npx ptah`. npm's registry has an unrelated public package
named `ptah`, so on a machine without these tools `npx ptah` fetches and runs that package, without
asking when its input is not a terminal, as in a script or an agent's shell. `ptah` on its own can
only run what this command installed, and a missing install fails with `ptah: command not found`.

The tools need:

- Node 22.5 or later, `git`, `curl`, the `gh` CLI signed in, and util-linux's `script`, `flock` and
  `setsid`;
- Chrome, for screenshots, terminal sessions, walkthroughs, the reel and demos;
- `@playwright/test` in the project and Node 22.15 or later, for walkthroughs, which are Playwright
  tests written with `ptah/walkthrough`, and lessons, written with `ptah/lesson`, as
  [Scripts that import ptah](#scripts-that-import-ptah) describes;
- ffmpeg and ffprobe, for video;
- the AWS CLI signed in with `aws login`, for uploads and narration by Amazon Polly;
- `uv`, for narration by Chatterbox on the machine, installed with `ptah voice setup`.

`ptah` with no command lists every command. Each capture command is described in the plugin's
[showcase reference](plugins/ptah/reference/showcase.md), and `doctor` below.

### 2. The plugin

From a shell, pinned to the same tag with `#<tag>`:

```bash
claude plugin marketplace add gregunderwood/ptah#v0.10.0
claude plugin install ptah@ptah
```

Or in Claude Code, with `/plugin marketplace add gregunderwood/ptah#v0.10.0`, then
`/plugin install ptah@ptah`.

Then `/ptah:plan-showcase`, `/ptah:open-pr`, `/ptah:review-round`, `/ptah:present` and
`/ptah:handoff` are available, and Claude uses them when the work calls for them.

**Which model does the work.** The plugin ships an agent for each role and model in
[plugins/ptah/agents](plugins/ptah/agents), such as `ptah:builder-opus` and `ptah:reviewer-sonnet`,
with the model fixed in its definition. `ptah plan agents <issue>` names the ones an issue's plan
calls for. No ptah agent belongs in `~/.claude/agents/`: if a machine has one from before, such as
`docs-reviewer`, delete it, since `ptah:reviewer-sonnet` replaces it.

**How the rules reach every session.** A plugin cannot ship a CLAUDE.md, so the plugin has a
`SessionStart` hook, [plugins/ptah/hooks/hooks.json](plugins/ptah/hooks/hooks.json), that prints
[plugins/ptah/rules.md](plugins/ptah/rules.md) at startup, on resume, after `/clear` and after
compaction. Claude Code adds what a `SessionStart` hook prints to the session's context, so the
rules travel with every project that enables the plugin rather than living in one machine's
`~/.claude/CLAUDE.md`. A project's own AGENTS.md or CLAUDE.md adds to them.

**How a session knows the tools match.** The same hook compares `ptah --version` with the plugin's
version and the tag the project pins. When they differ it tells the session to ask for
`ptah upgrade` to the project's tag, or to the newer of the two outside a project that pins one.
When `ptah` is missing it gives the `npm install -g` command, so Claude asks for that instead of
reaching for npx.

**How the hard rules are enforced.** A `PreToolUse` hook,
[plugins/ptah/hooks/guard-commands.mjs](plugins/ptah/hooks/guard-commands.mjs), reads each shell
command before it runs and refuses one that adds a `Co-Authored-By` trailer or other AI attribution
to a commit or PR, pushes to `main`, merges a PR, or runs ptah through npx, telling the session why.
It holds for subagents and after compaction, when the rules as text may be forgotten. Ordinary
commits, pushes to an issue branch and `ptah` commands run as before, and a command it cannot read
runs too, so a fault in the hook never stops a session.

### Moving to a new release

Move the tag on purpose, in every place at once. From a project that pins ptah:

```bash
ptah upgrade <tag>           # shows what would move, and changes nothing
ptah upgrade <tag> --apply   # moves it
```

It installs the tools, sets your pin in `~/.claude/settings.json` and the project's in
`.claude/settings.json`, fetches the plugin at that tag, and updates the tag on lines of the
project's tracked Markdown that name ptah. Then restart Claude Code, since a running session keeps
the plugin it started with, and open the project's change as a PR. Each other project moves its own
pin the same way. It refuses a tag that was never released, and a run that stops part way says what
is left; running it again does only that. It leaves a changelog's lines as they are, and says when the
release is older than the tools, which every project on the machine shares.

Until everything matches, the session start check and `ptah doctor` name each release they found and
the command that brings them together.

#### Moving by hand

The first releases have no `ptah upgrade`: `ptah` on its own lists the commands a release has. To move
from one of them, take step 1, then run `ptah upgrade <tag> --apply` for the rest. To move to one of
them, take every step:

1. Install the tools at the new tag, which replaces the old ones:

   ```bash
   npm install -g github:gregunderwood/ptah#<tag>
   ```

2. In `~/.claude/settings.json`, set `extraKnownMarketplaces.ptah.source.ref` to the same tag. Do
   this before step 3, which refuses a tag the settings do not name.
3. Fetch the plugin at that tag, then restart Claude Code:

   ```bash
   claude plugin marketplace add gregunderwood/ptah#<tag>
   claude plugin update ptah@ptah --scope user
   ```

   In a project where the plugin was also installed with `--scope project`, run the second command
   there again with `--scope project`.

4. Change `ref` in each project's `.claude/settings.json`, in a PR of its own.

`claude plugin install` does not move a plugin that is already installed, and `claude plugin
marketplace update ptah` says `Marketplace 'ptah' not found` while the settings name one tag and the
fetched copy is at another; step 3 brings them together.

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
        "ref": "v0.10.0"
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
never collide. What is there expires. The demos `ptah demo` publishes go beside it, under
`demo/<repository>` by default, and last until `ptah demo --remove <name>`. A stack deployed before it
had a demo folder has to be deployed again before a demo can be published.

**Do not run `ptah media-deploy` from a ptah that has no `ptah demo --remove`** once a stack serves
demos. Its older template takes the demo folder's access away, for every project that shares the
stack: the files stay, but no published demo opens until a newer ptah deploys the stack again.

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
- **pins the marketplace to no release**;
- **meets more than one release of ptah on the machine**: the installed tools, the project's pin,
  your pin in `~/.claude/settings.json` and the plugin Claude Code installed must all be at one tag.
  It names each, and the `ptah upgrade` command that brings them together;
- **lists ptah in its `package.json`**, in any dependency field, by name or by a specifier that
  names ptah;
- **uses ptah in CI**: a line of a file under `.github/workflows/` or `.github/actions/` that
  installs it, fetches it or runs one of its commands. Its bare name, as in a list of projects, a
  comment or a step's `name`, is not a use;
- **would build another checkout with nx**: `NX_WORKSPACE_ROOT_PATH` is set to a folder outside the
  checkout, or to another worktree kept inside it. nx then builds and tests that folder without
  saying so. Take it out of whatever exports it, or clear it in the same command as nx, as in
  `unset NX_WORKSPACE_ROOT_PATH && npx nx run-many`. A project with no `nx.json` passes.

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
| `app`                  | for `screenshots` and `api-examples` | `start`, the command that starts the app in a checkout; `stop`, one that clears what it left, run after each app it started stops; `ports.screenshots` and `ports.apiExamples`, each `{ "server": …, "web": … }`; `readyPath` (`/`) on the web port and `apiReadyPath` on the server port, both waited for before API requests are sent when the app has `ports.screenshots`; `apiPrefix` (`/api`); `curlBaseUrl`, shown in the curl lines.                                                                                                                                      |
| `routes`               | no                                   | What exists, for the plan's check: `pages` and `apiRoutes` (`{ "method", "path" }`) listed; `fromSources`, Angular-style `pageFiles: [{ "file", "prefix" }]` and Nest-style `controllerFolder`, `controllerSuffix` and `apiPrefix`, read from source; or `discover`, a command printing `{ "pages", "apiRoutes" }` as JSON.                                                                                                                                                                                                                                                      |
| `walkthroughs`         | for `walkthrough`                    | `folder` and `suffix` of the scripts; `record`, the command that runs the scripts it is given, such as `npx playwright test --config walkthroughs/playwright.config.mjs`, a config that spreads `RECORDING_USE` from `ptah/walkthrough/settings` into `use` and sets `timeout` to `WALKTHROUGH_TIMEOUT_MILLISECONDS`; `recordingsFolder`, where it writes them.                                                                                                                                                                                                                  |
| `apps`                 | no                                   | Instead of `app`, `routes` and `walkthroughs`, for a project that serves more than one app: each app by name, in kebab-case, with the keys `app` takes plus its own `routes`, `walkthroughs` and `evidenceDependencies`. The first is the default app. See [A project with more than one app](#a-project-with-more-than-one-app).                                                                                                                                                                                                                                                |
| `demos`                | for `ptah walkthrough --box`         | A demo script records a demo; a demo file joins recordings into one. `folder` and `suffix` of the demo scripts; `record`, the command that runs the demo scripts it is given against the box in `PTAH_BOX_URL`; `recordingsFolder`, where it writes them; `devBoxes`, by name, the boxes a demo or a `--local` terminal recording may reach, none refused nor a number. `filesFolder`, where `ptah demo` finds each `<name>.demo.json`, `folder` or else `demos` by default; a section with only these two records nothing. The demo file's format is in the showcase reference. |
| `video`                | for `ptah video`                     | `record`, the command that runs the end-to-end specs it is given and writes each test's webm into `$PTAH_VIDEOS_FOLDER`; `videosFolder`.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `redGreen`             | no                                   | `projectMarker`, the file marking a spec's project, `package.json` by default; `projectFolders` and `sharedPaths`, what a spec's staleness counts.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `scenarios`            | for `scenario-comparison`            | `folder` and `suffix` of the scenario files; `capture`, the project's own comparison command; `runCommand`, the command that plays one scenario by name, so a safety proof can name a scenario; `safetySet`, the scenarios a change to `safetySetTriggers` must play.                                                                                                                                                                                                                                                                                                            |
| `terminal`             | no                                   | `refusedHosts`, real hosts a recorded command or typed session may never name or open on, and a demo may never record on, even under `--local`. A whole address, loopback aside, is refused without an entry.                                                                                                                                                                                                                                                                                                                                                                    |
| `doctor`               | no                                   | `allowedCopies`, the paths of copies of ptah skills or tools the project keeps on purpose, such as `tools/lib/console.sh`; `ptah doctor` passes them and names them.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `evidenceDependencies` | no                                   | Per kind, the files and folders (ending in `/`) whose change makes its evidence stale, as `git diff` names them from the repository's root. A kind left out counts the whole checkout. An app under `apps` may give its own for `screenshots`, `walkthrough` and `api-examples`, which replace these for its captures.                                                                                                                                                                                                                                                           |
| `media`                | yes                                  | `stackName`, `region`, `profile`; `prefix`, `pr/{repository}` by default; `demoPrefix`, `demo/{repository}` by default, with another top folder; `retentionDays`, 180 by default, for PR media only.                                                                                                                                                                                                                                                                                                                                                                             |
| `narration`            | no                                   | `provider`: `polly` (the default), `chatterbox` or `auto`, as the showcase reference's Voices describes; `polly`: `voiceId` (`Ruth`), `engine` (`neural`), `region` (the media region). The voice sample Chatterbox clones is kept per machine, never here.                                                                                                                                                                                                                                                                                                                      |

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
| `PTAH_APP`          | the app's name under `apps`, or `default`              |

It keeps running until ptah stops its process group, so it should build, migrate and seed whatever
the side needs, then serve. A project whose stack needs a database or an emulated device wraps that in a
script of its own and names the script here.

### A project with more than one app

A project that serves a second app, with its own stack, pages and walkthroughs, names each app
under `apps` in place of `app`, `routes` and `walkthroughs`:

```json
"apps": {
  "notes": {
    "start": "node app/serve.mjs",
    "ports": { "screenshots": { "server": 8631, "web": 8630 } },
    "routes": { "pages": ["", "notes"] }
  },
  "admin": {
    "start": "node admin/serve.mjs",
    "ports": { "screenshots": { "server": 8641, "web": 8640 } },
    "routes": { "pages": ["people", "audit"] },
    "walkthroughs": {
      "folder": "admin/walkthroughs",
      "suffix": ".walk.mjs",
      "record": "npx playwright test --config admin/walkthroughs/playwright.config.mjs",
      "recordingsFolder": "dist/showcase/admin-walkthroughs"
    },
    "evidenceDependencies": { "screenshots": ["admin/"], "walkthrough": ["admin/"] }
  }
}
```

- **The first app is the default.** A config with one unnamed `app` reads as one app named
  `default`, so it works as it always has.
- **Each app is checked for what it gives**: one with a `start` needs the ports for each kind
  that starts the app, and one with `walkthroughs` needs all of that section. Some app must start
  for `screenshots` and `api-examples`, and some app must have `walkthroughs` for `walkthrough`.
- **A plan item names its app** with `"app"`, on a `screenshots`, `walkthrough` or `api-examples`
  item, and captures the default app when it leaves it out. `ptah plan check` checks each item
  against its own app's routes, walkthrough folder and API prefix, and refuses an app the config
  does not name.
- **The capture tools follow the item's app**, starting one app's stack at a time with its own
  start and stop commands, ready paths and ports, and reading its own walkthrough folder and
  recorder. Pages or walkthroughs given by hand take `--app <name>`.
- **`ptah config show` prints every config under `apps`**, a single-app one included, with no
  top-level `app`, `routes` or `walkthroughs`: a script that read `.app.start` from it reads
  `.apps.default.start` now.
- **`ptah config shell --app <name>`** prints that app's variables for a script of the project's
  own.

### Scripts that import ptah

A project's walkthroughs, demos, lessons and their Playwright configs import `ptah/walkthrough`,
`ptah/lesson` and `ptah/walkthrough/settings`, though no project installs ptah. `ptah walkthrough` and
`ptah lesson` make `ptah/...` resolve to the install on the machine for the run they start, from JavaScript and TypeScript, as ES
modules or CommonJS. ptah's own import of `@playwright/test` resolves to the project's copy, so there
is only ever one. Nothing is written to the project.

Any other command whose scripts import ptah, such as a Playwright run by hand or a scenario tool, runs
through `ptah exec`:

```bash
ptah exec -- npx playwright test --config walkthroughs/playwright.config.mjs --list
```

It does this through `NODE_OPTIONS`, so a script in between that sets `NODE_OPTIONS` must add to it
rather than replace it.

**Keep these files out of the project's CI typecheck**, since a runner never has ptah. Leave them out
in the `tsconfig.json` CI uses, along with anything that imports them:

```json
{ "exclude": ["walkthroughs", "demos"] }
```

A lint rule that resolves imports, such as `import/no-unresolved`, needs
`{ "ignore": ["^ptah/"] }`; other rules can stay on. To typecheck the files on a machine that has
ptah, write a second config into an ignored folder and run it in the local gate:

```bash
mkdir -p dist && cat >dist/tsconfig.ptah.json <<CONFIG
{
  "extends": "../tsconfig.json",
  "compilerOptions": {
    "noEmit": true,
    "paths": {
      "ptah/lesson": ["$(npm root -g)/ptah/tools/lesson/lesson.d.mts"],
      "ptah/walkthrough": ["$(npm root -g)/ptah/tools/walkthrough/walkthrough.d.mts"],
      "ptah/walkthrough/settings": ["$(npm root -g)/ptah/tools/walkthrough/recording-settings.d.mts"]
    }
  },
  "include": ["../walkthroughs/**/*.ts", "../demos/**/*.ts"],
  "exclude": []
}
CONFIG
npx tsc -p dist/tsconfig.ptah.json
```

A project whose own config sets `paths` repeats them there, since these replace them.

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
PATH="$PWD/bin:$PATH" bin/ptah terminal --local notes-listed -- ptah typed-session typed-sessions/notes-listed.steps
bin/ptah terminal --local --replace-steps notes-listed fixture/typed-sessions/notes-listed.steps
PATH="$PWD/bin:$PATH" bin/ptah terminal --local menu-answered -- ptah typed-session typed-sessions/menu-answered.steps
bin/ptah walkthrough --local --plan fixture/showcase/plan.json
PTAH_NARRATION_PROVIDER=chatterbox bin/ptah lesson --local   # the notes app's lesson, spoken; needs a voice
bin/ptah lesson packet --local                               # what a newcomer to it is given
PTAH_NARRATION_PROVIDER=auto bin/ptah terminal --local --voiced --steps fixture/stand-ins/package-server.steps package-server \
  -- stand-ins/package-server.sh   # a long plain command, its lines spoken at marks in its output
PTAH_NARRATION_PROVIDER=auto bin/ptah walkthrough --local --voiced notes-tour   # its captions spoken, by a free voice or not at all
(cd fixture && node app/serve.mjs &)   # the fixture's dev box, on localhost:8610
bin/ptah walkthrough --local --box http://localhost:8610 add-note add-four-notes
bin/ptah walkthrough --local --fast-scenes fixture/dist/showcase/local/demos/add-four-notes \
  "Add “Sow the beans”" "Add “Net the peas”" "Add “Oil the shears”"   # the same recording, its repeats fast
bin/ptah demo --local four-notes       # joins it, repeats and all
bin/ptah walkthrough --local adding-notes   # the same scenes, marked fast in the script
CLAUDE_CONFIG_DIR="$(mktemp -d)" bin/ptah doctor   # leaving out this machine's own pin and plugin
bin/ptah present offline fixture/showcase/stub-pull-request.json
```

`ptah present offline` builds `fixture/dist/showcase/101/deck/index.html` from the stub manifest in
[fixture/showcase](fixture/showcase). `stacked-pull-request.json` there is a stub of a stacked PR
whose issue has no plan, so its story comes from its description. The step scripts in
[fixture/typed-sessions](fixture/typed-sessions) type into a local shell, list the notes with `say`
captions and a `timelapse` over a slow check, which `--replace-steps` places again on the recording
without running it, answer a menu, sign in
with a masked password, and open on `bench-box`, the fixture's dev box, or `production-box`, its
refused host, which are refused as the showcase reference describes. `on-numbered-host` opens on
a box given by number, which is refused everywhere, and
`fixture/stand-ins/try-numbered-hosts.sh refused` tries more of those in both recording modes.
`fixture/stand-ins/name-the-agents.sh` prints the agents two plans call for, and
`fixture/stand-ins/rate-and-check-a-design.sh` runs `ptah plan` on a plan with no size rating, and on
a large issue before and after its design is checked.

Adding four notes repeats one action, so its repeats can play fast. The `adding-notes` walkthrough
marks them in the script, with `scene(title, description, steps, { fast: true })`; the
`add-four-notes` demo marks none, and `--fast-scenes` renders its recording again with the scenes
it names playing fast, without the app. Either way each repeat keeps its title card, and its
captions stay up long enough to read.

[fixture/two-apps/](fixture/two-apps/) is a project with two apps: the notes app as its default,
and an admin app with its own pages and walkthrough. One of its plans checks cleanly and the other
plans a page under the wrong app and names an app it does not have:

```bash
export PTAH_PROJECT_ROOT="$PWD/fixture/two-apps"
bin/ptah config show
bin/ptah plan check fixture/two-apps/showcase/plan.json
bin/ptah plan check fixture/two-apps/showcase/wrong-app-plan.json
bin/ptah walkthrough --local --plan fixture/two-apps/showcase/plan.json
```

The fixture's demo files are in [fixture/demos](fixture/demos). `record-clips.sh` records the
typed session they name, whose captions the demo speaks, and generates stand-ins for their
walkthroughs; `missing-clip` names a
clip that is never recorded, so it is refused:

```bash
fixture/stand-ins/record-clips.sh
AWS_PROFILE=<profile> bin/ptah demo --local getting-started   # muted without AWS
bin/ptah demo --local missing-clip
```

With [fixture/stand-ins/demo-bucket](fixture/stand-ins/demo-bucket) ahead on the `PATH`, a demo is
published to a folder and taken down again, with silence for its voice:

```bash
export PTAH_PROJECT_ROOT="$PWD/fixture" PATH="$PWD/fixture/stand-ins/demo-bucket:$PATH"
bin/ptah demo getting-started           # into fixture/dist/stand-ins/demo-bucket/demo/fixture-notes
bin/ptah demo --remove getting-started
STAND_IN_DEMO_ROOT=None bin/ptah demo getting-started   # refused, as by a stack with no demo folder
```

A PR a stranger has commented on, with a plan, a round that found nothing, `Nits addressed` and a
handoff, has its own stand-in for `gh`. The owner's plan and handoff are read, and the owner's open round
still stops the presentation:

```bash
PATH="$PWD/fixture/stand-ins/stranger-comments:$PATH" bin/ptah plan read 1
PATH="$PWD/fixture/stand-ins/stranger-comments:$PATH" bin/ptah present 1
PATH="$PWD/fixture/stand-ins/stranger-comments:$PATH" bin/ptah handoff 1
```

[fixture/slow-setup/](fixture/slow-setup/) is an app whose API answers four seconds before it has set
itself up. `ptah api-examples` waits for its web, which starts last, so the box in its answer is
admitted, not pending:

```bash
fixture/stand-ins/capture-api-during-setup.sh
```

The closing page changes on a date, and [closing-plan.json](fixture/showcase/closing-plan.json) shoots
it on either side of that date, once in the dark, and posts ready-made images of a stubbed page:

```bash
fixture/stand-ins/shoot-closing-day.sh   # keeps the images and comments in fixture/dist/closing-day
fixture/stand-ins/kill-a-capture.sh      # kills a run whose app started a container, and says whether it was removed
```

A tool that posts on a PR runs on the fixture too, from a clean checkout, with
[fixture/stand-ins](fixture/stand-ins) ahead on the `PATH` in place of `gh` and the AWS CLI. They
answer as if the checkout's HEAD were the PR's head, and keep each comment and upload in
`fixture/dist/stand-ins`:

```bash
PATH="$PWD/fixture/stand-ins:$PATH" bin/ptah screenshots --plan fixture/showcase/plan.json 1
PATH="$PWD/fixture/stand-ins:$PATH" PTAH_PROJECT_ROOT="$PWD/fixture/two-apps" \
  bin/ptah screenshots --plan fixture/two-apps/showcase/plan.json 1   # each app's items on its own stack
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
[fixture/.claude/settings.json](fixture/.claude/settings.json). The gate fails while any of them is
behind. The merge commit is tagged `v<version>`.

## License

ptah is **source available** under the **[Business Source License 1.1](LICENSE.txt)**. You can read,
change and share it, and use it in production at no charge, commercial work included.

- **You can't offer ptah, or something based on it, to third parties as a hosted development
  service.** That is a service, paid or free, that runs ptah on systems you operate, whether third
  parties run it themselves or it runs automatically when they ask for something.
- **Contractors can run ptah for their clients.** Doing work for a client is not offering such a
  service. A contractor can run ptah for a client's own projects, on their own machines, the
  client's, or a server they host, as long as they, or people working for them, direct that work.
- **Your own people are not third parties.** That covers employees and contractors who work for
  you, or for a company under common ownership with you.

Copies you share, changed or not, stay under this license and must display it. Four years after
each version is published, that version becomes available under the GNU AGPL-3.0 or later.

To ask about other terms, [open an issue](https://github.com/gregunderwood/ptah/issues).

Contributions are welcome under the terms in **[CONTRIBUTING.md](CONTRIBUTING.md)**.

Copyright © 2026 Greg Underwood.
