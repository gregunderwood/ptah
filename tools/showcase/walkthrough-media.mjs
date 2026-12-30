// Chooses the walkthroughs to record from the showcase plan, and turns the recordings into the player's videos.json, the PR comment, and the evidence manifest's items.
// Usage, from ptah walkthrough: walkthrough-media.mjs choose [--app <name>] [--pull-request <pr> | --plan <file>] [name...]
//          prints each walkthrough's id, app, name and script, tab-separated
//        walkthrough-media.mjs player <recordings folder> <player folder> <pr> <commit> <name=id=app...>
//        walkthrough-media.mjs comment <player folder> <media url base> <marker>
//        walkthrough-media.mjs manifest <player folder> <media url base> <marker> <manifest file>

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { SPOKEN_CAPTIONS_FILE, SPOKEN_VIDEO_NOTE } from './spoken-captions.mjs';
import { readCapturePlan, selectEvidence } from './capture-plan.mjs';
import { findApp, loadProjectConfig } from '../config/project-config.mjs';
import { isLessonScript } from '../lesson/lesson-files.mjs';

const PLAYER_PAGE = 'index.html';
const PLAYER_DATA = 'videos.json';
const GIF_WIDTH = 800;
const SECONDS_PER_MINUTE = 60;
const WALKTHROUGH_KIND = 'walkthrough';
const POSTER_PATTERN = /^poster-\d+\.png$/;
const FIELD_SEPARATOR = '\t';

export function describeWalkthroughScript(name, scriptsLayout) {
  return `${scriptsLayout.folder}/${name}${scriptsLayout.suffix}`;
}

function nameWalkthroughScript(script, scriptsLayout) {
  return basename(script, scriptsLayout.suffix);
}

// With no names, the plan's walkthrough items, each from its own app's folder; a name is a plan item's id or a walkthrough's file name in the requested app, recorded under the plan id that names its script.
// walkthroughApps gives each app's { folder, suffix } in layouts, the defaultApp, and the requestedApp for names given by hand.
export function chooseWalkthroughs(plan, names, walkthroughApps) {
  const { layouts, defaultApp, requestedApp = defaultApp } = walkthroughApps;
  const planItems = plan ? selectEvidence(plan, WALKTHROUGH_KIND) : [];
  const describePlanned = (planItem, id = planItem.id) => {
    const app = planItem.app ?? defaultApp;
    return {
      id,
      app,
      name: nameWalkthroughScript(
        planItem.details.script,
        findLayout(layouts, app),
      ),
    };
  };
  if (names.length === 0) {
    if (planItems.length === 0) {
      throw new Error(
        plan
          ? `the plan for #${plan.issue} has no ${WALKTHROUGH_KIND} items`
          : 'no walkthroughs named and no plan to read them from',
      );
    }
    return planItems.map((planItem) => describePlanned(planItem));
  }
  const requestedLayout = findLayout(layouts, requestedApp);
  return names.map((name) => {
    const sameIdPlanItem = planItems.find((planItem) => planItem.id === name);
    if (sameIdPlanItem) return describePlanned(sameIdPlanItem, name);
    const sameScriptPlanItem = planItems.find(
      (planItem) =>
        (planItem.app ?? defaultApp) === requestedApp &&
        planItem.details.script ===
          describeWalkthroughScript(name, requestedLayout),
    );
    return { id: sameScriptPlanItem?.id ?? name, app: requestedApp, name };
  });
}

function findLayout(layouts, appName) {
  const layout = layouts[appName];
  if (!layout) {
    throw new Error(
      `the ${appName} app has no walkthroughs section in ptah.config`,
    );
  }
  return layout;
}

export function formatClock(seconds) {
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / SECONDS_PER_MINUTE);
  return `${minutes}:${String(wholeSeconds % SECONDS_PER_MINUTE).padStart(2, '0')}`;
}

export function describeWalkthroughFiles(name, posterCount) {
  return {
    file: `${name}.mp4`,
    gif: `${name}.gif`,
    chapters: `${name}.chapters.json`,
    captions: `${name}.captions.vtt`,
    timeline: `${name}.timeline.json`,
    posters: [...Array(posterCount).keys()].map(
      (index) => `${name}.poster-${index + 1}.png`,
    ),
  };
}

// The player reads spec, file and steps, as it does for ptah video; the rest is for the comment and manifest.
export function buildPlayerEntry(
  summary,
  chapters,
  posterCount,
  scriptsLayout,
  id = summary.name,
) {
  return {
    id,
    spec: summary.name,
    title: summary.title,
    script: describeWalkthroughScript(summary.name, scriptsLayout),
    durationSeconds: summary.durationSeconds,
    ...describeWalkthroughFiles(summary.name, posterCount),
    steps: chapters.map((chapter) => ({
      title: chapter.title,
      seconds: chapter.seconds,
    })),
  };
}

function describePlanItemLine(id) {
  return `For the showcase plan's \`${id}\` item.`;
}

function describeWalkthrough(video, mediaUrlBase) {
  const planItemLines =
    video.id && video.id !== video.spec
      ? [describePlanItemLine(video.id), '']
      : [];
  return [
    `### ${video.title}`,
    '',
    ...planItemLines,
    `\`${video.script}\`, ${formatClock(video.durationSeconds)} long, in ${video.steps.length} chapters:`,
    '',
    ...video.steps.map(
      (step, index) =>
        `${index + 1}. ${formatClock(step.seconds)} ${step.title}`,
    ),
    '',
    `<img src="${mediaUrlBase}/${video.gif}" width="${GIF_WIDTH}">`,
    '',
    ...(video.isSpoken ? [SPOKEN_VIDEO_NOTE, ''] : []),
    `**[Watch in the player](${mediaUrlBase}/${PLAYER_PAGE})**, with a jump to each chapter, speed from 0.25× to 2×, and frame stepping.`,
    '',
    `**[Download the mp4](${mediaUrlBase}/${video.file})**, 1920 × 1080. Captions: [${video.captions}](${mediaUrlBase}/${video.captions}). Every step's measured and planned times: [${video.timeline}](${mediaUrlBase}/${video.timeline}).${describeSpokenCaptionsLink(video, mediaUrlBase)}`,
  ].join('\n');
}

function describeSpokenCaptionsLink(video, mediaUrlBase) {
  if (!video.isSpoken) return '';
  return ` Where each line is spoken and each step held: [${video.spokenCaptions}](${mediaUrlBase}/${video.spokenCaptions}).`;
}

export function renderWalkthroughComment(playerData, mediaUrlBase, marker) {
  return [
    marker,
    '## Walkthrough',
    '',
    `Recorded at \`${playerData.commit}\` by \`ptah walkthrough\` on a throwaway app, paced for reading: every caption is held long enough to read, and a real wait is sped up with a label giving its real length. GitHub plays the GIF inline; the player and the mp4 are sharp.`,
    '',
    ...playerData.videos.flatMap((video) => [
      describeWalkthrough(video, mediaUrlBase),
      '',
    ]),
  ].join('\n');
}

export function buildManifestItems(
  playerData,
  mediaUrlBase,
  marker,
  capturedAt,
) {
  return playerData.videos.map((video) => ({
    id: video.id ?? video.spec,
    kind: 'walkthrough',
    commit: playerData.commit,
    capturedAt,
    commentMarker: marker,
    ...(video.app ? { app: video.app } : {}),
    ...(video.isSpoken ? { isSpoken: true } : {}),
    script: video.script,
    files: {
      mp4: `${mediaUrlBase}/${video.file}`,
      gif: `${mediaUrlBase}/${video.gif}`,
      player: `${mediaUrlBase}/${PLAYER_PAGE}`,
      poster: `${mediaUrlBase}/${video.posters[video.posters.length - 1]}`,
      chapters: `${mediaUrlBase}/${video.chapters}`,
      captions: `${mediaUrlBase}/${video.captions}`,
      stills: video.posters.map((poster) => `${mediaUrlBase}/${poster}`),
    },
    summary: `${video.title}: ${formatClock(video.durationSeconds)} in ${video.steps.length} chapters`,
  }));
}

// Each capture tool owns its own items, matched by id, and keeps everyone else's.
export function mergeManifestItems(manifest, pullRequest, items) {
  const replacedIds = new Set(items.map((item) => item.id));
  const keptItems = (manifest?.items ?? []).filter(
    (item) => !replacedIds.has(item.id),
  );
  return { pullRequest, items: [...keptItems, ...items] };
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function describeSpokenFiles(sourceFolder, name) {
  if (!existsSync(join(sourceFolder, SPOKEN_CAPTIONS_FILE))) return {};
  return {
    isSpoken: true,
    spokenCaptions: `${name}.${SPOKEN_CAPTIONS_FILE}`,
  };
}

function copyWalkthroughFiles(sourceFolder, playerFolder, entry) {
  copyFileSync(join(sourceFolder, entry.file), join(playerFolder, entry.file));
  copyFileSync(
    join(sourceFolder, 'chapters.json'),
    join(playerFolder, entry.chapters),
  );
  copyFileSync(
    join(sourceFolder, 'captions.vtt'),
    join(playerFolder, entry.captions),
  );
  copyFileSync(
    join(sourceFolder, 'timeline.json'),
    join(playerFolder, entry.timeline),
  );
  if (entry.isSpoken) {
    copyFileSync(
      join(sourceFolder, SPOKEN_CAPTIONS_FILE),
      join(playerFolder, entry.spokenCaptions),
    );
  }
  copyFileSync(join(sourceFolder, entry.gif), join(playerFolder, entry.gif));
  entry.posters.forEach((poster, index) =>
    copyFileSync(
      join(sourceFolder, `poster-${index + 1}.png`),
      join(playerFolder, poster),
    ),
  );
}

// Each recording sits in a folder named for its walkthrough, and its script is named from its own app's layout.
async function writePlayerData(
  recordingsFolder,
  playerFolder,
  pullRequest,
  commit,
  namedRecordings,
) {
  const config = await loadProjectConfig();
  const videos = namedRecordings.map((namedRecording) => {
    const [name, id = name, appName] = namedRecording.split('=');
    const sourceFolder = join(recordingsFolder, name);
    const posterCount = readdirSync(sourceFolder).filter((file) =>
      POSTER_PATTERN.test(file),
    ).length;
    const app = findApp(config, appName);
    const entry = {
      ...buildPlayerEntry(
        readJson(join(sourceFolder, 'walkthrough.json')),
        readJson(join(sourceFolder, 'chapters.json')),
        posterCount,
        app.walkthroughs,
        id,
      ),
      ...describeSpokenFiles(sourceFolder, name),
      app: app.name,
    };
    copyWalkthroughFiles(sourceFolder, playerFolder, entry);
    return entry;
  });
  writeJson(join(playerFolder, PLAYER_DATA), {
    pullRequest: Number(pullRequest),
    commit,
    kind: 'walkthrough',
    videos,
  });
}

function updateManifest(playerFolder, mediaUrlBase, marker, manifestFile) {
  const playerData = readJson(join(playerFolder, PLAYER_DATA));
  const items = buildManifestItems(
    playerData,
    mediaUrlBase,
    marker,
    new Date().toISOString(),
  );
  const manifest = existsSync(manifestFile) ? readJson(manifestFile) : null;
  mkdirSync(dirname(manifestFile), { recursive: true });
  writeJson(
    manifestFile,
    mergeManifestItems(manifest, playerData.pullRequest, items),
  );
}

async function printChosenWalkthroughs(options) {
  const { values, positionals } = parseArgs({
    args: options,
    options: {
      'pull-request': { type: 'string' },
      plan: { type: 'string' },
      app: { type: 'string' },
    },
    allowPositionals: true,
  });
  const config = await loadProjectConfig();
  const walkthroughApps = describeWalkthroughApps(config, values.app);
  const plan = await readPlanForNames(values, positionals);
  const names =
    !plan && positionals.length === 0
      ? listEveryWalkthrough(config.projectRoot, walkthroughApps)
      : positionals;
  for (const { id, app, name } of chooseWalkthroughs(
    plan,
    names,
    walkthroughApps,
  )) {
    const script = describeWalkthroughScript(
      name,
      walkthroughApps.layouts[app],
    );
    console.log([id, app, name, script].join(FIELD_SEPARATOR));
  }
}

function describeWalkthroughApps(config, requestedApp) {
  const layouts = Object.fromEntries(
    Object.entries(config.apps)
      .filter(([, app]) => app.walkthroughs)
      .map(([appName, app]) => [appName, app.walkthroughs]),
  );
  return {
    layouts,
    defaultApp: config.defaultApp,
    requestedApp: findApp(config, requestedApp).name,
  };
}

// A local run with no plan to read records every walkthrough in the requested app's folder.
function listEveryWalkthrough(projectRoot, walkthroughApps) {
  const layout = findLayout(
    walkthroughApps.layouts,
    walkthroughApps.requestedApp,
  );
  return readdirSync(join(projectRoot, layout.folder))
    .filter(
      (fileName) =>
        fileName.endsWith(layout.suffix) && !isLessonScript(fileName, layout),
    )
    .map((fileName) => basename(fileName, layout.suffix))
    .sort();
}

// Names given on the command line need no plan, so a PR with none, or a local run, still records them under their own names.
async function readPlanForNames(values, names) {
  const planSource = {
    pullRequest: values['pull-request'],
    planFile: values.plan,
  };
  const hasPlanSource = Boolean(planSource.pullRequest || planSource.planFile);
  if (names.length === 0) {
    return hasPlanSource ? readCapturePlan(planSource) : null;
  }
  if (!hasPlanSource) return null;
  try {
    return await readCapturePlan(planSource);
  } catch (error) {
    console.error(
      `warning: ${error.message} Each walkthrough is recorded under its own name.`,
    );
    return null;
  }
}

const USAGE =
  'Usage: walkthrough-media.mjs choose [--app <name>] [--pull-request <pr> | --plan <file>] [name...] | player <recordings> <player> <pr> <commit> <name=id=app...> | comment <player> <media url base> <marker> | manifest <player> <media url base> <marker> <manifest file>';

const isRunDirectly = import.meta.url === pathToFileURL(process.argv[1]).href;
if (isRunDirectly) {
  const [command, ...options] = process.argv.slice(2);
  if (command === 'choose') {
    printChosenWalkthroughs(options).catch((error) => {
      console.error(`walkthrough-media: ${error.message}`);
      process.exit(1);
    });
  } else if (command === 'player' && options.length >= 5) {
    const [recordingsFolder, playerFolder, pullRequest, commit, ...names] =
      options;
    writePlayerData(
      recordingsFolder,
      playerFolder,
      pullRequest,
      commit,
      names,
    ).catch((error) => {
      console.error(`walkthrough-media: ${error.message}`);
      process.exit(1);
    });
  } else if (command === 'comment' && options.length === 3) {
    const [playerFolder, mediaUrlBase, marker] = options;
    const playerData = readJson(join(playerFolder, PLAYER_DATA));
    process.stdout.write(
      renderWalkthroughComment(playerData, mediaUrlBase, marker),
    );
  } else if (command === 'manifest' && options.length === 4) {
    updateManifest(...options);
  } else {
    console.error(USAGE);
    process.exit(2);
  }
}
