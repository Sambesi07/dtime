import { defineConfig, devices } from '@playwright/test';

const { defaultBrowserType: _, ...iphone } = devices['iPhone 15']!;
/** Installierter Browser statt Download, z. B. DTIME_CHANNEL=msedge */
const channel = process.env.DTIME_CHANNEL;

/** Vorher bauen: npm run build. Die Tests laufen gegen dist/ im Unterordner /dtime/. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: process.env.CI ? 60_000 : 25_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { ...iphone, locale: 'de-DE', baseURL: 'http://localhost:4317/dtime/', trace: 'off', actionTimeout: process.env.CI ? 15_000 : 5_000 },
  webServer: { command: 'node scripts/serve.mjs 4317', url: 'http://localhost:4317/dtime/', reuseExistingServer: true },
  projects: [
    { name: 'webkit', use: { browserName: 'webkit', timezoneId: 'Europe/Berlin' } },
    // andere Geräte-Zeitzone: die App muss trotzdem in Berliner Zeit rechnen
    { name: 'chromium', use: { browserName: 'chromium', timezoneId: 'America/New_York', ...(channel ? { channel } : {}) } },
  ],
});
