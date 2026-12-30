// Splits a safety proof into everything it names, so that a part no evidence answers is never dropped.

const EXPLAINED_PROOF = /^(.*?):\s+(.*)$/s;
const PART_SEPARATOR =
  /\s*[,;]\s*(?:(?:and|or|plus|then|with)\s+)?|\s+(?:and|or|plus|then|with|&|\+)\s+/;
const PART_IN_BRACKETS = /^(.*?)\s*\(([\w.-]+)\)$/s;
const RUN_NAME = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
const BENCH_WORDS = /^(?:an?|the|both|bench|bench-runs?|runs?|tests?|on|of)$/i;
const NAMES_FILE =
  /\.(?:spec|test)\b|\.(?:[cm]?[jt]sx?|py|sh|toml|ya?ml)\b|\w\/[\w-]+[./]\w/;
const NAMES_CHECK =
  /\b(?:bench|specs?|tests?|suites?|comparisons?|gate|CI|e2e)\b|(?<!\b(?:the|this) )\b(?:scenarios?|recordings?)\b/i;
// "and host-five" names one more run, where "and the lines hold" goes on explaining this one.
const NAMES_ONE_MORE_RUN =
  /(?:^|[,;]\s*|\b(?:and|or|plus|with|on)\s+)[A-Za-z]\w*(?:-\w+)+(?=\s*(?:$|[,;.)]))/;

export function splitProof(proof) {
  const plainProof = proof.replaceAll('`', '').trim();
  const [, named = plainProof, explanation = ''] =
    EXPLAINED_PROOF.exec(plainProof) ?? [];
  return {
    plainProof,
    parts: named.split(PART_SEPARATOR).filter((part) => part !== ''),
    explanation,
  };
}

export function readScenarioNamed(part, runCommand) {
  if (!runCommand || !part.startsWith(`${runCommand} `)) return null;
  const scenario = part.slice(runCommand.length).trim();
  return RUN_NAME.test(scenario) ? scenario : null;
}

export function readHostNamed(part) {
  const names = part.split(/\s+/).filter((word) => !BENCH_WORDS.test(word));
  return names.length === 1 && RUN_NAME.test(names[0]) ? names[0] : null;
}

export function readItemInBrackets(part) {
  const [, description, id] = PART_IN_BRACKETS.exec(part) ?? [];
  return id ? { description, id } : null;
}

export function namesMoreEvidence(text, otherNames = []) {
  return (
    [NAMES_FILE, NAMES_CHECK, NAMES_ONE_MORE_RUN].some((pattern) =>
      pattern.test(text),
    ) || otherNames.some((name) => holdsName(text, name))
  );
}

export function dropWordsOf(text, commandLine) {
  return text
    .split(/\s+/)
    .filter((word) => !commandLine.includes(word))
    .join(' ');
}

export function holdsName(text, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])${escapedName}(?![\\w-])`, 'i').test(text);
}
