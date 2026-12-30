import { describe, it, before, beforeEach, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS_LIB_DIR = fileURLToPath(new URL('.', import.meta.url));
const TOOLS_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const APP_START = `echo "started $PTAH_SIDE history=$PTAH_SEED_HISTORY" >>"$APP_EVENTS"; exec node -e 'require("node:http").createServer((request, response) => response.end("ok")).listen(Number(process.env.PTAH_WEB_PORT), "127.0.0.1")'`;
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
  tear_down_app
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

async function runTwoAppsForOneSide(workDir) {
  const child = spawn('bash', ['-c', TWO_APPS_FOR_ONE_SIDE], {
    env: {
      PATH: process.env.PATH,
      TOOLS_LIB_DIR,
      WORK_DIR: workDir,
      APP_EVENTS: join(workDir, 'events.log'),
      PTAH_APP_START: APP_START,
      PTAH_APP_STOP: APP_STOP,
      PULL_REQUEST: '7',
      SERVER_PORT: String(await findFreePort()),
      WEB_PORT: String(await findFreePort()),
    },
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
    assert.deepEqual(
      readFileSync(join(workDir, 'events.log'), 'utf8').trim().split('\n'),
      [
        'started after history=0',
        'stopped after history=0',
        'started after history=1',
        'stopped after history=1',
      ],
    );
  });

  it('keeps each app’s log apart', () => {
    assert.ok(existsSync(join(workDir, 'after-app.log')));
    assert.ok(existsSync(join(workDir, 'after-history-app.log')));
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
