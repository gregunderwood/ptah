import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoPlayerData, parseArguments } from './demo.mjs';

const PLAN = {
  name: 'getting-started',
  title: 'Getting started',
  commit: 'b52ac50',
  totalSeconds: 36.2,
  segments: [
    { id: 'title', kind: 'card', title: 'Getting started', startsAt: 0 },
    { id: 'chapter-1', kind: 'card', title: 'List the notes', startsAt: 5.3 },
    { id: 'chapter-1-clip-1', kind: 'clip', title: 'List', startsAt: 10.6 },
    { id: 'chapter-2', kind: 'card', title: 'Tour the app', startsAt: 17.6 },
  ],
};

describe('the demo’s player page', () => {
  it('plays the demo under its own title, with a jump to each chapter and no PR', () => {
    assert.deepEqual(buildDemoPlayerData(PLAN), {
      kind: 'demo',
      title: 'Getting started',
      commit: 'b52ac50',
      videos: [
        {
          spec: 'getting-started',
          title: 'Getting started',
          file: 'getting-started.mp4',
          durationSeconds: 36.2,
          steps: [
            { title: 'List the notes', seconds: 5.3 },
            { title: 'Tour the app', seconds: 17.6 },
          ],
        },
      ],
    });
  });
});

describe('the demo script’s arguments', () => {
  it('checks or renders a demo named in kebab-case', () => {
    assert.equal(
      parseArguments(['check', 'getting-started']).name,
      'getting-started',
    );
    assert.deepEqual(parseArguments(['render', 'install', '--local']).rest, [
      '--local',
    ]);
  });

  it('refuses a name that could leave the demo files folder, or a missing target', () => {
    assert.throws(() => parseArguments(['check', '../secrets']), /Usage/);
    assert.throws(() => parseArguments(['render', 'install']), /Usage/);
    assert.throws(() => parseArguments(['publish', 'install']), /Usage/);
  });
});
