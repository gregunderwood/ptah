// Reads a hand-made run's result from the one place it may stand, never from the words around it.

export const RUN_RESULTS = { passed: 'passed', failed: 'failed' };

const NAME = '[A-Za-z0-9_-]+';
const NAME_MARKS = '[*_`]*';

export const BENCH_RUN = createRunKind({
  lead: 'Bench run on',
  looseLead: 'Bench\\s+run\\s+on\\s+',
});
export const SCENARIO_RUN = createRunKind({
  lead: 'Scenario run of',
  looseLead: 'Scenario\\s+run(?:\\s+of)?[\\s:*]+',
});

function createRunKind({ lead, looseLead }) {
  return {
    lead,
    looseRun: new RegExp(`^\\**${looseLead}${NAME_MARKS}(${NAME})`, 'i'),
    statedRun: new RegExp(
      `^\\*\\*${lead} ${NAME}: (${Object.values(RUN_RESULTS).join('|')})\\.\\*\\*(?:\\s+(\\S)|$)`,
    ),
  };
}

// Null for a bullet about anything else; a run whose result is null stated none in its place.
export function readRun(runKind, bullet) {
  const run = runKind.looseRun.exec(bullet);
  if (!run) return null;
  return { runKind, name: run[1], result: readResult(runKind, bullet) };
}

function readResult({ statedRun }, bullet) {
  const [, result, whatWasSeen] = statedRun.exec(bullet) ?? [];
  const isBarePass = result === RUN_RESULTS.passed && !whatWasSeen;
  return isBarePass ? null : (result ?? null);
}

export function describeRunLead({ lead }, name, result) {
  return `**${lead} ${name}: ${result}.**`;
}

export function namesHost(proof, host) {
  return new RegExp(`(?<![\\w-])${host}(?![\\w-])`, 'i').test(proof);
}

export function hasFailed(run) {
  return run.result === RUN_RESULTS.failed;
}

// A run in any other form may be one that failed, so runs prove something only when every one is a stated pass.
export function haveAllPassed(runs) {
  return (
    runs.length > 0 && runs.every(({ result }) => result === RUN_RESULTS.passed)
  );
}
