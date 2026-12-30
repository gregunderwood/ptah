// What only a reviewer needs, and a lesson may never say: a number, commit or test that names the work instead of the feature.

const UNTEACHABLE_WORDS = [
  {
    pattern: /(?<![\w&])#\d+\b/g,
    describe: (found) => `names ${found}, an issue or pull request`,
  },
  {
    pattern: /\b(?:issue|ticket|PR|pull request)\s+(?:number\s+)?\d+\b/gi,
    describe: (found) => `names ${found}`,
  },
  {
    pattern: /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g,
    describe: (found) => `gives ${found}, a commit id`,
  },
  {
    pattern: /\b[\w./-]*\.(?:spec|test|cy)\.[cm]?[jt]sx?\b/g,
    describe: (found) => `names ${found}, a test`,
  },
];

export function findUnteachableWords(text) {
  return UNTEACHABLE_WORDS.flatMap(({ pattern, describe }) =>
    [...(text ?? '').matchAll(pattern)].map(([found]) => describe(found)),
  );
}
