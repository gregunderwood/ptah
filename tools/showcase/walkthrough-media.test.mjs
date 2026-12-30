import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readEvidenceFromComments } from './evidence-comments.mjs';
import { SPOKEN_VIDEO_NOTE } from './spoken-captions.mjs';
import {
  buildManifestItems,
  buildPlayerEntry,
  chooseWalkthroughs,
  formatClock,
  mergeManifestItems,
  renderWalkthroughComment,
} from './walkthrough-media.mjs';

const WALKTHROUGH_SCRIPTS = {
  folder: 'apps/site-e2e/src/walkthroughs',
  suffix: '.walk.ts',
};

const MEDIA = 'https://media.example/pr/270/abc1234-20261202T060000Z';
const MARKER = '<!-- showcase-walkthrough -->';

const SUMMARY = {
  name: 'node-configuration',
  title: 'Configuring a node from its page',
  durationSeconds: 71.4,
};
const CHAPTERS = [
  {
    title: 'Every load needs a cut-off choice',
    description: 'Held at a level',
    seconds: 0,
  },
  { title: 'Send', description: 'Confirm first', seconds: 48.2 },
];

function buildPlayerData() {
  return {
    pullRequest: 270,
    commit: 'abc1234',
    kind: 'walkthrough',
    videos: [buildPlayerEntry(SUMMARY, CHAPTERS, 2, WALKTHROUGH_SCRIPTS)],
  };
}

describe('formatClock', () => {
  it('writes minutes and seconds', () => {
    assert.equal(formatClock(71.9), '1:11');
    assert.equal(formatClock(5), '0:05');
  });
});

describe('buildPlayerEntry', () => {
  it('keeps the player shape, with the chapters as steps', () => {
    const entry = buildPlayerEntry(SUMMARY, CHAPTERS, 2, WALKTHROUGH_SCRIPTS);

    assert.equal(entry.spec, 'node-configuration');
    assert.equal(entry.file, 'node-configuration.mp4');
    assert.deepEqual(entry.steps, [
      { title: 'Every load needs a cut-off choice', seconds: 0 },
      { title: 'Send', seconds: 48.2 },
    ]);
  });

  it('names every file after the walkthrough, so several share one folder', () => {
    const entry = buildPlayerEntry(SUMMARY, CHAPTERS, 2, WALKTHROUGH_SCRIPTS);

    assert.equal(entry.gif, 'node-configuration.gif');
    assert.equal(entry.captions, 'node-configuration.captions.vtt');
    assert.equal(entry.timeline, 'node-configuration.timeline.json');
    assert.deepEqual(entry.posters, [
      'node-configuration.poster-1.png',
      'node-configuration.poster-2.png',
    ]);
    assert.equal(
      entry.script,
      'apps/site-e2e/src/walkthroughs/node-configuration.walk.ts',
    );
  });
});

describe('renderWalkthroughComment', () => {
  it('starts with its marker and shows the GIF, player and mp4', () => {
    const comment = renderWalkthroughComment(buildPlayerData(), MEDIA, MARKER);

    assert.ok(comment.startsWith(`${MARKER}\n## Walkthrough`));
    assert.ok(comment.includes(`<img src="${MEDIA}/node-configuration.gif"`));
    assert.ok(comment.includes(`(${MEDIA}/index.html)`));
    assert.ok(comment.includes(`(${MEDIA}/node-configuration.mp4)`));
    assert.ok(comment.includes(`(${MEDIA}/node-configuration.timeline.json)`));
  });

  it('lists the chapters with where each starts', () => {
    const comment = renderWalkthroughComment(buildPlayerData(), MEDIA, MARKER);

    assert.ok(comment.includes('1. 0:00 Every load needs a cut-off choice'));
    assert.ok(comment.includes('2. 0:48 Send'));
  });
});

describe('a walkthrough that speaks its captions', () => {
  function buildSpokenPlayerData() {
    const playerData = buildPlayerData();
    return {
      ...playerData,
      videos: playerData.videos.map((video) => ({
        ...video,
        isSpoken: true,
        spokenCaptions: 'node-configuration.spoken-captions.json',
      })),
    };
  }

  it('says under its silent GIF that the player and the mp4 have sound', () => {
    const comment = renderWalkthroughComment(
      buildSpokenPlayerData(),
      MEDIA,
      MARKER,
    );
    assert.ok(comment.includes(`.gif" width="800">\n\n${SPOKEN_VIDEO_NOTE}\n`));
    assert.ok(
      comment.includes(`(${MEDIA}/node-configuration.spoken-captions.json)`),
    );
  });

  it('is known to speak from the manifest and from its comment alike, and a silent one from neither', () => {
    const readBoth = (playerData) => [
      buildManifestItems(playerData, MEDIA, MARKER, 'now')[0].isSpoken,
      readEvidenceFromComments([
        { body: renderWalkthroughComment(playerData, MEDIA, MARKER) },
      ])[0].isSpoken,
    ];
    assert.deepEqual(readBoth(buildSpokenPlayerData()), [true, true]);
    assert.deepEqual(readBoth(buildPlayerData()), [undefined, undefined]);
  });
});

describe('buildManifestItems', () => {
  it('describes each walkthrough as a manifest item at this commit', () => {
    const [item] = buildManifestItems(
      buildPlayerData(),
      MEDIA,
      MARKER,
      '2026-12-02T06:00:00Z',
    );

    assert.equal(item.id, 'node-configuration');
    assert.equal(item.kind, 'walkthrough');
    assert.equal(item.commit, 'abc1234');
    assert.equal(item.commentMarker, MARKER);
    assert.equal(
      item.summary,
      'Configuring a node from its page: 1:11 in 2 chapters',
    );
  });

  it('gives the files the shape present reads', () => {
    const [item] = buildManifestItems(
      buildPlayerData(),
      MEDIA,
      MARKER,
      '2026-12-02T06:00:00Z',
    );

    assert.deepEqual(item.files, {
      mp4: `${MEDIA}/node-configuration.mp4`,
      gif: `${MEDIA}/node-configuration.gif`,
      player: `${MEDIA}/index.html`,
      poster: `${MEDIA}/node-configuration.poster-1.png`,
      chapters: `${MEDIA}/node-configuration.chapters.json`,
      captions: `${MEDIA}/node-configuration.captions.vtt`,
      stills: [
        `${MEDIA}/node-configuration.poster-1.png`,
        `${MEDIA}/node-configuration.poster-2.png`,
      ],
    });
  });
});

describe('mergeManifestItems', () => {
  it('starts a manifest when there is none', () => {
    const item = { id: 'node-configuration', kind: 'walkthrough' };

    assert.deepEqual(mergeManifestItems(null, 270, [item]), {
      pullRequest: 270,
      items: [item],
    });
  });

  it('replaces its own item and keeps everyone else’s', () => {
    const screenshots = { id: 'configuration-card', kind: 'screenshots' };
    const older = {
      id: 'node-configuration',
      kind: 'walkthrough',
      commit: 'old',
    };
    const newer = {
      id: 'node-configuration',
      kind: 'walkthrough',
      commit: 'new',
    };

    const merged = mergeManifestItems(
      { pullRequest: 270, items: [screenshots, older] },
      270,
      [newer],
    );

    assert.deepEqual(merged.items, [screenshots, newer]);
  });
});

describe('chooseWalkthroughs', () => {
  const SITE_ONLY = {
    layouts: { site: WALKTHROUGH_SCRIPTS },
    defaultApp: 'site',
  };
  const plan = {
    version: 1,
    issue: 320,
    evidence: [
      {
        id: 'report-tabs-from-plan',
        kind: 'walkthrough',
        proves: 'The report tabs, recorded from the plan.',
        setup: '',
        capture: 'pre-review',
        details: {
          script: 'apps/site-e2e/src/walkthroughs/report-tabs.walk.ts',
        },
      },
      {
        id: 'dashboard-shot',
        kind: 'screenshots',
        proves: 'Not a walkthrough.',
        setup: '',
        capture: 'pre-review',
        details: { pages: ['dashboard'], mode: 'after-only', history: false },
      },
    ],
  };

  it('records only the plan’s walkthroughs when no names are given, under their ids', () => {
    assert.deepEqual(chooseWalkthroughs(plan, [], SITE_ONLY), [
      { id: 'report-tabs-from-plan', app: 'site', name: 'report-tabs' },
    ]);
  });

  it('reads a name as a plan item’s id', () => {
    assert.deepEqual(
      chooseWalkthroughs(plan, ['report-tabs-from-plan'], SITE_ONLY),
      [{ id: 'report-tabs-from-plan', app: 'site', name: 'report-tabs' }],
    );
  });

  it('records a named walkthrough under the plan id that names its script', () => {
    assert.deepEqual(
      chooseWalkthroughs(
        plan,
        ['report-tabs', 'node-configuration'],
        SITE_ONLY,
      ),
      [
        { id: 'report-tabs-from-plan', app: 'site', name: 'report-tabs' },
        { id: 'node-configuration', app: 'site', name: 'node-configuration' },
      ],
    );
  });

  it('records named walkthroughs under their own names when there is no plan', () => {
    assert.deepEqual(
      chooseWalkthroughs(null, ['node-configuration'], SITE_ONLY),
      [{ id: 'node-configuration', app: 'site', name: 'node-configuration' }],
    );
  });

  it('refuses to choose when there are no names and the plan has no walkthroughs', () => {
    assert.throws(
      () =>
        chooseWalkthroughs(
          { ...plan, evidence: [plan.evidence[1]] },
          [],
          SITE_ONLY,
        ),
      /has no walkthrough items/,
    );
  });

  describe('in a project with a second app', () => {
    const TWO_APPS = {
      layouts: {
        site: WALKTHROUGH_SCRIPTS,
        admin: { folder: 'admin/walkthroughs', suffix: '.walk.mjs' },
      },
      defaultApp: 'site',
    };
    const adminTour = {
      id: 'people-tour',
      kind: 'walkthrough',
      app: 'admin',
      proves: 'The people page, toured.',
      setup: '',
      capture: 'pre-review',
      details: { script: 'admin/walkthroughs/people.walk.mjs' },
    };
    const twoAppPlan = { ...plan, evidence: [...plan.evidence, adminTour] };

    it('records each plan item from its own app’s folder', () => {
      assert.deepEqual(chooseWalkthroughs(twoAppPlan, [], TWO_APPS), [
        { id: 'report-tabs-from-plan', app: 'site', name: 'report-tabs' },
        { id: 'people-tour', app: 'admin', name: 'people' },
      ]);
    });

    it('reads a name given by hand in the requested app, under the plan id that names its script', () => {
      assert.deepEqual(
        chooseWalkthroughs(twoAppPlan, ['people', 'audit'], {
          ...TWO_APPS,
          requestedApp: 'admin',
        }),
        [
          { id: 'people-tour', app: 'admin', name: 'people' },
          { id: 'audit', app: 'admin', name: 'audit' },
        ],
      );
    });

    it('refuses an item whose app has no walkthroughs', () => {
      assert.throws(
        () =>
          chooseWalkthroughs(twoAppPlan, [], {
            ...TWO_APPS,
            layouts: { site: WALKTHROUGH_SCRIPTS },
          }),
        /the admin app has no walkthroughs section/,
      );
    });
  });
});

describe('a walkthrough recorded for a plan item', () => {
  const playerData = {
    ...buildPlayerData(),
    videos: [
      buildPlayerEntry(
        SUMMARY,
        CHAPTERS,
        2,
        WALKTHROUGH_SCRIPTS,
        'send-walkthrough',
      ),
    ],
  };

  it('is recorded in the manifest under the plan item’s id', () => {
    const [item] = buildManifestItems(
      playerData,
      MEDIA,
      MARKER,
      '2026-12-08T06:00:00Z',
    );
    assert.equal(item.id, 'send-walkthrough');
    assert.equal(
      item.script,
      'apps/site-e2e/src/walkthroughs/node-configuration.walk.ts',
    );
  });

  it('names the plan item in its comment section', () => {
    const comment = renderWalkthroughComment(playerData, MEDIA, MARKER);
    assert.ok(
      comment.includes("For the showcase plan's `send-walkthrough` item."),
    );
  });

  it('names no plan item when recorded under its own name', () => {
    const comment = renderWalkthroughComment(buildPlayerData(), MEDIA, MARKER);
    assert.ok(!comment.includes('For the showcase plan'));
  });
});
