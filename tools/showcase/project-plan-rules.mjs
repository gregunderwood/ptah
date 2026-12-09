import {
  findUnknownRoutes,
  hasRouteSources,
  readKnownRoutes,
} from './known-routes.mjs';
import {
  findUnknownScenarios,
  listKnownScenarioNames,
} from './known-scenarios.mjs';

// What a valid plan may still get wrong for this project: a kind it does not capture, or a script or path outside its layout.
export function findProjectPlanProblems(plan, config) {
  return plan.evidence.flatMap((item) => [
    ...checkKindIsCaptured(item, config),
    ...checkWalkthroughScript(item, config),
    ...checkApiPaths(item, config),
  ]);
}

// Pages, routes and scenarios a plan names that this checkout lacks, fine only when the issue adds them.
export function findProjectPlanWarnings(plan, config) {
  const routeWarnings = hasRouteSources(config.routes)
    ? findUnknownRoutes(
        plan,
        readKnownRoutes(config.projectRoot, config.routes),
      )
    : [];
  const scenarioWarnings = config.scenarios
    ? findUnknownScenarios(
        plan,
        listKnownScenarioNames(config.projectRoot, config.scenarios),
        config.scenarios.folder,
      )
    : [];
  return [...routeWarnings, ...scenarioWarnings];
}

function checkKindIsCaptured(item, config) {
  if (config.evidenceKinds.includes(item.kind)) return [];
  return [
    `${item.id}: ${config.name} does not capture ${item.kind} evidence; its ptah config lists ${config.evidenceKinds.join(', ')}`,
  ];
}

function checkWalkthroughScript(item, config) {
  if (item.kind !== 'walkthrough' || !config.walkthroughs) return [];
  const { folder, suffix } = config.walkthroughs;
  const isInFolder =
    item.details.script.startsWith(`${folder}/`) &&
    item.details.script.endsWith(suffix) &&
    !item.details.script.slice(folder.length + 1).includes('/');
  return isInFolder
    ? []
    : [`${item.id}: details.script must be ${folder}/<name>${suffix}`];
}

function checkApiPaths(item, config) {
  if (item.kind !== 'api-examples') return [];
  const apiPrefix = `${config.app.apiPrefix}/`;
  return item.details.requests
    .filter((request) => !request.path.startsWith(apiPrefix))
    .map(
      (request) =>
        `${item.id}: ${request.name}'s path must start with ${apiPrefix}`,
    );
}
