import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECORDING_USE,
  describeWrongFrameSize,
  findRecordingSettingsProblem,
} from './recording-settings.mjs';

describe('the recording settings', () => {
  it('make a 1920 × 1080 screencast from a 1280 × 720 viewport at scale 1.5', () => {
    assert.deepEqual(RECORDING_USE.viewport, { width: 1280, height: 720 });
    assert.equal(RECORDING_USE.deviceScaleFactor, 1.5);
    assert.deepEqual(RECORDING_USE.launchOptions.args, [
      '--force-device-scale-factor=1.5',
    ]);
  });

  it('find nothing wrong with a page at the recording size', () => {
    assert.equal(
      findRecordingSettingsProblem({ width: 1280, height: 720 }, 1.5),
      null,
    );
  });

  it('name the size to set when the viewport or scale is another', () => {
    const problem = findRecordingSettingsProblem(
      { width: 1280, height: 860 },
      1,
    );
    assert.match(problem, /records at 1920 × 1080/);
    assert.match(problem, /this page has 1280 × 860 at scale 1/);
    assert.match(problem, /1280 × 720 viewport, deviceScaleFactor 1\.5/);
    assert.match(problem, /--force-device-scale-factor=1\.5/);
  });

  it('say so when the page has no fixed viewport', () => {
    assert.match(findRecordingSettingsProblem(null, 1.5), /no fixed viewport/);
  });

  it('name the frame size the screencast sent and the settings that fix it', () => {
    assert.match(
      describeWrongFrameSize({ width: 1280, height: 720 }),
      /sends 1280 × 720 frames, not 1920 × 1080\. Record with a 1280 × 720 viewport/,
    );
  });
});
