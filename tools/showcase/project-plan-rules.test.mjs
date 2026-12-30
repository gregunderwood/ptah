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
      app: { start: 'npm start' },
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

describe("checking each item against its own app's adapter", () => {
  function buildTwoAppConfig() {
    return applyDefaults(
      {
        name: 'notes-app',
        evidenceKinds: ['screenshots', 'walkthrough', 'api-examples'],
        gate: { commands: ['npm test'] },
        media: { stackName: 'notes-pr-media', region: 'us-east-2' },
        apps: {
          notes: {
            start: 'npm start',
            routes: { pages: ['', 'notes'] },
          },
          admin: {
            start: 'npm run admin',
            apiPrefix: '/admin-api',
            routes: {
              pages: ['people', 'audit'],
              apiRoutes: [{ method: 'GET', path: '/admin-api/people' }],
            },
            walkthroughs: {
              folder: 'admin/walkthroughs',
              suffix: '.walk.mjs',
              record: 'npm run admin-walkthroughs --',
              recordingsFolder: 'dist/admin-walkthroughs',
            },
          },
        },
      },
      { projectRoot: '/work/notes-app', repositoryName: 'notes-app' },
    );
  }

  const adminPages = {
    id: 'admin-pages',
    kind: 'screenshots',
    app: 'admin',
    details: { pages: ['people', 'audit'] },
  };
  const adminTour = {
    id: 'admin-tour',
    kind: 'walkthrough',
    app: 'admin',
    details: { script: 'admin/walkthroughs/people.walk.mjs' },
  };
  const adminRequest = {
    id: 'people-listed',
    kind: 'api-examples',
    app: 'admin',
    details: {
      requests: [
        {
          name: 'List',
          method: 'GET',
          path: '/admin-api/people',
          expectStatus: 200,
        },
      ],
    },
  };

  it("checks a second app's pages, walkthrough and requests against that app, with no warning", () => {
    const plan = buildPlan([adminPages, adminTour, adminRequest]);
    const config = buildTwoAppConfig();
    assert.deepEqual(findProjectPlanProblems(plan, config), []);
    assert.deepEqual(findProjectPlanWarnings(plan, config), []);
  });

  it('warns about a page of the second app planned under the default app, naming the app searched', () => {
    const plan = buildPlan([{ ...adminPages, app: undefined }]);
    assert.deepEqual(findProjectPlanWarnings(plan, buildTwoAppConfig()), [
      'admin-pages: no web route in the notes app matches page "people"',
      'admin-pages: no web route in the notes app matches page "audit"',
    ]);
  });

  it('refuses an app the config does not name, naming the apps it does', () => {
    const plan = buildPlan([{ ...adminPages, app: 'reports' }]);
    assert.deepEqual(findProjectPlanProblems(plan, buildTwoAppConfig()), [
      'admin-pages: notes-app has no app "reports"; its ptah config names notes, admin',
    ]);
  });

  it("refuses a walkthrough for an app with no walkthroughs, and a script outside its app's folder", () => {
    const plan = buildPlan([
      { ...adminTour, app: undefined },
      {
        ...adminTour,
        id: 'misplaced-tour',
        details: { script: 'walkthroughs/people.walk.mjs' },
      },
    ]);
    assert.deepEqual(findProjectPlanProblems(plan, buildTwoAppConfig()), [
      'admin-tour: the notes app has no walkthroughs section, so it records no walkthroughs',
      'misplaced-tour: details.script must be admin/walkthroughs/<name>.walk.mjs',
    ]);
  });

  it("refuses a request outside its own app's API prefix", () => {
    const plan = buildPlan([{ ...adminRequest, app: 'notes' }]);
    assert.deepEqual(findProjectPlanProblems(plan, buildTwoAppConfig()), [
      "people-listed: List's path must start with /api/",
    ]);
  });
});

describe('a lesson in a project', () => {
  const planLesson = (lesson) => ({ lesson, evidence: [] });

  it('is recorded from a script beside the walkthroughs, named as a lesson', () => {
    assert.deepEqual(
      findProjectPlanProblems(
        planLesson({ script: 'e2e/walkthroughs/add-a-note.lesson.walk.ts' }),
        buildConfig(),
      ),
      [],
    );
    assert.deepEqual(
      findProjectPlanProblems(
        planLesson({ script: 'e2e/walkthroughs/add-a-note.walk.ts' }),
        buildConfig(),
      ),
      ['lesson: script must be e2e/walkthroughs/<name>.lesson.walk.ts'],
    );
  });

  it('needs the walkthrough recorder, or a reason there is none', () => {
    const config = buildConfig({ walkthroughs: undefined });
    assert.match(
      findProjectPlanProblems(
        planLesson({ script: 'e2e/walkthroughs/add-a-note.lesson.walk.ts' }),
        config,
      )[0],
      /has no walkthroughs section, which a lesson is recorded with/,
    );
    assert.deepEqual(
      findProjectPlanProblems(
        planLesson({ whyNone: 'It has no screen.' }),
        config,
      ),
      [],
    );
  });
});
