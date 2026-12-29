// Speaks a finished recording's captions in its own video, each from the moment its step shows, holding the step until its line is said, as ptah demo does.
// A recording that cannot be voiced whole is left silent, with a warning, and never fails its capture.
// Usage, from ptah walkthrough and ptah terminal:
//   spoken-recording.mjs walkthrough|terminal <recording folder> <folder its voiced clips are kept in>

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readClipCaptions } from './clip-captions.mjs';
import { describeSpokenCaption } from './demo.mjs';
import { holdForSpokenCaptions } from './demo-plan.mjs';
import {
  describeVoicing,
  findVoicedClips,
  voiceNarrationAsConfigured,
} from './narration-audio.mjs';
import {
  buildHeldVideoArguments,
  buildSoundtrackArguments,
} from './reel-filters.mjs';
import { roundUpToTenth } from './reel-plan.mjs';
import {
  SPOKEN_CAPTIONS_FILE,
  describeSpokenLines,
  retimeCaptionsVtt,
  retimeChapters,
} from './spoken-captions.mjs';
import { SESSION_FILES, formatSeconds } from './terminal-session.mjs';
import {
  measureMediaSeconds,
  readJson,
  runFfmpeg,
  writeJson,
} from './video-assembly.mjs';
import { PROVIDER_OVERRIDE_VARIABLE, readMachine } from './voices/machine.mjs';
import { findVoiceProvider, isVoiceChosen } from './voices/voice-providers.mjs';
import {
  RECORDING_FILES,
  findFinalVideo,
  readRecordingJson,
} from '../walkthrough/recording-folder.mjs';
import { loadProjectConfig } from '../config/project-config.mjs';

const HELD_VIDEO_FILE = 'held-for-speech.mp4';
const SPOKEN_VIDEO_FILE = 'spoken.mp4';
const VIDEO_START = { startsAt: 0 };

const RECORDING_KINDS = {
  walkthrough: {
    findVideo: (folder) =>
      findFinalVideo(
        folder,
        readRecordingJson(folder, RECORDING_FILES.walkthrough).name,
      ),
    retimeCompanions: retimeWalkthroughFiles,
    readSessionLength: () => ({}),
    howToAddLines: "Add caption steps to the walkthrough's script",
  },
  terminal: {
    findVideo: (folder) => join(folder, SESSION_FILES.mp4),
    retimeCompanions: () => {},
    readSessionLength: (folder) => ({
      recordedSeconds: readJson(join(folder, SESSION_FILES.data)).seconds,
    }),
    howToAddLines:
      "Add say steps to the typed session or, for any other command, give say, wait and timelapse lines in the plan item's details.steps or in a file with --steps",
  },
};

const USAGE = `Usage, from ptah walkthrough and ptah terminal:
  spoken-recording.mjs walkthrough|terminal <recording folder> <clips folder>`;

// Resolves to what was spoken where, or to null when the video stays silent.
export async function speakRecording({
  kindName,
  folder,
  clipsDir,
  narration,
  machine = readMachine(),
  voiceLines = voiceNarrationAsConfigured,
}) {
  const kind = RECORDING_KINDS[kindName];
  const video = kind.findVideo(folder);
  const captions = readClipCaptions(video);
  if (captions.length === 0) {
    warnOfSilence(`it has no lines to speak. ${kind.howToAddLines}`);
    return null;
  }
  if (!isVoiceChosen(narration, machine)) {
    warnOfUnspokenCaptions(
      `no voice is named, and the default one costs money. Set narration.provider in ptah.config, or ${PROVIDER_OVERRIDE_VARIABLE} for one run`,
    );
    return null;
  }
  const voicing = await voiceCaptions({
    captions,
    clipsDir,
    narration,
    machine,
    voiceLines,
  });
  if (!voicing) return null;
  const silentSeconds = measureMediaSeconds(video);
  const timing = holdForSpokenCaptions(voicing.voicedCaptions, silentSeconds);
  const playedSeconds = countPlayedSeconds(silentSeconds, timing.holds);
  renderSpokenVideo({ folder, video, silentSeconds, playedSeconds, timing });
  retimeCaptions(folder, timing.holds);
  kind.retimeCompanions(folder, timing.holds, playedSeconds);
  const spoken = {
    voice: voicing.voiceName,
    ...kind.readSessionLength(folder),
    silentSeconds,
    playedSeconds,
    holds: timing.holds,
    lines: describeSpokenLines(captions, timing),
  };
  writeJson(join(folder, SPOKEN_CAPTIONS_FILE), spoken);
  reportSpoken(spoken, timing);
  return spoken;
}

function countPlayedSeconds(silentSeconds, holds) {
  const heldSeconds = holds.reduce((sum, hold) => sum + hold.seconds, 0);
  return roundUpToTenth(silentSeconds + heldSeconds);
}

// All the lines or none: a video whose voice stops half way reads as broken.
async function voiceCaptions({
  captions,
  clipsDir,
  narration,
  machine,
  voiceLines,
}) {
  const spokenParts = {
    scenes: captions.map((caption, index) => ({
      id: nameCaption(index),
      narration: caption.text,
    })),
  };
  const outcome = await voiceLines({
    storyboard: spokenParts,
    deckDir: clipsDir,
    narration,
    machine,
    isSilenceAllowed: true,
  });
  console.log(describeVoicing(outcome));
  if (outcome.unvoiced.length > 0) {
    warnOfUnspokenCaptions(
      `${outcome.unvoiced.length} of its ${captions.length} captions could not be voiced`,
    );
    return null;
  }
  const clips = findVoicedClips(spokenParts, clipsDir, [outcome.voice]);
  return {
    voiceName: findVoiceProvider(outcome.voice.provider).nameVoice(
      outcome.voice,
    ),
    voicedCaptions: captions.map((caption, index) => {
      const file = join(clipsDir, clips[nameCaption(index)]);
      return {
        ...caption,
        voice: { file, seconds: measureMediaSeconds(file) },
      };
    }),
  };
}

function nameCaption(index) {
  return `caption-${index + 1}`;
}

// The silent video is replaced only once the spoken one is whole.
function renderSpokenVideo({
  folder,
  video,
  silentSeconds,
  playedSeconds,
  timing,
}) {
  const heldVideo = join(folder, HELD_VIDEO_FILE);
  const spokenVideo = join(folder, SPOKEN_VIDEO_FILE);
  try {
    runFfmpeg(
      buildHeldVideoArguments({
        video,
        recordedSeconds: silentSeconds,
        seconds: playedSeconds,
        holds: timing.holds,
        output: heldVideo,
      }),
    );
    runFfmpeg(
      buildSoundtrackArguments({
        video: heldVideo,
        placements: timing.spokenCaptions,
        output: spokenVideo,
      }),
    );
    renameSync(spokenVideo, video);
  } finally {
    rmSync(heldVideo, { force: true });
    rmSync(spokenVideo, { force: true });
  }
}

function retimeCaptions(folder, holds) {
  const captionsFile = join(folder, RECORDING_FILES.captions);
  writeFileSync(
    captionsFile,
    retimeCaptionsVtt(readFileSync(captionsFile, 'utf8'), holds),
  );
}

function retimeWalkthroughFiles(folder, holds, playedSeconds) {
  const chaptersFile = join(folder, RECORDING_FILES.chapters);
  writeJson(chaptersFile, retimeChapters(readJson(chaptersFile), holds));
  const summaryFile = join(folder, RECORDING_FILES.walkthrough);
  writeJson(summaryFile, {
    ...readJson(summaryFile),
    durationSeconds: playedSeconds,
  });
}

function reportSpoken(
  { recordedSeconds, silentSeconds, playedSeconds, lines },
  timing,
) {
  const lengths = [
    ...(recordedSeconds === undefined
      ? []
      : [`${formatSeconds(recordedSeconds)} recorded`]),
    `${formatSeconds(silentSeconds)} of silent video`,
    `${formatSeconds(playedSeconds)} with the steps held for them`,
  ];
  console.log(
    `  ${lines.length} captions spoken, each as its step shows: ${lengths.join(', ')}.`,
  );
  for (const spokenCaption of timing.spokenCaptions) {
    console.log(describeSpokenCaption(VIDEO_START, spokenCaption));
  }
}

function warnOfUnspokenCaptions(reason) {
  warnOfSilence(
    `its captions are shown but not spoken: ${reason}. ptah voice check says what can speak here`,
  );
}

function warnOfSilence(reason) {
  console.warn(`warning: the video is silent: ${reason}.`);
}

async function main() {
  const [kindName, folder, clipsDir, ...rest] = process.argv.slice(2);
  if (!RECORDING_KINDS[kindName] || !folder || !clipsDir || rest.length > 0) {
    console.error(USAGE);
    process.exit(2);
  }
  try {
    const { narration } = await loadProjectConfig();
    await speakRecording({ kindName, folder, clipsDir, narration });
  } catch (error) {
    warnOfUnspokenCaptions(error.message);
  }
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) await main();
