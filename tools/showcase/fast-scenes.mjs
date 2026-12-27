// Where a recording plays faster than it was recorded: its time-lapsed waits, and its scenes marked fast, which hold a frame of any caption that would go before it can be read.

import {
  chapterCardMilliseconds,
  chapterCrossfadeMilliseconds,
  dwellMilliseconds,
  fastSceneMilliseconds,
  planFastScene,
} from './pacing.mjs';
import { sortByStart, toOutputMilliseconds } from './walkthrough-timeline.mjs';

// A busy page draws its title card late, so the card can still be up this long after it was due to go.
const LATE_CARD_MILLISECONDS = 500;

export function titleCardMilliseconds(tempo) {
  return chapterCardMilliseconds(tempo) + chapterCrossfadeMilliseconds();
}

// The one list the video, chapters, captions, posters and length warnings are all timed by.
export function listPlayedTimelapses(timeline, tempo) {
  const fastScenes = listFastScenes(timeline, tempo);
  const waits = timeline.timelapses.map((wait) =>
    keepUpWithScene(wait, fastScenes),
  );
  const timelapses = sortByStart([
    ...waits,
    ...fastScenes.flatMap(listStretchesAroundWaits),
  ]);
  return listCaptionHolds(
    timeline.captions,
    fastScenes,
    timelapses,
    tempo,
  ).reduce(holdFrame, timelapses);
}

function listFastScenes(timeline, tempo) {
  return timeline.scenes.flatMap((scene, sceneIndex) => {
    if (!scene.isFast) return [];
    const nextScene = timeline.scenes[sceneIndex + 1];
    const fastScene = planScene(
      {
        fromMilliseconds: scene.fromMilliseconds,
        toMilliseconds: nextScene?.fromMilliseconds ?? timeline.endMilliseconds,
      },
      timeline.timelapses,
      tempo,
    );
    return fastScene ? [fastScene] : [];
  });
}

function planScene(scene, timelapses, tempo) {
  const waits = sortByStart(
    timelapses.filter((timelapse) => isWithin(timelapse, scene)),
  );
  const cardMilliseconds =
    titleCardMilliseconds(tempo) + LATE_CARD_MILLISECONDS;
  const recordedMilliseconds =
    measure(scene) - cardMilliseconds - sum(waits.map(measure));
  const targetMilliseconds =
    fastSceneMilliseconds(tempo) -
    cardMilliseconds -
    sum(waits.map((wait) => measure(wait) / wait.speed));
  const plan = planFastScene(recordedMilliseconds, targetMilliseconds);
  if (!plan) return null;
  return {
    ...scene,
    ...plan,
    waits,
    cardEndsAtMilliseconds: scene.fromMilliseconds + cardMilliseconds,
  };
}

// A wait inside a fast scene is squeezed once, never slower than the scene around it.
function keepUpWithScene(wait, fastScenes) {
  const scene = fastScenes.find((fastScene) => isWithin(wait, fastScene));
  if (!scene) return wait;
  return { ...wait, speed: Math.max(wait.speed, scene.speed) };
}

function listStretchesAroundWaits(scene) {
  const starts = [
    scene.cardEndsAtMilliseconds,
    ...scene.waits.map((wait) => wait.toMilliseconds),
  ];
  const ends = [
    ...scene.waits.map((wait) => wait.fromMilliseconds),
    scene.toMilliseconds,
  ];
  return starts
    .map((start, index) => ({
      fromMilliseconds: Math.max(start, scene.cardEndsAtMilliseconds),
      toMilliseconds: ends[index],
      speed: scene.speed,
      label: scene.label,
      badgeSpot: 'corner',
      isFastScene: true,
    }))
    .filter((stretch) => measure(stretch) > 0);
}

function listCaptionHolds(captions, fastScenes, timelapses, tempo) {
  return captions
    .filter((caption) => fastScenes.some((scene) => isWithin(caption, scene)))
    .map((caption) => planCaptionHold(caption, timelapses, tempo))
    .filter((hold) => hold.heldMilliseconds > 0);
}

// The recorder pauses while a caption is read, so where that pause ends the caption is up and nothing is moving.
function planCaptionHold(caption, timelapses, tempo) {
  const readingMilliseconds = dwellMilliseconds(caption.text, tempo);
  const playedMilliseconds =
    toOutputMilliseconds(caption.toMilliseconds, timelapses) -
    toOutputMilliseconds(caption.fromMilliseconds, timelapses);
  return {
    atMilliseconds: caption.fromMilliseconds + readingMilliseconds,
    heldMilliseconds: readingMilliseconds - playedMilliseconds,
  };
}

// The stretch is cut where the frame holds: the first part ends on that frame, and the rest plays on after it.
function holdFrame(timelapses, { atMilliseconds, heldMilliseconds }) {
  return timelapses.flatMap((timelapse) => {
    const isHeld =
      timelapse.fromMilliseconds < atMilliseconds &&
      atMilliseconds < timelapse.toMilliseconds;
    if (!isHeld) return [timelapse];
    return [
      { ...timelapse, toMilliseconds: atMilliseconds, heldMilliseconds },
      { ...timelapse, fromMilliseconds: atMilliseconds },
    ];
  });
}

function isWithin(stretch, scene) {
  return (
    stretch.fromMilliseconds >= scene.fromMilliseconds &&
    stretch.toMilliseconds <= scene.toMilliseconds
  );
}

function measure(stretch) {
  return stretch.toMilliseconds - stretch.fromMilliseconds;
}

function sum(numbers) {
  return numbers.reduce((total, number) => total + number, 0);
}
