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

export function hasPassedAtHead(compared) {
  return PASSING_OUTCOMES.includes(compared.outcome);
}

export function hasFailedAtHead(compared) {
  return FAILING_OUTCOMES.includes(compared.outcome);
}
