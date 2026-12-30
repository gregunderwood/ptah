import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { describeUnmatchedProofs, renderDeck } from './deck.mjs';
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
import { VERDICTS } from './red-green-proof.mjs';
import { buildStoryboard } from './storyboard.mjs';
import {
  HEAD,
  OLD_COMMIT,
  RED_GREEN_ITEM,
  RED_GREEN_PROOF,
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
    plan = buildPlanProvenBy(proof),
    capture = null,
    body = describeBody(),
    ...overrides
  } = {}) {
    const inputs = buildInputs({
      plan,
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
    it(`has failed, on the page, aloud and in the reel, when it ${whatHappened} at head`, () => {
      const storyboard = buildWithScenario({
        capture: buildScenarioCapture({ outcome }),
        body: describeBody(
          `**Scenario run of ${SCENARIO}: passed.** It played.`,
        ),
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
      assert.match(page, /<strong class="unproven">Proof failed\.<\/strong>/);
      assert.ok(page.includes(`failed: ${reason}<`));
      assert.doesNotMatch(page, /Not proven yet|no capture shows it/);
      assert.deepEqual(describeUnmatchedProofs(storyboard), []);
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

  describe('played by hand', () => {
    const PASSED = `**Scenario run of ${SCENARIO}: passed.** It raised its problem.`;
    const FAILED = `**Scenario run of ${SCENARIO}: failed.** Nothing was raised.`;

    function readProofWith(bullets, capture = null) {
      return readOnlyProof(
        buildWithScenario({ body: describeBody(...bullets), capture }),
      );
    }

    it('is proven by "passed" straight after its name, then what was seen', () => {
      const storyboard = buildWithScenario({ body: describeBody(PASSED) });
      assert.equal(
        readOnlyProof(storyboard).shownBy,
        `the scenario run of ${SCENARIO} in Verified locally`,
      );
      assert.deepEqual(storyboard.uncountedRuns, []);
    });

    for (const bullet of [
      `**Scenario run: ${SCENARIO}.** It passed.`,
      `**Scenario run: ${SCENARIO}: passed.** It passed.`,
      `**Scenario run:** \`${SCENARIO}\` raised its problem.`,
      `**Scenario run of \`${SCENARIO}\`: passed.** It played.`,
      `Scenario run of ${SCENARIO}: passed. It played.`,
      `**Scenario run of ${SCENARIO}: passed 4/5.** It played.`,
      `**Scenario run of ${SCENARIO}: not passed.** It played.`,
      `**Scenario run of ${SCENARIO}: passed.**`,
      `**Scenario run of ${SCENARIO}:** the pump failed to start, as it should.`,
      `**Scenario run of ${SCENARIO}: not run.** For lack of time.`,
    ]) {
      it(`proves nothing in another form, stops every pass, and is named: ${bullet}`, () => {
        for (const bullets of [[bullet], [bullet, PASSED], [PASSED, bullet]]) {
          const storyboard = buildWithScenario({
            body: describeBody(...bullets),
            capture: buildScenarioCapture(),
          });
          assert.deepEqual(readOnlyProof(storyboard), {
            proof: SCENARIO_PROOF,
            shownBy: null,
            failedBy: null,
          });
          assert.deepEqual(
            storyboard.uncountedRuns.map(({ name, hasFailed }) => ({
              name,
              hasFailed,
            })),
            [{ name: SCENARIO, hasFailed: false }],
          );
        }
      });
    }

    it('has failed once one run states it, whatever else passed', () => {
      for (const [bullets, capture] of [
        [[FAILED], null],
        [[PASSED, FAILED], null],
        [[FAILED, PASSED], buildScenarioCapture()],
      ]) {
        assert.equal(
          readProofWith(bullets, capture).failedBy,
          `the scenario run of ${SCENARIO} in Verified locally`,
        );
      }
    });

    it('is not touched by prose or by another scenario', () => {
      for (const bullet of [
        `Ran ${SCENARIO} by hand and it passed.`,
        `**Scenario run of ${OTHER_SCENARIO}: passed.** It played.`,
        `**Scenario run of ${SCENARIO}-twice: failed.** It played.`,
      ]) {
        assert.equal(readProofWith([bullet]).shownBy, null, bullet);
        assert.notEqual(readProofWith([bullet, PASSED]).shownBy, null, bullet);
      }
    });

    for (const bullet of [
      `**Scenario run of ${SCENARIO_COMMAND} ${SCENARIO}: failed.** Nothing was raised.`,
      `**Scenario run for ${SCENARIO}: failed.** Nothing was raised.`,
      `**Scenario run of (${SCENARIO}): failed.** Nothing was raised.`,
      `**Scenario run of "${SCENARIO}": failed.** Nothing was raised.`,
      `**Scenario run of [${SCENARIO}](https://example.com): failed.** Stuck.`,
      `**Second scenario run of ${SCENARIO}: failed.** Nothing was raised.`,
      `**Scenario ${SCENARIO} failed.** Nothing was raised.`,
      `\`${SCENARIO_COMMAND} ${SCENARIO}\` failed on the branch.`,
      `**Scenario run of ${OTHER_SCENARIO}: passed.** Unlike ${SCENARIO}, it played.`,
    ]) {
      it(`stops every pass however it is worded, and is named: ${bullet}`, () => {
        const storyboard = buildWithScenario({
          body: describeBody(PASSED, bullet),
          capture: buildScenarioCapture(),
        });
        assert.equal(readOnlyProof(storyboard).shownBy, null);
        assert.equal(storyboard.uncountedRuns.length, 1);
      });
    }

    it('has failed from a nested, numbered or plain line too', () => {
      for (const line of [
        `- The rest:\n  - ${FAILED}`,
        `- The rest:\n  1. ${FAILED}`,
        `1. ${FAILED}`,
        `* The rest:\n\n    ${FAILED}`,
        FAILED,
        `> ${FAILED}`,
      ]) {
        const storyboard = buildWithScenario({
          body: `## Verified locally\n\n- ${PASSED}\n\n${line}\n`,
          capture: buildScenarioCapture(),
        });
        assert.notEqual(readOnlyProof(storyboard).failedBy, null, line);
        assert.equal(storyboard.uncountedRuns[0].hasFailed, true, line);
      }
    });

    it('is not proven by a pass in a comment, in code or under another item', () => {
      for (const body of [
        `<!--\n- ${PASSED}\n-->`,
        `\`\`\`markdown\n- ${PASSED}\n\`\`\``,
        `- Still to do:\n  - ${PASSED}`,
      ]) {
        const storyboard = buildWithScenario({
          body: `## Verified locally\n\n${body}\n`,
        });
        assert.equal(readOnlyProof(storyboard).shownBy, null, body);
      }
    });

    it('leaves a comparison bullet and a longer name alone', () => {
      const storyboard = buildWithScenario({
        body: describeBody(
          `**Scenario comparison.** ${SCENARIO} fails on main and passes here.`,
          `**Scenario run of ${SCENARIO}-twice: failed.** Stuck.`,
        ),
        capture: buildScenarioCapture(),
      });
      assert.notEqual(readOnlyProof(storyboard).shownBy, null);
      assert.deepEqual(storyboard.uncountedRuns, []);
    });

    it('still needs the bench run the same proof names', () => {
      const proof = `${SCENARIO_COMMAND} ${SCENARIO}, on host-four`;
      const buildWithBench = (result) =>
        readOnlyProof(
          buildWithScenario({
            proof,
            body: describeBody(
              PASSED,
              `**Bench run on host-four: ${result}.** The pump stopped.`,
            ),
          }),
        );
      assert.equal(
        buildWithBench('passed').shownBy,
        `the scenario run of ${SCENARIO} in Verified locally, and the bench run on host-four in Verified locally`,
      );
      assert.equal(
        buildWithBench('failed').failedBy,
        'the bench run on host-four in Verified locally',
      );
      assert.equal(buildWithBench('pending').shownBy, null);
    });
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
      `**Scenario run of ${OTHER_SCENARIO}: passed.** It played.`,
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

  it('is proven with a green spec named beside it', () => {
    const [{ spec }] = RED_GREEN_PROOF.items[0].specs;
    const { item, comparison } = buildScenarioCapture();
    const buildWithVerdict = (verdict) => {
      const redGreenProof = structuredClone(RED_GREEN_PROOF);
      redGreenProof.items[0].specs[0].verdict = verdict;
      return buildWithScenario({
        proof: `${SCENARIO_COMMAND} ${SCENARIO} and ${spec}`,
        evidence: [item, { ...RED_GREEN_ITEM, commit: HEAD }],
        evidenceData: {
          [SCENARIOS_DATA_URL]: comparison,
          [RED_GREEN_ITEM.files.data]: redGreenProof,
        },
      });
    };
    assert.match(
      readOnlyProof(buildWithVerdict(VERDICTS.proven)).shownBy,
      /scenario comparison, and green at head/,
    );
    assert.equal(
      readOnlyProof(buildWithVerdict(VERDICTS.failsAtHead)).shownBy,
      null,
    );
  });

  it('is planned when the same scenario passed once and once ended as ptah does not know', () => {
    const { item, comparison } = buildScenarioCapture();
    comparison.items[0].scenarios.push({
      scenario: SCENARIO,
      outcome: 'undecided',
    });
    const storyboard = buildWithScenario({ capture: { item, comparison } });
    assert.equal(readOnlyProof(storyboard).shownBy, null);
  });

  it('says where the comparison is, since the page has no part for it', () => {
    const storyboard = buildWithScenario({ capture: buildScenarioCapture() });
    assert.equal(
      storyboard.leftOut.find((item) => item.id === SCENARIO_ITEM_ID).reason,
      'captured, but the page has no part for this kind; its comment is on the PR',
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
    changedFile = 'tools/agent-update.sh',
  } = {}) {
    const plan = buildPlanProvenBy(proof);
    plan.evidence.push(...planItems);
    return buildStoryboard({
      ...buildInputs({ plan }),
      evidence: evidence ?? [{ ...TERMINAL_ITEM, commit }],
      evidenceData: {
        [TERMINAL_ITEM.files.data]: { ...TERMINAL_SESSION, exitCode },
      },
      changedFilesSinceCapture: { [OLD_COMMIT]: [changedFile] },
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

  describe('by a command that plays a scenario', () => {
    const PLAYED_COMMAND = `${SCENARIO_COMMAND} ${SCENARIO}`;

    function readProofBeside({ exitCode = 0, body = describeBody() } = {}) {
      const plan = buildPlanProvenBy(PLAYED_COMMAND);
      plan.evidence.push(TERMINAL_PLAN_ITEM);
      const inputs = buildInputs({ plan, project: SCENARIO_PROJECT });
      return readOnlyProof(
        buildStoryboard({
          ...inputs,
          pullRequest: { ...inputs.pullRequest, body },
          evidence: [{ ...TERMINAL_ITEM, commit: HEAD }],
          evidenceData: {
            [TERMINAL_ITEM.files.data]: {
              ...TERMINAL_SESSION,
              commandLine: PLAYED_COMMAND,
              exitCode,
            },
          },
        }),
      );
    }

    it('is proven by the recording alone', () => {
      assert.match(readProofBeside().shownBy, /^exited 0 at head/);
      assert.match(readProofBeside({ exitCode: 1 }).failedBy, /^exited 1/);
    });

    it('is not proven beside a run of it that did not pass', () => {
      for (const result of ['failed.** Stuck.', 'pending.**']) {
        const body = describeBody(`**Scenario run of ${SCENARIO}: ${result}`);
        assert.equal(readProofBeside({ body }).shownBy, null, result);
      }
    });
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

  it('is stale as a proof once a spec changes, and is to be captured again', () => {
    const buildAfterChange = (changedFile, proof) =>
      buildWithRecording({ commit: OLD_COMMIT, changedFile, proof });
    const afterSpec = buildAfterChange('tools/agent-update.test.mjs');
    assert.equal(readOnlyProof(afterSpec).shownBy, null);
    assert.deepEqual(
      afterSpec.stale.map(({ id }) => id),
      [TERMINAL_PLAN_ITEM.id],
    );
    const afterDocs = buildAfterChange('docs/agent.md');
    assert.notEqual(readOnlyProof(afterDocs).shownBy, null);
    const asPicture = buildAfterChange(
      'tools/agent-update.test.mjs',
      'apps/api/src/x.spec.ts',
    );
    assert.deepEqual(asPicture.stale, []);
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

describe('a proof that names more than the PR shows passing', () => {
  const [{ spec: GREEN_SPEC }] = RED_GREEN_PROOF.items[0].specs;
  const PLAYED = `${SCENARIO_COMMAND} ${SCENARIO}`;
  const FAILING_SCENARIO = 'blackout';
  const RECORDING = TERMINAL_PLAN_ITEM.id;
  const BODY = `## Verified locally

- **Bench run on mistral: passed.** Every line held.
- **Bench run on breeze: failed.** The third line stayed on.
- **Bench run on harbor:** pending.
`;

  function buildWithEverything(proof, body = BODY) {
    const { item, comparison } = buildScenarioCapture();
    comparison.items[0].scenarios.push({
      scenario: FAILING_SCENARIO,
      outcome: SCENARIO_OUTCOMES.failsAtHead,
    });
    const plan = buildPlanProvenBy(proof);
    plan.evidence.push(TERMINAL_PLAN_ITEM);
    const inputs = buildInputs({
      plan,
      project: { ...SCENARIO_PROJECT, hosts: ['summit'] },
    });
    return buildStoryboard({
      ...inputs,
      pullRequest: { ...inputs.pullRequest, body },
      evidence: [
        item,
        { ...TERMINAL_ITEM, commit: HEAD },
        { ...RED_GREEN_ITEM, commit: HEAD },
      ],
      evidenceData: {
        [SCENARIOS_DATA_URL]: comparison,
        [TERMINAL_ITEM.files.data]: { ...TERMINAL_SESSION, exitCode: 0 },
        [RED_GREEN_ITEM.files.data]: RED_GREEN_PROOF,
      },
    });
  }

  for (const proof of [
    PLAYED,
    `${PLAYED}.`,
    `${PLAYED}: nothing is sent on the branch`,
    `${PLAYED} and ${RECORDING}`,
    `${PLAYED} on mistral`.replace(' on', ', on'),
    `${PLAYED} and ${GREEN_SPEC}`,
    RECORDING,
    `the ${RECORDING} recording`,
    `the update check (${RECORDING})`,
    `the update check (${RECORDING}): it says which version it runs`,
    GREEN_SPEC,
    'mistral',
    'on mistral.',
    'mistral bench run',
    'Bench run on mistral',
    'the bench-updates run on mistral',
    'hardware bench on mistral',
    "mistral outage run: the agent's uptime spans the outage",
    'Bench run on mistral: the plan, the purge, the blank check, and a second run on the blank box',
    'Bench run on mistral: the cut-off holds',
  ]) {
    it(`is proven when all of it passed: ${proof}`, () => {
      const storyboard = buildWithEverything(proof);
      assert.notEqual(readOnlyProof(storyboard).shownBy, null);
      assert.deepEqual(storyboard.unprovenProofs, []);
    });
  }

  for (const proof of [
    'Bench run on mistral: the lines hold, there and on breeze',
    'Bench run on mistral, as on Breeze',
    'bench run on mistral and breeze',
    'the runs on mistral before breeze',
    `${PLAYED}: nothing is sent, and ${FAILING_SCENARIO}`,
    `${PLAYED}: nothing is sent, in ${FAILING_SCENARIO} too`,
    `the update check on breeze (${RECORDING})`,
    `${RECORDING}: the update, with ${FAILING_SCENARIO} played`,
    `the update check, on breeze (${RECORDING})`,
  ]) {
    it(`has failed when any of it failed: ${proof}`, () => {
      const storyboard = buildWithEverything(proof);
      assert.ok(readOnlyProof(storyboard).failedBy);
      assert.deepEqual(storyboard.unprovenProofs, []);
    });
  }

  for (const [proof, reason] of [
    [`${PLAYED} and ${OTHER_SCENARIO}`, /"cold-start" is not a run/],
    [`${PLAYED} and apps/api/src/x.spec.ts`, /"apps\/api\/src\/x\.spec\.ts"/],
    [`${PLAYED} and a bench run on valley`, /"a bench run on valley"/],
    [`${PLAYED}, valley`, /"valley" is not a run/],
    [`${PLAYED}.slow`, /scenario pump-will-not-start\.slow has no current/],
    [`${PLAYED} on the old firmware`, /is not a run/],
    [`${PLAYED}: nothing is sent, and ${OTHER_SCENARIO}`, /"cold-start" after/],
    [`${PLAYED}: nothing sent, nor in the cold-start scenario`, /"scenario"/],
    [
      `${PLAYED}: nothing is sent, and apps/api/x.spec.ts`,
      /x\.spec\.ts" after/,
    ],
    [`${PLAYED}: nothing is sent, nor in the bench run`, /"bench" after/],
    [`${PLAYED}: nothing is sent, nor on harbor`, /host harbor has no current/],
    [`${PLAYED}: nothing is sent, nor on summit`, /host summit/],
    [`${RECORDING}: the update, and apps/api/x.spec.ts`, /x\.spec\.ts" after/],
    [`${RECORDING} and apps/api/x.spec.ts`, /"apps\/api\/x\.spec\.ts" is not/],
    [`apps/api/x.spec.ts (${RECORDING})`, /is not a run/],
    [`apps/api/x.spec.ts and the update check (${RECORDING})`, /is not a run/],
    [`${RECORDING}: the update, and host-five`, /"host-five" after/],
    [`the update check on harbor (${RECORDING})`, /host harbor/],
    ['runs on mistral and valley', /"valley" is not a run/],
    ['mistral, valley', /"valley" is not a run/],
    ['the bench run on mistral and one on valley', /"one on valley"/],
    ['bench run on mistral and summit', /host summit/],
    [
      'bench run on mistral: each line fell, and host-five',
      /"host-five" after/,
    ],
    ['bench run on mistral and apps/api/src/x.spec.ts', /is not a run/],
    ['Bench run on mistral: 5 of 5 tests', /"tests" after the colon/],
    ['the cold-start scenario run on mistral', /is not a run/],
    [`${GREEN_SPEC}: what it checks`, /nothing but its path/],
    [`${GREEN_SPEC} and ${GREEN_SPEC}`, /nothing but its path/],
    [`${GREEN_SPEC.split('/').at(-1)}`, /is not a run/],
  ]) {
    it(`stays planned, saying why, when part of it is not shown: ${proof}`, () => {
      const storyboard = buildWithEverything(proof);
      assert.deepEqual(readOnlyProof(storyboard), {
        proof,
        shownBy: null,
        failedBy: null,
      });
      const [unproven] = storyboard.unprovenProofs;
      assert.equal(unproven.proof, proof);
      assert.match(unproven.problems.join('; '), reason);
    });
  }

  it('says nothing about a proof the PR has no evidence for', () => {
    const storyboard = buildWithEverything('apps/api/src/x.spec.ts');
    assert.equal(readOnlyProof(storyboard).shownBy, null);
    assert.deepEqual(storyboard.unprovenProofs, []);
  });

  for (const line of [
    '```one line```\n\n- **Bench run on mistral: failed.** Stuck.',
    '~~~\ncode\n~~~\n- **Bench run on mistral: failed.** Stuck.',
    '> **Bench run on mistral: failed.** Stuck.',
    '- __Bench run on mistral: failed.__ Stuck.',
    '- **mistral bench: failed.** Stuck.',
    '- **Hardware bench, mistral: failed.** Stuck.',
    '- The rest:\n  - **Bench run on mistral: failed.** Stuck.',
    '1. **Bench run on mistral: failed.** Stuck.',
    '- <!-- a note --> **Bench run on mistral: failed.** Stuck.',
  ]) {
    it(`is not proven beside a failed run told so: ${JSON.stringify(line)}`, () => {
      const storyboard = buildWithEverything(
        'Bench run on mistral',
        `## Verified locally\n\n- **Bench run on mistral: passed.** Held.\n\n${line}\n`,
      );
      assert.equal(readOnlyProof(storyboard).shownBy, null);
      assert.equal(storyboard.uncountedRuns.length, 1);
    });
  }

  it('does not read an ordinary word after "on" as a host', () => {
    for (const [proof, bullet] of [
      [
        `${PLAYED}: this holds on both boards`,
        '**Bench run on this machine (simulated board).** Held.',
      ],
      [
        `${PLAYED}: the pump stays off on 2 boards`,
        '**Bench run on 2 boards.** Held.',
      ],
      [
        `${PLAYED}: the lights-on refusal holds`,
        '**Bench check of the refusal.** Held.',
      ],
    ]) {
      const storyboard = buildWithEverything(
        proof,
        `## Verified locally\n\n- ${bullet}\n`,
      );
      assert.notEqual(readOnlyProof(storyboard).shownBy, null, proof);
      assert.deepEqual(storyboard.uncountedRuns, [], bullet);
    }
  });

  const UNCLOSED_BLOCKS = [
    '```',
    '~~~',
    '<pre>',
    '<!--',
    '<details>',
    '```\na log line\n```bash',
  ];

  for (const opening of UNCLOSED_BLOCKS) {
    const buildBelow = (proof, passedAbove, line) =>
      buildWithEverything(
        proof,
        `## Verified locally\n\n${passedAbove}\n\n${opening}\na log line\n${line}\n`,
      );
    const BENCH_PASSED = '- **Bench run on mistral: passed.** Held.';
    const named = JSON.stringify(opening);

    it(`has failed by a run told below ${named}, never closed`, () => {
      for (const marker of ['- ', '  - ', '1. ', '']) {
        const failedBench = buildBelow(
          'Bench run on mistral',
          BENCH_PASSED,
          `${marker}**Bench run on mistral: failed.** Stuck.`,
        );
        assert.ok(readOnlyProof(failedBench).failedBy, marker);
        assert.equal(failedBench.uncountedRuns.length, 1);
        const failedScenario = buildBelow(
          PLAYED,
          BENCH_PASSED,
          `${marker}**Scenario run of ${SCENARIO}: failed.** Stuck.`,
        );
        assert.ok(readOnlyProof(failedScenario).failedBy, marker);
      }
    });

    it(`hears a host only reported below ${named}, never closed`, () => {
      const storyboard = buildBelow(
        'Bench run on mistral: the lines hold, there and on valley',
        BENCH_PASSED,
        '- **Bench run on valley: failed.** Stuck.',
      );
      assert.ok(readOnlyProof(storyboard).failedBy);
    });

    it(`is not proven by a pass told below ${named}, never closed`, () => {
      const storyboard = buildBelow('Bench run on mistral', '', BENCH_PASSED);
      assert.equal(readOnlyProof(storyboard).shownBy, null);
      assert.equal(storyboard.uncountedRuns.length, 1);
      assert.equal(storyboard.unprovenProofs.length, 1);
    });

    it(`is proven by a pass above ${named}, never closed`, () => {
      const storyboard = buildBelow('Bench run on mistral', BENCH_PASSED, '');
      assert.notEqual(readOnlyProof(storyboard).shownBy, null);
    });
  }

  it('still counts a pass whose details are nested or on the next line', () => {
    for (const bullet of [
      '- **Bench run on mistral: passed.**\n  - Each line fell.',
      '- **Bench run on mistral: passed.**\n\n  Each line fell.',
    ]) {
      const body = `## Verified locally\n\n${bullet}\n`;
      const storyboard = buildWithEverything('Bench run on mistral', body);
      assert.notEqual(readOnlyProof(storyboard).shownBy, null, bullet);
    }
  });
});
