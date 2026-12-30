import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { chromium } from '@playwright/test';
import { emphasisHoldMilliseconds, findTempo } from '../showcase/pacing.mjs';
import { canPlayInChrome } from '../showcase/spoken-recording-fixtures.mjs';
import { CAMERA_MOVE_MILLISECONDS, planCamera } from './close-ups.mjs';
import { Director } from './director.mjs';
import { choosePageParts } from './page-parts.mjs';
import { caption, click, emphasis, scene, waitFor } from './script.mjs';

const WORKING_MILLISECONDS = 12_000;
const SHORT_WORKING_MILLISECONDS = 4000;
const LATE_ARRIVAL_MILLISECONDS = 12_000;
const PAGE_SIZE = { width: 1280, height: 720 };
const ACTION_TIMEOUT_MILLISECONDS = 500;
const APPEARS_AFTER_MILLISECONDS = 1500;
const READY_AFTER_MILLISECONDS = 4000;
const LONG_ENOUGH_MILLISECONDS = 10_000;
const TOO_SHORT_MILLISECONDS = 1000;
const TIMEOUT_AFTER_APPEARING_MILLISECONDS = 2500;
const SLACK_MILLISECONDS = 1000;
const TIMER_ROUNDING_MILLISECONDS = 5;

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
    const startedAt = Date.now();
    const director = new Director(
      page,
      findTempo('review'),
      () => Date.now() - startedAt,
      choosePageParts(),
    );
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
  'a wait for a target that is not on the page yet',
  { skip: !canPlayInChrome() },
  () => {
    let browser;
    let page;
    let director;

    before(async () => {
      browser = await chromium.launch({ channel: 'chrome' });
    });

    after(() => browser?.close());

    beforeEach(async () => {
      page = await browser.newPage({ viewport: PAGE_SIZE });
      page.setDefaultTimeout(ACTION_TIMEOUT_MILLISECONDS);
      await page.setContent('<h1>Signing in</h1>');
      const startedAt = performance.now();
      director = new Director(
        page,
        findTempo('review'),
        () => performance.now() - startedAt,
        choosePageParts(),
      );
    });

    afterEach(() => page.close());

    const findSites = (shownPage) => shownPage.getByRole('list');

    function waitForSites(text, options) {
      return waitFor(findSites, text, options);
    }

    function showSitesLater(html) {
      return page.evaluate(
        ({ list, milliseconds }) => {
          setTimeout(
            () => document.body.insertAdjacentHTML('beforeend', list),
            milliseconds,
          );
        },
        { list: html, milliseconds: APPEARS_AFTER_MILLISECONDS },
      );
    }

    async function measureFailure(step, expectedError) {
      const startedAt = performance.now();
      await assert.rejects(director.playStep(step), expectedError);
      return performance.now() - startedAt;
    }

    it('outlasts the action timeout until the target appears', async () => {
      await showSitesLater('<ul><li>North site</li></ul>');
      await director.playStep(
        waitForSites('North site', {
          timeoutMilliseconds: LONG_ENOUGH_MILLISECONDS,
        }),
      );
      const [action] = director.timeline.actions;
      assert.ok(
        action.plannedMilliseconds.realWait > ACTION_TIMEOUT_MILLISECONDS,
      );
    });

    it('waits for a target that is on the page but hidden', async () => {
      await page.setContent('<ul hidden><li>North site</li></ul>');
      await page.evaluate((milliseconds) => {
        setTimeout(() => {
          document.querySelector('ul').hidden = false;
        }, milliseconds);
      }, APPEARS_AFTER_MILLISECONDS);
      await director.playStep(
        waitForSites('North site', {
          timeoutMilliseconds: LONG_ENOUGH_MILLISECONDS,
        }),
      );
    });

    it('gives up when its own timeout ends', async () => {
      const waited = await measureFailure(
        waitForSites('North site', {
          timeoutMilliseconds: TOO_SHORT_MILLISECONDS,
        }),
        new RegExp(`Timeout:? ${TOO_SHORT_MILLISECONDS}ms`),
      );
      assert.ok(waited < TOO_SHORT_MILLISECONDS + SLACK_MILLISECONDS);
    });

    it('spends one timeout on the target and its text together', async () => {
      await showSitesLater('<ul><li>South site</li></ul>');
      const waited = await measureFailure(
        waitForSites('North site', {
          timeoutMilliseconds: TIMEOUT_AFTER_APPEARING_MILLISECONDS,
        }),
        new RegExp(
          `toContainText[^]*Timeout: +${TIMEOUT_AFTER_APPEARING_MILLISECONDS}ms`,
        ),
      );
      assert.ok(
        waited < TIMEOUT_AFTER_APPEARING_MILLISECONDS + SLACK_MILLISECONDS,
      );
    });

    it('waits for the text without limit when its timeout is 0', async () => {
      await page.setContent('<ul><li>Loading</li></ul>');
      await page.evaluate((milliseconds) => {
        setTimeout(() => {
          document.querySelector('ul').textContent = 'North site';
        }, milliseconds);
      }, APPEARS_AFTER_MILLISECONDS);
      await director.playStep(
        waitForSites('North site', { timeoutMilliseconds: 0 }),
      );
      assert.equal(await findSites(page).textContent(), 'North site');
    });

    it('gives up in time when the target goes while it is brought into view', async () => {
      page.setDefaultTimeout(LONG_ENOUGH_MILLISECONDS);
      await page.setContent(
        '<div style="height: 3000px"></div><ul><li>South site</li></ul>',
      );
      await page.evaluate(() => {
        addEventListener('scroll', () =>
          document.querySelector('ul')?.remove(),
        );
      });
      const waited = await measureFailure(
        waitForSites('North site', {
          timeoutMilliseconds: TOO_SHORT_MILLISECONDS,
        }),
        new RegExp(`Timeout:? +${TOO_SHORT_MILLISECONDS}ms`),
      );
      assert.ok(waited < LONG_ENOUGH_MILLISECONDS / 2);
    });

    const failsForItsText = new RegExp(
      `toContainText[^]*Timeout: +${TIMEOUT_AFTER_APPEARING_MILLISECONDS}ms[^]*Loading`,
    );

    it('fails when a hidden target loses the text before it is shown', async () => {
      await page.setContent('<ul hidden><li>North site</li></ul>');
      await page.evaluate((milliseconds) => {
        setTimeout(() => {
          const sites = document.querySelector('ul');
          sites.textContent = 'Loading';
          sites.hidden = false;
        }, milliseconds);
      }, APPEARS_AFTER_MILLISECONDS);
      await measureFailure(
        waitFor((shownPage) => shownPage.locator('ul'), 'North site', {
          timeoutMilliseconds: TIMEOUT_AFTER_APPEARING_MILLISECONDS,
        }),
        failsForItsText,
      );
    });

    it('fails when an off-screen target loses the text before it is in view', async () => {
      await page.setContent(
        '<div style="height: 3000px"></div><ul><li>North site</li></ul>',
      );
      await page.evaluate(() => {
        addEventListener('scroll', () => {
          document.querySelector('ul').textContent = 'Loading';
        });
      });
      await measureFailure(
        waitForSites('North site', {
          timeoutMilliseconds: TIMEOUT_AFTER_APPEARING_MILLISECONDS,
        }),
        failsForItsText,
      );
    });

    it('names its timeout in a failure without changing the text it compares', async () => {
      await page.setContent('<ul><li>timeout: 99ms</li></ul>');
      const failure = await director
        .playStep(
          waitForSites('timeout 30ms', {
            timeoutMilliseconds: TOO_SHORT_MILLISECONDS,
          }),
        )
        .then(assert.fail, ({ message }) => stripVTControlCharacters(message));
      assert.match(failure, /substring: "timeout 30ms"/);
      assert.match(failure, /string: +"timeout: 99ms"/);
      assert.match(failure, /^Timeout: +1000ms$/m);
      assert.match(failure, /with timeout 1000ms$/m);
    });

    it('speeds up the wait for the target too', async () => {
      await showSitesLater('<ul><li>North site</li></ul>');
      await page.evaluate((milliseconds) => {
        setTimeout(() => {
          document.querySelector('ul').textContent = 'North site, ready';
        }, milliseconds);
      }, READY_AFTER_MILLISECONDS);
      await director.playStep(
        waitForSites('ready', {
          timelapse: true,
          timeoutMilliseconds: LONG_ENOUGH_MILLISECONDS,
        }),
      );
      const [action] = director.timeline.actions;
      const [timelapse] = director.timeline.timelapses;
      assert.ok(
        timelapse.fromMilliseconds - action.startedAtMilliseconds <
          ACTION_TIMEOUT_MILLISECONDS,
      );
    });

    it('zooms within its own timeout, from when its target appears', async () => {
      await showSitesLater('<ul><li>North site</li></ul>');
      await director.playStep(
        waitForSites('North site', {
          timeoutMilliseconds: LONG_ENOUGH_MILLISECONDS,
          zoom: true,
        }),
      );
      const [action] = director.timeline.actions;
      const [zoom] = director.timeline.zooms;
      assert.ok(
        zoom.fromMilliseconds - action.startedAtMilliseconds >
          ACTION_TIMEOUT_MILLISECONDS,
      );
    });

    it('holds its close-up until it can be seen when its text comes with its target', async () => {
      await showSitesLater('<ul><li>North site</li></ul>');
      await director.playStep(waitForSites('North site', { zoom: true }));
      const [zoom] = director.timeline.zooms;
      const shownFor = zoom.toMilliseconds - zoom.fromMilliseconds;
      assert.ok(
        shownFor + TIMER_ROUNDING_MILLISECONDS >=
          CAMERA_MOVE_MILLISECONDS +
            emphasisHoldMilliseconds(findTempo('review')),
        `shown for ${shownFor} ms`,
      );
    });

    it('gives up in time when it zooms, on its target or on a part never there', async () => {
      for (const zoom of [true, (shownPage) => shownPage.getByRole('dialog')]) {
        await page.setContent('<ul><li>South site</li></ul>');
        const waited = await measureFailure(
          waitForSites('North site', {
            timeoutMilliseconds: TOO_SHORT_MILLISECONDS,
            zoom,
          }),
          new RegExp(`Timeout:? +${TOO_SHORT_MILLISECONDS}ms`),
        );
        assert.ok(waited < TOO_SHORT_MILLISECONDS + SLACK_MILLISECONDS);
      }
    });

    it('spends none of a short timeout on a zoom while the page still moves', async () => {
      await page.setContent('<h1>Signing in</h1><ul><li>North site</li></ul>');
      await page.evaluate((milliseconds) => {
        document
          .querySelector('h1')
          .animate([{ opacity: 0 }, { opacity: 1 }], milliseconds);
      }, LONG_ENOUGH_MILLISECONDS);
      await director.playStep(
        waitForSites('North site', {
          timeoutMilliseconds: TOO_SHORT_MILLISECONDS,
          zoom: true,
        }),
      );
      const [action] = director.timeline.actions;
      assert.ok(action.plannedMilliseconds.realWait < TOO_SHORT_MILLISECONDS);
    });

    it('leaves a click on a missing target failing at the action timeout', async () => {
      const waited = await measureFailure(
        click(findSites),
        new RegExp(`Timeout ${ACTION_TIMEOUT_MILLISECONDS}ms exceeded`),
      );
      assert.ok(waited < ACTION_TIMEOUT_MILLISECONDS + SLACK_MILLISECONDS);
    });
  },
);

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
