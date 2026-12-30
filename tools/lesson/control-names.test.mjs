import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { canPlayInChrome } from '../showcase/spoken-recording-fixtures.mjs';
import { readNameOnScreen } from './control-names.mjs';

const PAGE = `
<button id="button">Send\n message</button>
<a id="card" href="#"><strong>Read more</strong><p>A long description.</p></a>
<label for="field">New note</label><input id="field" placeholder="Milk">
<label>Level <select id="wrapped"><option>Low</option></select></label>
<label style="position:absolute;width:1px;overflow:hidden" for="hidden">Search the site</label>
<input id="hidden" placeholder="Search">
<span id="caption">Colour</span><input id="described" aria-labelledby="caption">
<input id="submit" type="submit" value="Save">
<button id="icon" aria-label="Close"><svg width="9" height="9"></svg></button>`;

describe(
  'the name a control has on the screen',
  { skip: !canPlayInChrome() },
  () => {
    let browser;
    let page;

    before(async () => {
      browser = await chromium.launch({ channel: 'chrome' });
      page = await browser.newPage();
      await page.setContent(PAGE);
    });

    after(() => browser?.close());

    for (const [control, name] of [
      ['button', 'Send message'],
      ['card', 'Read more'],
      ['field', 'New note'],
      ['wrapped', 'Level'],
      ['hidden', 'Search'],
      ['described', 'Colour'],
      ['submit', 'Save'],
      ['icon', ''],
    ]) {
      it(`of ${control} is ${name ? `“${name}”` : 'nothing, since only a screen reader hears it'}`, async () => {
        assert.equal(
          await page.locator(`#${control}`).evaluate(readNameOnScreen),
          name,
        );
      });
    }
  },
);
