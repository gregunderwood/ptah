import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTS,
  ON_SCREEN_WORDS_AT_MOST,
  buildStoryboard,
  describePullRequestTitle,
  dropPagesShownUnderTheirPlanId,
  findStaleReason,
  isCapturedAt,
} from './storyboard.mjs';
import { countWords } from './markdown-text.mjs';
import { placePresentationSection } from './presentation-section.mjs';
import {
  combineEvidence,
  readEvidenceFromComments,
} from './evidence-comments.mjs';
import {
  API_ITEM,
  CHAPTERS,
  HEAD,
  MEDIA,
  OLD_COMMIT,
  RED_GREEN_ITEM,
  ADDRESSED_COMMENT,
  PLAN,
  REVIEW_COMMENT,
  SCREENSHOTS_COMMENT,
  TERMINAL_COMMENT,
  TERMINAL_ITEM,
  TERMINAL_PLAN_ITEM,
  TERMINAL_SESSION,
  WALKTHROUGH_COMMENT,
  WALKTHROUGH_ITEM,
  WALKTHROUGH_SCRIPTS,
  buildCommentsAnsweredAs,
  buildInputs,
} from './storyboard-fixtures.mjs';
import {
  buildManifestItems,
  buildPlayerEntry,
  renderWalkthroughComment,
} from './walkthrough-media.mjs';
import { describeScreenshotsMarker } from './screenshot-items.mjs';

function buildFullStoryboard() {
  const inputs = buildInputs();
  const evidence = combineEvidence(
    [WALKTHROUGH_ITEM, API_ITEM, RED_GREEN_ITEM],
    readEvidenceFromComments(inputs.comments),
    HEAD,
  );
  return buildStoryboard({ ...inputs, evidence });
}

function findScene(storyboard, id) {
  return storyboard.scenes.find((scene) => scene.id === id);
}

describe('the storyboard', () => {
  const storyboard = buildFullStoryboard();

  it('follows the arc from problem to what’s next', () => {
    const acts = [...new Set(storyboard.scenes.map((scene) => scene.act))];
    assert.deepEqual(acts, [
      ACTS.problem,
      ACTS.change,
      ACTS.seeIt,
      ACTS.underTheHood,
      ACTS.proof,
      ACTS.hardened,
      ACTS.next,
    ]);
  });

  it('puts the scenes in story order', () => {
    assert.deepEqual(
      storyboard.scenes.map((scene) => scene.id),
      [
        'problem',
        'change',
        'pr-screenshots-nodes-sample-node',
        'node-configuration',
        'node-configuration-chapter-1',
        'node-configuration-chapter-2',
        'configuration-api',
        'refused-send-proof',
        'nothing-sent-unseen',
        'verified',
        'review',
        'next',
      ],
    );
  });

  it('keeps every scene to twelve words on screen, with narration and a length', () => {
    for (const scene of storyboard.scenes) {
      assert.ok(
        countWords(scene.onScreen) <= ON_SCREEN_WORDS_AT_MOST,
        scene.id,
      );
      assert.ok(scene.narration.length > 0, scene.id);
      assert.ok(scene.seconds >= 8, scene.id);
      assert.ok(scene.evidence.length > 0, scene.id);
    }
  });

  it('tells the problem and the change from the plan’s story', () => {
    const problem = findScene(storyboard, 'problem');
    assert.equal(
      problem.onScreen,
      'A node can only be configured by calling the API by hand',
    );
    assert.match(problem.narration, /nothing asks what each load does/);
    assert.match(findScene(storyboard, 'change').narration, /safety act/);
    assert.equal(problem.evidence[0].kind, 'plan');
  });

  it('matches screenshots read from the PR comment to the planned item by page', () => {
    const screenshots = findScene(
      storyboard,
      'pr-screenshots-nodes-sample-node',
    );
    assert.equal(
      screenshots.onScreen,
      'The node page shows each line with its cut-off level',
    );
    assert.equal(
      screenshots.content.desktop.before,
      `${MEDIA}/nodes-sample-node-desktop-before.png`,
    );
    assert.equal(screenshots.content.hasBefore, true);
  });

  it('shows the walkthrough with its video, then each chapter by its still', () => {
    const overview = findScene(storyboard, 'node-configuration');
    assert.equal(overview.content.video, WALKTHROUGH_ITEM.files.mp4);
    assert.equal(overview.content.picture, WALKTHROUGH_ITEM.files.poster);
    assert.match(overview.narration, /^Watch for this\. /);
    assert.doesNotMatch(overview.narration, /chapters|sped up/);
    const firstChapter = findScene(storyboard, 'node-configuration-chapter-1');
    assert.equal(firstChapter.content.still, WALKTHROUGH_ITEM.files.stills[1]);
    assert.equal(firstChapter.seconds, 40);
  });

  it('narrates what a walkthrough shows when there is no video to tell it', () => {
    const { mp4, ...stillFiles } = WALKTHROUGH_ITEM.files;
    const stillsOnly = buildStoryboard(
      buildInputs({ evidence: [{ ...WALKTHROUGH_ITEM, files: stillFiles }] }),
    );
    assert.match(
      findScene(stillsOnly, 'node-configuration').narration,
      /2 chapters: 1, Choose the cut-off level/,
    );
  });

  it('says a video speaks only when its capture does, read from the manifest or its comment', () => {
    const findContent = (evidence) =>
      findScene(
        buildStoryboard(buildInputs({ evidence })),
        'node-configuration',
      ).content;
    assert.equal(findContent([WALKTHROUGH_ITEM]).isSpoken, undefined);
    assert.equal(
      findContent([{ ...WALKTHROUGH_ITEM, isSpoken: true }]).isSpoken,
      true,
    );
  });

  it('shows the API requests before and after, flagging an unexpected status', () => {
    const api = findScene(storyboard, 'configuration-api');
    assert.deepEqual(
      api.content.requests.map((request) => request.isAsExpected),
      [true, false],
    );
    assert.match(api.narration, /answers 202, was 404 NOT_FOUND/);
  });

  it('describes each red-green spec at the base and at head', () => {
    const [spec] = findScene(storyboard, 'refused-send-proof').content.specs;
    assert.equal(spec.base, '1 of 2 tests fail');
    assert.equal(spec.head, '2 of 2 tests pass');
  });

  it('says a planned proof is still to come until the PR shows it ran', () => {
    const safety = findScene(storyboard, 'nothing-sent-unseen');
    assert.deepEqual(safety.content.proofs, [
      {
        proof: 'node-configurations.service.spec.ts',
        shownBy: null,
        failedBy: null,
      },
      {
        proof: 'host-four bench run',
        shownBy: 'the bench run on host-four in Verified locally',
        failedBy: null,
      },
    ]);
    assert.equal(safety.content.isProven, false);
    assert.match(
      safety.narration,
      /To be proven by node-configurations.service.spec.ts: the plan names it, but the PR does not show it ran yet/,
    );
  });

  it('takes the gate from GitHub’s check at head, and the checks from Verified locally', () => {
    const verified = findScene(storyboard, 'verified');
    assert.equal(
      verified.content.gate,
      'GitHub’s gate check passed at abc1234.',
    );
    assert.equal(
      verified.onScreen,
      'The gate passes at head, and it was checked for real',
    );
    assert.deepEqual(verified.content.checks, [
      {
        lead: 'Bench run on host-four: passed',
        detail: 'Stopped the agent and watched each line fall, as it should.',
        isBench: true,
      },
    ]);
  });

  it('builds Hardened in review from the findings and their answers', () => {
    const review = findScene(storyboard, 'review');
    assert.equal(review.onScreen, '1 important finding, fixed in review');
    assert.match(review.narration, /Fixed: The card now reads the revision/);
  });

  it('lists what happens after merge', () => {
    assert.deepEqual(findScene(storyboard, 'next').content.steps, [
      'Deploy to host-one.',
      'Run the bench test on host-four again.',
    ]);
  });

  it('lists stale evidence with the command that captures it again', () => {
    assert.deepEqual(storyboard.stale, [
      {
        id: 'configuration-api',
        kind: 'api-examples',
        commit: OLD_COMMIT,
        reason: 'the changes since 0ld0000 are unknown',
        command: 'ptah api-examples 270',
      },
    ]);
    assert.deepEqual(storyboard.recaptureCommands, ['ptah api-examples 270']);
    assert.equal(
      findScene(storyboard, 'configuration-api').evidence[0].isStale,
      true,
    );
  });

  it('names the planned evidence it leaves out, rather than faking it', () => {
    assert.deepEqual(storyboard.leftOut, [
      {
        id: 'send-events',
        kind: 'event-timeline',
        reason: 'no capture tool records this kind yet',
      },
    ]);
  });
});

describe('a scene with no evidence', () => {
  it('is left out, never faked', () => {
    const storyboard = buildStoryboard(
      buildInputs({
        comments: [],
        evidenceData: {},
        evidence: [API_ITEM],
        gate: null,
        pullRequest: {
          number: 270,
          title: 'fix: x',
          body: 'Closes #244.',
          headSha: HEAD,
          url: '',
        },
      }),
    );
    assert.deepEqual(
      storyboard.scenes.map((scene) => scene.id),
      ['problem', 'change', 'nothing-sent-unseen'],
    );
    assert.ok(
      storyboard.leftOut.some((item) => item.id === 'configuration-card'),
    );
  });

  it('tells the problem from the PR description when there is no plan', () => {
    const storyboard = buildStoryboard(
      buildInputs({ plan: null, comments: [] }),
    );
    assert.equal(
      storyboard.scenes[0].narration,
      'Nodes were configured by hand.',
    );
    assert.equal(storyboard.issue, null);
  });
});

describe('finding a walkthrough in the plan', () => {
  function buildWalkthroughStoryboard(walkthroughItem) {
    return buildStoryboard({
      ...buildInputs({ comments: [] }),
      evidence: [walkthroughItem],
    });
  }

  it('matches the planned walkthrough by its script, though the ids differ', () => {
    const storyboard = buildWalkthroughStoryboard(WALKTHROUGH_ITEM);
    assert.equal(
      findScene(storyboard, 'node-configuration').onScreen,
      'An operator confirms a send and watches the node go up to…',
    );
    assert.ok(!storyboard.leftOut.some((item) => item.kind === 'walkthrough'));
  });

  it('falls back to the id when the item names no script', () => {
    const { script, ...withoutScript } = WALKTHROUGH_ITEM;
    assert.ok(script);
    const storyboard = buildWalkthroughStoryboard({
      ...withoutScript,
      id: 'send-walkthrough',
    });
    assert.ok(!storyboard.leftOut.some((item) => item.kind === 'walkthrough'));
  });

  it('leaves the planned walkthrough out when another script was recorded', () => {
    const storyboard = buildWalkthroughStoryboard({
      ...WALKTHROUGH_ITEM,
      script: 'apps/site-e2e/src/walkthroughs/other.walk.ts',
      commit: OLD_COMMIT,
    });
    assert.equal(
      findScene(storyboard, 'node-configuration').onScreen,
      'Configuring a node from its page: 1:10 in 2 chapters',
    );
    assert.deepEqual(
      storyboard.leftOut.find((item) => item.kind === 'walkthrough'),
      {
        id: 'send-walkthrough',
        kind: 'walkthrough',
        reason:
          'planned, but nothing on the PR or in this checkout’s manifest captured it',
      },
    );
    assert.equal(storyboard.stale[0].command, 'ptah walkthrough 270');
  });
});

describe('the gate', () => {
  it('never comes from the body’s prose', () => {
    const storyboard = buildStoryboard({ ...buildInputs(), gate: null });
    const verified = findScene(storyboard, 'verified');
    assert.equal(verified.content.gate, null);
    assert.equal(verified.onScreen, 'Checked for real');
    assert.ok(!verified.narration.includes('run-many'));
  });
});

describe('a safety proof the PR shows', () => {
  it('counts a red-green spec that is green at head', () => {
    const plan = structuredClone(PLAN);
    plan.evidence.find((item) => item.kind === 'safety').details.provenBy = [
      'apps/api/src/app/nodes/refusal.spec.ts',
    ];
    const storyboard = buildStoryboard({
      ...buildInputs({ plan }),
      evidence: [RED_GREEN_ITEM],
    });
    const safety = findScene(storyboard, 'nothing-sent-unseen');
    assert.equal(safety.content.isProven, true);
    assert.match(
      safety.narration,
      /Proven by apps\/api\/src\/app\/nodes\/refusal.spec.ts \(green at head/,
    );
  });
});

describe('screenshots of two planned items', () => {
  const plan = structuredClone(PLAN);
  plan.evidence.push({
    id: 'rooms-page',
    kind: 'screenshots',
    proves: 'The rooms page lists every room with its rules.',
    setup: '',
    capture: 'pre-review',
    details: { pages: ['rooms'], mode: 'before-after', history: false },
  });
  const twoPagesComment = `${SCREENSHOTS_COMMENT}
### \`/rooms\`

| | Before | After |
| --- | --- | --- |
| Desktop, 1280 px | <img src="${MEDIA}/rooms-desktop-before.png" width="400"> | <img src="${MEDIA}/rooms-desktop-after.png" width="400"> |
| Phone, 390 px | <img src="${MEDIA}/rooms-phone-before.png" width="180"> | <img src="${MEDIA}/rooms-phone-after.png" width="180"> |
`;

  function buildTwoPageStoryboard(comment) {
    return buildStoryboard({
      ...buildInputs({ plan }),
      evidence: readEvidenceFromComments([{ body: comment }]),
    });
  }

  it('headlines each page with its own planned item', () => {
    const storyboard = buildTwoPageStoryboard(twoPagesComment);
    assert.equal(
      findScene(storyboard, 'pr-screenshots-nodes-sample-node').onScreen,
      'The node page shows each line with its cut-off level',
    );
    assert.equal(
      findScene(storyboard, 'pr-screenshots-rooms').onScreen,
      'The rooms page lists every room with its rules',
    );
    assert.ok(!storyboard.leftOut.some((item) => item.kind === 'screenshots'));
  });

  it('recaptures every planned page together', () => {
    const storyboard = buildTwoPageStoryboard(
      twoPagesComment.replaceAll(HEAD.slice(0, 7), OLD_COMMIT),
    );
    assert.equal(
      storyboard.stale[0].command,
      'ptah screenshots 270 nodes/sample-node rooms',
    );
  });
});

describe('two planned screenshot items over the same pages (#301)', () => {
  const reportPages = ['reports/runtime', 'reports/freeze-margin'];
  const plan = {
    ...structuredClone(PLAN),
    evidence: [
      {
        id: 'report-tabs-packed',
        kind: 'screenshots',
        proves: 'Every report tab packs its cards into columns.',
        setup: '',
        capture: 'pre-review',
        details: { pages: reportPages, mode: 'before-after', history: true },
      },
      {
        id: 'report-loading-state',
        kind: 'screenshots',
        proves: 'While a report loads, the page shows a spinner.',
        setup: 'Stub: every report request held unanswered.',
        capture: 'pre-review',
        details: { pages: reportPages, mode: 'before-after', history: false },
      },
    ],
  };

  function buildReportScreenshots(id) {
    const files = Object.fromEntries(
      reportPages.flatMap((page) => {
        const filePage = page.replaceAll('/', '-');
        return ['desktop', 'phone'].flatMap((formFactor) =>
          ['before', 'after'].map((side) => {
            const key = `${filePage}-${formFactor}-${side}`;
            return [key, `${MEDIA}/${id}/${key}.png`];
          }),
        );
      }),
    );
    return { id, kind: 'screenshots', commit: HEAD, files, summary: '' };
  }

  const storyboard = buildStoryboard({
    ...buildInputs({ plan, comments: [] }),
    evidence: [
      buildReportScreenshots('pr-screenshots'),
      buildReportScreenshots('report-loading-state'),
    ],
  });

  it('headlines each capture with the plan item of its own id', () => {
    assert.equal(
      findScene(storyboard, 'report-loading-state-reports-runtime').onScreen,
      'While a report loads, the page shows a spinner',
    );
    assert.equal(
      findScene(storyboard, 'report-loading-state-reports-freeze-margin')
        .onScreen,
      'While a report loads, the page shows a spinner',
    );
  });

  it('falls back to the page for a capture whose id no plan item has', () => {
    assert.equal(
      findScene(storyboard, 'pr-screenshots-reports-runtime').onScreen,
      'Every report tab packs its cards into columns',
    );
  });

  it('gives a page only another plan item lists to that item, not to the same-id one', () => {
    const roomsPlanItem = {
      id: 'rooms-listed',
      kind: 'screenshots',
      proves: 'The rooms page lists every room with its rules.',
      setup: '',
      capture: 'pre-review',
      details: { pages: ['rooms'], mode: 'after-only', history: false },
    };
    const loadingState = buildReportScreenshots('report-loading-state');
    const roomsFile = `${MEDIA}/report-loading-state/rooms-desktop-after.png`;
    const widerStoryboard = buildStoryboard({
      ...buildInputs({
        plan: { ...plan, evidence: [...plan.evidence, roomsPlanItem] },
        comments: [],
      }),
      evidence: [
        {
          ...loadingState,
          commit: OLD_COMMIT,
          files: { ...loadingState.files, 'rooms-desktop-after': roomsFile },
        },
      ],
    });
    assert.equal(
      findScene(widerStoryboard, 'report-loading-state-rooms').onScreen,
      'The rooms page lists every room with its rules',
    );
    assert.equal(
      widerStoryboard.stale[0].command,
      'ptah screenshots --item report-loading-state 270',
    );
    assert.ok(
      !widerStoryboard.leftOut.some((item) => item.id === 'rooms-listed'),
    );
  });

  it('says ready-made images were made elsewhere, never that they show the PR, and asks for them again when stale', () => {
    const readyMadeStoryboard = buildStoryboard({
      ...buildInputs({ plan, comments: [] }),
      evidence: [
        {
          ...buildReportScreenshots('report-loading-state'),
          commit: OLD_COMMIT,
          isReadyMade: true,
        },
      ],
    });
    const [scene] = readyMadeStoryboard.scenes.filter(({ id }) =>
      id.startsWith('report-loading-state-'),
    );
    assert.match(
      scene.narration,
      /were made elsewhere, and are shown as they were given\.$/,
    );
    assert.doesNotMatch(scene.narration, /merge-base|this PR|throwaway/);
    assert.equal(scene.content.isReadyMade, true);
    assert.equal(scene.evidence[0].isReadyMade, true);
    assert.match(readyMadeStoryboard.stale[0].reason, /^made elsewhere, /);
    assert.doesNotMatch(readyMadeStoryboard.stale[0].reason, /captured?\b/);
    assert.deepEqual(readyMadeStoryboard.readyMade, [
      { id: 'report-loading-state', commit: OLD_COMMIT, isStale: true },
    ]);
    assert.equal(
      readyMadeStoryboard.stale[0].command,
      'ptah screenshots --images <folder> --item report-loading-state 270',
    );
  });

  it('recaptures the loading state from its own plan item', () => {
    const staleStoryboard = buildStoryboard({
      ...buildInputs({ plan, comments: [] }),
      evidence: [
        {
          ...buildReportScreenshots('report-loading-state'),
          commit: OLD_COMMIT,
        },
      ],
    });
    assert.equal(
      staleStoryboard.stale[0].command,
      'ptah screenshots --item report-loading-state 270',
    );
  });
});

describe('walkthrough chapter stills (#301)', () => {
  const chapterStarts = [0, 22, 44, 67, 90, 113];
  const chapters = chapterStarts.map((seconds, index) => ({
    title: `Report ${index + 1}, loading for the first time`,
    description: '',
    seconds,
  }));
  const [reportTabs] = buildManifestItems(
    {
      pullRequest: 270,
      commit: HEAD,
      kind: 'walkthrough',
      videos: [
        buildPlayerEntry(
          {
            name: 'report-tabs',
            title: 'Moving through the reports',
            durationSeconds: 125,
          },
          chapters,
          chapters.length + 1,
          WALKTHROUGH_SCRIPTS,
        ),
      ],
    },
    MEDIA,
    '<!-- showcase-walkthrough -->',
    '2026-12-07T15:37:45Z',
  );
  const storyboard = buildStoryboard({
    ...buildInputs({
      comments: [],
      evidenceData: { [reportTabs.files.chapters]: chapters },
    }),
    evidence: [reportTabs],
  });

  it('shows each chapter as it looks once its step is done, not before it', () => {
    const stills = chapters.map(
      (chapter, index) =>
        findScene(storyboard, `report-tabs-chapter-${index + 1}`).content.still,
    );
    assert.deepEqual(
      stills,
      chapters.map(
        (chapter, index) => `${MEDIA}/report-tabs.poster-${index + 2}.png`,
      ),
    );
  });
});

describe('screenshots no plan lists', () => {
  it('keep the page’s slashes, read from the comment’s headings', () => {
    const [screenshots] = readEvidenceFromComments([
      { body: SCREENSHOTS_COMMENT.replaceAll(HEAD.slice(0, 7), OLD_COMMIT) },
    ]);
    const storyboard = buildStoryboard({
      ...buildInputs({ plan: null }),
      evidence: [screenshots],
    });
    const scene = findScene(storyboard, 'pr-screenshots-nodes-sample-node');
    assert.equal(scene.content.page, '/nodes/sample-node');
    assert.equal(scene.onScreen, '/nodes/sample-node, before and after');
    assert.equal(
      storyboard.stale[0].command,
      'ptah screenshots 270 nodes/sample-node',
    );
  });
});

describe('a story told from the description', () => {
  it('never takes the Presentation section for the reason', () => {
    const inputs = buildInputs({ plan: null });
    const { description } = placePresentationSection(
      'Closes #244.',
      '## Presentation\n\n**[Open the presentation](https://media.example/deck)**: 9 slides.',
      'https://media.example/deck',
    );
    const pullRequest = {
      ...inputs.pullRequest,
      body: `${description}\n\nNodes were configured by hand.\n`,
    };
    const storyboard = buildStoryboard({ ...inputs, pullRequest });
    assert.equal(
      findScene(storyboard, 'problem').narration,
      'Nodes were configured by hand.',
    );
  });

  const WHY = 'Nodes were configured by hand.';
  const OPENINGS_BEFORE_THE_WHY = {
    'a stacked notice, then the issue it closes':
      'Stacked on #240; merge that first.\n\nCloses #244.',
    'a stacked notice on the line above the issue it closes':
      'Stacked on #240; merge that first.\nCloses #244.',
    'a stacked notice with Windows line ends':
      'Stacked on #240; merge that first.\r\n\r\nCloses #244.',
    'a stacked notice and the issue it closes on one line':
      'Stacked on #240; merge that first. Closes #244.',
    'a notice naming two PRs':
      'Stacked on #240 and #241; merge those first.\n\nCloses #244.',
    'a stacked notice in bold': '**Stacked on #240; merge that first.**',
    'a stacked notice as a quote': '> Stacked on #240; merge that first.',
    'a stacked notice that gives the PR by its address':
      'Stacked on https://github.com/example/notes/pull/240; merge that first.',
    'a stacked notice that links the PR':
      'Stacked on [#240](https://github.com/example/notes/pull/240).',
    'the issue it is part of': 'Part of #244.',
  };
  for (const [opening, text] of Object.entries(OPENINGS_BEFORE_THE_WHY)) {
    it(`takes the reason from after ${opening}`, () => {
      const problem = tellProblemFromBody(`${text}\n\n${WHY}\n`);
      assert.equal(problem.narration, WHY);
      assert.equal(problem.onScreen, 'Nodes were configured by hand');
    });
  }

  for (const reason of [
    'Stacked on #240, which adds the form, this saves what it holds.',
    'Part of #244 was left out, so nodes were configured by hand.',
  ]) {
    it(`keeps a reason that only opens like a link: ${reason}`, () => {
      assert.equal(
        tellProblemFromBody(`Closes #244.\n\n${reason}\n`).narration,
        reason,
      );
    });
  }
});

function tellProblemFromBody(body) {
  const inputs = buildInputs({ plan: null });
  const pullRequest = { ...inputs.pullRequest, body };
  return findScene(buildStoryboard({ ...inputs, pullRequest }), 'problem');
}

describe('a moved page', () => {
  it('is read back in pr-screenshots.sh’s before=after form', () => {
    const [screenshots] = readEvidenceFromComments([
      {
        body: SCREENSHOTS_COMMENT.replace(
          '### `/nodes/sample-node`',
          '### `/nodes/sample-node`, before at `/nodes`',
        ),
      },
    ]);
    assert.deepEqual(screenshots.pages, ['nodes=nodes/sample-node']);
  });
});

describe('a walkthrough read from its PR comment', () => {
  const evidence = readEvidenceFromComments([{ body: WALKTHROUGH_COMMENT }]);
  const storyboard = buildStoryboard({
    ...buildInputs({ comments: [] }),
    evidence,
  });

  it('is matched to the plan by its script', () => {
    assert.equal(evidence[0].script, WALKTHROUGH_ITEM.script);
    assert.ok(!storyboard.leftOut.some((item) => item.kind === 'walkthrough'));
  });

  it('shows the overview with its chapters, on the GIF, without chapter stills', () => {
    const overview = findScene(storyboard, 'node-configuration');
    assert.equal(overview.content.video, WALKTHROUGH_ITEM.files.mp4);
    assert.equal(overview.content.picture, WALKTHROUGH_ITEM.files.gif);
    assert.equal(overview.content.player, WALKTHROUGH_ITEM.files.player);
    assert.deepEqual(
      overview.content.chapters,
      CHAPTERS.map(({ title, seconds }) => ({ title, seconds })),
    );
    assert.ok(!storyboard.scenes.some((scene) => scene.layout === 'chapter'));
  });
});

describe('walkthroughs from the manifest and the PR', () => {
  it('keeps fresh comment walkthroughs beside a stale manifest one', () => {
    const otherScript = 'apps/site-e2e/src/walkthroughs/node-update.walk.ts';
    const staleManifestItem = {
      ...WALKTHROUGH_ITEM,
      id: 'node-update',
      script: otherScript,
      commit: OLD_COMMIT,
    };
    const commentItems = readEvidenceFromComments([
      { body: WALKTHROUGH_COMMENT },
    ]);
    const freshUpdate = {
      ...commentItems[0],
      id: 'node-update',
      script: otherScript,
    };
    const combined = combineEvidence(
      [staleManifestItem],
      [...commentItems, freshUpdate],
      HEAD,
    );
    assert.deepEqual(
      combined.map((item) => [item.id, item.commit]),
      [
        ['node-update', HEAD],
        ['node-configuration', HEAD],
      ],
    );
    const storyboard = buildStoryboard({
      ...buildInputs({ comments: [] }),
      evidence: combined,
    });
    assert.ok(!storyboard.leftOut.some((item) => item.kind === 'walkthrough'));
    assert.ok(!storyboard.stale.some((item) => item.kind === 'walkthrough'));
  });

  it('keeps the later of two stale copies, and the comment on a tie', () => {
    const stale = { ...API_ITEM, commit: OLD_COMMIT };
    const earlier = { ...stale, capturedAt: '2026-12-01T07:00:00Z' };
    const later = { ...stale, capturedAt: '2026-12-01T09:00:00Z' };
    const keptCopy = (manifestItem, commentItem) =>
      combineEvidence([manifestItem], [commentItem], HEAD)[0];
    assert.equal(keptCopy(earlier, later), later);
    assert.equal(keptCopy(later, earlier), later);
    const commentCopy = { ...earlier };
    assert.equal(keptCopy(earlier, commentCopy), commentCopy);
  });

  it('keeps the manifest copy when both were captured at head', () => {
    const manifestItem = { ...API_ITEM, commit: HEAD };
    const commentItem = { ...API_ITEM, commit: HEAD };
    assert.equal(
      combineEvidence([manifestItem], [commentItem], HEAD)[0],
      manifestItem,
    );
  });
});

describe('a spec proof', () => {
  it('matches the red-green spec path exactly, never part of it', () => {
    for (const [provenBy, isShown] of [
      ['apps/api/src/app/nodes/refusal.spec.ts', true],
      ['refusal.spec.ts', false],
      ['apps/api/src/app/nodes/other-refusal.spec.ts', false],
    ]) {
      const plan = structuredClone(PLAN);
      plan.evidence.find((item) => item.kind === 'safety').details.provenBy = [
        provenBy,
      ];
      const storyboard = buildStoryboard({
        ...buildInputs({ plan }),
        evidence: [RED_GREEN_ITEM],
      });
      assert.equal(
        findScene(storyboard, 'nothing-sent-unseen').content.isProven,
        isShown,
        provenBy,
      );
    }
  });
});

describe('the narration of an answered finding', () => {
  function narrateReview(answerLead) {
    const comments = buildCommentsAnsweredAs(answerLead);
    return findScene(buildStoryboard(buildInputs({ comments })), 'review')
      .narration;
  }

  it('reads a Partly fixed answer under the same label as its card', () => {
    assert.match(
      narrateReview('**Important, partly fixed.**'),
      /Partly fixed: The card now reads the revision from the node's state\./,
    );
  });

  it('reads a Left answer as Left, not Declined', () => {
    const narration = narrateReview('**Important, left.**');
    assert.match(
      narration,
      /Left: The card now reads the revision from the node's state\./,
    );
    assert.doesNotMatch(narration, /Declined|not on the PR/);
  });

  it('reads a fix that opens with a link as the sentence after it, on the slide and aloud (#269)', () => {
    const comments = [1, 2].map((part) => ({
      id: part,
      body: readFileSync(
        new URL(`./review-fixtures/pr-269-${part}.md`, import.meta.url),
        'utf8',
      ),
    }));
    const review = findScene(
      buildStoryboard(buildInputs({ comments })),
      'review',
    );
    const doneWhenFix =
      "A linked comment says waits under 3 s play at real speed, worker-settings's 1.9 s wait on host-one plays at real speed on screen, and worker-update's 8 s waits are the time-lapse proof.";
    assert.equal(review.content.findings[1].fix, doneWhenFix);
    assert.ok(review.narration.includes(`Fixed: ${doneWhenFix}`));
    assert.doesNotMatch(review.narration, /https:/);
  });
});

describe('a review stopped at the round-3 cap', () => {
  it('says so on the verified slide', () => {
    const roundThree = REVIEW_COMMENT.replace(
      'Review round 1',
      'Review round 3',
    );
    const storyboard = buildStoryboard(
      buildInputs({
        comments: [
          { id: 1, body: roundThree },
          {
            id: 2,
            body: ADDRESSED_COMMENT.replace('Round 1', 'Round 3'),
          },
        ],
      }),
    );
    const verified = findScene(storyboard, 'verified');
    assert.equal(
      verified.content.reviewNote,
      'Review stopped at the round-3 cap',
    );
    assert.match(verified.narration, /Review stopped at the round-3 cap/);
  });

  it('names the round-2 cap for a docs-only plan', () => {
    const roundTwo = REVIEW_COMMENT.replace('Review round 1', 'Review round 2');
    const storyboard = buildStoryboard(
      buildInputs({
        plan: {
          ...buildInputs().plan,
          kindOfWork: 'docs-only',
          noShowcase: true,
          evidence: [],
        },
        comments: [
          { id: 1, body: roundTwo },
          { id: 2, body: ADDRESSED_COMMENT.replace('Round 1', 'Round 2') },
        ],
      }),
    );
    assert.equal(
      findScene(storyboard, 'verified').content.reviewNote,
      'Review stopped at the round-2 cap',
    );
  });

  it('is not claimed for a review that ended clean', () => {
    const verified = findScene(buildFullStoryboard(), 'verified');
    assert.equal(verified.content.reviewNote, null);
  });
});

describe('slide ids', () => {
  it('are unique and at most 64 characters', () => {
    const plan = structuredClone(PLAN);
    plan.evidence.find((item) => item.kind === 'safety').id =
      'refused-send-proof';
    const longPage = `nodes/${'a'.repeat(80)}`;
    const longComment = SCREENSHOTS_COMMENT.replaceAll(
      'nodes/sample-node',
      longPage,
    ).replaceAll('nodes-sample-node', longPage.replace('/', '-'));
    const storyboard = buildStoryboard({
      ...buildInputs({ plan, comments: [{ id: 1, body: longComment }] }),
      evidence: combineEvidence(
        [RED_GREEN_ITEM],
        readEvidenceFromComments([{ body: longComment }]),
        HEAD,
      ),
    });
    const ids = storyboard.scenes.map((scene) => scene.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.every((id) => id.length <= 64));
    assert.ok(ids.includes('refused-send-proof-2'));
  });
});

describe('what happens after merge', () => {
  it('ends a long step at a sentence', () => {
    const body = `Closes #244.\n\nWhy.\n\n## After merge\n\n- Deploy to host-one and watch the node card for a day. That waits on the bench test on host-four, which needs the drain pump wired and a cold night to prove anything.`;
    const storyboard = buildStoryboard(
      buildInputs({
        pullRequest: { ...buildInputs().pullRequest, body },
      }),
    );
    assert.deepEqual(findScene(storyboard, 'next').content.steps, [
      'Deploy to host-one and watch the node card for a day.',
    ]);
  });
});

describe('freshness', () => {
  it('matches a short commit against the full head', () => {
    assert.equal(isCapturedAt({ commit: HEAD.slice(0, 7) }, HEAD), true);
    assert.equal(isCapturedAt({ commit: OLD_COMMIT }, HEAD), false);
    assert.equal(isCapturedAt({ commit: null }, HEAD), false);
    assert.equal(isCapturedAt({ commit: HEAD.slice(0, 4) }, HEAD), false);
  });

  it('recaptures screenshots with the planned pages and mode', () => {
    const inputs = buildInputs();
    const [screenshots] = readEvidenceFromComments([
      { body: SCREENSHOTS_COMMENT.replaceAll(HEAD.slice(0, 7), OLD_COMMIT) },
    ]);
    const storyboard = buildStoryboard({ ...inputs, evidence: [screenshots] });
    assert.equal(
      storyboard.stale[0].command,
      'ptah screenshots 270 nodes/sample-node',
    );
  });
});

describe('evidence captured before head', () => {
  const NITS_CLEAN_UP = [
    'apps/api/src/app/nodes/node-configurations.service.spec.ts',
    'docs/Showcase.md',
  ];
  const DOCS_ONLY = ['docs/Safety.md', 'README.md', 'apps/site/README.md'];
  const NODE_CARD_FIX = ['apps/site/src/app/nodes/node-card.component.ts'];
  const SCREENSHOTS_COMMIT = 'fed4321';

  function buildCapturedEarlier(changedFiles, plan = PLAN) {
    const inputs = buildInputs({ plan });
    const screenshots = readEvidenceFromComments([
      {
        body: SCREENSHOTS_COMMENT.replaceAll(
          HEAD.slice(0, 7),
          SCREENSHOTS_COMMIT,
        ),
      },
    ]);
    const evidence = [
      ...screenshots,
      { ...WALKTHROUGH_ITEM, commit: OLD_COMMIT },
      API_ITEM,
      { ...RED_GREEN_ITEM, commit: OLD_COMMIT },
    ];
    return buildStoryboard({
      ...inputs,
      evidence,
      changedFilesSinceCapture: {
        [OLD_COMMIT]: changedFiles,
        [SCREENSHOTS_COMMIT]: changedFiles,
      },
    });
  }

  function listStaleIds(storyboard) {
    return storyboard.stale.map((item) => item.id);
  }

  it('stays current when the clean-up touched only a spec constant and a docs file', () => {
    const storyboard = buildCapturedEarlier(NITS_CLEAN_UP);
    assert.deepEqual(storyboard.stale, []);
    assert.deepEqual(storyboard.recaptureCommands, []);
  });

  it('stays current after a docs-only commit', () => {
    const storyboard = buildCapturedEarlier(DOCS_ONLY);
    assert.deepEqual(storyboard.stale, []);
  });

  it('lists the screenshots and walkthrough when a component on their page changed', () => {
    const storyboard = buildCapturedEarlier(NODE_CARD_FIX);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
    ]);
    assert.deepEqual(storyboard.stale[0], {
      id: 'pr-screenshots',
      kind: 'screenshots',
      commit: SCREENSHOTS_COMMIT,
      reason:
        'changed since fed4321: apps/site/src/app/nodes/node-card.component.ts',
      command: 'ptah screenshots 270 nodes/sample-node',
    });
    assert.deepEqual(storyboard.recaptureCommands, [
      'ptah screenshots 270 nodes/sample-node',
      'ptah walkthrough 270',
    ]);
  });

  it('lists the API examples, and the proof whose project it is, when the server changed', () => {
    const storyboard = buildCapturedEarlier([
      'apps/api/src/app/nodes/nodes.controller.ts',
      'libs/contracts/src/node.ts',
      'libs/contracts/src/room.ts',
      'libs/contracts/src/index.ts',
    ]);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
      'configuration-api',
      'refused-send-proof',
    ]);
    assert.equal(
      storyboard.stale[2].reason,
      'changed since 0ld0000: apps/api/src/app/nodes/nodes.controller.ts, libs/contracts/src/node.ts, libs/contracts/src/room.ts and 1 more',
    );
  });

  it('counts the screenshots and walkthrough stale when the web app outside its source changed', () => {
    const storyboard = buildCapturedEarlier([
      'apps/site/public/favicon.ico',
      'apps/site/project.json',
      'apps/site/proxy.conf.json',
    ]);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
    ]);
  });

  it('counts what the server shows stale when its build config changed', () => {
    const storyboard = buildCapturedEarlier(['apps/api/webpack.config.js']);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
      'configuration-api',
      'refused-send-proof',
    ]);
  });

  it('keeps the screenshots current after a lint or tsconfig edit in the web app', () => {
    const storyboard = buildCapturedEarlier([
      'apps/site/eslint.config.mjs',
      'apps/site/tsconfig.app.json',
    ]);
    assert.deepEqual(storyboard.stale, []);
  });

  it('lists a red-green proof when its own spec changed, and only that', () => {
    const storyboard = buildCapturedEarlier([
      'apps/api/src/app/nodes/refusal.spec.ts',
    ]);
    assert.deepEqual(listStaleIds(storyboard), ['refused-send-proof']);
  });

  it('lists a red-green proof when its project changed outside the app source', () => {
    const storyboard = buildCapturedEarlier(['apps/api/vite.config.mts']);
    assert.deepEqual(listStaleIds(storyboard), ['refused-send-proof']);
  });

  it('counts a walkthrough stale when its own script changed', () => {
    const storyboard = buildCapturedEarlier([WALKTHROUGH_ITEM.script]);
    assert.deepEqual(listStaleIds(storyboard), ['node-configuration']);
  });

  it('counts a walkthrough stale when its recorder changed', () => {
    const storyboard = buildCapturedEarlier([
      'apps/site-e2e/src/support/walkthrough/overlays.ts',
    ]);
    assert.deepEqual(listStaleIds(storyboard), ['node-configuration']);
  });

  it('counts a walkthrough stale when a helper its script imports changed', () => {
    const storyboard = buildCapturedEarlier([
      'apps/site-e2e/src/support/emulated-device.ts',
    ]);
    assert.deepEqual(listStaleIds(storyboard), ['node-configuration']);
  });

  it('counts a walkthrough stale when its stack setup changed, but not for a stack spec', () => {
    const storyboard = buildCapturedEarlier([
      'apps/site-e2e/src/stack/test-devices.ts',
      'apps/site-e2e/src/stack/device-form.spec.ts',
    ]);
    assert.deepEqual(
      storyboard.stale[0].reason,
      'changed since 0ld0000: apps/site-e2e/src/stack/test-devices.ts',
    );
    assert.deepEqual(listStaleIds(storyboard), ['node-configuration']);
  });

  it('counts everything captured on a stack stale when the readings it is seeded with changed', () => {
    const storyboard = buildCapturedEarlier([
      'tools/stack/simulated-readings.mjs',
      'tools/stack/simulated-readings.test.mjs',
    ]);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
      'configuration-api',
    ]);
    assert.equal(
      storyboard.stale[0].reason,
      'changed since fed4321: tools/stack/simulated-readings.mjs',
    );
  });

  it('counts the screenshots stale when the seeder only they use changed', () => {
    const storyboard = buildCapturedEarlier(['tools/seed-history.mjs']);
    assert.deepEqual(listStaleIds(storyboard), ['pr-screenshots']);
  });

  it('counts a walkthrough stale when its pacing or captions changed', () => {
    const storyboard = buildCapturedEarlier([
      'tools/showcase/pacing.mjs',
      'tools/showcase/caption-placement.mjs',
      'tools/showcase/pacing.test.mjs',
    ]);
    assert.deepEqual(listStaleIds(storyboard), ['node-configuration']);
    assert.equal(
      storyboard.stale[0].reason,
      'changed since 0ld0000: tools/showcase/pacing.mjs, tools/showcase/caption-placement.mjs',
    );
  });

  it('counts a walkthrough stale when the tool and stack that record it changed', () => {
    const storyboard = buildCapturedEarlier([
      'apps/site-e2e/playwright.walkthrough.config.ts',
      'tools/stack.sh',
    ]);
    assert.deepEqual(listStaleIds(storyboard), ['node-configuration']);
  });

  it('counts the API examples stale when the stack they run on changed', () => {
    const storyboard = buildCapturedEarlier(['tools/stack/start.sh']);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
      'configuration-api',
    ]);
  });

  it('counts the API examples stale when their capture tool changed', () => {
    const storyboard = buildCapturedEarlier(['tools/showcase/api-capture.mjs']);
    assert.deepEqual(listStaleIds(storyboard), ['configuration-api']);
  });

  it('counts every item stale when the installed packages changed', () => {
    const storyboard = buildCapturedEarlier(['package-lock.json']);
    assert.deepEqual(listStaleIds(storyboard), [
      'pr-screenshots',
      'node-configuration',
      'configuration-api',
      'refused-send-proof',
    ]);
  });

  it('lists a red-green proof when only a shared library its spec imports changed', () => {
    const storyboard = buildCapturedEarlier(['libs/shared/src/lib/timer.ts']);
    assert.ok(listStaleIds(storyboard).includes('refused-send-proof'));
    assert.equal(
      storyboard.stale.find((item) => item.id === 'refused-send-proof').reason,
      'changed since 0ld0000: libs/shared/src/lib/timer.ts',
    );
  });

  it('counts an item stale, with the reason, when its capture commit cannot be found', () => {
    const storyboard = buildCapturedEarlier(null);
    assert.deepEqual(
      storyboard.stale.map((item) => item.reason),
      [
        'capture commit fed4321 cannot be found',
        'capture commit 0ld0000 cannot be found',
        'capture commit 0ld0000 cannot be found',
        'capture commit 0ld0000 cannot be found',
      ],
    );
  });

  it('marks current evidence as captured before head, not as stale', () => {
    const storyboard = buildCapturedEarlier(NITS_CLEAN_UP);
    const [reference] = findScene(storyboard, 'configuration-api').evidence;
    assert.equal(reference.isStale, false);
    assert.equal(reference.isCapturedAtHead, false);
  });

  it('shows a proof as run when nothing it runs changed since', () => {
    const plan = structuredClone(PLAN);
    plan.evidence.find((item) => item.kind === 'safety').details.provenBy = [
      'apps/api/src/app/nodes/refusal.spec.ts',
    ];
    const storyboard = buildCapturedEarlier(NITS_CLEAN_UP, plan);
    const safety = findScene(storyboard, 'nothing-sent-unseen');
    assert.equal(safety.content.isProven, true);
    assert.match(
      safety.narration,
      /green at 0ld0000 in the red-green run, and nothing it runs has changed since/,
    );
  });
});

describe('the title', () => {
  it('drops the conventional-commit prefix', () => {
    assert.equal(
      describePullRequestTitle('feat(tools): capture API examples'),
      'Capture API examples',
    );
  });
});

describe('a terminal session', () => {
  const planWithTerminal = {
    ...PLAN,
    evidence: [...PLAN.evidence, TERMINAL_PLAN_ITEM],
  };

  function buildTerminalStoryboard({
    evidence = [TERMINAL_ITEM],
    changedFiles,
  } = {}) {
    return buildStoryboard(
      buildInputs({
        plan: planWithTerminal,
        evidence,
        evidenceData: { [TERMINAL_ITEM.files.data]: TERMINAL_SESSION },
        changedFilesSinceCapture:
          changedFiles === undefined ? {} : { [OLD_COMMIT]: changedFiles },
      }),
    );
  }

  function findTerminalScene(storyboard) {
    return storyboard.scenes.find((scene) => scene.layout === 'terminal');
  }

  it('becomes a See it slide with its video, the command and the end of its transcript', () => {
    const scene = findTerminalScene(buildTerminalStoryboard());
    assert.equal(scene.id, 'agent-update');
    assert.equal(scene.act, ACTS.seeIt);
    assert.equal(scene.content.video, TERMINAL_ITEM.files.mp4);
    assert.equal(scene.content.picture, TERMINAL_ITEM.files.poster);
    assert.equal(scene.content.command, 'tools/agent-update.sh --dry-run');
    assert.equal(scene.content.exitCode, 0);
    assert.match(scene.content.transcript, /now 1\.3\.0$/);
    assert.match(scene.narration, /^Watch for this\. The agent updates itself/);
    assert.doesNotMatch(scene.narration, /exits/);
  });

  it('is no longer left out of the deck', () => {
    const storyboard = buildTerminalStoryboard();
    assert.equal(
      storyboard.leftOut.some((item) => item.id === TERMINAL_PLAN_ITEM.id),
      false,
    );
  });

  it('is left out, with its reason, when nothing captured it', () => {
    const storyboard = buildTerminalStoryboard({ evidence: [] });
    assert.deepEqual(
      storyboard.leftOut.find((item) => item.id === TERMINAL_PLAN_ITEM.id),
      {
        id: 'agent-update',
        kind: 'terminal',
        reason:
          'planned, but nothing on the PR or in this checkout’s manifest captured it',
      },
    );
  });

  it('turns stale when any file but docs and tests changes, since the command can run anything', () => {
    const oldItem = { ...TERMINAL_ITEM, commit: OLD_COMMIT };
    const staleAfter = (changedFiles) =>
      buildTerminalStoryboard({ evidence: [oldItem], changedFiles }).stale;
    assert.deepEqual(staleAfter(['docs/Showcase.md', 'tools/x.test.mjs']), []);
    const [stale] = staleAfter(['packaging/debian/postinst']);
    assert.equal(
      stale.reason,
      'changed since 0ld0000: packaging/debian/postinst',
    );
    assert.equal(
      stale.command,
      'ptah terminal 270 agent-update -- tools/agent-update.sh --dry-run',
    );
  });

  it('names the plan file in its recapture command when ptah present was given one', () => {
    const [stale] = buildStoryboard(
      buildInputs({
        plan: planWithTerminal,
        planFile: 'dist/showcase/plans/283.json',
        evidence: [{ ...TERMINAL_ITEM, commit: OLD_COMMIT }],
        evidenceData: { [TERMINAL_ITEM.files.data]: TERMINAL_SESSION },
        changedFilesSinceCapture: { [OLD_COMMIT]: ['tools/x.mjs'] },
      }),
    ).stale;
    assert.equal(
      stale.command,
      'ptah terminal --plan dist/showcase/plans/283.json 270 agent-update -- tools/agent-update.sh --dry-run',
    );
  });

  it('narrates a token it masked without a variable, when there is no video to tell it', () => {
    const { mp4, ...stillFiles } = TERMINAL_ITEM.files;
    const scene = findTerminalScene(
      buildStoryboard(
        buildInputs({
          plan: planWithTerminal,
          evidence: [{ ...TERMINAL_ITEM, files: stillFiles }],
          evidenceData: {
            [TERMINAL_ITEM.files.data]: {
              ...TERMINAL_SESSION,
              maskedPatterns: ['a password in a URL'],
            },
          },
        }),
      ),
    );
    assert.match(
      scene.narration,
      /A password in a URL is masked wherever it was printed\.$/,
    );
    assert.deepEqual(scene.content.maskedCredentials, ['a password in a URL']);
  });

  it('is read back from its Terminal comment when this checkout has no manifest', () => {
    const [item] = readEvidenceFromComments([
      { body: 'unrelated' },
      { body: TERMINAL_COMMENT },
    ]);
    assert.deepEqual(item, {
      id: 'agent-update',
      kind: 'terminal',
      commit: HEAD.slice(0, 7),
      commentMarker: '<!-- showcase-terminal:agent-update -->',
      command: 'tools/agent-update.sh --dry-run',
      files: TERMINAL_ITEM.files,
      summary: '$ tools/agent-update.sh --dry-run',
    });
  });
});

describe('captures recorded under their plan ids', () => {
  function buildDashboardPlanItem(id, proves, mode) {
    return {
      id,
      kind: 'screenshots',
      proves,
      setup: '',
      capture: 'pre-review',
      details: { pages: ['dashboard'], mode, history: false },
    };
  }

  function buildDashboardComment(marker, imageBase, isAfterOnly) {
    const sides = isAfterOnly ? ['after'] : ['before', 'after'];
    const images = ['desktop', 'phone'].flatMap((formFactor) =>
      sides.map(
        (side) =>
          `<img src="${imageBase}/dashboard-${formFactor}-${side}.png" width="400">`,
      ),
    );
    const taken = isAfterOnly
      ? `Taken at \`${HEAD.slice(0, 7)}\` by \`ptah screenshots\`.`
      : `Before is the base, \`base000\`; after is this PR, \`${HEAD.slice(0, 7)}\`. Taken by \`ptah screenshots\`.`;
    return [
      marker,
      '## Screenshots',
      '',
      taken,
      '',
      '### `/dashboard`',
      '',
      `| ${images.join(' | ')} |`,
    ].join('\n');
  }

  function findScreenshotScenes(storyboard) {
    return storyboard.scenes.filter((scene) => scene.layout === 'screenshots');
  }

  describe('two plan items over one page', () => {
    const plan = {
      ...structuredClone(PLAN),
      evidence: [
        buildDashboardPlanItem(
          'dashboard-before-after',
          'The dashboard looks the same before and after.',
          'before-after',
        ),
        buildDashboardPlanItem(
          'dashboard-after-only',
          'The dashboard at head, after only.',
          'after-only',
        ),
      ],
    };
    const comments = [
      {
        body: buildDashboardComment(
          describeScreenshotsMarker('dashboard-before-after'),
          `${MEDIA}/dashboard-before-after`,
          false,
        ),
      },
      {
        body: buildDashboardComment(
          describeScreenshotsMarker('dashboard-after-only'),
          `${MEDIA}/dashboard-after-only`,
          true,
        ),
      },
    ];
    const evidence = readEvidenceFromComments(comments);
    const storyboard = buildStoryboard({
      ...buildInputs({ plan, comments: [] }),
      evidence,
    });

    it('reads each Screenshots comment back under its plan id', () => {
      assert.deepEqual(
        evidence.map((item) => [item.id, item.commentMarker]),
        [
          [
            'dashboard-before-after',
            '<!-- pr-screenshots:dashboard-before-after -->',
          ],
          [
            'dashboard-after-only',
            '<!-- pr-screenshots:dashboard-after-only -->',
          ],
        ],
      );
    });

    it('gives each its own slide under its own headline', () => {
      assert.deepEqual(
        findScreenshotScenes(storyboard).map((scene) => [
          scene.id,
          scene.onScreen,
          scene.content.hasBefore,
        ]),
        [
          [
            'dashboard-before-after-dashboard',
            'The dashboard looks the same before and after',
            true,
          ],
          [
            'dashboard-after-only-dashboard',
            'The dashboard at head, after only',
            false,
          ],
        ],
      );
      assert.ok(
        !storyboard.leftOut.some((item) => item.kind === 'screenshots'),
      );
    });
  });

  describe('a screenshots capture read from both its comment and the manifest', () => {
    const plan = {
      ...structuredClone(PLAN),
      evidence: [
        buildDashboardPlanItem(
          'dashboard-banner-node-name',
          'The status banner names the stubbed node sample-node.',
          'before-after',
        ),
      ],
    };
    const commentItems = readEvidenceFromComments([
      {
        body: buildDashboardComment('<!-- pr-screenshots -->', MEDIA, false),
      },
    ]);
    const recordedByHand = {
      ...commentItems[0],
      id: 'dashboard-banner-node-name',
      commentMarker: undefined,
      capturedAt: '2026-12-07T06:00:00Z',
    };
    const storyboard = buildStoryboard({
      ...buildInputs({ plan, comments: [] }),
      evidence: combineEvidence([recordedByHand], commentItems, HEAD),
    });

    it('still reads an older unnamed comment as pr-screenshots', () => {
      assert.equal(commentItems[0].id, 'pr-screenshots');
    });

    it('shows it once, under the plan item’s id and headline', () => {
      assert.deepEqual(
        findScreenshotScenes(storyboard).map((scene) => [
          scene.id,
          scene.onScreen,
        ]),
        [
          [
            'dashboard-banner-node-name-dashboard',
            'The status banner names the stubbed node sample-node',
          ],
        ],
      );
    });
  });

  describe('an older unnamed comment beside a reshoot from the plan', () => {
    const plan = {
      ...structuredClone(PLAN),
      evidence: [
        buildDashboardPlanItem(
          'dashboard-banner-node-name',
          'The status banner names the stubbed node sample-node.',
          'before-after',
        ),
      ],
    };
    const evidence = readEvidenceFromComments([
      {
        body: buildDashboardComment(
          '<!-- pr-screenshots -->',
          `${MEDIA}-by-hand`,
          false,
        ),
      },
      {
        body: buildDashboardComment(
          describeScreenshotsMarker('dashboard-banner-node-name'),
          `${MEDIA}/dashboard-banner-node-name`,
          false,
        ),
      },
    ]);
    const storyboard = buildStoryboard({
      ...buildInputs({ plan, comments: [] }),
      evidence,
    });

    it('shows the page once, from the capture under the plan id', () => {
      assert.deepEqual(
        findScreenshotScenes(storyboard).map((scene) => [
          scene.id,
          scene.content.desktop.after,
        ]),
        [
          [
            'dashboard-banner-node-name-dashboard',
            `${MEDIA}/dashboard-banner-node-name/dashboard-desktop-after.png`,
          ],
        ],
      );
    });

    it('keeps the older comment’s page when no capture under the plan id shows it', () => {
      const [olderItem] = evidence;
      assert.deepEqual(dropPagesShownUnderTheirPlanId([olderItem], plan), [
        olderItem,
      ]);
    });
  });

  describe('a walkthrough whose script has the project’s own suffix', () => {
    const playerData = {
      pullRequest: 270,
      commit: HEAD,
      kind: 'walkthrough',
      videos: [
        buildPlayerEntry(
          {
            name: 'notes-tour',
            title: 'Finding the notes',
            durationSeconds: 17,
          },
          CHAPTERS,
          1,
          { folder: 'walkthroughs', suffix: '.walk.mjs' },
          'notes-tour-from-plan',
        ),
      ],
    };
    const marker = '<!-- showcase-walkthrough -->';
    const [manifestItem] = buildManifestItems(
      playerData,
      MEDIA,
      marker,
      '2026-12-08T06:00:00Z',
    );
    const [commentItem] = readEvidenceFromComments([
      { body: renderWalkthroughComment(playerData, MEDIA, marker) },
    ]);

    it('is read back from its comment under its plan id, with its script', () => {
      assert.deepEqual(
        [commentItem?.id, commentItem?.script],
        ['notes-tour-from-plan', 'walkthroughs/notes-tour.walk.mjs'],
      );
    });

    it('shows one slide when read from both its comment and the manifest', () => {
      const unnamedCommentItem = { ...commentItem, id: 'notes-tour' };
      const plan = {
        ...structuredClone(PLAN),
        evidence: [
          {
            id: 'notes-tour-from-plan',
            kind: 'walkthrough',
            proves: 'A reader finds the notes from the home page.',
            setup: '',
            capture: 'pre-review',
            details: { script: 'walkthroughs/notes-tour.walk.mjs' },
          },
        ],
      };
      const storyboard = buildStoryboard({
        ...buildInputs({ plan, comments: [] }),
        evidence: [unnamedCommentItem, manifestItem],
      });
      assert.deepEqual(
        storyboard.scenes
          .filter((scene) => scene.layout === 'walkthrough')
          .map((scene) => scene.id),
        ['notes-tour-from-plan'],
      );
    });
  });

  it('reads a walkthrough with a dotted name back under its whole name', () => {
    const playerData = {
      pullRequest: 270,
      commit: HEAD,
      kind: 'walkthrough',
      videos: [
        buildPlayerEntry(
          { name: 'notes.v2', title: 'Finding the notes', durationSeconds: 17 },
          CHAPTERS,
          1,
          { folder: 'walkthroughs', suffix: '.walk.mjs' },
        ),
      ],
    };
    const marker = '<!-- showcase-walkthrough -->';
    const [commentItem] = readEvidenceFromComments([
      { body: renderWalkthroughComment(playerData, MEDIA, marker) },
    ]);
    assert.equal(commentItem?.id, 'notes.v2');
  });

  describe('a walkthrough read from both its comment and the manifest', () => {
    const playerData = {
      pullRequest: 270,
      commit: HEAD,
      kind: 'walkthrough',
      videos: [
        buildPlayerEntry(
          {
            name: 'node-configuration',
            title: 'Configuring a node from its page',
            durationSeconds: 70,
          },
          CHAPTERS,
          CHAPTERS.length + 1,
          WALKTHROUGH_SCRIPTS,
          'send-walkthrough',
        ),
      ],
    };
    const marker = '<!-- showcase-walkthrough -->';
    const [manifestItem] = buildManifestItems(
      playerData,
      MEDIA,
      marker,
      '2026-12-08T06:00:00Z',
    );
    const [commentItem] = readEvidenceFromComments([
      { body: renderWalkthroughComment(playerData, MEDIA, marker) },
    ]);

    it('reads the plan id back from the comment', () => {
      assert.equal(commentItem.id, 'send-walkthrough');
    });

    it('shows one walkthrough slide, under the plan id, for a comment that names none', () => {
      const unnamedCommentItem = { ...commentItem, id: 'node-configuration' };
      const storyboard = buildStoryboard({
        ...buildInputs({ comments: [] }),
        evidence: [unnamedCommentItem, manifestItem],
      });
      assert.deepEqual(
        storyboard.scenes
          .filter((scene) => scene.layout === 'walkthrough')
          .map((scene) => scene.id),
        ['send-walkthrough'],
      );
    });
  });
});

describe('staleness in a project with two apps', () => {
  const CAPTURE_COMMIT = 'c0ffee1';
  const PROJECT_WITH_TWO_APPS = {
    evidenceDependencies: { screenshots: ['shared/'] },
    appEvidenceDependencies: {
      notes: { screenshots: ['notes/'] },
      admin: { screenshots: ['admin/'], walkthrough: ['admin/'] },
    },
    defaultApp: 'notes',
    redGreen: { projectFolders: [], sharedPaths: [] },
  };
  const PLAN_WITH_TWO_APPS = {
    evidence: [
      {
        id: 'notes-page',
        kind: 'screenshots',
        details: { pages: ['notes'], mode: 'after-only', history: false },
      },
      {
        id: 'people-page',
        kind: 'screenshots',
        app: 'admin',
        details: { pages: ['people'], mode: 'after-only', history: false },
      },
    ],
  };

  function findReason(item, changedFiles) {
    return findStaleReason(
      {
        headSha: HEAD,
        plan: PLAN_WITH_TWO_APPS,
        project: PROJECT_WITH_TWO_APPS,
        changedFilesSinceCapture: { [CAPTURE_COMMIT]: changedFiles },
      },
      { kind: 'screenshots', commit: CAPTURE_COMMIT, ...item },
    );
  }

  it("marks only the changed app's captures stale", () => {
    const adminChange = ['admin/people.mjs'];
    assert.equal(
      findReason({ id: 'people-page' }, adminChange),
      'changed since c0ffee1: admin/people.mjs',
    );
    assert.equal(findReason({ id: 'notes-page' }, adminChange), null);
  });

  it('follows the app a capture recorded, when no plan item has its id', () => {
    assert.equal(
      findReason({ id: 'pr-screenshots', app: 'admin' }, ['admin/audit.mjs']),
      'changed since c0ffee1: admin/audit.mjs',
    );
    assert.equal(
      findReason({ id: 'pr-screenshots' }, ['admin/audit.mjs']),
      null,
    );
  });

  it('shoots pages given by hand again on the app they were shot on', () => {
    const storyboard = buildStoryboard({
      ...buildInputs({ plan: null }),
      project: PROJECT_WITH_TWO_APPS,
      evidence: [
        {
          id: 'pr-screenshots',
          kind: 'screenshots',
          app: 'admin',
          commit: CAPTURE_COMMIT,
          files: {
            'audit-desktop-after':
              'https://media.example/audit-desktop-after.png',
          },
        },
      ],
      changedFilesSinceCapture: { [CAPTURE_COMMIT]: ['admin/audit.mjs'] },
    });
    assert.deepEqual(storyboard.recaptureCommands, [
      'ptah screenshots --app admin --after-only 270 audit',
    ]);
  });

  it("lets an app's own files replace the project's, and falls back to them for a kind the app names none for", () => {
    assert.equal(
      findReason({ id: 'people-tour', kind: 'walkthrough', app: 'notes' }, [
        'notes/list.mjs',
      ]),
      'changed since c0ffee1: notes/list.mjs',
    );
    assert.equal(
      findReason(
        {
          id: 'pr-screenshots',
          app: 'admin',
        },
        ['shared/theme.css'],
      ),
      null,
    );
  });
});

describe('a screenshots item for the home page', () => {
  const HOME_PLAN_ITEM = {
    id: 'home-page',
    kind: 'screenshots',
    proves: 'The home page lists the latest work.',
    setup: '',
    capture: 'pre-review',
    details: { pages: ['/', 'about'], mode: 'before-after', history: false },
  };
  const HOME_ITEM = {
    id: 'home-page',
    kind: 'screenshots',
    commit: HEAD,
    pages: ['/', 'about'],
    files: {
      '-desktop-before': `${MEDIA}/home-page/-desktop-before.png`,
      '-desktop-after': `${MEDIA}/home-page/-desktop-after.png`,
      '-phone-after': `${MEDIA}/home-page/-phone-after.png`,
      'about-desktop-after': `${MEDIA}/home-page/about-desktop-after.png`,
    },
  };

  function buildHomeStoryboard(item, plan) {
    return buildStoryboard(
      buildInputs({ comments: [], evidence: [item], plan }),
    );
  }

  it('gets a slide for the page at /, beside its other pages', () => {
    const storyboard = buildHomeStoryboard(HOME_ITEM, {
      ...PLAN,
      evidence: [HOME_PLAN_ITEM],
    });
    const home = findScene(storyboard, 'home-page');
    assert.equal(home.content.page, '/');
    assert.equal(home.content.hasBefore, true);
    assert.equal(home.content.desktop.after, HOME_ITEM.files['-desktop-after']);
    assert.equal(home.onScreen, 'The home page lists the latest work');
    assert.equal(
      findScene(storyboard, 'home-page-about').content.page,
      '/about',
    );
    assert.deepEqual(storyboard.leftOut, []);
  });

  it('is shot again as /, though its comment names the page by an empty path', () => {
    const storyboard = buildHomeStoryboard(
      { ...HOME_ITEM, id: 'pr-screenshots', commit: OLD_COMMIT, pages: [''] },
      { ...PLAN, evidence: [] },
    );
    assert.deepEqual(storyboard.recaptureCommands, [
      'ptah screenshots 270 / about',
    ]);
  });
});

describe('a capture no slide can be made from', () => {
  const REASON =
    'captured, but its picture, video or data could not be read, so it is not on the page';

  it('is named as left out when the plan has it', () => {
    const storyboard = buildStoryboard(
      buildInputs({ comments: [], evidenceData: {}, evidence: [API_ITEM] }),
    );
    assert.deepEqual(
      storyboard.leftOut.find((item) => item.id === API_ITEM.id),
      { id: API_ITEM.id, kind: 'api-examples', reason: REASON },
    );
  });

  it('is named as left out when the plan does not have it', () => {
    const storyboard = buildStoryboard(
      buildInputs({
        comments: [],
        plan: { ...PLAN, evidence: [] },
        evidence: [
          {
            id: 'pr-screenshots',
            kind: 'screenshots',
            commit: HEAD,
            files: { 'no-form-factor': `${MEDIA}/no-form-factor.png` },
          },
        ],
      }),
    );
    assert.deepEqual(storyboard.leftOut, [
      { id: 'pr-screenshots', kind: 'screenshots', reason: REASON },
    ]);
  });
});

describe('a bench run in the PR body', () => {
  const PASSED =
    '**Bench run on host-four: passed.** Each line fell when the agent died.';
  const FAILED =
    '**Bench run on host-four: failed.** The third line stayed high.';
  const UNSTATED =
    '**Bench run on host-four:** before the change, all lines on.';

  function buildWithBullets(bullets, plan = PLAN) {
    const inputs = buildInputs({ comments: [], plan });
    return buildStoryboard({
      ...inputs,
      pullRequest: {
        ...inputs.pullRequest,
        body: `Closes #244.\n\n## Verified locally\n\n${bullets.map((bullet) => `- ${bullet}`).join('\n')}`,
      },
    });
  }

  function planProvenBy(...provenBy) {
    const plan = structuredClone(PLAN);
    plan.evidence.find((item) => item.kind === 'safety').details.provenBy =
      provenBy;
    return plan;
  }

  function findBenchProof(bullets, plan) {
    return findScene(
      buildWithBullets(bullets, plan),
      'nothing-sent-unseen',
    ).content.proofs.at(-1).shownBy;
  }

  it('proves a safety item with "passed" straight after the host, then what was seen', () => {
    assert.equal(
      findBenchProof([PASSED]),
      'the bench run on host-four in Verified locally',
    );
    assert.deepEqual(buildWithBullets([PASSED]).uncountedRuns, []);
  });

  for (const bullet of [
    '**Bench run on host-four:** each line fell, as it should, and all passed.',
    'Bench run on host-four: passed. Each line fell.',
    '**Bench run on host-four**: passed. Each line fell.',
    '**Bench run on host-four, passed:** each line fell.',
    '**Bench run on host-four: passed**. Each line fell.',
    '**Bench run on host-four: Passed.** Each line fell.',
    '**Bench run on host-four: passed 4/5.** Each line fell.',
    '**Bench run on host-four: passed: 4 out of 5.** Each line fell.',
    '**Bench run on host-four: passed, 5 of 5.** Each line fell.',
    '**Bench run on host-four: passed. Mostly.** Each line fell.',
    '**Bench run on host-four: not passed.** Each line stayed.',
    '**Bench run on host-four: completed with errors.** Each line fell.',
    '**Bench run on host-four: worked.** Each line fell.',
    '**Bench run on host-four: failed midway.** Nothing was left on.',
    '**Bench run on host-four: Failed.** The line stayed on.',
    '**Bench run on host-four: failed** The line stayed on.',
    '**Bench run on host-four: failed:** the line stayed on.',
    '**Bench run on `host-four`: failed.** The line stayed on.',
    'Bench run on **host-four**: failed. The line stayed on.',
    '**Bench run on host-four:** the cut-off failed: the line stayed on.',
    'Bench run on host-four: the cut-off failed: the line stayed on.',
    'Bench run on host-four: failed. The line stayed on.',
    '**Bench run on `host-four`: passed.** Each line fell.',
    '**bench run on host-four: passed.** Each line fell.',
    '**Bench run on host-four: passed.**',
    '**Bench run on host-four:** the restart passed; the third line stayed on.',
    '**Bench run on host-four:** the restart passed. The cut-off is untried.',
    '**Bench run on host-four:** pending.',
  ]) {
    it(`proves nothing with no result in its place, blocks one that passed, and is named: ${bullet}`, () => {
      assert.equal(findBenchProof([bullet]), null);
      const [named, ...others] = buildWithBullets([bullet]).uncountedRuns;
      assert.deepEqual(others, []);
      assert.equal(named.name, 'host-four');
      assert.equal(named.hasFailed, false);
      for (const bullets of [
        [bullet, PASSED],
        [PASSED, bullet],
      ]) {
        assert.equal(findBenchProof(bullets), null);
        assert.equal(buildWithBullets(bullets).uncountedRuns.length, 1);
      }
    });
  }

  it('is outweighed by one that failed on the same host, in either order', () => {
    const plan = planProvenBy('host-four bench run');
    for (const bullets of [
      [PASSED, FAILED],
      [FAILED, PASSED],
      [PASSED, '**Bench run on Host-Four: failed.**', UNSTATED],
    ]) {
      const storyboard = buildWithBullets(bullets, plan);
      const { content, narration } = findScene(
        storyboard,
        'nothing-sent-unseen',
      );
      assert.equal(content.isProven, false);
      assert.match(
        narration,
        /Failed: host-four bench run \(the bench run on host-four in Verified locally\)/i,
      );
      assert.equal(
        storyboard.uncountedRuns.filter((run) => run.hasFailed).length,
        1,
      );
    }
    const passedOnly = buildWithBullets([PASSED, PASSED], plan);
    assert.equal(
      findScene(passedOnly, 'nothing-sent-unseen').content.isProven,
      true,
    );
  });

  it('blocks a proof that names a failed host beside one that passed', () => {
    const bullets = [PASSED, '**Bench run on host-five: failed.** Stuck.'];
    assert.equal(
      findBenchProof(bullets, planProvenBy('runs on host-four and host-five')),
      null,
    );
    assert.notEqual(findBenchProof(bullets), null);
  });

  it('proves two hosts with a run on each', () => {
    const bothPassed = [PASSED, PASSED.replace('host-four', 'host-five')];
    assert.equal(
      findBenchProof(
        bothPassed,
        planProvenBy('runs on host-four and host-five'),
      ),
      'the bench run on host-four in Verified locally, and the bench run on host-five in Verified locally',
    );
  });

  it('is stopped by a failed one that is nested, numbered or worded otherwise', () => {
    for (const line of [
      `- The rest:\n  - ${FAILED}`,
      `1. ${FAILED}`,
      '- **Second bench run on host-four: failed.** Stuck.',
      '- **Bench test of host-four: failed.** Stuck.',
    ]) {
      const [first, ...others] = line.replace(/^- /, '').split('\n');
      const bullets = line.startsWith('- ')
        ? [PASSED, [first, ...others].join('\n')]
        : [`${PASSED}\n${line}`];
      assert.equal(findBenchProof(bullets), null, line);
      assert.equal(buildWithBullets(bullets).uncountedRuns.length, 1, line);
    }
  });

  it('counts only for a proof naming that very host', () => {
    for (const host of ['host-three', 'host', 'four', 'host-four-b']) {
      const bullet = PASSED.replace('host-four', host);
      assert.equal(findBenchProof([bullet]), null, host);
    }
  });

  it('is never read from prose', () => {
    for (const bullet of [
      '**Not bench-run on host-four yet.** That waits on the agent release.',
      'The bench test on host-four passed.',
      `The unit tests pass. ${PASSED}`,
    ]) {
      assert.equal(findBenchProof([bullet]), null, bullet);
    }
  });

  it('is named as uncounted only when a safety proof names its host', () => {
    const withoutSafety = { ...PLAN, evidence: [] };
    assert.deepEqual(
      buildWithBullets([UNSTATED, FAILED], withoutSafety).uncountedRuns,
      [],
    );
    assert.deepEqual(
      buildWithBullets(['**Bench run on host-nine: failed.** Stuck.'])
        .uncountedRuns,
      [],
    );
  });
});

describe('a check the PR body says was not run', () => {
  function buildVerified(bullets) {
    const inputs = buildInputs({ comments: [] });
    const storyboard = buildStoryboard({
      ...inputs,
      pullRequest: {
        ...inputs.pullRequest,
        body: `Closes #244.\n\n## Verified locally\n\n${bullets.map((bullet) => `- ${bullet}`).join('\n')}`,
      },
    });
    return {
      shown: storyboard.scenes
        .filter((scene) => scene.layout === 'verified')
        .flatMap((scene) => scene.content.checks.map((check) => check.lead)),
      notRun: storyboard.notRun,
      storyboard,
    };
  }

  for (const bullet of [
    '**Not run on a real host:** nothing ran on arm64.',
    '**Not run:** Cypress locally.',
    '**Not yet tested here:** the arm64 build.',
    '**The comparison was not run, and waiving it is the owner’s call.** One word changes.',
    'The linter could not run here: it is not installed.',
    'The source check, which needs a mirror, was not run locally. CI runs it.',
    '**The source check**, which needs a mirror, was not run locally.',
    '**The source check**: not run, for lack of a mirror.',
    '**No part of it has run on a real box.** Only in a container.',
    '`round-trip` not run: this change touches no migration or server code.',
    '`round-trip` was not run here, since nothing in this change touches the schema.',
    '`npm run lint:shell` could not run here: shellcheck is not installed on this machine.',
    '`lint` and `synth` were not run, and CI ran no task for them.',
    'The host tests, `lint:shell` and `synth` were not run locally: CI runs them.',
    'Cypress itself was not run.',
    'The gate was not run: only one workflow condition changes.',
    'Not done: shellcheck is not installed here, so there is no shellcheck target.',
    '**Not done here:** no snapshot was taken.',
    'Not verifiable here: real hardware. This is tools only, with no app code.',
    'I could not test on hardware: there is none here.',
    'I did not run the full sandbox, because its ports may be in use.',
    '**Not hardware-tested.** The change is covered by its unit tests only.',
    'Not tested against a real broker or agents.',
    'Nothing was run against the real settings file.',
    'Phone layout: not tested, for lack of a phone.',
    'Bench run on host-four: not run.',
    'The phone layout was not checked.',
    'The arm64 image was not tested.',
    'The page was not opened in a browser.',
    'The walkthrough on a phone was not run.',
    'Cypress cannot run here.',
    'I was not able to run Cypress.',
    'Unable to run Cypress here.',
    'Nothing ran on hardware.',
    'Not verified on hardware: no stale reading was produced there.',
  ]) {
    it(`is never shown as verified: ${bullet}`, () => {
      const { shown, notRun } = buildVerified([bullet, '**The form works.**']);
      assert.deepEqual(shown, ['The form works']);
      assert.deepEqual(notRun, [bullet.replaceAll(/\*\*|`/g, '')]);
    });
  }

  it('still shows a check that ran and mentions what did not', () => {
    const bullets = [
      'The unit tests pass. The host tests were not run locally; CI runs them.',
      '**The job does not run twice.** A second start is refused.',
      '**The form keeps its values.** The phone layout was not checked.',
      'The site check: 3 passed, 1 skipped.',
      'The remote migration check, with stubbed `sudo`: a clean run gives 0; killed by signal 3, did not run with a stale status 3, gives 1.',
      '**A cancelled job was not run.** The spec shows the queue drops it.',
      '**The migration was not run twice.** The second start found it done.',
      '**Skipped specs are named.** Each with its reason.',
      '`lint:shell` passes from its container, since it is not installed locally.',
      '**An unsigned release** could not be verified once downloaded, and was refused.',
      'The phone layout was not checked at first. It is now checked on a phone.',
      '**No request left the site’s own origin** while the pages loaded.',
    ];
    const { shown, notRun } = buildVerified(bullets);
    assert.equal(shown.length, bullets.length);
    assert.deepEqual(notRun, []);
  });

  it('names the ones that may not have run, for the presenter to judge', () => {
    const unclear = [
      'A cancelled job was not run. The spec shows the queue drops it.',
      'The migration was not run.',
      'The phone layout was not checked at first. It is now checked on a phone.',
      'The password was not checked, since the account is locked.',
      'The token was not verified. The guard refused first.',
    ];
    const { storyboard, shown } = buildVerified([
      ...unclear,
      'The migration was not run twice.',
      '**The form works.**',
    ]);
    assert.deepEqual(storyboard.unclearChecks, unclear);
    assert.equal(shown.length, unclear.length + 2);
  });
});
