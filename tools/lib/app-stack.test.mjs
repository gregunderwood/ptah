import { describe, it, before, beforeEach, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LEFTOVERS_POLL_MS = 50;
const TOOLS_LIB_DIR = fileURLToPath(new URL('.', import.meta.url));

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

async function buildEnvironment(workDir) {
  return {
    PATH: process.env.PATH,
    TOOLS_LIB_DIR,
    WORK_DIR: workDir,
    XDG_RUNTIME_DIR: workDir,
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
