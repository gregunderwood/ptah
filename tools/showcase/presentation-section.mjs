// The Presentation section of a PR's description. Publishing never removes text ptah did not write.

import { readLines } from './markdown-lines.mjs';

export const SECTION_START = '<!-- showcase-presentation:start -->';
export const SECTION_END = '<!-- showcase-presentation:end -->';
export const HOW_TO_WATCH =
  'Play all reads it aloud, the arrow keys or a swipe move between slides, and N shows the speaker notes.';
export const STALE_LEAD = 'Changed since capture and not recaptured:';
export const LEFT_OUT_LEAD = 'Not in the deck:';

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const PRESENTATION = 'presentation';
const WHAT_CHANGED = 'what changed';
const SECTION_LEVEL = 2;
const WINDOWS_LINE_BREAK = '\r\n';
const BLANK_LINE_AT_END = /(?:^|\n)[ \t]*\r?\n$/;
const LEADING_BLANK_LINES = /^(?:[ \t]*\r?\n)+/;
const DECK_LINK = /^(?:\*\*)?\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/;
const DECK_PAGE = /\/deck(?:-draft)?\/index\.html$/;

const ITEM = '`[^`\\n]+`';
const PARAGRAPHS_PTAH_WRITES = [
  /^## Presentation$/,
  new RegExp(
    `^\\*\\*\\[Open the presentation\\]\\(\\S+\\)\\*\\*: \\d+ slides, built at \`\\w+\` on [\\d-]+ at [\\d:]+ UTC\\. ${escapePattern(HOW_TO_WATCH)}$`,
  ),
  new RegExp(
    `^${escapePattern(STALE_LEAD)} ${ITEM} at ${ITEM}(?:, ${ITEM} at ${ITEM})*\\.$`,
  ),
  new RegExp(
    `^${escapePattern(LEFT_OUT_LEAD)} ${ITEM} \\([^()\\n]*\\)(?:, ${ITEM} \\([^()\\n]*\\))*\\.$`,
  ),
];

export const PLACEMENTS = {
  added: 'added',
  updated: 'updated',
  replacedHandWritten: 'put in place of the hand-written one',
};

export class DamagedSectionError extends Error {}

function escapePattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// deckFolderBase is the start of every deck's address in this project's media folder.
export function placePresentationSection(description, section, deckFolderBase) {
  const text = description ?? '';
  const page = readLines(text);
  const lineBreak = text.includes(WINDOWS_LINE_BREAK)
    ? WINDOWS_LINE_BREAK
    : '\n';
  const markedSection = [SECTION_START, section, SECTION_END]
    .join('\n')
    .replaceAll('\n', lineBreak);
  const ownRange = findOwnRange(text, page);
  const placed =
    (ownRange && replaceOwnSection(text, ownRange, markedSection)) ??
    replaceHandWritten(text, page, markedSection, lineBreak, deckFolderBase) ??
    addSection(text, page, markedSection, lineBreak);
  requireReadableNextTime(placed.description);
  return placed;
}

export function dropPresentationSection(description) {
  const text = description ?? '';
  const page = readLines(text);
  const { starts, ends } = findMarkers(page);
  const isWhole = starts.length === 1 && ends.length === 1;
  if (isWhole && starts[0].start < ends[0].start) {
    return text.slice(0, starts[0].start) + text.slice(ends[0].end);
  }
  const handWritten = findHandWritten(text, page, (url) => DECK_PAGE.test(url));
  return handWritten ? handWritten.before + handWritten.after : text;
}

function findMarkers({ lines }) {
  const holding = (marker) =>
    lines.filter((line) => line.visibleText.includes(marker));
  return { starts: holding(SECTION_START), ends: holding(SECTION_END) };
}

function findOwnRange(text, page) {
  const { starts, ends } = findMarkers(page);
  if (starts.length === 0 && ends.length === 0) return null;
  const problem = findMarkerProblem(page, starts, ends);
  if (problem) throw new DamagedSectionError(problem);
  const range = { start: starts[0].start, end: ends[0].end };
  const foreignText = findForeignText(text.slice(starts[0].end, ends[0].start));
  if (foreignText !== null) {
    throw new DamagedSectionError(
      `between its two marker comments is text ptah did not write: "${foreignText}". Move that text outside the markers, or delete it`,
    );
  }
  return range;
}

function findMarkerProblem({ lines }, starts, ends) {
  const lineNumber = (line) => lines.indexOf(line) + 1;
  const describeLines = (found) =>
    found.length === 0
      ? 'none'
      : `line ${found.map(lineNumber).join(' and line ')}`;
  const isOnePair = starts.length === 1 && ends.length === 1;
  const areAlone =
    starts.every((line) => line.text.trim() === SECTION_START) &&
    ends.every((line) => line.text.trim() === SECTION_END);
  if (isOnePair && areAlone && starts[0].start < ends[0].start) return null;
  return `its marker comments are damaged. ${SECTION_START} is on ${describeLines(starts)}, and ${SECTION_END} on ${describeLines(ends)}, where there must be one of each, in that order, each on a line of its own. Delete every one of them, and what is left of the old section`;
}

function findForeignText(content) {
  const paragraphs = content
    .trim()
    .split(/\r?\n[ \t]*\r?\n/)
    .map((paragraph) => paragraph.trim());
  if (paragraphs.length === 1 && paragraphs[0] === '') return null;
  const nextShapes = [...PARAGRAPHS_PTAH_WRITES];
  return (
    paragraphs.find((paragraph) => {
      while (nextShapes.length > 0) {
        if (nextShapes.shift().test(paragraph)) return false;
      }
      return true;
    }) ?? null
  );
}

function replaceOwnSection(text, range, markedSection) {
  const oldSection = text.slice(range.start, range.end);
  const [lineBreakAfter] = /(?:\r?\n)?$/.exec(oldSection);
  return {
    description:
      text.slice(0, range.start) +
      markedSection +
      lineBreakAfter +
      text.slice(range.end),
    placement: PLACEMENTS.updated,
    removedText: '',
  };
}

function replaceHandWritten(
  text,
  page,
  markedSection,
  lineBreak,
  deckFolderBase,
) {
  const handWritten = findHandWritten(
    text,
    page,
    (url) => url.startsWith(deckFolderBase) && DECK_PAGE.test(url),
  );
  if (!handWritten) return null;
  const { before, after, removedText } = handWritten;
  return {
    description: joinAround(before, markedSection, after, lineBreak),
    placement: PLACEMENTS.replacedHandWritten,
    removedText,
  };
}

// Only the heading and the line that opens with the deck's link go; anything else somebody wrote there stays below.
function findHandWritten(text, { lines }, isDeck) {
  for (const [position, line] of lines.entries()) {
    if (!isHeading(line, PRESENTATION)) continue;
    const rest = lines.slice(position + 1);
    const nextHeading = rest.findIndex(
      (other) => (readHeading(other)?.level ?? Infinity) <= SECTION_LEVEL,
    );
    const body = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
    const linkPosition = body.findIndex(
      (other, index) =>
        isDeck(DECK_LINK.exec(other.visibleText)?.[1] ?? '') &&
        !other.isCollapsed &&
        (body[index - 1]?.text.trim() ?? '') === '',
    );
    if (linkPosition === -1) continue;
    const deckLine = body[linkPosition];
    return {
      before: text.slice(0, line.start),
      after: [text.slice(line.end, deckLine.start), text.slice(deckLine.end)]
        .map((part) => part.replace(LEADING_BLANK_LINES, ''))
        .join(''),
      removedText: `${line.text}\n${deckLine.text}`,
    };
  }
  return null;
}

function readHeading(line) {
  const heading = HEADING.exec(line.visibleText);
  if (!heading || line.isInList) return null;
  return { level: heading[1].length, title: (heading[2] ?? '').trim() };
}

function isHeading(line, title) {
  const heading = readHeading(line);
  return (
    heading !== null &&
    !line.isCollapsed &&
    heading.level === SECTION_LEVEL &&
    heading.title.toLowerCase() === title
  );
}

function addSection(text, page, markedSection, lineBreak) {
  const position = findInsertionPoint(text, page);
  return {
    description: joinAround(
      text.slice(0, position),
      markedSection,
      text.slice(position),
      lineBreak,
    ),
    placement: PLACEMENTS.added,
    removedText: '',
  };
}

// A block nobody closed runs to the end, so anything placed after its start would be hidden in it.
function findInsertionPoint(text, { lines, unclosedFrom }) {
  const heading =
    lines.find((line) => isHeading(line, WHAT_CHANGED)) ??
    lines.find((line) => !line.isCollapsed && readHeading(line) !== null);
  return Math.min(heading?.start ?? text.length, unclosedFrom ?? text.length);
}

function joinAround(before, section, after, lineBreak) {
  return [
    before,
    describeGapAfter(before, lineBreak),
    section,
    after === '' ? '' : lineBreak.repeat(2),
    after,
  ].join('');
}

function describeGapAfter(before, lineBreak) {
  if (before === '' || BLANK_LINE_AT_END.test(before)) return '';
  return before.endsWith('\n') ? lineBreak : lineBreak.repeat(2);
}

function requireReadableNextTime(description) {
  const { starts, ends } = findMarkers(readLines(description));
  if (starts.length === 1 && ends.length === 1) return;
  throw new DamagedSectionError(
    'a code block, comment or collapsed block that is never closed would hide it. Close that block',
  );
}
