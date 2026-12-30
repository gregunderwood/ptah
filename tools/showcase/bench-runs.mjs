// Reads a bench run's result from the one place it may stand, never from the words around it.

export const BENCH_RESULTS = { passed: 'passed', failed: 'failed' };

const HOST = '[A-Za-z0-9_-]+';
const BENCH_RUN = new RegExp(
  `^\\**Bench\\s+run\\s+on\\s+[*_\`]*(${HOST})`,
  'i',
);
const STATED_RESULT = new RegExp(
  `^\\*\\*Bench run on ${HOST}: (${Object.values(BENCH_RESULTS).join('|')})\\.\\*\\*(?:\\s+(\\S)|$)`,
);

// Null for a bullet about anything else; a run whose result is null stated none in its place.
export function readBenchRun(bullet) {
  const benchRun = BENCH_RUN.exec(bullet);
  if (!benchRun) return null;
  return { host: benchRun[1], result: readResult(bullet) };
}

function readResult(bullet) {
  const [, result, whatWasSeen] = STATED_RESULT.exec(bullet) ?? [];
  const isBarePass = result === BENCH_RESULTS.passed && !whatWasSeen;
  return isBarePass ? null : (result ?? null);
}

export function describeBenchLead(host, result) {
  return `**Bench run on ${host}: ${result}.**`;
}

export function namesHost(proof, host) {
  return new RegExp(`(?<![\\w-])${host}(?![\\w-])`, 'i').test(proof);
}

// A run in any other form may be one that failed, so every run on the hosts a proof names must be a stated pass.
export function findProvingHost(benchRuns, proof) {
  const runsNamed = benchRuns.filter(({ host }) => namesHost(proof, host));
  const haveAllPassed = runsNamed.every(
    ({ result }) => result === BENCH_RESULTS.passed,
  );
  return haveAllPassed ? (runsNamed[0]?.host ?? null) : null;
}
