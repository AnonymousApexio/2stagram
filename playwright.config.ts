import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  // One shared peer. Keep registration and relationship transitions sequential.
  workers: 1,
  globalSetup: './tests/e2e/prepare-members.ts',
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  use: { baseURL: 'http://localhost:8080', trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 5'] } },
  ],
});
