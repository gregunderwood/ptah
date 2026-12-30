import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fetchPlan, parseArguments, publishPlan } from './plan-comment.mjs';
import { renderPlanComment } from './showcase-plan.mjs';

const ISSUE = 259;

function buildPlan(
  change = 'A skill plans the evidence when an issue starts.',
) {
  return {
    version: 1,
    issue: ISSUE,
    size: { rating: 'small', reason: 'One skill and one small tool.' },
    audience: 'developers and product owners',
    kindOfWork: 'code',
    models: {
      builder: { model: 'opus', reason: 'A new skill and its tool.' },
      reviewer: { model: 'sonnet', reason: 'No safety path is touched.' },
    },
    noShowcase: false,
    story: {
      before: 'Evidence was decided at the PR.',
      change,
      why: 'Too late to build for.',
    },
    evidence: [
      {
        id: 'plan-on-an-issue',
        kind: 'terminal',
        proves: 'The plan posts and reads back.',
        setup: '',
        capture: 'pre-review',
        details: {},
      },
    ],
    buildObligations: [],
  };
}

function buildUnratedPlan(change) {
  const olderPlan = buildPlan(change);
  delete olderPlan.size;
  return olderPlan;
}

function createFakeIssueComments(existingComments) {
  const fake = {
    comments: [...existingComments],
    list: async () => fake.comments,
    create: async (issueNumber, body) => {
      const created = { id: 100 + fake.comments.length, body };
      fake.comments.push(created);
      return created;
    },
    update: async (commentId, body) => {
      fake.comments.find((comment) => comment.id === commentId).body = body;
    },
  };
  return fake;
}

describe('parseArguments', () => {
  it('takes each command with its own arguments', () => {
    assert.equal(
      parseArguments(['post', '259', 'plan.json']).commandArguments.length,
      2,
    );
    assert.equal(parseArguments(['read', '259']).commandArguments[0], '259');
  });

  it('refuses an unknown command or the wrong number of arguments', () => {
    assert.throws(() => parseArguments(['delete', '259']), /Usage/);
    assert.throws(() => parseArguments(['post', '259']), /Usage/);
  });
});

describe('publishPlan', () => {
  it('posts a new comment on an issue without a plan', async () => {
    const issueComments = createFakeIssueComments([{ id: 1, body: 'First!' }]);
    const outcome = await publishPlan(ISSUE, buildPlan(), issueComments);
    assert.equal(outcome.action, 'posted');
    assert.equal(issueComments.comments.length, 2);
  });

  it('updates the plan comment on a rerun, so the issue keeps one plan', async () => {
    const issueComments = createFakeIssueComments([
      { id: 1, body: 'First!' },
      { id: 2, body: renderPlanComment(buildPlan('An older plan.')) },
    ]);
    const outcome = await publishPlan(ISSUE, buildPlan(), issueComments);
    assert.deepEqual(outcome, { action: 'updated', commentId: 2 });
    assert.equal(issueComments.comments.length, 2);
    assert.match(issueComments.comments[1].body, /A skill plans the evidence/);
  });

  it('refuses a new plan with no size rating', async () => {
    const issueComments = createFakeIssueComments([]);
    await assert.rejects(
      publishPlan(ISSUE, buildUnratedPlan(), issueComments),
      /size is missing: rate the issue small, normal or large/,
    );
    assert.equal(issueComments.comments.length, 0);
  });

  it('updates a plan posted before ratings without asking for one', async () => {
    const issueComments = createFakeIssueComments([
      { id: 2, body: renderPlanComment(buildUnratedPlan('An older plan.')) },
    ]);
    const outcome = await publishPlan(ISSUE, buildUnratedPlan(), issueComments);
    assert.equal(outcome.action, 'updated');
  });

  it('refuses an update that drops the rating', async () => {
    const issueComments = createFakeIssueComments([
      { id: 2, body: renderPlanComment(buildPlan()) },
    ]);
    await assert.rejects(
      publishPlan(ISSUE, buildUnratedPlan(), issueComments),
      /size is missing/,
    );
  });

  it('refuses to post a plan written for another issue', async () => {
    await assert.rejects(
      publishPlan(244, buildPlan(), createFakeIssueComments([])),
      /the plan is for #259, not #244/,
    );
  });

  it('refuses an invalid plan before touching the issue', async () => {
    const issueComments = createFakeIssueComments([]);
    await assert.rejects(
      publishPlan(ISSUE, { ...buildPlan(), evidence: [] }, issueComments),
      /at least one evidence item/,
    );
    assert.equal(issueComments.comments.length, 0);
  });
});

describe('fetchPlan', () => {
  it('reads a plan posted before ratings', async () => {
    const issueComments = createFakeIssueComments([
      { id: 2, body: renderPlanComment(buildUnratedPlan()) },
    ]);
    assert.deepEqual(await fetchPlan(ISSUE, issueComments), buildUnratedPlan());
  });

  it("reads the plan back from the issue's comments", async () => {
    const issueComments = createFakeIssueComments([
      { id: 2, body: renderPlanComment(buildPlan()) },
    ]);
    assert.deepEqual(await fetchPlan(ISSUE, issueComments), buildPlan());
  });

  it('names the fields an older plan on the issue lacks', async () => {
    const olderPlan = buildPlan();
    delete olderPlan.kindOfWork;
    delete olderPlan.models;
    const olderComment = renderPlanComment(buildPlan()).replace(
      /```json showcase-plan\n[\s\S]*?\n```/,
      '```json showcase-plan\n' + JSON.stringify(olderPlan, null, 2) + '\n```',
    );
    await assert.rejects(
      fetchPlan(
        ISSUE,
        createFakeIssueComments([{ id: 2, body: olderComment }]),
      ),
      /#259's plan comment cannot be used: the showcase plan is not valid:\n- kindOfWork is missing[\s\S]*models is missing[\s\S]*Copy the JSON block/,
    );
  });

  it('says so when the issue has no plan', async () => {
    await assert.rejects(
      fetchPlan(ISSUE, createFakeIssueComments([])),
      /#259 has no comment starting with/,
    );
  });
});
