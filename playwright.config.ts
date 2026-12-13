import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 90000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.MEDFOY_URL || 'http://127.0.0.1:3100',
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 920 },
    screenshot: 'only-on-failure',
  },
})
