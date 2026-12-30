import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  NOTHING_SHOWN,
  PAGE_SIZE,
  WHOLE_PAGE,
  composeLine,
  describeFrame,
  findViewOf,
} from './lesson-timeline.mjs';
import { splitWords } from './word-times.mjs';

const BUTTON = { x: 1000, y: 20, width: 100, height: 40 };
const LIST = { x: 20, y: 400, width: 300, height: 100 };

function sayEverySecond(say) {
  const wordTimes = splitWords(say).map(({ word }, index) => ({
    word,
    seconds: index,
  }));
  return { clipSeconds: wordTimes.length, wordTimes };
}

function showing(picture, pageState = 'notes') {
  return { picture, pageState };
}

function buildPageLine(say, actions, changes = {}) {
  return {
    id: 'step-1-1',
    say,
    isWholePage: false,
    opening: showing('before'),
    actions: actions.map((action) => ({
      at: null,
      before: showing('before'),
      boxes: [],
      results: [],
      ...action,
    })),
    ...changes,
  };
}

function compose(line, opening = NOTHING_SHOWN) {
  return composeLine(line, sayEverySecond(line.say), opening);
}

function frameAt(composed, seconds) {
  return describeFrame(composed, 'Step 1 of 2', seconds);
}

function isInView(view, box) {
  return (
    box.x >= view.x &&
    box.y >= view.y &&
    box.x + box.width <= view.x + view.width &&
    box.y + box.height <= view.y + view.height
  );
}

describe('composeLine', () => {
  it('opens on the title alone, where a browser’s controls cover the bar, and then speaks', () => {
    const say = 'You will learn this';
    const composed = compose({ id: 'outcome', say, card: { kind: 'title' } });
    assert.equal(frameAt(composed, 0).sentence, '');
    assert.equal(frameAt(composed, composed.speaksFrom).sentence, say);
    assert.ok(composed.speaksFrom >= 1);
    assert.ok(composed.frames / 30 >= composed.speaksFrom + 4);
  });

  it('outlines a thing as its word is said, and not before', () => {
    const composed = compose(
      buildPageLine('Here is the list you have', [
        { verb: 'outline', at: 'list', boxes: [LIST] },
      ]),
    );
    assert.deepEqual(frameAt(composed, 2.5).outlines, []);
    assert.deepEqual(frameAt(composed, 3).outlines, [LIST]);
    assert.deepEqual(frameAt(composed, 6).outlines, [LIST]);
  });

  it('presses only once the line has been said, with the pointer already there', () => {
    const composed = compose(
      buildPageLine('Now press Add note', [
        { verb: 'press', boxes: [BUTTON], results: [showing('after')] },
      ]),
    );
    const [pressedAt] = composed.presses;
    assert.ok(pressedAt > 4 && pressedAt < 5);
    assert.deepEqual(frameAt(composed, pressedAt).pointer, { x: 1050, y: 40 });
    assert.equal(frameAt(composed, pressedAt).picture, 'before');
    assert.equal(frameAt(composed, pressedAt + 0.4).picture, 'after');
    assert.ok(composed.seconds > pressedAt + 1);
  });

  it('brings the camera to the button before it is pressed', () => {
    const composed = compose(
      buildPageLine('Now press Add note', [
        { verb: 'press', boxes: [BUTTON], results: [showing('after')] },
      ]),
    );
    assert.deepEqual(frameAt(composed, 0).view, WHOLE_PAGE);
    const { view } = frameAt(composed, composed.presses[0]);
    assert.ok(isInView(view, BUTTON));
    assert.ok(view.width < PAGE_SIZE.width);
  });

  it('cuts to the whole page when a press opens another one', () => {
    const composed = compose(
      buildPageLine('Now press Add note', [
        {
          verb: 'press',
          boxes: [BUTTON],
          results: [showing('after', 'another page')],
        },
      ]),
    );
    assert.deepEqual(frameAt(composed, composed.seconds).view, WHOLE_PAGE);
    assert.equal(composed.closing.pageState, 'another page');
  });

  it('stays close when a press changes the same page', () => {
    const composed = compose(
      buildPageLine('Now press Add note', [
        { verb: 'press', boxes: [BUTTON], results: [showing('after')] },
      ]),
    );
    assert.ok(isInView(frameAt(composed, composed.seconds).view, BUTTON));
  });

  it('types letter by letter from the word it is said on', () => {
    const results = ['M', 'Me', 'Men', 'Mend'].map((typed) => ({
      ...showing(typed),
      typedCharacters: typed.length,
    }));
    const composed = compose(
      buildPageLine('Type the note Mend here', [
        { verb: 'typeText', at: 'Mend', text: 'Mend', boxes: [LIST], results },
      ]),
    );
    assert.equal(frameAt(composed, 2.9).picture, 'before');
    assert.equal(frameAt(composed, 3.12).picture, 'M');
    assert.equal(frameAt(composed, 3.5).picture, 'Mend');
  });

  it('starts where the line before left the picture', () => {
    const first = compose(
      buildPageLine('Now press Add note', [
        { verb: 'press', boxes: [BUTTON], results: [showing('after')] },
      ]),
    );
    const second = compose(buildPageLine('And there it is', []), first.closing);
    assert.deepEqual(frameAt(second, 0).view, first.closing.view);
    assert.deepEqual(frameAt(second, 0).pointer, first.closing.pointer);
  });

  it('shows each step of a list as its sentence starts', () => {
    const composed = compose({
      id: 'overview',
      say: 'Two steps. Type it. Add it.',
      actions: [],
      card: { kind: 'steps', items: [{}, {}] },
    });
    assert.equal(frameAt(composed, 1).picture, 'card-overview-0');
    assert.equal(frameAt(composed, 2).picture, 'card-overview-1');
    assert.equal(frameAt(composed, 4).picture, 'card-overview-2');
  });

  it('keeps the sentence being said in the bar', () => {
    const longSentence = `${'Word '.repeat(20).trim()}.`;
    const composed = compose(buildPageLine(`${longSentence} Then this.`, []));
    assert.equal(frameAt(composed, 5).sentence, longSentence);
    assert.equal(frameAt(composed, 20.5).sentence, 'Then this.');
  });
});

describe('findViewOf', () => {
  it('never leaves the page, and keeps its shape', () => {
    for (const box of [BUTTON, LIST, { ...WHOLE_PAGE }]) {
      const view = findViewOf([box]);
      assert.ok(isInView(WHOLE_PAGE, view));
      assert.ok(
        Math.abs(
          view.width / view.height - PAGE_SIZE.width / PAGE_SIZE.height,
        ) < 0.001,
      );
    }
  });
});
