// Voices each scene's narration in the configured voice, one clip per slide named by its words and voice, so a republish voices only words that changed.
// Usage, from ptah reel:
//   narration-audio.mjs <pr> --local             voice into dist/showcase/<pr>/deck/narration/, rendering muted where the voice cannot run
//   narration-audio.mjs <pr> <deck url base>     the same, reusing a clip the published deck already has, and failing if the voice cannot run

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { countWords, toPlainText } from './markdown-text.mjs';
import {
  NARRATION_FILE,
  readNarratedStoryboard,
  warnOfOrphanedEdits,
} from './narration.mjs';
import { manifestPath } from './showcase-manifest.mjs';
import { WORDS_SPOKEN_PER_SECOND } from './storyboard.mjs';
import { readMachine } from './voices/machine.mjs';
import { POLLY_VOICE } from './voices/polly-provider.mjs';
import { chooseVoice, findVoiceProvider } from './voices/voice-providers.mjs';
import { VoiceServerError } from './voices/voice-server.mjs';
import { loadProjectConfig } from '../config/project-config.mjs';

export const NARRATION_FOLDER = 'narration';

const CLIP_EXTENSION = '.mp3';
const CLIP_KEY_LENGTH = 16;
const MILLISECONDS_PER_SECOND = 1000;
const LOCAL_OPTION = '--local';
const DECK_FOLDER = 'deck';

const USAGE = `Usage, from ptah reel:
  narration-audio.mjs <pr> --local
  narration-audio.mjs <pr> <deck url base>`;

export function readSpokenText(scene) {
  return toPlainText(scene.narration ?? '');
}

export function computeClipKey(spokenText, voice = POLLY_VOICE) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        ...findVoiceProvider(voice.provider).identifyVoice(voice),
        spokenText,
      ]),
    )
    .digest('hex')
    .slice(0, CLIP_KEY_LENGTH);
}

export function describeClipPath(spokenText, voice = POLLY_VOICE) {
  return `${NARRATION_FOLDER}/${computeClipKey(spokenText, voice)}${CLIP_EXTENSION}`;
}

export function listNarratedScenes(storyboard, voice = POLLY_VOICE) {
  return storyboard.scenes
    .map((scene) => ({ sceneId: scene.id, spokenText: readSpokenText(scene) }))
    .filter(({ spokenText }) => spokenText !== '')
    .map((narratedScene) => ({
      ...narratedScene,
      clip: describeClipPath(narratedScene.spokenText, voice),
    }));
}

// Only a clip voiced from the scene's words as they are now, in one of the voices given, is linked, so an edited scene never plays its old words.
export function findVoicedClips(storyboard, deckDir, voices = [POLLY_VOICE]) {
  return Object.fromEntries(
    storyboard.scenes.flatMap((scene) => {
      const clip = findSceneClip(scene, deckDir, voices);
      return clip ? [[scene.id, clip]] : [];
    }),
  );
}

export function findNarratingVoice(
  storyboard,
  deckDir,
  voices = [POLLY_VOICE],
) {
  return (
    voices.find(
      (voice) =>
        Object.keys(findVoicedClips(storyboard, deckDir, [voice])).length > 0,
    ) ?? voices[0]
  );
}

function findSceneClip(scene, deckDir, voices) {
  const spokenText = readSpokenText(scene);
  if (spokenText === '') return null;
  return (
    voices
      .map((voice) => describeClipPath(spokenText, voice))
      .find((clip) => existsSync(join(deckDir, clip))) ?? null
  );
}

// A clip the published deck already has is fetched rather than voiced, so it costs nothing to voice.
export async function estimateSecondsToVoice({
  storyboard,
  deckDir,
  voice,
  deckUrlBase = null,
  fetchPublishedClip = fetchClip,
}) {
  let wordsToVoice = 0;
  for (const { clip, spokenText } of listNarratedScenes(storyboard, voice)) {
    if (existsSync(join(deckDir, clip))) continue;
    if (deckUrlBase && (await fetchPublishedClip(`${deckUrlBase}/${clip}`))) {
      continue;
    }
    wordsToVoice += countWords(spokenText);
  }
  return wordsToVoice / WORDS_SPOKEN_PER_SECOND;
}

// Each published clip is downloaded once, though both the estimate and the voicing ask for it.
function rememberPublishedClips(fetchPublishedClip) {
  const fetchedClips = new Map();
  return (url) => {
    if (!fetchedClips.has(url)) fetchedClips.set(url, fetchPublishedClip(url));
    return fetchedClips.get(url);
  };
}

// Voices in the voice ptah.config names, or the one auto picks, and says which and why.
export async function voiceNarrationAsConfigured(request) {
  try {
    return await voiceInChosenPlace(request);
  } catch (error) {
    if (!(error instanceof VoiceServerError)) throw error;
    console.warn(
      `warning: ${error.message}. The clips it finished are kept, and the rest are voiced without it.`,
    );
    return voiceInChosenPlace({ ...request, serverFailure: error.message });
  }
}

async function voiceInChosenPlace({
  storyboard,
  deckDir,
  deckUrlBase = null,
  narration,
  isSilenceAllowed,
  machine = readMachine(),
  fetchPublishedClip = fetchClip,
  serverFailure = null,
}) {
  const fetchOnce = rememberPublishedClips(fetchPublishedClip);
  const choice = await chooseVoice({
    narration,
    machine,
    serverFailure,
    countSecondsToVoice: (voice) =>
      estimateSecondsToVoice({
        storyboard,
        deckDir,
        voice,
        deckUrlBase,
        fetchPublishedClip: fetchOnce,
      }),
  });
  const outcome = await voiceNarration({
    storyboard,
    deckDir,
    deckUrlBase,
    voice: choice.voice,
    machine,
    isSilenceAllowed,
    fetchPublishedClip: fetchOnce,
    synthesize: choice.canVoice ? null : refuseVoicing(choice.reason),
  });
  return {
    ...outcome,
    choiceReason: choice.reason,
    isChosenByAuto: choice.isAutomatic ?? false,
    serverRefusal: choice.serverRefusal ?? null,
    isChoiceRefused: !choice.canVoice,
  };
}

function refuseVoicing(reason) {
  return async () => {
    throw new Error(reason);
  };
}

// synthesize and fetchPublishedClip may be passed in, so a spec can stand in for the voice and the bucket.
export async function voiceNarration({
  storyboard,
  deckDir,
  deckUrlBase = null,
  synthesize = null,
  fetchPublishedClip = fetchClip,
  voice = POLLY_VOICE,
  machine = readMachine(),
  isSilenceAllowed = false,
}) {
  const provider = findVoiceProvider(voice.provider);
  const voicer = synthesize
    ? { synthesize, close() {} }
    : provider.openVoicer(voice, machine);
  try {
    return await voiceEachScene({
      storyboard,
      deckDir,
      deckUrlBase,
      voicer,
      provider,
      fetchPublishedClip,
      voice,
      isSilenceAllowed,
    });
  } finally {
    voicer.close();
  }
}

async function voiceEachScene({
  storyboard,
  deckDir,
  deckUrlBase,
  voicer,
  provider,
  fetchPublishedClip,
  voice,
  isSilenceAllowed,
}) {
  const narratedScenes = listNarratedScenes(storyboard, voice);
  mkdirSync(join(deckDir, NARRATION_FOLDER), { recursive: true });
  const outcome = {
    voice,
    voiced: [],
    reusedHere: [],
    reusedFromBucket: [],
    unvoiced: [],
    characters: 0,
    spokenSeconds: 0,
    computeSeconds: 0,
  };
  for (const narratedScene of narratedScenes) {
    const clipFile = join(deckDir, narratedScene.clip);
    if (existsSync(clipFile)) {
      outcome.reusedHere.push(narratedScene.sceneId);
      continue;
    }
    const publishedClip = deckUrlBase
      ? await fetchPublishedClip(`${deckUrlBase}/${narratedScene.clip}`)
      : null;
    if (publishedClip) {
      writeFileSync(clipFile, publishedClip);
      outcome.reusedFromBucket.push(narratedScene.sceneId);
      continue;
    }
    if (outcome.unvoiced.length > 0) {
      outcome.unvoiced.push(narratedScene.sceneId);
      continue;
    }
    const startedAt = Date.now();
    let voicing;
    try {
      voicing = await voicer.synthesize({
        spokenText: narratedScene.spokenText,
        voice,
        outputFile: clipFile,
      });
    } catch (error) {
      const isServerLost = error instanceof VoiceServerError;
      if (!isSilenceAllowed || isServerLost) throw error;
      console.warn(
        `warning: ${provider.title} could not voice ${narratedScene.sceneId}, so it and any line after it stay silent: ${error.message}`,
      );
      outcome.unvoiced.push(narratedScene.sceneId);
      continue;
    }
    outcome.voiced.push(narratedScene.sceneId);
    outcome.characters += [...narratedScene.spokenText].length;
    outcome.spokenSeconds += voicing?.spokenSeconds ?? 0;
    outcome.computeSeconds +=
      (Date.now() - startedAt) / MILLISECONDS_PER_SECOND -
      (voicing?.waitedSeconds ?? 0);
  }
  removeUnusedClips(deckDir, narratedScenes);
  return outcome;
}

export function describeVoicing(outcome) {
  const provider = findVoiceProvider(outcome.voice.provider);
  const reusedCount =
    outcome.reusedHere.length + outcome.reusedFromBucket.length;
  const lines = [
    `Voice: ${provider.describeVoice(outcome.voice)}.`,
    ...describeChoice(outcome),
    `Clips: ${outcome.voiced.length} voiced, ${reusedCount} reused (${outcome.reusedHere.length} already here, ${outcome.reusedFromBucket.length} from the published deck).`,
    provider.describeCost(outcome),
  ];
  if (outcome.voiced.length > 0) {
    lines.push(`Voiced: ${outcome.voiced.join(', ')}.`);
  }
  if (outcome.unvoiced.length > 0) {
    lines.push(`Left muted: ${outcome.unvoiced.join(', ')}.`);
  }
  return lines.join('\n');
}

function describeChoice(outcome) {
  const serverLines = outcome.serverRefusal
    ? [`Voice server not used: ${outcome.serverRefusal}.`]
    : [];
  return [...serverLines, ...describeChoiceReason(outcome)];
}

function describeChoiceReason(outcome) {
  if (!outcome.choiceReason) return [];
  if (!outcome.isChoiceRefused) {
    return [`Chosen by auto: ${outcome.choiceReason}.`];
  }
  return [
    outcome.isChosenByAuto
      ? `Auto chose no voice: ${outcome.choiceReason}.`
      : `Nothing voiced: ${outcome.choiceReason}.`,
  ];
}

function removeUnusedClips(deckDir, narratedScenes) {
  const narrationDir = join(deckDir, NARRATION_FOLDER);
  const clipsInUse = new Set(
    narratedScenes.map(({ clip }) => clip.split('/').at(-1)),
  );
  for (const file of readdirSync(narrationDir)) {
    if (!clipsInUse.has(file)) rmSync(join(narrationDir, file));
  }
}

async function fetchClip(url) {
  try {
    const response = await fetch(url);
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export function parseArguments(commandLine) {
  const [pullRequestArgument, target, ...rest] = commandLine;
  const pullRequest = Number(pullRequestArgument);
  if (
    !Number.isInteger(pullRequest) ||
    pullRequest < 1 ||
    !target ||
    rest.length > 0
  ) {
    throw new Error(USAGE);
  }
  const isLocal = target === LOCAL_OPTION;
  return { pullRequest, isLocal, deckUrlBase: isLocal ? null : target };
}

function describeNarrationPaths(pullRequest) {
  const showcaseDir = dirname(manifestPath(pullRequest));
  return {
    storyboard: join(showcaseDir, 'storyboard.json'),
    narration: join(showcaseDir, NARRATION_FILE),
    deckDir: join(showcaseDir, DECK_FOLDER),
  };
}

async function main() {
  const { pullRequest, isLocal, deckUrlBase } = parseArguments(
    process.argv.slice(2),
  );
  const paths = describeNarrationPaths(pullRequest);
  if (!existsSync(paths.storyboard)) {
    throw new Error(
      `there is no ${paths.storyboard}. Run ptah present ${pullRequest} first.`,
    );
  }
  console.log(`Voicing the narration of PR #${pullRequest}`);
  const { narration } = await loadProjectConfig();
  const outcome = await voiceNarrationAsConfigured({
    storyboard: warnOfOrphanedEdits(readNarratedStoryboard(paths)),
    deckDir: paths.deckDir,
    deckUrlBase,
    narration,
    isSilenceAllowed: isLocal,
  });
  console.log(describeVoicing(outcome));
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`narration-audio: ${error.message}`);
    process.exit(1);
  });
}
