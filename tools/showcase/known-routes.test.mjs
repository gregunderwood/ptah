import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  extractApiRoutes,
  extractPagePaths,
  extractStringConstants,
  findUnknownRoutes,
  hasRouteSources,
  readKnownRoutes,
} from './known-routes.mjs';

const CONTROLLER_SOURCE = `
@Controller('nodes')
export class NodesController {
  @Get()
  findAll() {}

  @Get(':id')
  findOne() {}

  @Post(':id/configuration')
  @HttpCode(202)
  sendConfiguration() {}
}
`;

const KNOWN_ROUTES = {
  pages: ['dashboard', 'nodes/:slug', 'reports/runtime'],
  apiRoutes: [
    { method: 'GET', path: '/api/nodes' },
    { method: 'POST', path: '/api/nodes/:id/configuration' },
    { method: 'GET', path: '/api/agent-releases/:app/:version/files/*path' },
  ],
  unreadableControllers: [],
};

const CONSTANT_CONTROLLER_SOURCE = `
@Controller(AGENT_RELEASES_ROUTE)
export class AgentReleasesController {
  @Get()
  list() {}

  @Get(\`:app/:version/\${MANIFEST_FILE}\`)
  readManifest() {}
}
`;

const ROUTE_CONSTANTS = {
  AGENT_RELEASES_ROUTE: 'agent-releases',
  MANIFEST_FILE: 'manifest.json',
};

function buildPlanWith(evidence) {
  return { evidence };
}

function buildScreenshots(pages) {
  return { id: 'pages', kind: 'screenshots', details: { pages } };
}

function buildApiExamples(requests) {
  return { id: 'api', kind: 'api-examples', details: { requests } };
}

describe('extractPagePaths', () => {
  it('reads each literal route path, leaving out the empty and catch-all ones', () => {
    const routesSource = `[{ path: '', redirectTo: 'dashboard' }, { path: 'nodes/:slug' }, { path: '**' }]`;
    assert.deepEqual(extractPagePaths(routesSource), ['nodes/:slug']);
  });
});

describe('extractApiRoutes', () => {
  it('joins the controller prefix and each handler path under /api', () => {
    assert.deepEqual(extractApiRoutes(CONTROLLER_SOURCE), [
      { method: 'GET', path: '/api/nodes' },
      { method: 'GET', path: '/api/nodes/:id' },
      { method: 'POST', path: '/api/nodes/:id/configuration' },
    ]);
  });

  it('resolves a controller path and a handler template built from constants', () => {
    assert.deepEqual(
      extractApiRoutes(CONSTANT_CONTROLLER_SOURCE, ROUTE_CONSTANTS),
      [
        { method: 'GET', path: '/api/agent-releases' },
        {
          method: 'GET',
          path: '/api/agent-releases/:app/:version/manifest.json',
        },
      ],
    );
  });

  it('says it cannot read a controller whose constant it cannot resolve', () => {
    assert.equal(extractApiRoutes(CONSTANT_CONTROLLER_SOURCE, {}), null);
  });

  it('says it cannot read a file with no controller', () => {
    assert.equal(extractApiRoutes('export class NodesService {}'), null);
  });
});

describe('extractStringConstants', () => {
  it('reads each upper-case string constant', () => {
    const source = `export const AGENT_RELEASES_ROUTE = 'agent-releases';\nconst limit = 'x';`;
    assert.deepEqual(extractStringConstants(source), {
      AGENT_RELEASES_ROUTE: 'agent-releases',
    });
  });
});

describe('findUnknownRoutes', () => {
  it('accepts a concrete page path that a route with a parameter matches', () => {
    const plan = buildPlanWith([
      buildScreenshots(['nodes/sample-node', 'reports/runtime']),
    ]);
    assert.deepEqual(findUnknownRoutes(plan, KNOWN_ROUTES), []);
  });

  it('checks both sides of a page that moved', () => {
    const plan = buildPlanWith([
      buildScreenshots(['reports=reports/new-report']),
    ]);
    assert.deepEqual(findUnknownRoutes(plan, KNOWN_ROUTES), [
      'pages: no web route matches page "reports"',
      'pages: no web route matches page "reports/new-report"',
    ]);
  });

  it('names the app whose routes were searched, when the project has several', () => {
    const plan = buildPlanWith([
      buildScreenshots(['people']),
      buildApiExamples([{ method: 'GET', path: '/api/people' }]),
    ]);
    assert.deepEqual(findUnknownRoutes(plan, KNOWN_ROUTES, 'notes'), [
      'pages: no web route in the notes app matches page "people"',
      'api: no controller in the notes app handles GET /api/people',
    ]);
  });

  it('accepts a request whose placeholder stands for a parameter', () => {
    const plan = buildPlanWith([
      buildApiExamples([
        { method: 'POST', path: '/api/nodes/{sample-node}/configuration' },
        { method: 'GET', path: '/api/nodes?status=pending' },
      ]),
    ]);
    assert.deepEqual(findUnknownRoutes(plan, KNOWN_ROUTES), []);
  });

  it('matches a wildcard route against any rest of the path', () => {
    const plan = buildPlanWith([
      buildApiExamples([
        {
          method: 'GET',
          path: '/api/agent-releases/agent-linux/1.4.0/files/bin/agent',
        },
      ]),
    ]);
    assert.deepEqual(findUnknownRoutes(plan, KNOWN_ROUTES), []);
  });

  it('warns about every controller it could not read', () => {
    const knownRoutes = {
      ...KNOWN_ROUTES,
      unreadableControllers: [
        'apps/api/src/app/workshop/workshop.controller.ts',
      ],
    };
    assert.deepEqual(findUnknownRoutes(buildPlanWith([]), knownRoutes), [
      'could not read the routes in apps/api/src/app/workshop/workshop.controller.ts, so they are not checked',
    ]);
  });

  it('lets a looked-up value stand only where the route has a parameter', () => {
    const plan = buildPlanWith([
      buildApiExamples([
        { method: 'GET', path: '/api/{anything}' },
        { method: 'POST', path: '/api/{a}/{b}/{c}' },
      ]),
    ]);
    assert.equal(findUnknownRoutes(plan, KNOWN_ROUTES).length, 2);
  });

  it('names a request no controller handles, including the wrong method', () => {
    const plan = buildPlanWith([
      buildApiExamples([
        { method: 'DELETE', path: '/api/nodes/{sample-node}/configuration' },
        { method: 'GET', path: '/api/plans' },
      ]),
    ]);
    assert.deepEqual(findUnknownRoutes(plan, KNOWN_ROUTES), [
      'api: no controller handles DELETE /api/nodes/{sample-node}/configuration',
      'api: no controller handles GET /api/plans',
    ]);
  });
});

const ROUTES_SOURCE = `
export const routes = [
  { path: '', component: HomePage },
  { path: 'nodes/:slug', component: NodePage },
  { path: '**', component: NotFoundPage },
];
`;

const REPORT_TABS_SOURCE = `export const tabs = [{ path: 'runtime' }];`;

function writeProjectSources() {
  const projectRoot = mkdtempSync(join(tmpdir(), 'known-routes-'));
  const writeSource = (relativePath, source) => {
    mkdirSync(dirname(join(projectRoot, relativePath)), { recursive: true });
    writeFileSync(join(projectRoot, relativePath), source);
  };
  writeSource('site/app.routes.ts', ROUTES_SOURCE);
  writeSource('site/reports/report-tabs.ts', REPORT_TABS_SOURCE);
  writeSource('api/nodes/nodes.controller.ts', CONTROLLER_SOURCE);
  writeSource(
    'api/releases/releases.controller.ts',
    CONSTANT_CONTROLLER_SOURCE,
  );
  writeSource(
    'api/releases/release-routes.ts',
    "export const AGENT_RELEASES_ROUTE = 'agent-releases';\nexport const MANIFEST_FILE = 'manifest.json';",
  );
  return projectRoot;
}

const FROM_SOURCES = {
  pageFiles: [
    { file: 'site/app.routes.ts' },
    { file: 'site/reports/report-tabs.ts', prefix: 'reports' },
  ],
  controllerFolder: 'api',
};

describe('readKnownRoutes', () => {
  it('reads the pages, prefixed tabs and controllers the adapter points at', () => {
    const projectRoot = writeProjectSources();
    try {
      const knownRoutes = readKnownRoutes(projectRoot, {
        fromSources: FROM_SOURCES,
      });
      assert.deepEqual(knownRoutes.pages, ['nodes/:slug', 'reports/runtime']);
      assert.deepEqual(knownRoutes.unreadableControllers, []);
      assert.ok(
        knownRoutes.apiRoutes.some(
          (route) =>
            route.method === 'POST' &&
            route.path === '/api/nodes/:id/configuration',
        ),
      );
      assert.ok(
        knownRoutes.apiRoutes.some(
          (route) =>
            route.method === 'GET' && route.path === '/api/agent-releases',
        ),
      );
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('adds the routes the adapter lists and the ones its discovery command prints', () => {
    const projectRoot = writeProjectSources();
    try {
      const knownRoutes = readKnownRoutes(projectRoot, {
        pages: ['about'],
        apiRoutes: [{ method: 'GET', path: '/api/health' }],
        discover: `node -e 'console.log(JSON.stringify({ pages: ["notes/:id"] }))'`,
      });
      assert.deepEqual(knownRoutes.pages, ['about', 'notes/:id']);
      assert.deepEqual(knownRoutes.apiRoutes, [
        { method: 'GET', path: '/api/health' },
      ]);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('takes the API prefix the adapter names', () => {
    const projectRoot = writeProjectSources();
    try {
      const knownRoutes = readKnownRoutes(projectRoot, {
        fromSources: { controllerFolder: 'api', apiPrefix: '/v2' },
      });
      assert.ok(
        knownRoutes.apiRoutes.some((route) => route.path === '/v2/nodes'),
      );
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});

describe('hasRouteSources', () => {
  it('is false for an adapter that names no routes', () => {
    assert.equal(hasRouteSources({ pages: [], apiRoutes: [] }), false);
  });

  it('is true for an adapter that lists pages', () => {
    assert.equal(hasRouteSources({ pages: ['about'], apiRoutes: [] }), true);
  });
});
