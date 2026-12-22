// Joins a project's recorded clips into one narrated demo video, as its demo file describes, with the player page the PR videos use.
// Usage, from ptah demo:
//   demo.mjs check <name>                     refuse a demo file that is invalid or names a clip never recorded
//   demo.mjs render <name> --local            voice and render into dist/showcase/demos/<name>/, rendering muted where the voice cannot run
//   demo.mjs render <name> <demo url base>    the same, reusing narration the published demo already has, and failing if the voice cannot run

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readClipCaptions } from './clip-captions.mjs';
import {
  areClipCaptionsSpoken,
  describeDemoPaths,
  isDemoName,
  readDemoFile,
  requireEveryClip,
} from './demo-file.mjs';
import {
  listChapterStarts,
  listDemoNarrationPlacements,
  listSpokenParts,
  planDemo,
} from './demo-plan.mjs';
import {
  describeVoicing,
  findVoicedClips,
  voiceNarrationAsConfigured,
} from './narration-audio.mjs';
import { renderCardPage, renderOverlayPage } from './reel-cards.mjs';
import { buildCardArguments, buildClipArguments } from './reel-filters.mjs';
import { shortenCommit } from './storyboard.mjs';
import { listNarrationVoices } from './voices/voice-providers.mjs';
import { formatClock } from './walkthrough-media.mjs';
import {
  PLAYER_TEMPLATE,
  joinUnderNarration,
  measureMediaSeconds,
  numberFile,
  runFfmpeg,
  shootPictures,
  writeJson,
} from './video-assembly.mjs';
import {
  loadProjectConfig,
  resolveDemoFilesFolder,
} from '../config/project-config.mjs';

export const DEMO_KIND = 'demo';

const LOCAL_OPTION = '--local';
const PLAYER_PAGE = 'index.html';
const PLAYER_DATA = 'videos.json';
const CLIP_OVERLAY = 'clip-overlay';
const KIND_COLUMN_WIDTH = 5;
const CAPTION_COLUMN_INDENT = 8;
const SHOWN_CAPTION_CHARACTERS = 60;

const USAGE = `Usage, from ptah demo:
  demo.mjs check <name>
  demo.mjs render <name> --local
  demo.mjs render <name> <demo url base>`;

const COMMANDS = {
  check: { argumentCount: 0, run: checkDemo },
  render: { argumentCount: 1, run: renderDemo },
};

const SEGMENT_ENCODERS = {
  card: encodeCardSegment,
  clip: encodeClipSegment,
};

export function buildDemoPlayerData(plan) {
  return {
    kind: DEMO_KIND,
    title: plan.title,
    commit: plan.commit,
    videos: [
      {
        spec: plan.name,
        title: plan.title,
        file: `${plan.name}.mp4`,
        durationSeconds: plan.totalSeconds,
        steps: listChapterStarts(plan),
      },
    ],
  };
}

async function checkDemo(name) {
  const { paths } = await readDemoSetting(name);
  const demo = readDemoFile(paths);
  requireEveryClip(demo, paths.recordingsDir);
  console.log(
    `${relative(paths.projectRoot, paths.demoFile)}: ${demo.chapters.length} chapters, every clip recorded.`,
  );
}

async function renderDemo(name, target) {
  const { paths, config } = await readDemoSetting(name);
  const demo = readDemoFile(paths);
  const clipVideos = requireEveryClip(demo, paths.recordingsDir);
  const clipCaptions = readSpokenCaptions(demo, clipVideos);
  const spokenParts = listSpokenParts(demo, clipCaptions);
  prepareFolders(paths);
  await voiceDemoNarration({ spokenParts, name, paths, config, target });
  const plan = planDemoFromRecordings({
    demo,
    name,
    clipVideos,
    clipCaptions,
    spokenParts,
    paths,
    config,
  });
  writeJson(paths.plan, plan);
  console.log(`Rendering the ${name} demo`);
  await renderPictures(plan, paths);
  joinUnderNarration({
    segmentFiles: plan.segments.map((segment, index) =>
      encodeSegment(segment, index, paths),
    ),
    segmentsDir: paths.segmentsDir,
    placements: listDemoNarrationPlacements(plan),
    output: paths.video,
  });
  writeDemoPlayer(plan, paths);
  reportDemo(plan, paths);
}

function readSpokenCaptions(demo, clipVideos) {
  return demo.chapters.map((chapter, chapterIndex) =>
    chapter.clips.map((clip, clipIndex) =>
      areClipCaptionsSpoken(clip)
        ? readClipCaptions(clipVideos[chapterIndex][clipIndex])
        : [],
    ),
  );
}

// A local render may stay muted where the voice cannot run; a published one reuses the clips already published.
async function voiceDemoNarration({
  spokenParts,
  name,
  paths,
  config,
  target,
}) {
  const isLocal = target === LOCAL_OPTION;
  console.log(`Voicing the narration and captions of the ${name} demo`);
  const outcome = await voiceNarrationAsConfigured({
    storyboard: spokenParts,
    deckDir: paths.demoDir,
    deckUrlBase: isLocal ? null : target,
    narration: config.narration,
    isSilenceAllowed: isLocal,
  });
  console.log(describeVoicing(outcome));
}

function planDemoFromRecordings({
  demo,
  name,
  clipVideos,
  clipCaptions,
  spokenParts,
  paths,
  config,
}) {
  return planDemo({
    demo,
    name,
    clipVideos,
    clipSeconds: clipVideos.map((videos) => videos.map(measureMediaSeconds)),
    clipCaptions,
    narrationClips: describeNarrationClips(
      spokenParts,
      paths.demoDir,
      config.narration,
    ),
    footer: describeFooter(config),
  });
}

function writeDemoPlayer(plan, paths) {
  copyFileSync(PLAYER_TEMPLATE, join(paths.demoDir, PLAYER_PAGE));
  writeJson(join(paths.demoDir, PLAYER_DATA), buildDemoPlayerData(plan));
}

async function readDemoSetting(name) {
  const config = await loadProjectConfig();
  return {
    config,
    paths: describeDemoPaths({
      projectRoot: config.projectRoot,
      demoFilesFolder: resolveDemoFilesFolder(config),
      name,
    }),
  };
}

// The narration folder is kept, so a rerun voices only words that changed.
function prepareFolders(paths) {
  rmSync(paths.workDir, { recursive: true, force: true });
  rmSync(paths.video, { force: true });
  for (const folder of [paths.picturesDir, paths.segmentsDir]) {
    mkdirSync(folder, { recursive: true });
  }
}

function describeNarrationClips(spokenParts, demoDir, narration) {
  const voices = listNarrationVoices(narration);
  return Object.fromEntries(
    Object.entries(findVoicedClips(spokenParts, demoDir, voices)).map(
      ([partId, clip]) => {
        const file = join(demoDir, clip);
        return [partId, { file, seconds: measureMediaSeconds(file) }];
      },
    ),
  );
}

function describeFooter(config) {
  const commit = shortenCommit(
    execFileSync('git', ['-C', config.projectRoot, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim(),
  );
  return {
    project: config.repository,
    source: `${config.repository} at ${commit}`,
    commit,
  };
}

// One transparent overlay serves every clip, since a demo's clips carry no label of their own.
async function renderPictures(plan, paths) {
  await shootPictures([
    {
      html: renderOverlayPage({}),
      isOverlay: true,
      file: join(paths.picturesDir, `${CLIP_OVERLAY}.png`),
    },
    ...plan.segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => segment.kind === 'card')
      .map(({ segment, index }) => ({
        html: renderCardPage(segment.card, true),
        isOverlay: false,
        file: picturePath(paths, index),
      })),
  ]);
}

function picturePath(paths, index) {
  return join(paths.picturesDir, numberFile(index, 'card', 'png'));
}

function encodeSegment(segment, index, paths) {
  const output = join(
    paths.segmentsDir,
    numberFile(index, segment.kind, 'mp4'),
  );
  runFfmpeg(SEGMENT_ENCODERS[segment.kind](segment, index, output, paths));
  return output;
}

function encodeCardSegment(segment, index, output, paths) {
  return buildCardArguments({
    image: picturePath(paths, index),
    seconds: segment.seconds,
    output,
  });
}

function encodeClipSegment(segment, index, output, paths) {
  return buildClipArguments({
    clip: segment.clip.video,
    overlay: join(paths.picturesDir, `${CLIP_OVERLAY}.png`),
    seconds: segment.seconds,
    recordedSeconds: segment.clip.recordedSeconds,
    holds: segment.clip.holds,
    output,
  });
}

function reportDemo(plan, paths) {
  console.log(
    `\nThe demo: ${formatClock(plan.totalSeconds)} in ${plan.segments.length} parts.`,
  );
  for (const segment of plan.segments) {
    console.log(
      `  ${formatClock(segment.startsAt)}  ${segment.seconds.toFixed(1).padStart(5)} s  ${segment.kind.padEnd(KIND_COLUMN_WIDTH)} ${describeSegmentNarration(segment)}${describeSegmentContent(segment, paths)}`,
    );
    for (const spokenCaption of segment.spokenCaptions ?? []) {
      console.log(describeSpokenCaption(segment, spokenCaption));
    }
  }
  console.log(`  ${paths.video}`);
}

function describeSegmentNarration(segment) {
  if (!segment.narration) return '';
  return `voice ${segment.narration.seconds.toFixed(1)} s  `;
}

export function describeSpokenCaption(segment, spokenCaption) {
  const hold =
    spokenCaption.holdSeconds > 0
      ? `  held ${spokenCaption.holdSeconds.toFixed(1)} s`
      : '';
  return `${' '.repeat(CAPTION_COLUMN_INDENT)}${formatClock(segment.startsAt + spokenCaption.startsAt)}  voice ${spokenCaption.seconds.toFixed(1)} s${hold}  ${shortenCaption(spokenCaption.text)}`;
}

function shortenCaption(text) {
  if ([...text].length <= SHOWN_CAPTION_CHARACTERS) return `“${text}”`;
  return `“${[...text].slice(0, SHOWN_CAPTION_CHARACTERS - 1).join('')}…”`;
}

function describeSegmentContent(segment, paths) {
  if (segment.kind === 'card') return segment.title;
  return relative(paths.recordingsDir, segment.clip.video);
}

export function parseArguments(commandLine) {
  const [commandName, name, ...rest] = commandLine;
  const command = COMMANDS[commandName];
  if (!command || !isDemoName(name) || rest.length !== command.argumentCount) {
    throw new Error(USAGE);
  }
  return { command, name, rest };
}

async function main() {
  const { command, name, rest } = parseArguments(process.argv.slice(2));
  await command.run(name, ...rest);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`demo: ${error.message}`);
    process.exit(1);
  });
}
