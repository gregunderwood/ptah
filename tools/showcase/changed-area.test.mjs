import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addChangedAreas, findChangedArea } from './changed-area.mjs';
import {
  canMakeRecordings,
  removeFolder,
} from './spoken-recording-fixtures.mjs';

const WHITE = 255;
const BLACK = 0;

// A page whose every row has a shade of its own, so a row that moved can be told from the one it moved onto.
function drawPage({ width = 1200, rows, marks = [] }) {
  const pixels = new Uint8Array(width * rows.length);
  rows.forEach((shade, row) =>
    pixels.fill(shade, row * width, (row + 1) * width),
  );
  for (const mark of marks) {
    for (let row = mark.y; row < mark.y + mark.height; row += 1) {
      const start = row * width + mark.x;
      pixels.fill(BLACK, start, start + mark.width);
    }
  }
  return { width, height: rows.length, pixels };
}

function listShades(count) {
  return Array.from(
    { length: count },
    (unused, row) => 80 + ((row * 37) % 170),
  );
}

describe('findChangedArea', () => {
  const rows = listShades(2000);

  it('finds the part that changed, with room round it', () => {
    const changed = { x: 300, y: 700, width: 500, height: 200 };

    const area = findChangedArea(
      drawPage({ rows }),
      drawPage({ rows, marks: [changed] }),
    );

    assert.deepEqual(area, { x: 276, y: 676, width: 548, height: 248 });
  });

  it('leaves out what an added part only pushed down', () => {
    const added = Array.from({ length: 300 }, () => WHITE);
    const withAddedPart = [...rows.slice(0, 600), ...added, ...rows.slice(600)];

    const area = findChangedArea(
      drawPage({ rows }),
      drawPage({ rows: withAddedPart }),
    );

    assert.equal(area.y, 576);
    assert.equal(area.height, 348);
  });

  it('shows the start of a change too tall to be read', () => {
    const tall = { x: 0, y: 400, width: 400, height: 1500 };

    const area = findChangedArea(
      drawPage({ rows }),
      drawPage({ rows, marks: [tall] }),
    );

    assert.equal(area.y, 376);
    assert.ok(area.height < 700, `${area.height}`);
  });

  it('gives a tiny change enough of its surroundings to be placed', () => {
    const area = findChangedArea(
      drawPage({ rows }),
      drawPage({ rows, marks: [{ x: 5, y: 5, width: 10, height: 10 }] }),
    );

    assert.deepEqual(area, { x: 0, y: 0, width: 360, height: 160 });
  });

  it('finds none when nothing changed, or the whole page did', () => {
    const page = drawPage({ rows: listShades(700) });

    assert.equal(findChangedArea(page, page), null);
    assert.equal(
      findChangedArea(page, drawPage({ rows: Array(700).fill(BLACK) })),
      null,
    );
  });
});

describe('addChangedAreas', { skip: !canMakeRecordings() }, () => {
  let folder;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'ptah-changed-area-'));
    makePicture('before.png', '');
    makePicture(
      'after.png',
      ',drawbox=x=400:y=600:w=300:h=100:color=red:t=fill',
    );
  });

  after(() => removeFolder(folder));

  function makePicture(name, drawing) {
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i'],
      `color=c=white:size=1280x1800${drawing}`,
      ...['-frames:v', '1', join(folder, name)],
    ]);
  }

  function describeScene(afterPicture) {
    return {
      id: 'notes',
      layout: 'screenshots',
      content: {
        desktop: { before: 'before.png', after: afterPicture },
        phone: { before: null, after: 'after.png' },
      },
    };
  }

  it('reads both pictures, and keeps one area for the two of them', async () => {
    const { scenes } = await addChangedAreas(
      { scenes: [describeScene('after.png')] },
      folder,
    );

    const { desktop, phone } = scenes[0].content;
    assert.deepEqual(desktop.changedArea, {
      x: 370,
      y: 570,
      width: 360,
      height: 160,
    });
    assert.deepEqual(desktop.sizes.before, { width: 1280, height: 1800 });
    assert.equal(phone.changedArea, undefined);
  });

  it('shows the whole pages when one cannot be read', async (context) => {
    const warn = context.mock.method(console, 'warn', () => {});

    const { scenes } = await addChangedAreas(
      { scenes: [describeScene('missing.png')] },
      folder,
    );

    assert.equal(scenes[0].content.desktop.changedArea, undefined);
    assert.match(
      warn.mock.calls[0].arguments[0],
      /notes could not be compared/,
    );
  });
});
