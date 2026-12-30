import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  PLAN_MARKER,
  assertValidPlan,
  findPlanComment,
  hasSizeRating,
  isRatedPlanComment,
  parsePlanComment,
  renderPlanComment,
} from './showcase-plan.mjs';
import {
  findProjectPlanProblems,
  findProjectPlanWarnings,
} from './project-plan-rules.mjs';
import { describeAgents } from './plan-agents.mjs';
import { describeBuildReadiness } from './design-check.mjs';
import { findMissingLesson } from './plan-lesson.mjs';
import { keepTrustedComments } from './trusted-comments.mjs';
import { loadProjectConfig } from '../config/project-config.mjs';
import { findProjectRoot } from '../config/project-root.mjs';

const MAXIMUM_GH_OUTPUT_BYTES = 64 * 1024 * 1024;
const NOT_A_USER = /is not a user \(HTTP 404\)/;
const NEEDS_PUSH_ACCESS = /Must have push access/;
const REPAIR_HINT =
  'Copy the JSON block from that comment into a file, fix or add what is named, then run ptah plan check and ptah plan post on it.';

const RATING_NEEDED =
  'size is missing: rate the issue small, normal or large, with a one-line reason, as step 5 of the ptah:plan-showcase skill says';

const USAGE = `Usage:
  ptah plan check <plan.json>             validate for this project, and warn about pages, routes and scenarios this checkout lacks
  ptah plan render <plan.json>            print the comment the plan becomes
  ptah plan post <issue> <plan.json>      post the plan on the issue, or update its plan comment
  ptah plan read <issue>                  print the issue's plan as JSON
  ptah plan agents <issue>                print the ptah agent to start for the build, the design check and each review round
  ptah plan ready <issue>                 fail unless the build can start: a large issue's design must be checked first`;

const COMMANDS = {
  check: { argumentCount: 1, run: checkPlanFile },
  render: { argumentCount: 1, run: renderPlanFile },
  post: { argumentCount: 2, run: postPlanFile },
  read: { argumentCount: 1, run: printIssuePlan },
  agents: { argumentCount: 1, run: printIssueAgents },
  ready: { argumentCount: 1, run: requireReadyToBuild },
};

export function parseArguments(commandLine) {
  const [commandName, ...commandArguments] = commandLine;
  const command = COMMANDS[commandName];
  if (!command || commandArguments.length !== command.argumentCount) {
    throw new Error(USAGE);
  }
  return { command, commandArguments };
}

export async function publishPlan(issueNumber, plan, issueComments) {
  if (plan.issue !== issueNumber) {
    throw new Error(`the plan is for #${plan.issue}, not #${issueNumber}`);
  }
  const body = renderPlanComment(plan);
  const existingComment = findPlanComment(
    await issueComments.list(issueNumber),
  );
  if (!hasSizeRating(plan) && isRatingNeeded(existingComment)) {
    throw new Error(RATING_NEEDED);
  }
  if (existingComment) {
    await issueComments.update(existingComment.id, body);
    return { action: 'updated', commentId: existingComment.id };
  }
  const createdComment = await issueComments.create(issueNumber, body);
  return { action: 'posted', commentId: createdComment.id };
}

function isRatingNeeded(existingComment) {
  return !existingComment || isRatedPlanComment(existingComment.body);
}

export async function fetchPlan(
  issueNumber,
  issueComments = gitHubIssueComments,
) {
  const plan = await fetchPlanIfAny(issueNumber, issueComments);
  if (!plan) {
    throw new Error(
      `#${issueNumber} has no comment starting with ${PLAN_MARKER}`,
    );
  }
  return plan;
}

export async function fetchPlanIfAny(
  issueNumber,
  issueComments = gitHubIssueComments,
) {
  const planComment = findPlanComment(await issueComments.list(issueNumber));
  if (!planComment) return null;
  try {
    return parsePlanComment(planComment.body);
  } catch (error) {
    throw new Error(
      `#${issueNumber}'s plan comment cannot be used: ${error.message}\n${REPAIR_HINT}`,
    );
  }
}

export const gitHubIssueComments = {
  list: async (issueNumber) =>
    keepTrustedComments(listEveryonesComments(issueNumber), {
      readPermission,
      warn: (message) => console.error(`warning: ${message}`),
    }),
  create: async (issueNumber, body) =>
    callGitHub(
      [
        'api',
        '-X',
        'POST',
        `repos/{owner}/{repo}/issues/${issueNumber}/comments`,
        '--input',
        '-',
      ],
      { body },
    ),
  update: async (commentId, body) =>
    callGitHub(
      [
        'api',
        '-X',
        'PATCH',
        `repos/{owner}/{repo}/issues/comments/${commentId}`,
        '--input',
        '-',
      ],
      { body },
    ),
};

function listEveryonesComments(issueNumber) {
  return readGitHubLines([
    'api',
    '--paginate',
    `repos/{owner}/{repo}/issues/${issueNumber}/comments`,
    '--jq',
    '.[] | {id, body, url: .html_url, author: (.user.login // "ghost"), authorAssociation: .author_association} | @json',
  ]);
}

// GitHub answers "none" for an app's bot, whatever the app may do, and tells only people who can write to the repository.
function readPermission(login) {
  try {
    return runGitHub(
      [
        'api',
        `repos/{owner}/{repo}/collaborators/${encodeURIComponent(login)}/permission`,
        '--jq',
        '.permission',
      ],
      undefined,
      'pipe',
    ).trim();
  } catch (error) {
    const reason = (error.stderr ?? '').trim() || error.message;
    if (NOT_A_USER.test(reason)) return 'none';
    throw new Error(
      NEEDS_PUSH_ACCESS.test(reason)
        ? `${reason}. Sign gh in as somebody who can write to it`
        : reason,
    );
  }
}

// gh pr edit fails in a repo that still has classic Projects, so the REST API reads and writes the description.
export const gitHubDescriptions = {
  read: async (pullRequest) =>
    callGitHub(['api', `repos/{owner}/{repo}/pulls/${pullRequest}`]).body ?? '',
  write: async (pullRequest, body) =>
    callGitHub(
      [
        'api',
        '-X',
        'PATCH',
        `repos/{owner}/{repo}/pulls/${pullRequest}`,
        '--input',
        '-',
      ],
      { body },
    ),
};

function callGitHub(ghArguments, requestBody) {
  return JSON.parse(runGitHub(ghArguments, requestBody));
}

// One JSON value per line, because --paginate prints each page's array separately.
function readGitHubLines(ghArguments) {
  return runGitHub(ghArguments)
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line));
}

function runGitHub(ghArguments, requestBody, errorOutput = 'inherit') {
  return execFileSync('gh', ghArguments, {
    cwd: findProjectRoot(),
    encoding: 'utf8',
    input: requestBody === undefined ? undefined : JSON.stringify(requestBody),
    maxBuffer: MAXIMUM_GH_OUTPUT_BYTES,
    stdio: ['pipe', 'pipe', errorOutput],
  });
}

function readPlanFile(planFile) {
  return assertValidPlan(parsePlanFile(planFile));
}

function readNewPlanFile(planFile) {
  const plan = readPlanFile(planFile);
  const problems = findMissingLesson(plan);
  if (problems.length === 0) return plan;
  throw new Error(
    `the showcase plan is not complete:\n- ${problems.join('\n- ')}`,
  );
}

function parsePlanFile(planFile) {
  try {
    return JSON.parse(readFileSync(planFile, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${planFile} as JSON: ${error.message}`);
  }
}

async function checkPlanFile(planFile) {
  const plan = readNewPlanFile(planFile);
  const config = await loadProjectConfig();
  for (const warning of findProjectPlanWarnings(plan, config)) {
    console.warn(`warning: ${warning}. Fine only if the issue adds it.`);
  }
  if (!hasSizeRating(plan)) {
    console.warn(
      `warning: ${RATING_NEEDED}. Fine only for a plan already on its issue.`,
    );
  }
  const problems = findProjectPlanProblems(plan, config);
  if (problems.length > 0) {
    throw new Error(
      `the showcase plan does not fit ${config.name}:\n- ${problems.join('\n- ')}`,
    );
  }
  console.log(`The plan for #${plan.issue} is valid.`);
}

function renderPlanFile(planFile) {
  process.stdout.write(renderPlanComment(readPlanFile(planFile)));
}

async function postPlanFile(issueArgument, planFile) {
  const issueNumber = parseIssueNumber(issueArgument);
  const outcome = await publishPlan(
    issueNumber,
    readNewPlanFile(planFile),
    gitHubIssueComments,
  );
  console.log(
    `The plan was ${outcome.action} on #${issueNumber}, as comment ${outcome.commentId}.`,
  );
}

async function printIssuePlan(issueArgument) {
  const plan = await fetchPlan(parseIssueNumber(issueArgument));
  console.log(JSON.stringify(plan, null, 2));
}

async function printIssueAgents(issueArgument) {
  console.log(describeAgents(await fetchPlan(parseIssueNumber(issueArgument))));
}

async function requireReadyToBuild(issueArgument) {
  const issueNumber = parseIssueNumber(issueArgument);
  const plan = await fetchPlan(issueNumber);
  const readiness = describeBuildReadiness(
    plan,
    await gitHubIssueComments.list(issueNumber),
  );
  if (!readiness.isReady) {
    throw new Error(
      `#${issueNumber} is not ready to build: ${readiness.reason}`,
    );
  }
  console.log(`#${issueNumber} is ready to build: ${readiness.reason}.`);
}

function parseIssueNumber(issueArgument) {
  const issueNumber = Number(issueArgument);
  if (!Number.isInteger(issueNumber) || issueNumber < 1) {
    throw new Error(`"${issueArgument}" is not an issue number`);
  }
  return issueNumber;
}

async function main() {
  const { command, commandArguments } = parseArguments(process.argv.slice(2));
  await command.run(...commandArguments);
}

function isRunAsScript() {
  return import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
}

if (isRunAsScript()) {
  main().catch((error) => {
    console.error(`plan-comment: ${error.message}`);
    process.exit(1);
  });
}
