import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addChangedAreas, findChangedAreas } from './changed-area.mjs';
import {
  canMakeRecordings,
  removeFolder,
} from './spoken-recording-fixtures.mjs';

const WHITE = 255;
const BLACK = 0;
const COLOURS_PER_PIXEL = 3;
const RED = [0xe0, 0, 0];
const GREEN_OF_THE_SAME_GREY = [0, 0x72, 0];

// A page whose every row has a shade of its own, so a row that moved can be told from the one it moved onto.
function drawPage({ width = 1200, rows, marks = [] }) {
  const pixels = new Uint8Array(width * rows.length * COLOURS_PER_PIXEL);
  rows.forEach((shade, row) =>
    pixels.fill(
      shade,
      row * width * COLOURS_PER_PIXEL,
      (row + 1) * width * COLOURS_PER_PIXEL,
    ),
  );
  for (const mark of marks) paintMark(pixels, width, mark);
  return { width, height: rows.length, pixels };
}

function paintMark(pixels, width, { x, y, colour = [0, 0, 0], ...size }) {
  for (let row = y; row < y + size.height; row += 1) {
    for (let column = x; column < x + size.width; column += 1) {
      pixels.set(colour, (row * width + column) * COLOURS_PER_PIXEL);
    }
  }
}

function listShades(count) {
  return Array.from(
    { length: count },
    (unused, row) => 80 + ((row * 37) % 170),
  );
}

describe('findChangedAreas', () => {
  const rows = listShades(2000);

  it('finds the part that changed, with room round it', () => {
    const changed = { x: 300, y: 700, width: 500, height: 200 };

    const [area] = findChangedAreas(
      drawPage({ rows }),
      drawPage({ rows, marks: [changed] }),
    );

    assert.deepEqual(area, { x: 276, y: 676, width: 548, height: 248 });
  });

  it('leaves out what an added part only pushed down', () => {
    const added = Array.from({ length: 300 }, () => WHITE);
    const withAddedPart = [...rows.slice(0, 600), ...added, ...rows.slice(600)];

    const [area] = findChangedAreas(
      drawPage({ rows }),
      drawPage({ rows: withAddedPart }),
    );

    assert.equal(area.y, 576);
    assert.equal(area.height, 348);
  });

  it('keeps all of a tall change', () => {
    const tall = { x: 0, y: 400, width: 400, height: 1500 };

    const areas = findChangedAreas(
      drawPage({ rows }),
      drawPage({ rows, marks: [tall] }),
    );

    assert.deepEqual(areas, [{ x: 0, y: 376, width: 448, height: 1548 }]);
  });

  it('finds each of two changes far apart, and takes two close together as one', () => {
    const heading = { x: 100, y: 100, width: 300, height: 40 };
    const list = { x: 600, y: 1700, width: 400, height: 100 };
    const nextToHeading = { ...heading, y: 200 };
    const find = (marks) =>
      findChangedAreas(drawPage({ rows }), drawPage({ rows, marks })).map(
        ({ y, height }) => [y, y + height],
      );

    assert.deepEqual(find([heading, list]), [
      [40, 200],
      [1670, 1830],
    ]);
    assert.deepEqual(find([heading, nextToHeading]), [[76, 264]]);
  });

  it('shows all that lies between two added parts, since no row there has its counterpart', () => {
    const added = Array.from({ length: 100 }, () => WHITE);
    const withAddedParts = [
      ...rows.slice(0, 300),
      ...added,
      ...rows.slice(300, 900),
      ...added,
      ...rows.slice(900),
    ];

    const [area, ...others] = findChangedAreas(
      drawPage({ rows }),
      drawPage({ rows: withAddedParts }),
    );

    assert.deepEqual(others, []);
    assert.ok(area.y <= 300 && area.y + area.height >= 1100);
  });

  it('tells two colours apart that are one shade of grey', () => {
    const label = { x: 300, y: 700, width: 200, height: 60 };

    const areas = findChangedAreas(
      drawPage({ rows, marks: [{ ...label, colour: RED }] }),
      drawPage({ rows, marks: [{ ...label, colour: GREEN_OF_THE_SAME_GREY }] }),
    );

    assert.equal(areas.length, 1);
  });

  it('gives a tiny change enough of its surroundings to be placed', () => {
    const [area] = findChangedAreas(
      drawPage({ rows }),
      drawPage({ rows, marks: [{ x: 5, y: 5, width: 10, height: 10 }] }),
    );

    assert.deepEqual(area, { x: 0, y: 0, width: 360, height: 160 });
  });

  it('finds none when nothing changed, or the whole page did', () => {
    const page = drawPage({ rows: listShades(700) });

    assert.deepEqual(findChangedAreas(page, page), []);
    assert.deepEqual(
      findChangedAreas(page, drawPage({ rows: Array(700).fill(BLACK) })),
      [],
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
    assert.deepEqual(desktop.changedAreas, [
      { x: 370, y: 570, width: 360, height: 160 },
    ]);
    assert.deepEqual(desktop.sizes.before, { width: 1280, height: 1800 });
    assert.equal(phone.changedAreas, undefined);
  });

  it('measures a page with nothing before it when an area of it is chosen', async () => {
    const scene = describeScene('after.png');
    scene.content.crop = { phone: { x: 0, y: 0, width: 300, height: 200 } };

    const { scenes } = await addChangedAreas({ scenes: [scene] }, folder);

    assert.deepEqual(scenes[0].content.phone.sizes, {
      after: { width: 1280, height: 1800 },
    });
  });

  it('refuses a chosen area outside the picture, naming the scene and its size', async () => {
    const scene = describeScene('after.png');
    scene.content.crop = {
      desktop: { x: 0, y: 1700, width: 300, height: 200 },
    };

    await assert.rejects(
      addChangedAreas({ scenes: [scene] }, folder),
      /content\.crop\.desktop of notes is not inside its picture, which is 1280 by 1800 pixels/,
    );
  });

  it('shows the whole pages when one cannot be read', async (context) => {
    const warn = context.mock.method(console, 'warn', () => {});

    const { scenes } = await addChangedAreas(
      { scenes: [describeScene('missing.png')] },
      folder,
    );

    assert.equal(scenes[0].content.desktop.changedAreas, undefined);
    assert.match(warn.mock.calls[0].arguments[0], /notes could not be read/);
  });
});
