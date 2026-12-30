import type { Browser, Locator, Page, TestType } from '@playwright/test';

export type Target = (page: Page) => Locator;

export type Zoom = boolean | Target;

export interface StepOptions {
  /** Moves the picture in on what the step acts on, or on the part given, until the step ends. */
  zoom?: Zoom;
}

export type Step = { zoom?: Zoom } & (
  | { verb: 'caption'; text: string }
  | { verb: 'click'; target: Target; isNavigating: boolean }
  | { verb: 'type'; target: Target; text: string }
  | { verb: 'choose'; field: string; option: string }
  | {
      verb: 'waitFor';
      target: Target;
      text: string;
      isTimelapse: boolean;
      timeoutMilliseconds: number;
    }
  | { verb: 'emphasis'; target: Target }
);

export interface Scene {
  title: string;
  description: string;
  steps: Step[];
  isFast?: boolean;
}

export interface SceneOptions {
  /** Plays a repeat of an earlier scene sped up: its card at full length, each caption held until it can be read. */
  fast?: boolean;
}

export interface ClickOptions extends StepOptions {
  navigates?: boolean;
}

export interface WaitOptions extends StepOptions {
  timelapse?: boolean;
  timeoutMilliseconds?: number;
}

export function scene(
  title: string,
  description: string,
  steps: Step[],
  options?: SceneOptions,
): Scene;
export function caption(text: string, options?: StepOptions): Step;
export function click(target: Target, options?: ClickOptions): Step;
export function type(target: Target, text: string, options?: StepOptions): Step;
export function choose(
  field: string,
  option: string,
  options?: StepOptions,
): Step;
export function waitFor(
  target: Target,
  text: string,
  options?: WaitOptions,
): Step;
export function emphasis(target: Target, options?: StepOptions): Step;

export interface Point {
  x: number;
  y: number;
}

export interface PageParts {
  headerPixels: number;
  startingCursorPoint: Point;
  findOpenDialog: (page: Page) => Locator;
  findSelect: (page: Page, label: string) => Locator | Promise<Locator>;
  findOption: (page: Page, option: string) => Locator | Promise<Locator>;
}

export const ACCESSIBLE_PAGE_PARTS: PageParts;

export interface WalkthroughHands {
  browser: Browser;
  baseURL: string | undefined;
}

export interface Walkthrough {
  name: string;
  title: string;
  startAt: string;
  preparePage?: (page: Page) => Promise<void>;
  prepare?: (hands: WalkthroughHands) => Promise<void>;
  cleanUp?: (hands: WalkthroughHands) => Promise<void>;
  scenes: Scene[];
}

export interface RecordingOptions {
  pageParts?: Partial<PageParts>;
}

export interface WalkthroughOptions extends RecordingOptions {
  test?: TestType<any, any>;
}

export function recordWalkthrough(
  page: Page,
  browser: Browser,
  script: Walkthrough,
  options?: RecordingOptions,
): Promise<void>;

export function walkthrough(
  script: Walkthrough,
  options?: WalkthroughOptions,
): void;

export interface RecordingUse {
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  launchOptions: { args: string[] };
}

export const RECORDING_USE: RecordingUse;
export const WALKTHROUGH_TIMEOUT_MILLISECONDS: number;
