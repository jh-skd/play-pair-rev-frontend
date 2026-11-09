import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const fixturePath = process.env.PLAYPAIR_INTEGRATION_FIXTURE
if (!fixturePath || !existsSync(fixturePath)) {
  throw new Error('Set PLAYPAIR_INTEGRATION_FIXTURE to an existing isolated test fixture JSON file. This suite requires a real local backend; it never mocks /api.')
}

const origin = 'http://127.0.0.1:5194'
const backendOrigin = process.env.PLAYPAIR_INTEGRATION_BACKEND_URL ?? 'http://127.0.0.1:18080'
if (!['http://127.0.0.1:18080', 'http://127.0.0.1:18082'].includes(backendOrigin)) {
  throw new Error('Integration tests only accept the dedicated local backend ports 18080 or 18082.')
}

export default defineConfig({
  testDir: './tests/integration',
  testMatch: '**/*.pw.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  outputDir: 'output/playwright/integration-results',
  reporter: [
    ['list'],
    ['html', { outputFolder: 'output/playwright/integration-report', open: 'never' }],
  ],
  use: {
    baseURL: origin,
    actionTimeout: 15_000,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{
    name: 'chromium-real-backend',
    use: {
      ...devices['Desktop Chrome'],
      ...(process.env.UI_TEST_BROWSER_CHANNEL ? { channel: process.env.UI_TEST_BROWSER_CHANNEL } : {}),
      viewport: { width: 1440, height: 1000 },
    },
  }],
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5194 --strictPort',
    url: origin,
    timeout: 60_000,
    reuseExistingServer: false,
    env: { VITE_API_BASE_URL: '/api', BACKEND_URL: backendOrigin },
  },
})
