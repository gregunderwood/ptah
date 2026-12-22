// Chatterbox Turbo: a free voice that runs on this machine, in its stock voice or one cloned from a sample.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { groupSentences } from '../markdown-text.mjs';
import { findVoiceSample, formatSeconds } from './machine.mjs';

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
    return `Chatterbox Turbo on this machine, ${voice.sample ? `cloned from ${basename(voice.sample)}` : 'in its stock voice'}`;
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
  openVoicer(voice, machine) {
    return openChatterboxVoicer(voice, describeChatterboxPaths(machine));
  },
  describeCost({ spokenSeconds, computeSeconds }) {
    return `Voiced on this machine: ${formatSeconds(spokenSeconds)} of speech in ${formatSeconds(computeSeconds)} of compute, costing nothing.`;
  },
};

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
function openChatterboxVoicer(voice, paths) {
  let worker = null;
  return {
    async synthesize({ spokenText, outputFile }) {
      worker ??= startWorker(voice, paths);
      await worker.ready;
      const wavFile = `${outputFile}.wav`;
      const answer = await worker.ask({
        texts: splitForChatterbox(spokenText),
        wavFile,
      });
      encodeMp3(wavFile, outputFile);
      rmSync(wavFile);
      return { spokenSeconds: answer.spokenSeconds };
    },
    close() {
      worker?.stop();
    },
  };
}

function startWorker(voice, paths) {
  const sampleArguments = voice.sample ? ['--sample', voice.sample] : [];
  const child = spawn(paths.python, [CHATTERBOX_WORKER, ...sampleArguments], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const stderrTail = keepStderrTail(child);
  const answers = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  async function readAnswer() {
    const { value, done } = await answers.next();
    if (done) {
      throw new Error(
        `Chatterbox stopped before answering:\n${stderrTail.join('\n')}`,
      );
    }
    const answer = JSON.parse(value);
    if (answer.error) throw new Error(`Chatterbox failed: ${answer.error}`);
    return answer;
  }
  return {
    ready: readAnswer(),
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
