import { defineConfig } from '@playwright/test';
import {
  RECORDING_USE,
  WALKTHROUGH_TIMEOUT_MILLISECONDS,
} from 'ptah/walkthrough/settings';

const WEB_PORT = 8650;
const BASE_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.walk.mjs',
  outputDir: '../../dist/.playwright/admin-walkthroughs',
  workers: 1,
  retries: 0,
  timeout: WALKTHROUGH_TIMEOUT_MILLISECONDS,
  reporter: [['list']],
  use: {
    ...RECORDING_USE,
    baseURL: BASE_URL,
    channel: 'chrome',
  },
  webServer: {
    command: 'node admin/serve.mjs',
    cwd: '../..',
    url: BASE_URL,
    env: { PTAH_WEB_PORT: String(WEB_PORT) },
    reuseExistingServer: false,
  },
});
