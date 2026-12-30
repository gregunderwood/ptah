import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS_LIB_DIR = fileURLToPath(new URL('.', import.meta.url));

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
  function listApiReadyUrls(screenshotsWebPort) {
    const listing = spawnSync(
      'bash',
      ['-c', 'source "$TOOLS_LIB_DIR/app-stack.sh"; list_api_ready_urls'],
      {
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          TOOLS_LIB_DIR,
          SERVER_PORT: '8611',
          WEB_PORT: '8610',
          PTAH_APP_API_READY_PATH: '/api/health',
          PTAH_APP_READY_PATH: '/home',
          PTAH_SCREENSHOTS_WEB_PORT: screenshotsWebPort,
        },
      },
    );
    return listing.stdout.trim().split('\n');
  }

  it('are the server, then the web, for an app that serves pages', () => {
    assert.deepEqual(listApiReadyUrls('8610'), [
      'http://127.0.0.1:8611/api/health',
      'http://localhost:8610/home',
    ]);
  });

  it('are the server alone for an app with no screenshots ports', () => {
    assert.deepEqual(listApiReadyUrls(''), [
      'http://127.0.0.1:8611/api/health',
    ]);
  });
});
