import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// 07 v0.9.7 §21 (sizes not testable in Chrome QA): the owner view layout audit. Every screen and main state at
// 390×844, 800×1280, 1280×800 and 1920×1080, English and Urdu, on the BUILT owner app and hub page, every read
// answered from the screen-test fixtures. Checks: no horizontal overflow, every section reachable by the mouse wheel
// and the keyboard, no text under 14 px. Screenshots + INDEX.html go to docs/design/handoff/07-owner-view/build-shots/.
// Run by hand after `pnpm --filter @pos/client build`:
//   pnpm --filter @pos/client exec playwright test -c playwright.owner-audit.config.ts
// Not in the unit gate or `pnpm test:e2e`. CI (owner 2026-12-14): one item of the kiosk lane set, run by the shard
// tools/ci/e2e-shard.mjs gives it (gate.yml e2e, lane-e2e.yml); its time is "owner-audit" in tools/ci/e2e-timings.json.
const PORT = 4790;
export default defineConfig({
  testDir: './e2e/owner-audit',
  outputDir: join(tmpdir(), 'pos-client-owner-audit-results'),
  globalTeardown: './e2e/owner-audit/teardown.ts',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [['list']],
  webServer: { command: `node e2e/owner-audit/serve.mjs`, url: `http://127.0.0.1:${PORT}/owner/`, env: { PORT: String(PORT) }, reuseExistingServer: false },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'off',
    launchOptions: process.env['PW_CHROMIUM'] === undefined ? {} : { executablePath: process.env['PW_CHROMIUM'] },
  },
  projects: [
    { name: 'phone-390', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: 'tablet-800', use: { viewport: { width: 800, height: 1280 } } },
    { name: 'desk-1280', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'desk-1920', use: { viewport: { width: 1920, height: 1080 } } },
  ],
});
