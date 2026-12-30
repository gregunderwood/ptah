import { expect } from '@playwright/test';
import {
  chapterCardMilliseconds,
  dwellMilliseconds,
  emphasisHoldMilliseconds,
  glideMilliseconds,
  hoverMilliseconds,
  planTimelapse,
  planTyping,
  scrollMilliseconds,
} from '../showcase/pacing.mjs';
import { coverBoxes } from '../showcase/camera-view.mjs';
import { findCaptionBandPixels } from '../showcase/caption-placement.mjs';
import {
  findRestingPoint,
  isCursorOver,
} from '../showcase/cursor-placement.mjs';
import { CaptionStage } from './caption-stage.mjs';
import { CAMERA_MOVE_MILLISECONDS } from './close-ups.mjs';
import { renderCursor, renderSpotlight } from './overlays.mjs';
import { scrollIntoViewSmoothly } from './smooth-scroll.mjs';
import { setTimeout as pause } from 'node:timers/promises';

const SETTLE_CHECK_MILLISECONDS = 50;
const SETTLE_AT_MOST_MILLISECONDS = 2000;
// Playwright reads a timeout of 0 as no limit.
const NO_LIMIT = 0;
const SHORTEST_TIMEOUT_MILLISECONDS = 1;
const TIMEOUT_IN_MESSAGE =
  /(^Timeout: +|: Timeout |Expect "\w+" .* with timeout )[\d.]+ms/gm;

function findTimeLeftOf(timeoutMilliseconds, spentMilliseconds) {
  if (timeoutMilliseconds === NO_LIMIT) return NO_LIMIT;
  return Math.max(
    timeoutMilliseconds - spentMilliseconds,
    SHORTEST_TIMEOUT_MILLISECONDS,
  );
}

// Playwright names the time that was left, which the script never gave.
function nameStepTimeout(error, timeoutMilliseconds) {
  const nameTimeout = (words) =>
    words?.replace(TIMEOUT_IN_MESSAGE, `$1${timeoutMilliseconds}ms`);
  const { message, stack } = error;
  error.message = nameTimeout(message);
  error.stack = nameTimeout(stack);
  return error;
}

function distanceBetween(from, to) {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function centreOf(box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function hasTarget(step) {
  return step !== undefined && 'target' in step;
}

// A native select's list is drawn by the browser, outside the page, so its option is chosen rather than clicked.
async function isNativeSelect(select) {
  return (await select.evaluate((element) => element.tagName)) === 'SELECT';
}

function hasViewChanged(before, after) {
  return after.url !== before.url || after.hasDialog !== before.hasDialog;
}

// Plays a walkthrough's scenes on the page at reading pace, noting when each thing happens for the finished video.
export class Director {
  timeline = {
    chapters: [],
    captions: [],
    captionPlacements: [],
    timelapses: [],
    zooms: [],
    drawnLaterCaptions: [],
    actions: [],
    scenes: [],
    endMilliseconds: 0,
  };
  cursorPoint;
  cursorOverlay = null;
  viewChangedAtMilliseconds = null;
  zoom = null;
  caption;
  players = {
    caption: (step, nextStep) => this.playCaption(step, nextStep),
    click: (step) =>
      this.pointAndClick(step.target(this.page), {
        isNavigating: step.isNavigating,
      }),
    type: (step) => this.playType(step),
    choose: (step) => this.playChoose(step),
    waitFor: (step) => this.playWaitFor(step),
    emphasis: (step) => this.playEmphasis(step),
  };

  page;
  tempo;
  elapsedMilliseconds;
  pageParts;

  constructor(page, tempo, elapsedMilliseconds, pageParts) {
    this.page = page;
    this.tempo = tempo;
    this.elapsedMilliseconds = elapsedMilliseconds;
    this.pageParts = pageParts;
    this.cursorPoint = pageParts.startingCursorPoint;
    this.caption = new CaptionStage(page, tempo, elapsedMilliseconds, (page) =>
      pageParts.findOpenDialog(page),
    );
  }

  async play(scenes) {
    for (const scene of scenes) await this.playScene(scene);
    this.timeline.endMilliseconds = this.elapsedMilliseconds();
    this.timeline.captions = this.caption.listCaptions();
    this.timeline.captionPlacements = this.caption.listPlacements();
    this.timeline.drawnLaterCaptions = this.caption.listDrawnLater();
    return this.timeline;
  }

  async playScene(scene) {
    const fromMilliseconds = this.elapsedMilliseconds();
    this.caption.isDrawnLater = scene.steps.some((step) => step.zoom);
    await this.showChapter(scene);
    for (const [index, step] of scene.steps.entries()) {
      await this.playStep(step, scene.steps[index + 1]);
    }
    await this.caption.hide();
    this.timeline.scenes.push({
      title: scene.title,
      fromMilliseconds,
      toMilliseconds: this.elapsedMilliseconds(),
      ...(scene.isFast ? { isFast: true } : {}),
    });
  }

  async showChapter(scene) {
    this.timeline.chapters.push({
      title: scene.title,
      description: scene.description,
      atMilliseconds: this.elapsedMilliseconds(),
    });
    await this.page.screencast.showChapter(scene.title, {
      description: scene.description,
      duration: chapterCardMilliseconds(this.tempo),
    });
  }

  async playStep(step, nextStep) {
    const startedAtMilliseconds = this.elapsedMilliseconds();
    const player = this.players[step.verb];
    this.zoom = null;
    if (await this.isZoomedFromStart(step, nextStep)) {
      await this.startZoom(step, nextStep);
    }
    const plannedMilliseconds = await player(step, nextStep);
    if (this.zoom) this.endZoom();
    this.timeline.actions.push({
      verb: step.verb,
      startedAtMilliseconds,
      endedAtMilliseconds: this.elapsedMilliseconds(),
      plannedMilliseconds,
    });
  }

  // A caption is there to be read at once, so it never waits for a part that is still to appear. A wait zooms by itself, within its own timeout.
  async isZoomedFromStart(step, nextStep) {
    if (!step.zoom || step.verb === 'waitFor') return false;
    if (step.verb !== 'caption') return true;
    const isOnPage = await (
      await this.findZoomTarget(step, nextStep)
    ).isVisible();
    if (!isOnPage) {
      console.warn(
        `warning: what the caption "${step.text}" zooms on is not on the page yet, so the whole page is shown with it`,
      );
    }
    return isOnPage;
  }

  // The page is scrolled first, so the picture moves in on where the part will stay.
  async startZoom(step, nextStep) {
    const box = await this.bringIntoView(
      await this.findZoomTarget(step, nextStep),
    );
    await this.waitForPageToSettle();
    this.openZoom([box]);
  }

  openZoom(boxes) {
    this.viewChangedAtMilliseconds = null;
    this.zoom = { boxes, fromMilliseconds: this.elapsedMilliseconds() };
  }

  findZoomTarget(step, nextStep) {
    if (typeof step.zoom === 'function') return step.zoom(this.page);
    const subject = step.verb === 'caption' ? nextStep : step;
    return subject.target
      ? subject.target(this.page)
      : this.pageParts.findSelect(this.page, subject.field);
  }

  // A press that opens another page or a dialog ends its close-up there, since what it showed has gone.
  endZoom() {
    const { boxes, fromMilliseconds } = this.zoom;
    this.timeline.zooms.push({
      box: coverBoxes(boxes),
      fromMilliseconds,
      toMilliseconds:
        this.viewChangedAtMilliseconds ?? this.elapsedMilliseconds(),
    });
  }

  async playCaption(step, nextStep) {
    await this.waitForPageToSettle();
    const subjectBox = await this.bringSubjectIntoView(nextStep);
    await this.caption.show(step.text, subjectBox);
    const dwell = dwellMilliseconds(step.text, this.tempo);
    await pause(dwell);
    return { dwell };
  }

  // A caption describes the step after it, so that step's target is on screen while it is read.
  async bringSubjectIntoView(nextStep) {
    if (!hasTarget(nextStep)) return null;
    const subject = nextStep.target(this.page);
    const isOnPage = await subject.isVisible();
    return isOnPage ? this.bringIntoView(subject) : null;
  }

  async playType(step) {
    const field = step.target(this.page);
    const planned = await this.pointAndClick(field);
    const typing = planTyping(step.text, this.tempo);
    await field.fill('');
    if (typing.method === 'paste') {
      await field.fill(step.text);
      return planned;
    }
    for (const [index, character] of [...step.text].entries()) {
      await this.page.keyboard.type(character);
      await pause(typing.keystrokeDelays[index]);
    }
    const typingMilliseconds = typing.keystrokeDelays.reduce(
      (total, delay) => total + delay,
      0,
    );
    return { ...planned, typing: typingMilliseconds };
  }

  async playChoose(step) {
    const select = await this.pageParts.findSelect(this.page, step.field);
    if (await isNativeSelect(select)) {
      return this.pointAndAct(select, () =>
        select.selectOption({ label: step.option }),
      );
    }
    const openSelect = await this.pointAndClick(select);
    const pickOption = await this.pointAndClick(
      await this.pageParts.findOption(this.page, step.option),
    );
    return {
      glide: openSelect['glide'] + pickOption['glide'],
      hover: openSelect['hover'] + pickOption['hover'],
    };
  }

  // The wait is watched where it happens, a time-lapse too, under the caption that says what is happening.
  async playWaitFor(step) {
    const target = step.target(this.page);
    const fromMilliseconds = await this.waitUntilShowing(target, step).catch(
      (error) => {
        throw nameStepTimeout(error, step.timeoutMilliseconds);
      },
    );
    const toMilliseconds = this.elapsedMilliseconds();
    await this.keepInCloseUp(target);
    const timelapse = step.isTimelapse
      ? planTimelapse(toMilliseconds - fromMilliseconds)
      : null;
    if (timelapse) {
      this.timeline.timelapses.push({
        fromMilliseconds,
        toMilliseconds,
        speed: timelapse.speed,
        label: timelapse.label,
      });
    }
    const hold = await this.holdShortCloseUp();
    return { realWait: toMilliseconds - fromMilliseconds, hold };
  }

  // A wait that is over at once would end its close-up before the picture had moved in.
  async holdShortCloseUp() {
    if (!this.zoom) return 0;
    const shownFor = this.elapsedMilliseconds() - this.zoom.fromMilliseconds;
    const longEnough =
      CAMERA_MOVE_MILLISECONDS + emphasisHoldMilliseconds(this.tempo);
    const hold = Math.max(longEnough - shownFor, 0);
    await pause(hold);
    return hold;
  }

  // What a wait waits for may grow or move as it arrives, so the close-up is made wide enough for where it ended up.
  async keepInCloseUp(target) {
    if (!this.zoom || !(await target.isVisible())) return;
    const box = await target.boundingBox();
    if (!box) return;
    this.zoom.boxes.push(box);
    const viewport = this.page.viewportSize();
    const isOffScreen =
      box.y < 0 ||
      box.x < 0 ||
      box.x + box.width > viewport.width ||
      box.y + box.height > viewport.height;
    if (isOffScreen) {
      console.warn(
        `warning: what a zoomed wait waits for ends partly off the screen, so not all of it is recorded: ${target}`,
      );
    }
  }

  // The text is read once the target is in view, so the recording shows it. Gives back when the watched wait began, which for a target already there is then too.
  async waitUntilShowing(target, step) {
    const { text, timeoutMilliseconds } = step;
    const lookedFromMilliseconds = this.elapsedMilliseconds();
    const findTimeLeft = () =>
      findTimeLeftOf(
        timeoutMilliseconds,
        this.elapsedMilliseconds() - lookedFromMilliseconds,
      );
    const wasOnPage = await target.isVisible();
    await target.waitFor({ state: 'visible', timeout: findTimeLeft() });
    if (step.zoom) {
      await this.bringIntoView(this.findZoomTarget(step), {
        timeout: findTimeLeft(),
      });
    }
    const box = await this.bringIntoView(target, { timeout: findTimeLeft() });
    if (step.zoom) {
      const zoomedBox = await this.findZoomTarget(step).boundingBox({
        timeout: findTimeLeft(),
      });
      this.openZoom([box, zoomedBox ?? box]);
    }
    const inViewMilliseconds = this.elapsedMilliseconds();
    await this.caption.keepClearOf(box);
    await expect(target.filter({ visible: true })).toContainText(text, {
      timeout: findTimeLeft(),
    });
    return wasOnPage ? inViewMilliseconds : lookedFromMilliseconds;
  }

  async playEmphasis(step) {
    const box = await this.bringIntoView(step.target(this.page));
    await this.caption.keepClearOf(box);
    await this.waitForPageToSettle();
    const glide = await this.moveCursorOutOf(box);
    const spotlight = await this.page.screencast.showOverlay(
      renderSpotlight(box),
    );
    await this.caption.raise();
    const hold = emphasisHoldMilliseconds(this.tempo);
    await pause(hold);
    await spotlight.dispose();
    return { glide, hold };
  }

  pointAndClick(target, options) {
    return this.pointAndAct(target, () => target.click(), options);
  }

  async pointAndAct(target, act, { isNavigating } = { isNavigating: false }) {
    const box = await this.bringIntoView(target);
    this.zoom?.boxes.push(box);
    await this.caption.keepClearOf(box);
    const hover = hoverMilliseconds(this.tempo);
    const glide = await this.moveCursor(centreOf(box), {
      hoverMilliseconds: hover,
      isClicking: true,
    });
    await pause(hover);
    const viewBefore = await this.readView();
    const actedAtMilliseconds = this.elapsedMilliseconds();
    await act();
    if (isNavigating) await this.waitForUrlToChange(viewBefore.url);
    await this.leaveChangedView(viewBefore, actedAtMilliseconds);
    return { glide, hover };
  }

  // Glides the cursor and waits for it to arrive, giving back how long the glide took.
  async moveCursor(to, { hoverMilliseconds, isClicking }) {
    const glide = glideMilliseconds(
      distanceBetween(this.cursorPoint, to),
      this.tempo,
    );
    const previousCursor = this.cursorOverlay;
    this.cursorOverlay = await this.page.screencast.showOverlay(
      renderCursor({
        from: this.cursorPoint,
        to,
        glideMilliseconds: glide,
        hoverMilliseconds,
        isClicking,
      }),
    );
    await previousCursor?.dispose();
    this.cursorPoint = to;
    await pause(glide);
    return glide;
  }

  async moveCursorOutOf(box) {
    if (!isCursorOver(this.cursorPoint, box)) return 0;
    const viewport = this.page.viewportSize() ?? { width: 0, height: 0 };
    return this.moveCursor(
      findRestingPoint(box, viewport, this.pageParts.headerPixels),
      { hoverMilliseconds: 0, isClicking: false },
    );
  }

  async readView() {
    return {
      url: this.page.url(),
      hasDialog: await this.pageParts.findOpenDialog(this.page).isVisible(),
    };
  }

  async waitForUrlToChange(urlBefore) {
    await this.page.waitForURL((url) => url.href !== urlBefore);
  }

  // A caption describes what was on screen, so it goes when a click moves to another page or closes a dialog.
  async leaveChangedView(viewBefore, actedAtMilliseconds) {
    await this.waitForPageToSettle();
    if (hasViewChanged(viewBefore, await this.readView())) {
      this.viewChangedAtMilliseconds = actedAtMilliseconds;
      await this.caption.hide();
    }
  }

  async bringIntoView(target, timeoutOption = {}) {
    await target.waitFor({ state: 'visible', ...timeoutOption });
    const hasScrolled = await target.evaluate(
      scrollIntoViewSmoothly,
      {
        milliseconds: scrollMilliseconds(this.tempo),
        topClearancePixels: this.pageParts.headerPixels,
        bottomClearancePixels: findCaptionBandPixels(
          this.tempo.captionFontPixels,
        ),
      },
      timeoutOption,
    );
    if (hasScrolled) await this.waitForPageToSettle();
    const box = await target.boundingBox(timeoutOption);
    if (!box) throw new Error('the walkthrough target has no box on the page');
    return box;
  }

  // Settled once no finite animation is running; spinners run forever, so they do not count.
  async waitForPageToSettle() {
    const giveUpAt = this.elapsedMilliseconds() + SETTLE_AT_MOST_MILLISECONDS;
    while (this.elapsedMilliseconds() < giveUpAt) {
      const isMoving = await this.page.evaluate(() =>
        document
          .getAnimations()
          .some(
            (animation) =>
              animation.playState === 'running' &&
              animation.effect?.getComputedTiming().endTime !== Infinity,
          ),
      );
      if (!isMoving) return;
      await pause(SETTLE_CHECK_MILLISECONDS);
    }
  }
}
