import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// End-to-end tests run against the real local server (API + built app) with a fresh in-memory store.
// Before running: npm run build:server
const PORT = Number(process.env.E2E_PORT ?? 8799);
const chrome = [process.env.CHROME_PATH, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off', locale: 'sl-SI', timezoneId: 'Europe/Ljubljana', launchOptions: chrome ? { executablePath: chrome, args: ['--no-sandbox'] } : {} },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } }, grepInvert: /@mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
  webServer: { command: `npx tsx server/dev.ts`, env: { UC_MEMORY: '1', PORT: String(PORT) }, url: `http://localhost:${PORT}/api/health`, reuseExistingServer: false, timeout: 30_000 },
});
