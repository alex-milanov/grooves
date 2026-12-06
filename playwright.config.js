// @ts-check
const { defineConfig, devices } = require('@playwright/test');

const port = process.env.TEST_PORT || '37951';
const baseURL = `http://127.0.0.1:${port}`;

module.exports = defineConfig({
  testDir: './test',
  testMatch: /.*\.e2e\.test\.js$/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        headless: process.env.HEADED !== 'true',
        launchOptions: {
          args: [
            '--autoplay-policy=no-user-gesture-required',
            '--disable-features=AutoplayIgnoreWebAudio',
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
          ],
        },
      },
    },
  ],
  webServer: {
    command: `npx --yes serve test/loop-timing -l ${port} --no-request-logging`,
    url: `${baseURL}/harness.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
