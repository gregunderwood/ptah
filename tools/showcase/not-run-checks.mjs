// Reads whether a Verified locally bullet says its check was not run, so a deck never shows it as verified or as proof.

import { limitWords, toPlainText } from './markdown-text.mjs';

const DESCRIPTION_WORDS_AT_MOST = 30;
const BOLD_MARK = /\*\*/g;

const NOT = `(?:not|never)`;
const FAILED_TO = `(?:(?:was|were|has|have|had|could|did) ${NOT}|(?:was|were|has|have|had|could|did)n['’]t)`;
const DELAYING_WORDS = '(?: (?:yet|been|be|actually|locally|here))*';
const CHECKED =
  '(?:\\w+-)?(?:run|ran|test(?:ed)?|check(?:ed)?|verif(?:y|ied|iable)|tr(?:y|ied)|exercised?|measured?|played?|done)\\b';
// "Not run twice" is what a check proved, not a check that did not run.
const NOT_REPEATED = '(?! (?:twice|again|more than)\\b)';
const NOT_CHECKED = `${NOT}${DELAYING_WORDS} ${CHECKED}${NOT_REPEATED}`;
const FAILED_TO_CHECK = `${FAILED_TO}${DELAYING_WORDS} ${CHECKED}${NOT_REPEATED}`;

const CODE_SPAN = '`[^`]+`';
const CHECK_NOUN =
  '(?:checks?|tests?|specs?|suites?|comparisons?|scenarios?|gate|lint(?:er)?|typecheck|build|sandbox|walkthrough|shellcheck|cypress|playwright|vitest)';
const NAMED_CHECK = `(?:the )?(?:${CODE_SPAN}|(?:(?!an? )[\\w-]+ ){0,3}${CHECK_NOUN}\\b)`;
const NAMED_CHECKS = `${NAMED_CHECK}(?:(?:, and|,| and) ${NAMED_CHECK})*(?: itself)?`;
const ASIDE = '(?:, which [^,]*,)?';
const ENDS_THERE =
  '(?: (?:here|locally|yet|at all|on this machine))*(?=\\s*(?:[.,:;(–—-]|$)|\\s+(?:since|because)\\b)';
const SHORT_LEAD = '[^:.]{1,80}:';

const OPENS_AS_NOT_RUN = new RegExp(
  `^(?:${[
    NOT_CHECKED,
    `(?:untested|unverified|skipped)${ENDS_THERE}`,
    `(?:(?:I|we) )?${FAILED_TO_CHECK}`,
    `(?:nothing(?: here)?|no part of (?:it|this)) (?:was|has(?: been)?) ${CHECKED}${NOT_REPEATED}`,
    `${NAMED_CHECKS}${ASIDE} (?:${NOT_CHECKED}|${FAILED_TO_CHECK})${ENDS_THERE}`,
    `${SHORT_LEAD} (?:${NOT_CHECKED}|${FAILED_TO_CHECK})`,
  ].join('|')})`,
  'i',
);

const LEAVES_DOUBT = new RegExp(
  [
    `\\b${NOT_CHECKED}`,
    `\\b${FAILED_TO_CHECK}`,
    "\\b(?:cannot|can[’']t|could not|couldn[’']t|unable to) (?:be )?(?:run|test|check|verif|reach)",
    '\\b(?:untested|unverified|skipped|pending|postponed|unreachable|unavailable)\\b',
    '(?<!right |straight )\\baway\\b',
    '\\bfail(?:ed|s|ing|ure|ures)?\\b(?!-safe)',
    '\\bstill to (?:do|run|come)\\b',
  ].join('|'),
  'i',
);

// Narrow, since a check that ran must stay on its slide even when it mentions something that did not.
export function isNotRunCheck(bullet) {
  return OPENS_AS_NOT_RUN.test(bullet.replace(BOLD_MARK, '').trim());
}

// Strict, since a safety item is proven only by a run nothing casts doubt on.
export function isCompletedRun(bullet) {
  return !LEAVES_DOUBT.test(toPlainText(bullet));
}

export function describeCheckBriefly(bullet) {
  return limitWords(toPlainText(bullet), DESCRIPTION_WORDS_AT_MOST);
}
