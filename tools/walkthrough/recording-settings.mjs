import { FRAME_SIZE } from '../showcase/video-encoding.mjs';

const MILLISECONDS_PER_MINUTE = 60_000;

export const RECORDING_DEVICE_SCALE = 1.5;
export const RECORDING_VIEWPORT = {
  width: FRAME_SIZE.width / RECORDING_DEVICE_SCALE,
  height: FRAME_SIZE.height / RECORDING_DEVICE_SCALE,
};
export const WALKTHROUGH_TIMEOUT_MILLISECONDS = 10 * MILLISECONDS_PER_MINUTE;

// Spread into a Playwright config's use; without the flag the screencast comes out at the viewport's size.
export const RECORDING_USE = {
  viewport: RECORDING_VIEWPORT,
  deviceScaleFactor: RECORDING_DEVICE_SCALE,
  launchOptions: {
    args: [`--force-device-scale-factor=${RECORDING_DEVICE_SCALE}`],
  },
};

export function describeRecordingSettings() {
  return `a ${RECORDING_VIEWPORT.width} × ${RECORDING_VIEWPORT.height} viewport, deviceScaleFactor ${RECORDING_DEVICE_SCALE} and the launch argument --force-device-scale-factor=${RECORDING_DEVICE_SCALE}, which RECORDING_USE from ptah/walkthrough/settings sets`;
}

function describeSize(size) {
  return `${size.width} × ${size.height}`;
}

export function findRecordingSettingsProblem(viewport, devicePixelRatio) {
  const isRecordingSize =
    viewport?.width === RECORDING_VIEWPORT.width &&
    viewport?.height === RECORDING_VIEWPORT.height &&
    devicePixelRatio === RECORDING_DEVICE_SCALE;
  if (isRecordingSize) return null;
  const actual = viewport
    ? `${describeSize(viewport)} at scale ${devicePixelRatio}`
    : 'no fixed viewport';
  return `a walkthrough records at ${describeSize(FRAME_SIZE)}, but this page has ${actual}. Record with ${describeRecordingSettings()}.`;
}

export function describeWrongFrameSize(frameSize) {
  return `the screencast sends ${describeSize(frameSize)} frames, not ${describeSize(FRAME_SIZE)}. Record with ${describeRecordingSettings()}.`;
}
