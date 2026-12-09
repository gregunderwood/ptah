import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function listKnownScenarioNames(projectRoot, scenariosConfig) {
  const scenariosDir = join(projectRoot, scenariosConfig.folder);
  if (!existsSync(scenariosDir)) return [];
  return readdirSync(scenariosDir)
    .filter((fileName) => fileName.endsWith(scenariosConfig.suffix))
    .map((fileName) => fileName.slice(0, -scenariosConfig.suffix.length))
    .sort();
}

export function findUnknownScenarios(
  plan,
  knownScenarioNames,
  scenariosFolder,
) {
  return plan.evidence
    .filter((item) => item.kind === 'scenario-comparison')
    .flatMap((item) =>
      item.details.scenarios
        .filter((scenarioName) => !knownScenarioNames.includes(scenarioName))
        .map(
          (scenarioName) =>
            `${item.id}: ${scenariosFolder} has no scenario "${scenarioName}"`,
        ),
    );
}
