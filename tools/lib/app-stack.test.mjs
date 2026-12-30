import { describe, it, before, beforeEach, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LEFTOVERS_POLL_MS = 50;
const TOOLS_LIB_DIR = fileURLToPath(new URL('.', import.meta.url));
const TOOLS_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const APP_START = `echo "started $PTAH_SIDE history=$PTAH_SEED_HISTORY clock=$PTAH_CLOCK" >>"$APP_EVENTS"; exec node -e 'require("node:http").createServer((request, response) => response.end("ok")).listen(Number(process.env.PTAH_WEB_PORT), "127.0.0.1")'`;
const APP_STOP = `echo "stopped $PTAH_SIDE history=$PTAH_SEED_HISTORY" >>"$APP_EVENTS"`;

const TWO_APPS_FOR_ONE_SIDE = `
  set -euo pipefail
  source "$TOOLS_LIB_DIR/console.sh"
  source "$TOOLS_LIB_DIR/failure.sh"
  source "$TOOLS_LIB_DIR/stack-lock.sh"
  source "$TOOLS_LIB_DIR/app-name.sh"
  source "$TOOLS_LIB_DIR/app-stack.sh"
  TOOL_NAME=two-apps
  ready_url="http://127.0.0.1:$WEB_PORT/"
  start_app "$PWD" after "$ready_url"
  stop_app
  SHOULD_SEED_HISTORY=true
  start_app "$PWD" after "$ready_url"
  stop_app
  SHOULD_SEED_HISTORY=false
  APP_CLOCK=2027-01-01T09:00:00Z
  start_app "$PWD" after "$ready_url"
  stop_app
  tear_down_app
`;

// Killed while its app runs, so only the watcher is left to clear up.
const APP_LEFT_RUNNING = `
  set -euo pipefail
  source "$TOOLS_LIB_DIR/console.sh"
  source "$TOOLS_LIB_DIR/failure.sh"
  source "$TOOLS_LIB_DIR/stack-lock.sh"
  source "$TOOLS_LIB_DIR/app-name.sh"
  source "$TOOLS_LIB_DIR/app-stack.sh"
  TOOL_NAME=killed-capture
  PROJECT_ROOT="$PWD"
  take_stack_lock killed-capture
  if [[ "$STOPS_ITS_APP" == yes ]]; then
    start_app "$PWD" before "http://127.0.0.1:$WEB_PORT/"
    stop_app
  fi
  start_app "$PWD" after "http://127.0.0.1:$WEB_PORT/"
  echo "app is running"
  sleep 60
`;

async function findFreePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

// The stop command is read again from the project's config, so the project is the folder the capture works in.
function writeProjectConfig(projectRoot) {
  writeFileSync(
    join(projectRoot, 'ptah.config.json'),
    JSON.stringify({
      name: 'notes-app',
      repository: 'notes-app',
      evidenceKinds: ['screenshots'],
      gate: { commands: ['npm test'] },
      app: {
        start: APP_START,
        stop: APP_STOP,
        ports: { screenshots: { server: 8611, web: 8610 } },
      },
      media: { stackName: 'notes-pr-media', region: 'us-east-2' },
    }),
  );
}

async function buildEnvironment(workDir) {
  writeProjectConfig(workDir);
  return {
    PATH: process.env.PATH,
    TOOLS_LIB_DIR,
    WORK_DIR: workDir,
    XDG_RUNTIME_DIR: workDir,
    PTAH_PROJECT_ROOT: workDir,
    APP_EVENTS: join(workDir, 'events.log'),
    PTAH_APP_START: APP_START,
    PTAH_APP_STOP: APP_STOP,
    PULL_REQUEST: '7',
    SERVER_PORT: String(await findFreePort()),
    WEB_PORT: String(await findFreePort()),
  };
}

function readEvents(workDir) {
  return readFileSync(join(workDir, 'events.log'), 'utf8').trim().split('\n');
}

async function runTwoAppsForOneSide(workDir) {
  const child = spawn('bash', ['-c', TWO_APPS_FOR_ONE_SIDE], {
    env: await buildEnvironment(workDir),
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const [exitCode] = await once(child, 'exit');
  return { exitCode, output };
}

describe('two apps started for one side, without and with seeded history', () => {
  let workDir;
  let run;

  before(async () => {
    workDir = mkdtempSync(join(tmpdir(), 'app-stack-'));
    run = await runTwoAppsForOneSide(workDir);
  });

  after(() => rmSync(workDir, { recursive: true, force: true }));

  it('runs each app’s stop command as it stops, before the next starts, and not again at tear-down', () => {
    assert.equal(run.exitCode, 0, run.output);
    assert.deepEqual(readEvents(workDir), [
      'started after history=0 clock=',
      'stopped after history=0',
      'started after history=1 clock=',
      'stopped after history=1',
      'started after history=0 clock=2027-01-01T09:00:00Z',
      'stopped after history=0',
    ]);
  });

  it('keeps each app’s log apart', () => {
    assert.ok(existsSync(join(workDir, 'after-app.log')));
    assert.ok(existsSync(join(workDir, 'after-history-app.log')));
    assert.ok(
      existsSync(join(workDir, 'after-at-2027-01-01T09-00-00Z-app.log')),
    );
  });
});

describe('a capture killed while its app runs', () => {
  let workDir;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'app-stack-'));
  });

  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  async function killCaptureOnceItsAppRuns(stopsItsApp) {
    const child = spawn('bash', ['-c', APP_LEFT_RUNNING], {
      env: { ...(await buildEnvironment(workDir)), STOPS_ITS_APP: stopsItsApp },
    });
    for await (const chunk of child.stdout) {
      if (chunk.toString().includes('app is running')) break;
    }
    child.kill('SIGKILL');
    await waitUntilNoLeftovers();
  }

  async function waitUntilNoLeftovers() {
    const leftoversFile = join(workDir, 'ptah', 'killed-capture.leftovers');
    while (readFileSync(leftoversFile, 'utf8') !== '') {
      await new Promise((resolve) => setTimeout(resolve, LEFTOVERS_POLL_MS));
    }
  }

  it('has the app’s stop command run for it, in the side’s own settings', async () => {
    await killCaptureOnceItsAppRuns('no');
    assert.deepEqual(readEvents(workDir), [
      'started after history=0 clock=',
      'stopped after history=0',
    ]);
  });

  it('never has the stop command run again for an app it had stopped itself', async () => {
    await killCaptureOnceItsAppRuns('yes');
    assert.deepEqual(readEvents(workDir), [
      'started before history=0 clock=',
      'stopped before history=0',
      'started after history=0 clock=',
      'stopped after history=0',
    ]);
  });
});

describe('what a killed run left, read back by the next one', () => {
  const TAKE_THE_STACK = `
    set -euo pipefail
    source "$TOOLS_LIB_DIR/console.sh"
    source "$TOOLS_LIB_DIR/failure.sh"
    source "$TOOLS_LIB_DIR/stack-lock.sh"
    TOOL_NAME=next-capture
    PROJECT_ROOT="$PWD"
    take_stack_lock some-stack
    echo "took the stack"
  `;
  let runtimeDir;
  let stackDir;

  beforeEach(() => {
    runtimeDir = mkdtempSync(join(tmpdir(), 'app-leftovers-'));
    stackDir = join(runtimeDir, 'ptah');
  });

  afterEach(() => rmSync(runtimeDir, { recursive: true, force: true }));

  function takeStackAfter(leftovers) {
    if (leftovers) {
      mkdirSync(stackDir);
      writeFileSync(join(stackDir, 'some-stack.leftovers'), leftovers);
    }
    return takeStack({ XDG_RUNTIME_DIR: runtimeDir });
  }

  function takeStack(environment) {
    return spawnSync('bash', ['-c', TAKE_THE_STACK], {
      cwd: runtimeDir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        TOOLS_LIB_DIR,
        APP_EVENTS: join(runtimeDir, 'events.log'),
        ...environment,
      },
    });
  }

  function describeStopCommand({ checkout, command, environment = [] }) {
    const fields = [runtimeDir, '', checkout, command, ...environment];
    const encoded = fields.map(
      (field) => Buffer.from(field).toString('base64') || '-',
    );
    return `stop-command ${encoded.join(' ')}\n`;
  }

  it('runs the stop command the project’s config gives, never one the file gives', () => {
    writeProjectConfig(runtimeDir);
    const run = takeStackAfter(
      describeStopCommand({
        checkout: runtimeDir,
        command: 'touch from-the-file',
        environment: ['PTAH_SIDE=after', 'PTAH_SEED_HISTORY=0'],
      }) + 'stop-command touch from-a-line\n',
    );
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readEvents(runtimeDir), ['stopped after history=0']);
    assert.ok(!existsSync(join(runtimeDir, 'from-the-file')));
    assert.ok(!existsSync(join(runtimeDir, 'from-a-line')));
  });

  it('refuses a variable that is not the app’s, such as one that changes what bash runs', () => {
    writeProjectConfig(runtimeDir);
    const run = takeStackAfter(
      describeStopCommand({
        checkout: runtimeDir,
        command: APP_STOP,
        environment: ['BASH_ENV=/tmp/somewhere'],
      }),
    );
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!existsSync(join(runtimeDir, 'events.log')));
    assert.match(run.stderr, /could not be run/);
    assert.doesNotMatch(run.stderr, /BASH_ENV/);
  });

  it('names the stop command that cannot be run, as when the checkout is gone', () => {
    writeProjectConfig(runtimeDir);
    const run = takeStackAfter(
      describeStopCommand({
        checkout: join(runtimeDir, 'removed-checkout'),
        command: 'docker rm --force notes-$PTAH_SIDE',
        environment: ['PTAH_SIDE=after'],
      }),
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(
      run.stderr,
      /could not be run in .*removed-checkout; run it by hand: PTAH_SIDE='after' bash -c 'docker rm --force notes-\$PTAH_SIDE'/,
    );
    assert.match(run.stdout, /took the stack/);
  });

  it('is kept where only the user can write', () => {
    assert.equal(takeStackAfter(null).status, 0);
    assert.equal(statSync(stackDir).mode & 0o777, 0o700);
  });

  it('is refused from a folder somebody else owns', () => {
    const run = takeStack({ XDG_RUNTIME_DIR: '/usr' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /\/usr is not a folder of yours/);
  });

  it('is refused from a folder or a file that is a link', () => {
    const elsewhere = join(runtimeDir, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, stackDir);
    assert.match(takeStackAfter(null).stderr, /ptah is not a folder of yours/);

    rmSync(stackDir);
    mkdirSync(stackDir);
    writeFileSync(join(elsewhere, 'list'), 'stop-command touch\n');
    symlinkSync(
      join(elsewhere, 'list'),
      join(stackDir, 'some-stack.leftovers'),
    );
    assert.match(takeStackAfter(null).stderr, /is not a file of yours/);
  });
});

describe('whether the app’s server used the clock', () => {
  function askWhetherConfirmed(startCommand) {
    const workDir = mkdtempSync(join(tmpdir(), 'app-clock-'));
    try {
      const run = spawnSync(
        'bash',
        [
          '-c',
          `set -euo pipefail
          source "$TOOLS_LIB_DIR/app-name.sh"
          source "$TOOLS_LIB_DIR/app-stack.sh"
          SERVER_PORT=8611 WEB_PORT=8610 PULL_REQUEST=7 APP_CLOCK=2027-01-01T09:00:00Z
          mapfile -t environment < <(app_environment "$PWD" after)
          env "\${environment[@]}" bash -c "$START"
          if did_app_confirm_clock after; then echo confirmed; else echo "not confirmed"; fi`,
        ],
        {
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            TOOLS_LIB_DIR,
            WORK_DIR: workDir,
            START: startCommand,
          },
        },
      );
      assert.equal(run.status, 0, run.stderr);
      return run.stdout.trim();
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  }

  it('is known only from an app that copies the clock to the file it is given', () => {
    assert.equal(
      askWhetherConfirmed(
        'printf %s "$PTAH_CLOCK" >"$PTAH_CLOCK_CONFIRMATION"',
      ),
      'confirmed',
    );
    assert.equal(askWhetherConfirmed('true'), 'not confirmed');
    assert.equal(
      askWhetherConfirmed('date >"$PTAH_CLOCK_CONFIRMATION"'),
      'not confirmed',
    );
  });
});

describe('the addresses that must answer before API requests are sent', () => {
  let checkout;

  beforeEach(() => {
    checkout = mkdtempSync(join(tmpdir(), 'app-stack-checkout-'));
  });

  afterEach(() => rmSync(checkout, { recursive: true, force: true }));

  function writeCheckoutConfig(ports) {
    writeFileSync(
      join(checkout, 'ptah.config.json'),
      JSON.stringify({
        name: 'notes-app',
        repository: 'notes-app',
        evidenceKinds: ['api-examples'],
        gate: { commands: ['npm test'] },
        app: { start: 'npm start', ports },
        media: { stackName: 'notes-pr-media', region: 'us-east-2' },
      }),
    );
  }

  function listApiReadyUrls({ headWebPort }) {
    const listing = spawnSync(
      'bash',
      [
        '-c',
        'set -euo pipefail; source "$TOOLS_LIB_DIR/app-stack.sh"; list_api_ready_urls "$CHECKOUT"',
      ],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          TOOLS_LIB_DIR,
          TOOLS_ROOT,
          CHECKOUT: checkout,
          SERVER_PORT: '8611',
          WEB_PORT: '8610',
          PTAH_APP_API_READY_PATH: '/api/health',
          PTAH_APP_READY_PATH: '/home',
          PTAH_SCREENSHOTS_WEB_PORT: headWebPort,
        },
      },
    );
    assert.equal(listing.status, 0, listing.stderr);
    return listing.stdout.trim().split('\n');
  }

  const SERVER_URL = 'http://127.0.0.1:8611/api/health';
  const WEB_URL = 'http://localhost:8610/home';
  const API_PORTS = { apiExamples: { server: 8621, web: 8620 } };
  const WEB_PORTS = { screenshots: { server: 8611, web: 8610 } };

  it('are the server, then the web, for an app that serves pages', () => {
    writeCheckoutConfig({ ...API_PORTS, ...WEB_PORTS });
    assert.deepEqual(listApiReadyUrls({ headWebPort: '8610' }), [
      SERVER_URL,
      WEB_URL,
    ]);
  });

  it('are the server alone for an app with no screenshots ports', () => {
    writeCheckoutConfig(API_PORTS);
    assert.deepEqual(listApiReadyUrls({ headWebPort: '' }), [SERVER_URL]);
  });

  it('are the server alone for a base from before the app had a web', () => {
    writeCheckoutConfig(API_PORTS);
    assert.deepEqual(listApiReadyUrls({ headWebPort: '8610' }), [SERVER_URL]);
  });

  it('are as at head for a base from before the project had a config', () => {
    assert.deepEqual(listApiReadyUrls({ headWebPort: '8610' }), [
      SERVER_URL,
      WEB_URL,
    ]);
  });
});

describe('an app whose web is never ready', () => {
  const SOURCE_THE_TOOLS = `
    set -euo pipefail
    source "$TOOLS_LIB_DIR/console.sh"
    source "$TOOLS_LIB_DIR/failure.sh"
    source "$TOOLS_LIB_DIR/stack-lock.sh"
    source "$TOOLS_LIB_DIR/app-name.sh"
    source "$TOOLS_LIB_DIR/app-stack.sh"
    TOOL_NAME=one-app
  `;
  const START_ONE_APP = `${SOURCE_THE_TOOLS}
    trap tear_down_app EXIT
    start_app "$PWD" after "$(web_ready_url)"
  `;
  const START_AN_APP_WITH_A_SERVER = `${SOURCE_THE_TOOLS}
    trap tear_down_app EXIT
    start_app "$PWD" after "http://127.0.0.1:$SERVER_PORT/" "$(web_ready_url)"
  `;
  const ASK_WITH_NO_TIME_LEFT = `${SOURCE_THE_TOOLS}
    trap tear_down_app EXIT
    start_app "$PWD" after
    until is_port_listening "$WEB_PORT"; do sleep 0.1; done
    ask_for_page "$(web_ready_url)" 0
  `;
  const SILENT_WEB =
    'require("node:net").createServer(() => {}).listen(Number(process.env.PTAH_WEB_PORT));';
  const GIVE_UP_AFTER_MILLISECONDS = 30_000;
  let workDir;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), 'app-never-ready-'));
  });

  afterEach(() => rmSync(workDir, { recursive: true, force: true }));

  async function startWebThat(
    serverScript,
    { script = START_ONE_APP, secondsAtMost = 3 } = {},
  ) {
    return spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      timeout: GIVE_UP_AFTER_MILLISECONDS,
      env: {
        PATH: process.env.PATH,
        TOOLS_LIB_DIR,
        WORK_DIR: workDir,
        PTAH_APP_START: `exec node -e '${serverScript}'`,
        PTAH_APP_STOP: '',
        PTAH_APP_READY_PATH: '/home',
        PULL_REQUEST: '7',
        SERVER_PORT: String(await findFreePort()),
        WEB_PORT: String(await findFreePort()),
        SHOWCASE_START_WAIT: String(secondsAtMost),
      },
    });
  }

  it('is given up on when it accepts the connection and never answers', async () => {
    const run = await startWebThat(SILENT_WEB);
    assert.equal(run.status, 1, `ended by ${run.signal}`);
    assert.match(
      run.stderr,
      /\/home was not ready 3 s after the app was started: it accepted the connection and sent no answer/,
    );
  });

  it('is given up on after one wait for the whole app, however long its server took', async () => {
    const serverUpAfterFourSeconds =
      'setTimeout(() => require("node:http").createServer((request, response) => response.end("ok")).listen(Number(process.env.PTAH_SERVER_PORT)), 4000);';
    const startedAt = Date.now();
    const run = await startWebThat(SILENT_WEB + serverUpAfterFourSeconds, {
      script: START_AN_APP_WITH_A_SERVER,
      secondsAtMost: 7,
    });
    const waitedSeconds = (Date.now() - startedAt) / 1000;
    assert.equal(run.status, 1, `ended by ${run.signal}`);
    assert.match(run.stderr, /\/home was not ready 7 s after/);
    assert.ok(waitedSeconds < 10.5, `it waited ${waitedSeconds} s`);
  });

  it('is not waited on for ever when it is asked as the time runs out', async () => {
    const run = await startWebThat(SILENT_WEB, {
      script: ASK_WITH_NO_TIME_LEFT,
    });
    assert.equal(run.signal, null);
    assert.match(run.stdout, /it accepted the connection and sent no answer/);
  });

  it('is reported with what it answered and the setting that names the page', async () => {
    const run = await startWebThat(
      'require("node:http").createServer((request, response) => response.writeHead(404).end()).listen(Number(process.env.PTAH_WEB_PORT))',
    );
    assert.equal(run.status, 1, `ended by ${run.signal}`);
    assert.match(
      run.stderr,
      /it answered 404\. The app's readyPath in ptah\.config/,
    );
  });
});
