// ptah voice: what the narration can be voiced with on this machine, and installing the free local voice.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  CHATTERBOX_PACKAGE,
  CHATTERBOX_PYTHON_VERSION,
  CHATTERBOX_SETUPTOOLS,
  CHATTERBOX_WORKER,
  chatterboxProvider,
  describeChatterboxPaths,
} from './chatterbox-provider.mjs';
import {
  PROVIDER_OVERRIDE_VARIABLE,
  VOICE_SAMPLE_VARIABLE,
  describeDefaultSamplePath,
  findVoiceSample,
  formatGigabytes,
  formatSeconds,
  readMachine,
} from './machine.mjs';
import {
  NO_VOICE_HOST,
  SERVER_FOLDER,
  findVoiceServer,
  forgetVoiceServer,
  rememberVoiceServer,
  requireHostName,
  setUpVoiceServer,
} from './voice-server.mjs';
import {
  AUTO_COMPUTE_SECONDS_AT_MOST,
  AUTO_PROVIDER,
  VOICE_PROVIDERS,
  judgeFreeProvider,
  listFreeProviders,
  readProviderChoice,
} from './voice-providers.mjs';
import { loadProjectConfig } from '../../config/project-config.mjs';

const USAGE = `Usage:
  ptah voice check                   which voices can run on this machine, its voice sample, and what auto picks
  ptah voice setup [--sample <wav>]  install Chatterbox Turbo on this machine, and keep a voice sample for it to clone
  ptah voice setup --host <ssh host> [--sample <wav>]
                                     install it on another machine with an NVIDIA card, and voice there from now on
  ptah voice setup --host ${NO_VOICE_HOST}       voice on this machine again`;

const PROVIDER_COLUMN_WIDTH = 12;
const PRICE_COLUMN_WIDTH = 6;
const READINESS_COLUMN_WIDTH = 11;
// A narration with something left to voice, so the check sees what auto weighs.
const SECONDS_OF_SPEECH_PROBED = 1;
const RECORD_SAMPLE_COMMAND =
  'timeout 30 pw-record --channels 1 --rate 48000 sample.wav';

const COMMANDS = {
  check: checkVoices,
  setup: setUpVoice,
};

async function checkVoices() {
  const machine = readMachine();
  console.log('Voices on this machine:');
  for (const provider of Object.values(VOICE_PROVIDERS)) {
    console.log(describeProviderRow(provider, machine));
  }
  console.log(describeSample(machine));
  const server = findVoiceServer(machine);
  const serverJudgement = server ? judgeServer(server, machine) : null;
  console.log(describeServer(server, serverJudgement));
  console.log(`Free memory: ${formatGigabytes(machine.freeMemoryBytes)}.`);
  console.log(await describeProjectChoice(machine));
  console.log(`Auto picks: ${describeAutoPick(machine, serverJudgement)}`);
}

function describeProviderRow(provider, machine) {
  const readiness = provider.checkReadiness(machine);
  return [
    `  ${provider.name.padEnd(PROVIDER_COLUMN_WIDTH)}`,
    (provider.isFree ? 'free' : 'paid').padEnd(PRICE_COLUMN_WIDTH),
    (readiness.isReady ? 'ready' : 'not ready').padEnd(READINESS_COLUMN_WIDTH),
    readiness.reason,
  ].join('');
}

function describeServer(server, serverJudgement) {
  if (!server) {
    return 'Voice server: none, so Chatterbox runs on this machine. Name one with ptah voice setup --host.';
  }
  const { reason, sshMessage } = serverJudgement;
  const sshLines = sshMessage ? `\n  ${sshMessage}` : '';
  return `Voice server: ${server.host}, from ${server.source}: ${reason}.${sshLines}`;
}

function judgeServer(server, machine) {
  const voice = chatterboxProvider.buildVoice({ machine });
  return chatterboxProvider.judgeServer(server, voice, machine);
}

function describeSample(machine) {
  const sample = findVoiceSample(machine);
  if (sample) return `Voice sample: ${sample.file}, from ${sample.source}.`;
  return `Voice sample: none, so Chatterbox speaks in its stock voice. Record 30 s with ${RECORD_SAMPLE_COMMAND}, then keep it with ptah voice setup --sample sample.wav, or name a file in ${VOICE_SAMPLE_VARIABLE}.`;
}

async function describeProjectChoice(machine) {
  let config;
  try {
    config = await loadProjectConfig();
  } catch (error) {
    return `This project's voice: unknown, since its config cannot be read: ${error.message}`;
  }
  const choice = readProviderChoice(config.narration, machine);
  return `This project's voice: ${choice.name}, from ${choice.source}.`;
}

function describeAutoPick(machine, serverJudgement) {
  if (serverJudgement?.canVoice) {
    return `${chatterboxProvider.title}, on the voice server.`;
  }
  const refusals = [];
  for (const provider of listFreeProviders()) {
    const judgement = judgeFreeProvider(
      provider,
      machine,
      SECONDS_OF_SPEECH_PROBED,
    );
    if (judgement.canVoice) {
      const longestSpeech =
        AUTO_COMPUTE_SECONDS_AT_MOST / provider.computeSecondsPerSpokenSecond;
      return `${provider.title}, for up to ${formatSeconds(longestSpeech)} of speech still to voice; past that, ${AUTO_PROVIDER} voices nothing.`;
    }
    refusals.push(`${provider.title} ${judgement.reason}`);
  }
  return `nothing, so a local render stays silent and a published one fails: ${refusals.join('; ')}. Set ${PROVIDER_OVERRIDE_VARIABLE}=polly to use the paid voice for one run.`;
}

function setUpVoice(options) {
  if (options.sample && !existsSync(options.sample)) {
    throw new Error(`there is no voice sample at ${options.sample}`);
  }
  const machine = readMachine();
  if (options.host === NO_VOICE_HOST) return voiceHereAgain(machine);
  if (options.host) return setUpServer(options, machine);
  return setUpChatterbox(options, machine);
}

function voiceHereAgain(machine) {
  const server = findVoiceServer({ ...machine, env: {} });
  forgetVoiceServer(machine);
  const serverForThisRun = findVoiceServer(machine);
  console.log(
    serverForThisRun
      ? `${serverForThisRun.source} still names ${serverForThisRun.host}: unset it to have Chatterbox run on this machine again.`
      : 'Chatterbox runs on this machine again.',
  );
  if (!server) return;
  console.log(
    `${server.host} still has Chatterbox and every voice sample copied there. To remove them:\n  ssh ${server.host} rm -rf ${SERVER_FOLDER}`,
  );
}

function setUpServer(options, machine) {
  requireHostName(options.host);
  if (options.sample) keepSample(options.sample, machine);
  setUpVoiceServer({
    host: options.host,
    machine,
    sample: readVoiceSample(machine),
    workerFile: CHATTERBOX_WORKER,
    listInstallCommands,
    describeInstall,
  });
  rememberVoiceServer(machine, options.host);
  console.log(
    `${options.host} is this machine's voice server. ptah voice check shows whether it is ready.`,
  );
}

function readVoiceSample(machine) {
  const { sample, sampleHash } = chatterboxProvider.buildVoice({ machine });
  return sample ? { file: sample, hash: sampleHash } : null;
}

function setUpChatterbox(options, machine) {
  const paths = describeChatterboxPaths(machine);
  console.log(`Installing Chatterbox Turbo in ${paths.environmentDir}`);
  for (const [command, ...commandArguments] of listInstallCommands({
    uv: 'uv',
    ...paths,
  })) {
    runShown(command, commandArguments);
  }
  console.log('Loading the model once, which downloads its weights');
  runShown(paths.python, [CHATTERBOX_WORKER, '--load-only']);
  writeFileSync(paths.readyFile, describeInstall());
  if (options.sample) keepSample(options.sample, machine);
  console.log(
    'Chatterbox Turbo is ready. ptah voice check shows what auto picks.',
  );
}

function listInstallCommands({ uv, environmentDir, python }) {
  return [
    [
      uv,
      'venv',
      '--allow-existing',
      '--python',
      CHATTERBOX_PYTHON_VERSION,
      environmentDir,
    ],
    [
      uv,
      'pip',
      'install',
      '--python',
      python,
      '--torch-backend',
      'auto',
      CHATTERBOX_PACKAGE,
      CHATTERBOX_SETUPTOOLS,
    ],
  ];
}

function describeInstall() {
  return `${JSON.stringify({ package: CHATTERBOX_PACKAGE, installedAt: new Date().toISOString() }, null, 2)}\n`;
}

function keepSample(sampleFile, machine) {
  const keptSample = describeDefaultSamplePath(machine);
  mkdirSync(dirname(keptSample), { recursive: true });
  if (resolve(sampleFile) !== keptSample) copyFileSync(sampleFile, keptSample);
  console.log(`Kept the voice sample at ${keptSample}.`);
}

function runShown(command, commandArguments) {
  console.log(`$ ${[command, ...commandArguments].join(' ')}`);
  execFileSync(command, commandArguments, { stdio: 'inherit' });
}

export function parseCommandLine(commandLine) {
  const [commandName, ...commandArguments] = commandLine;
  const command = COMMANDS[commandName];
  if (!command) throw new Error(USAGE);
  const { values } = parseArgs({
    args: commandArguments,
    options: { sample: { type: 'string' }, host: { type: 'string' } },
    allowPositionals: false,
  });
  const hasSetupOptions = Object.keys(values).length > 0;
  if (hasSetupOptions && commandName !== 'setup') throw new Error(USAGE);
  return { command, options: values };
}

async function main() {
  const { command, options } = parseCommandLine(process.argv.slice(2));
  await command(options);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`ptah voice: ${error.message}`);
    process.exit(1);
  });
}
