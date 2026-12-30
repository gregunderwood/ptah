import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { describeBuildReadiness } from './design-check.mjs';

const LARGE_PLAN = { size: { rating: 'large', reason: 'A new design.' } };
const DESIGN = '## Design\n\nThe parts, and what is shared.';
const CLEAN_CHECK = `## Design check

1. **important**: **The retry is not bounded.** Say how often it tries.

Count: 0 blocking, 1 important, 0 nits.`;
const BLOCKING_CHECK = `## Design check

1. **blocking**: **A failed move cannot be undone.** Nothing keeps the old release.

Count: 1 blocking, 0 important, 0 nits.`;

function judge(...bodies) {
  return describeBuildReadiness(
    LARGE_PLAN,
    bodies.map((body) => ({ body })),
  );
}

describe('describeBuildReadiness', () => {
  it('lets a small or normal issue, and one planned before ratings, start at once', () => {
    for (const plan of [
      { size: { rating: 'small', reason: 'x' } },
      { size: { rating: 'normal', reason: 'x' } },
      {},
    ]) {
      assert.equal(describeBuildReadiness(plan, []).isReady, true);
    }
  });

  it('holds a large issue back until its design is posted', () => {
    const readiness = judge('## Design notes\n\nNot the design.');
    assert.equal(readiness.isReady, false);
    assert.match(readiness.reason, /no "## Design" comment/);
  });

  it('holds it back until someone checks the design', () => {
    assert.match(judge(DESIGN).reason, /no "## Design check" comment answers/);
  });

  it('holds it back while a blocking finding is left', () => {
    const readiness = judge(DESIGN, BLOCKING_CHECK);
    assert.equal(readiness.isReady, false);
    assert.match(readiness.reason, /leaves 1 blocking/);
  });

  it('holds it back when the design changed after its check', () => {
    assert.equal(judge(DESIGN, CLEAN_CHECK, DESIGN).isReady, false);
  });

  it('is ready once the latest design has a check with nothing blocking', () => {
    assert.deepEqual(judge(DESIGN, BLOCKING_CHECK, DESIGN, CLEAN_CHECK), {
      isReady: true,
      reason: 'its design check leaves nothing blocking',
    });
  });

  it('refuses a check it cannot read rather than passing it', () => {
    const withoutCount = CLEAN_CHECK.replace(/\nCount:.*/, '');
    assert.match(judge(DESIGN, withoutCount).reason, /no "Count:" line/);
    const miscounted = CLEAN_CHECK.replace('0 blocking', '1 blocking');
    assert.match(
      judge(DESIGN, miscounted).reason,
      /cannot read its design check: its count says 1 blocking, but 0 could be read/,
    );
  });

  it('is never ready when its count says something is blocking, whatever the findings say', () => {
    const sameTotal = CLEAN_CHECK.replace(
      '0 blocking, 1 important',
      '1 blocking, 0 important',
    );
    const readiness = judge(DESIGN, sameTotal);
    assert.equal(readiness.isReady, false);
    assert.match(readiness.reason, /its count says 1 blocking/);
  });

  it('sees a count of something blocking however its line is written', () => {
    for (const countLine of [
      '  Count: 1 blocking, 0 important, 0 nits.',
      '- Count: 1 blocking, 0 important, 0 nits.',
      '2. Count: 1 blocking, 0 important, 0 nits.',
      '> Count: 1 blocking, 0 important, 0 nits.',
      '**Count: 1 blocking, 0 important, 0 nits.**',
      '**Count:** 1 blocking, 0 important, 0 nits.',
      '- **Count**: 1 blocking, 0 important, 0 nits.',
    ]) {
      const check = `## Design check\n\nCount: 0 blocking, 0 important, 0 nits.\n\n${countLine}`;
      const readiness = judge(DESIGN, check);
      assert.equal(readiness.isReady, false, countLine);
      assert.match(readiness.reason, /its count says 1 blocking/);
    }
  });

  it('is never ready when any of its count lines says something is blocking', () => {
    const itsOwnCount = 'Count: 1 blocking, 0 important, 0 nits.';
    const lastCheckCount = 'Count: 0 blocking, 0 important, 0 nits.';
    for (const countLines of [
      [lastCheckCount, itsOwnCount],
      [itsOwnCount, lastCheckCount],
    ]) {
      const check = ['## Design check', ...countLines].join('\n\n');
      const readiness = judge(DESIGN, check);
      assert.equal(readiness.isReady, false);
      assert.match(readiness.reason, /its count says 1 blocking/);
    }
  });

  it('reads a check saved from the browser with Windows line endings', () => {
    const fromBrowser = CLEAN_CHECK.replace(/\n/g, '\r\n');
    assert.equal(judge(DESIGN, fromBrowser).isReady, true);
  });
});
