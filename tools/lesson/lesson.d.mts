import type { Browser, Locator, Page, TestType } from '@playwright/test';
import type { WalkthroughHands } from '../walkthrough/walkthrough.d.mts';

export type Target = (page: Page) => Locator;

export interface Action {
  verb:
    | 'outline'
    | 'press'
    | 'typeText'
    | 'choose'
    | 'change'
    | 'goTo'
    | 'runCommand';
}

export interface ActionTiming {
  /** The words of its line the action happens on. */
  at?: string;
}

export interface PressTiming extends ActionTiming {
  /** What shows once the press has worked, waited for before the next picture is taken. */
  until?: Target;
}

export interface CommandShown extends ActionTiming {
  title?: string;
  prompt?: string;
  output?: string;
  /** The words the command's answer appears on. */
  outputAt?: string;
}

export interface LineOptions {
  /** Keeps the whole page in view, for a line about all of it. */
  wholePage?: boolean;
}

export interface Line {
  say: string;
  actions: Action[];
  isWholePage: boolean;
}

export interface LessonStep {
  title: string;
  hint: string;
  lines: Line[];
}

export interface WordToKnow {
  word: string;
  meaning: string;
  say: string;
  /** Up to three things drawn in a row, to show how they relate. */
  boxes?: { name: string; does: string; isMain?: boolean }[];
}

export interface LessonScript {
  name: string;
  title: string;
  subtitle?: string;
  startAt: string;
  outcome: string;
  words: WordToKnow[];
  overview: string;
  overviewTitle?: string;
  /** Said plainly before the first step when part of it does not work yet. */
  notYet?: { say: string; lead: string; detail?: string };
  steps: LessonStep[];
  trouble: Line[];
  recap: string;
  recapTitle?: string;
  preparePage?: (page: Page) => Promise<void>;
  prepare?: (hands: WalkthroughHands) => Promise<void>;
  cleanUp?: (hands: WalkthroughHands) => Promise<void>;
}

export interface LessonOptions {
  test?: TestType<any, any>;
}

export function line(
  say: string,
  actions?: Action[],
  options?: LineOptions,
): Line;
export function step(title: string, hint: string, lines: Line[]): LessonStep;
export function outline(
  target: Target | Target[],
  timing?: ActionTiming,
): Action;
export function press(target: Target, timing?: PressTiming): Action;
export function typeText(
  target: Target,
  text: string,
  timing?: ActionTiming,
): Action;
export function choose(
  target: Target,
  option: string,
  timing?: ActionTiming,
): Action;
export function change(
  act: (page: Page) => Promise<void>,
  timing?: ActionTiming,
): Action;
export function goTo(address: string, timing?: ActionTiming): Action;
export function runCommand(command: string, shown?: CommandShown): Action;

export function recordLesson(
  browser: Browser,
  script: LessonScript,
  projectUse?: Record<string, unknown>,
): Promise<void>;

export function lesson(script: LessonScript, options?: LessonOptions): void;
