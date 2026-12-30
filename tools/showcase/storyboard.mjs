import {
  LESSON_KIND,
  describeLessonForPage,
} from '../lesson/lesson-evidence.mjs';
import { isAsExpected } from './api-examples.mjs';
import { findClosedIssue } from './capture-plan.mjs';
import { findReviewRoundCap } from './showcase-plan.mjs';
import { VERDICTS, describeRun } from './red-green-proof.mjs';
import { CHECK_READINGS, readCheck } from './not-run-checks.mjs';
import {
  BENCH_RUN,
  RUN_RESULTS,
  SCENARIO_RUN,
  hasFailed,
  haveAllPassed,
  listNamesReported,
  listReportItems,
  listRunsOf,
  opensAsRun,
} from './run-results.mjs';
import {
  PROOF_NAME_KINDS,
  holdsName,
  isSameName,
  judgeProof,
  listPlacesNamed,
  listScenariosPlayed,
} from './proof-reading.mjs';
import {
  SCENARIO_COMPARISON_KIND,
  SCENARIO_OUTCOMES,
  hasFailedAtHead,
  hasPassedAtHead,
} from './scenario-comparison.mjs';
import {
  countShownSeconds,
  isCutToMarks,
  listMaskedCredentials,
} from './terminal-session.mjs';
import {
  capitalize,
  countWords,
  dropBoldLead,
  limitToSentences,
  limitWords,
  makeHeadline,
  readBoldLead,
  readBullets,
  readSection,
  splitSentences,
  toPlainText,
} from './markdown-text.mjs';
import { dropPresentationSection } from './presentation-section.mjs';
import {
  ANSWER_LABELS,
  OUTCOMES,
  UNANSWERED_TEXT,
  describeReviewState,
  listHardeningFindings,
} from './review-rounds.mjs';

export const STORYBOARD_VERSION = 1;
export const SHORT_COMMIT_LENGTH = 7;
export const ON_SCREEN_WORDS_AT_MOST = 12;
export const ISSUE_RELATIONS = {
  closes: 'closes',
  partOf: 'part of',
};
export const ACTS = {
  problem: 'Problem',
  change: 'Change',
  seeIt: 'See it',
  underTheHood: 'Under the hood',
  proof: 'Proof',
  hardened: 'Hardened in review',
  next: 'What’s next',
};

export const WORDS_SPOKEN_PER_SECOND = 2.5;
const SHORTEST_SCENE_SECONDS = 8;
const REQUESTS_PER_SCENE = 6;
const CHECKS_PER_SCENE = 6;
const FINDINGS_PER_SCENE = 3;
const NEXT_STEPS_AT_MOST = 5;
const NEXT_STEP_WORDS_AT_MOST = 24;
const SPEAKER_NOTES_LENGTH_AT_MOST = 4000;
const SLIDE_ID_LENGTH_AT_MOST = 64;
const RESERVED_SLIDE_IDS = ['cover'];
const CHECK_WORDS_AT_MOST = 30;
const CONVENTIONAL_PREFIX = /^\w+(\([^)]*\))?!?:\s*/;
const REFERENCE = String.raw`(?:#\d+|\[#\d+\]\(\S+\)|https:\/\/\S+\/(?:pull|issues)\/\d+)`;
const LINK_TO_OTHER_WORK = new RegExp(
  String.raw`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|stacked on)\s+${REFERENCE}(?:(?:,|,?\s+and)\s+${REFERENCE})*|merge (?:that|those) first`,
  'gi',
);
const ONLY_PUNCTUATION = /^[\s>*_.,;]*$/;
// Said wherever a ready-made image is shown, since nothing tells which commit it shows.
export const MADE_ELSEWHERE = 'made elsewhere';
// The home page has no name of its own, so its files are named -desktop-before and so on.
const SCREENSHOT_KEY = /^(.*)-(desktop|phone)-(before|after)$/;
const HOME_PAGE_ARGUMENT = '/';
const GATE_CHECK = /\bgate\b|run-many/i;
const CHECK_START = /^[A-Z0-9`]/;
const STARTS_WITH_WATCH = /^watch\b/i;
const VIDEO_INTRODUCTION = 'Watch for this.';
export const INTRODUCES_VIDEO = new RegExp(`^${VIDEO_INTRODUCTION} `);
const SLIDE_ID_UNSAFE = /[^A-Za-z0-9_-]+/g;
const PLAN_EVIDENCE_ID = 'showcase-plan';
const NOTHING_TO_SHOW_REASON =
  'captured, but its picture, video or data could not be read, so it is not on the page';
const NOT_CAPTURED_REASON =
  'planned, but nothing on the PR or in this checkout’s manifest captured it';
const INSTALLED_PACKAGES = 'package-lock.json';
// A kind the project's adapter names no files for counts the whole checkout, so no change that alters it is missed.
const WHOLE_CHECKOUT = '';
const NO_PROJECT_SETTINGS = {
  evidenceDependencies: {},
  appEvidenceDependencies: {},
  defaultApp: null,
  redGreen: { projectFolders: [], sharedPaths: [] },
  scenarios: null,
};
const TRANSCRIPT_LINES_ON_SLIDE = 14;
const NEVER_SHOWN_FILE = /\.md$/i;
const TEST_FILE = /\.(?:spec|test)\.[cm]?[jt]sx?$/;
const CHANGED_FILES_NAMED_AT_MOST = 3;

const RECAPTURE_COMMANDS = {
  screenshots: describeScreenshotsRecapture,
  // Every walkthrough shares one comment, so recording only the stale one would drop the others from it.
  walkthrough: (context) =>
    `ptah walkthrough ${describePlanOption(context)}${context.pullRequest.number}`,
  [LESSON_KIND]: (context) =>
    `ptah lesson ${describePlanOption(context)}${context.pullRequest.number}`,
  'api-examples': (context) =>
    `ptah api-examples ${context.pullRequest.number}`,
  'red-green': (context) => `ptah red-green ${context.pullRequest.number}`,
  terminal: (context, item) =>
    `ptah terminal ${describePlanOption(context)}${context.pullRequest.number} ${item.id} -- ${readTerminalCommand(context, item) ?? '<command>'}`,
  [SCENARIO_COMPARISON_KIND]: (context) =>
    `${context.project.scenarios?.capture ?? '<scenarios.capture>'} ${describePlanOption(context)}${context.pullRequest.number}`,
  reel: (context) => `ptah reel ${context.pullRequest.number}`,
};

// A path ending in a slash, or the whole checkout, covers everything under it but tests, which change nothing on screen; any other path is one file.
const EVIDENCE_DEPENDENCIES = {
  screenshots: (context, item) => [
    ...listProjectDependencies(context, item),
    INSTALLED_PACKAGES,
  ],
  walkthrough: (context, item) => [
    ...listProjectDependencies(context, item),
    INSTALLED_PACKAGES,
    ...listWalkthroughScripts(context, item),
  ],
  [LESSON_KIND]: (context, item) => [
    ...listLessonDependencies(context, item),
    INSTALLED_PACKAGES,
    item.script,
  ],
  'api-examples': (context, item) => [
    ...listProjectDependencies(context, item),
    INSTALLED_PACKAGES,
  ],
  'red-green': (context, item) => listRedGreenDependencies(context, item),
  terminal: () => [WHOLE_CHECKOUT],
  [SCENARIO_COMPARISON_KIND]: (context, item) => [
    ...listProjectDependencies(context, item),
    INSTALLED_PACKAGES,
  ],
};

const EVIDENCE_SCENE_BUILDERS = {
  screenshots: buildScreenshotScenes,
  walkthrough: buildWalkthroughScenes,
  'api-examples': buildApiScenes,
  'red-green': buildRedGreenScenes,
  terminal: buildTerminalScenes,
};

const CAPTURED_KINDS = Object.keys(EVIDENCE_SCENE_BUILDERS);

// A comment and the manifest can name one capture differently, so it is recognised by its files; a walkthrough's player page is shared by every video of its run.
const SAME_CAPTURE_TESTS = {
  screenshots: isSharingAnyFile,
  walkthrough: (item, otherItem) =>
    Boolean(item.files?.mp4) &&
    item.files.mp4 === otherItem.files?.mp4 &&
    item.script === otherItem.script,
};

// A capture tool names its items its own way, so a plan item is found by its id, else by what it captures.
const PLAN_ITEM_FINDERS = {
  walkthrough: listWalkthroughPlanItems,
  screenshots: listScreenshotPlanItems,
};

export function buildStoryboard(inputs) {
  const context = createContext(inputs);
  const scenes = [
    ...buildStoryScenes(context),
    ...buildEvidenceScenes(context, ['screenshots', 'walkthrough', 'terminal']),
    ...buildEvidenceScenes(context, ['api-examples']),
    ...buildEvidenceScenes(context, ['red-green']),
    ...buildSafetyScenes(context),
    ...buildVerifiedScenes(context),
    ...buildReviewScenes(context),
    ...buildNextScenes(context),
  ]
    .map(addLength)
    .map(makeIdsUnique());
  const stale = listStaleEvidence(context);
  return {
    version: STORYBOARD_VERSION,
    pullRequest: inputs.pullRequest.number,
    title: describePullRequestTitle(inputs.pullRequest.title),
    url: inputs.pullRequest.url,
    head: inputs.pullRequest.headSha,
    issue: inputs.plan?.issue ?? null,
    issueRelation: describeIssueRelation(inputs),
    audience: inputs.plan?.audience ?? 'developers and product owners',
    builtAt: inputs.builtAt,
    lesson: buildLesson(context),
    scenes,
    stale,
    readyMade: listReadyMadeEvidence(context),
    recaptureCommands: [...new Set(stale.map((item) => item.command))],
    captured: (inputs.evidence ?? []).map((item) => item.id),
    leftOut: listLeftOutEvidence(context, scenes),
    notRun: listChecksRead(context, CHECK_READINGS.notMade),
    unclearChecks: listChecksRead(context, CHECK_READINGS.unclear),
    uncountedRuns: listUncountedRuns(context),
    unprovenProofs: listUnprovenProofs(context),
  };
}

function findLessonItem(context) {
  return context.evidence.find((item) => item.kind === LESSON_KIND) ?? null;
}

// What opens the page, or why nothing does: a plan older than lessons has no word on either.
function buildLesson(context) {
  const item = findLessonItem(context);
  const lessonData = context.evidenceData[item?.files.data];
  if (lessonData) {
    return {
      ...describeLessonForPage(item, lessonData),
      ...describeFreshness(context, item),
    };
  }
  return { whyNone: context.plan?.lesson?.whyNone ?? null };
}

function describeIssueRelation({ pullRequest, plan }) {
  if (!plan) return null;
  return findClosedIssue(pullRequest.body) === plan.issue
    ? ISSUE_RELATIONS.closes
    : ISSUE_RELATIONS.partOf;
}

function createContext({
  pullRequest,
  plan,
  evidence,
  evidenceData,
  changedFilesSinceCapture,
  comments,
  gate,
  planFile,
  project,
}) {
  return {
    project: project ?? NO_PROJECT_SETTINGS,
    pullRequest,
    plan,
    planFile: planFile ?? null,
    evidence: dropPagesShownUnderTheirPlanId(
      mergeSameCaptures(evidence, plan, pullRequest.headSha),
      plan,
    ),
    evidenceData: evidenceData ?? {},
    changedFilesSinceCapture: changedFilesSinceCapture ?? {},
    comments: comments ?? [],
    gate: gate ?? null,
    headSha: pullRequest.headSha,
  };
}

// One capture read back from both its PR comment and the manifest is one item, kept under the id its plan item has.
export function mergeSameCaptures(evidence, plan, headSha) {
  const merged = [];
  for (const item of evidence) {
    const sameCaptureIndex = merged.findIndex((mergedItem) =>
      isSameCapture(mergedItem, item),
    );
    if (sameCaptureIndex === -1) {
      merged.push(item);
      continue;
    }
    merged[sameCaptureIndex] = mergeCapture(
      merged[sameCaptureIndex],
      item,
      plan,
      headSha,
    );
  }
  return merged;
}

// A reshoot from the plan leaves an older Screenshots comment on the PR, so a page it shares with its plan item's own capture is shown once, from that capture.
export function dropPagesShownUnderTheirPlanId(evidence, plan) {
  const context = { plan };
  return evidence.flatMap((item) => {
    if (item.kind !== 'screenshots') return [item];
    const pagesShownElsewhere = listFilePages(item).filter((filePage) =>
      isShownUnderItsPlanId(context, evidence, item, filePage),
    );
    if (pagesShownElsewhere.length === 0) return [item];
    const isKeptPage = (filePage) => !pagesShownElsewhere.includes(filePage);
    const files = Object.fromEntries(
      Object.entries(item.files).filter(([key]) =>
        isKeptPage(readScreenshotFilePage(key)),
      ),
    );
    if (Object.keys(files).length === 0) return [];
    const pages = item.pages?.filter((page) =>
      isKeptPage(toScreenshotFilePage(page)),
    );
    return [{ ...item, files, ...(pages ? { pages } : {}) }];
  });
}

function isShownUnderItsPlanId(context, evidence, item, filePage) {
  const planItem = findScreenshotPlanItem(context, item, filePage);
  if (!planItem || planItem.id === item.id) return false;
  return evidence.some(
    (otherItem) =>
      otherItem.kind === 'screenshots' &&
      otherItem.id === planItem.id &&
      listFilePages(otherItem).includes(filePage),
  );
}

function readScreenshotFilePage(key) {
  return SCREENSHOT_KEY.exec(key)?.[1] ?? null;
}

function isSameCapture(item, otherItem) {
  if (item.kind !== otherItem.kind) return false;
  const isSameCaptureOfKind = SAME_CAPTURE_TESTS[item.kind];
  return Boolean(isSameCaptureOfKind?.(item, otherItem));
}

function isSharingAnyFile(item, otherItem) {
  const fileUrls = new Set(Object.values(item.files ?? {}));
  return Object.values(otherItem.files ?? {}).some((url) => fileUrls.has(url));
}

function mergeCapture(item, otherItem, plan, headSha) {
  const [kept, dropped] = isPreferredCopy(otherItem, item, plan, headSha)
    ? [otherItem, item]
    : [item, otherItem];
  return {
    ...kept,
    files: { ...dropped.files, ...kept.files },
    ...(kept.pages || dropped.pages
      ? {
          pages: [
            ...new Set([...(kept.pages ?? []), ...(dropped.pages ?? [])]),
          ],
        }
      : {}),
  };
}

function isPreferredCopy(item, otherItem, plan, headSha) {
  const isPlanned = (candidate) =>
    (plan?.evidence ?? []).some(
      (planItem) =>
        planItem.kind === candidate.kind && planItem.id === candidate.id,
    );
  if (isPlanned(item) !== isPlanned(otherItem)) return isPlanned(item);
  return isCapturedAt(item, headSha) && !isCapturedAt(otherItem, headSha);
}

export function describePullRequestTitle(title) {
  return capitalize(title.replace(CONVENTIONAL_PREFIX, ''));
}

export function isCapturedAt(item, headSha) {
  if (!item.commit || !headSha) return false;
  const [shorter, longer] = [item.commit, headSha].sort(
    (first, second) => first.length - second.length,
  );
  return shorter.length >= SHORT_COMMIT_LENGTH && longer.startsWith(shorter);
}

export function shortenCommit(commit) {
  return (commit ?? '').slice(0, SHORT_COMMIT_LENGTH);
}

export function describeExchangeStatus(exchange) {
  return exchange.errorCode
    ? `${exchange.status} ${exchange.errorCode}`
    : String(exchange.status);
}

// changedFilesSinceCapture maps each capture commit to `git diff --name-only <capture> <head>`, or to null when the commit cannot be found.
export function findStaleReason(context, item) {
  if (isCapturedAt(item, context.headSha)) return null;
  const occasion = item.isReadyMade ? 'posting' : 'capture';
  if (!item.commit) return `no ${occasion} commit is recorded`;
  const capturedAt = shortenCommit(item.commit);
  const listDependencies = EVIDENCE_DEPENDENCIES[item.kind];
  if (!listDependencies) return `captured at ${capturedAt}, not at head`;
  const changedFiles = context.changedFilesSinceCapture[item.commit];
  if (changedFiles === undefined)
    return `the changes since ${capturedAt} are unknown`;
  if (changedFiles === null)
    return `${occasion} commit ${capturedAt} cannot be found`;
  const dependencies = listDependencies(context, item);
  const isSafetyProof = isRecordingUsedAsProof(context, item);
  const changedDependencies = changedFiles.filter(
    (file) =>
      !NEVER_SHOWN_FILE.test(file) &&
      (isCoveredBy(dependencies, file) ||
        (isSafetyProof && TEST_FILE.test(file))),
  );
  if (changedDependencies.length === 0) return null;
  return `changed since ${capturedAt}: ${summarizeFiles(changedDependencies)}`;
}

export function isStale(context, item) {
  return findStaleReason(context, item) !== null;
}

// A picture stays true when a spec changes, but a recording that proves something may have run that spec.
function isRecordingUsedAsProof(context, item) {
  return (
    item.kind === 'terminal' &&
    listSafetyProofs(context).some(
      (proof) =>
        holdsName(proof, item.id) ||
        proof.replaceAll('`', '').trim() === readTerminalCommand(context, item),
    )
  );
}

function isCoveredBy(dependencies, file) {
  return dependencies.some((dependency) =>
    isFolderDependency(dependency)
      ? file.startsWith(dependency) && !TEST_FILE.test(file)
      : file === dependency,
  );
}

function isFolderDependency(dependency) {
  return dependency === WHOLE_CHECKOUT || dependency.endsWith('/');
}

function summarizeFiles(files) {
  const named = files.slice(0, CHANGED_FILES_NAMED_AT_MOST).join(', ');
  const unnamedCount = files.length - CHANGED_FILES_NAMED_AT_MOST;
  return unnamedCount > 0 ? `${named} and ${unnamedCount} more` : named;
}

function listWalkthroughScripts(context, item) {
  const plannedScripts = listPlanItemsFor(context, item).map(
    (planItem) => planItem.details.script,
  );
  return [item.script, ...plannedScripts].filter(Boolean);
}

// An app's own files for the kind come first, so a change to one app leaves another app's captures fresh.
function listProjectDependencies(context, item) {
  const { appEvidenceDependencies = {}, evidenceDependencies } =
    context.project;
  const appDependencies =
    appEvidenceDependencies[findEvidenceApp(context, item)]?.[item.kind];
  return appDependencies ?? evidenceDependencies[item.kind] ?? [WHOLE_CHECKOUT];
}

// A lesson is played on the same app as a walkthrough, so what changes one changes the other.
function listLessonDependencies(context, item) {
  return listProjectDependencies(context, { ...item, kind: 'walkthrough' });
}

function findEvidenceApp(context, item) {
  return (
    item.app ?? findPlanItem(context, item)?.app ?? context.project.defaultApp
  );
}

// A spec is judged with its whole project and the shared paths, since a change to a helper or config there can turn it red.
function listRedGreenDependencies(context, item) {
  const { projectFolders, sharedPaths } = context.project.redGreen;
  const specs = listRedGreenSpecs(context, item);
  if (projectFolders.length === 0) return [WHOLE_CHECKOUT];
  if (specs.length === 0) {
    return [...projectFolders, ...sharedPaths, INSTALLED_PACKAGES];
  }
  return [
    ...specs.flatMap((spec) => [spec, findSpecProject(spec, projectFolders)]),
    ...sharedPaths,
    INSTALLED_PACKAGES,
  ];
}

function findSpecProject(spec, projectFolders) {
  const projectFolder = projectFolders.find((folder) =>
    spec.startsWith(folder),
  );
  if (!projectFolder) return spec;
  const projectName = spec.slice(projectFolder.length).split('/')[0];
  return `${projectFolder}${projectName}/`;
}

function listRedGreenSpecs(context, item) {
  const proven = findProvenItem(context, item);
  if (proven) return proven.specs.map((spec) => spec.spec);
  return listPlanItemsFor(context, item).flatMap(
    (planItem) => planItem.details.specs ?? [],
  );
}

function findProvenItem(context, item) {
  return (
    context.evidenceData[item.files?.data]?.items?.find(
      (candidate) => candidate.id === item.id,
    ) ?? null
  );
}

function listStaleEvidence(context) {
  return context.evidence.flatMap((item) => {
    const reason = findStaleReason(context, item);
    if (reason === null) return [];
    return [
      {
        id: item.id,
        kind: item.kind,
        commit: item.commit ?? null,
        ...(item.isReadyMade ? { isReadyMade: true } : {}),
        reason: item.isReadyMade ? `${MADE_ELSEWHERE}, ${reason}` : reason,
        command: describeRecapture(context, item),
      },
    ];
  });
}

// Its commit is only what head was when it was posted, so a reader is never told it was captured there.
function listReadyMadeEvidence(context) {
  return context.evidence
    .filter((item) => item.isReadyMade)
    .map((item) => ({
      id: item.id,
      commit: item.commit ?? null,
      isStale: isStale(context, item),
    }));
}

export function listStaleCaptures(storyboard) {
  return storyboard.stale.filter((item) => !item.isReadyMade);
}

export function describeReadyMadePosting({ commit, isStale: hasChanged }) {
  const posted = `posted at ${commit ? shortenCommit(commit) : 'an unknown commit'}`;
  return hasChanged
    ? `${posted}, and what it shows may have changed since`
    : posted;
}

function describeRecapture(context, item) {
  const command = RECAPTURE_COMMANDS[item.kind];
  if (!command) return `capture ${item.id} again by hand, at head`;
  return command(context, item);
}

// A planned item is shot again from the plan, so it keeps its own comment rather than posting an unnamed one.
function describeScreenshotsRecapture(context, item) {
  const pullRequest = context.pullRequest.number;
  if (findSameIdPlanItem(context, item)) {
    const imagesOption = item.isReadyMade ? '--images <folder> ' : '';
    return `ptah screenshots ${describePlanOption(context)}${imagesOption}--item ${item.id} ${pullRequest}`;
  }
  return `ptah screenshots ${describeScreenshotOptions(context, item)}${pullRequest} ${listRecapturePages(context, item).join(' ')}`;
}

function describeScreenshotOptions(context, item) {
  const planItems = listPlanItemsFor(context, item);
  const hasBefore = Object.keys(item.files ?? {}).some((key) =>
    key.endsWith('-before'),
  );
  const isPlannedAfterOnly =
    planItems.length > 0 &&
    planItems.every((planItem) => planItem.details.mode === 'after-only');
  const options = [];
  const appName = findEvidenceApp(context, item);
  if (appName && appName !== context.project.defaultApp) {
    options.push(`--app ${appName}`);
  }
  if (isPlannedAfterOnly || !hasBefore) options.push('--after-only');
  if (planItems.some((planItem) => planItem.details.history)) {
    options.push('--history');
  }
  return options.map((option) => `${option} `).join('');
}

function listRecapturePages(context, item) {
  const plannedPages = listPlanItemsFor(context, item).flatMap(
    (planItem) => planItem.details.pages,
  );
  const unplannedPages = listFilePages(item)
    .filter((filePage) => !findPagePlanItem(context, filePage))
    .map(
      (filePage) =>
        findPageArgument(context, item, filePage) || HOME_PAGE_ARGUMENT,
    );
  return [...new Set([...plannedPages, ...unplannedPages])];
}

function listLeftOutEvidence(context, scenes) {
  const lesson = listLeftOutLesson(context);
  const planned = (context.plan?.evidence ?? []).flatMap((planItem) => {
    const reason = findLeftOutReason(context, scenes, planItem);
    return reason ? [{ id: planItem.id, kind: planItem.kind, reason }] : [];
  });
  const unplanned = context.evidence
    .filter(
      (item) =>
        CAPTURED_KINDS.includes(item.kind) &&
        listPlanItemsFor(context, item).length === 0 &&
        !hasScene(scenes, item),
    )
    .map(({ id, kind }) => ({ id, kind, reason: NOTHING_TO_SHOW_REASON }));
  return [...lesson, ...planned, ...unplanned];
}

function listLeftOutLesson(context) {
  const isPlanned = Boolean(context.plan?.lesson?.script);
  const item = findLessonItem(context);
  if (context.evidenceData[item?.files.data]) return [];
  if (!isPlanned && !item) return [];
  const reason = item ? NOTHING_TO_SHOW_REASON : NOT_CAPTURED_REASON;
  return [{ id: LESSON_KIND, kind: LESSON_KIND, reason }];
}

function findLeftOutReason(context, scenes, planItem) {
  if (planItem.kind === 'safety') return null;
  if (!CAPTURED_KINDS.includes(planItem.kind)) {
    return findNotOnPageReason(context, planItem);
  }
  const captures = context.evidence.filter((item) =>
    listPlanItemsFor(context, item).includes(planItem),
  );
  if (captures.length === 0) {
    return NOT_CAPTURED_REASON;
  }
  const isShown = captures.some((item) => hasScene(scenes, item));
  return isShown ? null : NOTHING_TO_SHOW_REASON;
}

function findNotOnPageReason(context, planItem) {
  if (planItem.kind !== SCENARIO_COMPARISON_KIND) {
    return 'no capture tool records this kind yet';
  }
  const isCaptured = context.evidence.some((item) =>
    listPlanItemsFor(context, item).includes(planItem),
  );
  return isCaptured
    ? 'captured, but the page has no part for this kind; its comment is on the PR'
    : NOT_CAPTURED_REASON;
}

function hasScene(scenes, item) {
  return scenes.some((scene) =>
    scene.evidence.some(
      (reference) => reference.id === item.id && reference.kind === item.kind,
    ),
  );
}

function listPlanItemsOfKind(context, kind) {
  return (context.plan?.evidence ?? []).filter(
    (planItem) => planItem.kind === kind,
  );
}

function listPlanItemsFor(context, item) {
  const findPlanItems = PLAN_ITEM_FINDERS[item.kind] ?? listSameIdPlanItems;
  return findPlanItems(context, item);
}

function listSameIdPlanItems(context, item) {
  const sameIdPlanItem = findSameIdPlanItem(context, item);
  return sameIdPlanItem ? [sameIdPlanItem] : [];
}

function listWalkthroughPlanItems(context, item) {
  const sameIdPlanItems = listSameIdPlanItems(context, item);
  if (sameIdPlanItems.length > 0) return sameIdPlanItems;
  return listPlanItemsOfKind(context, item.kind).filter((planItem) =>
    isSameWalkthroughScript(planItem, item),
  );
}

function listScreenshotPlanItems(context, item) {
  const sameIdPlanItem = findSameIdPlanItem(context, item);
  const pagesLeftToMatch = listFilePages(item).filter(
    (filePage) => !isPlannedPage(sameIdPlanItem, filePage),
  );
  const pagePlanItems = listPlanItemsOfKind(context, item.kind).filter(
    (planItem) =>
      pagesLeftToMatch.some((filePage) => isPlannedPage(planItem, filePage)),
  );
  return [sameIdPlanItem, ...pagePlanItems].filter(Boolean);
}

function findScreenshotPlanItem(context, item, filePage) {
  const sameIdPlanItem = findSameIdPlanItem(context, item);
  if (isPlannedPage(sameIdPlanItem, filePage)) return sameIdPlanItem;
  return findPagePlanItem(context, filePage);
}

function findSameIdPlanItem(context, item) {
  return (
    listPlanItemsOfKind(context, item.kind).find(
      (planItem) => planItem.id === item.id,
    ) ?? null
  );
}

function findPlanItem(context, item) {
  return listPlanItemsFor(context, item)[0] ?? null;
}

function isSameWalkthroughScript(planItem, item) {
  return Boolean(item.script) && planItem.details.script === item.script;
}

function isPlannedPage(planItem, filePage) {
  return Boolean(
    planItem?.details.pages.some(
      (page) => toScreenshotFilePage(page) === filePage,
    ),
  );
}

function findPagePlanItem(context, filePage) {
  return (
    listPlanItemsOfKind(context, 'screenshots').find((planItem) =>
      isPlannedPage(planItem, filePage),
    ) ?? null
  );
}

function listFilePages(item) {
  return groupScreenshotsByPage(item.files).map((group) => group.page);
}

// A file name has lost the page's slashes, so the page comes from the comment's headings or the plan.
function findPageArgument(context, item, filePage) {
  const knownPages = [
    ...(item.pages ?? []),
    ...listPlanItemsOfKind(context, 'screenshots').flatMap(
      (planItem) => planItem.details.pages,
    ),
  ];
  return (
    knownPages.find((page) => toScreenshotFilePage(page) === filePage) ??
    filePage
  );
}

function describePagePath(pageArgument) {
  return `/${pageArgument.split('=').at(-1).replace(/^\//, '')}`;
}

function toScreenshotFilePage(pageArgument) {
  return describePagePath(pageArgument).slice(1).replaceAll('/', '-');
}

function createScene({
  id,
  act,
  layout,
  onScreen,
  narration,
  pageText = narration,
  evidence,
  content,
}) {
  return {
    id: toSlideId(id),
    act,
    layout,
    onScreen: limitWords(onScreen, ON_SCREEN_WORDS_AT_MOST),
    narration: limitNarration(narration),
    pageText: limitNarration(pageText),
    evidence,
    content,
  };
}

function toSlideId(text) {
  return text
    .replace(SLIDE_ID_UNSAFE, '-')
    .replace(/^-|-$/g, '')
    .slice(0, SLIDE_ID_LENGTH_AT_MOST);
}

function makeIdsUnique() {
  const takenIds = new Set(RESERVED_SLIDE_IDS);
  return (scene) => {
    let id = scene.id;
    for (let copy = 2; takenIds.has(id); copy += 1) {
      const suffix = `-${copy}`;
      id = `${scene.id.slice(0, SLIDE_ID_LENGTH_AT_MOST - suffix.length)}${suffix}`;
    }
    takenIds.add(id);
    return { ...scene, id };
  };
}

export function limitNarration(narration) {
  const plain = narration.replace(/\s+/g, ' ').trim();
  if (plain.length <= SPEAKER_NOTES_LENGTH_AT_MOST) return plain;
  return `${plain.slice(0, SPEAKER_NOTES_LENGTH_AT_MOST - 1)}…`;
}

export function addLength(scene) {
  const spokenSeconds = Math.ceil(
    countWords(scene.narration) / WORDS_SPOKEN_PER_SECOND,
  );
  return {
    ...scene,
    seconds: Math.max(
      SHORTEST_SCENE_SECONDS,
      spokenSeconds,
      scene.content.playSeconds ?? 0,
    ),
  };
}

function referToEvidence(context, item) {
  return {
    id: item.id,
    kind: item.kind,
    ...describeFreshness(context, item),
  };
}

function describeFreshness(context, item) {
  return {
    commit: item.commit ?? null,
    isStale: isStale(context, item),
    isCapturedAtHead: isCapturedAt(item, context.headSha),
    ...(item.isReadyMade ? { isReadyMade: true } : {}),
  };
}

function referToPlan(context) {
  return {
    id: PLAN_EVIDENCE_ID,
    kind: 'plan',
    issue: context.plan.issue,
    commit: null,
    isStale: false,
  };
}

function referToPullRequest(context, section) {
  return {
    id: toSlideId(section.toLowerCase()),
    kind: 'pull-request',
    section,
    commit: context.headSha,
    isStale: false,
  };
}

function buildStoryScenes(context) {
  if (!context.plan) return buildProblemFromPullRequest(context);
  const { story } = context.plan;
  return [
    createScene({
      id: 'problem',
      act: ACTS.problem,
      layout: 'statement',
      onScreen: makeHeadline(story.before, ON_SCREEN_WORDS_AT_MOST),
      narration: story.before,
      evidence: [referToPlan(context)],
      content: { source: `The showcase plan on #${context.plan.issue}` },
    }),
    createScene({
      id: 'change',
      act: ACTS.change,
      layout: 'statement',
      onScreen: makeHeadline(story.change, ON_SCREEN_WORDS_AT_MOST),
      narration: `${story.change} ${story.why}`,
      evidence: [referToPlan(context)],
      content: { source: `The showcase plan on #${context.plan.issue}` },
    }),
  ];
}

function buildProblemFromPullRequest(context) {
  const whyParagraph = readWhyParagraph(context.pullRequest.body);
  if (!whyParagraph) return [];
  return [
    createScene({
      id: 'problem',
      act: ACTS.problem,
      layout: 'statement',
      onScreen: makeHeadline(
        splitSentences(whyParagraph)[0],
        ON_SCREEN_WORDS_AT_MOST,
      ),
      narration: whyParagraph,
      evidence: [referToPullRequest(context, 'Description')],
      content: {
        source: `The description of PR #${context.pullRequest.number}`,
      },
    }),
  ];
}

function readWhyParagraph(body) {
  const paragraphs = dropPresentationSection(body)
    .split(/\n\s*\n/)
    .map((text) => text.trim());
  const firstProse = paragraphs.find(
    (paragraph) =>
      paragraph !== '' &&
      !isOnlyLinksToOtherWork(paragraph) &&
      !paragraph.startsWith('#'),
  );
  return firstProse ? toPlainText(firstProse) : '';
}

function isOnlyLinksToOtherWork(paragraph) {
  return ONLY_PUNCTUATION.test(paragraph.replace(LINK_TO_OTHER_WORK, ''));
}

function buildEvidenceScenes(context, kinds) {
  return kinds.flatMap((kind) =>
    context.evidence
      .filter((item) => item.kind === kind)
      .flatMap((item) => EVIDENCE_SCENE_BUILDERS[kind](context, item)),
  );
}

export function groupScreenshotsByPage(files) {
  const groups = new Map();
  for (const [key, url] of Object.entries(files ?? {})) {
    const parts = SCREENSHOT_KEY.exec(key);
    if (!parts) continue;
    const [, page, formFactor, side] = parts;
    if (!groups.has(page)) {
      groups.set(page, {
        page,
        desktop: { before: null, after: null },
        phone: { before: null, after: null },
      });
    }
    groups.get(page)[formFactor][side] = url;
  }
  return [...groups.values()];
}

function buildScreenshotScenes(context, item) {
  return groupScreenshotsByPage(item.files).map((group) => {
    const planItem = findScreenshotPlanItem(context, item, group.page);
    const hasBefore = Boolean(group.desktop.before || group.phone.before);
    const pagePath = describePagePath(
      findPageArgument(context, item, group.page),
    );
    const proves =
      planItem?.proves ?? describeUnplannedShots(context, item, pagePath);
    return createScene({
      id: `${item.id}-${group.page}`,
      act: ACTS.seeIt,
      layout: 'screenshots',
      onScreen: planItem
        ? makeHeadline(planItem.proves, ON_SCREEN_WORDS_AT_MOST)
        : `${pagePath}, ${describeShownSides(item, hasBefore)}`,
      narration: `${proves} ${describeScreenshotSource(item, hasBefore)}`,
      evidence: [referToEvidence(context, item)],
      content: {
        ...group,
        page: pagePath,
        hasBefore,
        ...(item.isReadyMade ? { isReadyMade: true } : {}),
      },
    });
  });
}

function describeUnplannedShots(context, item, pagePath) {
  const source = item.isReadyMade
    ? 'made elsewhere'
    : 'taken on this PR by ptah screenshots';
  const planNote = context.plan
    ? ', though its showcase plan did not list them'
    : '';
  return `Screenshots of ${pagePath}, ${source}${planNote}.`;
}

function describeShownSides(item, hasBefore) {
  if (item.isReadyMade) return 'in images made elsewhere';
  return hasBefore ? 'before and after' : 'as it is now';
}

// Nothing tells which commit a ready-made image shows, so its narration claims none.
function describeScreenshotSource(item, hasBefore) {
  if (item.isReadyMade) {
    return 'These images, at desktop and phone width, were made elsewhere, and are shown as they were given.';
  }
  const sides = hasBefore
    ? 'Before is the merge-base and after is this PR'
    : 'Taken at this PR’s head';
  return `${sides}, at desktop and phone width, on a throwaway local stack.`;
}

// Said before the video plays, so it tells the viewer what to look for and leaves what happens to the video.
function introduceVideo(proves) {
  if (STARTS_WITH_WATCH.test(proves)) return proves;
  return `${VIDEO_INTRODUCTION} ${proves}`;
}

function buildWalkthroughScenes(context, item) {
  const planItem = findPlanItem(context, item);
  const files = item.files ?? {};
  const chapters = context.evidenceData[files.chapters] ?? item.chapters ?? [];
  const stills = files.stills ?? [];
  const picture = stills[0] ?? files.poster ?? files.gif ?? null;
  if (!files.mp4 && !picture) return [];
  const proves = planItem?.proves ?? item.summary ?? 'The walkthrough.';
  const chapterList = chapters
    .map((chapter, index) => `${index + 1}, ${chapter.title}`)
    .join('; ');
  const overview = createScene({
    id: item.id,
    act: ACTS.seeIt,
    layout: 'walkthrough',
    onScreen: makeHeadline(proves, ON_SCREEN_WORDS_AT_MOST),
    pageText: proves,
    narration: files.mp4
      ? introduceVideo(proves)
      : `${proves}${chapterList ? ` It runs in ${chapters.length} chapters: ${chapterList}.` : ''} Real waits are sped up and labelled with their real length.`,
    evidence: [referToEvidence(context, item)],
    content: {
      video: files.mp4 ?? null,
      picture,
      player: files.player ?? null,
      ...(item.isSpoken ? { isSpoken: true } : {}),
      chapters: chapters.map(({ title, seconds }) => ({ title, seconds })),
    },
  });
  const chapterScenes = chapters.flatMap((chapter, index) => {
    const still = findStillAtChapterEnd(stills, index);
    if (!still) return [];
    const nextStart = chapters[index + 1]?.seconds;
    return [
      createScene({
        id: `${item.id}-chapter-${index + 1}`,
        act: ACTS.seeIt,
        layout: 'chapter',
        onScreen: chapter.title,
        narration: chapter.description || chapter.title,
        evidence: [referToEvidence(context, item)],
        content: {
          number: index + 1,
          count: chapters.length,
          title: chapter.title,
          startsAt: chapter.seconds,
          still,
          player: files.player ?? null,
          playSeconds:
            nextStart === undefined
              ? 0
              : Math.round(nextStart - chapter.seconds),
        },
      }),
    ];
  });
  return [overview, ...chapterScenes];
}

// Each still is taken just after a chapter's card, before its step runs, and the last one at the very end.
function findStillAtChapterEnd(stills, chapterIndex) {
  return stills[chapterIndex + 1];
}

function buildApiScenes(context, item) {
  const capture = context.evidenceData[item.files?.data];
  const captured = capture?.items?.find(
    (candidate) => candidate.id === item.id,
  );
  if (!captured) return [];
  const requests = captured.requests.map((request) => ({
    name: request.name,
    method: request.method,
    path: request.path,
    expectStatus: request.expectStatus,
    before: pickExchange(request.before),
    after: pickExchange(request.after),
    isAsExpected: isAsExpected(request),
  }));
  return splitIntoChunks(requests, REQUESTS_PER_SCENE).map(
    (requestsShown, part) =>
      createScene({
        id: `${item.id}${part === 0 ? '' : `-${part + 1}`}`,
        act: ACTS.underTheHood,
        layout: 'api-examples',
        onScreen: makeHeadline(captured.proves, ON_SCREEN_WORDS_AT_MOST),
        pageText: captured.proves,
        narration: `${captured.proves} ${requestsShown.map(narrateRequest).join(' ')} Every request and response is in api.json.`,
        evidence: [referToEvidence(context, item)],
        content: {
          base: capture.base,
          head: capture.head,
          dataUrl: item.files.data,
          requests: requestsShown,
        },
      }),
  );
}

function pickExchange(exchange) {
  return { status: exchange.status, errorCode: exchange.errorCode ?? null };
}

function narrateRequest(request) {
  const after = describeExchangeStatus(request.after);
  const before = describeExchangeStatus(request.before);
  const change =
    before === after ? `${after}, as before` : `${after}, was ${before}`;
  return `${request.name}: ${request.method} ${request.path} answers ${change}.`;
}

function buildRedGreenScenes(context, item) {
  const proof = context.evidenceData[item.files?.data];
  const proven = proof?.items?.find((candidate) => candidate.id === item.id);
  if (!proven) return [];
  const specs = proven.specs.map((spec) => ({
    spec: spec.spec,
    verdict: spec.verdict,
    base: describeRun(spec.base),
    head: describeRun(spec.head),
  }));
  return [
    createScene({
      id: item.id,
      act: ACTS.proof,
      layout: 'red-green',
      onScreen: makeHeadline(proven.proves, ON_SCREEN_WORDS_AT_MOST),
      pageText: proven.proves,
      narration: `${proven.proves} ${specs.map((spec) => `${spec.spec}: ${spec.base} at the base, ${spec.head} at head.`).join(' ')}`,
      evidence: [referToEvidence(context, item)],
      content: { base: proof.base, head: proof.head, specs },
    }),
  ];
}

function buildTerminalScenes(context, item) {
  const files = item.files ?? {};
  const picture = files.poster ?? files.gif ?? null;
  if (!files.mp4 && !picture) return [];
  const session = context.evidenceData[files.data] ?? null;
  const proves =
    findPlanItem(context, item)?.proves ??
    item.summary ??
    'The terminal session.';
  return [
    createScene({
      id: item.id,
      act: ACTS.seeIt,
      layout: 'terminal',
      onScreen: makeHeadline(proves, ON_SCREEN_WORDS_AT_MOST),
      pageText: proves,
      narration: files.mp4
        ? introduceVideo(proves)
        : `${proves} ${narrateSession(session)}`.trim(),
      evidence: [referToEvidence(context, item)],
      content: {
        command: readTerminalCommand(context, item),
        video: files.mp4 ?? null,
        picture,
        player: files.player ?? null,
        ...(item.isSpoken ? { isSpoken: true } : {}),
        ...(files.whole && isCutToMarks(session)
          ? {
              whole: files.whole,
              shownSeconds: countShownSeconds(session),
            }
          : {}),
        ...(files.mp4 && picture && !session?.isStillFromStart
          ? { isPictureTheEnd: true }
          : {}),
        exitCode: session?.exitCode ?? null,
        seconds: session?.seconds ?? null,
        maskedCredentials: session ? listMaskedCredentials(session) : [],
        transcript: readTranscriptEnd(session?.transcript),
        transcriptUrl: files.data ?? null,
      },
    }),
  ];
}

// A Part of #N PR closes no issue, so its plan is found only through the file ptah present was given.
function describePlanOption(context) {
  return context.planFile ? `--plan ${context.planFile} ` : '';
}

function readTerminalCommand(context, item) {
  return (
    context.evidenceData[item.files?.data]?.commandLine ?? item.command ?? null
  );
}

function narrateSession(session) {
  if (!session) return '';
  const exit =
    session.exitCode === null ? '' : `, and exits ${session.exitCode}`;
  return [
    `The command runs for ${describeWholeSeconds(session.seconds)} as recorded${exit}.`,
    narrateMaskedVariables(session.maskedVariables ?? []),
    narrateMaskedPatterns(session.maskedPatterns ?? []),
  ]
    .filter(Boolean)
    .join(' ');
}

function narrateMaskedVariables(variableNames) {
  if (variableNames.length === 0) return '';
  return `The value of ${variableNames.join(', ')} is masked wherever it was printed.`;
}

function narrateMaskedPatterns(patternDescriptions) {
  if (patternDescriptions.length === 0) return '';
  return `${capitalize(patternDescriptions.join(' and '))} ${patternDescriptions.length === 1 ? 'is' : 'are'} masked wherever it was printed.`;
}

function describeWholeSeconds(seconds) {
  const wholeSeconds = Math.max(1, Math.round(seconds));
  return `${wholeSeconds} ${wholeSeconds === 1 ? 'second' : 'seconds'}`;
}

function readTranscriptEnd(transcript) {
  if (!transcript) return '';
  return transcript.split('\n').slice(-TRANSCRIPT_LINES_ON_SLIDE).join('\n');
}

function buildSafetyScenes(context) {
  return listPlanItemsOfKind(context, 'safety').map((planItem) => {
    const proofs = planItem.details.provenBy.map((proof) => ({
      proof,
      ...findProofStatus(context, proof),
    }));
    return createScene({
      id: planItem.id,
      act: ACTS.proof,
      layout: 'safety',
      onScreen: makeHeadline(planItem.proves, ON_SCREEN_WORDS_AT_MOST),
      narration: `${planItem.details.invariant} ${narrateProofs(proofs)}`,
      evidence: [
        {
          id: planItem.id,
          kind: 'safety',
          issue: context.plan.issue,
          commit: null,
          isStale: false,
        },
      ],
      content: {
        invariant: planItem.details.invariant,
        provenBy: planItem.details.provenBy,
        isProven: proofs.every((proof) => proof.shownBy !== null),
        isFailed: proofs.some(isFailedProof),
        proofs,
      },
    });
  });
}

// The plan is written before the work, so a proof counts only once the PR shows it ran, never from prose.
function findProofStatus(context, proof) {
  const { shownBy, failedBy } = judgeProofOnPullRequest(context, proof);
  return { shownBy, failedBy };
}

function judgeProofOnPullRequest(context, proof) {
  return judgeProof(proof, {
    names: listProofNames(context),
    runCommand: context.project.scenarios?.runCommand,
  });
}

// Every name the PR has evidence for or the project knows, so that none a proof holds goes unheard.
function listProofNames(context) {
  return [
    ...listHostNames(context).map((host) =>
      describeProofName(PROOF_NAME_KINDS.host, host, {
        status: findBenchStatus(context, host),
        hasEvidence: listBenchRunsOn(context, host).length > 0,
      }),
    ),
    ...listScenarioNames(context).map((scenario) =>
      describeProofName(PROOF_NAME_KINDS.scenario, scenario, {
        status: findScenarioStatus(context, scenario),
        hasEvidence: hasScenarioEvidence(context, scenario),
      }),
    ),
    ...listRecordingIds(context).map((id) => ({
      ...describeProofName(PROOF_NAME_KINDS.recording, id, {
        status: findRecordingStatus(context, id),
        hasEvidence: Boolean(findCapturedRecording(context, id)),
      }),
      command: readRecordedCommand(context, id),
    })),
    ...listSpecsRun(context).map((spec) =>
      describeProofName(PROOF_NAME_KINDS.spec, spec, {
        status: describeShownStatus(findCurrentRedGreenRun(context, spec)),
        hasEvidence: true,
      }),
    ),
  ];
}

function describeProofName(kind, name, { status, hasEvidence }) {
  return { kind, name, hasEvidence, ...status };
}

function listHostNames(context) {
  const items = listVerifiedItems(context);
  const placesReported = listSafetyProofs(context)
    .flatMap(listPlacesNamed)
    .filter((place) => listBenchRunsOn(context, place).length > 0);
  return listDistinctNames([
    ...(context.project.hosts ?? []),
    ...listNamesReported(BENCH_RUN, items),
    ...placesReported,
  ]);
}

function listScenarioNames(context) {
  const { scenarios } = context.project;
  return listDistinctNames([
    ...(scenarios?.safetySet ?? []),
    ...listSafetyProofs(context).flatMap((proof) =>
      listScenariosPlayed(proof, scenarios?.runCommand),
    ),
    ...listPlanItemsOfKind(context, SCENARIO_COMPARISON_KIND).flatMap(
      (planItem) => planItem.details.scenarios ?? [],
    ),
    ...listComparedRuns(context).map(({ compared }) => compared.scenario),
    ...listNamesReported(SCENARIO_RUN, listVerifiedItems(context)),
  ]);
}

function hasScenarioEvidence(context, scenario) {
  return (
    listScenarioRunsByHand(context, scenario).length > 0 ||
    listComparedRuns(context).some(
      ({ compared }) => compared.scenario === scenario,
    )
  );
}

function listRecordingIds(context) {
  return listPlanItemsOfKind(context, 'terminal').map(({ id }) => id);
}

function listSpecsRun(context) {
  const redGreenItems = context.evidence.filter(
    (item) => item.kind === 'red-green',
  );
  return listDistinctNames(
    redGreenItems.flatMap((item) =>
      (findProvenItem(context, item)?.specs ?? []).map(({ spec }) => spec),
    ),
  );
}

function listDistinctNames(names) {
  return names.filter(
    (name, index) =>
      names.findIndex((otherName) => isSameName(name, otherName)) === index,
  );
}

function readRecordedCommand(context, id) {
  const recording = findCapturedRecording(context, id);
  return recording ? readTerminalCommand(context, recording) : null;
}

function listSafetyProofs(context) {
  return listPlanItemsOfKind(context, 'safety').flatMap(
    (planItem) => planItem.details.provenBy,
  );
}

function describeShownStatus(shownBy) {
  return { shownBy, failedBy: null };
}

function describeFailedStatus(failedBy) {
  return { shownBy: null, failedBy };
}

export function isFailedProof(proof) {
  return Boolean(proof.failedBy);
}

export function isPlannedProof(proof) {
  return proof.shownBy === null && !isFailedProof(proof);
}

// A scenario that failed anywhere has failed, and proves nothing unless every run of it passed.
function findScenarioStatus(context, scenario) {
  const comparedRuns = listCurrentComparedRuns(context, scenario);
  const failedRun = comparedRuns.find(({ compared }) =>
    hasFailedAtHead(compared),
  );
  if (failedRun) {
    return describeFailedStatus(describeFailedScenario(context, failedRun));
  }
  const runsByHand = listScenarioRunsByHand(context, scenario);
  const handRunStatus = findHandRunStatus(
    runsByHand,
    `the scenario run of ${scenario}`,
  );
  if (comparedRuns.length === 0) return handRunStatus;
  const isStoppedByHand = runsByHand.length > 0 && !handRunStatus.shownBy;
  if (isStoppedByHand) return handRunStatus;
  const hasEachPassed = comparedRuns.every(({ compared }) =>
    hasPassedAtHead(compared),
  );
  return describeShownStatus(
    hasEachPassed ? describePassedScenario(context, comparedRuns[0]) : null,
  );
}

function findBenchStatus(context, host) {
  return findHandRunStatus(
    listBenchRunsOn(context, host),
    `the bench run on ${host}`,
  );
}

function findHandRunStatus(runs, describedRun) {
  if (runs.some(hasFailed)) {
    return describeFailedStatus(`${describedRun} in Verified locally`);
  }
  return describeShownStatus(
    haveAllPassed(runs) ? `${describedRun} in Verified locally` : null,
  );
}

function listCurrentComparedRuns(context, scenario) {
  return listComparedRuns(context).filter(
    ({ item, compared }) =>
      compared.scenario === scenario && !isStale(context, item),
  );
}

function listComparedRuns(context) {
  return context.evidence
    .filter((item) => item.kind === SCENARIO_COMPARISON_KIND)
    .flatMap((item) =>
      (findProvenItem(context, item)?.scenarios ?? []).map((compared) => ({
        item,
        compared,
      })),
    );
}

function describePassedScenario(context, { item }) {
  const capturedAt = shortenCommit(item.commit);
  if (isCapturedAt(item, context.headSha)) {
    return `passing at head, ${capturedAt}, in the scenario comparison`;
  }
  return `passing at ${capturedAt} in the scenario comparison, and nothing it plays has changed since`;
}

function describeFailedScenario(context, { item, compared }) {
  const verb =
    compared.outcome === SCENARIO_OUTCOMES.unplayedAtHead
      ? 'did not play'
      : 'fails';
  return `${compared.scenario} ${verb} at ${describeCapturedAt(context, item)} in the scenario comparison`;
}

function describeCapturedAt(context, item) {
  const capturedAt = shortenCommit(item.commit);
  return isCapturedAt(item, context.headSha)
    ? `head, ${capturedAt},`
    : capturedAt;
}

function findCapturedRecording(context, id) {
  return context.evidence.find(
    (item) => item.kind === 'terminal' && item.id === id,
  );
}

function findRecordingStatus(context, id) {
  const recording = findCapturedRecording(context, id);
  const exitCode =
    context.evidenceData[recording?.files?.data]?.exitCode ?? null;
  if (!recording || exitCode === null || isStale(context, recording)) {
    return describeShownStatus(null);
  }
  const capturedAt = describeCapturedAt(context, recording);
  const outcome = `exited ${exitCode} at ${capturedAt} in the terminal recording ${id}`;
  return exitCode === 0
    ? describeShownStatus(outcome)
    : describeFailedStatus(outcome);
}

function findCurrentRedGreenRun(context, specPath) {
  const redGreenItems = context.evidence.filter(
    (item) => item.kind === 'red-green' && !isStale(context, item),
  );
  for (const item of redGreenItems) {
    const spec = findProvenItem(context, item)?.specs.find(
      (candidate) =>
        candidate.spec === specPath &&
        candidate.verdict !== VERDICTS.failsAtHead,
    );
    if (spec) return describeGreenRun(context, item);
  }
  return null;
}

function describeGreenRun(context, item) {
  const capturedAt = shortenCommit(item.commit);
  if (isCapturedAt(item, context.headSha))
    return `green at head, ${capturedAt}, in the red-green run`;
  return `green at ${capturedAt} in the red-green run, and nothing it runs has changed since`;
}

// Only a run some safety proof counts on is worth telling the author about.
function listUncountedRuns(context) {
  return listRunsNamed(context)
    .filter(({ result }) => result !== RUN_RESULTS.passed)
    .map((run) => ({
      runKind: run.runKind,
      name: run.name,
      bullet: describeCheckBriefly(run.text),
      hasFailed: hasFailed(run),
    }));
}

function listRunsNamed(context) {
  const proofs = listSafetyProofs(context);
  const isInProof = (name) => proofs.some((proof) => holdsName(proof, name));
  return [
    ...listHostNames(context)
      .filter(isInProof)
      .flatMap((host) => listBenchRunsOn(context, host)),
    ...listScenarioNames(context)
      .filter(isInProof)
      .flatMap((scenario) => listScenarioRunsByHand(context, scenario)),
  ];
}

// With evidence for something it names, a proof still planned looks proven to its author, so the draft says why it is not.
function listUnprovenProofs(context) {
  return listSafetyProofs(context).flatMap((proof) => {
    const { shownBy, failedBy, problems, hasEvidence } =
      judgeProofOnPullRequest(context, proof);
    const isPlanned = !shownBy && !failedBy;
    const isSurprising =
      isPlanned && (hasEvidence || holdsSpecRun(context, proof));
    return isSurprising ? [{ proof, problems }] : [];
  });
}

function holdsSpecRun(context, proof) {
  return listSpecsRun(context).some((spec) =>
    holdsName(proof, spec.split('/').at(-1)),
  );
}

function listBenchRunsOn(context, host) {
  return listRunsOf(BENCH_RUN, host, listVerifiedItems(context));
}

function listScenarioRunsByHand(context, scenario) {
  return listRunsOf(
    SCENARIO_RUN,
    scenario,
    listVerifiedItems(context),
    context.project.scenarios?.runCommand,
  );
}

function listVerifiedItems(context) {
  return listReportItems(
    readSection(context.pullRequest.body, 'Verified locally'),
  );
}

function narrateProofs(proofs) {
  const shown = proofs.filter((proof) => proof.shownBy !== null);
  const failed = proofs.filter(isFailedProof);
  const planned = proofs.filter(isPlannedProof);
  return [
    shown.length > 0
      ? `Proven by ${shown.map((proof) => `${proof.proof} (${proof.shownBy})`).join('; ')}.`
      : '',
    failed.length > 0
      ? `Failed: ${failed.map((proof) => `${proof.proof} (${proof.failedBy})`).join('; ')}.`
      : '',
    planned.length > 0
      ? `To be proven by ${planned.map((proof) => proof.proof).join('; ')}: the plan names it, but the PR does not show it ran yet.`
      : '',
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

function readCheckBullets(context) {
  return readBullets(
    readSection(context.pullRequest.body, 'Verified locally'),
  ).filter(isCheckBullet);
}

// The gate is shown from GitHub's check at head, never from the body's prose, which may describe an older commit.
function buildVerifiedScenes(context) {
  const checks = readCheckBullets(context)
    .filter(
      (bullet) =>
        !isGateCheck(bullet) && readCheck(bullet) !== CHECK_READINGS.notMade,
    )
    .map(describeCheck);
  const gate = context.gate ? describeGatePassed(context.gate) : null;
  const roundCap = findReviewRoundCap(context.plan);
  const reviewNote = describeReviewState(context.comments, roundCap).isCapped
    ? `Review stopped at the round-${roundCap} cap`
    : null;
  if (checks.length === 0 && !gate && !reviewNote) return [];
  const parts =
    checks.length === 0 ? [[]] : splitIntoChunks(checks, CHECKS_PER_SCENE);
  return parts.map((checksShown, part) =>
    createScene({
      id: `verified${part === 0 ? '' : `-${part + 1}`}`,
      act: ACTS.proof,
      layout: 'verified',
      onScreen: describeVerifiedHeadline(gate, checksShown),
      narration: [
        part === 0 && gate ? gate : '',
        part === 0 && reviewNote
          ? `${reviewNote}: its last blocking and important findings were fixed, but no further round reviewed those fixes.`
          : '',
        ...checksShown.map((check) => `${check.lead}. ${check.detail}`.trim()),
      ]
        .filter((sentence) => sentence !== '')
        .join(' '),
      evidence: [
        ...(part === 0 && context.gate ? [referToGate(context)] : []),
        ...(checksShown.length > 0
          ? [referToPullRequest(context, 'Verified locally')]
          : []),
      ],
      content: {
        gate: part === 0 ? gate : null,
        gateUrl: part === 0 ? (context.gate?.url ?? null) : null,
        reviewNote: part === 0 ? reviewNote : null,
        checks: checksShown,
      },
    }),
  );
}

function describeVerifiedHeadline(gate, checksShown) {
  if (!gate) return 'Checked for real';
  if (checksShown.length === 0) return 'The gate passes at head';
  return 'The gate passes at head, and it was checked for real';
}

function describeGatePassed(gate) {
  return `GitHub’s gate check passed at ${shortenCommit(gate.commit)}.`;
}

function referToGate(context) {
  return {
    id: 'gate',
    kind: 'gate',
    commit: context.gate.commit,
    isStale: !isCapturedAt({ commit: context.gate.commit }, context.headSha),
  };
}

// A check is written as a sentence; a lower-case bullet details the check above it, such as a failing test's name.
function isCheckBullet(bullet) {
  return CHECK_START.test(readBoldLead(bullet) ?? bullet);
}

function listChecksRead(context, reading) {
  return readCheckBullets(context)
    .filter((bullet) => readCheck(bullet) === reading)
    .map(describeCheckBriefly);
}

function describeCheckBriefly(bullet) {
  return limitWords(toPlainText(bullet), CHECK_WORDS_AT_MOST);
}

function isGateCheck(bullet) {
  return GATE_CHECK.test(readBoldLead(bullet) ?? bullet);
}

function describeCheck(bullet) {
  const lead = readBoldLead(bullet);
  const rest = dropBoldLead(bullet);
  return {
    lead: toPlainText(lead ?? readFirstSentence(bullet)).replace(/[.:]$/, ''),
    detail: lead ? readFirstSentence(rest.split('\n')[0]) : '',
    isBench: opensAsRun(BENCH_RUN, bullet),
  };
}

function readFirstSentence(markdown) {
  return splitSentences(toPlainText(markdown))[0] ?? '';
}

function buildReviewScenes(context) {
  const findings = listHardeningFindings(context.comments);
  if (findings.length === 0) return [];
  const onScreen = describeFindingCount(findings);
  return splitIntoChunks(findings, FINDINGS_PER_SCENE).map(
    (findingsShown, part, parts) =>
      createScene({
        id: `review${part === 0 ? '' : `-${part + 1}`}`,
        act: ACTS.hardened,
        layout: 'review',
        onScreen,
        narration: findingsShown.map(narrateFinding).join(' '),
        evidence: [
          ...new Set(findingsShown.map((finding) => finding.round)),
        ].map((round) => ({
          id: `review-round-${round}`,
          kind: 'review',
          commit: null,
          isStale: false,
        })),
        content: {
          part: part + 1,
          partCount: parts.length,
          findings: findingsShown,
        },
      }),
  );
}

function describeFindingCount(findings) {
  const counts = ['blocking', 'important']
    .map((rating) => ({
      rating,
      count: findings.filter((finding) => finding.rating === rating).length,
    }))
    .filter(({ count }) => count > 0)
    .map(({ rating, count }) => `${count} ${rating}`);
  const isAllFixed = findings.every(
    (finding) => finding.outcome === OUTCOMES.fixed,
  );
  const noun = findings.length === 1 ? 'finding' : 'findings';
  return `${counts.join(' and ')} ${noun}, ${isAllFixed ? 'fixed' : 'answered'} in review`;
}

function narrateFinding(finding) {
  const where = finding.location ? ` in ${finding.location}` : '';
  return `Round ${finding.round}, ${finding.rating}${where}: ${finding.problem} ${narrateAnswer(finding)}`;
}

function narrateAnswer(finding) {
  const label = ANSWER_LABELS[finding.outcome];
  if (!label) return UNANSWERED_TEXT;
  return `${label}: ${finding.fix}`;
}

function buildNextScenes(context) {
  const steps = readBullets(
    readSection(context.pullRequest.body, 'After merge'),
  )
    .slice(0, NEXT_STEPS_AT_MOST)
    .map((bullet) => toPlainText(bullet));
  if (steps.length === 0) return [];
  return [
    createScene({
      id: 'next',
      act: ACTS.next,
      layout: 'next',
      onScreen: 'After merge',
      narration: steps.join(' '),
      evidence: [referToPullRequest(context, 'After merge')],
      content: {
        steps: steps.map((step) =>
          limitToSentences(step, NEXT_STEP_WORDS_AT_MOST),
        ),
      },
    }),
  ];
}

function splitIntoChunks(list, size) {
  const chunks = [];
  for (let start = 0; start < list.length; start += size) {
    chunks.push(list.slice(start, start + size));
  }
  return chunks;
}

export function findWordyScenes(storyboard) {
  return storyboard.scenes.filter(
    (scene) => countWords(scene.onScreen) > ON_SCREEN_WORDS_AT_MOST,
  );
}
