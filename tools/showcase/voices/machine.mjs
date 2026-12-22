// What a voice provider needs to know about the machine it would run on, read once so a spec can stand in for it.

import { existsSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { join } from 'node:path';

export const PROVIDER_OVERRIDE_VARIABLE = 'PTAH_NARRATION_PROVIDER';
export const VOICE_SAMPLE_VARIABLE = 'PTAH_VOICE_SAMPLE';
export const VOICE_FOLDER = 'voice';
export const DEFAULT_SAMPLE_FILE = 'sample.wav';

export function readMachine(env = process.env) {
  return {
    env,
    freeMemoryBytes: freemem(),
    dataDir: resolvePtahDataDir(env),
  };
}

// Per-machine data follows the XDG convention, so it stays out of every project and its config.
export function resolvePtahDataDir(env = process.env) {
  const dataHome = env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  return join(dataHome, 'ptah');
}

export function describeDefaultSamplePath(machine) {
  return join(machine.dataDir, VOICE_FOLDER, DEFAULT_SAMPLE_FILE);
}

export function findVoiceSample(machine) {
  const namedSample = machine.env[VOICE_SAMPLE_VARIABLE];
  if (namedSample) {
    if (!existsSync(namedSample)) {
      throw new Error(
        `${VOICE_SAMPLE_VARIABLE} names ${namedSample}, which does not exist`,
      );
    }
    return { file: namedSample, source: VOICE_SAMPLE_VARIABLE };
  }
  const defaultSample = describeDefaultSamplePath(machine);
  return existsSync(defaultSample)
    ? { file: defaultSample, source: 'the default place' }
    : null;
}

export function formatGigabytes(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

const SECONDS_PER_MINUTE = 60;

export function formatSeconds(seconds) {
  const roundedSeconds = Math.round(seconds);
  const minutes = Math.floor(roundedSeconds / SECONDS_PER_MINUTE);
  const remainder = roundedSeconds % SECONDS_PER_MINUTE;
  return minutes > 0 ? `${minutes} min ${remainder} s` : `${remainder} s`;
}
