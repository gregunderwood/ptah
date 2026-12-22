// Amazon Polly: a paid voice in the cloud, used only when narration.provider names it.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { groupSentences } from '../markdown-text.mjs';

// Ruth is a warm, conversational US neural voice, so a briefing sounds like a person walking someone through it.
export const POLLY_VOICE = {
  provider: 'polly',
  voiceId: 'Ruth',
  engine: 'neural',
};
export const POLLY_DOLLARS_PER_MILLION_CHARACTERS = 16;

const POLLY_OUTPUT_FORMAT = 'mp3';
// Polly bills and accepts at most 3000 characters of plain text a request.
const POLLY_CHARACTERS_PER_REQUEST_AT_MOST = 3000;
const CHARACTERS_PER_MILLION = 1_000_000;

export const pollyProvider = {
  name: 'polly',
  title: 'Amazon Polly',
  isFree: false,
  settingKeys: ['voiceId', 'engine', 'region'],
  buildVoice({ settings }) {
    return { ...POLLY_VOICE, ...settings };
  },
  // The clip key predates other providers, so Polly's clips keep the names they were published under.
  identifyVoice(voice) {
    return [voice.engine, voice.voiceId];
  },
  describeVoice(voice) {
    return `${voice.voiceId} (${voice.engine}), from Amazon Polly${voice.region ? ` in ${voice.region}` : ''}`;
  },
  nameVoice(voice) {
    return `Amazon Polly's ${voice.voiceId} voice`;
  },
  checkReadiness() {
    return isAwsCliInstalled()
      ? {
          isReady: true,
          reason:
            'the AWS CLI is installed; its sign-in is checked when it voices',
        }
      : { isReady: false, reason: 'the AWS CLI is not installed' };
  },
  openVoicer() {
    return { synthesize: synthesizeWithPolly, close() {} };
  },
  describeCost({ characters }) {
    return `Sent to Polly: ${characters} characters, costing $${priceVoicing(characters).toFixed(4)} at $${POLLY_DOLLARS_PER_MILLION_CHARACTERS} a million.`;
  },
};

export function priceVoicing(characters) {
  return (
    (characters * POLLY_DOLLARS_PER_MILLION_CHARACTERS) / CHARACTERS_PER_MILLION
  );
}

export function countPollyCharacters(spokenText) {
  return [...spokenText].length;
}

// Polly refuses a request over its limit, so long narration is voiced a few sentences at a time and the clips joined.
export function splitForPolly(spokenText) {
  return groupSentences(spokenText, POLLY_CHARACTERS_PER_REQUEST_AT_MOST);
}

export function synthesizeWithPolly({ spokenText, voice, outputFile }) {
  const requestClips = splitForPolly(spokenText).map((requestText, index) => {
    const requestFile = `${outputFile}.part-${index}`;
    execFileSync(
      'aws',
      [
        'polly',
        'synthesize-speech',
        '--region',
        voice.region,
        '--engine',
        voice.engine,
        '--voice-id',
        voice.voiceId,
        '--output-format',
        POLLY_OUTPUT_FORMAT,
        '--text',
        requestText,
        requestFile,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    return requestFile;
  });
  writeFileSync(
    outputFile,
    Buffer.concat(requestClips.map((file) => readFileSync(file))),
  );
  requestClips.forEach((file) => rmSync(file));
}

function isAwsCliInstalled() {
  return spawnSync('aws', ['--version'], { stdio: 'ignore' }).status === 0;
}
