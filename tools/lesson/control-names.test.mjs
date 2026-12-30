import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { canPlayInChrome } from '../showcase/spoken-recording-fixtures.mjs';
import {
  findNameOf,
  listControlsUsed,
  listNamedControls,
  readControlOnScreen,
} from './control-names.mjs';

// Letters drawn as plain boxes, and one ligature that draws arrow_back as a single box.
const PICTURE_FONT =
  'AAEAAAALAIAAAwAwR1NVQrEctDMAAAPEAAAAYE9TLzJFPkVlAAABOAAAAGBjbWFwAZECKQAAAcAAAABiZ2x5ZoLAESIAAAI8AAABBGhlYWQxs7dSAAAAvAAAADZoaGVhBwoDXQAAAPQAAAAkaG10eBkAAfQAAAGYAAAAKGxvY2EBhgFFAAACJAAAABZtYXhwAAwABgAAARgAAAAgbmFtZZ/UsOwAAANAAAAAY3Bvc3QAAwAAAAADpAAAACAAAQAAAAEAAIKdRp5fDzz1AAMD6AAAAADnWrnbAAAAAOdaudsAMgAAA7YCvAAAAAMAAgAAAAAAAAABAAADIP84AAAD6AAyADIDtgABAAAAAAAAAAAAAAAAAAAACgABAAAACgAEAAEAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAMCgAGQAAUABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAD8/Pz8AAABfAHcDIAAAAAADIADIAAAAAAAAAAAAAAAAAAAAIAAKAlgAMgJYADICWAAyAlgAMgJYADICWAAyAlgAMgJYADICWAAyA+gAMgAAAAIAAAADAAAAFAADAAEAAAAUAAQATgAAAA4ACAACAAYAXwBjAGsAbwByAHf//wAAAF8AYQBrAG8AcgB3////pgAA/53/lP+Q/40AAQAAAAwAAAAAAAAAAAAAAAEABgAHAAAAAAANABoAJwA0AEEATgBbAGgAdQCCAAAAAQAyAAACJgK8AAMAADMRIREyAfQCvP1EAAABADIAAAImArwAAwAAMxEhETIB9AK8/UQAAAEAMgAAAiYCvAADAAAzESERMgH0Arz9RAAAAQAyAAACJgK8AAMAADMRIREyAfQCvP1EAAABADIAAAImArwAAwAAMxEhETIB9AK8/UQAAAEAMgAAAiYCvAADAAAzESERMgH0Arz9RAAAAQAyAAACJgK8AAMAADMRIREyAfQCvP1EAAABADIAAAImArwAAwAAMxEhETIB9AK8/UQAAAEAMgAAAiYCvAADAAAzESERMgH0Arz9RAAAAQAyAAADtgK8AAMAADMRIREyA4QCvP1EAAAAAAQANgABAAAAAAABAAgAAAABAAAAAAACAAcACAADAAEECQABABAADwADAAEECQACAA4AH1BpY3R1cmVzUmVndWxhcgBQAGkAYwB0AHUAcgBlAHMAUgBlAGcAdQBsAGEAcgAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAACgAeACwAAURGTFQACAAEAAAAAP//AAEAAAABbGlnYQAIAAAAAQAAAAEABAAEAAAAAQAIAAEAIgABAAgAAQAEAAkACgACAAIAAwAEAAUABgABAAcACAABAAEAAQ==';
const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap';

const PAGE = `
<style>
@font-face { font-family: Pictures; src: url(data:font/ttf;base64,${PICTURE_FONT}); }
.drawn { font-family: Pictures; }
.unheard { ${VISUALLY_HIDDEN} }
.material-icons { font-family: 'Material Icons'; }
.joined-name { font-family: MaterialIcons-Regular; }
</style>
<button id="button">Send\n message</button>
<a id="card" href="#"><strong>Read more</strong><p>A long description.</p></a>
<label for="field">New note</label><input id="field" placeholder="Milk">
<label>Level <select id="wrapped"><option>Low</option></select></label>
<label style="position:absolute;width:1px;overflow:hidden" for="hidden">Search the site</label>
<input id="hidden" placeholder="Search">
<span id="caption">Colour</span><input id="described" aria-labelledby="caption">
<input id="submit" type="submit" value="Save">
<button id="icon" aria-label="Close"><svg width="9" height="9"></svg></button>
<button id="hidden-text"><svg width="9" height="9"></svg><span class="unheard">Open menu</span></button>
<a id="current" href="#"><span class="unheard">(current page)</span> Messages</a>
<button id="ligature" style="display:flex"><span class="drawn">arrow_back</span>Back</button>
<button id="ligature-only" aria-label="Go back"><span class="drawn" aria-hidden="true">arrow_back</span></button>
<button id="named-font" style="display:flex"><i class="material-icons">close</i>Cancel</button>
<button id="joined-font" style="display:flex"><i class="joined-name">close</i>Cancel</button>
<button id="code-font" style="font-family:Iconsolata,monospace">Save note</button>
<button id="marked" style="display:flex"><span aria-hidden="true">menu</span>Sections</button>
<button id="marked-only" aria-label="Open the list"><span aria-hidden="true">List</span></button>
<button id="off-page"><span style="position:absolute;left:-9999px">Search</span><svg width="9" height="9"></svg></button>
<button id="cut" title="Print"><span style="position:absolute;clip:rect(0,0,0,0)">Print it</span><svg width="9" height="9"></svg></button>
<button id="faded" title="Pin"><span style="opacity:0">Pin it</span></button>
<button id="broken" style="font-family:Arial,'Segoe UI Symbol'"><b>Add</b> <i>a</i><br>note</button>
<button id="badge">Inbox<span style="display:inline-block">3</span></button>
<button id="image"><img alt="Bin" width="9" height="9"></button>
<input id="unlabelled" aria-label="Amount">`;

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

    for (const [control, name, label = ''] of [
      ['button', 'Send message'],
      ['card', 'Read more'],
      ['field', 'New note'],
      ['wrapped', 'Level'],
      ['hidden', 'Search'],
      ['described', 'Colour'],
      ['submit', 'Save'],
      ['icon', '', 'Close'],
      ['hidden-text', '', 'Open menu'],
      ['current', 'Messages'],
      ['ligature', 'Back'],
      ['ligature-only', '', 'Go back'],
      ['named-font', 'Cancel'],
      ['joined-font', 'Cancel'],
      ['code-font', 'Save note'],
      ['marked', 'Sections'],
      ['marked-only', 'List'],
      ['off-page', '', 'Search'],
      ['cut', '', 'Print it'],
      ['faded', '', 'Pin it'],
      ['broken', 'Add a note'],
      ['badge', 'Inbox'],
      ['image', '', 'Bin'],
      ['unlabelled', ''],
    ]) {
      it(`of ${control} is ${name ? `“${name}”` : `nothing, with the label “${label}”`}`, async () => {
        assert.deepEqual(
          await page.locator(`#${control}`).evaluate(readControlOnScreen),
          { name, label },
        );
      });
    }

    it('leaves the page as it was', async () => {
      const countElements = () =>
        page.evaluate(() => document.querySelectorAll('*').length);
      const elementCount = await countElements();
      await page.locator('#ligature').evaluate(readControlOnScreen);
      assert.equal(await countElements(), elementCount);
    });
  },
);

describe('naming an icon', () => {
  const menu = { name: '', label: 'Open menu' };

  for (const text of [
    'press the menu icon',
    'press the icon with three lines',
    'press Open Menu',
  ]) {
    it(`is done by “${text}”`, () => assert.ok(findNameOf(menu, text)));
  }

  for (const text of ['press something', 'open the page', 'press Messages']) {
    it(`is not done by “${text}”`, () =>
      assert.equal(findNameOf(menu, text), null));
  }

  it('uses up the whole of its name, so one icon never counts as two', () => {
    const text = 'press the menu icon';
    assert.equal(findNameOf(menu, text).end, text.length);
  });

  it('is asked for only when the icon has a label', () => {
    const uses = listControlsUsed([
      { verb: 'press', name: '', label: 'Open menu' },
      { verb: 'press', name: '', label: '' },
      { verb: 'outline' },
      { verb: 'press', name: 'Messages', label: '' },
    ]);
    assert.deepEqual(listNamedControls([{ uses }]), [
      menu,
      { name: 'Messages', label: '' },
    ]);
  });
});
