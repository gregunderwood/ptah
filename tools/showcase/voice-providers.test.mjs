import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  computeClipKey,
  describeVoicing,
  findVoicedClips,
  voiceNarration,
  voiceNarrationAsConfigured,
} from './narration-audio.mjs';
import {
  describeChatterboxPaths,
  splitForChatterbox,
} from './voices/chatterbox-provider.mjs';
import { validateProjectConfig } from '../config/project-config.mjs';
import {
  PROVIDER_OVERRIDE_VARIABLE,
  VOICE_SAMPLE_VARIABLE,
} from './voices/machine.mjs';
import { POLLY_VOICE } from './voices/polly-provider.mjs';
import {
  VOICE_PROVIDERS,
  buildVoice,
  chooseVoice,
  listNarrationVoices,
} from './voices/voice-providers.mjs';

const GIGABYTE = 1024 ** 3;
const PLENTY_OF_MEMORY = 12 * GIGABYTE;
const TOO_LITTLE_MEMORY = 2 * GIGABYTE;
const SHORT_NARRATION_SECONDS = 30;
const LONG_NARRATION_SECONDS = 20 * 60;
const STAND_IN_NAME = 'stand-in';
const PUBLISHED_DECK = 'https://media.example/pr/301/deck';
const MINIMAL_CONFIG = {
  name: 'notes-app',
  evidenceKinds: ['terminal'],
  gate: { commands: ['npm test'] },
  media: { stackName: 'notes-pr-media', region: 'us-east-2', profile: 'media' },
};

const STORYBOARD = {
  scenes: [
    { id: 'problem', narration: 'The report cards jumped about.' },
    { id: 'change', narration: 'They now pack into columns.' },
  ],
};

function buildNarration(provider) {
  return {
    provider,
    polly: { ...POLLY_VOICE, region: 'us-east-2' },
  };
}

let workDir;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'voice-providers-'));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function buildMachine({
  freeMemoryBytes = PLENTY_OF_MEMORY,
  isChatterboxInstalled = true,
  env = {},
} = {}) {
  const machine = { env, freeMemoryBytes, dataDir: join(workDir, 'data') };
  if (isChatterboxInstalled) {
    const { readyFile } = describeChatterboxPaths(machine);
    mkdirSync(join(readyFile, '..'), { recursive: true });
    writeFileSync(readyFile, '{}');
  }
  return machine;
}

function writeSample(name, content) {
  const file = join(workDir, name);
  writeFileSync(file, content);
  return file;
}

function chooseFor(provider, machine, secondsToVoice) {
  return chooseVoice({
    narration: buildNarration(provider),
    machine,
    countSecondsToVoice: () => secondsToVoice,
  });
}

describe('Polly behind the provider interface', () => {
  it('is the voice when ptah.config names no provider, with the settings it gives', async () => {
    const choice = await chooseFor(
      'polly',
      buildMachine(),
      SHORT_NARRATION_SECONDS,
    );
    assert.deepEqual(choice.voice, {
      provider: 'polly',
      voiceId: 'Ruth',
      engine: 'neural',
      region: 'us-east-2',
    });
    assert.equal(choice.reason, null);
  });

  it('keeps the clip names Polly clips were published under', () => {
    const voice = buildVoice('polly', buildNarration('polly'), buildMachine());
    assert.equal(computeClipKey('Hello.', voice), '1331d865623ef969');
  });
});

describe('a new provider as one module', () => {
  const standIn = {
    name: STAND_IN_NAME,
    title: 'Stand-in Voice',
    isFree: false,
    settingKeys: ['timbre'],
    buildVoice: () => ({ provider: STAND_IN_NAME, timbre: 'bright' }),
    identifyVoice: (voice) => [STAND_IN_NAME, voice.timbre],
    describeVoice: (voice) => `a ${voice.timbre} stand-in`,
    nameVoice: () => 'the stand-in voice',
    checkReadiness: () => ({ isReady: true, reason: 'always' }),
    openVoicer: () => ({
      synthesize: async ({ spokenText, outputFile }) => {
        writeFileSync(outputFile, spokenText);
        return { spokenSeconds: 1 };
      },
      close() {},
    }),
    describeCost: ({ spokenSeconds }) =>
      `Stand-in: ${spokenSeconds} s, costing nothing.`,
  };

  beforeEach(() => {
    VOICE_PROVIDERS[STAND_IN_NAME] = standIn;
  });

  afterEach(() => {
    delete VOICE_PROVIDERS[STAND_IN_NAME];
  });

  it('takes its own settings in ptah.config, with no change to the config check', () => {
    const narration = {
      provider: STAND_IN_NAME,
      [STAND_IN_NAME]: { timbre: 'warm' },
    };
    assert.deepEqual(
      validateProjectConfig({ ...MINIMAL_CONFIG, narration }),
      [],
    );
    assert.deepEqual(
      validateProjectConfig({
        ...MINIMAL_CONFIG,
        narration: {
          provider: STAND_IN_NAME,
          [STAND_IN_NAME]: { pitch: 'low' },
        },
      }),
      [`narration.${STAND_IN_NAME} has a key it does not take: pitch`],
    );
  });

  it('voices, names its clips, links them and reports, with no caller naming it', async () => {
    const deckDir = join(workDir, 'deck');
    const machine = buildMachine();
    const narration = buildNarration(STAND_IN_NAME);
    const outcome = await voiceNarrationAsConfigured({
      storyboard: STORYBOARD,
      deckDir,
      narration,
      isSilenceAllowed: false,
      machine,
    });
    assert.deepEqual(outcome.voiced, ['problem', 'change']);
    const linked = findVoicedClips(
      STORYBOARD,
      deckDir,
      listNarrationVoices(narration, machine),
    );
    assert.deepEqual(Object.keys(linked), ['problem', 'change']);
    assert.notEqual(
      computeClipKey('Hello.', outcome.voice),
      computeClipKey('Hello.', POLLY_VOICE),
    );
    const report = describeVoicing(outcome);
    assert.match(report, /Voice: a bright stand-in\./);
    assert.match(report, /Stand-in: 2 s, costing nothing\./);
  });
});

describe('auto', () => {
  it('picks Chatterbox for a short narration on a machine with the memory for it, and says why', async () => {
    const choice = await chooseFor(
      'auto',
      buildMachine(),
      SHORT_NARRATION_SECONDS,
    );
    assert.equal(choice.voice.provider, 'chatterbox');
    assert.equal(choice.canVoice, true);
    assert.match(
      choice.reason,
      /^Chatterbox Turbo, because it is installed, 12\.0 GB of memory is free of the 6\.0 GB it needs, and 30 s of speech should take about 2 min 30 s to voice$/,
    );
  });

  it('voices nothing for a long narration, never picking Polly, and says why', async () => {
    const choice = await chooseFor(
      'auto',
      buildMachine(),
      LONG_NARRATION_SECONDS,
    );
    assert.equal(choice.canVoice, false);
    assert.notEqual(choice.voice.provider, 'polly');
    assert.match(
      choice.reason,
      /auto never picks a paid one: Chatterbox Turbo is too slow for this narration: 20 min 0 s of speech should take about 100 min 0 s to voice, over the 20 min 0 s auto allows/,
    );
  });

  it('voices nothing on a machine short of memory, and says why', async () => {
    const choice = await chooseFor(
      'auto',
      buildMachine({ freeMemoryBytes: TOO_LITTLE_MEMORY }),
      SHORT_NARRATION_SECONDS,
    );
    assert.equal(choice.canVoice, false);
    assert.match(
      choice.reason,
      /Chatterbox Turbo needs 6\.0 GB of free memory and this machine has 2\.0 GB/,
    );
  });

  it('voices nothing where Chatterbox is not installed, and says how to install it', async () => {
    const choice = await chooseFor(
      'auto',
      buildMachine({ isChatterboxInstalled: false }),
      SHORT_NARRATION_SECONDS,
    );
    assert.equal(choice.canVoice, false);
    assert.match(
      choice.reason,
      /not installed on this machine: run ptah voice setup/,
    );
  });

  it('keeps clips already voiced, whatever the machine can spare', async () => {
    const choice = await chooseFor(
      'auto',
      buildMachine({ freeMemoryBytes: TOO_LITTLE_MEMORY }),
      0,
    );
    assert.equal(choice.canVoice, true);
    assert.match(choice.reason, /its clips are all voiced already/);
  });

  it('renders silent locally when no free voice can run, and fails a published render', async (context) => {
    context.mock.method(console, 'warn', () => undefined);
    const machine = buildMachine({ isChatterboxInstalled: false });
    const narration = buildNarration('auto');
    const local = await voiceNarrationAsConfigured({
      storyboard: STORYBOARD,
      deckDir: join(workDir, 'local'),
      narration,
      isSilenceAllowed: true,
      machine,
    });
    assert.deepEqual(local.unvoiced, ['problem', 'change']);
    assert.match(
      describeVoicing(local),
      /Auto chose no voice: no free voice can run here/,
    );
    await assert.rejects(
      voiceNarrationAsConfigured({
        storyboard: STORYBOARD,
        deckDir: join(workDir, 'published'),
        narration,
        isSilenceAllowed: false,
        machine,
      }),
      /no free voice can run here, and auto never picks a paid one/,
    );
  });

  it('counts a clip the published deck already has as voiced, and downloads it once', async () => {
    const machine = buildMachine({ freeMemoryBytes: TOO_LITTLE_MEMORY });
    const fetchedUrls = [];
    const outcome = await voiceNarrationAsConfigured({
      storyboard: STORYBOARD,
      deckDir: join(workDir, 'fresh-checkout'),
      deckUrlBase: PUBLISHED_DECK,
      narration: buildNarration('auto'),
      isSilenceAllowed: false,
      machine,
      fetchPublishedClip: async (url) => {
        fetchedUrls.push(url);
        return Buffer.from('published clip');
      },
    });
    assert.deepEqual(outcome.reusedFromBucket, ['problem', 'change']);
    assert.equal(fetchedUrls.length, 2);
    assert.match(
      describeVoicing(outcome),
      /Chosen by auto: Chatterbox Turbo, because its clips are all voiced already/,
    );
  });

  it('gives way to a provider this machine names for one run', async () => {
    const machine = buildMachine({
      env: { [PROVIDER_OVERRIDE_VARIABLE]: 'polly' },
    });
    const choice = await chooseFor('auto', machine, SHORT_NARRATION_SECONDS);
    assert.equal(choice.voice.provider, 'polly');
  });

  it('refuses a provider this machine names that does not exist', async () => {
    const machine = buildMachine({
      env: { [PROVIDER_OVERRIDE_VARIABLE]: 'elevenlabs' },
    });
    await assert.rejects(
      chooseFor('auto', machine, SHORT_NARRATION_SECONDS),
      /PTAH_NARRATION_PROVIDER is elevenlabs; choose one of polly, chatterbox, auto/,
    );
  });
});

describe('the text Chatterbox is sent', () => {
  it('has plain characters in place of subscripts, which it garbles', () => {
    assert.deepEqual(
      splitForChatterbox('Water is H₂O, and the area is 4 m².'),
      ['Water is H2O, and the area is 4 m2.'],
    );
  });

  it('spells out other compatibility characters too, such as an ellipsis and a trademark sign', () => {
    assert.deepEqual(splitForChatterbox('Wait… it is a Widget™.'), [
      'Wait... it is a WidgetTM.',
    ]);
  });

  it('names its clips by that form, so a clip voiced before it is voiced again', () => {
    const voice = buildVoice(
      'chatterbox',
      buildNarration('chatterbox'),
      buildMachine(),
    );
    const keyBeforePlainCharacters = '92e28e641ad1fbe0';
    assert.equal(computeClipKey('Hello.', voice), 'f494c3e6b7a3910e');
    assert.notEqual(computeClipKey('Hello.', voice), keyBeforePlainCharacters);
  });
});

describe('the clip key', () => {
  it('changes with the provider, and with the voice sample Chatterbox clones', () => {
    const words = 'The cards now pack into columns.';
    const narration = buildNarration('chatterbox');
    const stock = buildVoice('chatterbox', narration, buildMachine());
    const cloned = buildVoice(
      'chatterbox',
      narration,
      buildMachine({
        env: { [VOICE_SAMPLE_VARIABLE]: writeSample('ada.wav', 'ada') },
      }),
    );
    const otherClone = buildVoice(
      'chatterbox',
      narration,
      buildMachine({
        env: { [VOICE_SAMPLE_VARIABLE]: writeSample('grace.wav', 'grace') },
      }),
    );
    const keys = [POLLY_VOICE, stock, cloned, otherClone].map((voice) =>
      computeClipKey(words, voice),
    );
    assert.equal(new Set(keys).size, keys.length);
  });

  it('refuses a voice sample this machine names that does not exist', () => {
    const machine = buildMachine({
      env: { [VOICE_SAMPLE_VARIABLE]: join(workDir, 'missing.wav') },
    });
    assert.throws(
      () => buildVoice('chatterbox', buildNarration('chatterbox'), machine),
      /PTAH_VOICE_SAMPLE names .*missing\.wav, which does not exist/,
    );
  });
});

describe('linking clips under auto', () => {
  it('links a clip in any free voice, so a deck voiced by auto plays its clips', async () => {
    const deckDir = join(workDir, 'deck');
    const machine = buildMachine();
    const narration = buildNarration('auto');
    const [chatterboxVoice] = listNarrationVoices(narration, machine);
    await voiceNarration({
      storyboard: STORYBOARD,
      deckDir,
      voice: chatterboxVoice,
      machine,
      synthesize: async ({ outputFile }) => writeFileSync(outputFile, 'clip'),
    });
    assert.deepEqual(
      Object.keys(
        findVoicedClips(
          STORYBOARD,
          deckDir,
          listNarrationVoices(narration, machine),
        ),
      ),
      ['problem', 'change'],
    );
  });
});
