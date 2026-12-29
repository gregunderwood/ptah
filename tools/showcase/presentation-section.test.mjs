import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPresentationSection } from './present.mjs';
import {
  DamagedSectionError,
  PLACEMENTS,
  SECTION_END,
  dropPresentationSection,
  placePresentationSection,
  wrapInMarkers,
} from './presentation-section.mjs';

const DECK = 'https://media.example/pr/notes/7/deck/index.html';
const DECK_OF_ANOTHER = 'https://media.example/pr/notes/62/deck/index.html';
const SECTION = buildSection('aaaaaaa');
const NEWER_SECTION = buildSection('bbbbbbb');
const MARKED = wrapInMarkers(SECTION);
const SECTION_START = MARKED.split('\n')[0];
const OPENING = 'Closes #1.\n\nThe notes could not be read.\n\n';
const CHANGES =
  '## What changed\n\n- **A list.**  \n\n\n## After merge\n\n- Go.';
const HAND_WRITTEN = `## Presentation\n\n**[Open the presentation](${DECK})**: 19 slides, built at \`ccccccc\`, the current head.`;

function buildSection(head) {
  return renderPresentationSection(
    {
      scenes: [{}, {}],
      head,
      builtAt: '2026-12-02T08:00:00Z',
      stale: [{ id: 'notes-page', commit: 'ddddddd' }],
      leftOut: [
        { id: 'notes-tour', reason: 'planned, but nothing captured it' },
      ],
    },
    DECK,
  );
}

function place(description, section = SECTION) {
  return placePresentationSection(description, section, DECK);
}

function assertAddedBefore(before, after) {
  assert.deepEqual(place(before + after), {
    description: `${before}${MARKED}\n\n${after}`,
    placement: PLACEMENTS.added,
    removedText: '',
  });
}

describe('a first Presentation section', () => {
  it('goes after the opening text and before What changed', () => {
    assertAddedBefore(OPENING, CHANGES);
  });

  it('goes right before What changed even when another heading comes first', () => {
    assertAddedBefore(`${OPENING}## Background\n\nLong ago.\n\n`, CHANGES);
  });

  it('goes before the first heading when nothing is headed What changed', () => {
    assertAddedBefore(
      OPENING,
      '### Notes\n\nSome.\n\n## What changed since round 1\n\nMore.\n',
    );
  });

  it('goes at the end when there is no heading, and alone in an empty description', () => {
    assert.equal(place('Just this.').description, `Just this.\n\n${MARKED}`);
    assert.equal(place('Just this.\n').description, `Just this.\n\n${MARKED}`);
    assert.equal(place('').description, MARKED);
    assert.equal(place(null).description, MARKED);
  });

  it('is set apart from text that touches the heading', () => {
    assert.equal(
      place('Why.\n## What changed\n').description,
      `Why.\n\n${MARKED}\n\n## What changed\n`,
    );
  });

  for (const [where, hidden] of [
    ['fenced code', '```markdown\n## What changed\n## Presentation\n```\n\n'],
    ['a longer fence', '~~~~\n~~~\n## What changed\n~~~~\n\n'],
    ['fenced code in a list', '- One:\n\n  ```\n  ## What changed\n  ```\n\n'],
    ['indented code', 'So:\n\n    ## What changed\n\n'],
    ['a comment', '<!-- Template:\n## What changed\n## Presentation\n-->\n\n'],
    ['a pre block', '<pre>\n## What changed\n</pre>\n\n'],
    ['a quote', '> ## What changed\n\n'],
    [
      'a collapsed block',
      '<details><summary>Before</summary>\n\n## What changed\n\nOld.\n\n</details>\n\n',
    ],
    ['markers in code', `\`\`\`\n${MARKED}\n\`\`\`\n\n`],
    [
      'markers in inline code',
      `Between \`${SECTION_START}\` and \`${SECTION_END}\`, after \`<!--\`.\n\n`,
    ],
  ]) {
    it(`takes nothing in ${where} for the page's own`, () => {
      assertAddedBefore(OPENING + hidden, CHANGES);
    });
  }

  it('reads code fences as GitHub does', () => {
    assertAddedBefore(`${OPENING}\`\`\`one-line\`\`\`\n\n`, CHANGES);
    assertAddedBefore('- One:\n\n  ```\n  code\n\nDone.\n\n', CHANGES);
  });

  it('goes above a block that nobody closed, which would hide it', () => {
    for (const unclosed of [
      '```\ncode\n',
      '<!-- never closed\n',
      '<details>\n\nMore.\n',
    ]) {
      assertAddedBefore(OPENING, unclosed);
    }
  });

  it('keeps Windows line endings throughout', () => {
    const toWindows = (text) => text.replaceAll('\n', '\r\n');
    const first = place(toWindows(OPENING + CHANGES));
    assert.equal(
      first.description,
      toWindows(`${OPENING}${MARKED}\n\n${CHANGES}`),
    );
    assert.equal(place(first.description).description, first.description);
  });
});

describe('a section ptah wrote', () => {
  it('is replaced alone, wherever it was moved and whatever was edited around it', () => {
    const surround = (marked) =>
      `Edited since.   \n\n## What changed\n\n- New.\n\n${marked}\ntouching text $& $1\n`;
    assert.deepEqual(place(surround(MARKED), NEWER_SECTION), {
      description: surround(wrapInMarkers(NEWER_SECTION)),
      placement: PLACEMENTS.updated,
      removedText: '',
    });
  });

  it('is replaced however the release that wrote it worded it', () => {
    const olderWording =
      '## Presentation\n\nThe deck: [watch it](https://elsewhere.example).\n\n### Notes\n\n- One.';
    assert.equal(
      place(`${OPENING}${wrapInMarkers(olderWording)}\n\n${CHANGES}`)
        .description,
      `${OPENING}${MARKED}\n\n${CHANGES}`,
    );
  });

  it('is replaced when only space at line ends or around it has changed', () => {
    for (const spacedOut of [
      SECTION.replaceAll('\n', '  \n'),
      `\n\n${SECTION}\n \t\n`,
      `${SECTION}   `,
      `\r\n${SECTION.replaceAll('\n', ' \r\n')}\r\n`,
    ]) {
      const { description, placement } = place(
        `${SECTION_START}\n${spacedOut}\n${SECTION_END}\n\nText.  \n`,
      );
      assert.equal(placement, PLACEMENTS.updated);
      assert.equal(
        description.replaceAll('\r\n', '\n'),
        `${MARKED}\n\nText.  \n`,
      );
    }
  });

  for (const [damage, description, problem] of [
    [
      'the first of two lost its end marker',
      `${SECTION_START}\n${SECTION}\n\n${CHANGES}\n\n${MARKED}\n`,
      /line 1 and line \d+/,
    ],
    [
      'a start marker is left alone',
      `${SECTION_START}\n\nText.\n\n${CHANGES}`,
      /:end --> on none/,
    ],
    [
      'an end marker is left alone',
      `${SECTION}\n${SECTION_END}\n\n${CHANGES}`,
      /:start … --> is on none/,
    ],
    ['it is there twice', `${MARKED}\n\n${CHANGES}\n\n${MARKED}`, /damaged/],
    [
      'the markers are swapped',
      `${SECTION_END}\n${SECTION}\n${SECTION_START}`,
      /in that order/,
    ],
    [
      'the start marker has no checksum',
      `<!-- showcase-presentation:start -->\n${SECTION}\n${SECTION_END}`,
      /somebody has edited it/,
    ],
    [
      'a marker shares its line',
      `Why. ${MARKED}\n\n${CHANGES}`,
      /line of its own/,
    ],
    [
      'somebody wrote a paragraph inside it',
      `${SECTION_START}\n${SECTION}\n\nWatch slide 3.\n${SECTION_END}\n\n${CHANGES}`,
      /lines 1 to \d+ is not what ptah wrote/,
    ],
    [
      'somebody added to a line of it',
      `${SECTION_START}\n${SECTION} Watch slide 3.\n${SECTION_END}\n\n${CHANGES}`,
      /somebody has edited it/,
    ],
    [
      'a word of it was indented',
      `${SECTION_START}\n    ${SECTION}\n${SECTION_END}\n\n${CHANGES}`,
      /somebody has edited it/,
    ],
    [
      'it holds another heading',
      `${SECTION_START}\n${SECTION}\n\n${CHANGES}\n${SECTION_END}`,
      /somebody has edited it/,
    ],
  ]) {
    it(`is refused, with what to repair, when ${damage}`, () => {
      assert.throws(
        () => place(description),
        (error) =>
          error instanceof DamagedSectionError && problem.test(error.message),
      );
    });
  }
});

describe('a Presentation section with no markers', () => {
  it('is replaced when it links to this PR’s own deck', () => {
    assert.deepEqual(place(`${OPENING}${HAND_WRITTEN}\n\n${CHANGES}`), {
      description: `${OPENING}${MARKED}\n\n${CHANGES}`,
      placement: PLACEMENTS.replacedHandWritten,
      removedText: HAND_WRITTEN.replace('\n\n', '\n'),
    });
  });

  it('leaves what else somebody wrote in it below the new one', () => {
    const intro = 'Recorded on Monday.\n\n';
    const outro = 'Watch slide 3.\n\n### Notes\n\n- One.';
    const written = HAND_WRITTEN.replace('\n\n', `\n\n${intro}`);
    assert.equal(
      place(`${OPENING}${written}\n\n${outro}\n\n${CHANGES}`).description,
      `${OPENING}${MARKED}\n\n${intro}${outro}\n\n${CHANGES}`,
    );
  });

  it('is left alone when it is about something else', () => {
    for (const other of [
      '## Presentation\n\nThe slides now render in a portal.\n\n',
      '## Presentation\n\n[The talk](https://elsewhere.example/7/deck/index.html).\n\n',
      `## Presentation\n\nThe deck was [here](${DECK}) before.\n\n`,
      `## Presentation\n\n[The deck of #62](${DECK_OF_ANOTHER}) shows what this builds on.\n\n`,
      '## Presentation layer\n\nIt moved.\n\n',
    ]) {
      assertAddedBefore(OPENING + other, CHANGES);
    }
  });
});

describe('a description read for its words', () => {
  it('leaves the section out, and is unchanged when there is none', () => {
    for (const section of [MARKED, HAND_WRITTEN]) {
      assert.equal(
        dropPresentationSection(`${section}\n\n${CHANGES}`).trim(),
        CHANGES,
      );
    }
    assert.equal(dropPresentationSection(CHANGES), CHANGES);
    assert.equal(dropPresentationSection(undefined), '');
  });
});

describe('any description, however damaged', () => {
  const DESCRIPTIONS = 4000;
  const PIECES = [
    MARKED,
    SECTION,
    SECTION_END,
    `${SECTION_START}\n${SECTION}`,
    `${SECTION}\n${SECTION_END}`,
    `${SECTION_START}\n${SECTION}\n\nSomebody’s note.\n${SECTION_END}`,
    `Text ${SECTION_START} in a line`,
    HAND_WRITTEN,
    `${HAND_WRITTEN}\n\nSomebody’s note.`,
    '## Presentation\n\nAbout something else.',
    '## What changed\n\n- **A list.**',
    '## Verified locally\n\n- It ran.',
    'A paragraph.',
    '```one-line```',
    '```\n## What changed\n```',
    '```\nnever closed',
    '~~~',
    '- An item:\n\n  ```\n  code',
    '1. One\n   - Two\n\n         code',
    '    ## What changed',
    '<!-- hidden\n## What changed\n-->',
    '<!-- never closed',
    '-->',
    '<details><summary>More</summary>\n\n## What changed\n\n</details>',
    '<details>',
    '</details>',
    `> ${SECTION_START}`,
    `\`${SECTION_START}\``,
    '`',
    '',
  ];
  const SEPARATORS = ['\n\n', '\n\n', '\n', '\r\n\r\n', '\n   \n'];
  const LINES_PTAH_MAY_REPLACE = new Set(
    [MARKED, HAND_WRITTEN].flatMap((text) => text.split('\n')),
  );

  // A fixed sequence, so a failure is the same on every run.
  function createPicker(seed) {
    let state = seed;
    return (choices) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return choices[Math.floor((state / 2147483648) * choices.length)];
    };
  }

  function buildDescription(pick) {
    const pieceCount = pick([1, 2, 3, 4, 5, 6]);
    return Array.from(
      { length: pieceCount },
      () => pick(PIECES) + pick(SEPARATORS),
    ).join('');
  }

  function listLinesOfOthers(description) {
    return description
      .split(/\r?\n/)
      .filter(
        (line) => line.trim() !== '' && !LINES_PTAH_MAY_REPLACE.has(line),
      );
  }

  function toUnix(text) {
    return text.replaceAll('\r\n', '\n');
  }

  function placeUnlessDamaged(description, section) {
    try {
      return place(description, section);
    } catch (error) {
      assert.ok(error instanceof DamagedSectionError, error.stack);
      return null;
    }
  }

  it('keeps every line ptah did not write, and publishing again changes nothing', () => {
    const outcomes = new Set();
    for (let seed = 1; seed <= DESCRIPTIONS; seed += 1) {
      const description = buildDescription(createPicker(seed * 7919));
      const first = placeUnlessDamaged(description);
      outcomes.add(first?.placement ?? 'refused');
      if (first === null) continue;
      const inContext = JSON.stringify(description);
      assert.deepEqual(
        listLinesOfOthers(first.description),
        listLinesOfOthers(description),
        inContext,
      );
      assert.equal(
        place(first.description).description,
        first.description,
        inContext,
      );
      const newer = place(first.description, NEWER_SECTION);
      assert.equal(newer.placement, PLACEMENTS.updated, inContext);
      assert.equal(
        toUnix(newer.description).replace(wrapInMarkers(NEWER_SECTION), MARKED),
        toUnix(first.description),
        inContext,
      );
    }
    assert.deepEqual(
      outcomes,
      new Set(['refused', ...Object.values(PLACEMENTS)]),
    );
  });
});
