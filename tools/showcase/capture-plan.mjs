import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fetchPlan } from './plan-comment.mjs';
import { assertValidPlan } from './showcase-plan.mjs';
import { findProjectRoot } from '../config/project-root.mjs';

const CLOSING_KEYWORD = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/i;

export function findClosedIssue(pullRequestBody) {
  const closingReference = CLOSING_KEYWORD.exec(pullRequestBody ?? '');
  return closingReference ? Number(closingReference[1]) : null;
}

export function selectEvidence(plan, kind) {
  return plan.evidence.filter((item) => item.kind === kind);
}

export async function readCapturePlan({ pullRequest, planFile }) {
  if (planFile) {
    return assertValidPlan(JSON.parse(readFileSync(planFile, 'utf8')));
  }
  const issue = findClosedIssue(readPullRequestBody(pullRequest));
  if (issue === null) {
    throw new Error(
      `PR #${pullRequest} has no "Closes #N" in its body, so its plan cannot be found. Pass --plan <file>.`,
    );
  }
  return fetchPlan(issue);
}

function readPullRequestBody(pullRequest) {
  return execFileSync(
    'gh',
    ['pr', 'view', String(pullRequest), '--json', 'body', '--jq', '.body'],
    { cwd: findProjectRoot(), encoding: 'utf8' },
  );
}
