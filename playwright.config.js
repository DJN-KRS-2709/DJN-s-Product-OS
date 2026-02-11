import { defineConfig, devices } from '@playwright/test';
import path from 'path';

const TEST_WORKSPACE = path.resolve(process.cwd(), 'tests', '.test-workspace');

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  globalSetup: './tests/global-setup.js',
  globalTeardown: './tests/global-teardown.js',

  use: {
    baseURL: 'http://localhost:5847',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  // Start the dev server before running tests, using an isolated workspace
  webServer: {
    command: `WORKSPACE_REPO= WORKSPACE_ROOT=${TEST_WORKSPACE} npm run dev`,
    url: 'http://localhost:5847',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
