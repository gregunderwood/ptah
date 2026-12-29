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
import { SESSION_FILES } from './terminal-session.mjs';
import {
  measureMediaSeconds,
  readJson,
  runFfmpeg,
  writeJson,
} from './video-assembly.mjs';
import { findVoiceProvider } from './voices/voice-providers.mjs';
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
  },
  terminal: {
    findVideo: (folder) => join(folder, SESSION_FILES.mp4),
    retimeCompanions: () => {},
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
  voiceLines = voiceNarrationAsConfigured,
}) {
  const kind = RECORDING_KINDS[kindName];
  const video = kind.findVideo(folder);
  const captions = readClipCaptions(video);
  if (captions.length === 0) {
    console.log('  It has no captions, so its video is silent.');
    return null;
  }
  const voicing = await voiceCaptions({
    captions,
    clipsDir,
    narration,
    voiceLines,
  });
  if (!voicing) return null;
  const recordedSeconds = measureMediaSeconds(video);
  const timing = holdForSpokenCaptions(voicing.voicedCaptions, recordedSeconds);
  const playedSeconds = countPlayedSeconds(recordedSeconds, timing.holds);
  renderSpokenVideo({ folder, video, recordedSeconds, playedSeconds, timing });
  retimeCaptions(folder, timing.holds);
  kind.retimeCompanions(folder, timing.holds, playedSeconds);
  const spoken = {
    voice: voicing.voiceName,
    recordedSeconds,
    playedSeconds,
    holds: timing.holds,
    lines: describeSpokenLines(captions, timing),
  };
  writeJson(join(folder, SPOKEN_CAPTIONS_FILE), spoken);
  reportSpoken(spoken, timing);
  return spoken;
}

function countPlayedSeconds(recordedSeconds, holds) {
  const heldSeconds = holds.reduce((sum, hold) => sum + hold.seconds, 0);
  return roundUpToTenth(recordedSeconds + heldSeconds);
}

// All the lines or none: a video whose voice stops half way reads as broken.
async function voiceCaptions({ captions, clipsDir, narration, voiceLines }) {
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
    isSilenceAllowed: true,
  });
  console.log(describeVoicing(outcome));
  if (outcome.unvoiced.length > 0) {
    warnOfSilence(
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
  recordedSeconds,
  playedSeconds,
  timing,
}) {
  const heldVideo = join(folder, HELD_VIDEO_FILE);
  const spokenVideo = join(folder, SPOKEN_VIDEO_FILE);
  try {
    runFfmpeg(
      buildHeldVideoArguments({
        video,
        recordedSeconds,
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

function reportSpoken({ recordedSeconds, playedSeconds, lines }, timing) {
  console.log(
    `  ${lines.length} captions spoken, each as its step shows: ${recordedSeconds.toFixed(1)} s recorded, ${playedSeconds.toFixed(1)} s with the steps held for them.`,
  );
  for (const spokenCaption of timing.spokenCaptions) {
    console.log(describeSpokenCaption(VIDEO_START, spokenCaption));
  }
}

function warnOfSilence(reason) {
  console.warn(
    `warning: the video is silent, with its captions still shown: ${reason}. ptah voice check says what can speak here.`,
  );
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
    warnOfSilence(error.message);
  }
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) await main();
