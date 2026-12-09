export { RecordingUse } from './walkthrough.d.mts';
import type { RecordingUse } from './walkthrough.d.mts';

export const RECORDING_DEVICE_SCALE: number;
export const RECORDING_VIEWPORT: { width: number; height: number };
export const WALKTHROUGH_TIMEOUT_MILLISECONDS: number;
export const RECORDING_USE: RecordingUse;
export function describeRecordingSettings(): string;
export function findRecordingSettingsProblem(
  viewport: { width: number; height: number } | null,
  devicePixelRatio: number,
): string | null;
export function describeWrongFrameSize(frameSize: {
  width: number;
  height: number;
}): string;
