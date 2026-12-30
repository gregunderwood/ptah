// Turns a recorded lesson into its video: each line is voiced, its words are timed, and the pictures are made to fit it.
// Usage, from ptah lesson:
//   render-lesson.mjs <recording folder> <folder its voiced lines are kept in>

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  describeVoicing,
  findVoicedClips,
  voiceNarrationAsConfigured,
} from '../showcase/narration-audio.mjs';
import {
  buildPosterArguments,
  buildSoundtrackArguments,
} from '../showcase/reel-filters.mjs';
import {
  measureMediaSeconds,
  readJson,
  runFfmpeg,
  writeJson,
} from '../showcase/video-assembly.mjs';
import { FRAMES_PER_SECOND } from '../showcase/video-encoding.mjs';
import { formatVttTimestamp } from '../showcase/walkthrough-timeline.mjs';
import {
  PROVIDER_OVERRIDE_VARIABLE,
  readMachine,
} from '../showcase/voices/machine.mjs';
import {
  findVoiceProvider,
  isVoiceChosen,
} from '../showcase/voices/voice-providers.mjs';
import { loadProjectConfig } from '../config/project-config.mjs';
import { paintLesson, shootCards } from './frame-painter.mjs';
import { listControlsUsed } from './control-names.mjs';
import { LESSON_FILES } from './lesson-files.mjs';
import { LESSON_PARTS, LESSON_SECONDS_AT_MOST } from './lesson-script.mjs';
import { NOTHING_SHOWN, composeLine } from './lesson-timeline.mjs';
import { findWordTimes, readClipSamples } from './word-times.mjs';

const SILENT_VIDEO_FILE = 'silent.mp4';
const MILLISECONDS_PER_SECOND = 1000;
const VIDEO_KEY_LENGTH = 16;

const PART_TITLES = {
  [LESSON_PARTS.outcome]: 'What you will learn',
  [LESSON_PARTS.words]: 'Words to know',
  [LESSON_PARTS.overview]: 'The steps',
  [LESSON_PARTS.notice]: 'Before you start',
  [LESSON_PARTS.trouble]: 'If something goes wrong',
  [LESSON_PARTS.recap]: 'Recap',
};

const USAGE = `Usage, from ptah lesson:
  render-lesson.mjs <recording folder> <folder its voiced lines are kept in>`;

export async function renderLesson({
  folder,
  clipsDir,
  narration,
  machine = readMachine(),
  voiceLines = voiceNarrationAsConfigured,
}) {
  const recording = readJson(join(folder, LESSON_FILES.recording));
  requireChosenVoice(narration, machine);
  const voicing = await voiceLessonLines({
    lines: recording.lines,
    clipsDir,
    narration,
    machine,
    voiceLines,
  });
  const composedLines = composeLines(recording.lines, voicing.clipFiles);
  const durationSeconds = countSeconds(composedLines);
  requireShortEnough(durationSeconds);
  await renderVideo({ folder, name: recording.name, composedLines });
  const result = {
    videoKey: describeVideo(join(folder, `${recording.name}.mp4`)),
    name: recording.name,
    title: recording.title,
    steps: recording.steps,
    words: recording.words,
    notYet: recording.notYet,
    voice: voicing.voiceName,
    durationSeconds,
    chapters: listChapters(recording, composedLines),
    lines: composedLines.map(describeSpokenLine),
  };
  writeJson(join(folder, LESSON_FILES.result), result);
  writeJson(join(folder, LESSON_FILES.chapters), result.chapters);
  writeFileSync(
    join(folder, LESSON_FILES.captions),
    renderLessonCaptions(composedLines),
  );
  return result;
}

// Names the finished video itself, so an answer about an older one is never taken for this one's.
function describeVideo(videoFile) {
  return createHash('sha256')
    .update(readFileSync(videoFile))
    .digest('hex')
    .slice(0, VIDEO_KEY_LENGTH);
}

function requireChosenVoice(narration, machine) {
  if (isVoiceChosen(narration, machine)) return;
  throw new Error(
    `a lesson is spoken, and no voice is named here. Set narration.provider in ptah.config, or ${PROVIDER_OVERRIDE_VARIABLE} for one run; ptah voice check says what can speak on this machine`,
  );
}

async function voiceLessonLines({
  lines,
  clipsDir,
  narration,
  machine,
  voiceLines,
}) {
  const spokenLines = {
    scenes: lines.map(({ id, say }) => ({ id, narration: say })),
  };
  const outcome = await voiceLines({
    storyboard: spokenLines,
    deckDir: clipsDir,
    narration,
    machine,
    isSilenceAllowed: false,
  });
  console.log(describeVoicing(outcome));
  const clips = findVoicedClips(spokenLines, clipsDir, [outcome.voice]);
  return {
    voiceName: findVoiceProvider(outcome.voice.provider).nameVoice(
      outcome.voice,
    ),
    clipFiles: Object.fromEntries(
      Object.entries(clips).map(([lineId, clip]) => [
        lineId,
        join(clipsDir, clip),
      ]),
    ),
  };
}

// Each line opens where the one before it left the picture, so the camera and the pointer never jump back.
export function composeLines(lines, clipFiles) {
  const composedLines = [];
  let opening = NOTHING_SHOWN;
  let startFrame = 0;
  for (const line of lines) {
    const clipFile = clipFiles[line.id];
    const composed = composeLine(
      line,
      {
        clipSeconds: measureMediaSeconds(clipFile),
        wordTimes: findWordTimes(line.say, readClipSamples(clipFile)),
      },
      opening,
    );
    composedLines.push({ line, composed, clipFile, startFrame });
    opening = composed.closing;
    startFrame += composed.frames;
  }
  return composedLines;
}

function countSeconds(composedLines) {
  const { startFrame, composed } = composedLines.at(-1);
  return (startFrame + composed.frames) / FRAMES_PER_SECOND;
}

function requireShortEnough(durationSeconds) {
  if (durationSeconds <= LESSON_SECONDS_AT_MOST) return;
  throw new Error(
    `the lesson runs ${Math.ceil(durationSeconds)} s, over the ${LESSON_SECONDS_AT_MOST} s it may take; cut a line or say less in one`,
  );
}

async function renderVideo({ folder, name, composedLines }) {
  const cardsFolder = join(folder, LESSON_FILES.cards);
  rmSync(cardsFolder, { recursive: true, force: true });
  mkdirSync(cardsFolder, { recursive: true });
  await shootCards(
    composedLines.map(({ line }) => line),
    cardsFolder,
  );
  const silentVideo = join(folder, SILENT_VIDEO_FILE);
  const output = join(folder, `${name}.mp4`);
  try {
    await paintLesson({ composedLines, folder, output: silentVideo });
    runFfmpeg(
      buildSoundtrackArguments({
        video: silentVideo,
        placements: composedLines.map(({ composed, clipFile, startFrame }) => ({
          file: clipFile,
          startsAt: startFrame / FRAMES_PER_SECOND + composed.speaksFrom,
        })),
        output,
      }),
    );
  } finally {
    rmSync(silentVideo, { force: true });
  }
  runFfmpeg(
    buildPosterArguments({
      video: output,
      atSeconds: 0,
      output: join(folder, LESSON_FILES.poster),
    }),
  );
}

function describeSpokenLine({ line, composed, startFrame }) {
  const startsAt = startFrame / FRAMES_PER_SECOND;
  return {
    id: line.id,
    stepNumber: line.stepNumber ?? null,
    say: line.say,
    startsAt,
    seconds: composed.frames / FRAMES_PER_SECOND,
    pressesAt: composed.presses.map((atSeconds) => startsAt + atSeconds),
    uses: listControlsUsed(line.actions),
  };
}

// One chapter for each part, and one for each step, so a button can start any of them.
export function listChapters({ steps }, composedLines) {
  const chapters = [];
  for (const { line, startFrame } of composedLines) {
    const isStep = line.part === LESSON_PARTS.step;
    const chapterKey = isStep ? `step-${line.stepNumber}` : line.part;
    if (chapters.at(-1)?.key === chapterKey) continue;
    chapters.push({
      key: chapterKey,
      title: isStep
        ? `${line.stepNumber}. ${steps[line.stepNumber - 1].title}`
        : PART_TITLES[line.part],
      seconds: startFrame / FRAMES_PER_SECOND,
    });
  }
  return chapters;
}

export function renderLessonCaptions(composedLines) {
  const cues = composedLines.flatMap(({ composed, startFrame }) => {
    const startsAt = startFrame / FRAMES_PER_SECOND;
    return composed.sentences.flatMap(({ atSeconds, text }, index) => {
      if (text === '') return [];
      const endsAt =
        composed.sentences[index + 1]?.atSeconds ??
        composed.frames / FRAMES_PER_SECOND;
      return `${formatCueTime(startsAt + atSeconds)} --> ${formatCueTime(startsAt + endsAt)}\n${escapeCue(text)}`;
    });
  });
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

function formatCueTime(seconds) {
  return formatVttTimestamp(seconds * MILLISECONDS_PER_SECOND);
}

function escapeCue(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

async function main() {
  const [folder, clipsDir, ...rest] = process.argv.slice(2);
  if (!folder || !clipsDir || rest.length > 0) {
    console.error(USAGE);
    process.exit(2);
  }
  const { narration } = await loadProjectConfig();
  const lesson = await renderLesson({ folder, clipsDir, narration });
  console.log(
    `  ${lesson.lines.length} lines in ${lesson.durationSeconds.toFixed(1)} s, in ${lesson.chapters.length} parts:`,
  );
  for (const { title, seconds } of lesson.chapters) {
    console.log(`    ${seconds.toFixed(1).padStart(6)} s  ${title}`);
  }
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`render-lesson: ${error.message}`);
    process.exit(1);
  });
}
