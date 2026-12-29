// Reads which lines of a GitHub description a reader sees as text, by CommonMark's rules for code, lists and HTML blocks.

const LINE = /[^\n]*(?:\n|$)/g;
const LINE_BREAK = /\r?\n$/;
const INDENTED_CODE_SPACES = 4;
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])( {1,4})(?=\S)/;
// A backtick fence's opening line holds no other backtick, or the line is inline code.
const FENCE_OPENING = /^(?:(`{3,})[^`]*|(~{3,}).*)$/;
const INLINE_CODE = /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g;
const QUOTED = /^ {0,3}>/;
const RAW_HTML_OPENING = /^<(pre|script|style|textarea)\b/i;
const COMMENT_OPENING = '<!--';
const COMMENT_CLOSING = '-->';
const DETAILS_TAG = /<(\/?)details\b[^>]*>/gi;

export const LINE_KINDS = { text: 'text', hidden: 'hidden' };

// Each line has its kind, whether a collapsed block holds it, and its text with inline code blanked out.
export function readLines(markdown) {
  const state = {
    listOffsets: [],
    openBlock: null,
    detailsStarts: [],
    isAfterBlank: true,
    isAfterIndentedCode: false,
  };
  const lines = splitLines(markdown).map((line) => readLine(line, state));
  return { lines, unclosedFrom: findUnclosedStart(state) };
}

function splitLines(markdown) {
  return [...markdown.matchAll(LINE)]
    .filter(([raw]) => raw !== '')
    .map(({ 0: raw, index }) => ({
      start: index,
      end: index + raw.length,
      text: raw.replace(LINE_BREAK, ''),
    }));
}

function findUnclosedStart({ openBlock, detailsStarts }) {
  const starts = [
    ...(openBlock ? [openBlock.start] : []),
    ...detailsStarts.slice(0, 1),
  ];
  return starts.length > 0 ? Math.min(...starts) : null;
}

function readLine(line, state) {
  if (state.openBlock && !isLeftByShorterIndent(line, state)) {
    if (state.openBlock.isClosedBy(line.text)) state.openBlock = null;
    return describeLine(line, LINE_KINDS.hidden, state);
  }
  state.openBlock = null;
  const isBlank = line.text.trim() === '';
  const content = isBlank ? '' : enterLists(line.text, state);
  const kind = readKind(line, content, isBlank, state);
  state.isAfterBlank = isBlank;
  return describeLine(line, kind, state, content);
}

// A block opened inside a list item ends with the item, even with no closing line.
function isLeftByShorterIndent(line, { openBlock }) {
  return line.text.trim() !== '' && countIndent(line.text) < openBlock.offset;
}

function enterLists(text, state) {
  const indent = countIndent(text);
  while (state.listOffsets.length > 0 && indent < state.listOffsets.at(-1)) {
    state.listOffsets.pop();
  }
  let offset = state.listOffsets.at(-1) ?? 0;
  let content = text.slice(offset);
  for (;;) {
    const spaces = countIndent(content);
    const marker = LIST_MARKER.exec(content.slice(spaces));
    if (!marker || spaces >= INDENTED_CODE_SPACES) return content;
    offset += spaces + marker[0].length;
    state.listOffsets.push(offset);
    content = content.slice(spaces + marker[0].length);
  }
}

function countIndent(text) {
  return /^ */.exec(text)[0].length;
}

function readKind(line, content, isBlank, state) {
  const isIndentedCode =
    !isBlank &&
    (countIndent(content) >= INDENTED_CODE_SPACES ||
      /^ {0,3}\t/.test(content)) &&
    (state.isAfterBlank || state.isAfterIndentedCode);
  state.isAfterIndentedCode =
    isIndentedCode || (isBlank && state.isAfterIndentedCode);
  if (isIndentedCode || QUOTED.test(content)) return LINE_KINDS.hidden;
  const openedBlock = findOpenedBlock(content.trimStart());
  if (!openedBlock) return LINE_KINDS.text;
  if (!openedBlock.isClosedBy(content.trimStart(), true)) {
    state.openBlock = {
      ...openedBlock,
      start: line.start,
      offset: state.listOffsets.at(-1) ?? 0,
    };
  }
  return openedBlock.kind;
}

function findOpenedBlock(content) {
  const fence = FENCE_OPENING.exec(content);
  if (fence) return describeFence(fence[1] ?? fence[2]);
  const rawHtml = RAW_HTML_OPENING.exec(content);
  if (rawHtml) return describeEndingWith(`</${rawHtml[1].toLowerCase()}>`);
  if (content.startsWith(COMMENT_OPENING)) {
    return {
      ...describeEndingWith(COMMENT_CLOSING),
      kind: LINE_KINDS.text,
    };
  }
  return null;
}

function describeFence(fence) {
  const closing = new RegExp(`^ *${fence[0]}{${fence.length},}[ \\t]*$`);
  return {
    kind: LINE_KINDS.hidden,
    isClosedBy: (text, isOpeningLine = false) =>
      !isOpeningLine && closing.test(text),
  };
}

function describeEndingWith(closing) {
  return {
    kind: LINE_KINDS.hidden,
    isClosedBy: (text) => text.toLowerCase().includes(closing),
  };
}

function describeLine(line, kind, state, content = '') {
  const visibleText =
    kind === LINE_KINDS.text ? line.text.replace(INLINE_CODE, blankOut) : '';
  const isCollapsed = state.detailsStarts.length > 0;
  for (const [, closing] of visibleText.matchAll(DETAILS_TAG)) {
    if (closing) state.detailsStarts.pop();
    else state.detailsStarts.push(line.start);
  }
  return {
    ...line,
    kind,
    isCollapsed: isCollapsed || state.detailsStarts.length > 0,
    isInList: state.listOffsets.length > 0 && content !== '',
    visibleText,
  };
}

function blankOut(code) {
  return ' '.repeat(code.length);
}
