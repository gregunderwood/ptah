// Drops what opens a review answer before it says what was done: its outcome word, and where it was fixed.

import { readBoldLead } from './markdown-text.mjs';

const LEAD_SEPARATOR = String.raw`(?:[.:]|\s*[—–]|\s+-)`;
const UNSPECIFIC_REMARK =
  '(?:here|for now|as (?:suggested|asked|proposed|requested|the [\\w-]+ default)|both ways)';
const BARE_OUTCOME_LEAD = new RegExp(
  `^(\\*\\*)?(?:partly fixed|partially fixed|not fixed|fixed|left|declined|added|done|kept)(?:,? ${UNSPECIFIC_REMARK}(?=${LEAD_SEPARATOR}\\s+\\S))?${LEAD_SEPARATOR}\\1(?=\\s|$)\\s*`,
  'i',
);
const REMARK_AFTER_BOLD_LEAD = new RegExp(
  `^${UNSPECIFIC_REMARK}${LEAD_SEPARATOR}(?=\\s+\\S)\\s*`,
);
const FIXED_IN_WORDS =
  /^(?:[Pp]artly fixed|[Pp]artially fixed|[Ff]ixed|FIXED|[Aa]dded|[Dd]one),? /;
const AFTER_BOLD_LEAD = /^[\s:.,—-]+/;

const EXACT_REFERENCES = {
  codeSpan: /^`[^`]*`/,
  link: /^\[[^\]]+\]\(https?:\/\/[^)\s]+\)/,
  url: /^<?https?:\/\/[^\s<>]*[^\s<>.,:;)]>?/,
  issue: /^(?:(?:PR|[Pp]ull request|[Ii]ssue) #?|#)\d+/,
  commit: /^(?:[Cc]ommits? )?(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/,
  version: /^v?\d+(?:\.\d+)+/,
  file: /^(?:[A-Z][\w-]* ){0,3}[\w/-]+(?:\.[\w-]+)*\.[A-Za-z][\w-]+/,
  folder: /^[\w-]+(?:(?:\/[\w.-]*[\w-])+\/?|\/)/,
};
const NAMED_THING =
  /^the(?: (?!(?:and|by|so|to|with|because|since|now|as)\b)\w[\w-]*){1,3}/;
const ANY_REFERENCES = [...Object.values(EXACT_REFERENCES), NAMED_THING];
const REFERENCE_ASIDE = /^ \([^()]*\)/;
const LIST_SEPARATOR = /^(?:,\s*(?:and\s+)?|\s+and\s+)/;
const PURPOSE_ASIDE = '(?:, for (?:`[^`]*`|[^`.:]){1,80})?';
const PLACES = [
  {
    opening: /^in /,
    references: ANY_REFERENCES,
    ending: endPlaceWith(''),
  },
  {
    opening: /^(?:at|by) /,
    references: Object.values(EXACT_REFERENCES),
    ending: endPlaceWith(''),
  },
  {
    opening: /^\(/,
    references: Object.values(EXACT_REFERENCES),
    ending: endPlaceWith('\\)'),
  },
];

function endPlaceWith(closing) {
  return new RegExp(
    `^${closing}${PURPOSE_ASIDE}${LEAD_SEPARATOR}(?=\\s+\\S)\\s*`,
  );
}

// Many reasons open "Left the ..." or "Fixed in the module by ...", so in plain text only a bare "Left." or a "Fixed in <reference>:" with more after it counts as one.
export function dropAnswerLead(text) {
  const lead = readBoldLead(text);
  if (!lead) return dropPlainLead(text);
  const afterLead = text.slice(lead.length + 4).replace(AFTER_BOLD_LEAD, '');
  const reason = dropPlace(afterLead).replace(REMARK_AFTER_BOLD_LEAD, '');
  return dropPlainLead(reason) || reason;
}

function dropPlainLead(text) {
  const reason = text.replace(BARE_OUTCOME_LEAD, '');
  const fixedInWords = FIXED_IN_WORDS.exec(reason)?.[0];
  if (!fixedInWords) return reason;
  const place = reason.slice(fixedInWords.length);
  const afterPlace = dropPlace(place);
  return afterPlace === place ? reason : afterPlace;
}

// Read one reference at a time, never as one pattern, which tries every way to split a long list.
function dropPlace(text) {
  const place = PLACES.find(({ opening }) => opening.test(text));
  if (!place) return text;
  let afterPlace = text;
  let rest = text.replace(place.opening, '');
  for (;;) {
    const reference = findLongestReference(rest, place.references);
    if (reference === '') return afterPlace;
    rest = rest.slice(reference.length).replace(REFERENCE_ASIDE, '');
    if (place.ending.test(rest)) afterPlace = rest.replace(place.ending, '');
    const separator = LIST_SEPARATOR.exec(rest)?.[0];
    if (!separator) return afterPlace;
    rest = rest.slice(separator.length);
  }
}

function findLongestReference(text, references) {
  return references
    .map((reference) => reference.exec(text)?.[0] ?? '')
    .reduce((longest, found) =>
      found.length > longest.length ? found : longest,
    );
}
