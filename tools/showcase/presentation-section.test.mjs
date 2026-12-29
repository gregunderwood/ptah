import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLACEMENTS,
  SECTION_END,
  SECTION_START,
  dropPresentationSection,
  placePresentationSection,
} from './presentation-section.mjs';

const SECTION = '## Presentation\n\n**[Open it](https://media.example/deck)**';
const MARKED = `${SECTION_START}\n${SECTION}\n${SECTION_END}`;
const OPENING = 'Closes #1.\n\nThe notes could not be read.\n\n';
const CHANGES =
  '## What changed\n\n- **A list.**  \n\n\n## After merge\n\n- Go.';

function place(description, section = SECTION) {
  return placePresentationSection(description, section);
}

describe('a first Presentation section', () => {
  it('goes after the opening text and before What changed', () => {
    assert.deepEqual(place(OPENING + CHANGES), {
      description: `${OPENING}${MARKED}\n\n${CHANGES}`,
      placement: PLACEMENTS.added,
    });
  });

  it('goes right before What changed even when another heading comes first', () => {
    const start = `${OPENING}## Background\n\nLong ago.\n\n`;
    assert.equal(
      place(start + CHANGES).description,
      `${start}${MARKED}\n\n${CHANGES}`,
    );
  });

  it('goes before the first heading when nothing is headed What changed', () => {
    const rest =
      '### Notes\n\nSome.\n\n## What changed since round 1\n\nMore.\n';
    assert.equal(
      place(OPENING + rest).description,
      `${OPENING}${MARKED}\n\n${rest}`,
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

  it('takes no heading from code or a hidden comment', () => {
    for (const hidden of [
      '```markdown\n## What changed\n## Presentation\n```\n\n',
      '- An example:\n\n  ~~~~\n~~~\n## What changed\n  ~~~~\n\n',
      '<!-- Template:\n## What changed\n## Presentation\n-->\n\n',
      `Written between \`${SECTION_START}\` and \`${SECTION_END}\`, after \`<!--\`.\n\n`,
      `\`\`\`\n${MARKED}\n\`\`\`\n\n`,
    ]) {
      assert.deepEqual(
        place(hidden + CHANGES),
        {
          description: `${hidden}${MARKED}\n\n${CHANGES}`,
          placement: PLACEMENTS.added,
        },
        hidden,
      );
    }
  });

  it('keeps Windows line endings throughout', () => {
    const toWindows = (text) => text.replaceAll('\n', '\r\n');
    const first = place(toWindows(OPENING + CHANGES));
    assert.equal(
      first.description,
      toWindows(`${OPENING}${MARKED}\n\n${CHANGES}`),
    );
    assert.deepEqual(place(first.description), {
      description: first.description,
      placement: PLACEMENTS.updated,
    });
  });
});

describe('a Presentation section that is already there', () => {
  it('is replaced alone, wherever it was moved and whatever was edited around it', () => {
    const edited = (section) =>
      `Edited since.   \n\n## What changed\n\n- New.\n\n${SECTION_START}\n${section}\n${SECTION_END}\ntouching text $& $1\n`;
    assert.deepEqual(place(edited('old'), 'new $& $1'), {
      description: edited('new $& $1'),
      placement: PLACEMENTS.updated,
    });
  });

  it('is replaced when somebody wrote it by hand, rather than joined by a second', () => {
    const handWritten =
      '## Presentation\n\n**[Open the presentation](https://media.example/old)**: 19 slides.\n\n### How to watch\n\nPress play.';
    assert.deepEqual(place(`${OPENING}${handWritten}\n\n${CHANGES}`), {
      description: `${OPENING}${MARKED}\n\n${CHANGES}`,
      placement: PLACEMENTS.replacedHandWritten,
    });
    assert.equal(
      place(`${OPENING}${handWritten}\n`).description,
      `${OPENING}${MARKED}\n`,
    );
  });

  it('is replaced whole when an edit lost one of its markers', () => {
    for (const damaged of [
      `${SECTION_START}\n${SECTION}`,
      `${SECTION}\n${SECTION_END}`,
    ]) {
      assert.equal(
        place(`${OPENING}${damaged}\n\n${CHANGES}`).description,
        `${OPENING}${MARKED}\n\n${CHANGES}`,
      );
    }
  });

  it('is told from a heading that only starts the same', () => {
    const other = '## Presentation layer\n\nIt moved.\n';
    assert.equal(
      place(OPENING + other).description,
      `${OPENING}${MARKED}\n\n${other}`,
    );
  });
});

describe('a description read for its words', () => {
  it('leaves the section out, and is unchanged when there is none', () => {
    assert.equal(
      dropPresentationSection(`${MARKED}\n\n${CHANGES}`).trim(),
      CHANGES,
    );
    assert.equal(dropPresentationSection(CHANGES), CHANGES);
    assert.equal(dropPresentationSection(undefined), '');
  });
});
