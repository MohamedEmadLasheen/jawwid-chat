import { defineConfig, devices } from '@playwright/test'

// PD-90: the sticker export runs in real browsers (Chromium, and WebKit = Safari and every iPhone browser).
// `npm run test:e2e` (CI installs the browsers). It serves the dev server only for the test-only page e2e/harness.html.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  outputDir: 'test-results',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:5199' },
  projects: [
    { name: 'chromium-laptop', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-iphone', use: { ...devices['iPhone 14'] } },
  ],
  webServer: { command: 'npx vite --host 127.0.0.1 --port 5199 --strictPort', url: 'http://127.0.0.1:5199/e2e/harness.html', reuseExistingServer: false, timeout: 90_000 },
})
