import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  describeClipPath,
  describeVoicing,
  voiceNarrationAsConfigured,
} from './narration-audio.mjs';
import { CHATTERBOX_PACKAGE } from './voices/chatterbox-provider.mjs';
import {
  PROVIDER_OVERRIDE_VARIABLE,
  VOICE_SAMPLE_VARIABLE,
} from './voices/machine.mjs';
import { buildVoice } from './voices/voice-providers.mjs';
import {
  VOICE_HOST_VARIABLE,
  findVoiceServer,
  rememberVoiceServer,
} from './voices/voice-server.mjs';

const STAND_INS = fileURLToPath(
  new URL('../../fixture/stand-ins/voice-server/', import.meta.url),
);
const VOICE_COMMAND = fileURLToPath(
  new URL('./voices/voice-command.mjs', import.meta.url),
);
const GIGABYTE = 1024 ** 3;
const TOO_LITTLE_MEMORY = 2 * GIGABYTE;
const PRIVATE_FILE_MODE = 0o600;
const NARRATION = { provider: 'chatterbox' };
const STORYBOARD = {
  scenes: [
    { id: 'problem', narration: "It wasn't quick." },
    { id: 'change', narration: 'Now it is.' },
    { id: 'next', narration: 'That is all.' },
  ],
};

let workDir;
let serverHome;
let logFile;

beforeEach((context) => {
  workDir = mkdtempSync(join(tmpdir(), 'voice-server-'));
  serverHome = join(workDir, "server's home");
  logFile = join(workDir, 'server.log');
  mkdirSync(serverHome);
  context.mock?.method(console, 'log', () => undefined);
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function describeServerPath(...parts) {
  return join(serverHome, '.local', 'share', 'ptah', ...parts);
}

function installChatterboxOnServer(packageInstalled = CHATTERBOX_PACKAGE) {
  mkdirSync(describeServerPath('chatterbox', 'bin'), { recursive: true });
  copyFileSync(
    join(STAND_INS, 'chatterbox-python'),
    describeServerPath('chatterbox', 'bin', 'python'),
  );
  writeFileSync(
    describeServerPath('chatterbox', 'ready.json'),
    JSON.stringify({ package: packageInstalled }, null, 2),
  );
}

function buildMachine(env = {}) {
  return {
    freeMemoryBytes: TOO_LITTLE_MEMORY,
    dataDir: join(workDir, 'data', 'ptah'),
    env: {
      PATH: `${STAND_INS}:${process.env.PATH}`,
      STAND_IN_SERVER_HOME: serverHome,
      STAND_IN_LOG: logFile,
      [VOICE_HOST_VARIABLE]: 'voice-server',
      ...env,
    },
  };
}

function voice(machine, { deck = 'deck', ...request } = {}) {
  return voiceNarrationAsConfigured({
    storyboard: STORYBOARD,
    deckDir: join(workDir, deck),
    narration: NARRATION,
    isSilenceAllowed: false,
    machine,
    ...request,
  });
}

function readServerLog() {
  return existsSync(logFile)
    ? readFileSync(logFile, 'utf8').trim().split('\n')
    : [];
}

function writeSample(folder, content) {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'sample.wav');
  writeFileSync(file, content);
  return file;
}

describe('voicing on the voice server', () => {
  it('voices every clip there with one worker, on a machine too short of memory itself', async () => {
    installChatterboxOnServer();
    const outcome = await voice(buildMachine());
    assert.deepEqual(outcome.voiced, ['problem', 'change', 'next']);
    assert.equal(readServerLog()[0], 'started --send-audio');
    assert.equal(readServerLog()[1], "voiced It wasn't quick.");
    const report = describeVoicing(outcome);
    assert.match(report, /Voice: Chatterbox Turbo on the voice server, in/);
    assert.match(report, /Voiced on the voice server: 3 s of speech in \d+ s/);
    assert.doesNotMatch(report, /not used/);
  });

  it('is what auto picks when it is ready, and says why', async () => {
    installChatterboxOnServer();
    const outcome = await voice(buildMachine(), {
      narration: { provider: 'auto' },
    });
    assert.match(
      describeVoicing(outcome),
      /Chosen by auto: Chatterbox Turbo, because the voice server is ready, with 3\.6 GB of GPU memory free/,
    );
  });

  it('clones the voice sample the server holds when it is the same one', async () => {
    installChatterboxOnServer();
    writeSample(describeServerPath('voice'), 'ada');
    const sample = writeSample(join(workDir, 'mine'), 'ada');
    await voice(buildMachine({ [VOICE_SAMPLE_VARIABLE]: sample }));
    assert.equal(readServerLog()[0], 'started --send-audio --sample');
  });

  it('is refused when it holds another voice sample, which would name clips wrongly', async () => {
    installChatterboxOnServer();
    writeSample(describeServerPath('voice'), 'grace');
    const sample = writeSample(join(workDir, 'mine'), 'ada');
    await assert.rejects(
      voice(buildMachine({ [VOICE_SAMPLE_VARIABLE]: sample })),
      /does not have this machine's voice sample/,
    );
    assert.deepEqual(readServerLog(), []);
  });
});

describe('clips voiced in either place', () => {
  it("have the same names, so each place reuses the other's", async () => {
    installChatterboxOnServer();
    const here = buildMachine({ [VOICE_HOST_VARIABLE]: 'none' });
    const onServer = buildMachine();
    await voice(onServer);
    const reusedHere = await voice(here);
    assert.equal(reusedHere.reusedHere.length, STORYBOARD.scenes.length);

    const deckDir = join(workDir, 'voiced-here');
    mkdirSync(join(deckDir, 'narration'), { recursive: true });
    const localVoice = buildVoice('chatterbox', NARRATION, here);
    for (const { narration } of STORYBOARD.scenes) {
      writeFileSync(join(deckDir, describeClipPath(narration, localVoice)), '');
    }
    const callsBefore = readServerLog().length;
    const reusedOnServer = await voice(onServer, { deck: 'voiced-here' });
    assert.equal(reusedOnServer.reusedHere.length, STORYBOARD.scenes.length);
    assert.equal(readServerLog().length, callsBefore);
  });
});

describe('a voice server that cannot voice', () => {
  const refusals = [
    {
      title: 'does not answer',
      env: { STAND_IN_SERVER: 'off' },
      reason: /the voice server did not answer/,
    },
    {
      title: 'is short of GPU memory',
      env: { STAND_IN_FREE_MEBIBYTES: '900' },
      reason:
        /the voice server has 0\.9 GB of GPU memory free and needs 3\.5 GB/,
    },
    {
      title: 'has no card its driver can see',
      env: { STAND_IN_FREE_MEBIBYTES: 'No devices were found' },
      reason: /no NVIDIA card its driver can see/,
    },
  ];
  for (const { title, env, reason } of refusals) {
    it(`${title}: stops and says so when this machine cannot voice either`, async () => {
      installChatterboxOnServer();
      await assert.rejects(voice(buildMachine(env)), (error) => {
        assert.match(error.message, reason);
        assert.match(error.message, /not installed on this machine/);
        return true;
      });
      assert.deepEqual(readServerLog(), []);
    });
  }

  it('has another version of Chatterbox: asks for setup again', async () => {
    installChatterboxOnServer('chatterbox-tts==0.0.1');
    await assert.rejects(
      voice(buildMachine()),
      /does not have chatterbox-tts==.*run ptah voice setup --host again/,
    );
  });

  it('leaves a local render silent under auto, never picking Polly', async (context) => {
    context.mock.method(console, 'warn', () => undefined);
    const outcome = await voice(buildMachine({ STAND_IN_SERVER: 'off' }), {
      narration: { provider: 'auto' },
      isSilenceAllowed: true,
    });
    assert.equal(outcome.voice.provider, 'chatterbox');
    assert.equal(outcome.unvoiced.length, STORYBOARD.scenes.length);
    assert.match(
      describeVoicing(outcome),
      /Voice server not used: the voice server did not answer\./,
    );
  });
});

describe('a connection lost partway', () => {
  it('keeps the finished clips and voices the rest on this machine when it can', async (context) => {
    const warnings = context.mock.method(console, 'warn', () => undefined);
    installChatterboxOnServer();
    const machine = {
      ...buildMachine({ STAND_IN_CLIPS_BEFORE_DROP: '1' }),
      freeMemoryBytes: 12 * GIGABYTE,
    };
    installLocalStandIn(machine);
    const outcome = await voice(machine);
    assert.deepEqual(outcome.reusedHere, ['problem']);
    assert.deepEqual(outcome.voiced, ['change', 'next']);
    assert.match(
      warnings.mock.calls[0].arguments[0],
      /the connection to the voice server was lost/,
    );
    assert.match(describeVoicing(outcome), /Voice: .* on this machine/);
  });

  it('stops and says why when this machine cannot voice the rest', async (context) => {
    context.mock.method(console, 'warn', () => undefined);
    installChatterboxOnServer();
    await assert.rejects(
      voice(buildMachine({ STAND_IN_CLIPS_BEFORE_DROP: '1' })),
      /the connection to the voice server was lost; Chatterbox Turbo is not installed/,
    );
  });

  function installLocalStandIn(machine) {
    const environmentDir = join(machine.dataDir, 'chatterbox');
    mkdirSync(join(environmentDir, 'bin'), { recursive: true });
    writeFileSync(join(environmentDir, 'ready.json'), '{}');
    copyFileSync(
      join(STAND_INS, 'chatterbox-python'),
      join(environmentDir, 'bin', 'python'),
    );
  }
});

describe('two narrations at once', () => {
  it('take turns on the card, and both finish', async (context) => {
    const messages = context.mock.method(console, 'log', () => undefined);
    installChatterboxOnServer();
    const machine = buildMachine({ STAND_IN_SECONDS_A_CLIP: '0.3' });
    const outcomes = await Promise.all([
      voice(machine, { deck: 'first' }),
      voice(machine, { deck: 'second' }),
    ]);
    for (const outcome of outcomes) {
      assert.equal(outcome.voiced.length, STORYBOARD.scenes.length);
    }
    const startsAndStops = readServerLog()
      .map((entry) => entry.split(' ')[0])
      .filter((event) => event !== 'voiced');
    assert.deepEqual(startsAndStops.slice(0, 3), [
      'started',
      'stopped',
      'started',
    ]);
    assert.ok(
      messages.mock.calls.some((call) =>
        call.arguments[0].startsWith('Waiting for the voice server'),
      ),
    );
  });
});

describe('ptah voice', () => {
  function runVoiceCommand(commandArguments, env = {}) {
    const machine = buildMachine({
      [VOICE_HOST_VARIABLE]: '',
      [VOICE_SAMPLE_VARIABLE]: '',
      [PROVIDER_OVERRIDE_VARIABLE]: '',
      XDG_DATA_HOME: join(workDir, 'data'),
      STAND_IN_PYTHON: join(STAND_INS, 'chatterbox-python'),
      ...env,
    });
    return spawnSync(process.execPath, [VOICE_COMMAND, ...commandArguments], {
      encoding: 'utf8',
      env: { ...process.env, ...machine.env },
    });
  }

  it('sets a server up, checks it, and goes back to this machine', () => {
    const sample = writeSample(join(workDir, 'mine'), 'ada');
    const setup = runVoiceCommand([
      'setup',
      '--host',
      'voice-server',
      '--sample',
      sample,
    ]);
    assert.equal(setup.status, 0, setup.stderr);
    const serverSample = describeServerPath('voice', 'sample.wav');
    assert.equal(readFileSync(serverSample, 'utf8'), 'ada');
    assert.equal(statSync(serverSample).mode & 0o777, PRIVATE_FILE_MODE);

    const check = runVoiceCommand(['check']);
    assert.match(
      check.stdout,
      /Voice server: voice-server, from ptah voice setup: the voice server is ready, with 3\.6 GB/,
    );
    assert.match(
      check.stdout,
      /Auto picks: Chatterbox Turbo, on the voice server\./,
    );

    const undo = runVoiceCommand(['setup', '--host', 'none']);
    assert.match(undo.stdout, /Chatterbox runs on this machine again/);
    assert.match(undo.stdout, /ssh voice-server rm -r/);
    assert.match(runVoiceCommand(['check']).stdout, /Voice server: none/);
  });

  it('keeps the server it had when setting up another fails', () => {
    const machine = buildMachine({ [VOICE_HOST_VARIABLE]: '' });
    rememberVoiceServer(machine, 'old-server');
    const setup = runVoiceCommand(['setup', '--host', 'voice-server'], {
      STAND_IN_SERVER: 'off',
    });
    assert.equal(setup.status, 1);
    assert.match(
      setup.stderr,
      /voice-server cannot be a voice server: ssh: connect to host/,
    );
    assert.equal(findVoiceServer(machine).host, 'old-server');
  });

  it('checks a server that does not answer in the words ssh gave', () => {
    const check = runVoiceCommand(['check'], {
      [VOICE_HOST_VARIABLE]: 'voice-server',
      STAND_IN_SERVER: 'off',
    });
    assert.match(
      check.stdout,
      /from PTAH_VOICE_HOST: the voice server did not answer\.\n  ssh: connect to host/,
    );
  });

  it('refuses a host ssh would read as an option', () => {
    const setup = runVoiceCommand(['setup', '--host=-oProxyCommand=true']);
    assert.equal(setup.status, 1);
    assert.match(setup.stderr, /is not a machine ssh can be given/);
  });
});
