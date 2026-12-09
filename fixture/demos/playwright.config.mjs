import { defineConfig } from '@playwright/test';
import { requireDevBox } from 'ptah/showcase/dev-box-rule.mjs';
import {
  RECORDING_USE,
  WALKTHROUGH_TIMEOUT_MILLISECONDS,
} from 'ptah/walkthrough/settings';

// ptah walkthrough --local --box passes the box; any other is refused before a browser opens.
const boxAddress = await requireDevBox(process.env.PTAH_BOX_URL ?? '');

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.demo.mjs',
  outputDir: '../dist/.playwright/demos',
  workers: 1,
  retries: 0,
  timeout: WALKTHROUGH_TIMEOUT_MILLISECONDS,
  reporter: [['list']],
  use: {
    ...RECORDING_USE,
    baseURL: boxAddress,
    channel: 'chrome',
  },
});
