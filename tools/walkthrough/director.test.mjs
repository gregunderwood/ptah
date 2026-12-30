import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { findTempo } from '../showcase/pacing.mjs';
import { canPlayInChrome } from '../showcase/spoken-recording-fixtures.mjs';
import { Director } from './director.mjs';
import { choosePageParts } from './page-parts.mjs';
import { caption, scene, waitFor } from './script.mjs';

const WORKING_MILLISECONDS = 12_000;
const PAGE_SIZE = { width: 1280, height: 720 };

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
