import { defineConfig, devices } from '@playwright/test';

// A running workbench: ./workbench.sh start --mock, and then npm run test:page or npm run test:applications.
// PLAYWRIGHT_CHANNEL=chrome uses the browser of the computer instead of the one of Playwright.
export default defineConfig({
  testDir: 'tests',
  workers: process.env.CI ? 2 : 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://workbench.localhost:8540', locale: 'en-GB', trace: 'retain-on-failure', channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  projects: [
    { name: 'desktop', testMatch: 'page.spec.js', use: { ...devices['Desktop Chrome'], locale: 'en-GB', channel: process.env.PLAYWRIGHT_CHANNEL || undefined } },
    { name: 'phone', testMatch: 'page.spec.js', use: { ...devices['Pixel 7'], locale: 'en-GB', channel: process.env.PLAYWRIGHT_CHANNEL || undefined } },
    { name: 'applications', testMatch: 'applications.spec.js', use: { ...devices['Desktop Chrome'], channel: process.env.PLAYWRIGHT_CHANNEL || undefined } },
  ],
});
