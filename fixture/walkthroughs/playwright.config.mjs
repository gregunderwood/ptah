import { defineConfig } from '@playwright/test';

const WEB_PORT = 8620;
const BASE_URL = `http://localhost:${WEB_PORT}`;
const VIEWPORT = { width: 1280, height: 720 };
const DEVICE_SCALE = 1.5;

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.walk.mjs',
  outputDir: '../dist/.playwright/walkthroughs',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    channel: 'chrome',
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    launchOptions: {
      // Without it the screencast comes out at the viewport's size, whatever the scale factor.
      args: [`--force-device-scale-factor=${DEVICE_SCALE}`],
    },
  },
  webServer: {
    command: 'node app/serve.mjs',
    cwd: '..',
    url: BASE_URL,
    env: { PTAH_WEB_PORT: String(WEB_PORT) },
    reuseExistingServer: false,
  },
});
