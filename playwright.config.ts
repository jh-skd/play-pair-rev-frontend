import { defineConfig, devices } from '@playwright/test'

// This server is isolated from the developer's normal Vite instance.
const testOrigin = 'http://127.0.0.1:5191'

export default defineConfig({
  testDir: './tests/ui',
  testMatch: '**/*.pw.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: 'output/playwright/test-results',
  reporter: [
    ['list'],
    ['html', { outputFolder: 'output/playwright/report', open: 'never' }],
  ],
  use: {
    baseURL: testOrigin,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{
    name: 'chromium',
    use: { ...devices['Desktop Chrome'], ...(process.env.UI_TEST_BROWSER_CHANNEL ? { channel: process.env.UI_TEST_BROWSER_CHANNEL } : {}), viewport: { width: 1440, height: 1000 } },
  }],
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5191 --strictPort',
    url: testOrigin,
    timeout: 60_000,
    reuseExistingServer: !process.env.CI && process.env.UI_TEST_REUSE_SERVER === '1',
    env: { VITE_API_BASE_URL: '/api' },
  },
})
