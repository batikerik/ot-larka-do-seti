import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests and screenshots run against their own servers: the production build of the
 * web app (`vite preview`) and the API on a separate port and database file, so they never touch
 * the player's data/game.db or a running `npm run dev`.
 */
const API_PORT = 3101;
/**
 * The installed Google Chrome by default: no 150 MB browser download, works offline.
 * Without Chrome: `npx playwright install chromium` and PW_CHANNEL=chromium.
 */
const channel = process.env.PW_CHANNEL ?? 'chrome';
const WEB_PORT = 4181;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    trace: 'retain-on-failure',
    channel,
  },
  projects: [
    { name: 'e2e', testMatch: /main\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'screenshots',
      testMatch: /screenshots\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'npm run start -w apps/api',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { API_PORT: String(API_PORT), DB_PATH: 'test-results/e2e.db' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run build -w apps/web && npm run preview -w apps/web -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
