import {
  FIRST_REVIEWER_ROLE,
  MODELS_BY_ROLE,
  findReviewRoundCap,
} from './showcase-plan.mjs';

const PLUGIN_NAME = 'ptah';
// A first reviewer does the same work as any other, so both roles start the same kind of agent.
const AGENT_KIND_BY_ROLE = {
  builder: 'builder',
  reviewer: 'reviewer',
  [FIRST_REVIEWER_ROLE]: 'reviewer',
};

export function listShippedAgents() {
  const agents = Object.entries(MODELS_BY_ROLE).flatMap(([role, models]) =>
    models.map((model) => ({
      name: `${AGENT_KIND_BY_ROLE[role]}-${model}`,
      model,
    })),
  );
  return [...new Map(agents.map((agent) => [agent.name, agent])).values()];
}

export function nameAgents(plan) {
  const { models } = plan;
  const reviewer = nameAgent('reviewer', models.reviewer);
  const firstReviewer = models[FIRST_REVIEWER_ROLE]
    ? nameAgent(FIRST_REVIEWER_ROLE, models[FIRST_REVIEWER_ROLE])
    : null;
  return {
    builder: nameAgent('builder', models.builder),
    designCheck: firstReviewer,
    reviewRounds: Array.from(
      { length: findReviewRoundCap(plan) },
      (_, index) => (index === 0 && firstReviewer ? firstReviewer : reviewer),
    ),
  };
}

export function describeAgents(plan) {
  const { builder, designCheck, reviewRounds } = nameAgents(plan);
  return [
    `builder: ${builder}`,
    ...(designCheck ? [`design check: ${designCheck}`] : []),
    ...reviewRounds.map(
      (agent, index) => `review round ${index + 1}: ${agent}`,
    ),
  ].join('\n');
}

function nameAgent(role, { model }) {
  return `${PLUGIN_NAME}:${AGENT_KIND_BY_ROLE[role]}-${model}`;
}
