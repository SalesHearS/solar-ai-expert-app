import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure', timezoneId: 'Asia/Ho_Chi_Minh', locale: 'en-GB' },
  webServer: { command: 'npm run build && npm run preview', url: 'http://127.0.0.1:4173', timeout: 180_000, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'mobile-320x640', use: { ...devices['Pixel 7'], viewport: { width: 320, height: 640 } } },
    { name: 'mobile-360x800', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 800 } } },
    { name: 'desktop-1440x900', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
});
