// The page a deck is published as: every slide in one file, shown one at a time, and printed one a page.

export const DECK_PAGE_FILE = 'index.html';
export const DECK_STYLESHEET_FILE = 'deck.css';
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;
// Play all holds a slide with nothing to play this long, so the cover and any muted slide can still be read.
export const SILENT_SLIDE_MILLISECONDS = 4000;
// A video or clip that makes no progress for this long is skipped, so Play all never waits on it for ever.
export const STALLED_MEDIA_MILLISECONDS = 15_000;
export const NARROW_SCREEN_PIXELS = 480;

// Inter and JetBrains Mono are the reel player's faces; Space Grotesk is the deck's headline face.
export const DECK_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=JetBrains+Mono:wght@400;600&family=Space+Grotesk:wght@400..700&display=swap';

const PLAYER_CSS = `:root {
  --player-ink: #0f151e;
  --player-panel: #18212d;
  --player-text: #f4f6f8;
  --player-muted: #a9b4c2;
  --player-accent: #f2b33d;
  --slide-scale: 0.5;
}

html,
body {
  margin: 0;
  background: var(--player-ink);
  color: var(--player-text);
}

.player {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 16px;
  box-sizing: border-box;
}

.stage {
  position: relative;
  width: calc(${SLIDE_WIDTH}px * var(--slide-scale));
  height: calc(${SLIDE_HEIGHT}px * var(--slide-scale));
  overflow: hidden;
  border-radius: 8px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
  touch-action: pan-y;
}

.stage > section {
  position: absolute;
  top: 0;
  left: 0;
  transform: scale(var(--slide-scale));
  transform-origin: 0 0;
}

.stage > section:not(.is-current) {
  display: none;
}

section > aside {
  display: none;
}

.controls,
.narration-controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 12px;
}

.controls {
  max-width: 100%;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 15px;
}

.controls button {
  min-width: 44px;
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid #2b3747;
  border-radius: 8px;
  background: var(--player-panel);
  color: var(--player-text);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}

.controls button:focus-visible {
  outline: 2px solid var(--player-accent);
  outline-offset: 2px;
}

.controls button[aria-pressed='true'] {
  border-color: var(--player-accent);
  color: var(--player-accent);
}

.controls .narration-controls button {
  padding: 0 22px;
  border-color: var(--player-accent);
  background: var(--player-accent);
  color: var(--player-ink);
  font-weight: 600;
}

.controls .narration-controls button[aria-pressed='true'] {
  background: var(--player-panel);
  color: var(--player-accent);
}

.position {
  min-width: 72px;
  text-align: center;
  color: var(--player-muted);
  font-variant-numeric: tabular-nums;
}

.sound-button {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  min-height: 56px;
  padding: 0 28px;
  border: 0;
  border-radius: 999px;
  background: var(--player-accent);
  color: var(--player-ink);
  font: 600 20px 'Inter', system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}

.sound-button[hidden] {
  display: none;
}

.sound-button:focus-visible {
  outline: 3px solid var(--player-text);
  outline-offset: 2px;
}

.audio-status {
  margin: 0;
  color: var(--player-muted);
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 15px;
}

.notes {
  width: min(100%, 960px);
  box-sizing: border-box;
  padding: 16px 20px;
  border-radius: 8px;
  background: var(--player-panel);
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 17px;
  line-height: 1.5;
}

.keys {
  color: var(--player-muted);
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 13px;
}

@media (max-width: ${NARROW_SCREEN_PIXELS}px) {
  .controls,
  .narration-controls {
    gap: 8px;
  }

  .controls button {
    padding: 0 12px;
  }

  .position {
    min-width: 56px;
  }
}

@media print {
  @page {
    size: ${SLIDE_WIDTH}px ${SLIDE_HEIGHT}px;
    margin: 0;
  }

  html,
  body {
    background: none;
  }

  .player {
    display: block;
    padding: 0;
  }

  .stage {
    width: auto;
    height: auto;
    overflow: visible;
    border-radius: 0;
    box-shadow: none;
  }

  .stage > section,
  .stage > section:not(.is-current) {
    position: relative;
    display: flex;
    transform: none;
    break-after: page;
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }

  .controls,
  .sound-button,
  .audio-status,
  .notes,
  .keys {
    display: none;
  }
}
`;

const NARRATION_CONTROLS = `<span class="narration-controls" role="group" aria-label="Narration">
<button type="button" data-action="listen" aria-pressed="false" hidden>▶ Listen</button>
<button type="button" data-action="play-all" aria-pressed="false">▶ Play all</button>
</span>
`;

const SOUND_BUTTON = `<button type="button" class="sound-button" hidden>Tap for sound</button>
`;

const NARRATION_ELEMENTS = `<audio class="narration-audio" preload="none"></audio>
<p class="audio-status" role="status" hidden></p>
`;

export function renderDeckPage({
  title,
  slides,
  isNarrated = false,
  silentSlideMilliseconds = SILENT_SLIDE_MILLISECONDS,
  stalledMediaMilliseconds = STALLED_MEDIA_MILLISECONDS,
}) {
  const keysHelp = isNarrated
    ? 'Arrow keys or a swipe move between slides; Listen reads this slide aloud, then plays its video, and Play all does so for the whole deck; N shows the speaker notes; print to save a PDF.'
    : 'Arrow keys or a swipe move between slides; N shows the speaker notes; print to save a PDF.';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="${DECK_FONTS_URL}">
<link rel="stylesheet" href="${DECK_STYLESHEET_FILE}">
<style>
${PLAYER_CSS}</style>
</head>
<body>
<main class="player">
<div class="stage" aria-roledescription="slide deck" aria-live="polite">
${slides.join('')}${isNarrated ? SOUND_BUTTON : ''}</div>
<nav class="controls" aria-label="Slides">
<button type="button" data-action="previous" aria-label="Previous slide">←</button>
<span class="position" aria-live="polite"></span>
<button type="button" data-action="next" aria-label="Next slide">→</button>
<button type="button" data-action="notes" aria-pressed="false">Notes</button>
${isNarrated ? NARRATION_CONTROLS : ''}</nav>
${isNarrated ? NARRATION_ELEMENTS : ''}<div class="notes" hidden></div>
<p class="keys">${keysHelp}</p>
</main>
<script>
(${runDeckPlayer.toString()})(${SLIDE_WIDTH}, ${SLIDE_HEIGHT}, ${silentSlideMilliseconds}, ${stalledMediaMilliseconds});
</script>
</body>
</html>
`;
}

// Runs in the browser, serialized into the page, so it can use nothing from this module.
export function runDeckPlayer(
  slideWidth,
  slideHeight,
  silentSlideMilliseconds,
  stalledMediaMilliseconds,
) {
  const SWIPE_PIXELS_AT_LEAST = 50;
  const NEXT_KEYS = ['ArrowRight', 'ArrowDown', 'PageDown', ' '];
  const PREVIOUS_KEYS = ['ArrowLeft', 'ArrowUp', 'PageUp'];
  const VIDEO_KEYS = [' ', 'ArrowLeft', 'ArrowRight'];
  const NOTES_KEYS = ['n', 'N'];
  const stage = document.querySelector('.stage');
  const slides = [...stage.querySelectorAll(':scope > section')];
  const position = document.querySelector('.position');
  const notes = document.querySelector('.notes');
  const notesButton = document.querySelector('[data-action="notes"]');
  const narrationAudio = document.querySelector('.narration-audio');
  const listenButton = document.querySelector('[data-action="listen"]');
  const playAllButton = document.querySelector('[data-action="play-all"]');
  const audioStatus = document.querySelector('.audio-status');
  const soundButton = document.querySelector('.sound-button');
  const AUDIO_BLOCKED_MESSAGE =
    'This browser blocked the sound, so the words are in the notes: press N.';
  const CLIP_MISSING_MESSAGE =
    'This slide’s narration did not load; its words are in the notes.';
  const VIDEO_MUTED_MESSAGE =
    'This browser blocked the video’s sound: press Tap for sound on the video.';
  const VIDEO_MISSING_MESSAGE = 'The video did not load, so it was skipped.';
  const MEDIA_STALLED_MESSAGE =
    'The sound or video stopped loading, so the rest of it was skipped.';
  const videosMutedHere = new Set();
  let currentIndex = findSlideIndex(window.location.hash.slice(1));
  let swipeStartX = null;
  let isPlayingAll = false;
  let slidesToPlay = [];
  let silentSlideTimer = null;
  let stalledMediaTimer = null;
  let hasUnlockedSound = false;
  let playingMedia = null;
  let playingTurn = 0;
  let mediaToPlayNext = [];

  function findSlideIndex(slideId) {
    const index = slides.findIndex((slide) => slide.id === slideId);
    return Math.max(index, 0);
  }

  function fitStageToWindow() {
    const controlsHeight =
      document.querySelector('.controls').offsetHeight +
      document.querySelector('.keys').offsetHeight +
      (notes.hidden ? 0 : notes.offsetHeight);
    const room = {
      width: document.documentElement.clientWidth - 32,
      height: window.innerHeight - controlsHeight - 64,
    };
    const scale = Math.min(room.width / slideWidth, room.height / slideHeight);
    document.documentElement.style.setProperty(
      '--slide-scale',
      String(Math.max(scale, 0.1)),
    );
  }

  function showSlide(index) {
    currentIndex = Math.min(Math.max(index, 0), slides.length - 1);
    slides.forEach((slide, slideIndex) => {
      const isCurrent = slideIndex === currentIndex;
      slide.classList.toggle('is-current', isCurrent);
      if (!isCurrent) pauseVideos(slide);
    });
    const currentSlide = slides[currentIndex];
    position.textContent = `${currentIndex + 1} / ${slides.length}`;
    notes.textContent = currentSlide.querySelector('aside')?.textContent ?? '';
    window.history.replaceState(null, '', `#${currentSlide.id}`);
    stopMedia();
    if (isPlayingAll) playCurrentSlide();
  }

  function pauseVideos(slide) {
    slide.querySelectorAll('video').forEach((video) => video.pause());
  }

  function hasNarration(slide) {
    return Boolean(narrationAudio && slide.dataset.narration);
  }

  function hasSomethingToHear(slide) {
    return hasNarration(slide) || Boolean(slide.querySelector('[data-spoken]'));
  }

  function setPressed(button, isPressed) {
    button?.setAttribute('aria-pressed', String(isPressed));
  }

  function showAudioStatus(message) {
    audioStatus.textContent = message;
    audioStatus.hidden = false;
  }

  function stopMedia() {
    clearTimeout(silentSlideTimer);
    if (!narrationAudio) return;
    audioStatus.hidden = true;
    mediaToPlayNext = [];
    const stoppedMedia = playingMedia;
    markPlaying(null);
    stoppedMedia?.pause();
    listenButton.hidden = !hasSomethingToHear(slides[currentIndex]);
  }

  function markPlaying(media) {
    playingMedia = media;
    playingTurn += 1;
    setPressed(listenButton, media !== null);
    hideSoundOffer();
    watchForStall();
  }

  function hideSoundOffer() {
    if (soundButton.hidden) return;
    soundButton.hidden = true;
    audioStatus.hidden = true;
  }

  // What was skipped is said once the deck has moved on, since a new slide clears the message of the one before.
  function skipStalledMedia() {
    const stalledMedia = playingMedia;
    playNextMedia();
    stalledMedia.pause();
    showAudioStatus(MEDIA_STALLED_MESSAGE);
  }

  function watchForStall() {
    clearTimeout(stalledMediaTimer);
    if (!playingMedia) return;
    stalledMediaTimer = setTimeout(skipStalledMedia, stalledMediaMilliseconds);
  }

  // Safari sounds a player only once it was loaded or played inside a press, so the first press loads every one.
  function unlockSound() {
    if (hasUnlockedSound) return;
    hasUnlockedSound = true;
    listAllMedia().forEach((media) => media.load());
  }

  function listAllMedia() {
    return [narrationAudio, ...stage.querySelectorAll('video')];
  }

  // One paused by hand is waiting for its viewer, not stalled.
  function watchProgress(media) {
    const watchWhilePlaying = () => {
      if (media === playingMedia) watchForStall();
    };
    media.addEventListener('play', watchWhilePlaying);
    media.addEventListener('timeupdate', watchWhilePlaying);
    media.addEventListener('pause', () => {
      if (media === playingMedia) clearTimeout(stalledMediaTimer);
    });
  }

  // In the order they play: the introduction first, then each video from its start, so two voices never overlap.
  function cueMedia(slide) {
    pauseVideos(slide);
    const videos = [...slide.querySelectorAll('video')];
    videos.forEach((video) => {
      video.currentTime = 0;
      video.preload = 'auto';
      if (videosMutedHere.delete(video)) video.muted = false;
    });
    if (!hasNarration(slide)) return videos;
    narrationAudio.src = slide.dataset.narration;
    return [narrationAudio, ...videos];
  }

  function playCurrentSlide() {
    mediaToPlayNext = cueMedia(slides[currentIndex]);
    if (mediaToPlayNext.length === 0) {
      silentSlideTimer = setTimeout(
        moveOnWhilePlayingAll,
        silentSlideMilliseconds,
      );
      return;
    }
    playNextMedia();
  }

  function playNextMedia() {
    const nextMedia = mediaToPlayNext.shift() ?? null;
    markPlaying(nextMedia);
    if (nextMedia) playMedia(nextMedia);
    else if (isPlayingAll) moveOnWhilePlayingAll();
  }

  // Every introduction shares one player, and a clip that does not load fails twice, so a refusal counts only in the turn it was for.
  function playMedia(media) {
    const turn = playingTurn;
    const isStillItsTurn = () => turn === playingTurn;
    Promise.resolve()
      .then(() => {
        if (isStillItsTurn()) return media.play();
      })
      .catch((error) => {
        if (isStillItsTurn()) handleRefusedMedia(media, error);
      });
  }

  function isAudioBlocked(error) {
    return error?.name === 'NotAllowedError';
  }

  function isInterrupted(error) {
    return error?.name === 'AbortError';
  }

  function handleRefusedMedia(media, error) {
    if (isInterrupted(error)) return;
    if (!isAudioBlocked(error)) {
      skipBrokenMedia(media);
      return;
    }
    if (media === narrationAudio) {
      stopPlaying();
      showAudioStatus(AUDIO_BLOCKED_MESSAGE);
      return;
    }
    playMuted(media);
  }

  function skipBrokenMedia(media) {
    if (media !== playingMedia) return;
    finishMedia(media);
    showAudioStatus(
      media === narrationAudio ? CLIP_MISSING_MESSAGE : VIDEO_MISSING_MESSAGE,
    );
  }

  // A silent video may play where one with sound may not, and its captions still show.
  function playMuted(video) {
    if (video.muted) {
      finishMedia(video);
      return;
    }
    video.muted = true;
    videosMutedHere.add(video);
    showAudioStatus(VIDEO_MUTED_MESSAGE);
    soundButton.hidden = false;
    playMedia(video);
  }

  function turnSoundOn() {
    const video = playingMedia;
    hideSoundOffer();
    videosMutedHere.delete(video);
    video.muted = false;
    playMedia(video);
  }

  function finishMedia(media) {
    if (media === playingMedia) playNextMedia();
  }

  // A video started by hand cuts the introduction short rather than talking over it.
  function handleVideoStarted(video) {
    if (playingMedia !== narrationAudio) return;
    mediaToPlayNext = mediaToPlayNext.filter((media) => media !== video);
    markPlaying(video);
    narrationAudio.pause();
  }

  function toggleListening() {
    if (playingMedia || isPlayingAll) {
      stopPlaying();
      return;
    }
    audioStatus.hidden = true;
    unlockSound();
    playCurrentSlide();
  }

  function moveOnWhilePlayingAll() {
    const nextSlide = slidesToPlay.find(
      (slide) => slides.indexOf(slide) > currentIndex,
    );
    if (nextSlide) showSlide(slides.indexOf(nextSlide));
    else stopPlaying();
  }

  function startPlayingAll(chosenSlides) {
    stopMedia();
    unlockSound();
    slidesToPlay = chosenSlides;
    isPlayingAll = true;
    setPressed(playAllButton, true);
    audioStatus.hidden = true;
    playCurrentSlide();
  }

  function stopPlaying() {
    isPlayingAll = false;
    setPressed(playAllButton, false);
    stopMedia();
  }

  function togglePlayingAll() {
    if (isPlayingAll) stopPlaying();
    else startPlayingAll(slides);
  }

  if (narrationAudio) {
    narrationAudio.addEventListener('ended', () => finishMedia(narrationAudio));
    narrationAudio.addEventListener('error', () => {
      if (!narrationAudio.getAttribute('src')) return;
      skipBrokenMedia(narrationAudio);
    });
    stage.querySelectorAll('video').forEach((video) => {
      video.addEventListener('ended', () => finishMedia(video));
      video.addEventListener('error', () => skipBrokenMedia(video));
      video.addEventListener('play', () => handleVideoStarted(video));
    });
    listAllMedia().forEach(watchProgress);
    soundButton.addEventListener('click', turnSoundOn);
  }

  function toggleNotes() {
    notes.hidden = !notes.hidden;
    notesButton.setAttribute('aria-pressed', String(!notes.hidden));
    fitStageToWindow();
  }

  function isKeyForFocusedControl(event) {
    if (event.target.closest('video')) return VIDEO_KEYS.includes(event.key);
    return event.target.closest('button') && event.key === ' ';
  }

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (isKeyForFocusedControl(event)) return;
    if (NEXT_KEYS.includes(event.key)) showSlide(currentIndex + 1);
    else if (PREVIOUS_KEYS.includes(event.key)) showSlide(currentIndex - 1);
    else if (event.key === 'Home') showSlide(0);
    else if (event.key === 'End') showSlide(slides.length - 1);
    else if (NOTES_KEYS.includes(event.key)) toggleNotes();
    else return;
    event.preventDefault();
  });

  function startsOnVideo(event) {
    return Boolean(event.target.closest('video'));
  }

  function forgetSwipe() {
    swipeStartX = null;
  }

  stage.addEventListener('pointerdown', (event) => {
    forgetSwipe();
    if (startsOnVideo(event)) return;
    swipeStartX = event.clientX;
  });
  stage.addEventListener('pointercancel', forgetSwipe);
  stage.addEventListener('pointerleave', forgetSwipe);
  stage.addEventListener('pointerup', (event) => {
    if (swipeStartX === null) return;
    const swipeDistance = event.clientX - swipeStartX;
    swipeStartX = null;
    if (Math.abs(swipeDistance) < SWIPE_PIXELS_AT_LEAST) return;
    showSlide(currentIndex + (swipeDistance < 0 ? 1 : -1));
  });

  document.querySelector('.controls').addEventListener('click', (event) => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'next') showSlide(currentIndex + 1);
    if (action === 'previous') showSlide(currentIndex - 1);
    if (action === 'notes') toggleNotes();
    if (action === 'listen') toggleListening();
    if (action === 'play-all') togglePlayingAll();
  });

  window.addEventListener('hashchange', () =>
    showSlide(findSlideIndex(window.location.hash.slice(1))),
  );
  window.addEventListener('resize', fitStageToWindow);
  fitStageToWindow();
  showSlide(currentIndex);
}
