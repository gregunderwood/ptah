// Finds the lesson a plan names, and turns its finished video into the PR comment, the manifest's item and the newcomer check.
// Usage, from ptah lesson:
//   lesson-media.mjs choose [--app <name>] [--pull-request <pr> | --plan <file>] [name]    print its app, name and script, tab-separated
//   lesson-media.mjs require-planned-steps <recording folder> [--pull-request <pr> | --plan <file>]
//   lesson-media.mjs collect <recording folder> <lesson folder> <app> <script> <commit>    gather the finished files
//   lesson-media.mjs address <lesson folder> <media url base>                              remember where they are uploaded
//   lesson-media.mjs comment <lesson folder>                                               print the PR comment
//   lesson-media.mjs manifest <lesson folder> <pr>                                         record the manifest's item
//   lesson-media.mjs packet <lesson folder>                                                make what a newcomer is given
//   lesson-media.mjs require-answer-form <answer.json>                                     refuse an answer the packet's form does not fit
//   lesson-media.mjs answer <lesson folder> <answer.json>                                  judge their answer

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { findApp, loadProjectConfig } from '../config/project-config.mjs';
import { readCapturePlan } from '../showcase/capture-plan.mjs';
import { buildPosterArguments } from '../showcase/reel-filters.mjs';
import { recordManifestItems } from '../showcase/showcase-manifest.mjs';
import { shortenCommit } from '../showcase/storyboard.mjs';
import {
  numberFile,
  readJson,
  runFfmpeg,
  writeJson,
} from '../showcase/video-assembly.mjs';
import { formatClock } from '../showcase/walkthrough-media.mjs';
import { LESSON_KIND, LESSON_MARKER } from './lesson-evidence.mjs';
import {
  LESSON_FILES,
  describeLessonScript,
  isLessonScript,
  nameLessonScript,
} from './lesson-files.mjs';
import {
  NEWCOMER_FILE,
  PACKET_FOLDER,
  buildSheetArguments,
  describeNewcomerCheck,
  describeSuggestions,
  judgeAnswer,
  listPacketFrames,
  renderComparison,
  renderPacketInstructions,
  requireAnswerForm,
} from './newcomer-check.mjs';

const FIELD_SEPARATOR = '\t';
const POSTER_WIDTH = 800;
const PLAN_SOURCE_OPTIONS = {
  'pull-request': { type: 'string' },
  plan: { type: 'string' },
  app: { type: 'string' },
};

const COMMANDS = {
  choose: printChosenLesson,
  'require-planned-steps': requirePlannedSteps,
  collect: collectLesson,
  address: rememberAddress,
  comment: printComment,
  manifest: recordManifestItem,
  packet: writePacket,
  'require-answer-form': ([answerFile]) =>
    requireAnswerForm(readJson(answerFile)),
  answer: recordAnswer,
};

async function printChosenLesson(commandArguments) {
  const { values, positionals } = parseArgs({
    args: commandArguments,
    options: PLAN_SOURCE_OPTIONS,
    allowPositionals: true,
  });
  const config = await loadProjectConfig();
  const chosen = chooseLesson({
    config,
    lessonPlan: await readLessonPlan(values),
    requestedApp: values.app,
    requestedName: positionals[0],
  });
  console.log([chosen.app, chosen.name, chosen.script].join(FIELD_SEPARATOR));
}

async function readLessonPlan(planSource) {
  if (!planSource['pull-request'] && !planSource.plan) return null;
  const plan = await readCapturePlan({
    pullRequest: planSource['pull-request'],
    planFile: planSource.plan,
  });
  return { issue: plan.issue, ...plan.lesson };
}

// The plan names the lesson; without one, the name given, or the only lesson the app has.
export function chooseLesson({
  config,
  lessonPlan,
  requestedApp,
  requestedName,
}) {
  if (lessonPlan && !requestedName)
    return choosePlannedLesson(config, lessonPlan);
  const app = findApp(config, requestedApp);
  const layout = requireLayout(app);
  const name = requestedName ?? findOnlyLesson(config, app, layout);
  return { app: app.name, name, script: describeLessonScript(name, layout) };
}

function choosePlannedLesson(config, lessonPlan) {
  if (!lessonPlan.script) {
    const why = lessonPlan.whyNone ? `: ${lessonPlan.whyNone}` : '';
    throw new Error(`the plan for #${lessonPlan.issue} has no lesson${why}`);
  }
  const app = findApp(config, lessonPlan.app);
  return {
    app: app.name,
    name: nameLessonScript(lessonPlan.script, requireLayout(app)),
    script: lessonPlan.script,
  };
}

function requireLayout(app) {
  if (app.walkthroughs) return app.walkthroughs;
  throw new Error(
    `the ${app.name} app has no walkthroughs section in ptah.config, which a lesson is recorded with`,
  );
}

function findOnlyLesson(config, app, layout) {
  const lessons = readdirSync(join(config.projectRoot, layout.folder))
    .filter((fileName) => isLessonScript(fileName, layout))
    .map((fileName) => nameLessonScript(fileName, layout));
  if (lessons.length === 1) return lessons[0];
  throw new Error(
    lessons.length === 0
      ? `the ${app.name} app has no lesson in ${layout.folder}, named <name>.lesson${layout.suffix}`
      : `name one of the ${app.name} app's lessons: ${lessons.join(', ')}`,
  );
}

async function requirePlannedSteps(commandArguments) {
  const { values, positionals } = parseArgs({
    args: commandArguments,
    options: PLAN_SOURCE_OPTIONS,
    allowPositionals: true,
  });
  const lessonPlan = await readLessonPlan(values);
  if (!lessonPlan?.steps) return;
  const { steps } = readJson(join(positionals[0], LESSON_FILES.recording));
  const difference = describeStepDifference(
    lessonPlan.steps,
    steps.map(({ title }) => title),
  );
  if (!difference) return;
  throw new Error(
    `the lesson has drifted from the plan for #${lessonPlan.issue}: ${difference}. Change whichever is wrong`,
  );
}

export function describeStepDifference(plannedSteps, taughtSteps) {
  if (plannedSteps.length !== taughtSteps.length) {
    return `the plan has ${plannedSteps.length} steps, ${plannedSteps.join('; ')}, and the lesson teaches ${taughtSteps.length}: ${taughtSteps.join('; ')}`;
  }
  return plannedSteps
    .map((planned, index) => ({ planned, taught: taughtSteps[index], index }))
    .filter(({ planned, taught }) => !isSameTitle(planned, taught))
    .map(
      ({ planned, taught, index }) =>
        `step ${index + 1} is “${planned}” in the plan and “${taught}” in the lesson`,
    )
    .join('; ');
}

function isSameTitle(planned, taught) {
  const simplify = (title) =>
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return simplify(planned) === simplify(taught);
}

function collectLesson([recordingFolder, lessonFolder, app, script, commit]) {
  const lesson = readJson(join(recordingFolder, LESSON_FILES.result));
  const files = describeLessonFiles(lesson.name);
  rmSync(lessonFolder, { recursive: true, force: true });
  mkdirSync(lessonFolder, { recursive: true });
  const sources = {
    mp4: files.mp4,
    captions: LESSON_FILES.captions,
    chapters: LESSON_FILES.chapters,
    poster: LESSON_FILES.poster,
  };
  for (const [fileKind, source] of Object.entries(sources)) {
    copyFileSync(
      join(recordingFolder, source),
      join(lessonFolder, files[fileKind]),
    );
  }
  writeJson(join(lessonFolder, LESSON_FILES.result), {
    ...lesson,
    app,
    script,
    commit: shortenCommit(commit),
    capturedAt: new Date().toISOString(),
    files,
  });
}

function describeLessonFiles(name) {
  return {
    mp4: `${name}.mp4`,
    captions: `${name}.captions.vtt`,
    chapters: `${name}.chapters.json`,
    poster: `${name}.poster.png`,
  };
}

function rememberAddress([lessonFolder, mediaUrlBase]) {
  writeFileSync(join(lessonFolder, LESSON_FILES.address), `${mediaUrlBase}\n`);
}

function readAddress(lessonFolder) {
  return readFileSync(join(lessonFolder, LESSON_FILES.address), 'utf8').trim();
}

function readNewcomer(lessonFolder) {
  const file = join(lessonFolder, NEWCOMER_FILE);
  return existsSync(file) ? readJson(file) : null;
}

function printComment([lessonFolder]) {
  process.stdout.write(
    renderLessonComment({
      lesson: readJson(join(lessonFolder, LESSON_FILES.result)),
      newcomer: readNewcomer(lessonFolder),
      mediaUrlBase: readAddress(lessonFolder),
    }),
  );
}

export function renderLessonComment({ lesson, newcomer, mediaUrlBase }) {
  const { files } = lesson;
  return [
    LESSON_MARKER,
    '## Lesson',
    '',
    `Recorded at \`${lesson.commit}\` by \`ptah lesson\` on a throwaway app, and spoken by ${lesson.voice}. It opens this pull request’s presentation.`,
    '',
    `### ${lesson.title}`,
    '',
    `\`${lesson.script}\`, ${formatClock(lesson.durationSeconds)} long:`,
    '',
    ...lesson.chapters.map(
      ({ title, seconds }) => `- ${formatClock(seconds)} ${title}`,
    ),
    '',
    `<a href="${mediaUrlBase}/${files.mp4}"><img src="${mediaUrlBase}/${files.poster}" width="${POSTER_WIDTH}" alt="The lesson's first picture"></a>`,
    '',
    `**[Download the mp4](${mediaUrlBase}/${files.mp4})**, 1920 × 1080. Every line and when it is said: [${LESSON_FILES.result}](${mediaUrlBase}/${LESSON_FILES.result}). Captions: [${files.captions}](${mediaUrlBase}/${files.captions}).`,
    '',
    describeNewcomerCheck(newcomer),
    '',
    ...renderComparison(lesson, newcomer?.answer),
  ].join('\n');
}

function recordManifestItem([lessonFolder, pullRequest]) {
  const lesson = readJson(join(lessonFolder, LESSON_FILES.result));
  const manifestFile = recordManifestItems(Number(pullRequest), [
    buildLessonItem({
      lesson,
      newcomer: readNewcomer(lessonFolder),
      mediaUrlBase: readAddress(lessonFolder),
    }),
  ]);
  console.log(`  ${manifestFile}`);
}

export function buildLessonItem({ lesson, newcomer, mediaUrlBase }) {
  return {
    id: LESSON_KIND,
    kind: LESSON_KIND,
    commit: lesson.commit,
    capturedAt: lesson.capturedAt,
    commentMarker: LESSON_MARKER,
    app: lesson.app,
    script: lesson.script,
    files: { data: `${mediaUrlBase}/${LESSON_FILES.result}` },
    ...(newcomer ? { newcomer } : {}),
    summary: `${lesson.title}: ${formatClock(lesson.durationSeconds)}`,
  };
}

function writePacket([lessonFolder]) {
  const lesson = readJson(join(lessonFolder, LESSON_FILES.result));
  const packetFolder = join(lessonFolder, PACKET_FOLDER);
  const framesFolder = join(packetFolder, 'frames');
  rmSync(packetFolder, { recursive: true, force: true });
  mkdirSync(framesFolder, { recursive: true });
  listPacketFrames(lesson.lines).forEach(({ atSeconds }, index) =>
    runFfmpeg(
      buildPosterArguments({
        video: join(lessonFolder, lesson.files.mp4),
        atSeconds,
        output: join(framesFolder, numberFile(index, 'frame', 'png')),
      }),
    ),
  );
  runFfmpeg(
    buildSheetArguments({
      framePattern: join(framesFolder, '%02d-frame.png'),
      sheetPattern: join(packetFolder, 'sheet-%02d.png'),
    }),
  );
  rmSync(framesFolder, { recursive: true });
  writeFileSync(
    join(packetFolder, 'read-me-first.md'),
    renderPacketInstructions(lesson),
  );
  console.log(packetFolder);
}

function recordAnswer([lessonFolder, answerFile]) {
  const lesson = readJson(join(lessonFolder, LESSON_FILES.result));
  const answer = readJson(answerFile);
  requireAnswerForm(answer);
  const newcomer = judgeAnswer(lesson, answer);
  writeJson(join(lessonFolder, NEWCOMER_FILE), { ...newcomer, answer });
  console.log(describeNewcomerCheck(newcomer));
  console.log(describeSuggestions(answer));
  if (!newcomer.hasPassed) process.exitCode = 1;
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  const [commandName, ...commandArguments] = process.argv.slice(2);
  try {
    if (!COMMANDS[commandName]) {
      throw new Error(`choose one of ${Object.keys(COMMANDS).join(', ')}`);
    }
    await COMMANDS[commandName](commandArguments);
  } catch (error) {
    console.error(`lesson-media: ${error.message}`);
    process.exit(1);
  }
}
