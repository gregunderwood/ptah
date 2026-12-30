import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RUN_RESULTS, describeRunLead } from './run-results.mjs';
import { findClosedIssue, readCapturePlan } from './capture-plan.mjs';
import {
  assertValidPlan,
  findReviewRoundCap,
  isDocsOnly,
} from './showcase-plan.mjs';
import {
  CROPS_FOLDER,
  DECK_PAGE_FILE,
  describeMinutes,
  describeUnmatchedProofs,
  listDeckMedia,
  listPicturesToCrop,
  renderDeck,
} from './deck.mjs';
import {
  combineEvidence,
  readEvidenceFromComments,
} from './evidence-comments.mjs';
import {
  fetchPlanIfAny,
  gitHubDescriptions,
  gitHubIssueComments,
} from './plan-comment.mjs';
import {
  DamagedSectionError,
  placePresentationSection,
} from './presentation-section.mjs';
import { describeReviewState } from './review-rounds.mjs';
import {
  NARRATION_FILE,
  applyNarration,
  readNarratedStoryboard,
  readNarration,
  warnOfOrphanedEdits,
} from './narration.mjs';
import { addChangedAreas } from './changed-area.mjs';
import { capitalize, countWords } from './markdown-text.mjs';
import { manifestPath } from './showcase-manifest.mjs';
import { readChangedFilesSinceCapture } from './capture-changes.mjs';
import {
  WORDS_SPOKEN_PER_SECOND,
  buildStoryboard,
  describeReadyMadePosting,
  listStaleCaptures,
  shortenCommit,
} from './storyboard.mjs';
import { LESSON_KIND } from '../lesson/lesson-evidence.mjs';
import { findProjectRoot } from '../config/project-root.mjs';
import {
  DEFAULT_GATE_CHECK_NAME,
  loadProjectConfig,
} from '../config/project-config.mjs';

export const PRESENTATION_MARKER = '<!-- showcase-presentation -->';
export const PRESENTATION_POINTER = `${PRESENTATION_MARKER}\nThe presentation is in this pull request’s description, under **Presentation**.`;

const EVIDENCE_DATA_FILES = ['data', 'chapters'];
const FRESH_OPTION = '--fresh';
const DRAFT_OPTION = '--draft';
const PLAN_OPTION = '--plan';
const STATEMENT_LAYOUT = 'statement';
const STATEMENT_SECONDS_AT_MOST = 10;
const SUCCESS = 'success';
const COMPLETED = 'completed';

const USAGE = `Usage, from ptah present:
  present.mjs [gather] <pr> [--fresh] [--draft] [--plan <file>]
                                        check review has ended, the gate is green at head and head is pushed, then write the storyboard and render the deck page;
                                        --draft skips the review and gate checks for a look before review, and publish refuses what it builds
  present.mjs stale <pr> [--plan <file>]
                                        list the evidence that changed since its capture, with the commands that capture it again, at any point in review
  present.mjs render <pr>               render the deck page again from storyboard.json and narration.json
  present.mjs require-taught <pr>       fail unless the lesson is there and a newcomer has followed it, or there is none to give
  present.mjs describe <pr> <deck url>  put the deck in the PR's description
  present.mjs offline <stub.json>       build the storyboard and deck page from a stub PR and evidence manifest on disk, touching neither GitHub nor the media bucket`;

const GATHER_COMMAND = 'gather';
const OFFLINE_COMMAND = 'offline';
const WEB_ADDRESS = /^https?:\/\//;
const COMMANDS = {
  [GATHER_COMMAND]: {
    argumentCount: 1,
    options: [FRESH_OPTION, DRAFT_OPTION, PLAN_OPTION],
    run: gatherAndRender,
  },
  stale: { argumentCount: 1, options: [PLAN_OPTION], run: listStaleEvidence },
  render: { argumentCount: 1, options: [], run: renderFromStoryboard },
  'require-taught': { argumentCount: 1, options: [], run: requireTaughtLesson },
  describe: { argumentCount: 2, options: [], run: describeDeckOnPullRequest },
};

export function parseArguments(commandLine) {
  const [commandName, ...commandArguments] = COMMANDS[commandLine[0]]
    ? commandLine
    : [GATHER_COMMAND, ...commandLine];
  const command = COMMANDS[commandName];
  const { planFile, remainingArguments } = takePlanFile(commandArguments);
  const options = remainingArguments.filter(isOption);
  if (planFile !== null) options.push(PLAN_OPTION);
  const [pullRequestArgument, ...rest] = remainingArguments.filter(
    (part) => !isOption(part),
  );
  const pullRequest = Number(pullRequestArgument);
  if (
    !Number.isInteger(pullRequest) ||
    pullRequest < 1 ||
    rest.length !== command.argumentCount - 1 ||
    options.some((option) => !command.options.includes(option))
  ) {
    throw new Error(USAGE);
  }
  return {
    command,
    pullRequest,
    rest,
    isFresh: options.includes(FRESH_OPTION),
    isDraft: options.includes(DRAFT_OPTION),
    planFile,
  };
}

// A PR that is only part of its issue closes nothing, so its plan is named as a file.
function takePlanFile(commandArguments) {
  const planPosition = commandArguments.indexOf(PLAN_OPTION);
  if (planPosition === -1) {
    return { planFile: null, remainingArguments: commandArguments };
  }
  const planFile = commandArguments[planPosition + 1];
  if (!planFile || isOption(planFile)) throw new Error(USAGE);
  return {
    planFile,
    remainingArguments: commandArguments.filter(
      (part, position) =>
        position !== planPosition && position !== planPosition + 1,
    ),
  };
}

function isOption(part) {
  return part.startsWith('--');
}

export function describePresentPaths(pullRequest) {
  const showcaseDir = dirname(manifestPath(pullRequest));
  const deckDir = join(showcaseDir, 'deck');
  return {
    storyboard: join(showcaseDir, 'storyboard.json'),
    narration: join(showcaseDir, NARRATION_FILE),
    deckDir,
    deckPage: join(deckDir, DECK_PAGE_FILE),
    cropsDir: join(deckDir, CROPS_FOLDER),
  };
}

export function describeHeadProblem({
  pullRequestHead,
  headBranch,
  localBranchCommit,
  currentBranch,
  hasUncommittedChanges,
}) {
  if (localBranchCommit && localBranchCommit !== pullRequestHead) {
    return `the local branch ${headBranch} is at ${shortenCommit(localBranchCommit)}, but the PR is at ${shortenCommit(pullRequestHead)}. Push it, or pull, first.`;
  }
  if (currentBranch === headBranch && hasUncommittedChanges) {
    return `${headBranch} is checked out here with uncommitted changes, so the deck would not show what is pushed. Commit and push them first.`;
  }
  return null;
}

export function findGateRun(checkRuns, checkName = DEFAULT_GATE_CHECK_NAME) {
  const gateRuns = checkRuns.filter((run) => run.name === checkName);
  return gateRuns.sort((first, second) => second.id - first.id)[0] ?? null;
}

export function describeGateProblem(
  gateRun,
  headSha,
  checkName = DEFAULT_GATE_CHECK_NAME,
) {
  const head = shortenCommit(headSha);
  if (!gateRun) {
    return `no "${checkName}" check has run at head ${head}. Wait for the workflow that runs it, then present.`;
  }
  if (gateRun.status !== COMPLETED) {
    return `the gate is still running at head ${head}: ${gateRun.html_url}. Present once it passes.`;
  }
  if (gateRun.conclusion !== SUCCESS) {
    return `the gate ended ${gateRun.conclusion} at head ${head}: ${gateRun.html_url}. Fix it, then present.`;
  }
  return null;
}

export function describeGate(gateRun) {
  return {
    name: gateRun.name,
    commit: gateRun.head_sha,
    conclusion: gateRun.conclusion,
    url: gateRun.html_url,
  };
}

export function describeStoryboardProblem(
  existingStoryboard,
  headSha,
  isFresh,
) {
  if (!existingStoryboard || isFresh || existingStoryboard.isDraft) return null;
  const builtAt = shortenCommit(existingStoryboard.head);
  const sameHead =
    existingStoryboard.head === headSha
      ? 'at this same head'
      : `at ${builtAt}, before head ${shortenCommit(headSha)}`;
  return `storyboard.json is already built, ${sameHead}. Run ptah present publish --local to render the deck page from it, or ptah present <pr> --fresh to rebuild it from the evidence. Either way the words in ${NARRATION_FILE} are kept.`;
}

export function mediaFileName(url) {
  const pathParts = new URL(url).pathname.split('/').filter((part) => part);
  return pathParts.slice(-2).join('-');
}

export function renderPresentationSection(storyboard, deckUrl) {
  const lines = [
    '## Presentation',
    '',
    `**[Open the presentation](${deckUrl})**: ${describeContents(storyboard.lesson)}. Built at \`${shortenCommit(storyboard.head)}\` on ${describeBuildTime(storyboard.builtAt)}.`,
    ...describeLessonCheck(storyboard.lesson),
  ];
  const staleCaptures = listStaleCaptures(storyboard);
  if (staleCaptures.length > 0) {
    lines.push(
      '',
      `Changed since capture and not recaptured: ${staleCaptures.map((item) => `\`${item.id}\` at \`${shortenCommit(item.commit ?? 'unknown')}\``).join(', ')}.`,
    );
  }
  const readyMade = storyboard.readyMade ?? [];
  if (readyMade.length > 0) {
    lines.push(
      '',
      `Made elsewhere, not captured by ptah: ${readyMade.map((item) => `\`${item.id}\` (${describeReadyMadePosting(item)})`).join(', ')}.`,
    );
  }
  if (storyboard.leftOut.length > 0) {
    lines.push(
      '',
      `Not on the page: ${storyboard.leftOut.map((item) => `\`${item.id}\` (${item.reason})`).join(', ')}.`,
    );
  }
  return lines.join('\n');
}

function describeContents(lesson) {
  if (!lesson?.video) return 'what changed, and the proof for reviewers';
  return `a ${describeMinutes(lesson.durationSeconds)} lesson that shows how it works, with the proof for reviewers below it`;
}

function describeLessonCheck(lesson) {
  if (lesson?.video) {
    return lesson.newcomer
      ? ['', `**Newcomer check:** ${lesson.newcomer.note}`]
      : [];
  }
  return lesson?.whyNone ? ['', `**No lesson:** ${lesson.whyNone}`] : [];
}

// A lesson nobody new has followed may teach nothing, so the page waits for one who has.
export function describeLessonProblem(storyboard) {
  const { lesson, leftOut, pullRequest } = storyboard;
  if (leftOut.some((item) => item.kind === LESSON_KIND)) {
    return `the plan has a lesson, and none is on the PR. Record it with ptah lesson ${pullRequest}, or say in the plan's lesson.whyNone why there is none, then run ptah present ${pullRequest} --fresh`;
  }
  if (!lesson?.video || lesson.newcomer) return null;
  return `no newcomer has followed the lesson yet. Run ptah lesson packet ${pullRequest}, give it to a fresh reader, record what they wrote with ptah lesson answer ${pullRequest} <answer.json>, then run ptah present ${pullRequest} --fresh`;
}

function requireTaughtLesson(pullRequestNumber) {
  const { storyboard } = readNarratedStoryboard(
    describePresentPaths(pullRequestNumber),
  );
  const problem = describeLessonProblem(storyboard);
  if (problem) throw new Error(problem);
}

function describeBuildTime(builtAt) {
  const [day, time] = new Date(builtAt).toISOString().split('T');
  return `${day} at ${time.slice(0, 'HH:MM'.length)} UTC`;
}

export function describeNoShowcaseRefusal(plan, reviewState) {
  const reviewNote = reviewState.hasEnded
    ? `Review has ended, so it is ready to merge: ${reviewState.reason}.`
    : `Review has not ended: ${reviewState.reason}.`;
  const kindOfPullRequest = isDocsOnly(plan)
    ? 'is docs-only'
    : 'has no showcase';
  return `the showcase plan says this PR ${kindOfPullRequest}, so it has no presentation and review stops at round ${findReviewRoundCap(plan)} at the latest. ${reviewNote}`;
}

// The description is read just before it is written, so an edit somebody made since the deck was built stays.
export async function publishPresentation(
  pullRequest,
  section,
  deckUrl,
  descriptions,
  issueComments,
) {
  const currentDescription = await descriptions.read(pullRequest);
  const placed = placeOrExplain(
    pullRequest,
    currentDescription,
    section,
    deckUrl,
  );
  if (placed.description !== currentDescription) {
    await descriptions.write(pullRequest, placed.description);
  }
  await pointOldCommentsAtDescription(pullRequest, issueComments);
  return placed;
}

function placeOrExplain(pullRequest, description, section, deckUrl) {
  try {
    return placePresentationSection(description, section, deckUrl);
  } catch (error) {
    if (!(error instanceof DamagedSectionError)) throw error;
    throw new Error(
      `the deck is published, at ${deckUrl}, but the description of #${pullRequest} was left as it is. ${capitalize(error.message)}, then run ptah present publish ${pullRequest} again.`,
    );
  }
}

// Decks were linked from a comment before, and one left as it was would show an old commit.
async function pointOldCommentsAtDescription(pullRequest, issueComments) {
  const outdatedComments = (await issueComments.list(pullRequest)).filter(
    (comment) =>
      (comment.body ?? '').startsWith(PRESENTATION_MARKER) &&
      comment.body !== PRESENTATION_POINTER,
  );
  for (const comment of outdatedComments) {
    await issueComments.update(comment.id, PRESENTATION_POINTER);
  }
}

async function gatherAndRender(
  pullRequestNumber,
  { isFresh, isDraft, planFile, config },
) {
  const pullRequest = readPullRequest(pullRequestNumber);
  const comments = await gitHubIssueComments.list(pullRequestNumber);
  const plan = await readPresentedPlan(pullRequest, planFile);
  refuseNoShowcase(plan, comments);
  const paths = describePresentPaths(pullRequestNumber);
  const gate = isDraft
    ? skipReviewChecks()
    : requireReviewEndedAndGateGreen(comments, pullRequest, plan, config);
  requireHeadPushedAndClean(pullRequest);
  requireNoBuiltStoryboard(paths, pullRequest, isFresh);
  const builtStoryboard = await buildStoryboardFromEvidence({
    pullRequest,
    comments,
    gate,
    plan,
    planFile,
    config,
  });
  const draftStoryboard = {
    ...(await addChangedAreas(builtStoryboard, paths.deckDir)),
    ...(isDraft ? { isDraft: true } : {}),
  };
  writeJson(paths.storyboard, draftStoryboard);
  const storyboard = warnOfOrphanedEdits(
    applyNarration(draftStoryboard, readNarration(paths.narration)),
  );
  await warnOfUnreachableMedia(listDeckMedia(storyboard), paths.deckDir);
  writeDeckFiles(storyboard, paths);
  reportGathered(storyboard, paths);
}

function requireReviewEndedAndGateGreen(comments, pullRequest, plan, config) {
  requireReviewEnded(comments, findReviewRoundCap(plan));
  return requireGateGreenAtHead(pullRequest, config.gate.checkName);
}

function skipReviewChecks() {
  console.log(
    'A draft: review and the gate are not checked, so ptah present publish refuses it. Gather again once review ends.',
  );
  return null;
}

async function listStaleEvidence(pullRequestNumber, { planFile, config }) {
  const pullRequest = readPullRequest(pullRequestNumber);
  const comments = await gitHubIssueComments.list(pullRequestNumber);
  const plan = await readPresentedPlan(pullRequest, planFile);
  refuseNoShowcase(plan, comments);
  requireHeadPushedAndClean(pullRequest);
  const storyboard = await buildStoryboardFromEvidence({
    pullRequest,
    comments,
    gate: null,
    plan,
    planFile,
    config,
  });
  printLines([
    ...describeEvidenceFreshness(storyboard),
    ...describeLeftOut(storyboard),
  ]);
}

async function readPresentedPlan(pullRequest, planFile) {
  return planFile
    ? readCapturePlan({ planFile })
    : readPlanIfAny(pullRequest.body);
}

function refuseNoShowcase(plan, comments) {
  if (!plan?.noShowcase) return;
  const reviewState = describeReviewState(comments, findReviewRoundCap(plan));
  throw new Error(describeNoShowcaseRefusal(plan, reviewState));
}

async function buildStoryboardFromEvidence({
  pullRequest,
  comments,
  gate,
  plan,
  planFile,
  config,
}) {
  const evidence = combineEvidence(
    readManifestItems(pullRequest.number),
    readEvidenceFromComments(comments),
    pullRequest.headSha,
  );
  return buildStoryboard({
    pullRequest,
    plan,
    evidence,
    evidenceData: await fetchEvidenceData(evidence),
    changedFilesSinceCapture: readChangedFilesSinceCapture(
      evidence,
      pullRequest,
    ),
    comments,
    gate,
    planFile,
    project: describeProjectSettings(config),
    builtAt: new Date().toISOString(),
  });
}

// What the storyboard needs from the adapter to judge staleness: each kind's files, project-wide and per app.
function describeProjectSettings(config) {
  return {
    evidenceDependencies: config.evidenceDependencies,
    appEvidenceDependencies: Object.fromEntries(
      Object.entries(config.apps).map(([appName, app]) => [
        appName,
        app.evidenceDependencies,
      ]),
    ),
    defaultApp: config.defaultApp,
    redGreen: config.redGreen,
    scenarios: config.scenarios,
    hosts: [
      ...(config.demos?.devBoxes ?? []),
      ...(config.terminal?.refusedHosts ?? []),
    ],
  };
}

function readPullRequest(pullRequestNumber) {
  const fields = JSON.parse(
    runCommand('gh', [
      'pr',
      'view',
      String(pullRequestNumber),
      '--json',
      'number,title,body,headRefOid,headRefName,url',
    ]),
  );
  return {
    number: fields.number,
    title: fields.title,
    body: fields.body,
    headSha: fields.headRefOid,
    headBranch: fields.headRefName,
    url: fields.url,
  };
}

function requireReviewEnded(comments, roundCap) {
  const reviewState = describeReviewState(comments, roundCap);
  if (!reviewState.hasEnded) {
    throw new Error(
      `the review loop has not ended: ${reviewState.reason}. Present once review ends.`,
    );
  }
  console.log(`Review has ended: ${reviewState.reason}.`);
}

function requireGateGreenAtHead(pullRequest, checkName) {
  const checkRuns = JSON.parse(
    runCommand('gh', [
      'api',
      `repos/{owner}/{repo}/commits/${pullRequest.headSha}/check-runs?check_name=${encodeURIComponent(checkName)}`,
      '--jq',
      '.check_runs',
    ]),
  );
  const gateRun = findGateRun(checkRuns, checkName);
  const gateProblem = describeGateProblem(
    gateRun,
    pullRequest.headSha,
    checkName,
  );
  if (gateProblem) throw new Error(gateProblem);
  console.log(
    `The gate passed at head ${shortenCommit(pullRequest.headSha)}: ${gateRun.html_url}`,
  );
  return describeGate(gateRun);
}

function requireNoBuiltStoryboard(paths, pullRequest, isFresh) {
  const existingStoryboard = existsSync(paths.storyboard)
    ? readJson(paths.storyboard)
    : null;
  const storyboardProblem = describeStoryboardProblem(
    existingStoryboard,
    pullRequest.headSha,
    isFresh,
  );
  if (storyboardProblem) throw new Error(storyboardProblem);
}

function requireHeadPushedAndClean(pullRequest) {
  const headProblem = describeHeadProblem({
    pullRequestHead: pullRequest.headSha,
    headBranch: pullRequest.headBranch,
    localBranchCommit: readLocalBranchCommit(pullRequest.headBranch),
    currentBranch: runGit(['branch', '--show-current']).trim(),
    hasUncommittedChanges: runGit(['status', '--porcelain']).trim() !== '',
  });
  if (headProblem) throw new Error(headProblem);
  console.log(
    `Presenting head ${shortenCommit(pullRequest.headSha)}, as pushed.`,
  );
}

function readLocalBranchCommit(branch) {
  try {
    return runGit([
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/heads/${branch}`,
    ]).trim();
  } catch {
    return null;
  }
}

export async function readPlanIfAny(
  pullRequestBody,
  issueComments = gitHubIssueComments,
) {
  const issue = findClosedIssue(pullRequestBody);
  if (issue === null) {
    console.warn(
      'warning: the PR body closes no issue, so there is no showcase plan to tell the story from.',
    );
    return null;
  }
  const plan = await fetchPlanIfAny(issue, issueComments);
  if (!plan) {
    console.warn(
      `warning: #${issue} has no showcase plan, so the story is told from the PR body.`,
    );
  }
  return plan;
}

function readManifestItems(pullRequestNumber) {
  const path = manifestPath(pullRequestNumber);
  if (!existsSync(path)) {
    console.log(
      'No manifest in this checkout, so the evidence is read from the PR’s comments.',
    );
    return [];
  }
  return readJson(path).items ?? [];
}

async function fetchEvidenceData(evidence) {
  const urls = evidence.flatMap((item) =>
    EVIDENCE_DATA_FILES.map((name) => item.files?.[name]).filter(Boolean),
  );
  const evidenceData = {};
  for (const url of new Set(urls)) {
    const response = await fetch(url);
    if (!response.ok) {
      console.warn(
        `warning: ${url} answered ${response.status}, so its scenes are left out`,
      );
      continue;
    }
    evidenceData[url] = await response.json();
  }
  return evidenceData;
}

async function warnOfUnreachableMedia(media, deckDir) {
  for (const medium of media) {
    const problem = await findMediaProblem(medium.url, deckDir);
    if (problem) {
      console.warn(
        `warning: ${medium.url} ${problem}, so the page will show a broken ${medium.role}`,
      );
    }
  }
}

// A crop is a file beside the deck page, named the way the page loads it, and is uploaded with it.
export async function findMediaProblem(url, deckDir) {
  if (!WEB_ADDRESS.test(url)) {
    return existsSync(resolve(deckDir, url)) ? null : `is not in ${deckDir}`;
  }
  const response = await fetch(url, { method: 'HEAD' });
  return response.ok ? null : `answered ${response.status}`;
}

// To try an adapter or the tools, a stub stands in for the PR, its comments and its manifest, and relative media paths are read as the deck page loads them.
async function buildOfflineDeck(stubFile, config) {
  const stubDir = dirname(resolve(stubFile));
  const stub = readJson(stubFile);
  const paths = describePresentPaths(stub.pullRequest.number);
  const plan = stub.plan
    ? assertValidPlan(readJson(resolve(stubDir, stub.plan)))
    : null;
  const comments = stub.comments ?? [];
  refuseNoShowcase(plan, comments);
  const evidence = readJson(resolve(stubDir, stub.manifest)).items ?? [];
  const builtStoryboard = buildStoryboard({
    pullRequest: stub.pullRequest,
    plan,
    evidence,
    evidenceData: readLocalEvidenceData(evidence, paths.deckDir),
    changedFilesSinceCapture: {},
    comments,
    gate: stub.gate ?? null,
    project: describeProjectSettings(config),
    builtAt: new Date().toISOString(),
  });
  const storyboard = await addChangedAreas(builtStoryboard, paths.deckDir);
  writeJson(paths.storyboard, storyboard);
  const narratedStoryboard = warnOfOrphanedEdits(
    applyNarration(storyboard, readNarration(paths.narration)),
  );
  writeDeckFiles(narratedStoryboard, paths);
  reportGathered(narratedStoryboard, paths);
}

function readLocalEvidenceData(evidence, deckDir) {
  const localFiles = evidence
    .flatMap((item) => EVIDENCE_DATA_FILES.map((name) => item.files?.[name]))
    .filter((file) => file && !WEB_ADDRESS.test(file));
  return Object.fromEntries(
    [...new Set(localFiles)].map((file) => [
      file,
      readJson(resolve(deckDir, file)),
    ]),
  );
}

function writeDeckFiles(storyboard, paths) {
  const deckFiles = renderDeck(storyboard);
  for (const [deckPath, content] of Object.entries(deckFiles)) {
    const file = join(paths.deckDir, deckPath);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

function reportGathered(storyboard, paths) {
  console.log(
    `\nThe storyboard: ${describeLessonFound(storyboard.lesson)}, and ${storyboard.scenes.length} parts of proof.`,
  );
  console.log(`  ${paths.storyboard}`);
  console.log(`The deck page, to open in a browser:\n  ${paths.deckPage}`);
  printLines([
    ...describeEvidenceFreshness(storyboard),
    ...describeLeftOut(storyboard),
  ]);
  printLines([
    ...describeNotRun(storyboard),
    ...describeUnclearChecks(storyboard),
    ...describeUncountedRuns(storyboard),
    ...describeUnprovenProofs(storyboard),
    ...describeUnmatchedProofs(storyboard),
    ...describePicturesToCrop(storyboard),
    ...describeLongStatements(storyboard),
  ]);
  console.log(
    `\nWrite any words you would put better in ${paths.narration}, by scene id, then ptah present publish --local ${storyboard.pullRequest} to look at it, and ptah present publish ${storyboard.pullRequest} to upload it.`,
  );
}

// With nothing captured, nothing can be stale, so it says so rather than calling the evidence current.
export function describeEvidenceFreshness(storyboard) {
  if ((storyboard.captured ?? []).length === 0) {
    return [
      'No captured evidence item was found on the PR or in this checkout’s manifest, so none can be stale.',
    ];
  }
  if (storyboard.stale.length === 0) {
    return [
      'Every evidence item is current: nothing it shows has changed since it was captured or posted.',
    ];
  }
  return [
    '\nStale: something it shows changed since it was captured or posted. Recapture, then run present again:',
    ...storyboard.stale.map(
      (item) => `  ${item.id} (${item.kind}): ${item.reason}`,
    ),
    ...storyboard.recaptureCommands.map((command) => `  $ ${command}`),
  ];
}

export function describeLeftOut(storyboard) {
  return storyboard.leftOut.map(
    (item) =>
      `Left out, never faked: ${item.id} (${item.kind}): ${item.reason}.`,
  );
}

export function describeUncountedRuns(storyboard) {
  return (storyboard.uncountedRuns ?? []).map((run) =>
    run.hasFailed ? describeFailedRun(run) : describeUnstatedResult(run),
  );
}

function describeFailedRun({ runKind, name, bullet }) {
  return `A run failed, so no ${describeRunsOf(runKind, name)} proves a safety item: ${bullet}`;
}

function describeUnstatedResult({ runKind, name, bullet }) {
  const leads = Object.values(RUN_RESULTS)
    .map((result) => describeRunLead(runKind, name, result))
    .join(' or ');
  return `No ${describeRunsOf(runKind, name)} proves a safety item, since this one does not open with ${leads}, followed by what was seen: ${bullet}`;
}

function describeRunsOf({ lead }, name) {
  return `${lead.toLowerCase()} ${name}`;
}

export function describeUnprovenProofs(storyboard) {
  return (storyboard.unprovenProofs ?? []).map(
    ({ proof, problems }) =>
      `A safety proof stays planned, though the PR has evidence for something it names: ${proof}. Why: ${problems.join('; ')}.`,
  );
}

export function describeUnclearChecks(storyboard) {
  return (storyboard.unclearChecks ?? []).map(
    (check) =>
      `Shown as verified, but it may say a check was not run, so judge it yourself: ${check}`,
  );
}

export function describeNotRun(storyboard) {
  return (storyboard.notRun ?? []).map(
    (check) =>
      `Not shown as verified, since the PR body says it was not run: ${check}`,
  );
}

export function describePicturesToCrop(storyboard) {
  const pictures = listPicturesToCrop(storyboard);
  if (pictures.length === 0) return [];
  return [
    `\nShrunk to fit the page: save a crop of the part that matters in ${CROPS_FOLDER}/, beside the deck page, and name it in ${NARRATION_FILE}:`,
    ...pictures.map(
      (picture) =>
        `  ${picture.sceneId}: ${picture.name}, shown at ${picture.drawnPercent}% of its size. Set content.${picture.cropField}, from ${picture.url}`,
    ),
  ];
}

// Only a reel says these aloud, over a card with nothing on it but words.
export function describeLongStatements(storyboard) {
  return storyboard.scenes
    .filter(({ layout }) => layout === STATEMENT_LAYOUT)
    .map(({ id, narration }) => ({
      id,
      spokenSeconds: Math.round(
        countWords(narration) / WORDS_SPOKEN_PER_SECOND,
      ),
    }))
    .filter(({ spokenSeconds }) => spokenSeconds > STATEMENT_SECONDS_AT_MOST)
    .map(
      ({ id, spokenSeconds }) =>
        `warning: ${id} shows only a title, and speaks for about ${spokenSeconds} s. Keep it to ${STATEMENT_SECONDS_AT_MOST} s in ${NARRATION_FILE}`,
    );
}

function printLines(lines) {
  for (const line of lines) console.log(line);
}

function describeLessonFound(lesson) {
  if (!lesson?.video) return 'no lesson';
  const checked = lesson.newcomer
    ? 'followed by a newcomer'
    : 'which no newcomer has followed yet';
  return `a ${describeMinutes(lesson.durationSeconds)} lesson ${checked}`;
}

function renderFromStoryboard(pullRequestNumber) {
  const paths = describePresentPaths(pullRequestNumber);
  if (!existsSync(paths.storyboard)) {
    throw new Error(
      `there is no ${paths.storyboard}. Run ptah present ${pullRequestNumber} first.`,
    );
  }
  writeDeckFiles(warnOfOrphanedEdits(readNarratedStoryboard(paths)), paths);
  console.log(`Rendered the deck page: ${paths.deckPage}`);
}

async function describeDeckOnPullRequest(pullRequestNumber, deckUrl) {
  const paths = describePresentPaths(pullRequestNumber);
  const { storyboard } = readNarratedStoryboard(paths);
  const { placement, removedText } = await publishPresentation(
    pullRequestNumber,
    renderPresentationSection(storyboard, deckUrl),
    deckUrl,
    gitHubDescriptions,
    gitHubIssueComments,
  );
  console.log(
    `The Presentation section of #${pullRequestNumber}'s description was ${placement}.`,
  );
  if (removedText) console.log(`It took the place of:\n${removedText}`);
}

function runGit(gitArguments) {
  return runCommand('git', gitArguments);
}

function runCommand(program, commandArguments) {
  return execFileSync(program, commandArguments, {
    cwd: findProjectRoot(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

async function main() {
  const commandLine = process.argv.slice(2);
  if (commandLine[0] === OFFLINE_COMMAND) {
    if (commandLine.length !== 2) throw new Error(USAGE);
    await buildOfflineDeck(commandLine[1], await loadProjectConfig());
    return;
  }
  const { command, pullRequest, rest, isFresh, isDraft, planFile } =
    parseArguments(commandLine);
  const config = await loadProjectConfig();
  await command.run(pullRequest, ...rest, {
    isFresh,
    isDraft,
    planFile,
    config,
  });
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`present: ${error.message}`);
    process.exit(1);
  });
}
