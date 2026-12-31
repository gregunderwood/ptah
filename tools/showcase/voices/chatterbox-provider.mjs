// Chatterbox Turbo: a free voice that runs on this machine, in its stock voice or one cloned from a sample.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { groupSentences } from '../markdown-text.mjs';
import { findVoiceSample, formatSeconds } from './machine.mjs';
import {
  VoiceServerError,
  findVoiceServer,
  isConnectionFailure,
  judgeVoiceServer,
  spawnServerWorker,
} from './voice-server.mjs';

export const CHATTERBOX_PACKAGE = 'chatterbox-tts==0.1.7';
export const CHATTERBOX_PYTHON_VERSION = '3.11';
// perth, Chatterbox's watermark dependency, still imports pkg_resources, which setuptools 81 removed.
export const CHATTERBOX_SETUPTOOLS = 'setuptools<81';
export const CHATTERBOX_WORKER = fileURLToPath(
  new URL('./chatterbox-worker.py', import.meta.url),
);
const ENVIRONMENT_FOLDER = 'chatterbox';
const READY_FILE = 'ready.json';
const MODEL = 'turbo';
const STOCK_VOICE = 'stock';
// Chatterbox garbles subscripts such as H₂O, so it is sent the Unicode compatibility form of every character, H2O; the form is part of the clip key.
const TEXT_FORM = 'NFKC';
// Measured on a laptop CPU: 5.8 GB at its peak, and up to 5 seconds of compute for each second of speech.
const MEMORY_NEEDED_BYTES = 6 * 1024 ** 3;
const COMPUTE_SECONDS_PER_SPOKEN_SECOND = 5;
// Turbo's tokenizer truncates long input, so each request stays a few sentences long.
const CHARACTERS_PER_REQUEST_AT_MOST = 300;
const SAMPLE_HASH_LENGTH = 16;
const STDERR_LINES_KEPT = 20;
const MILLISECONDS_PER_SECOND = 1000;
// LAME's variable-bitrate quality 4 keeps speech clear at about 165 kbit/s.
const MP3_QUALITY = '4';

export const chatterboxProvider = {
  name: 'chatterbox',
  title: 'Chatterbox Turbo',
  isFree: true,
  settingKeys: [],
  memoryNeededBytes: MEMORY_NEEDED_BYTES,
  computeSecondsPerSpokenSecond: COMPUTE_SECONDS_PER_SPOKEN_SECOND,
  buildVoice({ machine }) {
    const sample = findVoiceSample(machine);
    return {
      provider: 'chatterbox',
      model: MODEL,
      sample: sample?.file ?? null,
      sampleHash: sample ? hashFile(sample.file) : null,
    };
  },
  identifyVoice(voice) {
    return [
      'chatterbox',
      voice.model,
      voice.sampleHash ?? STOCK_VOICE,
      TEXT_FORM,
    ];
  },
  describeVoice(voice) {
    return `Chatterbox Turbo on ${describePlace(voice)}, ${voice.sample ? `cloned from ${basename(voice.sample)}` : 'in its stock voice'}`;
  },
  nameVoice(voice) {
    return voice.sample
      ? 'Chatterbox Turbo, in a voice cloned from a sample'
      : "Chatterbox Turbo's stock voice";
  },
  checkReadiness(machine) {
    const paths = describeChatterboxPaths(machine);
    return existsSync(paths.readyFile)
      ? { isReady: true, reason: `installed in ${paths.environmentDir}` }
      : {
          isReady: false,
          reason: 'not installed on this machine: run ptah voice setup',
        };
  },
  findServer: findVoiceServer,
  judgeServer(server, voice, machine) {
    return judgeVoiceServer({
      server,
      sampleHash: voice.sampleHash,
      packageNeeded: CHATTERBOX_PACKAGE,
      machine,
    });
  },
  openVoicer(voice, machine) {
    return openChatterboxVoicer(() =>
      voice.server
        ? startServerWorker(voice, machine)
        : startLocalWorker(voice, describeChatterboxPaths(machine)),
    );
  },
  describeCost({ voice, spokenSeconds, computeSeconds }) {
    return `Voiced on ${describePlace(voice)}: ${formatSeconds(spokenSeconds)} of speech in ${formatSeconds(computeSeconds)}${voice.server ? ', loading the voice included' : ' of compute'}, costing nothing.`;
  },
};

function describePlace(voice) {
  return voice.server ? 'the voice server' : 'this machine';
}

export function describeChatterboxPaths(machine) {
  const environmentDir = join(machine.dataDir, ENVIRONMENT_FOLDER);
  return {
    environmentDir,
    python: join(environmentDir, 'bin', 'python'),
    readyFile: join(environmentDir, READY_FILE),
  };
}

export function splitForChatterbox(spokenText) {
  return groupSentences(
    spokenText.normalize(TEXT_FORM),
    CHARACTERS_PER_REQUEST_AT_MOST,
  );
}

// One worker voices every clip of a run, so the model loads once rather than once a clip.
function openChatterboxVoicer(startWorker) {
  let worker = null;
  return {
    async synthesize({ spokenText, outputFile }) {
      const isFirstClip = worker === null;
      worker ??= startWorker();
      const { waitedSeconds } = await worker.ready;
      const wavFile = `${outputFile}.wav`;
      const { spokenSeconds } = await worker.voice(
        splitForChatterbox(spokenText),
        wavFile,
      );
      encodeMp3(wavFile, outputFile);
      rmSync(wavFile);
      return {
        spokenSeconds,
        waitedSeconds: isFirstClip ? waitedSeconds : 0,
      };
    },
    close() {
      worker?.stop();
    },
  };
}

function startLocalWorker(voice, paths) {
  const sampleArguments = voice.sample ? ['--sample', voice.sample] : [];
  const worker = talkToWorker(
    spawn(paths.python, [CHATTERBOX_WORKER, ...sampleArguments], {
      stdio: ['pipe', 'pipe', 'pipe'],
    }),
    describeLocalStop,
  );
  return {
    ...worker,
    voice: (texts, wavFile) => worker.ask({ texts, wavFile }),
  };
}

function describeLocalStop({ stderrTail }) {
  return `Chatterbox stopped before answering:\n${stderrTail.join('\n')}`;
}

function startServerWorker(voice, machine) {
  const worker = talkToWorker(
    spawnServerWorker({
      server: voice.server,
      machine,
      workerFile: CHATTERBOX_WORKER,
      sampleHash: voice.sampleHash,
    }),
    describeServerStop,
  );
  const ready = asServerError(worker.ready);
  return {
    ...worker,
    ready,
    async voice(texts, wavFile) {
      const { wavBase64, spokenSeconds } = await asServerError(
        worker.ask({ texts }),
      );
      writeFileSync(wavFile, Buffer.from(wavBase64, 'base64'));
      return { spokenSeconds };
    },
  };
}

function describeServerStop({ exitCode, stderrTail }) {
  return isConnectionFailure(exitCode)
    ? 'the connection to the voice server was lost'
    : `Chatterbox stopped on the voice server:\n${stderrTail.join('\n')}`;
}

async function asServerError(answer) {
  try {
    return await answer;
  } catch (error) {
    throw new VoiceServerError(error.message, { cause: error });
  }
}

function talkToWorker(child, describeStop) {
  const stderrTail = keepStderrTail(child);
  const exited = new Promise((resolve) => {
    child.on('close', resolve);
  });
  // A worker that has gone is reported by its missing answer, not by the write that found it gone.
  child.stdin.on('error', () => {});
  const answers = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  async function readAnswer() {
    const { value, done } = await answers.next();
    if (done) {
      throw new Error(describeStop({ exitCode: await exited, stderrTail }));
    }
    const answer = JSON.parse(value);
    if (answer.error) throw new Error(`Chatterbox failed: ${answer.error}`);
    return answer;
  }
  async function waitUntilReady() {
    const answer = await readAnswer();
    if (!answer.waiting) return { waitedSeconds: 0 };
    console.log(
      'Waiting for the voice server, which is voicing another narration',
    );
    const waitStartedAt = Date.now();
    await readAnswer();
    const waitedSeconds =
      (Date.now() - waitStartedAt) / MILLISECONDS_PER_SECOND;
    await readAnswer();
    return { waitedSeconds };
  }
  return {
    ready: waitUntilReady(),
    async ask(request) {
      child.stdin.write(`${JSON.stringify(request)}\n`);
      return readAnswer();
    },
    stop() {
      child.stdin.end();
    },
  };
}

function keepStderrTail(child) {
  const tail = [];
  const remember = (line) => {
    tail.push(line);
    if (tail.length > STDERR_LINES_KEPT) tail.shift();
  };
  child.on('error', (error) => remember(error.message));
  createInterface({ input: child.stderr }).on('line', remember);
  return tail;
}

function encodeMp3(wavFile, mp3File) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      wavFile,
      '-codec:a',
      'libmp3lame',
      '-qscale:a',
      MP3_QUALITY,
      mp3File,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
}

function hashFile(file) {
  return createHash('sha256')
    .update(readFileSync(file))
    .digest('hex')
    .slice(0, SAMPLE_HASH_LENGTH);
}
