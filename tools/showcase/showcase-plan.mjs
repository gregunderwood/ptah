import { checkLesson, renderPlannedLesson } from './plan-lesson.mjs';
import { parseCommandLines } from './typed-steps.mjs';

export const PLAN_MARKER = '<!-- showcase-plan -->';
export const PLAN_FENCE_TAG = 'json showcase-plan';
export const PLAN_VERSION = 1;

export const EVIDENCE_KINDS = [
  'screenshots',
  'walkthrough',
  'api-examples',
  'red-green',
  'event-timeline',
  'scenario-comparison',
  'safety',
  'terminal',
];
export const KINDS_OF_WORK = { docsOnly: 'docs-only', code: 'code' };
export const SIZE_RATINGS = {
  small: 'small',
  normal: 'normal',
  large: 'large',
};
export const AGENT_ROLES = ['builder', 'reviewer'];
export const FIRST_REVIEWER_ROLE = 'firstReviewer';
export const MODELS_BY_ROLE = {
  builder: ['sonnet', 'opus'],
  reviewer: ['sonnet', 'opus'],
  [FIRST_REVIEWER_ROLE]: ['fable'],
};
export const REVIEW_ROUND_CAPS = {
  [KINDS_OF_WORK.docsOnly]: 2,
  [KINDS_OF_WORK.code]: 3,
};
export const CAPTURE_TIMINGS = ['pre-review', 'now'];
export const SCREENSHOT_MODES = ['before-after', 'after-only'];
export const COLOR_SCHEMES = ['light', 'dark'];
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const KINDS_TAKING_AN_APP = [
  'screenshots',
  'walkthrough',
  'api-examples',
];

export const STUB_SETUP_PREFIX = 'Stub:';
const STUBBED_STATE_TOOL = "The smoke test's stubbed API";

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LOOKS_LIKE_PATH = /^[\w./-]+\/[\w.-]+$/;
// A clock with no UTC offset would mean another moment on each machine.
const CLOCK =
  /^(?<day>\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;
const VITEST_SPEC = /\.(?:spec|test)\.[cm]?[jt]sx?$/;
const API_PATH_PREFIX = '/';
const SHOWS_A_RATING = /^\s*"size"\s*:|^\*\*Rated /m;
const PLAN_FENCE = new RegExp(
  '```' + PLAN_FENCE_TAG + '\\s*\\r?\\n([\\s\\S]*?)\\r?\\n```',
);

const KIND_LABELS = {
  screenshots: 'Screenshots',
  walkthrough: 'Walkthrough',
  'api-examples': 'API examples',
  'red-green': 'Red-green proof',
  'event-timeline': 'Event timeline',
  'scenario-comparison': 'Scenario comparison',
  safety: 'Safety',
  terminal: 'Terminal',
};

const CAPTURE_TIMING_LABELS = {
  'pre-review': 'before review',
  now: '**now**, before building',
};

const DETAILS_KEYS = {
  screenshots: ['pages', 'mode', 'history', 'clock', 'colorScheme'],
  walkthrough: ['script'],
  'api-examples': ['requests'],
  'red-green': ['specs'],
  safety: ['invariant', 'provenBy'],
  'event-timeline': [],
  'scenario-comparison': ['scenarios'],
  terminal: ['steps'],
};
const PLAN_KEYS = [
  'version',
  'issue',
  'audience',
  'kindOfWork',
  'size',
  'models',
  'noShowcase',
  'story',
  'lesson',
  'evidence',
  'buildObligations',
];
const STORY_KEYS = ['before', 'change', 'why'];
const SIZE_KEYS = ['rating', 'reason'];
const MODEL_CHOICE_KEYS = ['model', 'reason'];
const MODEL_LABELS = { sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' };
const ROLE_LABELS = { builder: 'Builder', reviewer: 'Reviewers' };
const LARGE_ISSUE_ROLE_LABELS = {
  builder: 'Builder',
  [FIRST_REVIEWER_ROLE]: 'Design check and round 1',
  reviewer: 'Later rounds',
};
const LEAST_MODEL_ABOVE_SMALL = 'opus';
const KIND_OF_WORK_LABELS = {
  [KINDS_OF_WORK.docsOnly]: 'Docs-only',
  [KINDS_OF_WORK.code]: 'Code',
};
const EVIDENCE_ITEM_KEYS = [
  'id',
  'kind',
  'app',
  'proves',
  'setup',
  'capture',
  'details',
];
const API_REQUEST_KEYS = ['name', 'method', 'path', 'body', 'expectStatus'];
const ROUTE_PATTERN_SEGMENT = /(^|\/)(:[^/]*|\{[^}]*\})(\/|$)/;

const DETAILS_CHECKERS = {
  screenshots: checkScreenshotDetails,
  walkthrough: checkWalkthroughDetails,
  'api-examples': checkApiExampleDetails,
  'red-green': checkRedGreenDetails,
  safety: checkSafetyDetails,
  'scenario-comparison': checkScenarioComparisonDetails,
  terminal: checkTerminalDetails,
};

const CAPTURE_TOOLS = {
  screenshots: '`ptah screenshots`',
  walkthrough: '`ptah walkthrough`',
  'api-examples': '`ptah api-examples`',
  'red-green': '`ptah red-green`',
  'event-timeline': 'The walkthrough recorder',
  'scenario-comparison': "The adapter's `scenarios.capture` command",
  safety: 'Written up by hand',
  terminal: '`ptah terminal`',
};

const DETAILS_DESCRIBERS = {
  screenshots: describeScreenshots,
  walkthrough: (details) => `the scenes in \`${details.script}\``,
  'api-examples': describeApiExamples,
  'red-green': (details) =>
    `${formatCodeList(details.specs)} fail at the merge-base and pass at head`,
  safety: describeSafety,
  'event-timeline': () =>
    'socket and message events in order, during the walkthrough',
  'scenario-comparison': (details) =>
    `${formatCodeList(details.scenarios)} played on the merge-base and on head, side by side`,
  terminal: (details) =>
    details.steps
      ? 'the commands and their output, with lines spoken at marks in it'
      : 'the commands and their output',
};

export function validatePlan(plan) {
  if (!isPlainObject(plan)) return ['the plan must be a JSON object'];
  return [
    ...checkPlanHeader(plan),
    ...checkKindOfWork(plan),
    ...checkSize(plan.size),
    ...checkModels(plan.models),
    ...checkModelsFitSize(plan),
    ...checkStory(plan.story),
    ...checkLesson(plan.lesson),
    ...checkEvidenceList(plan),
    ...checkBuildObligations(plan.buildObligations),
  ];
}

export function assertValidPlan(plan) {
  const problems = validatePlan(plan);
  if (problems.length > 0) {
    throw new Error(
      `the showcase plan is not valid:\n- ${problems.join('\n- ')}`,
    );
  }
  return plan;
}

export function renderPlanComment(plan) {
  assertValidPlan(plan);
  const readableSections = plan.noShowcase
    ? renderNoShowcase(plan)
    : renderShowcase(plan);
  return (
    [PLAN_MARKER, ...readableSections, renderPlanJson(plan)].join('\n\n') + '\n'
  );
}

export function parsePlanComment(commentBody) {
  return assertValidPlan(readPlanJson(commentBody));
}

function readPlanJson(commentBody) {
  if (!isPlanComment(commentBody)) {
    throw new Error(`the comment does not start with ${PLAN_MARKER}`);
  }
  const fence = PLAN_FENCE.exec(commentBody);
  if (!fence) {
    throw new Error(`the plan comment has no \`\`\`${PLAN_FENCE_TAG} block`);
  }
  return parsePlanJson(fence[1]);
}

function parsePlanJson(planJson) {
  try {
    return JSON.parse(planJson);
  } catch (error) {
    throw new Error(`the plan comment's JSON cannot be read: ${error.message}`);
  }
}

// A comment broken by hand still shows its rating, so repairing it cannot drop one.
export function isRatedPlanComment(commentBody) {
  try {
    return hasSizeRating(readPlanJson(commentBody));
  } catch {
    return SHOWS_A_RATING.test(commentBody);
  }
}

export function isPlanComment(commentBody) {
  return commentBody.trimStart().startsWith(PLAN_MARKER);
}

export function findPlanComment(comments) {
  return comments.find((comment) => isPlanComment(comment.body)) ?? null;
}

export function isDocsOnly(plan) {
  return plan?.kindOfWork === KINDS_OF_WORK.docsOnly;
}

export function hasSizeRating(plan) {
  return plan?.size !== undefined;
}

export function isRatedLarge(plan) {
  return plan?.size?.rating === SIZE_RATINGS.large;
}

export function findReviewRoundCap(plan) {
  return REVIEW_ROUND_CAPS[plan?.kindOfWork] ?? REVIEW_ROUND_CAPS.code;
}

export function isStubbedState(item) {
  return item.setup.startsWith(STUB_SETUP_PREFIX);
}

function checkPlanHeader(plan) {
  const problems = findUnexpectedKeys(plan, PLAN_KEYS, 'the plan');
  if (plan.version !== PLAN_VERSION) {
    problems.push(`version must be ${PLAN_VERSION}`);
  }
  if (!Number.isInteger(plan.issue) || plan.issue < 1) {
    problems.push('issue must be a positive issue number');
  }
  if (!isFilledString(plan.audience)) {
    problems.push('audience must say who the showcase is for');
  }
  if (typeof plan.noShowcase !== 'boolean') {
    problems.push('noShowcase must be true or false');
  }
  return problems;
}

function checkKindOfWork(plan) {
  if (plan.kindOfWork === undefined) {
    return [
      `kindOfWork is missing: say whether the change is ${describeKindsOfWork()}`,
    ];
  }
  if (!Object.values(KINDS_OF_WORK).includes(plan.kindOfWork)) {
    return [`kindOfWork must be ${describeKindsOfWork()}`];
  }
  if (isDocsOnly(plan) && plan.noShowcase !== true) {
    return ['a docs-only plan has no showcase, so noShowcase must be true'];
  }
  return [];
}

function describeKindsOfWork() {
  return Object.values(KINDS_OF_WORK).join(' or ');
}

// A plan posted before ratings has none and still reads; only posting a new plan asks for one.
function checkSize(size) {
  if (size === undefined) return [];
  if (!isPlainObject(size)) return ['size must have a rating and a reason'];
  const problems = findUnexpectedKeys(size, SIZE_KEYS, 'size');
  if (!Object.values(SIZE_RATINGS).includes(size.rating)) {
    problems.push(
      `size.rating must be ${Object.values(SIZE_RATINGS).join(', ')}`,
    );
  }
  if (!isOneLine(size.reason)) {
    problems.push('size.reason must be one line saying why');
  }
  return problems;
}

function checkModelsFitSize(plan) {
  if (!isPlainObject(plan.models)) return [];
  const hasFirstReviewer = plan.models[FIRST_REVIEWER_ROLE] !== undefined;
  if (isRatedLarge(plan) && !hasFirstReviewer) {
    return [
      `a large issue needs models.${FIRST_REVIEWER_ROLE}, on ${MODELS_BY_ROLE[FIRST_REVIEWER_ROLE].join(' or ')}, for its design check and round 1`,
      ...findModelsTooSmall(plan),
    ];
  }
  if (!isRatedLarge(plan) && hasFirstReviewer) {
    return [
      `models.${FIRST_REVIEWER_ROLE} is only for an issue rated large`,
      ...findModelsTooSmall(plan),
    ];
  }
  return findModelsTooSmall(plan);
}

function findModelsTooSmall(plan) {
  const isKnownKind = Object.values(KINDS_OF_WORK).includes(plan.kindOfWork);
  if (!isKnownKind || !needsLargerModels(plan)) return [];
  return AGENT_ROLES.filter(
    (role) => plan.models[role]?.model !== LEAST_MODEL_ABOVE_SMALL,
  ).map(
    (role) =>
      `models.${role}.model must be ${LEAST_MODEL_ABOVE_SMALL} for ${plan.kindOfWork} work rated ${plan.size.rating}`,
  );
}

function needsLargerModels(plan) {
  const isNormalCode =
    plan.size?.rating === SIZE_RATINGS.normal && !isDocsOnly(plan);
  return isRatedLarge(plan) || isNormalCode;
}

function checkModels(models) {
  if (models === undefined) {
    return [
      `models is missing: give a ${AGENT_ROLES.join(' and a ')} model, each ${MODELS_BY_ROLE.builder.join(' or ')} with a one-line reason`,
    ];
  }
  if (!isPlainObject(models)) {
    return [`models must have ${AGENT_ROLES.join(' and ')}`];
  }
  return [
    ...findUnexpectedKeys(models, Object.keys(MODELS_BY_ROLE), 'models'),
    ...listRolesToCheck(models).flatMap((role) =>
      checkModelChoice(models[role], role),
    ),
  ];
}

function listRolesToCheck(models) {
  return models[FIRST_REVIEWER_ROLE] === undefined
    ? AGENT_ROLES
    : [...AGENT_ROLES, FIRST_REVIEWER_ROLE];
}

function checkModelChoice(choice, role) {
  const label = `models.${role}`;
  const allowedModels = MODELS_BY_ROLE[role];
  if (!isPlainObject(choice)) {
    return [
      `${label} is missing: give its model, ${allowedModels.join(' or ')}, and a one-line reason`,
    ];
  }
  const problems = findUnexpectedKeys(choice, MODEL_CHOICE_KEYS, label);
  if (!allowedModels.includes(choice.model)) {
    problems.push(`${label}.model must be ${allowedModels.join(' or ')}`);
  }
  if (!isOneLine(choice.reason)) {
    problems.push(`${label}.reason must be one line saying why`);
  }
  return problems;
}

function checkStory(story) {
  if (!isPlainObject(story)) return ['story must have before, change and why'];
  return [
    ...findUnexpectedKeys(story, STORY_KEYS, 'story'),
    ...STORY_KEYS.filter((part) => !isFilledString(story[part])).map(
      (part) => `story.${part} must be a sentence`,
    ),
  ];
}

function checkEvidenceList(plan) {
  if (!Array.isArray(plan.evidence)) return ['evidence must be a list'];
  if (plan.noShowcase === true && plan.evidence.length > 0) {
    return ['a plan with noShowcase lists no evidence'];
  }
  if (plan.noShowcase === false && plan.evidence.length === 0) {
    return ['a showcase needs at least one evidence item, or noShowcase'];
  }
  return [
    ...findRepeatedIds(plan.evidence),
    ...plan.evidence.flatMap(checkEvidenceItem),
  ];
}

function findRepeatedIds(evidence) {
  const ids = evidence.map((item) => item?.id).filter(isFilledString);
  const repeatedIds = ids.filter(
    (id, position) => ids.indexOf(id) !== position,
  );
  return [...new Set(repeatedIds)].map(
    (id) => `evidence id "${id}" is used more than once`,
  );
}

function checkEvidenceItem(item, position) {
  const label = `evidence[${position}]${isFilledString(item?.id) ? ` (${item.id})` : ''}`;
  if (!isPlainObject(item)) return [`${label} must be an object`];
  const problems = findUnexpectedKeys(item, EVIDENCE_ITEM_KEYS, label);
  if (!isFilledString(item.id) || !KEBAB_CASE.test(item.id)) {
    problems.push(`${label}: id must be kebab-case, such as send-walkthrough`);
  }
  if (!EVIDENCE_KINDS.includes(item.kind)) {
    problems.push(`${label}: kind must be one of ${EVIDENCE_KINDS.join(', ')}`);
  }
  problems.push(...checkItemApp(item, label));
  if (!isFilledString(item.proves)) {
    problems.push(`${label}: proves must say what it proves`);
  }
  if (typeof item.setup !== 'string') {
    problems.push(`${label}: setup must be a string, empty if none is needed`);
  }
  if (!CAPTURE_TIMINGS.includes(item.capture)) {
    problems.push(
      `${label}: capture must be one of ${CAPTURE_TIMINGS.join(', ')}`,
    );
  }
  if (!isPlainObject(item.details)) {
    problems.push(
      `${label}: details must be an object, {} if the kind needs none`,
    );
    return problems;
  }
  if (!EVIDENCE_KINDS.includes(item.kind)) return problems;
  const checkDetails = DETAILS_CHECKERS[item.kind];
  const detailProblems = [
    ...findUnexpectedKeys(item.details, DETAILS_KEYS[item.kind], 'details'),
    ...(checkDetails ? checkDetails(item.details) : []),
  ];
  return [
    ...problems,
    ...detailProblems.map((problem) => `${label}: ${problem}`),
  ];
}

// Left out, an item captures the project's default app, so every plan written before apps had names still reads.
function checkItemApp(item, label) {
  if (item.app === undefined) return [];
  if (!KINDS_TAKING_AN_APP.includes(item.kind)) {
    return [
      `${label}: app is only for ${KINDS_TAKING_AN_APP.join(', ')} items`,
    ];
  }
  if (isFilledString(item.app) && KEBAB_CASE.test(item.app)) return [];
  return [`${label}: app must name one of the project's apps, in kebab-case`];
}

function checkScreenshotDetails(details) {
  const problems = [];
  if (!isListOfFilledStrings(details.pages)) {
    problems.push('details.pages must list at least one page path');
  } else if (details.pages.some(isRoutePattern)) {
    problems.push(
      'details.pages must be concrete paths, such as users/ada, not route patterns',
    );
  }
  if (!SCREENSHOT_MODES.includes(details.mode)) {
    problems.push(`details.mode must be one of ${SCREENSHOT_MODES.join(', ')}`);
  }
  if (typeof details.history !== 'boolean') {
    problems.push('details.history must be true or false');
  }
  if (details.clock !== undefined && !isClock(details.clock)) {
    problems.push(
      'details.clock must be a date and time with its UTC offset, such as 2027-01-01T09:00:00-07:00',
    );
  }
  if (
    details.colorScheme !== undefined &&
    !COLOR_SCHEMES.includes(details.colorScheme)
  ) {
    problems.push(
      `details.colorScheme must be one of ${COLOR_SCHEMES.join(', ')} when given`,
    );
  }
  return problems;
}

function isClock(clock) {
  if (!isFilledString(clock)) return false;
  const day = CLOCK.exec(clock)?.groups.day;
  return Boolean(day && !Number.isNaN(Date.parse(clock)) && isCalendarDay(day));
}

// Date.parse takes 30 February for 2 March.
function isCalendarDay(day) {
  const moment = new Date(`${day}T00:00:00Z`);
  return (
    !Number.isNaN(moment.getTime()) && moment.toISOString().startsWith(day)
  );
}

function checkWalkthroughDetails(details) {
  if (isFilledString(details.script) && LOOKS_LIKE_PATH.test(details.script)) {
    return [];
  }
  return ['details.script must be the path of the walkthrough script'];
}

function checkApiExampleDetails(details) {
  if (!Array.isArray(details.requests) || details.requests.length === 0) {
    return ['details.requests must list at least one request'];
  }
  return details.requests.flatMap(checkApiRequest);
}

function checkApiRequest(request, position) {
  const label = `details.requests[${position}]`;
  if (!isPlainObject(request)) return [`${label} must be an object`];
  const problems = findUnexpectedKeys(request, API_REQUEST_KEYS, label);
  if (!isFilledString(request.name)) problems.push(`${label}: name is missing`);
  if (!HTTP_METHODS.includes(request.method)) {
    problems.push(`${label}: method must be one of ${HTTP_METHODS.join(', ')}`);
  }
  if (
    !isFilledString(request.path) ||
    !request.path.startsWith(API_PATH_PREFIX)
  ) {
    problems.push(`${label}: path must start with ${API_PATH_PREFIX}`);
  }
  if (request.body !== undefined && !isPlainObject(request.body)) {
    problems.push(`${label}: body must be an object when given`);
  }
  if (!isHttpStatus(request.expectStatus)) {
    problems.push(`${label}: expectStatus must be an HTTP status code`);
  }
  return problems;
}

function checkRedGreenDetails(details) {
  const areSpecs =
    isListOfFilledStrings(details.specs) &&
    details.specs.every((spec) => VITEST_SPEC.test(spec));
  return areSpecs
    ? []
    : ['details.specs must list Vitest *.spec.ts or *.test.ts files'];
}

function checkScenarioComparisonDetails(details) {
  return isListOfFilledStrings(details.scenarios)
    ? []
    : ['details.scenarios must list at least one scenario name'];
}

// A typed session keeps its lines in its own steps file; these are for a plain command.
function checkTerminalDetails(details) {
  if (details.steps === undefined) return [];
  if (!isListOfFilledStrings(details.steps)) {
    return ['details.steps must list at least one line, such as "say …"'];
  }
  try {
    parseCommandLines(details.steps.join('\n'));
    return [];
  } catch (error) {
    return [`details.steps ${error.message}`];
  }
}

function checkSafetyDetails(details) {
  const problems = [];
  if (!isFilledString(details.invariant)) {
    problems.push('details.invariant must state the safety property');
  }
  if (!isListOfFilledStrings(details.provenBy)) {
    problems.push(
      'details.provenBy must list the specs or bench runs that prove it',
    );
  }
  return problems;
}

function checkBuildObligations(buildObligations) {
  return isListOfStrings(buildObligations)
    ? []
    : ['buildObligations must be a list of sentences, empty if none'];
}

function renderShowcase(plan) {
  return [
    '## Showcase plan',
    `For ${plan.audience}. Decided before building, so the implementation builds what the evidence needs.`,
    renderStory(plan.story),
    ...renderCycle(plan),
    ...renderPlannedLesson(plan.lesson),
    '### Evidence',
    renderEvidenceTable(plan.evidence),
    '### Capture now',
    renderCaptureNow(plan.evidence),
    '### Build obligations',
    renderBulletList(
      plan.buildObligations,
      'None: the evidence needs nothing beyond the change itself.',
    ),
  ];
}

function renderNoShowcase(plan) {
  return [
    '## Showcase plan: no showcase',
    `For ${plan.audience}. This change has nothing to show beyond its diff and the gate, so no evidence is captured.`,
    renderStory(plan.story),
    ...renderCycle(plan),
  ];
}

function renderCycle(plan) {
  const summary = [
    plan.noShowcase ? 'No presentation' : 'A presentation once review ends',
    `at most ${findReviewRoundCap(plan)} review rounds`,
    describeReviewers(plan),
  ].join(', ');
  const roleLabels = isRatedLarge(plan) ? LARGE_ISSUE_ROLE_LABELS : ROLE_LABELS;
  const roles = Object.entries(roleLabels).map(([role, label]) => {
    const choice = plan.models[role];
    return `- **${label} on ${MODEL_LABELS[choice.model]}.** ${choice.reason}`;
  });
  return [
    '### Cycle',
    `**${KIND_OF_WORK_LABELS[plan.kindOfWork]}.** ${summary}.`,
    ...renderSize(plan),
    roles.join('\n'),
  ];
}

function describeReviewers({ models }) {
  const laterReviewers = MODEL_LABELS[models.reviewer.model];
  const firstReviewer = models[FIRST_REVIEWER_ROLE];
  if (!firstReviewer) return `reviewers on ${laterReviewers}`;
  return `round 1 on ${MODEL_LABELS[firstReviewer.model]} and later rounds on ${laterReviewers}`;
}

function renderSize(plan) {
  if (!hasSizeRating(plan)) return [];
  const designCheck = isRatedLarge(plan)
    ? ' Its design is checked on this issue before any code.'
    : '';
  return [`**Rated ${plan.size.rating}.** ${plan.size.reason}${designCheck}`];
}

function renderStory(story) {
  return [
    `**Before:** ${story.before}`,
    `**The change:** ${story.change}`,
    `**Why it matters:** ${story.why}`,
  ].join('\n\n');
}

function renderEvidenceTable(evidence) {
  const rows = evidence.map((item) =>
    [
      `\`${item.id}\``,
      KIND_LABELS[item.kind],
      item.proves,
      describeCapture(item),
      item.setup === '' ? 'None' : item.setup,
      CAPTURE_TIMING_LABELS[item.capture],
    ]
      .map(escapeTableCell)
      .join(' | '),
  );
  return [
    '| Id | Kind | Proves | Captured by | Setup | When |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row} |`),
  ].join('\n');
}

function renderCaptureNow(evidence) {
  const capturedNow = evidence
    .filter((item) => item.capture === 'now')
    .map((item) => `\`${item.id}\`: ${item.proves}`);
  return renderBulletList(
    capturedNow,
    'Nothing: every before state can be rebuilt from the merge-base.',
  );
}

function renderBulletList(lines, whenEmpty) {
  if (lines.length === 0) return whenEmpty;
  return lines.map((line) => `- ${line}`).join('\n');
}

function renderPlanJson(plan) {
  return [
    '<details><summary>The plan as JSON, read by the capture tools</summary>',
    '',
    '```' + PLAN_FENCE_TAG,
    JSON.stringify(plan, null, 2),
    '```',
    '',
    '</details>',
  ].join('\n');
}

function describeCapture(item) {
  const tool = isStubbedState(item)
    ? STUBBED_STATE_TOOL
    : CAPTURE_TOOLS[item.kind];
  const onApp = item.app ? ` on the \`${item.app}\` app` : '';
  return `${tool}${onApp}: ${DETAILS_DESCRIBERS[item.kind](item.details)}`;
}

function describeScreenshots(details) {
  const mode =
    details.mode === 'after-only' ? 'after only' : 'before and after';
  const history = details.history ? ', with seeded history' : '';
  const clock = details.clock ? `, with the clock at ${details.clock}` : '';
  const colorScheme = details.colorScheme
    ? `, in the ${details.colorScheme} colour scheme`
    : '';
  return `${formatCodeList(details.pages)} at desktop and phone, ${mode}${history}${clock}${colorScheme}`;
}

function describeApiExamples(details) {
  return details.requests
    .map(
      (request) =>
        `\`${request.method} ${request.path}\` → ${request.expectStatus}`,
    )
    .join('<br>');
}

function describeSafety(details) {
  return `${details.invariant} Proven by ${details.provenBy.map(formatIfPath).join(', ')}.`;
}

function formatCodeList(entries) {
  return entries.map((entry) => `\`${entry}\``).join(', ');
}

function formatIfPath(proof) {
  return LOOKS_LIKE_PATH.test(proof) ? `\`${proof}\`` : proof;
}

function escapeTableCell(text) {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function findUnexpectedKeys(candidate, allowedKeys, label) {
  return Object.keys(candidate)
    .filter((key) => !allowedKeys.includes(key))
    .map((key) =>
      allowedKeys.length === 0
        ? `${label} must be {} for this kind, but has ${key}`
        : `${label} has ${key}, but takes only ${allowedKeys.join(', ')}`,
    );
}

function isRoutePattern(pagePath) {
  return ROUTE_PATTERN_SEGMENT.test(pagePath);
}

function isPlainObject(candidate) {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    !Array.isArray(candidate)
  );
}

function isFilledString(candidate) {
  return typeof candidate === 'string' && candidate.trim() !== '';
}

function isOneLine(candidate) {
  return isFilledString(candidate) && !candidate.includes('\n');
}

function isListOfStrings(candidate) {
  return (
    Array.isArray(candidate) &&
    candidate.every((entry) => typeof entry === 'string')
  );
}

function isListOfFilledStrings(candidate) {
  return (
    Array.isArray(candidate) &&
    candidate.length > 0 &&
    candidate.every(isFilledString)
  );
}

function isHttpStatus(candidate) {
  return Number.isInteger(candidate) && candidate >= 100 && candidate <= 599;
}
