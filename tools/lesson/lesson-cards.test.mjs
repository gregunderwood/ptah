import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { canPlayInChrome } from '../showcase/spoken-recording-fixtures.mjs';
import { renderCard } from './lesson-cards.mjs';
import { PAGE_SIZE } from './lesson-timeline.mjs';

const TINT = 'rgb(244, 246, 251)';
const TITLE_BLUE = 'rgb(11, 61, 145)';
const LEFT_EDGE = 110;
const CARDS = [
  { kind: 'title', title: 'Add a note', subtitle: 'A short lesson' },
  { kind: 'word', word: 'A note', meaning: 'One thing.', boxes: [] },
  { kind: 'steps', title: 'One step', items: [{ title: 'Add', hint: '' }] },
  {
    kind: 'notice',
    title: 'Before you start',
    lead: 'Not yet.',
    detail: 'Soon.',
  },
  {
    kind: 'terminal',
    title: 'In a terminal',
    prompt: '$',
    command: 'ls',
    output: '',
  },
];

describe('a lesson’s cards', { skip: !canPlayInChrome() }, () => {
  let browser;
  let page;

  before(async () => {
    browser = await chromium.launch({ channel: 'chrome' });
    page = await browser.newPage({ viewport: PAGE_SIZE });
  });

  after(() => browser?.close());

  for (const card of CARDS) {
    it(`draws the ${card.kind} card in the middle of its background`, async () => {
      await page.setContent(renderCard(card, 1));
      const drawn = await page.evaluate(() => {
        const boxes = [...document.body.children].map((element) =>
          element.getBoundingClientRect(),
        );
        return {
          background: getComputedStyle(document.body).backgroundColor,
          left: boxes[0].left,
          above: boxes[0].top,
          below: innerHeight - boxes.at(-1).bottom,
        };
      });
      assert.equal(drawn.background, card.kind === 'title' ? TITLE_BLUE : TINT);
      assert.equal(drawn.left, LEFT_EDGE);
      assert.ok(
        Math.abs(drawn.above - drawn.below) < 40,
        `${drawn.above} px above and ${drawn.below} px below`,
      );
    });
  }
});
