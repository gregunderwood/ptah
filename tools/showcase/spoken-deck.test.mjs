import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { renderDeck } from './deck.mjs';
import { speakRecording } from './spoken-recording.mjs';
import {
  NARRATION,
  canPlayInChrome,
  describeVoicelessMachine,
  keepVoicedClip,
  makeTone,
  makeWalkthroughRecording,
  removeFolder,
} from './spoken-recording-fixtures.mjs';
import { buildStoryboard } from './storyboard.mjs';
import {
  HEAD,
  PLAN,
  TERMINAL_ITEM,
  TERMINAL_PLAN_ITEM,
  WALKTHROUGH_ITEM,
  buildInputs,
} from './storyboard-fixtures.mjs';

const INTRODUCTION_SECONDS = 0.8;
const PLAY_THROUGH_TIMEOUT_MILLISECONDS = 30_000;
const STEPS = [
  { colour: 'red', seconds: 0.6, caption: 'First step.' },
  { colour: 'blue', seconds: 0.6, caption: 'Second step.' },
];
const RECORDINGS = [
  { item: WALKTHROUGH_ITEM, file: 'walkthrough', isSpoken: true },
  { item: TERMINAL_ITEM, file: 'terminal', isSpoken: false },
];
const SLIDE_IDS = RECORDINGS.map(({ item }) => item.id);
const [SPOKEN_SLIDE_ID, SILENT_SLIDE_ID] = SLIDE_IDS;
const BROKEN_DECK_PAGE = 'broken.html';
const BROKEN_DECK_SLIDES = [
  { id: 'missing-first', hasClip: false },
  { id: 'heard-after-missing', hasClip: true },
  { id: 'missing-before-video', hasClip: false },
  { id: SPOKEN_SLIDE_ID, hasClip: true },
  { id: SILENT_SLIDE_ID, hasClip: false, isVideoMissing: true },
  { id: 'heard-last', hasClip: true },
];

describe(
  'a deck of videos, played in a browser',
  { skip: !canPlayInChrome() },
  () => {
    let deckDir;
    let browser;

    before(async () => {
      deckDir = mkdtempSync(join(tmpdir(), 'spoken-deck-'));
      for (const recording of RECORDINGS) await makeRecording(recording);
      writeDeck();
      writeBrokenDeck();
      browser = await chromium.launch({ channel: 'chrome' });
    });

    after(async () => {
      await browser?.close();
      removeFolder(deckDir);
    });

    async function makeRecording({ file, isSpoken }) {
      const folder = join(deckDir, file);
      const clipsDir = join(deckDir, `${file}-clips`);
      const machine = describeVoicelessMachine(join(deckDir, 'no-voices'));
      await makeWalkthroughRecording(folder, file, STEPS);
      if (!isSpoken) return;
      for (const step of STEPS) {
        keepVoicedClip(clipsDir, step.caption, 1, machine);
      }
      await speakRecording({
        kindName: 'walkthrough',
        folder,
        clipsDir,
        narration: NARRATION,
        machine,
      });
    }

    function writeDeck() {
      mkdirSync(join(deckDir, 'narration'));
      for (const slideId of SLIDE_IDS) {
        makeTone(join(deckDir, describeClip(slideId)), INTRODUCTION_SECONDS);
      }
      const storyboard = buildVideoStoryboard();
      const videoSlidesOnly = {
        ...storyboard,
        scenes: storyboard.scenes.filter((scene) =>
          SLIDE_IDS.includes(scene.id),
        ),
      };
      const deckFiles = renderDeck(videoSlidesOnly, {
        narrationClips: Object.fromEntries(
          SLIDE_IDS.map((slideId) => [slideId, describeClip(slideId)]),
        ),
      });
      for (const [file, content] of Object.entries(deckFiles)) {
        writeFileSync(join(deckDir, file), content);
      }
    }

    function buildVideoStoryboard() {
      const inputs = buildInputs();
      return buildStoryboard({
        ...inputs,
        plan: { ...PLAN, evidence: [...PLAN.evidence, TERMINAL_PLAN_ITEM] },
        evidence: RECORDINGS.map(({ item, file, isSpoken }) => ({
          ...item,
          commit: HEAD,
          ...(isSpoken ? { isSpoken: true } : {}),
          files: { mp4: `${file}/${file}.mp4`, poster: `${file}/poster-1.png` },
        })),
        comments: [],
      });
    }

    // Missing clips beside good ones, in a page of its own beside the whole deck.
    function writeBrokenDeck() {
      const storyboard = buildVideoStoryboard();
      const plainScene = storyboard.scenes.find(
        (scene) => !SLIDE_IDS.includes(scene.id),
      );
      const scenes = BROKEN_DECK_SLIDES.map(({ id }) => ({
        ...(storyboard.scenes.find((scene) => scene.id === id) ?? plainScene),
        id,
      }));
      const deckFiles = renderDeck(
        { ...storyboard, scenes },
        {
          narrationClips: Object.fromEntries(
            BROKEN_DECK_SLIDES.map(({ id, hasClip }) => [
              id,
              describeClip(hasClip ? SPOKEN_SLIDE_ID : `${id}-missing`),
            ]),
          ),
        },
      );
      const missingVideos = BROKEN_DECK_SLIDES.filter(
        (slide) => slide.isVideoMissing,
      ).map(({ id }) => RECORDINGS.find(({ item }) => item.id === id).file);
      const page = missingVideos.reduce(
        (html, file) => html.replaceAll(`${file}/${file}.mp4`, 'missing.mp4'),
        deckFiles['index.html'],
      );
      writeFileSync(join(deckDir, BROKEN_DECK_PAGE), page);
    }

    function describeClip(slideId) {
      return `narration/${slideId}.mp3`;
    }

    async function openDeckAt(
      slideId,
      openedIn = browser,
      pageFile = 'index.html',
    ) {
      const page = await openedIn.newPage();
      await page.goto(`${pathToFileURL(join(deckDir, pageFile))}#${slideId}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.evaluate(watchMedia);
      return page;
    }

    // Runs in the page: what starts, ends or is shown, in the order it happened, and anything ever heard at once.
    function watchMedia() {
      window.happened = [];
      window.playedTogether = false;
      const media = [...document.querySelectorAll('audio, video')];
      const isPlaying = (medium) =>
        !medium.paused && !medium.ended && medium.currentTime > 0;
      const describeMedium = (medium) =>
        medium.tagName === 'AUDIO'
          ? 'introduction'
          : `${medium.closest('section').id} video`;
      // Not 'playing', which a browser fires again whenever a slow machine makes it rebuffer.
      const moments = { play: 'started', ended: 'ended' };
      for (const [eventName, moment] of Object.entries(moments)) {
        document.addEventListener(
          eventName,
          ({ target }) =>
            window.happened.push(
              `${document.querySelector('section.is-current').id}: ${describeMedium(target)} ${moment}`,
            ),
          true,
        );
      }
      document.addEventListener(
        'timeupdate',
        () => {
          if (media.filter(isPlaying).length > 1) window.playedTogether = true;
        },
        true,
      );
    }

    // Runs in the page: Chrome lets a press count for five seconds, so the introduction is slowed to end after that.
    function outlastPress() {
      document.querySelector('.narration-audio').defaultPlaybackRate = 0.1;
    }

    async function waitUntilReleased(page, action) {
      await page.waitForFunction(
        (selector) =>
          document.querySelector(selector).getAttribute('aria-pressed') ===
          'false',
        `[data-action="${action}"]`,
        { timeout: PLAY_THROUGH_TIMEOUT_MILLISECONDS },
      );
    }

    function describeWholeSlide(slideId) {
      return [
        `${slideId}: introduction started`,
        `${slideId}: introduction ended`,
        `${slideId}: ${slideId} video started`,
        `${slideId}: ${slideId} video ended`,
      ];
    }

    it('plays all: each introduction ends before its video starts, and the slide turns when the video ends, with a silent video too', async () => {
      const page = await openDeckAt(SLIDE_IDS[0]);
      await page.click('[data-action="play-all"]');
      await waitUntilReleased(page, 'play-all');
      assert.deepEqual(
        await page.evaluate(() => window.happened),
        SLIDE_IDS.flatMap(describeWholeSlide),
      );
      assert.equal(await page.evaluate(() => window.playedTogether), false);
      await page.close();
    });

    it('plays all past missing clips and videos, hearing every good clip whole and never two at once', async () => {
      const page = await openDeckAt(
        BROKEN_DECK_SLIDES[0].id,
        browser,
        BROKEN_DECK_PAGE,
      );
      await page.click('[data-action="play-all"]');
      await waitUntilReleased(page, 'play-all');
      const happened = await page.evaluate(() => window.happened);
      const goodSlides = BROKEN_DECK_SLIDES.filter((slide) => slide.hasClip);
      const isOnGoodSlide = (moment) =>
        goodSlides.some(({ id }) => moment.startsWith(`${id}: `));
      assert.deepEqual(
        happened.filter(isOnGoodSlide),
        goodSlides.flatMap(({ id }) =>
          id === SPOKEN_SLIDE_ID
            ? describeWholeSlide(id)
            : describeWholeSlide(id).slice(0, 2),
        ),
      );
      assert.equal(await page.evaluate(() => window.playedTogether), false);
      await page.close();
    });

    it('listens to one slide the same way, and stays on it', async () => {
      const [slideId] = SLIDE_IDS;
      const page = await openDeckAt(slideId);
      await page.click('[data-action="listen"]');
      await waitUntilReleased(page, 'listen');
      assert.deepEqual(
        await page.evaluate(() => window.happened),
        describeWholeSlide(slideId),
      );
      assert.equal(await page.evaluate(() => window.playedTogether), false);
      assert.equal(
        await page.locator('section.is-current').getAttribute('id'),
        slideId,
      );
      await page.close();
    });

    it('sounds its video with no press of its own, in a browser that wants a press for each player as Safari does', async () => {
      const strictBrowser = await chromium.launch({
        channel: 'chrome',
        args: ['--autoplay-policy=user-gesture-required'],
      });
      try {
        const [slideId] = SLIDE_IDS;
        const page = await openDeckAt(slideId, strictBrowser);
        await page.evaluate(outlastPress);
        await page.click('[data-action="listen"]');
        await waitUntilReleased(page, 'listen');
        assert.deepEqual(
          await page.evaluate(() => window.happened),
          describeWholeSlide(slideId),
        );
        const isMuted = await page.evaluate(
          () => document.querySelector('section.is-current video').muted,
        );
        assert.equal(isMuted, false);
      } finally {
        await strictBrowser.close();
      }
    });

    it('never talks over a video started by hand', async () => {
      const [slideId] = SLIDE_IDS;
      const page = await openDeckAt(slideId);
      await page.click('[data-action="listen"]');
      await page.waitForFunction(
        () => document.querySelector('.narration-audio').currentTime > 0,
      );
      await page.evaluate(() =>
        document.querySelector('section.is-current video').play(),
      );
      await waitUntilReleased(page, 'listen');
      assert.deepEqual(await page.evaluate(() => window.happened), [
        `${slideId}: introduction started`,
        `${slideId}: ${slideId} video started`,
        `${slideId}: ${slideId} video ended`,
      ]);
      assert.equal(await page.evaluate(() => window.playedTogether), false);
      await page.close();
    });
  },
);
