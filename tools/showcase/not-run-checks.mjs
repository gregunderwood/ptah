// Reads whether a Verified locally bullet says its check was not run, so a deck never shows it as verified.

import { splitSentences } from './markdown-text.mjs';

export const CHECK_READINGS = {
  made: 'made',
  notMade: 'not-made',
  unclear: 'unclear',
};

const BOLD_MARK = /\*\*/g;
const CODE_SPAN = /`[^`]+`/g;
const CODE_STAND_IN = '`code`';

const DELAYING_WORDS = '(?: (?:yet|been|be|actually|locally|here))*';
const PAST_NOT = `(?:(?:was|were|has|have|had|could|did) (?:not|never)|(?:was|were|has|have|had|could|did)n['’]t)`;
const CANNOT = `(?:cannot|can not|can['’]t)`;
const UNABLE = `(?:(?:(?:was|were|am|are) )?(?:unable|not able))`;
// "Not run twice" is what a check proved, not a check that was not made.
const NOT_REPEATED = '(?! (?:twice|again|more than)\\b)';
const LOOKED_AT =
  '(?:(?:\\w+-)?(?:test(?:ed)?|check(?:ed)?|verif(?:y|ied|iable)|tr(?:y|ied)|exercised?|measured?)\\b|(?:opened|viewed|seen)(?= (?:in|on)\\b))';
const RAN = '(?:run|ran|done|played?)\\b';
const MADE = `(?:${LOOKED_AT}|${RAN})${NOT_REPEATED}`;
const NOT_MADE = `(?:not|never)${DELAYING_WORDS} ${MADE}`;
const WAS_NOT_MADE = `(?:${PAST_NOT}${DELAYING_WORDS} ${MADE}|${CANNOT}(?: be)? ${MADE}|${UNABLE} to (?:be )?${MADE})`;

const CHECK_NOUN =
  '(?:checks?|tests?|specs?|suites?|comparisons?|scenarios?|gate|lint(?:er)?|typecheck|build|sandbox|walkthrough|shellcheck|cypress|playwright|vitest)';
const SPECIFIC = '(?!(?:an?|any|every|each) )';
const PLACE = '(?: (?:on|of|for|in|against|with|from|at) [^,.;:]{1,50}?)?';
const NAMED_CHECK = `(?:the )?(?:${CODE_STAND_IN}|${SPECIFIC}(?:[\\w-]+ ){0,3}${CHECK_NOUN}\\b)`;
const NAMED_CHECKS = `${NAMED_CHECK}(?:(?:, and|,| and) ${NAMED_CHECK})*(?: itself)?${PLACE}(?:, which [^,]*,)?`;
const PLAIN_SUBJECT = `${SPECIFIC}(?:(?!(?:that|which|whose|and|but|when|if) )[\\w\`’'/-]+ ){0,7}?[\\w\`’'/-]+`;
const ENDS_THERE = `(?: (?:here|locally|yet|at all|by hand))*${PLACE}(?=\\s*(?:[.,:;(–—-]|$)|\\s+(?:since|because)\\b)`;
const REAL_PLACE =
  '(?:here|locally|(?:on|in|against) (?:(?:the|any|a|an) )?(?:real|live|actual|hardware|phone|browser|box|device)\\b)';

const OPENS_AS_NOT_MADE = opensWith([
  NOT_MADE,
  `(?:untested|unverified|skipped)${ENDS_THERE}`,
  `(?:(?:I|we) )?${WAS_NOT_MADE}`,
  `(?:nothing(?: here)?|no part of (?:it|this)) (?:was|has(?: been)?) ${MADE}`,
  `nothing(?: here)? ran ${REAL_PLACE}`,
]);
const NAMES_CHECK_NOT_MADE = opensWith([
  `${NAMED_CHECKS} (?:${NOT_MADE}|${WAS_NOT_MADE})${ENDS_THERE}`,
  `${PLAIN_SUBJECT} ${PAST_NOT}${DELAYING_WORDS} ${LOOKED_AT}${NOT_REPEATED}${ENDS_THERE}`,
  `[^:.]{1,80}: (?:${NOT_MADE}|${WAS_NOT_MADE})`,
]);
// These describe what the product did, so a sentence with one may report a check that passed.
const PRODUCT_BEHAVIOUR =
  /\b(?:cancell?ed|stale|expired|duplicate|disabled|refused|second|draft|dropped|unsigned|passwords?|tokens?|signatures?|certificates?|credentials?|permissions?)\b/i;
const MADE_AFTER_ALL =
  /\b(?:now|since then|later|afterwards)\b[^.]{0,60}\b(?:ran|run|pass(?:ed|es)?|checked|tested|verified)\b/i;
const MENTIONS_NOT_MADE = new RegExp(
  `\\b(?:${NOT_MADE}|${WAS_NOT_MADE}|(?:is|are)(?: not|n['’]t)${DELAYING_WORDS} ${MADE}|nothing(?: here)? ran\\b|no \\w+ (?:was|were) (?:made|run)\\b|not yet\\b)`,
  'i',
);

function opensWith(patterns) {
  return new RegExp(`^(?:${patterns.join('|')})`, 'i');
}

export function readCheck(bullet) {
  const text = bullet
    .replace(BOLD_MARK, '')
    .replace(CODE_SPAN, CODE_STAND_IN)
    .trim();
  const [firstSentence = '', ...rest] = splitSentences(text);
  if (saysNotMade(firstSentence)) {
    return MADE_AFTER_ALL.test(rest.join(' '))
      ? CHECK_READINGS.unclear
      : CHECK_READINGS.notMade;
  }
  return MENTIONS_NOT_MADE.test(firstSentence)
    ? CHECK_READINGS.unclear
    : CHECK_READINGS.made;
}

function saysNotMade(sentence) {
  return (
    OPENS_AS_NOT_MADE.test(sentence) ||
    (NAMES_CHECK_NOT_MADE.test(sentence) && !PRODUCT_BEHAVIOUR.test(sentence))
  );
}
