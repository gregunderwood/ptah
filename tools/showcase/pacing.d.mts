export interface Tempo {
  name: 'review' | 'present';
  slowdown: number;
  captionFontPixels: number;
}

export interface TypingPlan {
  method: 'type' | 'paste';
  keystrokeDelays: number[];
}

export interface Timelapse {
  speed: number;
  outputMilliseconds: number;
  label: string;
}

export interface FastScene {
  speed: number;
  label: string;
}

export interface TimedScene {
  title: string;
  milliseconds: number;
}

export const TEMPOS: Record<'review' | 'present', Tempo>;
export const CURSOR_EASING: string;
export function findTempo(name: string): Tempo;
export function glideMilliseconds(distancePixels: number, tempo: Tempo): number;
export function hoverMilliseconds(tempo: Tempo): number;
export function planTyping(
  text: string,
  tempo: Tempo,
  random?: () => number,
): TypingPlan;
export function countWords(text: string): number;
export function dwellMilliseconds(caption: string, tempo: Tempo): number;
export function emphasisHoldMilliseconds(tempo: Tempo): number;
export function scrollMilliseconds(tempo: Tempo): number;
export function chapterCardMilliseconds(tempo: Tempo): number;
export function chapterCrossfadeMilliseconds(): number;
export function describeTimelapse(realMilliseconds: number): string;
export function planTimelapse(realMilliseconds: number): Timelapse | null;
export function fastSceneMilliseconds(tempo: Tempo): number;
export function describeSpeed(speed: number): string;
export function planFastScene(
  realMilliseconds: number,
  targetMilliseconds: number,
): FastScene | null;
export function formatSeconds(milliseconds: number): string;
export function findBudgetOverruns(scenes: TimedScene[]): string[];
