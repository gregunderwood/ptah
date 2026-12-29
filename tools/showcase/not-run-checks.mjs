// Reads whether a Verified locally bullet says its check was not run, so a deck never shows it as verified.

import {
  dropBoldLead,
  limitWords,
  readBoldLead,
  splitSentences,
  toPlainText,
} from './markdown-text.mjs';

const DESCRIPTION_WORDS_AT_MOST = 30;
const CHECK_VERB =
  '(?:run|ran|tested|checked|verified|tried|exercised|measured|played)';
const DELAYING_WORDS = '(?: (?:yet|been|be|actually|locally|here))*';
// Past tense only, since "does not run twice" is what a check proved.
const WAS_NOT_RUN = `(?:was|were|has|have|had|could|did)(?: not| never|n['’]t)${DELAYING_WORDS} ${CHECK_VERB}\\b`;
const OPENS_AS_NOT_RUN = `(?:not|never)${DELAYING_WORDS} ${CHECK_VERB}\\b|(?:untested|unverified|skipped)\\b`;
const NOTHING_RAN = `(?:no|none|nothing)\\b[^.,:;]*\\b(?:was|were|has|have)(?: been)? ${CHECK_VERB}\\b`;
const NOT_RUN_SENTENCE = new RegExp(
  `^(?:${OPENS_AS_NOT_RUN}|${NOTHING_RAN})|\\b${WAS_NOT_RUN}`,
  'i',
);
// A lead can name only the check, with the words after it saying it was not run.
const NOT_RUN_AFTER_LEAD = new RegExp(
  `^[^A-Za-z0-9]*(?:which [^,]*, )?(?:${OPENS_AS_NOT_RUN}|${WAS_NOT_RUN})`,
  'i',
);

export function isNotRunCheck(bullet) {
  const lead = readBoldLead(bullet);
  if (!lead) {
    return NOT_RUN_SENTENCE.test(splitSentences(toPlainText(bullet))[0] ?? '');
  }
  return (
    NOT_RUN_SENTENCE.test(toPlainText(lead)) ||
    NOT_RUN_AFTER_LEAD.test(toPlainText(dropBoldLead(bullet)))
  );
}

export function describeNotRunCheck(bullet) {
  return limitWords(toPlainText(bullet), DESCRIPTION_WORDS_AT_MOST);
}
