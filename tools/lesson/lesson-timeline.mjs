// Fits each line's picture to its sound: when every press, outline, zoom and list item happens, in seconds from the line's start.

import { splitSentences } from '../showcase/markdown-text.mjs';
import { FRAMES_PER_SECOND, FRAME_SIZE } from '../showcase/video-encoding.mjs';
import { findPhrasePosition } from './lesson-script.mjs';
import { splitWords } from './word-times.mjs';

export const PAGE_SIZE = { width: 1280, height: 630 };
export const PICTURE_SIZE = {
  width: FRAME_SIZE.width,
  height: (FRAME_SIZE.width / PAGE_SIZE.width) * PAGE_SIZE.height,
};
export const BAR_HEIGHT = FRAME_SIZE.height - PICTURE_SIZE.height;
export const WHOLE_PAGE = { x: 0, y: 0, ...PAGE_SIZE };
export const KEYSTROKE_SECONDS = 0.11;
export const TYPING_SECONDS_AT_MOST = 3;
export const CAMERA_MOVE_SECONDS = 0.9;
export const PRESS_RING_SECONDS = 0.35;

const PAGE_ASPECT = PAGE_SIZE.width / PAGE_SIZE.height;
const VIEW_NARROWEST_PIXELS = 620;
const VIEW_MARGIN_PIXELS = 40;
const VIEW_STILL_CLOSE_ENOUGH = 1.35;
const PAUSE_AFTER_LINE_SECONDS = 0.5;
const PAUSE_AFTER_CHANGE_SECONDS = 0.9;
const PRESS_AFTER_LINE_SECONDS = 0.35;
const PRESS_SHOWS_AFTER_SECONDS = 0.3;
const POINTER_TRAVEL_SECONDS = 0.9;
const POINTER_RESTS_SECONDS = 0.15;
const CAMERA_LEAD_SECONDS = 1.1;
const OUTLINE_LEAD_SECONDS = 0.1;
const LIST_ITEM_LEAD_SECONDS = 0.1;
const OUTPUT_AFTER_COMMAND_SECONDS = 0.8;
const POINTER_STARTS_AWAY = { x: 180, y: 130 };
const POINTER_BESIDE_FIELD = { x: -26, y: 10 };
const BAR_CHARACTERS_AT_MOST = 95;
// Until it plays, a browser draws its controls over the foot of the first picture, where a sentence would be.
const TITLE_ALONE_SECONDS = 1.5;

const ACTION_PLACERS = {
  outline: placeOutline,
  press: placePress,
  choose: placePress,
  change: placeChange,
  goTo: placeChange,
  typeText: placeTyping,
};

const CARD_PICTURES = {
  steps: listStepsPictures,
  terminal: listTerminalPictures,
};

// opening is how the line before left the picture: its view, its pointer and the page state they belong to.
export function composeLine(line, voicing, opening = NOTHING_SHOWN) {
  const place = line.card ? composeCardLine : composePageLine;
  const composed = place(line, voicing, opening);
  const speaksFrom = line.card?.kind === 'title' ? TITLE_ALONE_SECONDS : 0;
  return {
    ...composed,
    speaksFrom,
    frames: Math.ceil((speaksFrom + composed.seconds) * FRAMES_PER_SECOND),
    sentences: startSentencesAt(
      speaksFrom,
      placeSentences(line.say, voicing.wordTimes),
    ),
  };
}

export const NOTHING_SHOWN = {
  view: WHOLE_PAGE,
  pointer: null,
  pageState: null,
};

function composeCardLine(line, voicing, opening) {
  const listPictures = CARD_PICTURES[line.card.kind];
  const pictures = listPictures
    ? listPictures(line, voicing)
    : [{ atSeconds: 0, picture: nameCardPicture(line.id, 0) }];
  return {
    seconds: Math.max(
      voicing.clipSeconds + PAUSE_AFTER_LINE_SECONDS,
      pictures.at(-1).atSeconds + PAUSE_AFTER_CHANGE_SECONDS,
    ),
    pictures,
    camera: [{ atSeconds: 0, view: WHOLE_PAGE, isCut: true }],
    pointer: [],
    presses: [],
    outlines: [],
    closing: { ...opening, view: WHOLE_PAGE },
  };
}

export function nameCardPicture(lineId, state) {
  return `card-${lineId}-${state}`;
}

export function countCardStates(card) {
  if (card.kind === 'steps') return card.items.length + 1;
  if (card.kind === 'terminal') return card.output ? 3 : 2;
  return 1;
}

// Each list item appears as the sentence that names it starts.
function listStepsPictures(line, { wordTimes }) {
  const { items } = line.card;
  const sentenceStarts = findSentenceStarts(line.say, wordTimes).slice(
    -items.length,
  );
  return [
    { atSeconds: 0, picture: nameCardPicture(line.id, 0) },
    ...sentenceStarts.map(({ seconds }, index) => ({
      atSeconds: Math.max(seconds - LIST_ITEM_LEAD_SECONDS, 0),
      picture: nameCardPicture(line.id, index + 1),
    })),
  ];
}

function listTerminalPictures(line, voicing) {
  const [command] = line.actions;
  const typedAt =
    findSpokenSeconds(line.say, command.at, voicing.wordTimes) ?? 0;
  const pictures = [
    { atSeconds: 0, picture: nameCardPicture(line.id, 0) },
    { atSeconds: typedAt, picture: nameCardPicture(line.id, 1) },
  ];
  if (!line.card.output) return pictures;
  const outputAt = findSpokenSeconds(
    line.say,
    command.outputAt,
    voicing.wordTimes,
  );
  return [
    ...pictures,
    {
      atSeconds: Math.max(
        outputAt ?? 0,
        typedAt + OUTPUT_AFTER_COMMAND_SECONDS,
      ),
      picture: nameCardPicture(line.id, 2),
    },
  ];
}

// The line's actions are placed one after another, so none starts before the one ahead of it has shown what it did.
function composePageLine(line, voicing, opening) {
  const isSamePage = line.opening.pageState === opening.pageState;
  const openingView =
    isSamePage && !line.isWholePage ? opening.view : WHOLE_PAGE;
  const composed = {
    voicing,
    say: line.say,
    isWholePage: line.isWholePage,
    freeFromSeconds: 0,
    pageState: line.opening.pageState,
    pictures: [{ atSeconds: 0, picture: line.opening.picture }],
    camera: [{ atSeconds: 0, view: openingView, isCut: true }],
    pointer:
      isSamePage && opening.pointer
        ? [{ atSeconds: 0, point: opening.pointer }]
        : [],
    presses: [],
    outlines: [],
  };
  for (const action of line.actions)
    ACTION_PLACERS[action.verb](composed, action);
  const seconds = Math.max(
    voicing.clipSeconds + PAUSE_AFTER_LINE_SECONDS,
    composed.freeFromSeconds + PAUSE_AFTER_CHANGE_SECONDS,
  );
  return {
    seconds,
    pictures: composed.pictures,
    camera: composed.camera,
    pointer: composed.pointer,
    presses: composed.presses,
    outlines: composed.outlines.map((outline) => ({
      ...outline,
      toSeconds: outline.toSeconds ?? seconds,
    })),
    closing: {
      view: composed.camera.at(-1).view,
      pointer: composed.pointer.at(-1)?.point ?? null,
      pageState: composed.pageState,
    },
  };
}

function placeOutline(composed, action) {
  const atSeconds = chooseStart(composed, action, 0);
  showBeforeAction(composed, action, atSeconds);
  endOpenOutline(composed, atSeconds);
  composed.outlines.push({
    fromSeconds: Math.max(atSeconds - OUTLINE_LEAD_SECONDS, 0),
    toSeconds: null,
    boxes: action.boxes,
  });
  composed.freeFromSeconds = atSeconds;
}

function placePress(composed, action) {
  const { clipSeconds } = composed.voicing;
  const atSeconds = Math.max(
    chooseStart(composed, action, clipSeconds + PRESS_AFTER_LINE_SECONDS),
    composed.freeFromSeconds + POINTER_TRAVEL_SECONDS + POINTER_RESTS_SECONDS,
  );
  showBeforeAction(composed, action, atSeconds);
  endOpenOutline(composed, atSeconds - POINTER_TRAVEL_SECONDS);
  movePointer(
    composed,
    findCentre(action.boxes[0]),
    atSeconds - POINTER_RESTS_SECONDS,
  );
  composed.outlines.push({
    fromSeconds: atSeconds - POINTER_TRAVEL_SECONDS,
    toSeconds: atSeconds + OUTLINE_LEAD_SECONDS,
    boxes: action.boxes,
  });
  composed.presses.push(atSeconds);
  showResult(composed, action, atSeconds + PRESS_SHOWS_AFTER_SECONDS);
}

function placeChange(composed, action) {
  const atSeconds = chooseStart(composed, action, 0);
  endOpenOutline(composed, atSeconds);
  showResult(composed, action, atSeconds);
}

function placeTyping(composed, action) {
  const atSeconds = Math.max(
    chooseStart(composed, action, 0),
    composed.freeFromSeconds + POINTER_TRAVEL_SECONDS,
  );
  const [field] = action.boxes;
  const typingSeconds = Math.min(
    action.text.length * KEYSTROKE_SECONDS,
    TYPING_SECONDS_AT_MOST,
  );
  const typedAt = atSeconds + typingSeconds;
  showBeforeAction(composed, action, atSeconds);
  endOpenOutline(composed, atSeconds - POINTER_TRAVEL_SECONDS);
  movePointer(
    composed,
    {
      x: field.x + field.width + POINTER_BESIDE_FIELD.x,
      y: field.y + field.height + POINTER_BESIDE_FIELD.y,
    },
    atSeconds - POINTER_RESTS_SECONDS,
  );
  composed.outlines.push({
    fromSeconds: atSeconds - POINTER_TRAVEL_SECONDS,
    toSeconds: typedAt,
    boxes: action.boxes,
  });
  for (const { typedCharacters, picture } of action.results) {
    const typedShare = typedCharacters / action.text.length;
    composed.pictures.push({
      atSeconds: atSeconds + typedShare * typingSeconds,
      picture,
    });
  }
  composed.freeFromSeconds = typedAt;
}

function chooseStart(composed, action, secondsWhenUntimed) {
  const spokenSeconds = findSpokenSeconds(
    composed.say,
    action.at,
    composed.voicing.wordTimes,
  );
  return Math.max(
    spokenSeconds ?? secondsWhenUntimed,
    composed.freeFromSeconds,
  );
}

function findSpokenSeconds(say, phrase, wordTimes) {
  if (!phrase) return null;
  return wordTimes[findPhrasePosition(say, phrase)]?.seconds ?? null;
}

// The picture a target was measured on is shown, and the camera is on it, before anything points at the target.
function showBeforeAction(composed, action, atSeconds) {
  const startSeconds = Math.max(
    atSeconds - CAMERA_LEAD_SECONDS,
    composed.freeFromSeconds,
  );
  if (composed.pictures.at(-1).picture !== action.before.picture) {
    composed.pictures.push({
      atSeconds: startSeconds,
      picture: action.before.picture,
    });
  }
  followPageState(composed, action.before, startSeconds);
  if (composed.isWholePage) return;
  const currentView = composed.camera.at(-1).view;
  if (isShownWell(currentView, action.boxes)) return;
  composed.camera.push({
    atSeconds: startSeconds,
    view: findViewOf(action.boxes),
    isCut: false,
  });
}

function showResult(composed, action, atSeconds) {
  const result = action.results.at(-1);
  composed.pictures.push({ atSeconds, picture: result.picture });
  followPageState(composed, result, atSeconds);
  composed.freeFromSeconds = atSeconds;
}

// Another page, dialog or scroll position is a different place, so the picture cuts to the whole of it rather than gliding across.
function followPageState(composed, shot, atSeconds) {
  if (shot.pageState === composed.pageState) return;
  composed.pageState = shot.pageState;
  composed.camera.push({ atSeconds, view: WHOLE_PAGE, isCut: true });
  endOpenOutline(composed, atSeconds);
}

function endOpenOutline(composed, atSeconds) {
  const openOutline = composed.outlines.at(-1);
  if (!openOutline || openOutline.toSeconds !== null) return;
  openOutline.toSeconds = Math.max(atSeconds, openOutline.fromSeconds);
}

function movePointer(composed, point, arrivesAtSeconds) {
  const leavesAtSeconds = Math.max(
    arrivesAtSeconds - POINTER_TRAVEL_SECONDS,
    composed.pointer.at(-1)?.atSeconds ?? 0,
  );
  const from = composed.pointer.at(-1)?.point ?? {
    x: keepWithin(point.x + POINTER_STARTS_AWAY.x, 0, PAGE_SIZE.width),
    y: keepWithin(point.y + POINTER_STARTS_AWAY.y, 0, PAGE_SIZE.height),
  };
  composed.pointer.push(
    { atSeconds: leavesAtSeconds, point: from },
    { atSeconds: arrivesAtSeconds, point },
  );
}

export function findViewOf(boxes) {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const width = Math.min(
    Math.max(
      VIEW_NARROWEST_PIXELS,
      right - left + 2 * VIEW_MARGIN_PIXELS,
      (bottom - top + 2 * VIEW_MARGIN_PIXELS) * PAGE_ASPECT,
    ),
    PAGE_SIZE.width,
  );
  const height = width / PAGE_ASPECT;
  return {
    x: keepWithin((left + right - width) / 2, 0, PAGE_SIZE.width - width),
    y: keepWithin((top + bottom - height) / 2, 0, PAGE_SIZE.height - height),
    width,
    height,
  };
}

function isShownWell(view, boxes) {
  const isInside = boxes.every(
    (box) =>
      box.x >= view.x &&
      box.y >= view.y &&
      box.x + box.width <= view.x + view.width &&
      box.y + box.height <= view.y + view.height,
  );
  return (
    isInside && view.width <= findViewOf(boxes).width * VIEW_STILL_CLOSE_ENOUGH
  );
}

function findCentre(box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function keepWithin(value, lowest, highest) {
  return Math.min(Math.max(value, lowest), highest);
}

function findSentenceStarts(say, wordTimes) {
  let wordsBefore = 0;
  return splitSentences(say).map((sentence) => {
    const seconds = wordTimes[wordsBefore]?.seconds ?? 0;
    wordsBefore += splitWords(sentence).length;
    return { sentence, seconds };
  });
}

function startSentencesAt(speaksFrom, sentences) {
  if (speaksFrom === 0) return sentences;
  return [
    { atSeconds: 0, text: '' },
    ...sentences.map(({ atSeconds, text }) => ({
      atSeconds: speaksFrom + atSeconds,
      text,
    })),
  ];
}

// The bar shows the sentence being said; short ones share it, so it does not flicker.
function placeSentences(say, wordTimes) {
  const placed = [];
  for (const { sentence, seconds } of findSentenceStarts(say, wordTimes)) {
    const shown = placed.at(-1);
    const isRoomLeft =
      shown && shown.text.length + sentence.length < BAR_CHARACTERS_AT_MOST;
    if (isRoomLeft) shown.text += ` ${sentence}`;
    else
      placed.push({
        atSeconds: placed.length === 0 ? 0 : seconds,
        text: sentence,
      });
  }
  return placed;
}

// Everything one frame shows, so two frames that show the same are drawn once.
export function describeFrame(composed, label, seconds) {
  return {
    picture: findLatest(composed.pictures, seconds).picture,
    view: findView(composed.camera, seconds),
    pointer: findPointer(composed.pointer, seconds),
    pressProgress: findPressProgress(composed.presses, seconds),
    outlines: composed.outlines
      .filter(
        (outline) =>
          outline.fromSeconds <= seconds && seconds < outline.toSeconds,
      )
      .flatMap((outline) => outline.boxes),
    label,
    sentence: findLatest(composed.sentences, seconds).text,
  };
}

function findLatest(placed, seconds) {
  return placed.findLast(({ atSeconds }) => atSeconds <= seconds) ?? placed[0];
}

export function findView(camera, seconds) {
  return camera.reduce((view, move) => {
    if (seconds < move.atSeconds) return view;
    const share = move.isCut
      ? 1
      : Math.min((seconds - move.atSeconds) / CAMERA_MOVE_SECONDS, 1);
    return blend(view, move.view, ease(share));
  }, camera[0].view);
}

function findPointer(pointer, seconds) {
  if (pointer.length === 0 || seconds < pointer[0].atSeconds) return null;
  const next = pointer.find(({ atSeconds }) => atSeconds > seconds);
  const last = findLatest(pointer, seconds);
  if (!next) return last.point;
  const share = (seconds - last.atSeconds) / (next.atSeconds - last.atSeconds);
  return blend(last.point, next.point, ease(share));
}

function findPressProgress(presses, seconds) {
  const pressedAt = presses.find(
    (atSeconds) =>
      atSeconds <= seconds && seconds < atSeconds + PRESS_RING_SECONDS,
  );
  return pressedAt === undefined
    ? null
    : (seconds - pressedAt) / PRESS_RING_SECONDS;
}

function ease(share) {
  return share * share * (3 - 2 * share);
}

function blend(from, to, share) {
  return Object.fromEntries(
    Object.keys(from).map((key) => [
      key,
      from[key] + (to[key] - from[key]) * share,
    ]),
  );
}
