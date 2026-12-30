import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CAPTURE_DURING_SETUP = fileURLToPath(
  new URL(
    '../../fixture/stand-ins/capture-api-during-setup.sh',
    import.meta.url,
  ),
);

describe('ptah api-examples on an app whose API answers before it is set up', () => {
  it('sends the requests once the app’s web answers too, on both sides', () => {
    const run = spawnSync(CAPTURE_DURING_SETUP, { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /"status": "admitted"/);
    assert.doesNotMatch(run.stdout, /"status": "pending"/);
  });
});
