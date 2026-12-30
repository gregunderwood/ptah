import {
  chooseCaptionSpot,
  findSideWidth,
  listCaptionSpots,
} from '../showcase/caption-placement.mjs';
import { describeCaptionBox, renderCaption } from './overlays.mjs';

// Runs inside the page, so it cannot use anything from outside its own body.
function measureCaption({ text, boxStyle, widthPixels }) {
  const probe = document.createElement('div');
  probe.textContent = text;
  probe.style.cssText = `${boxStyle}; position: fixed; left: 0; top: 0; visibility: hidden;`;
  if (widthPixels !== null) {
    probe.style.width = `${widthPixels}px`;
    probe.style.maxWidth = `${widthPixels}px`;
  }
  document.body.append(probe);
  const { width, height } = probe.getBoundingClientRect();
  probe.remove();
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

// The lower-third caption: where it sits, what it covers, and when it was on screen.
// In a scene that zooms it is only noted here, and drawn on the finished picture, so a close-up never cuts it off.
export class CaptionStage {
  overlay = null;
  shown = null;
  spot = null;
  wideSize = null;
  recorded = [];
  placements = [];
  drawnLater = [];
  isDrawnLater = false;

  page;
  tempo;
  elapsedMilliseconds;
  findOpenDialog;

  constructor(page, tempo, elapsedMilliseconds, findOpenDialog) {
    this.page = page;
    this.tempo = tempo;
    this.elapsedMilliseconds = elapsedMilliseconds;
    this.findOpenDialog = findOpenDialog;
  }

  listCaptions() {
    return this.recorded;
  }

  listPlacements() {
    return this.placements;
  }

  listDrawnLater() {
    return this.drawnLater;
  }

  // The subject is what the caption describes, already on screen, so the caption sits clear of it.
  async show(text, subjectBox) {
    await this.hide();
    this.shown = {
      text,
      fromMilliseconds: this.elapsedMilliseconds(),
      toMilliseconds: 0,
    };
    this.spot = await this.findClearSpot(text, subjectBox ? [subjectBox] : []);
    if (this.isDrawnLater) {
      this.noteDrawnLater(subjectBox);
      return;
    }
    this.placements.push({ text, captionBox: this.spot.box, subjectBox });
    await this.draw({ isEntering: true });
  }

  // Moves the caption off the target, and off any open dialog, if it is on them.
  async keepClearOf(target) {
    if (!this.shown) return;
    const spot = await this.findClearSpot(this.shown.text, [target]);
    if (spot.name === this.spot?.name) return;
    this.spot = spot;
    if (this.isDrawnLater) {
      this.noteDrawnLater(target);
      return;
    }
    await this.draw({ isEntering: false });
  }

  // Drawn again so it sits above an overlay added after it, such as the spotlight's shade.
  async raise() {
    if (!this.shown || this.isDrawnLater) return;
    await this.draw({ isEntering: false });
  }

  noteDrawnLater(subjectBox) {
    this.endDrawnLater();
    this.drawnLater.push({
      text: this.shown.text,
      box: this.spot.box,
      wideSize: this.wideSize,
      subjectBox,
      fromMilliseconds: this.elapsedMilliseconds(),
      toMilliseconds: null,
    });
  }

  endDrawnLater() {
    const last = this.drawnLater.at(-1);
    if (last?.toMilliseconds === null) {
      last.toMilliseconds = this.elapsedMilliseconds();
    }
  }

  async hide() {
    if (!this.shown) return;
    this.endDrawnLater();
    await this.overlay?.dispose();
    this.overlay = null;
    this.recorded.push({
      ...this.shown,
      toMilliseconds: this.elapsedMilliseconds(),
    });
    this.shown = null;
  }

  // The new caption is drawn before the old one goes, so a redraw never leaves a gap.
  async draw({ isEntering }) {
    if (!this.shown || !this.spot) return;
    const previous = this.overlay;
    this.overlay = await this.page.screencast.showOverlay(
      renderCaption(
        this.shown.text,
        this.tempo.captionFontPixels,
        this.spot.box,
        isEntering,
      ),
    );
    await previous?.dispose();
  }

  async findClearSpot(text, targets) {
    const viewport = this.page.viewportSize() ?? { width: 0, height: 0 };
    const dialogBox = await this.findOpenDialogBox();
    const sideWidth = findSideWidth(viewport, dialogBox);
    const wideSize = await this.measure(text, null);
    this.wideSize = wideSize;
    const sideSize =
      sideWidth === null ? null : await this.measure(text, sideWidth);
    const spots = listCaptionSpots(viewport, wideSize, sideSize, dialogBox);
    const obstacles = dialogBox ? [...targets, dialogBox] : targets;
    return chooseCaptionSpot(spots, obstacles);
  }

  async findOpenDialogBox() {
    const dialog = this.findOpenDialog(this.page);
    const isOpen = await dialog.isVisible();
    return isOpen ? dialog.boundingBox() : null;
  }

  measure(text, widthPixels) {
    return this.page.evaluate(measureCaption, {
      text,
      boxStyle: describeCaptionBox(this.tempo.captionFontPixels),
      widthPixels,
    });
  }
}
