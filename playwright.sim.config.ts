import { defineConfig } from '@playwright/test';
// Simulation of the scheduler's day. Local server with in-memory store and the anonymised demo seed. Never touches the live site.
const PORT = Number(process.env.SIM_PORT ?? 8802);
export default defineConfig({
  testDir: 'e2e-sim',
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off', actionTimeout: 15_000, locale: 'sl-SI', timezoneId: 'Europe/Ljubljana', launchOptions: { executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] } },
  webServer: { command: `npx tsx server/dev.ts`, env: { UC_MEMORY: '1', PORT: String(PORT) }, url: `http://localhost:${PORT}/api/health`, reuseExistingServer: true, timeout: 30_000 },
});
