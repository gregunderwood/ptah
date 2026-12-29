// The Presentation section of a PR's description: where it goes, and how a rerun replaces it and nothing else.

export const SECTION_START = '<!-- showcase-presentation:start -->';
export const SECTION_END = '<!-- showcase-presentation:end -->';

const CODE =
  /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*\r?$|$(?![\s\S]))|`[^`\n]+`/gm;
const CODE_OR_COMMENT = new RegExp(`${CODE.source}|<!--[\\s\\S]*?-->`, 'gm');
const PRESENTATION_HEADING = /^## +Presentation[ \t]*\r?$/im;
const WHAT_CHANGED_HEADING = /^## +What changed[ \t]*\r?$/im;
const ANY_HEADING = /^#{1,6} +\S/m;
const SAME_OR_HIGHER_HEADING = /^#{1,2} +\S/m;
const NOT_A_LINE_BREAK = /[^\r\n]/g;
const BLANK_LINE_AT_END = /\n[ \t]*\r?\n$/;
const WINDOWS_LINE_BREAK = '\r\n';

export const PLACEMENTS = {
  added: 'added',
  updated: 'updated',
  replacedHandWritten: 'put in place of the hand-written one',
};

export function placePresentationSection(description, section) {
  const text = description ?? '';
  const lineBreak = findLineBreak(text);
  const markedSection = [SECTION_START, section, SECTION_END]
    .join('\n')
    .replaceAll('\n', lineBreak);
  const markedRange = findMarkedRange(text);
  if (markedRange) {
    return {
      description: replaceRange(text, markedRange, markedSection),
      placement: PLACEMENTS.updated,
    };
  }
  const handWrittenRange = findHandWrittenRange(text);
  if (handWrittenRange) {
    return {
      description: replaceRange(text, handWrittenRange, markedSection),
      placement: PLACEMENTS.replacedHandWritten,
    };
  }
  return {
    description: insertAt(
      text,
      findInsertionPoint(text),
      markedSection,
      lineBreak,
    ),
    placement: PLACEMENTS.added,
  };
}

export function dropPresentationSection(description) {
  const text = description ?? '';
  const range = findMarkedRange(text) ?? findHandWrittenRange(text);
  return range ? replaceRange(text, range, '') : text;
}

function findLineBreak(text) {
  return text.includes(WINDOWS_LINE_BREAK) ? WINDOWS_LINE_BREAK : '\n';
}

// Markers quoted as code are an example, not the section.
function findMarkedRange(text) {
  const visibleText = hide(text, CODE);
  const start = visibleText.indexOf(SECTION_START);
  if (start === -1) return null;
  const end = visibleText.indexOf(SECTION_END, start);
  return end === -1 ? null : { start, end: end + SECTION_END.length };
}

// Covers a section somebody wrote, and one of ours that lost a marker to an edit.
function findHandWrittenRange(text) {
  const visibleText = hide(text, CODE_OR_COMMENT);
  const heading = PRESENTATION_HEADING.exec(visibleText);
  if (!heading) return null;
  const headingEnd = heading.index + heading[0].length;
  const nextHeading = visibleText
    .slice(headingEnd)
    .search(SAME_OR_HIGHER_HEADING);
  const sectionEnd =
    nextHeading === -1 ? text.length : headingEnd + nextHeading;
  return {
    start: includeStrayStartMarker(text, heading.index),
    end: text.slice(0, sectionEnd).trimEnd().length,
  };
}

function includeStrayStartMarker(text, headingStart) {
  const textBefore = text.slice(0, headingStart).trimEnd();
  return textBefore.endsWith(SECTION_START)
    ? textBefore.length - SECTION_START.length
    : headingStart;
}

function findInsertionPoint(text) {
  const visibleText = hide(text, CODE_OR_COMMENT);
  const heading =
    WHAT_CHANGED_HEADING.exec(visibleText) ?? ANY_HEADING.exec(visibleText);
  return heading ? heading.index : text.length;
}

// Hidden text keeps its length, so a position found in what is left is a position in the description.
function hide(text, hiddenParts) {
  return text.replace(hiddenParts, (hiddenPart) =>
    hiddenPart.replace(NOT_A_LINE_BREAK, ' '),
  );
}

function replaceRange(text, { start, end }, replacement) {
  return text.slice(0, start) + replacement + text.slice(end);
}

function insertAt(text, position, section, lineBreak) {
  const textBefore = text.slice(0, position);
  const textAfter = text.slice(position);
  return [
    textBefore,
    describeGapAfter(textBefore, lineBreak),
    section,
    textAfter === '' ? '' : lineBreak.repeat(2),
    textAfter,
  ].join('');
}

function describeGapAfter(textBefore, lineBreak) {
  if (textBefore === '' || BLANK_LINE_AT_END.test(textBefore)) return '';
  return textBefore.endsWith('\n') ? lineBreak : lineBreak.repeat(2);
}
