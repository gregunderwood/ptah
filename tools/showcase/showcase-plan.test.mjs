import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PLAN_MARKER,
  findPlanComment,
  findReviewRoundCap,
  isDocsOnly,
  parsePlanComment,
  renderPlanComment,
  validatePlan,
} from './showcase-plan.mjs';

const SAFETY_CODE_MODELS = {
  builder: {
    model: 'opus',
    reason: 'The card, the endpoint and the cut-off checks change together.',
  },
  reviewer: {
    model: 'opus',
    reason:
      'The send claims a cut-off line, a failsafe path the review must check.',
  },
};

const DOCS_ONLY_MODELS = {
  builder: { model: 'sonnet', reason: 'One section of AGENTS.md changes.' },
  reviewer: {
    model: 'sonnet',
    reason: 'The section names a command, not safety code.',
  },
};

function buildPlan(overrides = {}) {
  return {
    version: 1,
    issue: 244,
    audience: 'developers and product owners',
    kindOfWork: 'code',
    models: SAFETY_CODE_MODELS,
    noShowcase: false,
    story: {
      before: 'Configuring a node meant calling the API by hand.',
      change: 'The node page sends its configuration behind a confirmation.',
      why: 'Claiming a contact line is a safety act.',
    },
    evidence: [buildScreenshots()],
    buildObligations: [],
    ...overrides,
  };
}

const LARGE_MODELS = {
  ...SAFETY_CODE_MODELS,
  firstReviewer: {
    model: 'fable',
    reason: 'The design is new and four parts of the project share it.',
  },
};

function rate(rating, reason = 'One card on one page, in a known pattern.') {
  return { rating, reason };
}

function buildLargePlan(overrides = {}) {
  return buildPlan({
    size: rate('large', 'A new way to upgrade, across four parts.'),
    models: LARGE_MODELS,
    ...overrides,
  });
}

function buildScreenshots(overrides = {}) {
  return {
    id: 'configuration-card',
    kind: 'screenshots',
    proves: 'The node page shows each line and its cut-off level.',
    setup: '',
    capture: 'pre-review',
    details: {
      pages: ['nodes/sample-node'],
      mode: 'before-after',
      history: false,
    },
    ...overrides,
  };
}

function buildEvidenceOfEveryKind() {
  return [
    buildScreenshots(),
    {
      id: 'send-walkthrough',
      kind: 'walkthrough',
      proves: 'An operator sends a configuration.',
      setup: 'The fake stack.',
      capture: 'pre-review',
      details: {
        script: 'apps/site-e2e/src/walkthroughs/node-configuration.walk.ts',
      },
    },
    {
      id: 'configuration-api',
      kind: 'api-examples',
      proves: 'The API refuses what the card did not show.',
      setup: '',
      capture: 'pre-review',
      details: {
        requests: [
          {
            name: 'Send',
            method: 'POST',
            path: '/api/nodes/{sample-node}/configuration',
            body: { lines: [] },
            expectStatus: 202,
          },
        ],
      },
    },
    {
      id: 'stale-meter-fix',
      kind: 'red-green',
      proves: 'The spec catches the bug.',
      setup: '',
      capture: 'pre-review',
      details: { specs: ['apps/api/src/app/rules/rules.service.spec.ts'] },
    },
    {
      id: 'nothing-sent-unseen',
      kind: 'safety',
      proves: 'Only seen lines are claimed.',
      setup: '',
      capture: 'pre-review',
      details: {
        invariant: 'No line is claimed unseen.',
        provenBy: [
          'apps/api/src/app/nodes/node-configurations.service.spec.ts',
          'a bench run',
        ],
      },
    },
    {
      id: 'send-events',
      kind: 'event-timeline',
      proves: 'Events in order.',
      setup: '',
      capture: 'pre-review',
      details: {},
    },
    {
      id: 'night-shift',
      kind: 'scenario-comparison',
      proves: 'Less runtime.',
      setup: '',
      capture: 'pre-review',
      details: { scenarios: ['night-shift'] },
    },
    {
      id: 'box-before',
      kind: 'terminal',
      proves: 'The box before.',
      setup: 'host-four',
      capture: 'now',
      details: {},
    },
  ];
}

function buildNoShowcasePlan() {
  return buildPlan({
    issue: 86,
    kindOfWork: 'docs-only',
    models: DOCS_ONLY_MODELS,
    noShowcase: true,
    evidence: [],
    story: {
      before: 'Nx in a worktree could check the main checkout.',
      change: 'AGENTS.md says how to override the workspace root.',
      why: 'A gate that checks the wrong tree passes falsely.',
    },
  });
}

describe('validatePlan', () => {
  it('accepts a plan with an item of every kind', () => {
    assert.deepEqual(
      validatePlan(buildPlan({ evidence: buildEvidenceOfEveryKind() })),
      [],
    );
  });

  it('accepts an item that names the app it captures, and one that leaves it out for the default app', () => {
    const plan = buildPlan({
      evidence: [
        buildScreenshots({ id: 'admin-people', app: 'admin' }),
        buildScreenshots({ id: 'default-app-page' }),
      ],
    });
    assert.deepEqual(validatePlan(plan), []);
  });

  it('refuses an app on a kind that captures no app, and an app name that is not kebab-case', () => {
    const plan = buildPlan({
      evidence: [
        buildScreenshots({ id: 'admin-people', app: 'Admin App' }),
        {
          id: 'listed',
          kind: 'terminal',
          app: 'admin',
          proves: 'It lists.',
          setup: 'node list.mjs',
          capture: 'pre-review',
          details: {},
        },
      ],
    });
    assert.deepEqual(validatePlan(plan), [
      "evidence[0] (admin-people): app must name one of the project's apps, in kebab-case",
      'evidence[1] (listed): app is only for screenshots, walkthrough, api-examples items',
    ]);
  });

  it('accepts a plan that says there is no showcase', () => {
    assert.deepEqual(validatePlan(buildNoShowcasePlan()), []);
  });

  it('refuses a kind the capture tools do not know', () => {
    const problems = validatePlan(
      buildPlan({ evidence: [buildScreenshots({ kind: 'gif' })] }),
    );
    assert.match(problems.join('\n'), /kind must be one of screenshots/);
  });

  it('refuses an id that is not kebab-case', () => {
    const problems = validatePlan(
      buildPlan({ evidence: [buildScreenshots({ id: 'Configuration_Card' })] }),
    );
    assert.match(problems.join('\n'), /id must be kebab-case/);
  });

  it('refuses an id used twice, since the manifest matches items by id', () => {
    const problems = validatePlan(
      buildPlan({ evidence: [buildScreenshots(), buildScreenshots()] }),
    );
    assert.deepEqual(problems, [
      'evidence id "configuration-card" is used more than once',
    ]);
  });

  it('reports an id used three times once, and ignores items without an id', () => {
    const withoutId = buildScreenshots();
    delete withoutId.id;
    const problems = validatePlan(
      buildPlan({
        evidence: [
          buildScreenshots(),
          buildScreenshots(),
          buildScreenshots(),
          withoutId,
          { ...withoutId },
        ],
      }),
    );
    assert.equal(
      problems.filter((problem) => problem.includes('more than once')).length,
      1,
    );
    assert.doesNotMatch(problems.join('\n'), /"undefined"/);
  });

  it('refuses a details key its kind does not take, such as a misspelling', () => {
    const misspelt = buildScreenshots({
      details: {
        pages: ['nodes/sample-node'],
        mode: 'before-after',
        history: false,
        histroy: true,
      },
    });
    assert.deepEqual(validatePlan(buildPlan({ evidence: [misspelt] })), [
      'evidence[0] (configuration-card): details has histroy, but takes only pages, mode, history, clock, colorScheme',
    ]);
  });

  it('refuses details on a kind that takes none', () => {
    const timeline = buildEvidenceOfEveryKind().find(
      (item) => item.kind === 'event-timeline',
    );
    timeline.details = { pages: ['x'] };
    assert.match(
      validatePlan(buildPlan({ evidence: [timeline] })).join('\n'),
      /details must be \{\} for this kind, but has pages/,
    );
  });

  it('takes a plain command’s lines on a terminal item, and refuses a step that types', () => {
    const terminal = buildEvidenceOfEveryKind()[7];
    const validateSteps = (steps) =>
      validatePlan(
        buildPlan({ evidence: [{ ...terminal, details: { steps } }] }),
      ).join('\n');
    assert.equal(
      validateSteps(['say It is built.', 'timelapse Built', 'say It is done.']),
      '',
    );
    assert.match(
      validateSteps(['say It is built.', 'type make']),
      /details\.steps line 2: type is for a typed session/,
    );
    assert.match(
      validateSteps([]),
      /details\.steps must list at least one line/,
    );
  });

  it('refuses a scenario comparison that names no scenarios', () => {
    const scenarioComparison = buildEvidenceOfEveryKind()[6];
    for (const details of [
      {},
      { scenarios: [] },
      { scenarios: 'night-shift' },
    ]) {
      scenarioComparison.details = details;
      assert.deepEqual(
        validatePlan(buildPlan({ evidence: [scenarioComparison] })),
        [
          'evidence[0] (night-shift): details.scenarios must list at least one scenario name',
        ],
      );
    }
  });

  it('accepts a scenario this checkout lacks, since the issue may add it', () => {
    const scenarioComparison = buildEvidenceOfEveryKind()[6];
    scenarioComparison.details = { scenarios: ['night-shift', 'heat-wave'] };
    assert.deepEqual(
      validatePlan(buildPlan({ evidence: [scenarioComparison] })),
      [],
    );
  });

  it('refuses a key an API request does not take', () => {
    const apiExamples = buildEvidenceOfEveryKind()[2];
    apiExamples.details.requests[0].headers = {};
    assert.match(
      validatePlan(buildPlan({ evidence: [apiExamples] })).join('\n'),
      /requests\[0\] has headers/,
    );
  });

  function checkScreenshotConditions(conditions) {
    return validatePlan(
      buildPlan({
        evidence: [
          buildScreenshots({
            details: {
              pages: ['nodes/sample-node'],
              mode: 'after-only',
              history: false,
              ...conditions,
            },
          }),
        ],
      }),
    ).join('\n');
  }

  it('takes a screenshots item’s clock and colour scheme', () => {
    for (const clock of [
      '2027-01-01T09:00:00-07:00',
      '2027-01-01T16:00Z',
      '2028-02-29T00:30+14:00',
    ]) {
      assert.equal(
        checkScreenshotConditions({ clock, colorScheme: 'dark' }),
        '',
      );
    }
  });

  it('refuses a clock with no UTC offset or no such date, and an unknown colour scheme', () => {
    for (const clock of [
      '2027-01-01',
      '2027-01-01T09:00:00',
      '2027-13-01T09:00:00Z',
      '2027-02-30T09:00:00Z',
      '2027-02-29T09:00:00Z',
      '2027-01-01T09:00:00+15:00',
      'tomorrow',
      1767225600,
    ]) {
      assert.match(
        checkScreenshotConditions({ clock }),
        /details\.clock must be a date and time with its UTC offset/,
      );
    }
    assert.match(
      checkScreenshotConditions({ colorScheme: 'sepia' }),
      /details\.colorScheme must be one of light, dark/,
    );
  });

  it('refuses a screenshot page written as a route pattern, which cannot be shot', () => {
    for (const pattern of ['nodes/:slug', 'nodes/{sample-node}']) {
      const problems = validatePlan(
        buildPlan({
          evidence: [
            buildScreenshots({
              details: { pages: [pattern], mode: 'after-only', history: false },
            }),
          ],
        }),
      );
      assert.match(problems.join('\n'), /concrete paths/);
    }
  });

  it('refuses a key the plan, its story or an evidence item does not take', () => {
    const plan = buildPlan({
      captureNow: [],
      story: { ...buildPlan().story, moral: 'x' },
      evidence: [buildScreenshots({ setpu: 'oops' })],
    });
    assert.deepEqual(validatePlan(plan), [
      'the plan has captureNow, but takes only version, issue, audience, kindOfWork, size, models, noShowcase, story, lesson, evidence, buildObligations',
      'story has moral, but takes only before, change, why',
      'evidence[0] (configuration-card) has setpu, but takes only id, kind, app, proves, setup, capture, details',
    ]);
  });

  it('refuses a missing required field', () => {
    const itemWithoutProves = buildScreenshots();
    delete itemWithoutProves.proves;
    const problems = validatePlan(buildPlan({ evidence: [itemWithoutProves] }));
    assert.match(problems.join('\n'), /proves must say what it proves/);
  });

  it('refuses a capture timing other than pre-review or now', () => {
    const problems = validatePlan(
      buildPlan({ evidence: [buildScreenshots({ capture: 'later' })] }),
    );
    assert.match(problems.join('\n'), /capture must be one of pre-review, now/);
  });

  it('refuses screenshot details that ptah screenshots cannot take', () => {
    const problems = validatePlan(
      buildPlan({
        evidence: [
          buildScreenshots({ details: { pages: [], mode: 'sideways' } }),
        ],
      }),
    );
    assert.equal(problems.length, 3);
  });

  it('refuses a walkthrough script that is not a path', () => {
    const walkthrough = buildEvidenceOfEveryKind()[1];
    walkthrough.details.script = 'node-update';
    assert.match(
      validatePlan(buildPlan({ evidence: [walkthrough] })).join('\n'),
      /path of the walkthrough script/,
    );
  });

  it('refuses an API request with no method, no absolute path or no status', () => {
    const apiExamples = buildEvidenceOfEveryKind()[2];
    apiExamples.details.requests = [
      { name: 'Send', method: 'SEND', path: 'nodes' },
    ];
    const problems = validatePlan(buildPlan({ evidence: [apiExamples] }));
    assert.equal(problems.length, 3);
  });

  it('refuses a red-green item that names no Vitest spec', () => {
    const redGreen = buildEvidenceOfEveryKind()[3];
    redGreen.details.specs = ['apps/worker/tests/test_agent.py'];
    assert.match(
      validatePlan(buildPlan({ evidence: [redGreen] })).join('\n'),
      /spec\.ts/,
    );
  });

  it('refuses a safety item with nothing proving it', () => {
    const safety = buildEvidenceOfEveryKind()[4];
    safety.details.provenBy = [];
    assert.match(
      validatePlan(buildPlan({ evidence: [safety] })).join('\n'),
      /provenBy/,
    );
  });

  it('refuses a showcase with no evidence, and no showcase with evidence', () => {
    assert.match(
      validatePlan(buildPlan({ evidence: [] })).join('\n'),
      /at least one evidence item/,
    );
    assert.match(
      validatePlan(buildPlan({ noShowcase: true })).join('\n'),
      /noShowcase lists no evidence/,
    );
  });

  it('refuses a plan without its story', () => {
    assert.deepEqual(
      validatePlan(buildPlan({ story: { before: 'x', change: '' } })),
      ['story.change must be a sentence', 'story.why must be a sentence'],
    );
  });
});

describe('validatePlan on the kind of work and the models', () => {
  it('names both fields when a plan written before them leaves them out', () => {
    const olderPlan = buildPlan();
    delete olderPlan.kindOfWork;
    delete olderPlan.models;
    assert.deepEqual(validatePlan(olderPlan), [
      'kindOfWork is missing: say whether the change is docs-only or code',
      'models is missing: give a builder and a reviewer model, each sonnet or opus with a one-line reason',
    ]);
  });

  it('refuses a kind of work other than docs-only or code', () => {
    assert.deepEqual(validatePlan(buildPlan({ kindOfWork: 'refactor' })), [
      'kindOfWork must be docs-only or code',
    ]);
  });

  it('refuses a docs-only plan that keeps a showcase', () => {
    assert.deepEqual(validatePlan(buildPlan({ kindOfWork: 'docs-only' })), [
      'a docs-only plan has no showcase, so noShowcase must be true',
    ]);
  });

  it('accepts a code plan with no showcase, such as a refactor', () => {
    assert.deepEqual(
      validatePlan({ ...buildNoShowcasePlan(), kindOfWork: 'code' }),
      [],
    );
  });

  it('refuses a missing role, an unknown model, a reason that is not one line, and an unknown key', () => {
    const problems = validatePlan(
      buildPlan({
        models: {
          builder: { model: 'haiku', reason: 'Cheap.\nAnd quick.' },
          tester: { model: 'opus', reason: 'x' },
        },
      }),
    );
    assert.deepEqual(problems, [
      'models has tester, but takes only builder, reviewer, firstReviewer',
      'models.builder.model must be sonnet or opus',
      'models.builder.reason must be one line saying why',
      'models.reviewer is missing: give its model, sonnet or opus, and a one-line reason',
    ]);
  });

  it('refuses a model choice with no reason or an unexpected key', () => {
    const problems = validatePlan(
      buildPlan({
        models: {
          ...SAFETY_CODE_MODELS,
          reviewer: { model: 'opus', effort: 'high' },
        },
      }),
    );
    assert.deepEqual(problems, [
      'models.reviewer has effort, but takes only model, reason',
      'models.reviewer.reason must be one line saying why',
    ]);
  });
});

describe('validatePlan on the size rating', () => {
  it('accepts a plan written before ratings', () => {
    assert.equal(buildPlan().size, undefined);
    assert.deepEqual(validatePlan(buildPlan()), []);
  });

  it('accepts small code work on Sonnet, normal work on Opus, and a large issue with its first reviewer', () => {
    const smallPlan = buildPlan({
      size: rate('small'),
      models: DOCS_ONLY_MODELS,
    });
    assert.deepEqual(validatePlan(smallPlan), []);
    assert.deepEqual(validatePlan(buildPlan({ size: rate('normal') })), []);
    assert.deepEqual(validatePlan(buildLargePlan()), []);
  });

  it('refuses a rating it does not know, a reason that is not one line, and an unknown key', () => {
    const size = { rating: 'huge', reason: 'Big.\nVery.', points: 8 };
    assert.deepEqual(validatePlan(buildPlan({ size })), [
      'size has points, but takes only rating, reason',
      'size.rating must be small, normal, large',
      'size.reason must be one line saying why',
    ]);
    assert.deepEqual(validatePlan(buildPlan({ size: 'large' })), [
      'size must have a rating and a reason',
    ]);
  });

  it('refuses Sonnet for normal code work, and allows it for normal docs', () => {
    assert.deepEqual(
      validatePlan(
        buildPlan({ size: rate('normal'), models: DOCS_ONLY_MODELS }),
      ),
      [
        'models.builder.model must be opus for code work rated normal',
        'models.reviewer.model must be opus for code work rated normal',
      ],
    );
    assert.deepEqual(
      validatePlan({ ...buildNoShowcasePlan(), size: rate('normal') }),
      [],
    );
  });

  it('refuses a large issue with no first reviewer, or with Sonnet in any role, docs included', () => {
    assert.deepEqual(
      validatePlan({ ...buildNoShowcasePlan(), size: rate('large') }),
      [
        'a large issue needs models.firstReviewer, on fable, for its design check and round 1',
        'models.builder.model must be opus for docs-only work rated large',
        'models.reviewer.model must be opus for docs-only work rated large',
      ],
    );
  });

  it('says only that the kind of work is missing, not which models it would need', () => {
    const plan = buildPlan({ size: rate('normal'), models: DOCS_ONLY_MODELS });
    delete plan.kindOfWork;
    assert.deepEqual(validatePlan(plan), [
      'kindOfWork is missing: say whether the change is docs-only or code',
    ]);
  });

  it('keeps the first reviewer, and Fable, for a large issue', () => {
    const problem = 'models.firstReviewer is only for an issue rated large';
    assert.deepEqual(validatePlan(buildPlan({ models: LARGE_MODELS })), [
      problem,
    ]);
    assert.deepEqual(
      validatePlan(buildPlan({ size: rate('normal'), models: LARGE_MODELS })),
      [problem],
    );
    const onFable = { model: 'fable', reason: 'x' };
    assert.deepEqual(
      validatePlan(
        buildLargePlan({ models: { ...LARGE_MODELS, reviewer: onFable } }),
      ),
      [
        'models.reviewer.model must be sonnet or opus',
        'models.reviewer.model must be opus for code work rated large',
      ],
    );
  });
});

describe('sizing the cycle from the plan', () => {
  it('caps a docs-only review at round 2 and a code review at round 3', () => {
    assert.equal(findReviewRoundCap(buildNoShowcasePlan()), 2);
    assert.equal(findReviewRoundCap(buildPlan()), 3);
  });

  it('treats no plan as code, so a PR without one keeps the full cycle', () => {
    assert.equal(findReviewRoundCap(null), 3);
    assert.equal(isDocsOnly(null), false);
  });

  it('knows a docs-only plan', () => {
    assert.equal(isDocsOnly(buildNoShowcasePlan()), true);
    assert.equal(isDocsOnly(buildPlan()), false);
  });
});

describe('renderPlanComment', () => {
  it('starts with the marker, so a rerun finds and updates the same comment', () => {
    assert.ok(renderPlanComment(buildPlan()).startsWith(`${PLAN_MARKER}\n`));
  });

  it('puts the readable sections before the JSON', () => {
    const comment = renderPlanComment(
      buildPlan({ evidence: buildEvidenceOfEveryKind() }),
    );
    const headings = [
      '## Showcase plan',
      '### Cycle',
      '### Evidence',
      '### Capture now',
      '### Build obligations',
      '```json showcase-plan',
    ];
    const positions = headings.map((heading) => comment.indexOf(heading));
    assert.ok(positions.every((position) => position > 0));
    assert.deepEqual(
      [...positions].sort((first, second) => first - second),
      positions,
    );
  });

  it('lists each evidence item in the table with the tool that captures it', () => {
    const comment = renderPlanComment(
      buildPlan({ evidence: buildEvidenceOfEveryKind() }),
    );
    assert.match(
      comment,
      /\| `configuration-card` \| Screenshots \|.*`ptah screenshots`: `nodes\/sample-node` at desktop and phone, before and after/,
    );
    assert.match(
      comment,
      /`POST \/api\/nodes\/\{sample-node\}\/configuration` → 202/,
    );
    assert.match(
      comment,
      /\| `box-before` \| Terminal \|.*`ptah terminal`: the commands and their output/,
    );
  });

  it('names the app an item captures in the table, and nothing for the default app', () => {
    const comment = renderPlanComment(
      buildPlan({
        evidence: [
          buildScreenshots({ id: 'admin-people', app: 'admin' }),
          buildScreenshots({ id: 'default-app-page' }),
        ],
      }),
    );
    assert.match(
      comment,
      /\| `admin-people` \| Screenshots \|.*`ptah screenshots` on the `admin` app: `nodes\/sample-node`/,
    );
    assert.match(
      comment,
      /\| `default-app-page` \| Screenshots \|.*`ptah screenshots`: `nodes\/sample-node`/,
    );
  });

  it('names only ptah commands that exist, each with its script', () => {
    const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
    const launcher = readFileSync(`${repositoryRoot}/bin/ptah`, 'utf8');
    const comment = renderPlanComment(
      buildPlan({ evidence: buildEvidenceOfEveryKind() }),
    );
    const evidenceTable = comment.slice(0, comment.indexOf('### Capture now'));
    const commands = [
      ...new Set(
        [...evidenceTable.matchAll(/`ptah ([a-z-]+)`/g)].map(
          ([, command]) => command,
        ),
      ),
    ];
    const findScript = (command) =>
      new RegExp(`\\[${command}\\]="([^"]+)"`).exec(launcher)?.[1];
    assert.ok(commands.length >= 5);
    assert.deepEqual(
      commands.filter((command) => {
        const script = findScript(command);
        return !script || !existsSync(`${repositoryRoot}/${script}`);
      }),
      [],
    );
  });

  it('names the stubbed API as the tool for a state set up from a stub', () => {
    const stubbed = buildScreenshots({
      setup: 'Stub: the server answers as a follower.',
    });
    assert.match(
      renderPlanComment(buildPlan({ evidence: [stubbed] })),
      /The smoke test's stubbed API: `nodes\/sample-node`/,
    );
  });

  it('lists what must be captured now, before building', () => {
    const comment = renderPlanComment(
      buildPlan({ evidence: buildEvidenceOfEveryKind() }),
    );
    assert.match(
      comment,
      /### Capture now\n\n- `box-before`: The box before\./,
    );
  });

  it('says so when nothing needs capturing now and nothing needs building', () => {
    const comment = renderPlanComment(buildPlan());
    assert.match(comment, /### Capture now\n\nNothing: every before state/);
    assert.match(comment, /### Build obligations\n\nNone:/);
  });

  it('keeps a pipe in a sentence from breaking the table', () => {
    const comment = renderPlanComment(
      buildPlan({ evidence: [buildScreenshots({ proves: 'on | off' })] }),
    );
    assert.match(comment, /on \\\| off/);
  });

  it('says there is no showcase for docs or refactor work, with no evidence sections', () => {
    const comment = renderPlanComment(buildNoShowcasePlan());
    assert.match(comment, /## Showcase plan: no showcase/);
    assert.doesNotMatch(comment, /### Evidence/);
  });

  it('sizes a docs-only cycle: no presentation, 2 rounds, and each model with its reason', () => {
    const comment = renderPlanComment(buildNoShowcasePlan());
    assert.match(
      comment,
      /### Cycle\n\n\*\*Docs-only\.\*\* No presentation, at most 2 review rounds, reviewers on Sonnet\.\n\n- \*\*Builder on Sonnet\.\*\* One section of AGENTS\.md changes\.\n- \*\*Reviewers on Sonnet\.\*\* The section names a command, not safety code\./,
    );
    assert.ok(comment.indexOf('### Cycle') < comment.indexOf('```json'));
  });

  it('puts Opus on both roles of a code plan that touches a safety path, with the reasons', () => {
    const comment = renderPlanComment(buildPlan());
    assert.match(
      comment,
      /\*\*Code\.\*\* A presentation once review ends, at most 3 review rounds, reviewers on Opus\./,
    );
    assert.match(
      comment,
      /- \*\*Builder on Opus\.\*\* The card, the endpoint and the cut-off checks change together\./,
    );
    assert.match(
      comment,
      /- \*\*Reviewers on Opus\.\*\* The send claims a cut-off line, a failsafe path the review must check\./,
    );
  });

  it('gives the rating with its reason, and leaves it out of a plan written before ratings', () => {
    assert.match(
      renderPlanComment(buildPlan({ size: rate('normal') })),
      /reviewers on Opus\.\n\n\*\*Rated normal\.\*\* One card on one page, in a known pattern\.\n\n- \*\*Builder/,
    );
    assert.doesNotMatch(renderPlanComment(buildPlan()), /Rated/);
  });

  it('says a large issue has its design checked first, and who reviews when', () => {
    const comment = renderPlanComment(buildLargePlan());
    assert.match(
      comment,
      /at most 3 review rounds, round 1 on Fable and later rounds on Opus\./,
    );
    assert.match(
      comment,
      /\*\*Rated large\.\*\* .* Its design is checked on this issue before any code\./,
    );
    assert.match(
      comment,
      /- \*\*Builder on Opus\.\*\* .*\n- \*\*Design check and round 1 on Fable\.\*\* .*\n- \*\*Later rounds on Opus\.\*\*/,
    );
    assert.deepEqual(parsePlanComment(comment), buildLargePlan());
  });

  it('promises no presentation to code with no showcase', () => {
    assert.match(
      renderPlanComment({ ...buildNoShowcasePlan(), kindOfWork: 'code' }),
      /\*\*Code\.\*\* No presentation, at most 3 review rounds, /,
    );
  });

  it('refuses to render a plan that leaves out the kind of work or the models', () => {
    const withoutModels = buildPlan();
    delete withoutModels.models;
    assert.throws(() => renderPlanComment(withoutModels), /models is missing/);
  });

  it('refuses to render a plan that is not valid', () => {
    assert.throws(
      () => renderPlanComment(buildPlan({ version: 2 })),
      /version must be 1/,
    );
  });
});

describe('parsePlanComment', () => {
  it('reads back exactly the plan that was rendered', () => {
    const plan = buildPlan({
      evidence: buildEvidenceOfEveryKind(),
      buildObligations: ['A stub.'],
    });
    assert.deepEqual(parsePlanComment(renderPlanComment(plan)), plan);
  });

  it('reads a plan whose comment was saved from the browser with Windows line endings', () => {
    const plan = buildPlan();
    const savedFromBrowser = renderPlanComment(plan).replace(/\n/g, '\r\n');
    assert.deepEqual(parsePlanComment(savedFromBrowser), plan);
  });

  it('refuses a comment without the marker', () => {
    assert.throws(
      () => parsePlanComment('Looks good to me'),
      /does not start with/,
    );
  });

  it('refuses a plan comment whose JSON block is missing', () => {
    assert.throws(
      () => parsePlanComment(`${PLAN_MARKER}\n\nA plan in prose only.`),
      /no ```json showcase-plan block/,
    );
  });

  it('says it was the plan comment whose JSON could not be read', () => {
    const broken = renderPlanComment(buildPlan()).replace(
      '"version": 1,',
      '"version": 1,,',
    );
    assert.throws(
      () => parsePlanComment(broken),
      /the plan comment's JSON cannot be read:/,
    );
  });

  it('names what an older plan comment lacks, rather than crashing', () => {
    const olderPlan = buildPlan();
    delete olderPlan.kindOfWork;
    delete olderPlan.models;
    const olderComment = renderPlanComment(buildPlan()).replace(
      /```json showcase-plan\n[\s\S]*?\n```/,
      '```json showcase-plan\n' + JSON.stringify(olderPlan, null, 2) + '\n```',
    );
    assert.throws(
      () => parsePlanComment(olderComment),
      /not valid:\n- kindOfWork is missing: .*\n- models is missing: /,
    );
  });

  it('refuses a plan comment whose JSON was edited into something invalid', () => {
    const edited = renderPlanComment(buildPlan()).replace(
      '"pre-review"',
      '"someday"',
    );
    assert.throws(() => parsePlanComment(edited), /capture must be one of/);
  });
});

describe('findPlanComment', () => {
  it('finds the marked comment among the others', () => {
    const planComment = { id: 2, body: renderPlanComment(buildPlan()) };
    const comments = [
      { id: 1, body: `Quoting ${PLAN_MARKER} is not a plan` },
      planComment,
    ];
    assert.equal(findPlanComment(comments), planComment);
  });

  it('finds nothing on an issue without a plan', () => {
    assert.equal(
      findPlanComment([{ id: 1, body: 'Done when it works' }]),
      null,
    );
  });
});

describe('the fixture plans', () => {
  const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));
  const fixturePlanPaths = [
    'fixture/showcase/plan.json',
    'fixture/showcase/safety-plan.json',
    'fixture/showcase/docs-only-plan.json',
    'fixture/showcase/large-plan.json',
    'fixture/two-apps/showcase/plan.json',
    'fixture/two-apps/showcase/wrong-app-plan.json',
  ];
  const readFixturePlan = (path) =>
    JSON.parse(readFileSync(`${repositoryRoot}/${path}`, 'utf8'));

  for (const path of fixturePlanPaths) {
    it(`finds ${path} well formed, with its kind of work and models`, () => {
      assert.deepEqual(validatePlan(readFixturePlan(path)), []);
    });
  }

  it('renders the two-app plan with both its cycle and the app each item captures', () => {
    const comment = renderPlanComment(
      readFixturePlan('fixture/two-apps/showcase/plan.json'),
    );
    assert.match(comment, /### Cycle/);
    assert.match(comment, /\*\*Builder on Opus\.\*\*/);
    assert.match(
      comment,
      /\| `admin-pages` \| Screenshots \|.*`ptah screenshots` on the `admin` app/,
    );
  });
});
