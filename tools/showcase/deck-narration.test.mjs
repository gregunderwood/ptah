import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderDeck } from './deck.mjs';
import { NARROW_SCREEN_PIXELS, renderDeckPage } from './deck-player.mjs';
import { buildStoryboard } from './storyboard.mjs';
import {
  combineEvidence,
  readEvidenceFromComments,
} from './evidence-comments.mjs';
import {
  API_ITEM,
  HEAD,
  RED_GREEN_ITEM,
  WALKTHROUGH_ITEM,
  buildInputs,
} from './storyboard-fixtures.mjs';

const SILENT_SLIDE_MILLISECONDS = 20;
const STALLED_MEDIA_MILLISECONDS = 40;
const PROBLEM_CLIP = 'narration/problem.mp3';
const WALKTHROUGH_CLIP = 'narration/walkthrough.mp3';
const LAST_CLIP = 'narration/last.mp3';

const SLIDES = [
  '<section id="cover"><h1>Cover</h1><aside>Cover notes</aside></section>\n',
  `<section id="problem" data-narration="${PROBLEM_CLIP}"><h2>Problem</h2><aside>Problem notes</aside></section>\n`,
  `<section id="walkthrough" data-narration="${WALKTHROUGH_CLIP}"><video src="walkthrough.mp4"></video><aside>Walkthrough notes</aside></section>\n`,
  '<section id="muted"><h2>Muted</h2><aside>Muted notes</aside></section>\n',
  `<section id="last" data-narration="${LAST_CLIP}"><h2>Last</h2><aside>Last notes</aside></section>\n`,
];

// Opens the page in jsdom, whose media elements cannot play, so play() is stood in for: it resolves, or rejects as a browser blocking sound.
function openDeck({
  slides = SLIDES,
  isNarrated = true,
  refusePlayWith = null,
  startAt = 'cover',
  stalledMediaMilliseconds = undefined,
} = {}) {
  const played = [];
  const paused = [];
  const loaded = [];
  const dom = new JSDOM(
    renderDeckPage({
      title: 'Deck',
      slides,
      isNarrated,
      silentSlideMilliseconds: SILENT_SLIDE_MILLISECONDS,
      stalledMediaMilliseconds,
    }),
    {
      url: `https://media.example/pr/301/deck/index.html#${startAt}`,
      runScripts: 'dangerously',
      beforeParse(window) {
        const mediaPrototype = window.HTMLMediaElement.prototype;
        mediaPrototype.play = function play() {
          played.push(this.getAttribute('src'));
          if (!refusePlayWith) return Promise.resolve();
          return Promise.reject(
            new window.DOMException('refused', refusePlayWith),
          );
        };
        mediaPrototype.load = function load() {
          loaded.push(this.getAttribute('src'));
        };
        mediaPrototype.pause = function pause() {
          paused.push(this.getAttribute('src'));
        };
        Object.defineProperty(mediaPrototype, 'currentTime', {
          configurable: true,
          get() {
            return this.startedAt ?? 0;
          },
          set(seconds) {
            this.startedAt = seconds;
          },
        });
      },
    },
  );
  const { document } = dom.window;
  return {
    window: dom.window,
    document,
    played,
    paused,
    loaded,
    currentSlideId: () => document.querySelector('section.is-current').id,
    click: (action) =>
      document.querySelector(`[data-action="${action}"]`).click(),
    pressKey: (key) =>
      document.body.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key, bubbles: true }),
      ),
    endNarration: () =>
      document
        .querySelector('.narration-audio')
        .dispatchEvent(new dom.window.Event('ended')),
    endVideo: () =>
      document
        .querySelector('section.is-current video')
        .dispatchEvent(new dom.window.Event('ended')),
    startVideo: () =>
      document
        .querySelector('section.is-current video')
        .dispatchEvent(new dom.window.Event('play')),
    button: (action) => document.querySelector(`[data-action="${action}"]`),
  };
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function waitForSilentSlide() {
  return new Promise((resolve) =>
    setTimeout(resolve, SILENT_SLIDE_MILLISECONDS * 3),
  );
}

describe('a voiced deck’s player wiring', () => {
  function buildStoryboardForDeck() {
    const inputs = buildInputs();
    return buildStoryboard({
      ...inputs,
      evidence: combineEvidence(
        [WALKTHROUGH_ITEM, API_ITEM, RED_GREEN_ITEM],
        readEvidenceFromComments(inputs.comments),
        HEAD,
      ),
    });
  }

  it('links each voiced slide to its clip, and gives the page the audio controls', () => {
    const page = renderDeck(buildStoryboardForDeck(), {
      narrationClips: { problem: 'narration/abc.mp3' },
    })['index.html'];
    assert.match(
      page,
      /<section id="problem" class="[^"]*" data-narration="narration\/abc.mp3">/,
    );
    assert.match(page, /<section id="change" class="[^"]*">/);
    assert.match(page, /<audio class="narration-audio" preload="none">/);
    assert.match(page, /<button type="button" data-action="play-all"/);
    assert.match(page, /<button type="button" data-action="listen"/);
  });

  it('keeps Listen and Play all together, on a bar that wraps on a phone rather than running off its sides', () => {
    const page = renderDeck(buildStoryboardForDeck(), {
      narrationClips: { problem: 'narration/abc.mp3' },
    })['index.html'];
    const { document } = new JSDOM(page).window;
    const narrationGroup = document.querySelector(
      '.controls > .narration-controls[role="group"]',
    );
    assert.deepEqual(
      [...narrationGroup.querySelectorAll('button')].map(
        (button) => button.dataset.action,
      ),
      ['listen', 'play-all'],
    );
    assert.match(
      page,
      /\.controls,\n\.narration-controls \{\n {2}display: flex;\n {2}flex-wrap: wrap;/,
    );
    assert.match(page, /\.controls \{\n {2}max-width: 100%;/);
    assert.match(
      page,
      new RegExp(`@media \\(max-width: ${NARROW_SCREEN_PIXELS}px\\)`),
    );
  });

  it('offers Play all for a spoken video even with no slide voiced, and says the video has sound', () => {
    const inputs = buildInputs();
    const page = renderDeck(
      buildStoryboard({
        ...inputs,
        evidence: [{ ...WALKTHROUGH_ITEM, isSpoken: true }],
      }),
    )['index.html'];
    const { document } = new JSDOM(page).window;
    assert.ok(document.querySelector('[data-action="play-all"]'));
    assert.ok(document.querySelector('video[data-spoken]'));
    assert.match(page, /Sound on: the video speaks its captions/);
  });

  it('renders a deck with no clips as before: no audio, no play controls', () => {
    const page = renderDeck(buildStoryboardForDeck())['index.html'];
    assert.doesNotMatch(page, /data-narration=/);
    assert.doesNotMatch(page, /<audio/);
    assert.doesNotMatch(page, /<button type="button" data-action="play-all"/);
    assert.match(page, /N shows the speaker notes/);
  });
});

describe('listening to one slide', () => {
  it('shows Listen only on a voiced slide, and plays that slide’s clip', async () => {
    const deck = openDeck();
    assert.equal(deck.currentSlideId(), 'cover');
    assert.equal(deck.button('listen').hidden, true);
    deck.pressKey('ArrowRight');
    assert.equal(deck.button('listen').hidden, false);
    deck.click('listen');
    await settle();
    assert.deepEqual(deck.played, [PROBLEM_CLIP]);
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'true');
    deck.endNarration();
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'false');
    assert.equal(deck.currentSlideId(), 'problem');
  });
});

describe('listening to a slide with a video', () => {
  it('plays the video after the introduction, and stays on the slide', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    deck.click('listen');
    await settle();
    assert.deepEqual(deck.played, [WALKTHROUGH_CLIP]);
    deck.endNarration();
    await settle();
    assert.deepEqual(deck.played, [WALKTHROUGH_CLIP, 'walkthrough.mp4']);
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'true');
    deck.endVideo();
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'false');
    assert.equal(deck.currentSlideId(), 'walkthrough');
  });

  it('is offered on a slide with a spoken video and no introduction', () => {
    const slides = [
      '<section id="spoken"><video src="spoken.mp4" data-spoken></video></section>',
      '<section id="silent"><video src="silent.mp4"></video></section>',
    ];
    const deck = openDeck({ slides, startAt: 'spoken' });
    assert.equal(deck.button('listen').hidden, false);
    deck.pressKey('ArrowRight');
    assert.equal(deck.button('listen').hidden, true);
  });
});

describe('play all', () => {
  it('holds a slide with no clip briefly, then reads each voiced slide and turns when its clip ends', async () => {
    const deck = openDeck();
    deck.click('play-all');
    assert.equal(deck.button('play-all').getAttribute('aria-pressed'), 'true');
    await waitForSilentSlide();
    assert.equal(deck.currentSlideId(), 'problem');
    await settle();
    assert.deepEqual(deck.played, [PROBLEM_CLIP]);
    deck.endNarration();
    assert.equal(deck.currentSlideId(), 'walkthrough');
  });

  it('reads a walkthrough slide’s introduction first, then plays its video, and turns when the video ends', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    deck.click('play-all');
    await settle();
    assert.deepEqual(deck.played, [WALKTHROUGH_CLIP]);
    deck.endNarration();
    await settle();
    assert.deepEqual(deck.played, [WALKTHROUGH_CLIP, 'walkthrough.mp4']);
    assert.equal(deck.currentSlideId(), 'walkthrough');
    deck.endVideo();
    assert.equal(deck.currentSlideId(), 'muted');
  });

  it('cuts the introduction short for a video started by hand, and still turns when it ends', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    deck.click('play-all');
    await settle();
    deck.startVideo();
    assert.ok(deck.paused.includes(WALKTHROUGH_CLIP));
    deck.endNarration();
    assert.equal(deck.currentSlideId(), 'walkthrough');
    deck.endVideo();
    assert.equal(deck.currentSlideId(), 'muted');
  });

  it('reaches the last slide by itself and stops there', async () => {
    const deck = openDeck({ startAt: 'muted' });
    deck.click('play-all');
    await waitForSilentSlide();
    assert.equal(deck.currentSlideId(), 'last');
    await settle();
    deck.endNarration();
    assert.equal(deck.currentSlideId(), 'last');
    assert.equal(deck.button('play-all').getAttribute('aria-pressed'), 'false');
  });

  it('stops when Play all is pressed again', async () => {
    const deck = openDeck();
    deck.pressKey('ArrowRight');
    deck.click('play-all');
    deck.click('play-all');
    await settle();
    assert.ok(deck.paused.includes(PROBLEM_CLIP));
    deck.endNarration();
    assert.equal(deck.currentSlideId(), 'problem');
  });

  it('stops when Listen is pressed while it reads a slide', async () => {
    const deck = openDeck({ startAt: 'problem' });
    deck.click('play-all');
    await settle();
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'true');
    deck.click('listen');
    assert.equal(deck.button('play-all').getAttribute('aria-pressed'), 'false');
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'false');
    assert.ok(deck.paused.includes(PROBLEM_CLIP));
    deck.endNarration();
    assert.equal(deck.currentSlideId(), 'problem');
  });

  it('stops when Listen is pressed after the clip ends while it waits for the video', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    deck.click('play-all');
    await settle();
    deck.endNarration();
    await settle();
    deck.click('listen');
    await settle();
    assert.equal(deck.button('play-all').getAttribute('aria-pressed'), 'false');
    assert.equal(deck.button('listen').getAttribute('aria-pressed'), 'false');
    assert.deepEqual(deck.played, [WALKTHROUGH_CLIP, 'walkthrough.mp4']);
    deck.endVideo();
    assert.equal(deck.currentSlideId(), 'walkthrough');
  });

  it('pauses the walkthrough video it started when it stops', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    deck.click('play-all');
    await settle();
    deck.endNarration();
    await settle();
    deck.click('play-all');
    assert.equal(deck.paused.at(-1), 'walkthrough.mp4');
  });

  it('reads on from a slide moved to by hand, without skipping it', async () => {
    const deck = openDeck({ startAt: 'problem' });
    deck.click('play-all');
    await settle();
    deck.pressKey('End');
    await settle();
    assert.equal(deck.currentSlideId(), 'last');
    assert.deepEqual(deck.played, [PROBLEM_CLIP, LAST_CLIP]);
    deck.pressKey('ArrowLeft');
    assert.equal(deck.currentSlideId(), 'muted');
    assert.equal(deck.button('play-all').getAttribute('aria-pressed'), 'true');
    await waitForSilentSlide();
    assert.equal(deck.currentSlideId(), 'last');
    assert.deepEqual(deck.played, [PROBLEM_CLIP, LAST_CLIP, LAST_CLIP]);
  });
});

describe('with sound blocked', () => {
  it('stops play all, says the words are in the notes, and leaves the keys and notes working', async () => {
    const deck = openDeck({ refusePlayWith: 'NotAllowedError' });
    deck.pressKey('ArrowRight');
    deck.click('play-all');
    await settle();
    await settle();
    const status = deck.document.querySelector('.audio-status');
    assert.equal(status.hidden, false);
    assert.match(status.textContent, /words are in the notes: press N/);
    assert.equal(deck.button('play-all').getAttribute('aria-pressed'), 'false');
    assert.match(
      deck.document.querySelector('section#problem h2').textContent,
      /Problem/,
    );
    deck.pressKey('n');
    assert.equal(deck.document.querySelector('.notes').hidden, false);
    assert.equal(
      deck.document.querySelector('.notes').textContent,
      'Problem notes',
    );
    deck.pressKey('ArrowRight');
    assert.equal(deck.currentSlideId(), 'walkthrough');
  });

  it('plays a video muted, with its captions, where only its sound is blocked', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    const video = deck.document.querySelector('video');
    video.play = () => {
      if (video.muted) {
        deck.played.push('muted video');
        return Promise.resolve();
      }
      return Promise.reject(
        new deck.window.DOMException('refused', 'NotAllowedError'),
      );
    };
    deck.click('play-all');
    await settle();
    deck.endNarration();
    await settle();
    await settle();
    assert.deepEqual(deck.played, [WALKTHROUGH_CLIP, 'muted video']);
    assert.match(
      deck.document.querySelector('.audio-status').textContent,
      /press Tap for sound/,
    );
    const soundButton = deck.document.querySelector('.sound-button');
    assert.equal(soundButton.hidden, false);
    video.play = () => {
      deck.played.push('video with sound');
      return Promise.resolve();
    };
    soundButton.click();
    await settle();
    assert.equal(video.muted, false);
    assert.equal(soundButton.hidden, true);
    assert.equal(deck.played.at(-1), 'video with sound');
    deck.endVideo();
    assert.equal(deck.currentSlideId(), 'muted');
  });

  it('takes the offer of sound down with the slide it was for', async () => {
    const deck = openDeck({ startAt: 'walkthrough' });
    const video = deck.document.querySelector('video');
    video.play = () =>
      video.muted
        ? Promise.resolve()
        : Promise.reject(
            new deck.window.DOMException('refused', 'NotAllowedError'),
          );
    deck.click('play-all');
    await settle();
    deck.endNarration();
    await settle();
    await settle();
    const status = deck.document.querySelector('.audio-status');
    assert.equal(status.hidden, false);
    deck.endVideo();
    assert.equal(deck.currentSlideId(), 'muted');
    assert.equal(status.hidden, true);
    assert.equal(deck.document.querySelector('.sound-button').hidden, true);
  });

  it('moves on in play all past a clip that did not load', async () => {
    const deck = openDeck();
    deck.pressKey('ArrowRight');
    deck.click('play-all');
    await settle();
    deck.document
      .querySelector('.narration-audio')
      .dispatchEvent(new deck.window.Event('error'));
    assert.equal(deck.currentSlideId(), 'walkthrough');
    assert.match(
      deck.document.querySelector('.audio-status').textContent,
      /did not load/,
    );
  });
});

describe('a video that stops loading', () => {
  function waitForStall() {
    return new Promise((resolve) =>
      setTimeout(resolve, STALLED_MEDIA_MILLISECONDS * 2),
    );
  }

  async function playToTheVideo() {
    const deck = openDeck({
      startAt: 'walkthrough',
      stalledMediaMilliseconds: STALLED_MEDIA_MILLISECONDS,
    });
    deck.click('play-all');
    await settle();
    deck.endNarration();
    await settle();
    return deck;
  }

  function tellVideo(deck, eventName) {
    deck.document
      .querySelector('section.is-current video')
      .dispatchEvent(new deck.window.Event(eventName));
  }

  it('is skipped by Play all after a while, saying so', async () => {
    const deck = await playToTheVideo();
    await waitForStall();
    assert.notEqual(deck.currentSlideId(), 'walkthrough');
    assert.ok(deck.paused.includes('walkthrough.mp4'));
    assert.match(
      deck.document.querySelector('.audio-status').textContent,
      /stopped loading/,
    );
  });

  it('is told apart from one paused by hand', async () => {
    const deck = await playToTheVideo();
    tellVideo(deck, 'pause');
    await waitForStall();
    assert.equal(deck.currentSlideId(), 'walkthrough');
  });

  it('is skipped at once when it cannot be read, saying so', async () => {
    const deck = await playToTheVideo();
    tellVideo(deck, 'error');
    assert.equal(deck.currentSlideId(), 'muted');
    const status = deck.document.querySelector('.audio-status');
    assert.equal(status.hidden, false);
    assert.match(status.textContent, /video did not load/);
    deck.pressKey('ArrowRight');
    assert.equal(status.hidden, true);
  });
});

describe('a deck with no clips', () => {
  it('still moves by its keys and buttons and shows the notes', () => {
    const deck = openDeck({ isNarrated: false });
    assert.equal(deck.document.querySelector('.narration-audio'), null);
    deck.pressKey('ArrowRight');
    assert.equal(deck.currentSlideId(), 'problem');
    deck.click('next');
    assert.equal(deck.currentSlideId(), 'walkthrough');
    deck.pressKey('N');
    assert.equal(
      deck.document.querySelector('.notes').textContent,
      'Walkthrough notes',
    );
  });
});
