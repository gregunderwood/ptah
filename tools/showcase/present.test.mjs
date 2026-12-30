import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PRESENTATION_MARKER,
  PRESENTATION_POINTER,
  describeNoShowcaseRefusal,
  describeEvidenceFreshness,
  describeGateProblem,
  describeLeftOut,
  describeLongStatements,
  describeNotRun,
  describePicturesToCrop,
  describePresentPaths,
  describeHeadProblem,
  describeLessonProblem,
  describeStoryboardProblem,
  describeUnclearChecks,
  describeUncountedRuns,
  describeUnprovenProofs,
  findGateRun,
  findMediaProblem,
  mediaFileName,
  parseArguments,
  publishPresentation,
  readPlanIfAny,
  renderPresentationSection,
} from './present.mjs';
import { wrapInMarkers } from './presentation-section.mjs';
import { renderPlanComment } from './showcase-plan.mjs';
import {
  SCREENSHOTS_ITEM_ID,
  combineEvidence,
  readEvidenceFromComments,
} from './evidence-comments.mjs';
import { BENCH_RUN, SCENARIO_RUN } from './run-results.mjs';
import { buildStoryboard } from './storyboard.mjs';
import {
  API_ITEM,
  HEAD,
  MEDIA,
  PLAN,
  SCREENSHOTS_COMMENT,
  buildInputs,
} from './storyboard-fixtures.mjs';

const API_COMMENT = `<!-- showcase-api-examples -->
## API examples

Before is the merge-base, \`19e41c7\`; after is this PR, \`a87b06c\`. Every request and response in full: [api.json](https://media.example/pr/268/a87b06c-1/api.json).

### \`api-examples-on-this-pr\`

Proves it.`;

const RED_GREEN_COMMENT = `<!-- showcase-red-green -->
## Red-green proof

It was then run at this PR's head, \`3820697\`. Every test's result: [red-green.json](https://media.example/pr/9/red-green.json).

### \`rules-fix\`
`;

const DOCS_ONLY_PLAN = {
  ...PLAN,
  kindOfWork: 'docs-only',
  noShowcase: true,
  evidence: [],
};

describe('reading evidence back from the PR’s comments', () => {
  const items = readEvidenceFromComments([
    { body: 'unrelated' },
    { body: SCREENSHOTS_COMMENT },
    { body: API_COMMENT },
    { body: RED_GREEN_COMMENT },
  ]);

  it('reads the screenshots by page, form factor and side', () => {
    const screenshots = items.find((item) => item.id === SCREENSHOTS_ITEM_ID);
    assert.equal(screenshots.commit, HEAD.slice(0, 7));
    assert.deepEqual(Object.keys(screenshots.files), [
      'nodes-sample-node-desktop-before',
      'nodes-sample-node-desktop-after',
      'nodes-sample-node-phone-before',
      'nodes-sample-node-phone-after',
    ]);
  });

  it('reads the API examples and the red-green proof with their data and commit', () => {
    assert.deepEqual(
      items
        .filter((item) => item.kind !== 'screenshots')
        .map(({ id, kind, commit, files }) => ({ id, kind, commit, files })),
      [
        {
          id: 'api-examples-on-this-pr',
          kind: 'api-examples',
          commit: 'a87b06c',
          files: { data: 'https://media.example/pr/268/a87b06c-1/api.json' },
        },
        {
          id: 'rules-fix',
          kind: 'red-green',
          commit: '3820697',
          files: { data: 'https://media.example/pr/9/red-green.json' },
        },
      ],
    );
  });

  it('keeps every item by what it captures, so different ids all stay', () => {
    const combined = combineEvidence([API_ITEM], items, HEAD);
    assert.deepEqual(
      combined.map((item) => item.id),
      [
        'configuration-api',
        SCREENSHOTS_ITEM_ID,
        'api-examples-on-this-pr',
        'rules-fix',
      ],
    );
  });

  it('keeps the manifest’s copy of an item unless the comment’s is the one taken at head', () => {
    const atHead = { ...API_ITEM, commit: HEAD.slice(0, 7) };
    const commentCopy = { ...API_ITEM, commit: '0ld0000', files: {} };
    assert.equal(combineEvidence([atHead], [commentCopy], HEAD)[0], atHead);
    assert.equal(combineEvidence([commentCopy], [atHead], HEAD)[0], atHead);
  });
});

describe('checking the head', () => {
  const pushed = {
    pullRequestHead: HEAD,
    headBranch: '244-node-card',
    localBranchCommit: HEAD,
    currentBranch: '244-node-card',
    hasUncommittedChanges: false,
  };

  it('accepts a pushed, clean head', () => {
    assert.equal(describeHeadProblem(pushed), null);
  });

  it('accepts a checkout of another branch, or none of the PR’s', () => {
    assert.equal(
      describeHeadProblem({
        ...pushed,
        localBranchCommit: null,
        currentBranch: 'main',
        hasUncommittedChanges: true,
      }),
      null,
    );
  });

  it('refuses a local branch the PR does not have', () => {
    assert.match(
      describeHeadProblem({ ...pushed, localBranchCommit: 'f00f00f00f' }),
      /local branch 244-node-card is at f00f00f, but the PR is at abc1234/,
    );
  });

  it('refuses uncommitted changes on the PR’s branch', () => {
    assert.match(
      describeHeadProblem({ ...pushed, hasUncommittedChanges: true }),
      /uncommitted changes/,
    );
  });
});

describe('media files', () => {
  it('names a downloaded file by its upload folder and name', () => {
    assert.equal(
      mediaFileName(`${MEDIA}/nodes-sample-node-desktop-before.png`),
      'abc1234-20261202T070000Z-nodes-sample-node-desktop-before.png',
    );
  });
});

describe('the Presentation section', () => {
  const storyboard = buildStoryboard({
    ...buildInputs(),
    evidence: [API_ITEM],
  });
  const deckUrl = 'https://media.example/pr/270/deck/index.html';
  const section = renderPresentationSection(storyboard, deckUrl);

  function renderSectionWith(lesson) {
    return renderPresentationSection({ ...storyboard, lesson }, deckUrl);
  }

  it('links the page, with the commit it covers and when it was built', () => {
    assert.ok(
      section.startsWith(
        `## Presentation\n\n**[Open the presentation](${deckUrl})**: what changed, and the proof for reviewers. Built at \`abc1234\` on 2026-12-02 at 08:00 UTC.`,
      ),
    );
    assert.doesNotMatch(section, /slide|Play all|speaker notes/);
  });

  it('says what the lesson is, and that a newcomer followed it', () => {
    const taught = renderSectionWith({
      video: 'lesson.mp4',
      durationSeconds: 110,
      newcomer: { note: 'A reader named all 2 steps, in order.' },
    });
    assert.match(
      taught,
      /: a two-minute lesson that shows how it works, with the proof for reviewers below it\./,
    );
    assert.match(
      taught,
      /\*\*Newcomer check:\*\* A reader named all 2 steps, in order\./,
    );
  });

  it('gives the plan’s reason when there is no lesson', () => {
    assert.match(
      renderSectionWith({ whyNone: 'Nothing a person does changes.' }),
      /\*\*No lesson:\*\* Nothing a person does changes\./,
    );
  });

  it('says ready-made images were made elsewhere, never that they were captured at a commit', () => {
    const readyMadeStoryboard = {
      ...storyboard,
      stale: [
        ...storyboard.stale,
        { id: 'loading-state', commit: '0ddc0de', isReadyMade: true },
      ],
      readyMade: [
        { id: 'loading-state', commit: '0ddc0de', isStale: true },
        { id: 'empty-state', commit: 'abc1234', isStale: false },
      ],
    };
    const lines = renderPresentationSection(readyMadeStoryboard, deckUrl).split(
      '\n',
    );
    const captured = lines.find((line) => line.startsWith('Changed since'));
    assert.match(captured, /`configuration-api`/);
    assert.doesNotMatch(captured, /loading-state/);
    assert.ok(
      lines.includes(
        'Made elsewhere, not captured by ptah: `loading-state` (posted at 0ddc0de, and what it shows may have changed since), `empty-state` (posted at abc1234).',
      ),
    );
  });

  it('names stale and left-out evidence', () => {
    assert.match(section, /`configuration-api` at `0ld0000`/);
    assert.match(
      section,
      /`send-walkthrough` \(planned, but nothing on the PR/,
    );
  });
});

describe('whether a lesson may be published', () => {
  const taught = { video: 'lesson.mp4', newcomer: { hasPassed: true } };

  function findProblem(changes) {
    return describeLessonProblem({
      pullRequest: 270,
      lesson: taught,
      leftOut: [],
      ...changes,
    });
  }

  it('lets one through that a newcomer followed', () => {
    assert.equal(findProblem(), null);
  });

  it('refuses one no newcomer has followed, naming what to run', () => {
    assert.match(
      findProblem({ lesson: { video: 'lesson.mp4', newcomer: null } }),
      /no newcomer has followed the lesson yet\. Run ptah lesson packet 270/,
    );
  });

  it('refuses a page whose planned lesson was never recorded', () => {
    assert.match(
      findProblem({
        lesson: { whyNone: null },
        leftOut: [{ id: 'lesson', kind: 'lesson' }],
      }),
      /the plan has a lesson, and none is on the PR/,
    );
  });

  it('lets a pull request through that was planned before lessons', () => {
    assert.equal(findProblem({ lesson: undefined }), null);
    assert.equal(findProblem({ lesson: { whyNone: null } }), null);
  });
});

describe('publishing the presentation', () => {
  const DESCRIPTION =
    'Closes #1.\n\nWhy.\n\n## What changed\n\n- **A list.**\n';
  const DECK_URL = 'https://media.example/pr/notes/270/deck/index.html';

  function buildGitHub(description, comments = []) {
    const gitHub = { description, writes: 0, comments };
    return {
      gitHub,
      descriptions: {
        read: async () => gitHub.description,
        write: async (pullRequest, body) => {
          gitHub.description = body;
          gitHub.writes += 1;
        },
      },
      issueComments: {
        list: async () => gitHub.comments,
        update: async (id, body) => {
          gitHub.comments.find((comment) => comment.id === id).body = body;
        },
      },
    };
  }

  function publish({ descriptions, issueComments }, section) {
    return publishPresentation(
      270,
      section,
      DECK_URL,
      descriptions,
      issueComments,
    );
  }

  function renderSectionAt(head) {
    return renderPresentationSection(
      { ...buildStoryboard(buildInputs()), head },
      DECK_URL,
    );
  }

  it('leaves one section after two runs, keeps an edit made between them, and posts no comment', async () => {
    const stub = buildGitHub(DESCRIPTION);
    const first = await publish(stub, renderSectionAt('aaaaaaa'));
    assert.equal(first.placement, 'added');
    stub.gitHub.description = stub.gitHub.description.replace(
      'Why.',
      'Why, said better.',
    );
    const second = await publish(stub, renderSectionAt('bbbbbbb'));
    assert.equal(second.placement, 'updated');
    assert.equal(
      stub.gitHub.description,
      `Closes #1.\n\nWhy, said better.\n\n${wrapInMarkers(renderSectionAt('bbbbbbb'))}\n\n## What changed\n\n- **A list.**\n`,
    );
    assert.deepEqual(stub.gitHub.comments, []);
  });

  it('writes nothing when the section already says the same', async () => {
    const stub = buildGitHub(DESCRIPTION);
    await publish(stub, renderSectionAt('aaaaaaa'));
    await publish(stub, renderSectionAt('aaaaaaa'));
    assert.equal(stub.gitHub.writes, 1);
  });

  it('writes nothing over a damaged section, and says how to repair it and where the deck is', async () => {
    const comment = { id: 7, body: `${PRESENTATION_MARKER}\nold link` };
    const stub = buildGitHub(
      `<!-- showcase-presentation:start -->\n\n${DESCRIPTION}`,
      [comment],
    );
    await assert.rejects(
      publish(stub, renderSectionAt('aaaaaaa')),
      (error) =>
        error.message.includes(`the deck is published, at ${DECK_URL}`) &&
        error.message.includes('on line 1') &&
        error.message.includes('Delete every one of them') &&
        error.message.includes('run ptah present publish 270 again'),
    );
    assert.equal(stub.gitHub.writes, 0);
    assert.match(comment.body, /old link/);
  });

  it('takes the place of a hand-written section that links to this PR’s own deck, and hands back what it removed', async () => {
    const written = `## Presentation\n\n**[Open the presentation](${DECK_URL})**: 19 slides, built at \`aaaaaaa\`, this PR's current head. Play all reads it aloud.`;
    const stub = buildGitHub(`Why.\n\n${written}\n\n## What changed\n`);
    const { removedText } = await publish(stub, renderSectionAt('bbbbbbb'));
    assert.equal(removedText, written.replace('\n\n', '\n'));
    assert.equal(
      stub.gitHub.description,
      `Why.\n\n${wrapInMarkers(renderSectionAt('bbbbbbb'))}\n\n## What changed\n`,
    );
  });

  it('turns an older Presentation comment into a pointer, and touches no other', async () => {
    const stub = buildGitHub(DESCRIPTION, [
      { id: 7, body: `${PRESENTATION_MARKER}\n## Presentation\n\nold link` },
      { id: 8, body: '## Review round 1' },
    ]);
    await publish(stub, renderSectionAt('aaaaaaa'));
    assert.deepEqual(stub.gitHub.comments, [
      { id: 7, body: PRESENTATION_POINTER },
      { id: 8, body: '## Review round 1' },
    ]);
  });

  it('stops before GitHub is asked anything when the PR has no deck', () => {
    const project = mkdtempSync(join(tmpdir(), 'present-no-deck-'));
    try {
      const callsFile = join(project, 'gh-calls');
      writeFileSync(
        join(project, 'gh'),
        `#!/bin/sh\necho "$@" >> ${callsFile}\n`,
        {
          mode: 0o755,
        },
      );
      const run = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL('./present.mjs', import.meta.url)),
          'describe',
          '270',
          'https://media.example/deck',
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            PTAH_PROJECT_ROOT: project,
            PATH: `${project}:${process.env.PATH}`,
          },
        },
      );
      assert.notEqual(run.status, 0);
      assert.equal(existsSync(callsFile), false);
    } finally {
      rmSync(project, { recursive: true });
    }
  });
});

describe('a docs-only PR', () => {
  it('is refused with a message saying there is no presentation, and that review has ended', () => {
    const message = describeNoShowcaseRefusal(DOCS_ONLY_PLAN, {
      hasEnded: true,
      isCapped: true,
      reason:
        'review round 2 reached the round-2 cap, and every blocking and important finding in it is answered fixed',
    });
    assert.equal(
      message,
      'the showcase plan says this PR is docs-only, so it has no presentation and review stops at round 2 at the latest. Review has ended, so it is ready to merge: review round 2 reached the round-2 cap, and every blocking and important finding in it is answered fixed.',
    );
  });

  it('is refused while review is still open, saying why it is open', () => {
    const message = describeNoShowcaseRefusal(DOCS_ONLY_PLAN, {
      hasEnded: false,
      isCapped: false,
      reason: 'there is no "Review round" comment yet',
    });
    assert.match(message, /no presentation/);
    assert.match(
      message,
      /Review has not ended: there is no "Review round" comment yet\.$/,
    );
  });

  it('is refused the same for code whose plan has no showcase', () => {
    const message = describeNoShowcaseRefusal(
      { ...DOCS_ONLY_PLAN, kindOfWork: 'code' },
      { hasEnded: false, reason: 'there is no "Review round" comment yet' },
    );
    assert.match(
      message,
      /^the showcase plan says this PR has no showcase, so it has no presentation and review stops at round 3 at the latest\./,
    );
  });
});

describe('reading the plan of the issue a PR closes', () => {
  const closingBody = `Closes #${PLAN.issue}.`;
  function listingOnly(comments) {
    return { list: async () => comments };
  }

  it('reads a valid plan', async () => {
    const comments = [{ id: 1, body: renderPlanComment(DOCS_ONLY_PLAN) }];
    assert.deepEqual(
      await readPlanIfAny(closingBody, listingOnly(comments)),
      DOCS_ONLY_PLAN,
    );
  });

  it('goes on without a plan when the issue has no plan comment', async () => {
    assert.equal(
      await readPlanIfAny(closingBody, listingOnly([{ id: 1, body: 'Hi' }])),
      null,
    );
  });

  it('fails, naming what is wrong, when the plan comment does not validate', async () => {
    const brokenComment = renderPlanComment(DOCS_ONLY_PLAN).replace(
      '"model": "opus"',
      '"model": "opsu"',
    );
    await assert.rejects(
      readPlanIfAny(closingBody, listingOnly([{ id: 1, body: brokenComment }])),
      /#244's plan comment cannot be used: [\s\S]*models\.builder\.model must be sonnet or opus/,
    );
  });
});

describe('the present paths', () => {
  it('puts the deck page in the PR’s deck folder, beside the crops the narration adds', () => {
    const paths = describePresentPaths(270);
    assert.match(paths.deckPage, /dist\/showcase\/270\/deck\/index\.html$/);
    assert.match(paths.cropsDir, /dist\/showcase\/270\/deck\/crops$/);
  });
});

describe('arguments', () => {
  it('takes a command and a PR number', () => {
    assert.equal(parseArguments(['gather', '268']).pullRequest, 268);
    assert.deepEqual(parseArguments(['describe', '268', 'https://x']).rest, [
      'https://x',
    ]);
    assert.throws(() => parseArguments(['gather']), /Usage/);
    assert.throws(() => parseArguments(['describe', '268']), /Usage/);
    assert.throws(() => parseArguments(['publish', '268']), /Usage/);
  });

  it('takes --fresh for gather only', () => {
    assert.equal(parseArguments(['gather', '268', '--fresh']).isFresh, true);
    assert.equal(parseArguments(['gather', '268']).isFresh, false);
    assert.throws(() => parseArguments(['render', '268', '--fresh']), /Usage/);
    assert.throws(() => parseArguments(['gather', '268', '--force']), /Usage/);
  });

  it('takes ptah present’s command line as it is, with --fresh on either side of the PR number', () => {
    for (const commandLine of [
      ['--fresh', '301'],
      ['301', '--fresh'],
      ['gather', '--fresh', '301'],
    ]) {
      const parsed = parseArguments(commandLine);
      assert.equal(parsed.command.run.name, 'gatherAndRender');
      assert.equal(parsed.pullRequest, 301);
      assert.equal(parsed.isFresh, true);
    }
    assert.equal(parseArguments(['301']).isFresh, false);
  });

  it('prints usage for any other command line', () => {
    for (const commandLine of [
      ['--fresh'],
      ['--fresh', '301', '302'],
      ['--force', '301'],
      ['fresh', '301'],
      ['render', '--fresh', '301'],
    ]) {
      assert.throws(() => parseArguments(commandLine), /Usage/);
    }
  });

  it('takes stale with a PR number, to list what to capture again during review', () => {
    assert.equal(parseArguments(['stale', '268']).pullRequest, 268);
    assert.throws(() => parseArguments(['stale', '268', '--fresh']), /Usage/);
  });

  it('takes --draft for gather only, to look at the deck before review ends', () => {
    assert.equal(parseArguments(['312', '--draft']).isDraft, true);
    assert.equal(parseArguments(['312']).isDraft, false);
    assert.throws(() => parseArguments(['stale', '312', '--draft']), /Usage/);
    assert.throws(() => parseArguments(['render', '312', '--draft']), /Usage/);
  });

  it('takes --plan <file> for gather and stale, for a PR that is only part of its issue', () => {
    const gathered = parseArguments([
      '312',
      '--draft',
      '--plan',
      'plans/283.json',
    ]);
    assert.equal(gathered.pullRequest, 312);
    assert.equal(gathered.planFile, 'plans/283.json');
    assert.equal(
      parseArguments(['stale', '--plan', 'plans/283.json', '312']).planFile,
      'plans/283.json',
    );
    assert.equal(parseArguments(['312']).planFile, null);
    assert.throws(() => parseArguments(['312', '--plan']), /Usage/);
    assert.throws(
      () => parseArguments(['render', '312', '--plan', 'x.json']),
      /Usage/,
    );
  });
});

describe('the gate at head', () => {
  const head = 'abc1234def5678';
  const passed = {
    id: 2,
    name: 'gate',
    head_sha: head,
    status: 'completed',
    conclusion: 'success',
    html_url: 'https://github.com/run/2',
  };

  it('takes the latest gate run, ignoring other checks', () => {
    const failedEarlier = { ...passed, id: 1, conclusion: 'failure' };
    const otherCheck = { ...passed, id: 3, name: 'server-package' };
    assert.equal(findGateRun([failedEarlier, passed, otherCheck]), passed);
    assert.equal(findGateRun([otherCheck]), null);
  });

  it('accepts a gate that passed', () => {
    assert.equal(describeGateProblem(passed, head), null);
  });

  it('refuses when no gate ran, it is running, or it failed', () => {
    assert.match(
      describeGateProblem(null, head),
      /no "gate" check has run at head abc1234/,
    );
    assert.match(
      describeGateProblem(
        { ...passed, status: 'in_progress', conclusion: null },
        head,
      ),
      /still running/,
    );
    assert.match(
      describeGateProblem({ ...passed, conclusion: 'failure' }, head),
      /the gate ended failure at head abc1234/,
    );
  });
});

describe('an existing storyboard', () => {
  it('is rebuilt only with --fresh, and the refusal says the narration is kept', () => {
    assert.match(
      describeStoryboardProblem({ head: 'abc1234def' }, 'abc1234def', false),
      /the words in narration.json are kept/,
    );
    assert.doesNotMatch(
      describeStoryboardProblem({ head: 'abc1234def' }, 'abc1234def', false),
      /lose/,
    );
    assert.match(
      describeStoryboardProblem({ head: 'abc1234def' }, 'abc1234def', false),
      /already built, at this same head/,
    );
    assert.match(
      describeStoryboardProblem({ head: '0ld0000aaa' }, 'abc1234def', false),
      /at 0ld0000, before head abc1234/,
    );
    assert.equal(
      describeStoryboardProblem({ head: 'abc1234def' }, 'abc1234def', true),
      null,
    );
    assert.equal(describeStoryboardProblem(null, 'abc1234def', false), null);
  });

  it('lets a draft built before review be replaced without --fresh', () => {
    assert.equal(
      describeStoryboardProblem(
        { head: 'abc1234def', isDraft: true },
        'abc1234def',
        false,
      ),
      null,
    );
  });
});

describe('saying whether the evidence is current', () => {
  it('says no evidence was captured, rather than calling it current, when nothing was', () => {
    const storyboard = buildStoryboard(buildInputs({ evidence: [] }));
    assert.deepEqual(describeEvidenceFreshness(storyboard), [
      'No captured evidence item was found on the PR or in this checkout’s manifest, so none can be stale.',
    ]);
    assert.ok(
      describeLeftOut(storyboard).some((line) =>
        line.startsWith('Left out, never faked: '),
      ),
    );
  });

  it('calls captured evidence current when nothing it shows has changed', () => {
    const storyboard = buildStoryboard(
      buildInputs({ evidence: [{ ...API_ITEM, commit: HEAD }] }),
    );
    assert.deepEqual(describeEvidenceFreshness(storyboard), [
      'Every evidence item is current: nothing it shows has changed since it was captured or posted.',
    ]);
  });
});

describe('a crop the narration points at', () => {
  it('is looked for beside the deck page, as the page loads it', async () => {
    const deckDir = mkdtempSync(join(tmpdir(), 'ptah-deck-'));
    try {
      mkdirSync(join(deckDir, 'crops'));
      writeFileSync(join(deckDir, 'crops', 'card.png'), 'png');
      assert.equal(await findMediaProblem('crops/card.png', deckDir), null);
      assert.equal(
        await findMediaProblem('crops/other.png', deckDir),
        `is not in ${deckDir}`,
      );
    } finally {
      rmSync(deckDir, { recursive: true });
    }
  });
});

describe('what the draft tells the presenter', () => {
  const SCREENSHOTS_SCENE = 'pr-screenshots-nodes-sample-node';

  it('names each picture too small to read, with the field its crop goes in', () => {
    const lines = describePicturesToCrop(buildStoryboard(buildCropInputs()));
    assert.equal(lines.length, 3);
    assert.match(
      lines[1],
      /^ {2}pr-screenshots-nodes-sample-node: the desktop screenshot, shown at 43% of its size\. Set content\.focus, from https:/,
    );
    assert.match(
      lines[2],
      /^ {2}agent-update: the terminal recording, shown at 58% of its size\. Set content\.picture, from https:/,
    );
  });

  it('warns of a part that shows only a title and speaks for over ten seconds', () => {
    const say = (count) => 'word '.repeat(count).trim();
    const scenes = [
      { id: 'problem', layout: 'statement', narration: say(40) },
      { id: 'change', layout: 'statement', narration: say(20) },
      { id: 'agent-update', layout: 'terminal', narration: say(90) },
    ];

    assert.deepEqual(describeLongStatements({ scenes }), [
      'warning: problem shows only a title, and speaks for about 16 s. Keep it to 10 s in narration.json',
    ]);
  });

  it('stops naming a picture once the page points at a crop', () => {
    const storyboard = buildStoryboard(buildCropInputs());
    findSceneById(storyboard, SCREENSHOTS_SCENE).content.focus = {
      url: 'crops/card.png',
    };
    findSceneById(storyboard, 'agent-update').content.picture =
      'crops/session.png';
    assert.deepEqual(describePicturesToCrop(storyboard), []);
  });

  it('names a check that was not run, and says it is not shown as verified', () => {
    assert.deepEqual(
      describeNotRun({ notRun: ['The host tests were not run.'] }),
      [
        'Not shown as verified, since the PR body says it was not run: The host tests were not run.',
      ],
    );
  });

  it('names a bench run that states no result, with the form to write', () => {
    assert.deepEqual(
      describeUncountedRuns({
        uncountedRuns: [
          {
            runKind: BENCH_RUN,
            name: 'host-four',
            bullet: 'Bench run on host-four: pending.',
            hasFailed: false,
          },
        ],
      }),
      [
        'No bench run on host-four proves a safety item, since this one does not open with **Bench run on host-four: passed.** or **Bench run on host-four: failed.**, followed by what was seen: Bench run on host-four: pending.',
      ],
    );
  });

  it('says why a proof stays planned though the PR has evidence for it', () => {
    assert.deepEqual(
      describeUnprovenProofs({
        unprovenProofs: [
          {
            proof: 'host-four and host-five',
            problems: ['"host-five" is not a run ptah can find on the PR'],
          },
        ],
      }),
      [
        'A safety proof stays planned, though the PR has evidence for something it names: host-four and host-five. Why: "host-five" is not a run ptah can find on the PR.',
      ],
    );
  });

  it('names a scenario run the same way', () => {
    assert.deepEqual(
      describeUncountedRuns({
        uncountedRuns: [
          {
            runKind: SCENARIO_RUN,
            name: 'cold-start',
            bullet: 'Scenario run: cold-start. It played.',
            hasFailed: false,
          },
          {
            runKind: SCENARIO_RUN,
            name: 'cold-start',
            bullet: 'Scenario run of cold-start: failed.',
            hasFailed: true,
          },
        ],
      }),
      [
        'No scenario run of cold-start proves a safety item, since this one does not open with **Scenario run of cold-start: passed.** or **Scenario run of cold-start: failed.**, followed by what was seen: Scenario run: cold-start. It played.',
        'A run failed, so no scenario run of cold-start proves a safety item: Scenario run of cold-start: failed.',
      ],
    );
  });

  it('names a bench run that failed, and what it blocks', () => {
    assert.deepEqual(
      describeUncountedRuns({
        uncountedRuns: [
          {
            runKind: BENCH_RUN,
            name: 'host-four',
            bullet: 'Bench run on host-four: failed. The line stayed high.',
            hasFailed: true,
          },
        ],
      }),
      [
        'A run failed, so no bench run on host-four proves a safety item: Bench run on host-four: failed. The line stayed high.',
      ],
    );
  });

  it('asks the presenter to judge a check that may not have run', () => {
    assert.deepEqual(
      describeUnclearChecks({ unclearChecks: ['The migration was not run.'] }),
      [
        'Shown as verified, but it may say a check was not run, so judge it yourself: The migration was not run.',
      ],
    );
  });

  function buildCropInputs() {
    const inputs = buildInputs();
    return {
      ...inputs,
      evidence: [
        ...readEvidenceFromComments(inputs.comments),
        {
          id: 'agent-update',
          kind: 'terminal',
          commit: HEAD,
          files: {
            mp4: `${MEDIA}/terminal.mp4`,
            poster: `${MEDIA}/terminal.png`,
          },
        },
      ],
    };
  }

  function findSceneById(storyboard, id) {
    return storyboard.scenes.find((scene) => scene.id === id);
  }
});
