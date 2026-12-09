import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyDefaults } from '../config/project-config.mjs';
import {
  findProjectPlanProblems,
  findProjectPlanWarnings,
} from './project-plan-rules.mjs';

function buildConfig(overrides = {}, projectRoot = '/work/notes-app') {
  return applyDefaults(
    {
      name: 'notes-app',
      evidenceKinds: ['terminal', 'walkthrough', 'api-examples', 'screenshots'],
      gate: { commands: ['npm test'] },
      media: { stackName: 'notes-pr-media', region: 'us-east-2' },
      walkthroughs: {
        folder: 'e2e/walkthroughs',
        suffix: '.walk.ts',
        record: 'npm run walkthroughs --',
        recordingsFolder: 'dist/walkthroughs',
      },
      ...overrides,
    },
    { projectRoot, repositoryName: 'notes-app' },
  );
}

function buildPlan(evidence) {
  return { evidence };
}

describe("checking a plan against the project's adapter", () => {
  it('refuses a kind the project does not capture', () => {
    const plan = buildPlan([{ id: 'proof', kind: 'red-green', details: {} }]);
    assert.deepEqual(findProjectPlanProblems(plan, buildConfig()), [
      'proof: notes-app does not capture red-green evidence; its ptah config lists terminal, walkthrough, api-examples, screenshots',
    ]);
  });

  it("refuses a walkthrough script outside the project's walkthroughs folder", () => {
    const plan = buildPlan([
      {
        id: 'tour',
        kind: 'walkthrough',
        details: { script: 'e2e/stack/tour.spec.ts' },
      },
    ]);
    assert.deepEqual(findProjectPlanProblems(plan, buildConfig()), [
      'tour: details.script must be e2e/walkthroughs/<name>.walk.ts',
    ]);
  });

  it("refuses a request outside the project's API prefix", () => {
    const plan = buildPlan([
      {
        id: 'list',
        kind: 'api-examples',
        details: {
          requests: [
            { name: 'List', method: 'GET', path: '/notes', expectStatus: 200 },
            {
              name: 'One',
              method: 'GET',
              path: '/api/notes/1',
              expectStatus: 200,
            },
          ],
        },
      },
    ]);
    assert.deepEqual(findProjectPlanProblems(plan, buildConfig()), [
      "list: List's path must start with /api/",
    ]);
  });

  it('warns about a page the adapter does not list', () => {
    const plan = buildPlan([
      {
        id: 'pages',
        kind: 'screenshots',
        details: { pages: ['notes', 'archive'] },
      },
    ]);
    const config = buildConfig({ routes: { pages: ['', 'notes'] } });
    assert.deepEqual(findProjectPlanWarnings(plan, config), [
      'pages: no web route matches page "archive"',
    ]);
  });

  it('checks no routes when the adapter names none', () => {
    const plan = buildPlan([
      { id: 'pages', kind: 'screenshots', details: { pages: ['anything'] } },
    ]);
    assert.deepEqual(findProjectPlanWarnings(plan, buildConfig()), []);
  });

  it("warns about a scenario missing from the project's scenarios folder", () => {
    const projectRoot = mkdtempSync(join(tmpdir(), 'ptah-scenarios-'));
    try {
      mkdirSync(join(projectRoot, 'scenarios'));
      writeFileSync(join(projectRoot, 'scenarios', 'cold-start.toml'), '');
      const config = buildConfig(
        {
          evidenceKinds: ['scenario-comparison'],
          scenarios: {
            folder: 'scenarios',
            suffix: '.toml',
            capture: 'tools/compare-scenarios.sh',
          },
        },
        projectRoot,
      );
      const plan = buildPlan([
        {
          id: 'compare',
          kind: 'scenario-comparison',
          details: { scenarios: ['cold-start', 'power-cut'] },
        },
      ]);
      assert.deepEqual(findProjectPlanWarnings(plan, config), [
        'compare: scenarios has no scenario "power-cut"',
      ]);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
