import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AD_HOC_SCREENSHOTS_ID,
  AD_HOC_SCREENSHOTS_MARKER,
  buildAdHocItem,
  buildScreenshotManifestItems,
  describeScreenshotsMarker,
  formatCaptureLine,
  listStubbedItemIds,
  readScreenshotsMarkerId,
  selectScreenshotItems,
} from './screenshot-items.mjs';

const MEDIA = 'https://media.example/pr/320/abc1234-20261208T060000Z';

function buildPlanItem(id, details) {
  return {
    id,
    kind: 'screenshots',
    proves: `${id} proves something.`,
    setup: '',
    capture: 'pre-review',
    details: { mode: 'before-after', history: false, ...details },
  };
}

const PLAN = {
  version: 1,
  issue: 320,
  evidence: [
    buildPlanItem('dashboard-before-after', { pages: ['dashboard'] }),
    buildPlanItem('dashboard-after-only', {
      pages: ['dashboard'],
      mode: 'after-only',
    }),
    buildPlanItem('runtime-history', {
      pages: ['reports=reports/runtime', 'rooms'],
      history: true,
    }),
    {
      id: 'report-tabs',
      kind: 'walkthrough',
      proves: 'Not a screenshot.',
      setup: '',
      capture: 'pre-review',
      details: { script: 'apps/site-e2e/src/walkthroughs/report-tabs.walk.ts' },
    },
  ],
};

describe('the Screenshots comment marker', () => {
  it('carries a plan item’s id, and reads it back', () => {
    const marker = describeScreenshotsMarker('dashboard-after-only');
    assert.equal(marker, '<!-- pr-screenshots:dashboard-after-only -->');
    assert.equal(
      readScreenshotsMarkerId(`${marker}\n## Screenshots`),
      'dashboard-after-only',
    );
  });

  it('keeps the unnamed marker for pages given on the command line', () => {
    assert.equal(
      describeScreenshotsMarker(AD_HOC_SCREENSHOTS_ID),
      AD_HOC_SCREENSHOTS_MARKER,
    );
    assert.equal(
      readScreenshotsMarkerId(`${AD_HOC_SCREENSHOTS_MARKER}\n## Screenshots`),
      AD_HOC_SCREENSHOTS_ID,
    );
  });

  it('reads no id from another tool’s comment', () => {
    assert.equal(
      readScreenshotsMarkerId('<!-- showcase-walkthrough -->\n## Walkthrough'),
      null,
    );
  });
});

describe('selectScreenshotItems', () => {
  it('takes every screenshots item, each with its own mode and history', () => {
    assert.deepEqual(selectScreenshotItems(PLAN), [
      {
        id: 'dashboard-before-after',
        app: null,
        marker: '<!-- pr-screenshots:dashboard-before-after -->',
        isAfterOnly: false,
        hasHistory: false,
        clock: null,
        colorScheme: null,
        pages: ['dashboard'],
      },
      {
        id: 'dashboard-after-only',
        app: null,
        marker: '<!-- pr-screenshots:dashboard-after-only -->',
        isAfterOnly: true,
        hasHistory: false,
        clock: null,
        colorScheme: null,
        pages: ['dashboard'],
      },
      {
        id: 'runtime-history',
        app: null,
        marker: '<!-- pr-screenshots:runtime-history -->',
        isAfterOnly: false,
        hasHistory: true,
        clock: null,
        colorScheme: null,
        pages: ['reports=reports/runtime', 'rooms'],
      },
    ]);
  });

  it('takes only the items asked for', () => {
    assert.deepEqual(
      selectScreenshotItems(PLAN, ['runtime-history']).map((item) => item.id),
      ['runtime-history'],
    );
  });

  it('refuses an item the plan does not have', () => {
    assert.throws(
      () => selectScreenshotItems(PLAN, ['report-tabs']),
      /has no screenshots item report-tabs/,
    );
  });

  it('refuses a plan with no screenshots items', () => {
    assert.throws(
      () => selectScreenshotItems({ ...PLAN, evidence: [PLAN.evidence[3]] }),
      /has no screenshots items/,
    );
  });
});

describe('a stubbed item', () => {
  const STUBBED = {
    ...buildPlanItem('rooms-refused', { pages: ['rooms'] }),
    setup: 'Stub: the rooms are refused',
  };
  const plan = { ...PLAN, evidence: [...PLAN.evidence, STUBBED] };

  it('is left out when every item is shot, and named', () => {
    assert.ok(!selectScreenshotItems(plan).some(({ id }) => id === STUBBED.id));
    assert.deepEqual(listStubbedItemIds(plan), [STUBBED.id]);
  });

  it('is taken when it is asked for', () => {
    assert.deepEqual(
      selectScreenshotItems(plan, [STUBBED.id]).map(({ id }) => id),
      [STUBBED.id],
    );
  });

  it('leaves nothing to shoot when every item is stubbed', () => {
    assert.throws(
      () => selectScreenshotItems({ ...PLAN, evidence: [STUBBED] }),
      /every screenshots item .* is shot from stubbed responses/,
    );
  });
});

describe('formatCaptureLine', () => {
  it('gives the shell the id, app, marker, mode, history and pages, tab-separated', () => {
    const [item] = selectScreenshotItems(PLAN, ['runtime-history']);
    assert.equal(
      formatCaptureLine({ ...item, app: 'site' }),
      'runtime-history\tsite\t<!-- pr-screenshots:runtime-history -->\tfalse\ttrue\t-\t-\treports=reports/runtime rooms',
    );
  });

  it('gives the clock and colour scheme an item names', () => {
    const plan = {
      ...PLAN,
      evidence: [
        buildPlanItem('new-year', {
          pages: ['rooms'],
          clock: '2027-01-01T09:00:00-07:00',
          colorScheme: 'dark',
        }),
      ],
    };
    const [item] = selectScreenshotItems(plan);
    assert.match(
      formatCaptureLine({ ...item, app: 'site' }),
      /\t2027-01-01T09:00:00-07:00\tdark\trooms$/,
    );
  });

  it('keeps the app a plan item names, so the shell starts that app for it', () => {
    const plan = {
      ...PLAN,
      evidence: [{ ...PLAN.evidence[0], app: 'admin' }],
    };
    assert.equal(selectScreenshotItems(plan)[0].app, 'admin');
  });

  it('describes pages from the command line as the unnamed item, on the app asked for', () => {
    const item = buildAdHocItem(['nodes/sample-node'], {
      app: 'admin',
      isAfterOnly: true,
      hasHistory: false,
    });
    assert.equal(
      formatCaptureLine(item),
      'pr-screenshots\tadmin\t<!-- pr-screenshots -->\ttrue\tfalse\t-\t-\tnodes/sample-node',
    );
  });
});

describe('buildScreenshotManifestItems', () => {
  const items = selectScreenshotItems(PLAN, [
    'dashboard-before-after',
    'dashboard-after-only',
  ]);
  const manifestItems = buildScreenshotManifestItems(
    items,
    {
      'dashboard-before-after': [
        'dashboard-desktop-after.png',
        'dashboard-desktop-before.png',
      ],
      'dashboard-after-only': ['dashboard-desktop-after.png'],
    },
    {
      mediaUrlBase: MEDIA,
      commit: 'abc1234',
      capturedAt: '2026-12-08T06:00:00Z',
    },
  );

  it('records one item per plan item, under its id, with its pages and marker', () => {
    assert.deepEqual(
      manifestItems.map(({ id, kind, pages, commentMarker }) => ({
        id,
        kind,
        pages,
        commentMarker,
      })),
      [
        {
          id: 'dashboard-before-after',
          kind: 'screenshots',
          pages: ['dashboard'],
          commentMarker: '<!-- pr-screenshots:dashboard-before-after -->',
        },
        {
          id: 'dashboard-after-only',
          kind: 'screenshots',
          pages: ['dashboard'],
          commentMarker: '<!-- pr-screenshots:dashboard-after-only -->',
        },
      ],
    );
  });

  it('keeps two items’ shots of one page apart, each in its own folder', () => {
    assert.deepEqual(manifestItems[0].files, {
      'dashboard-desktop-after': `${MEDIA}/dashboard-before-after/dashboard-desktop-after.png`,
      'dashboard-desktop-before': `${MEDIA}/dashboard-before-after/dashboard-desktop-before.png`,
    });
    assert.deepEqual(manifestItems[1].files, {
      'dashboard-desktop-after': `${MEDIA}/dashboard-after-only/dashboard-desktop-after.png`,
    });
  });
});
