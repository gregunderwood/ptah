// What a button, link, field or command is called on the screen, and whether somebody named it.

const USED_BY_HAND = ['press', 'choose', 'typeText', 'runCommand'];
const ASIDE = /\s*\([^)]*\)\s*$/;
const LETTERS_AND_DIGITS = /[\p{L}\p{N}]+/gu;

// Runs inside the page. A name only a screen reader hears is left out, since a reader of the picture cannot know it.
export function readNameOnScreen(element) {
  const fieldSelector = 'input, select, textarea';
  const buttonSelector =
    'input[type=submit], input[type=button], input[type=reset]';
  const isSeen = (candidate) => candidate && candidate.offsetWidth > 1;
  const readBesideField = (label) =>
    [...label.childNodes]
      .filter(
        (node) =>
          !node.matches?.(fieldSelector) &&
          !node.querySelector?.(fieldSelector),
      )
      .map((node) => node.innerText ?? node.textContent)
      .join(' ');
  const describedBy = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((elementId) => document.getElementById(elementId));
  const candidates = [
    element.matches(buttonSelector) ? element.value : '',
    ...[...(element.labels ?? [])].filter(isSeen).map(readBesideField),
    ...describedBy.filter(isSeen).map((label) => label.innerText),
    element.matches(fieldSelector) ? '' : element.innerText,
    element.placeholder ?? '',
  ];
  const rows = candidates.flatMap((text) => (text ?? '').split('\n'));
  return rows.map((row) => row.trim()).find((row) => row !== '') ?? '';
}

export function listControlsUsed(actions) {
  return actions
    .filter(({ verb }) => USED_BY_HAND.includes(verb))
    .map(({ verb, name, command }) => ({ verb, name: name ?? command ?? '' }));
}

// One control used twice running is named once by anybody telling the story.
export function listNamedControls(lines) {
  const names = lines
    .flatMap(({ uses }) => uses)
    .map(({ name }) => name.replace(ASIDE, ''))
    .filter((name) => listWords(name).length > 0);
  return names.filter((name, index) => name !== names[index - 1]);
}

// Finds the name as whole words, whatever its capitals and punctuation, and says where it ends.
export function findNameOf(name, text) {
  const wanted = listWords(name).map(({ word }) => word);
  const written = listWords(text);
  const position = written.findIndex((unused, start) =>
    wanted.every((word, offset) => written[start + offset]?.word === word),
  );
  if (wanted.length === 0 || position === -1) return null;
  return { end: written[position + wanted.length - 1].end };
}

function listWords(text) {
  return [...text.matchAll(LETTERS_AND_DIGITS)].map((match) => ({
    word: match[0].toLowerCase(),
    end: match.index + match[0].length,
  }));
}
