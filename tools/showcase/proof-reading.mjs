// Judges a safety proof written as a sentence. It must be read whole, and everything it names that ptah knows of must have passed.

export const PROOF_NAME_KINDS = {
  host: 'host',
  scenario: 'scenario',
  recording: 'recording',
  spec: 'spec',
};

const EXPLAINED_PROOF = /^(.*?):\s+(.*)$/s;
const FULL_STOP = /\.$/;
const PART_SEPARATOR =
  /\s*[,;]\s*(?:(?:and|or|plus|then|with)\s+)?|\s+(?:and|or|plus|then|with|&|\+)\s+/;
const PART_IN_BRACKETS = /^(.*?)\s*\(([\w.-]+)\)$/s;
const BENCH_RUN_ON = /^(?:.* )?(?:bench|bench-runs?|runs?|tests?) (?:on|of) $/i;
const BENCH_RUN_AFTER = /^(?: .*)? (?:bench|bench-runs?|runs?|tests?)$/i;
const NO_WORDS_BEFORE = /^(?:(?:on|the|a) )?$/i;
const BENCH_WORDS = /\b(?:bench|runs?|tests?)\b/gi;
const NAMES_FILE =
  /[\w./-]*(?:\.(?:spec|test)\b|\.(?:[cm]?[jt]sx?|py|sh|toml|ya?ml)\b|\w\/[\w-]+[./]\w)[\w./-]*/;
const NAMES_CHECK =
  /\b(?:bench|specs?|tests?|suites?|comparisons?|gate|CI|e2e)\b|(?<!\b(?:the|this) )\b(?:scenarios?|recordings?)\b/i;
// "and host-five" names one more run, where "and the lines hold" goes on explaining this one.
const NAMES_ONE_MORE_RUN =
  /(?<=^|[,;]\s*|\b(?:and|or|plus|with|on)\s+)[A-Za-z]\w*(?:-\w+)+(?=\s*(?:$|[,;.)]))/;
// Words that follow "on" without naming a host, as in "on this machine" or "on 2 boxes".
export const NOT_A_HOST =
  '(?:the|an?|its?|this|that|these|those|both|each|every|all|\\d+)(?![\\w-])';
const PLACE_NAMED = new RegExp(
  `(?<=(?<![\\w-])on )(?!${NOT_A_HOST})[\\w-]+`,
  'gi',
);

// Each name has its kind, whether the PR holds any evidence for it, and shownBy or failedBy once it passed or failed.
// A recorded command shows itself what it plays, so only what the PR tells elsewhere can speak against it.
export function judgeProof(proof, { names, runCommand }) {
  const { plainProof, parts, explanation } = splitProof(proof);
  const wholeSpec = names.find(
    ({ kind, name }) => kind === PROOF_NAME_KINDS.spec && name === plainProof,
  );
  if (wholeSpec) return describeVerdict([wholeSpec], []);
  const recorded = names.filter(({ command }) => command === plainProof);
  const partsRead =
    recorded.length > 0
      ? recorded.map((name) => ({ name }))
      : parts.map((part) => readPart(part, names, runCommand));
  const hasMoreToRead = recorded.length === 0;
  const namesHeld = names.filter(
    ({ name, hasEvidence }) =>
      holdsName(plainProof, name) && (hasMoreToRead || hasEvidence),
  );
  const namesRead = partsRead.flatMap(({ name }) => name ?? []);
  return describeVerdict(
    [...new Set([...namesRead, ...namesHeld])],
    hasMoreToRead
      ? [
          ...partsRead.flatMap(({ problem }) => problem ?? []),
          ...listSpecProblems(namesRead, explanation),
          ...listExplanationProblems(explanation, namesHeld),
        ]
      : [],
  );
}

function splitProof(proof) {
  const plainProof = proof.replaceAll('`', '').trim();
  const [, named = plainProof, explanation = ''] =
    EXPLAINED_PROOF.exec(plainProof) ?? [];
  return {
    plainProof,
    parts: named
      .split(PART_SEPARATOR)
      .map((part) => part.replace(FULL_STOP, ''))
      .filter((part) => part !== ''),
    explanation,
  };
}

function describeVerdict(names, problems) {
  const hasEvidence = names.some((name) => name.hasEvidence);
  const failed = names.find(({ failedBy }) => failedBy);
  if (failed) {
    return {
      shownBy: null,
      failedBy: failed.failedBy,
      problems: [],
      hasEvidence,
    };
  }
  const allProblems = [
    ...problems,
    ...names.filter(({ shownBy }) => !shownBy).map(describeNotShown),
  ];
  const isProven = names.length > 0 && allProblems.length === 0;
  return {
    shownBy: isProven
      ? names.map(({ shownBy }) => shownBy).join(', and ')
      : null,
    failedBy: null,
    problems: allProblems,
    hasEvidence,
  };
}

function describeNotShown({ kind, name }) {
  return `the ${kind} ${name} has no current pass on the PR`;
}

function readPart(part, names, runCommand) {
  const isOfKind = (kind) => (name) => name.kind === kind;
  const scenario = readScenarioPlayed(part, runCommand);
  if (scenario) {
    const kind = PROOF_NAME_KINDS.scenario;
    const known = names.find(
      (name) => name.kind === kind && isSameName(name.name, scenario),
    );
    return { name: known ?? { kind, name: scenario } };
  }
  const recording = names
    .filter(isOfKind(PROOF_NAME_KINDS.recording))
    .find((candidate) => isRecordingNamed(part, candidate));
  if (recording) return { name: recording };
  const spec = names
    .filter(isOfKind(PROOF_NAME_KINDS.spec))
    .find(({ name }) => name === part);
  if (spec) return { name: spec };
  const host = names
    .filter(isOfKind(PROOF_NAME_KINDS.host))
    .find(({ name }) => isBenchRunNamed(part, name));
  if (host) return { name: host };
  return { problem: `"${part}" is not a run ptah can find on the PR` };
}

function readScenarioPlayed(part, runCommand) {
  if (!runCommand || !part.startsWith(`${runCommand} `)) return null;
  const scenario = part.slice(runCommand.length).trim();
  return /\s/.test(scenario) ? null : scenario;
}

function isRecordingNamed(part, { name, command }) {
  if ([name, `${name} recording`, `the ${name} recording`].includes(part)) {
    return true;
  }
  const [, description, id] = PART_IN_BRACKETS.exec(part) ?? [];
  if (id !== name) return false;
  const wordsOfItsOwn = description
    .split(/\s+/)
    .filter((word) => !command?.includes(word))
    .join(' ');
  return findMoreEvidence(wordsOfItsOwn) === null;
}

// Words that only describe the run, such as "the outage run on host-four", do not stop it from being read.
function isBenchRunNamed(part, host) {
  const [before, after, ...others] = part.split(buildNamePattern(host, 'gi'));
  if (after === undefined || others.length > 0) return false;
  const isRunOnHost =
    after === '' && (NO_WORDS_BEFORE.test(before) || BENCH_RUN_ON.test(before));
  const isRunAfterHost =
    NO_WORDS_BEFORE.test(before) && BENCH_RUN_AFTER.test(after);
  const description = `${before}${after}`.replace(BENCH_WORDS, '');
  return (
    (isRunOnHost || isRunAfterHost) && findMoreEvidence(description) === null
  );
}

// A spec proves an item alone, by its exact path, or beside a scenario or a recording.
function listSpecProblems(namesRead, explanation) {
  const specs = namesRead.filter(({ kind }) => kind === PROOF_NAME_KINDS.spec);
  const isBesideRun = namesRead.some(({ kind }) =>
    [PROOF_NAME_KINDS.scenario, PROOF_NAME_KINDS.recording].includes(kind),
  );
  if (specs.length === 0 || (isBesideRun && explanation === '')) return [];
  return [
    'a spec counts only as a proof of its own, with nothing but its path',
  ];
}

function listExplanationProblems(explanation, namesHeld) {
  const unknownText = namesHeld.reduce(
    (text, { name }) => text.replace(buildNamePattern(name, 'gi'), 'it'),
    explanation,
  );
  const moreEvidence = findMoreEvidence(unknownText);
  return moreEvidence === null
    ? []
    : [`"${moreEvidence}" after the colon may name one more run`];
}

function findMoreEvidence(text) {
  for (const pattern of [NAMES_FILE, NAMES_CHECK, NAMES_ONE_MORE_RUN]) {
    const found = pattern.exec(text);
    if (found) return found[0];
  }
  return null;
}

export function listScenariosPlayed(proof, runCommand) {
  if (!runCommand) return [];
  return proof
    .replaceAll('`', '')
    .split(`${runCommand} `)
    .slice(1)
    .map((played) =>
      played
        .trim()
        .split(/[\s:,;]/)[0]
        .replace(FULL_STOP, ''),
    )
    .filter((scenario) => scenario !== '');
}

export function listPlacesNamed(proof) {
  return proof.replaceAll('`', '').match(PLACE_NAMED) ?? [];
}

export function holdsName(text, name) {
  return buildNamePattern(name, 'i').test(text);
}

function buildNamePattern(name, flags) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])${escapedName}(?![\\w-])`, flags);
}

export function isSameName(name, otherName) {
  return name.toLowerCase() === otherName.toLowerCase();
}
