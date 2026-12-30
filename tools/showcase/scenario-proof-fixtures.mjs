import { FIXTURE_PROJECT, HEAD, MEDIA, PLAN } from './storyboard-fixtures.mjs';
import { SCENARIO_OUTCOMES } from './scenario-comparison.mjs';

export const SCENARIO = 'pump-will-not-start';
export const SCENARIO_ITEM_ID = 'pump-will-not-start-scenario';
export const SAFETY_ITEM_ID = 'nothing-sent-unseen';
export const SCENARIO_COMMAND = 'tools/scenario.sh';
export const SCENARIO_PROOF = `${SCENARIO_COMMAND} ${SCENARIO}: nothing is sent on the branch`;
export const SCENARIOS_DATA_URL = `${MEDIA}/scenarios.json`;
export const SCENARIO_PROJECT = {
  ...FIXTURE_PROJECT,
  evidenceDependencies: {
    ...FIXTURE_PROJECT.evidenceDependencies,
    'scenario-comparison': ['apps/api/', 'tools/scenarios/'],
  },
  scenarios: {
    capture: 'tools/compare-scenarios.sh',
    runCommand: SCENARIO_COMMAND,
  },
};

const PROVES = `${SCENARIO} fails on main and passes on the branch.`;
const BASE_COMMIT = 'base000';

export function buildPlanProvenBy(...proofs) {
  const plan = structuredClone(PLAN);
  plan.evidence.find((item) => item.id === SAFETY_ITEM_ID).details.provenBy =
    proofs;
  plan.evidence.push({
    id: SCENARIO_ITEM_ID,
    kind: 'scenario-comparison',
    proves: PROVES,
    setup: '',
    capture: 'pre-review',
    details: { scenarios: [SCENARIO] },
  });
  return plan;
}

// The comparison, its manifest item and its comment, in the shape the showcase reference asks a project's own tool to write.
export function buildScenarioCapture({
  outcome = SCENARIO_OUTCOMES.passesOnlyAtHead,
  commit = HEAD,
} = {}) {
  return {
    comparison: {
      base: BASE_COMMIT,
      head: commit,
      items: [
        {
          id: SCENARIO_ITEM_ID,
          proves: PROVES,
          scenarios: [{ scenario: SCENARIO, outcome }],
        },
      ],
    },
    item: {
      id: SCENARIO_ITEM_ID,
      kind: 'scenario-comparison',
      commit,
      commentMarker: '<!-- showcase-scenarios -->',
      files: { data: SCENARIOS_DATA_URL },
      summary: '',
    },
    comment: `<!-- showcase-scenarios -->
## Scenarios

Each scenario played on the merge-base, \`${BASE_COMMIT}\`, and on this PR's head, \`${commit.slice(0, 7)}\`. Every number: [scenarios.json](${SCENARIOS_DATA_URL}).

### \`${SCENARIO_ITEM_ID}\`

${PROVES}

#### \`${SCENARIO}\`

Passes at head, and fails on the merge-base
`,
  };
}
