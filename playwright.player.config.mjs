import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './scripts', testMatch: 'player-resilience.spec.mjs', workers: 1,
  timeout: 30000, reporter: 'list', outputDir: '.migration/player-test-results',
  use: {
    baseURL: 'http://localhost:5173', serviceWorkers: 'block',
    launchOptions: process.platform === 'win32' ? { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' } : {},
  },
  webServer: { command: 'npm run dev:neon -- --host 127.0.0.1 --port 5173 --strictPort', url: 'http://localhost:5173', reuseExistingServer: false },
});
