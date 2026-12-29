// Reads a bench run's result from the one place it may stand, never from the words around it.

export const BENCH_RESULTS = { passed: 'passed', failed: 'failed' };

const HOST = '[A-Za-z0-9_-]+';
const BENCH_RUN = new RegExp(`^\\**Bench\\s+run\\s+on\\s+\`?(${HOST})`, 'i');
const STATED_RESULT = new RegExp(
  `^\\*\\*Bench run on ${HOST}: (${Object.values(BENCH_RESULTS).join('|')})\\.\\*\\*(?:\\s+(\\S)|$)`,
);

// Null for a bullet about anything else; a run whose result is null neither proves nor blocks.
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

// One failed run on a host the proof names outweighs every run that passed.
export function findProvingHost(benchRuns, proof) {
  const runsNamed = benchRuns.filter(({ host }) => namesHost(proof, host));
  const endedAs = (result) => runsNamed.find((run) => run.result === result);
  if (endedAs(BENCH_RESULTS.failed)) return null;
  return endedAs(BENCH_RESULTS.passed)?.host ?? null;
}
