// The voice server: another machine with an NVIDIA card, reached over SSH, that this machine has Chatterbox speak on.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { VOICE_FOLDER, formatGigabytes } from './machine.mjs';

export const VOICE_HOST_VARIABLE = 'PTAH_VOICE_HOST';
export const NO_VOICE_HOST = 'none';
// Measured cloning a voice on a 4 GB card, which has 3.6 GB free with nothing running.
export const GPU_MEMORY_NEEDED_BYTES = 3.5 * 1024 ** 3;

const SERVER_FILE = 'server.json';
// A name that starts with a dash would be read by ssh as an option.
const HOST_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.@:-]*$/;
const SSH_OPTIONS = [
  '-T',
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=5',
  '-o',
  'ServerAliveInterval=5',
  '-o',
  'ServerAliveCountMax=3',
];
const SSH_CONNECTION_FAILED = 255;
const PROBE_TIMEOUT_MILLISECONDS = 20_000;
const BYTES_PER_MEBIBYTE = 1024 ** 2;
// A folder of its own, apart from any ptah the server's account uses itself, so removing it removes everything put there and nothing else.
export const SERVER_FOLDER = '.local/share/ptah-voice-server';
const SERVER_DATA_DIR = `$HOME/${SERVER_FOLDER}`;
const SERVER_ENVIRONMENT_DIR = `${SERVER_DATA_DIR}/chatterbox`;
const SERVER_SAMPLES_DIR = `${SERVER_DATA_DIR}/samples`;
const SERVER_MODEL_DIR = `${SERVER_DATA_DIR}/model`;
const SERVER_LOCK = `${SERVER_ENVIRONMENT_DIR}/voicing.lock`;

function buildProbeScript(sampleHash) {
  return `
if [ -f "${SERVER_ENVIRONMENT_DIR}/ready.json" ]; then
  echo "installed=$(tr -d '\\n' < "${SERVER_ENVIRONMENT_DIR}/ready.json")"
  ( flock --nonblock 9 || echo "voicing=yes" ) 9>>"${SERVER_LOCK}"
fi
${sampleHash ? `[ ! -f "${describeServerSample(sampleHash)}" ] || echo "sample=$(sha256sum < "${describeServerSample(sampleHash)}")"` : ''}
echo "gpu=$(nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits 2>/dev/null | head -n 1)"
`;
}

// Named by its content, so one voice's sample can never stand in for another's.
function describeServerSample(sampleHash) {
  return `${SERVER_SAMPLES_DIR}/${sampleHash}.wav`;
}

// The card holds one model at a time, so whatever loads a second one waits for the lock, which is held until the process that took it exits.
function buildCardWait({ sayWaiting, sayFree = ':' }) {
  return `
exec 9>>"${SERVER_LOCK}"
if ! flock --nonblock 9; then
  ${sayWaiting}
  flock 9
  ${sayFree}
fi`;
}

const WORKER_LAUNCH_SCRIPT = `${buildCardWait({
  sayWaiting: `echo '{"waiting":true}'`,
  sayFree: `echo '{"waiting":false}'`,
})}
HF_HOME="${SERVER_MODEL_DIR}" exec "${SERVER_ENVIRONMENT_DIR}/bin/python" -c`;

export class VoiceServerError extends Error {}

export function findVoiceServer(machine) {
  const namedHost = machine.env[VOICE_HOST_VARIABLE];
  if (namedHost) return describeServerChoice(namedHost, VOICE_HOST_VARIABLE);
  const serverFile = describeServerFile(machine);
  if (!existsSync(serverFile)) return null;
  const { host } = JSON.parse(readFileSync(serverFile, 'utf8'));
  return describeServerChoice(host, 'ptah voice setup');
}

function describeServerChoice(host, source) {
  if (host === NO_VOICE_HOST) return null;
  requireHostName(host);
  return { host, source };
}

export function requireHostName(host) {
  if (HOST_PATTERN.test(host)) return;
  throw new Error(
    `${JSON.stringify(host)} is not a machine ssh can be given; use a host name, user@host or an alias from ~/.ssh/config`,
  );
}

export function rememberVoiceServer(machine, host) {
  const serverFile = describeServerFile(machine);
  mkdirSync(dirname(serverFile), { recursive: true });
  writeFileSync(serverFile, `${JSON.stringify({ host }, null, 2)}\n`);
}

export function forgetVoiceServer(machine) {
  rmSync(describeServerFile(machine), { force: true });
}

function describeServerFile(machine) {
  return join(machine.dataDir, VOICE_FOLDER, SERVER_FILE);
}

// sampleHash is null for the stock voice, which needs no sample there.
export function judgeVoiceServer({
  server,
  sampleHash,
  packageNeeded,
  machine,
}) {
  const probe = probeVoiceServer({ server, sampleHash, machine });
  const refusal = findServerRefusal({ probe, sampleHash, packageNeeded });
  if (refusal) {
    return { canVoice: false, reason: refusal, sshMessage: probe.sshMessage };
  }
  if (probe.isVoicing) {
    return {
      canVoice: true,
      reason:
        'the voice server is ready, once the narration it is voicing ends',
    };
  }
  return {
    canVoice: true,
    reason: `the voice server is ready, with ${formatGigabytes(probe.freeGpuBytes)} of GPU memory free of the ${formatGigabytes(GPU_MEMORY_NEEDED_BYTES)} it needs`,
  };
}

function findServerRefusal({ probe, sampleHash, packageNeeded }) {
  const runSetupAgain = 'run ptah voice setup --host again';
  if (!probe.isAnswering) return 'the voice server did not answer';
  if (probe.installedPackage !== packageNeeded) {
    return `the voice server does not have ${packageNeeded}: ${runSetupAgain}`;
  }
  if (sampleHash && !probe.sampleDigest?.startsWith(sampleHash)) {
    return `the voice server does not have this machine's voice sample: ${runSetupAgain}`;
  }
  if (probe.freeGpuBytes === null) {
    return 'the voice server has no NVIDIA card its driver can see';
  }
  const isShortOfMemory =
    !probe.isVoicing && probe.freeGpuBytes < GPU_MEMORY_NEEDED_BYTES;
  if (isShortOfMemory) {
    return `the voice server has ${formatGigabytes(probe.freeGpuBytes)} of GPU memory free and needs ${formatGigabytes(GPU_MEMORY_NEEDED_BYTES)}`;
  }
  return null;
}

function probeVoiceServer({ server, sampleHash, machine }) {
  const probe = spawnSync(
    'ssh',
    buildSshArguments(server.host, buildProbeScript(sampleHash)),
    {
      encoding: 'utf8',
      env: buildEnvironment(machine),
      timeout: PROBE_TIMEOUT_MILLISECONDS,
    },
  );
  if (probe.status !== 0) {
    return { isAnswering: false, sshMessage: describeSshFailure(probe) };
  }
  const facts = readProbeFacts(probe.stdout);
  return {
    isAnswering: true,
    installedPackage: facts.installed
      ? JSON.parse(facts.installed).package
      : null,
    isVoicing: facts.voicing === 'yes',
    sampleDigest: facts.sample ?? null,
    freeGpuBytes: readFreeGpuBytes(facts.gpu),
  };
}

// With no ssh installed there is no output at all, only the error of starting it.
function describeSshFailure(attempt) {
  return (
    attempt.stderr?.trim() || attempt.error?.message || 'ssh gave no reason'
  );
}

function readProbeFacts(output) {
  return Object.fromEntries(
    output
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => {
        const separatorAt = line.indexOf('=');
        return [line.slice(0, separatorAt), line.slice(separatorAt + 1).trim()];
      }),
  );
}

function readFreeGpuBytes(freeMebibytes) {
  return /^\d+$/.test(freeMebibytes ?? '')
    ? Number(freeMebibytes) * BYTES_PER_MEBIBYTE
    : null;
}

// The worker's source goes with the command, so the server always runs the one this ptah ships.
export function spawnServerWorker({ server, machine, workerFile, sampleHash }) {
  const workerSource = quoteForShell(readFileSync(workerFile, 'utf8'));
  const sampleArguments = sampleHash
    ? ` --sample "${describeServerSample(sampleHash)}"`
    : '';
  return spawn(
    'ssh',
    buildSshArguments(
      server.host,
      `${WORKER_LAUNCH_SCRIPT} ${workerSource} --send-audio${sampleArguments}`,
    ),
    { stdio: ['pipe', 'pipe', 'pipe'], env: buildEnvironment(machine) },
  );
}

export function isConnectionFailure(exitCode) {
  return exitCode === SSH_CONNECTION_FAILED;
}

export function setUpVoiceServer({
  host,
  machine,
  sample,
  workerFile,
  listInstallCommands,
  describeInstall,
}) {
  requireHostName(host);
  const { homeDir, platform } = readServerBasics(host, machine);
  const dataDir = `${homeDir}/${SERVER_FOLDER}`;
  const environmentDir = `${dataDir}/chatterbox`;
  const python = `${environmentDir}/bin/python`;
  const uv = placeUv({ host, machine, platform, dataDir });
  console.log(`Installing Chatterbox Turbo on ${host}, in ${environmentDir}`);
  for (const command of listInstallCommands({ uv, environmentDir, python })) {
    console.log(`$ ${command.join(' ')}`);
    runOnServer(
      host,
      machine,
      joinForShell([
        'env',
        `UV_CACHE_DIR=${dataDir}/uv-cache`,
        `UV_PYTHON_INSTALL_DIR=${dataDir}/python`,
        ...command,
      ]),
    );
  }
  console.log('Loading the model once, which downloads its weights');
  const loadModel = joinForShell([
    'env',
    `HF_HOME=${dataDir}/model`,
    python,
    '-c',
    readFileSync(workerFile, 'utf8'),
    '--load-only',
  ]);
  const waitForCard = buildCardWait({
    sayWaiting: `echo 'Waiting for the narration ${host} is voicing'`,
  });
  runOnServer(host, machine, `${waitForCard}\n${loadModel}`);
  if (sample) copySample({ host, machine, sample });
  runOnServer(
    host,
    machine,
    `cat > ${quoteForShell(`${environmentDir}/ready.json`)}`,
    { input: describeInstall() },
  );
}

function readServerBasics(host, machine) {
  const answer = spawnSync(
    'ssh',
    buildSshArguments(
      host,
      `command -v nvidia-smi >/dev/null && nvidia-smi >/dev/null || { echo "nvidia-smi does not run there: install the NVIDIA driver first" >&2; exit 1; }
command -v flock >/dev/null || { echo "flock is not installed there: install util-linux first" >&2; exit 1; }
echo "$HOME"
uname -sm`,
    ),
    {
      encoding: 'utf8',
      env: buildEnvironment(machine),
      timeout: PROBE_TIMEOUT_MILLISECONDS,
    },
  );
  if (answer.status !== 0) {
    throw new Error(
      `${host} cannot be a voice server: ${describeSshFailure(answer)}`,
    );
  }
  const [homeDir, platform] = answer.stdout.trim().split('\n').slice(-2);
  return { homeDir, platform };
}

// A server without uv is given this machine's own, when the two are alike enough to run it.
function placeUv({ host, machine, platform, dataDir }) {
  const placedUv = `${dataDir}/uv`;
  const foundUv = readFromServer(
    host,
    machine,
    `command -v uv || { [ -x ${quoteForShell(placedUv)} ] && echo ${quoteForShell(placedUv)}; } || true`,
  );
  if (foundUv) return foundUv;
  if (platform !== readLocalPlatform()) {
    throw new Error(
      `uv is not installed on ${host}, and this machine's own does not run there: install uv on ${host} first`,
    );
  }
  console.log(`Copying uv to ${host}`);
  runOnServer(
    host,
    machine,
    `mkdir -p ${quoteForShell(dataDir)} && cat > ${quoteForShell(placedUv)} && chmod 755 ${quoteForShell(placedUv)}`,
    { input: readFileSync(findLocalUv(machine)) },
  );
  return placedUv;
}

function readLocalPlatform() {
  return execFileSync('uname', ['-sm'], { encoding: 'utf8' }).trim();
}

function findLocalUv(machine) {
  const lookup = spawnSync('sh', ['-c', 'command -v uv'], {
    encoding: 'utf8',
    env: buildEnvironment(machine),
  });
  if (lookup.status !== 0) {
    throw new Error('uv is not installed on this machine: install it first');
  }
  return lookup.stdout.trim();
}

// Renamed into place once whole, so a narration starting meanwhile never reads half of it.
function copySample({ host, machine, sample }) {
  const serverSample = describeServerSample(sample.hash);
  console.log(`Copying the voice sample to ${host}, for your account only`);
  runOnServer(
    host,
    machine,
    `umask 077 && mkdir -p "${SERVER_SAMPLES_DIR}" && cat > "${serverSample}.partial" && mv "${serverSample}.partial" "${serverSample}"`,
    { input: readFileSync(sample.file) },
  );
}

function runOnServer(host, machine, script, { input = '' } = {}) {
  execFileSync('ssh', buildSshArguments(host, script), {
    input,
    env: buildEnvironment(machine),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}

function readFromServer(host, machine, script) {
  return execFileSync('ssh', buildSshArguments(host, script), {
    encoding: 'utf8',
    env: buildEnvironment(machine),
  }).trim();
}

// Run through sh, whatever login shell the account there has.
function buildSshArguments(host, script) {
  return [...SSH_OPTIONS, host, `sh -c ${quoteForShell(script)}`];
}

function buildEnvironment(machine) {
  return { ...process.env, ...machine.env };
}

function joinForShell(command) {
  return command.map(quoteForShell).join(' ');
}

function quoteForShell(text) {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}
