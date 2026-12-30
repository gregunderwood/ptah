// What a button, link, field or command is called on the screen, and whether somebody named it.

const USED_BY_HAND = ['press', 'choose', 'typeText', 'runCommand'];
const ASIDE = /\s*\([^)]*\)\s*$/;
const LETTERS_AND_DIGITS = /[\p{L}\p{N}]+/gu;
const UNNAMED_CONTROLS = {
  press: 'a button or link with no words',
  choose: 'a list with no words beside it',
  typeText: 'a field with no words beside it',
};
const PICTURE_WORDS = new Set(['icon', 'picture', 'image', 'symbol', 'logo']);
// Words of a label that would match an answer about anything.
const TELLS_LITTLE = new Set(
  'a an and at for from go in of on open or page press show the this to toggle with you your'.split(
    ' ',
  ),
);

// Runs inside the page, so every helper it needs is inside it. The label is what a screen reader hears, given only for a control with no words to see.
export function readControlOnScreen(element) {
  const FIELDS = 'input, select, textarea';
  const BUTTON_FIELDS =
    'input[type=submit], input[type=button], input[type=reset]';
  const SMALLEST_SEEN_PIXELS = 2;
  const PICTURE_WIDTH_SHARE = 0.55;
  const ICON_FONT = /^[^,]*\b(icons?|symbols?|glyphs?|glyphicons|awesome)\b/i;
  const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

  const collapse = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const splitCamelCase = (text) => text.replace(/([a-z])([A-Z])/g, '$1 $2');
  const hasWords = (text) => HAS_LETTER_OR_DIGIT.test(text);

  function listAncestors(node) {
    const ancestors = [];
    for (let ancestor = node.parentElement; ancestor;) {
      ancestors.push(ancestor);
      ancestor = ancestor.parentElement;
    }
    return ancestors;
  }

  function overlap(box, other) {
    return {
      left: Math.max(box.left, other.left),
      top: Math.max(box.top, other.top),
      right: Math.min(box.right, other.right),
      bottom: Math.min(box.bottom, other.bottom),
    };
  }

  function isLargeEnoughToSee({ left, top, right, bottom }) {
    return (
      right - left >= SMALLEST_SEEN_PIXELS &&
      bottom - top >= SMALLEST_SEEN_PIXELS
    );
  }

  function isCutToNothing({ clip, clipPath }) {
    const [top, right, bottom, left] = (clip.match(/-?[\d.]+/g) ?? []).map(
      Number,
    );
    const isClipEmpty =
      left !== undefined && !isLargeEnoughToSee({ left, top, right, bottom });
    const insetPercent = /^inset\(([\d.]+)%/.exec(clipPath)?.[1] ?? 0;
    return isClipEmpty || Number(insetPercent) >= 50;
  }

  function findSeenBox(textNode) {
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const wholePage = {
      left: -scrollX,
      top: -scrollY,
      right: Infinity,
      bottom: Infinity,
    };
    return listAncestors(textNode)
      .filter(
        (ancestor) =>
          ancestor !== document.body &&
          ancestor !== document.documentElement &&
          /hidden|clip/.test(getComputedStyle(ancestor).overflow),
      )
      .map((ancestor) => ancestor.getBoundingClientRect())
      .reduce(overlap, overlap(range.getBoundingClientRect(), wholePage));
  }

  function isSeen(textNode) {
    return (
      textNode.parentElement.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      }) &&
      !listAncestors(textNode).some((ancestor) =>
        isCutToNothing(getComputedStyle(ancestor)),
      ) &&
      isLargeEnoughToSee(findSeenBox(textNode))
    );
  }

  function measureWidth(pieces, { fontFamily, fontSize, fontWeight }) {
    const probe = document.createElement('span');
    Object.assign(probe.style, {
      ...{ fontFamily, fontSize, fontWeight },
      position: 'absolute',
      whiteSpace: 'pre',
    });
    for (const piece of pieces) {
      const box = document.createElement('span');
      box.style.display = 'inline-block';
      box.textContent = piece;
      probe.append(box);
    }
    document.body.append(probe);
    const { width } = probe.getBoundingClientRect();
    probe.remove();
    return width;
  }

  // An icon font turns a whole word, such as arrow_back, into one picture no wider than a letter or two.
  function isDrawnAsPicture(textNode) {
    const style = getComputedStyle(textNode.parentElement);
    const text = collapse(textNode.data);
    return (
      ICON_FONT.test(splitCamelCase(style.fontFamily)) ||
      measureWidth([text], style) <
        measureWidth([...text], style) * PICTURE_WIDTH_SHARE
    );
  }

  function findRowOf(textNode) {
    return listAncestors(textNode).find(
      (ancestor) =>
        !/^(inline|contents)$/.test(getComputedStyle(ancestor).display),
    );
  }

  function listTextNodes(container) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    return textNodes.filter(
      ({ parentElement }) => !parentElement.closest(`${FIELDS}, script, style`),
    );
  }

  function joinRows(textNodes) {
    const rows = [];
    for (const textNode of textNodes) {
      const row = findRowOf(textNode);
      if (rows.at(-1)?.row !== row) rows.push({ row, text: '' });
      const isAfterLineBreak = textNode.previousSibling?.nodeName === 'BR';
      rows.at(-1).text += `${isAfterLineBreak ? ' ' : ''}${textNode.data}`;
    }
    return rows.map(({ text }) => collapse(text));
  }

  // A picture's stand-in text is marked aria-hidden, so words without that mark are preferred.
  function listSeenRows(container) {
    const seen = listTextNodes(container).filter(
      (textNode) =>
        !hasWords(textNode.data) ||
        (isSeen(textNode) && !isDrawnAsPicture(textNode)),
    );
    const isMarkedHidden = ({ parentElement }) =>
      parentElement.closest('[aria-hidden="true"]') !== null;
    return [
      ...joinRows(seen.filter((textNode) => !isMarkedHidden(textNode))),
      ...joinRows(seen.filter(isMarkedHidden)),
    ];
  }

  function listWordsHeard() {
    const pictures = [...element.querySelectorAll('img[alt], [aria-label]')];
    return [
      element.getAttribute('aria-label'),
      ...describedBy.map((label) => label.textContent),
      listTextNodes(element)
        .filter(
          (textNode) =>
            !textNode.parentElement.closest('[aria-hidden="true"]') &&
            !isDrawnAsPicture(textNode),
        )
        .map(({ data }) => data)
        .join(' '),
      ...pictures.map(
        (picture) => picture.getAttribute('aria-label') ?? picture.alt,
      ),
      element.getAttribute('alt'),
      element.getAttribute('title'),
    ];
  }

  const findFirstWords = (texts) => texts.map(collapse).find(hasWords) ?? '';
  const describedBy = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((elementId) => document.getElementById(elementId))
    .filter(Boolean);
  const isField =
    element.matches(FIELDS) && !element.matches('input[type=image]');
  const name = findFirstWords([
    element.matches(BUTTON_FIELDS) ? element.value : '',
    ...[...(element.labels ?? [])].flatMap(listSeenRows),
    ...describedBy.flatMap(listSeenRows),
    ...(isField ? [] : listSeenRows(element)),
    element.placeholder,
  ]);
  const isPictureOnly = name === '' && !isField;
  return { name, label: isPictureOnly ? findFirstWords(listWordsHeard()) : '' };
}

export function listControlsUsed(actions) {
  return actions
    .filter(({ verb }) => USED_BY_HAND.includes(verb))
    .map(({ verb, name, label, command }) => ({
      verb,
      name: name ?? command ?? '',
      ...(label ? { label } : {}),
    }));
}

// One control used twice running is named once by anybody telling the story.
export function listNamedControls(lines) {
  const controls = lines
    .flatMap(({ uses }) => uses)
    .filter(isCheckable)
    .map(({ name, label = '' }) => ({ name: name.replace(ASIDE, ''), label }));
  return controls.filter(
    (control, index) =>
      describeControl(control) !== describeControl(controls[index - 1]),
  );
}

export function isCheckable({ name, label = '' }) {
  return listWords(name.replace(ASIDE, '') || label).length > 0;
}

export function describeControl(control) {
  if (!control) return '';
  return control.name || `the icon for “${control.label}”`;
}

// Everything the lesson uses, for a person to compare, with what no answer was checked for marked.
export function describeAllControls(lines) {
  const descriptions = lines
    .flatMap(({ uses }) => uses)
    .map((control) =>
      isCheckable(control)
        ? describeControl(listNamedControls([{ uses: [control] }])[0])
        : `${UNNAMED_CONTROLS[control.verb]} (not checked)`,
    );
  return descriptions.filter(
    (description, index) => description !== descriptions[index - 1],
  );
}

// Finds where the text names the control, whatever its capitals and punctuation, and says where that ends.
export function findNameOf({ name, label }, text) {
  return name ? findWords(name, text) : findIconOf(label, text);
}

function findWords(name, text) {
  const wanted = listWords(name).map(({ word }) => word);
  const written = listWords(text);
  const position = written.findIndex((unused, start) =>
    wanted.every((word, offset) => written[start + offset]?.word === word),
  );
  if (wanted.length === 0 || position === -1) return null;
  return { end: written[position + wanted.length - 1].end };
}

// Nobody can read an icon's label, so calling it an icon is enough, and so is a telling word of its label.
function findIconOf(label, text) {
  const labelWords = listWords(label).map(({ word }) => word);
  const tellingWords = labelWords.filter((word) => !TELLS_LITTLE.has(word));
  const written = listWords(text);
  const position = written.findIndex(
    ({ word }) => PICTURE_WORDS.has(word) || tellingWords.includes(word),
  );
  if (position === -1) return null;
  const isPartOfTheIcon = ({ word }) =>
    PICTURE_WORDS.has(word) || labelWords.includes(word);
  let last = position;
  while (written[last + 1] && isPartOfTheIcon(written[last + 1])) last += 1;
  return { end: written[last].end };
}

function listWords(text) {
  return [...text.matchAll(LETTERS_AND_DIGITS)].map((match) => ({
    word: match[0].toLowerCase(),
    end: match.index + match[0].length,
  }));
}
