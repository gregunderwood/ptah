// Reads whether a bench run's bullet says it ended well, since only such a run proves a safety item.

import { toPlainText } from './markdown-text.mjs';

// A word for a good ending counts only when nothing before it in its clause takes it back.
const TAKEN_BACK =
  "(?<!\\b(?:not|never|no|none|nothing|nobody|neither|hardly|barely|only|almost|nearly|partly|half|should|would|could|will|may|might|must|if|until|unless|whether|to be|\\w+n[’']t)\\b[^.;:,]{0,40})";
const GOOD_OUTCOME = new RegExp(
  `${TAKEN_BACK}\\b(?:${[
    'passed(?! (?:to|on|over|by)\\b)',
    'held(?! (?:the|a|an|no|back|up)\\b)',
    'worked(?! (?:on|out|around)\\b)',
    'succeeded',
    'completed',
    '(?:exit|exited|exits)(?: with)?(?: code)? 0\\b',
    '(?:exited|exits) cleanly',
    'health (?:(?:was|is|stayed|stays|answered|reads|read|of) )?ok',
    'healthy',
    '([1-9]\\d*) of \\1\\b',
    'as (?:it|they) should',
    'as (?:planned|expected|intended)',
  ].join('|')})`,
  'i',
);

const FAULT_FREE =
  '(?<!\\b(?:no|none|nothing|zero|0|without|never)(?: [\\w-]+)? )';
const NOT = "(?:not|never|\\w+n['’]t)";
const DOUBT = new RegExp(
  `(?:${[
    `\\b${NOT}(?: (?:yet|been|be|actually|locally|here))* (?:\\w+-)?(?:run|ran|test\\w*|check\\w*|verif\\w*|tr(?:y|ied)|exercised?|measured?|done|made|finish\\w*|complet\\w*|pass\\w*|hold|held|work\\w*|succeed\\w*|possible|reach\\w*|start\\w*)\\b`,
    '\\bnot yet\\b',
    "\\b(?:cannot|can['’]t|could not|couldn['’]t|unable to|not able to)\\b",
    '\\bno (?:\\w+ )?run\\b',
    '\\bnothing (?:here )?ran\\b',
    '\\b(?:will|would|should|to) be (?:run|tested|checked|verified|done)\\b',
    '\\b(?:untested|unverified|unfinished|incomplete|inconclusive|unclear|skipped|pending|postponed|deferred|delayed|planned for|awaiting|unreachable|unavailable|offline|interrupted|partial|partly)\\b',
    '\\b(?:cancell?ed|abandoned|aborted|gave up|timed out|crashed|hung|stuck|broke|broken|halfway|midway)\\b',
    '(?<!right |straight )\\baway\\b',
    `${FAULT_FREE}\\bfail(?:ed|s|ing|ure|ures)?\\b(?!-safe)`,
    '\\bstill to (?:do|run|come)\\b',
    '\\b(?:but|except|although|however)\\b',
    '\\b(\\d+) of (?!\\1\\b)\\d+\\b',
  ].join('|')})`,
  'i',
);

const WORDS_BEFORE = /(?:\S+\s+){0,3}\S*$/;
const WORDS_AFTER = /^\S*(?:\s+\S+){0,3}/;
const TRAILING_PUNCTUATION = /[.,;:]+$/;
const NO_OUTCOME =
  'it does not say how it ended, such as passed, held, worked, exited 0 or 5 of 5';

// Null once the run is proof; otherwise why it is not, in words for the person who wrote it.
export function findBenchRunProblem(bullet) {
  const text = toPlainText(bullet);
  const doubt = DOUBT.exec(text);
  if (doubt) return `it says "${quoteAround(text, doubt)}"`;
  return GOOD_OUTCOME.test(text) ? null : NO_OUTCOME;
}

function quoteAround(text, { index, 0: match }) {
  const before = WORDS_BEFORE.exec(text.slice(0, index))[0];
  const after = WORDS_AFTER.exec(text.slice(index + match.length))[0];
  return `${before}${match}${after}`.trim().replace(TRAILING_PUNCTUATION, '');
}
