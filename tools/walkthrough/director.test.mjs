import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { findTempo } from '../showcase/pacing.mjs';
import { canPlayInChrome } from '../showcase/spoken-recording-fixtures.mjs';
import { planCamera } from './close-ups.mjs';
import { Director } from './director.mjs';
import { choosePageParts } from './page-parts.mjs';
import { caption, emphasis, scene, waitFor } from './script.mjs';

const WORKING_MILLISECONDS = 12_000;
const SHORT_WORKING_MILLISECONDS = 4000;
const LATE_ARRIVAL_MILLISECONDS = 12_000;
const PAGE_SIZE = { width: 1280, height: 720 };

function buildDirector(page) {
  const startedAt = Date.now();
  return new Director(
    page,
    findTempo('review'),
    () => Date.now() - startedAt,
    choosePageParts(),
  );
}

function isInside(view, box) {
  return (
    box.x >= view.x &&
    box.y >= view.y &&
    box.x + box.width <= view.x + view.width &&
    box.y + box.height <= view.y + view.height
  );
}

describe('a sped-up wait', { skip: !canPlayInChrome() }, () => {
  let browser;

  before(async () => {
    browser = await chromium.launch({ channel: 'chrome' });
  });

  after(() => browser?.close());

  it('plays under the caption before it, which is not taken down until the wait is over', async () => {
    const page = await browser.newPage({ viewport: PAGE_SIZE });
    await page.setContent('<p role="status">Working</p>');
    const director = buildDirector(page);
    const status = (shownPage) => shownPage.getByRole('status');
    await page.evaluate((milliseconds) => {
      setTimeout(() => {
        document.querySelector('p').textContent = 'Done';
      }, milliseconds);
    }, WORKING_MILLISECONDS);

    const { captions, timelapses } = await director.play([
      scene('Wait', 'It takes a while.', [
        caption('It works for a while.'),
        waitFor(status, 'Done', { timelapse: true }),
      ]),
    ]);

    assert.equal(timelapses.length, 1);
    assert.equal(captions.length, 1);
    assert.ok(captions[0].fromMilliseconds < timelapses[0].fromMilliseconds);
    assert.ok(captions[0].toMilliseconds >= timelapses[0].toMilliseconds);
  });
});

describe(
  'a close-up of what is still to come',
  {
    skip: !canPlayInChrome(),
  },
  () => {
    let browser;

    before(async () => {
      browser = await chromium.launch({ channel: 'chrome' });
    });

    after(() => browser?.close());

    it('keeps in view what a wait waits for, however far from its start it appears', async () => {
      const page = await browser.newPage({ viewport: PAGE_SIZE });
      await page.setContent(
        `<div role="status" style="position:absolute;left:20px;top:20px;width:200px">Working</div>`,
      );
      await page.evaluate((milliseconds) => {
        setTimeout(() => {
          const status = document.querySelector('div');
          status.style.width = '1100px';
          status.innerHTML =
            'Working<p style="margin:250px 0 0 900px">Done</p>';
        }, milliseconds);
      }, SHORT_WORKING_MILLISECONDS);

      const { zooms } = await buildDirector(page).play([
        scene('Wait', '', [
          waitFor((shownPage) => shownPage.getByRole('status'), 'Done', {
            zoom: true,
          }),
        ]),
      ]);

      const [{ view }] = planCamera(
        zooms,
        findTempo('review').captionFontPixels,
      );
      const arrived = await page
        .getByText('Done', { exact: true })
        .boundingBox();
      assert.ok(isInside(view, arrived), JSON.stringify({ view, arrived }));
    });

    it('shows a caption at once over the whole page when what it zooms on is not there yet', async (context) => {
      const warn = context.mock.method(console, 'warn', () => {});
      const page = await browser.newPage({ viewport: PAGE_SIZE });
      await page.setContent('<p>Working</p>');
      await page.evaluate((milliseconds) => {
        setTimeout(() => {
          document.body.insertAdjacentHTML(
            'beforeend',
            '<output>Done</output>',
          );
        }, milliseconds);
      }, LATE_ARRIVAL_MILLISECONDS);

      const { captions, zooms } = await buildDirector(page).play([
        scene('Wait', '', [
          caption('It works, then says so.', { zoom: true }),
          emphasis((shownPage) => shownPage.getByRole('status')),
        ]),
      ]);

      assert.ok(captions[0].fromMilliseconds < LATE_ARRIVAL_MILLISECONDS);
      assert.deepEqual(zooms, []);
      assert.match(
        warn.mock.calls[0].arguments[0],
        /"It works, then says so\." zooms on is not on the page yet/,
      );
    });
  },
);
