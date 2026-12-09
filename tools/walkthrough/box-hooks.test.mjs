import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findBoxHookRefusal } from './box-hooks.mjs';

const ON_A_BOX = { PTAH_BOX_URL: 'http://localhost:8610' };
const doNothing = async () => {};

describe('a script recorded on a box', () => {
  it('records a demo with no setup or clean-up', () => {
    assert.equal(findBoxHookRefusal({ name: 'add-note' }, ON_A_BOX), null);
  });

  it('refuses a script that would set up or clear data on the box', () => {
    assert.equal(
      findBoxHookRefusal(
        { name: 'notes-tour', prepare: doNothing, cleanUp: doNothing },
        ON_A_BOX,
      ),
      'refusing to record notes-tour on http://localhost:8610: it has prepare and cleanUp, which would set up or clear data on a real box. A demo drives the box as it is.',
    );
    assert.match(
      findBoxHookRefusal({ name: 'seeded', cleanUp: doNothing }, ON_A_BOX),
      /it has cleanUp, which/,
    );
  });

  it('leaves a stack walkthrough its hooks when no box is set', () => {
    assert.equal(
      findBoxHookRefusal(
        { name: 'notes-tour', prepare: doNothing, cleanUp: doNothing },
        {},
      ),
      null,
    );
  });
});
