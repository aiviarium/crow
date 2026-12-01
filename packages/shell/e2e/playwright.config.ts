// Browser tests of the kit and shells against the playground (scripts/playground.mjs), headless, on a desktop window and
// on a phone. Build the kit and the shell first. The webkit projects need `npx playwright install webkit`; CI runs the
// Chromium ones.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PLAYGROUND_PORT) || 7945;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, headless: true, trace: 'retain-on-failure' },
  webServer: {
    command: `node ../scripts/playground.mjs --no-watch --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/playground/`,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-webkit', use: { ...devices['iPhone 13'] } },
  ],
});
