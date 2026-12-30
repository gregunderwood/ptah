import {
  describeUnknownApp,
  findApp,
  hasSeveralApps,
  listAppNames,
} from '../config/project-config.mjs';
import {
  findUnknownRoutes,
  hasRouteSources,
  readKnownRoutes,
} from './known-routes.mjs';
import {
  findUnknownScenarios,
  listKnownScenarioNames,
} from './known-scenarios.mjs';
import { KINDS_TAKING_AN_APP } from './showcase-plan.mjs';
import {
  describeLessonScript,
  nameLessonScript,
} from '../lesson/lesson-files.mjs';

const APP_ITEM_CHECKS = {
  screenshots: checkAppStarts,
  'api-examples': (item, app, config) => [
    ...checkAppStarts(item, app, config),
    ...checkApiPaths(item, app),
  ],
  walkthrough: checkWalkthroughScript,
};

// What a valid plan may still get wrong for this project: a kind it does not capture, an app it does not have, or a script or path outside that app's layout.
export function findProjectPlanProblems(plan, config) {
  const evidenceProblems = plan.evidence.flatMap((item) => {
    if (!config.evidenceKinds.includes(item.kind)) {
      return [describeUncapturedKind(item, config)];
    }
    return checkItemApp(item, config);
  });
  return [...checkLessonScript(plan.lesson, config), ...evidenceProblems];
}

function checkLessonScript(lesson, config) {
  if (!lesson?.script) return [];
  const appName = lesson.app ?? config.defaultApp;
  if (!config.apps[appName]) {
    return [`lesson: ${describeUnknownApp(config, appName)}`];
  }
  const app = findApp(config, appName);
  if (!app.walkthroughs) {
    return [
      `lesson: ${describeAppName(app, config)} has no walkthroughs section, which a lesson is recorded with. Say why there is none in lesson.whyNone`,
    ];
  }
  const { script } = lesson;
  const name = nameLessonScript(script, app.walkthroughs);
  const expectedScript = describeLessonScript(name, app.walkthroughs);
  if (script === expectedScript) return [];
  return [
    `lesson: script must be ${describeLessonScript('<name>', app.walkthroughs)}`,
  ];
}

// Pages, routes and scenarios a plan names that this checkout lacks, fine only when the issue adds them; each item is looked up in its own app's routes.
export function findProjectPlanWarnings(plan, config) {
  const scenarioWarnings = config.scenarios
    ? findUnknownScenarios(
        plan,
        listKnownScenarioNames(config.projectRoot, config.scenarios),
        config.scenarios.folder,
      )
    : [];
  return [...findUnknownRouteWarnings(plan, config), ...scenarioWarnings];
}

function findUnknownRouteWarnings(plan, config) {
  return listAppNames(config).flatMap((appName) => {
    const { routes } = findApp(config, appName);
    const appItems = plan.evidence.filter(
      (item) => (item.app ?? config.defaultApp) === appName,
    );
    if (appItems.length === 0 || !hasRouteSources(routes)) return [];
    return findUnknownRoutes(
      { ...plan, evidence: appItems },
      readKnownRoutes(config.projectRoot, routes),
      hasSeveralApps(config) ? appName : null,
    );
  });
}

function describeUncapturedKind(item, config) {
  return `${item.id}: ${config.name} does not capture ${item.kind} evidence; its ptah config lists ${config.evidenceKinds.join(', ')}`;
}

function checkItemApp(item, config) {
  if (!KINDS_TAKING_AN_APP.includes(item.kind)) return [];
  const appName = item.app ?? config.defaultApp;
  if (!config.apps[appName]) {
    return [`${item.id}: ${describeUnknownApp(config, appName)}`];
  }
  return APP_ITEM_CHECKS[item.kind](item, findApp(config, appName), config);
}

function checkAppStarts(item, app, config) {
  if (app.start) return [];
  return [
    `${item.id}: ${describeAppName(app, config)} has no start command, so it cannot capture ${item.kind}`,
  ];
}

function checkWalkthroughScript(item, app, config) {
  if (!app.walkthroughs) {
    return [
      `${item.id}: ${describeAppName(app, config)} has no walkthroughs section, so it records no walkthroughs`,
    ];
  }
  const { folder, suffix } = app.walkthroughs;
  const isInFolder =
    item.details.script.startsWith(`${folder}/`) &&
    item.details.script.endsWith(suffix) &&
    !item.details.script.slice(folder.length + 1).includes('/');
  return isInFolder
    ? []
    : [`${item.id}: details.script must be ${folder}/<name>${suffix}`];
}

function checkApiPaths(item, app) {
  const apiPrefix = `${app.apiPrefix}/`;
  return item.details.requests
    .filter((request) => !request.path.startsWith(apiPrefix))
    .map(
      (request) =>
        `${item.id}: ${request.name}'s path must start with ${apiPrefix}`,
    );
}

function describeAppName(app, config) {
  return hasSeveralApps(config) ? `the ${app.name} app` : config.name;
}
