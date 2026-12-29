import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderDeck } from './deck.mjs';
import { readEvidenceFromComments } from './evidence-comments.mjs';
import { describeSceneCard } from './reel-cards.mjs';
import { SCENARIO_OUTCOMES } from './scenario-comparison.mjs';
import {
  SAFETY_ITEM_ID,
  SCENARIO,
  SCENARIO_COMMAND,
  SCENARIO_ITEM_ID,
  SCENARIO_PROJECT,
  SCENARIO_PROOF,
  SCENARIOS_DATA_URL,
  buildPlanProvenBy,
  buildScenarioCapture,
} from './scenario-proof-fixtures.mjs';
import { buildStoryboard } from './storyboard.mjs';
import {
  HEAD,
  OLD_COMMIT,
  TERMINAL_COMMENT,
  TERMINAL_ITEM,
  TERMINAL_PLAN_ITEM,
  TERMINAL_SESSION,
  buildInputs,
} from './storyboard-fixtures.mjs';

const OTHER_SCENARIO = 'cold-start';
const BOTH_SCENARIOS = `${SCENARIO_COMMAND} ${SCENARIO} and ${SCENARIO_COMMAND} ${OTHER_SCENARIO}`;

function describeBody(...verifiedBullets) {
  return `Closes #244.\n\nWhy.\n\n## Verified locally\n\n${verifiedBullets.map((bullet) => `- ${bullet}`).join('\n')}\n`;
}

function findSafetyScene(storyboard) {
  return storyboard.scenes.find((scene) => scene.id === SAFETY_ITEM_ID);
}

function readOnlyProof(storyboard) {
  const [proof] = findSafetyScene(storyboard).content.proofs;
  return proof;
}

describe('a safety proof that names a scenario', () => {
  function buildWithScenario({
    proof = SCENARIO_PROOF,
    capture = null,
    body = describeBody(),
    ...overrides
  } = {}) {
    const inputs = buildInputs({
      plan: buildPlanProvenBy(proof),
      project: SCENARIO_PROJECT,
    });
    return buildStoryboard({
      ...inputs,
      pullRequest: { ...inputs.pullRequest, body },
      evidence: capture ? [capture.item] : [],
      evidenceData: capture ? { [SCENARIOS_DATA_URL]: capture.comparison } : {},
      ...overrides,
    });
  }

  it('is proven by that scenario passing at head in the comparison', () => {
    for (const outcome of [
      SCENARIO_OUTCOMES.passesOnBothSides,
      SCENARIO_OUTCOMES.passesOnlyAtHead,
      SCENARIO_OUTCOMES.passesAtHeadUnplayedAtBase,
    ]) {
      const storyboard = buildWithScenario({
        capture: buildScenarioCapture({ outcome }),
      });
      assert.deepEqual(readOnlyProof(storyboard), {
        proof: SCENARIO_PROOF,
        shownBy: 'passing at head, abc1234, in the scenario comparison',
        failedBy: null,
      });
      assert.equal(findSafetyScene(storyboard).content.isProven, true);
    }
  });

  it('is proven the same from the Scenarios comment, with no manifest', () => {
    const { comment } = buildScenarioCapture();
    const evidence = readEvidenceFromComments([{ body: comment }]);
    assert.deepEqual(evidence, [
      {
        id: SCENARIO_ITEM_ID,
        kind: 'scenario-comparison',
        commit: HEAD.slice(0, 7),
        commentMarker: '<!-- showcase-scenarios -->',
        files: { data: SCENARIOS_DATA_URL },
        summary: '',
      },
    ]);
    const storyboard = buildWithScenario({
      capture: buildScenarioCapture(),
      evidence,
    });
    assert.equal(findSafetyScene(storyboard).content.isProven, true);
  });

  for (const [outcome, whatHappened] of [
    [SCENARIO_OUTCOMES.failsAtHead, 'fails'],
    [SCENARIO_OUTCOMES.unplayedAtHead, 'did not play'],
  ]) {
    it(`has failed, on the slide, aloud and in the reel, when it ${whatHappened} at head`, () => {
      const storyboard = buildWithScenario({
        capture: buildScenarioCapture({ outcome }),
        body: describeBody(`**Scenario run: ${SCENARIO}.** It passed.`),
      });
      const safety = findSafetyScene(storyboard);
      const reason = `${SCENARIO} ${whatHappened} at head, abc1234, in the scenario comparison`;
      assert.equal(readOnlyProof(storyboard).failedBy, reason);
      assert.equal(readOnlyProof(storyboard).shownBy, null);
      assert.equal(safety.content.isProven, false);
      assert.ok(
        safety.narration.includes(`Failed: ${SCENARIO_PROOF} (${reason}).`),
      );
      assert.doesNotMatch(safety.narration, /Proven by|To be proven by/);
      const page = renderDeck(storyboard)['index.html'];
      assert.match(page, /<h3 class="list-title">Proof failed<\/h3>/);
      assert.ok(page.includes(`(failed: ${reason})`));
      assert.deepEqual(describeSceneCard(storyboard, safety).details.slice(1), [
        `Failed: ${SCENARIO_PROOF}.`,
      ]);
    });
  }

  it('is planned while its outcome is one ptah does not know', () => {
    const capture = buildScenarioCapture({ outcome: 'undecided' });
    const storyboard = buildWithScenario({ capture });
    assert.deepEqual(readOnlyProof(storyboard), {
      proof: SCENARIO_PROOF,
      shownBy: null,
      failedBy: null,
    });
  });

  it('counts an older comparison only while nothing it plays has changed', () => {
    const buildAfterChange = (changedFile) =>
      buildWithScenario({
        capture: buildScenarioCapture({ commit: OLD_COMMIT }),
        changedFilesSinceCapture: { [OLD_COMMIT]: [changedFile] },
      });
    assert.equal(
      readOnlyProof(buildAfterChange('apps/site/src/main.ts')).shownBy,
      'passing at 0ld0000 in the scenario comparison, and nothing it plays has changed since',
    );
    for (const changedFile of [
      'apps/api/src/rules.ts',
      'tools/scenarios/pump-will-not-start.json',
      'package-lock.json',
    ]) {
      const storyboard = buildAfterChange(changedFile);
      assert.equal(readOnlyProof(storyboard).shownBy, null, changedFile);
      assert.deepEqual(storyboard.recaptureCommands, [
        'tools/compare-scenarios.sh 270',
      ]);
    }
  });

  it('is proven by a Verified locally bullet that opens with the run', () => {
    for (const bullet of [
      `**Scenario run: ${SCENARIO}.** It raised its problem.`,
      `**Scenario run:** \`${SCENARIO}\` raised its problem.`,
      `Scenario run: ${SCENARIO}, the problem appeared.`,
    ]) {
      const storyboard = buildWithScenario({ body: describeBody(bullet) });
      assert.equal(
        readOnlyProof(storyboard).shownBy,
        `the scenario run of ${SCENARIO} in Verified locally`,
        bullet,
      );
    }
  });

  it('is never proven by other prose, another scenario or a run not made', () => {
    for (const bullet of [
      `Ran ${SCENARIO} by hand and it passed.`,
      `**Scenario run: ${OTHER_SCENARIO}.** It passed.`,
      `**Scenario run: ${SCENARIO}-twice.** It passed.`,
      `**Scenario run: ${SCENARIO}.** Not run, for lack of time.`,
    ]) {
      const storyboard = buildWithScenario({ body: describeBody(bullet) });
      assert.equal(readOnlyProof(storyboard).shownBy, null, bullet);
    }
  });

  it('is read only from the adapter’s own command, in backticks or not', () => {
    const capture = buildScenarioCapture();
    for (const [proof, isProven] of [
      [`\`${SCENARIO_COMMAND} ${SCENARIO}\``, true],
      [`tools/compare-scenarios.sh 315 ${SCENARIO}`, false],
      [`other/${SCENARIO_COMMAND} ${SCENARIO}`, false],
      [`the ${SCENARIO} scenario`, false],
    ]) {
      const storyboard = buildWithScenario({ proof, capture });
      assert.equal(
        findSafetyScene(storyboard).content.isProven,
        isProven,
        proof,
      );
    }
    const withoutCommand = buildWithScenario({
      capture,
      project: { ...SCENARIO_PROJECT, scenarios: null },
    });
    assert.equal(findSafetyScene(withoutCommand).content.isProven, false);
  });

  it('is proven only once every scenario it names has passed', () => {
    const capture = buildScenarioCapture();
    const withOne = buildWithScenario({ proof: BOTH_SCENARIOS, capture });
    assert.equal(readOnlyProof(withOne).shownBy, null);
    const body = describeBody(
      `**Scenario run: ${OTHER_SCENARIO}.** It passed.`,
    );
    const withBoth = buildWithScenario({
      proof: BOTH_SCENARIOS,
      capture,
      body,
    });
    assert.equal(
      readOnlyProof(withBoth).shownBy,
      `passing at head, abc1234, in the scenario comparison, and the scenario run of ${OTHER_SCENARIO} in Verified locally`,
    );
    const withOneFailed = buildWithScenario({
      proof: BOTH_SCENARIOS,
      capture: buildScenarioCapture({ outcome: SCENARIO_OUTCOMES.failsAtHead }),
      body,
    });
    assert.equal(findSafetyScene(withOneFailed).content.isFailed, true);
  });

  it('says where the comparison is, since it has no slide of its own', () => {
    const storyboard = buildWithScenario({ capture: buildScenarioCapture() });
    assert.equal(
      storyboard.leftOut.find((item) => item.id === SCENARIO_ITEM_ID).reason,
      'captured, but this kind has no slide of its own; its comment is on the PR',
    );
  });
});

describe('a safety proof that names a terminal item of the plan', () => {
  const COMMAND = TERMINAL_SESSION.commandLine;

  function buildWithRecording({
    proof = TERMINAL_PLAN_ITEM.id,
    exitCode = 0,
    commit = HEAD,
    evidence,
    planItems = [TERMINAL_PLAN_ITEM],
  } = {}) {
    const plan = buildPlanProvenBy(proof);
    plan.evidence.push(...planItems);
    return buildStoryboard({
      ...buildInputs({ plan }),
      evidence: evidence ?? [{ ...TERMINAL_ITEM, commit }],
      evidenceData: {
        [TERMINAL_ITEM.files.data]: { ...TERMINAL_SESSION, exitCode },
      },
      changedFilesSinceCapture: { [OLD_COMMIT]: ['tools/agent-update.sh'] },
    });
  }

  it('is proven by its recording at head, when the command exited 0', () => {
    for (const proof of [
      TERMINAL_PLAN_ITEM.id,
      `\`${TERMINAL_PLAN_ITEM.id}\``,
      `${TERMINAL_PLAN_ITEM.id}: the agent says which version it runs`,
      `the update check (${TERMINAL_PLAN_ITEM.id})`,
      COMMAND,
    ]) {
      assert.deepEqual(readOnlyProof(buildWithRecording({ proof })), {
        proof,
        shownBy: `exited 0 at head, abc1234, in the terminal recording ${TERMINAL_PLAN_ITEM.id}`,
        failedBy: null,
      });
    }
  });

  it('is proven the same from the Terminal comment, with no manifest', () => {
    const evidence = readEvidenceFromComments([{ body: TERMINAL_COMMENT }]);
    const storyboard = buildWithRecording({ evidence });
    assert.equal(findSafetyScene(storyboard).content.isProven, true);
  });

  it('has failed when the command exited with anything else', () => {
    const storyboard = buildWithRecording({ exitCode: 3 });
    assert.equal(
      readOnlyProof(storyboard).failedBy,
      `exited 3 at head, abc1234, in the terminal recording ${TERMINAL_PLAN_ITEM.id}`,
    );
  });

  it('is planned while the recording is missing, stale or tells no exit code', () => {
    for (const recording of [
      { evidence: [] },
      { commit: OLD_COMMIT },
      { exitCode: null },
    ]) {
      const { shownBy, failedBy } = readOnlyProof(
        buildWithRecording(recording),
      );
      assert.deepEqual(
        { shownBy, failedBy },
        { shownBy: null, failedBy: null },
      );
    }
  });

  it('is never read from prose, part of a command or a recording not in the plan', () => {
    for (const recording of [
      { proof: `an ${TERMINAL_PLAN_ITEM.id} leaves the rest alone` },
      { proof: COMMAND.split(' ')[0] },
      { planItems: [] },
    ]) {
      assert.equal(readOnlyProof(buildWithRecording(recording)).shownBy, null);
    }
  });
});
