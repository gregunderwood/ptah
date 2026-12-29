// What ptah reads of a project's scenario comparison. The project plays and judges its own scenarios; the showcase reference gives the shape it writes.

export const SCENARIO_COMPARISON_KIND = 'scenario-comparison';
export const SCENARIOS_MARKER = '<!-- showcase-scenarios -->';
export const SCENARIO_OUTCOMES = {
  passesOnBothSides: 'passes-on-both-sides',
  passesOnlyAtHead: 'passes-only-at-head',
  passesAtHeadUnplayedAtBase: 'passes-at-head-unplayed-at-base',
  failsAtHead: 'fails-at-head',
  unplayedAtHead: 'unplayed-at-head',
};

const PASSING_OUTCOMES = [
  SCENARIO_OUTCOMES.passesOnBothSides,
  SCENARIO_OUTCOMES.passesOnlyAtHead,
  SCENARIO_OUTCOMES.passesAtHeadUnplayedAtBase,
];
const FAILING_OUTCOMES = [
  SCENARIO_OUTCOMES.failsAtHead,
  SCENARIO_OUTCOMES.unplayedAtHead,
];
const SCENARIO_NAME = '[A-Za-z0-9][\\w-]*';
const SCENARIO_RUN_LEAD = new RegExp(
  `^(?:\\*\\*)?Scenario run:(?:\\*\\*)?\\s+\`?(${SCENARIO_NAME})`,
);
const REGULAR_EXPRESSION_SYNTAX = /[.*+?^${}()|[\]\\]/g;

export function hasPassedAtHead(compared) {
  return PASSING_OUTCOMES.includes(compared.outcome);
}

export function hasFailedAtHead(compared) {
  return FAILING_OUTCOMES.includes(compared.outcome);
}

// A proof names a scenario only through the project's own command for playing one, never in prose.
export function readScenariosNamed(proof, runCommand) {
  if (!runCommand) return [];
  const command = runCommand.replace(REGULAR_EXPRESSION_SYNTAX, '\\$&');
  const namedRuns = proof
    .replaceAll('`', '')
    .matchAll(new RegExp(`(?<![\\w./-])${command}\\s+(${SCENARIO_NAME})`, 'g'));
  return [...new Set([...namedRuns].map(([, scenario]) => scenario))];
}

export function readScenarioRunLead(bullet) {
  return SCENARIO_RUN_LEAD.exec(bullet)?.[1] ?? null;
}
