import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// 05-DESK build shots (05 v1.0.43; owner proof, never the gate): the desk frames on a 02b-TK demo hub per frame
// (e2e/shots/demo-setup.ts `startDemo({ desk })`, started by the specs in the worker; bills seeded through the hub's
// commands, e2e/desk-shots/desk-scene.ts), saved to docs/design/handoff/05-desk/build-shots/. After the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.desk-shots.config.ts --trace off
// POS_DESK_HANDOFF points at a checkout of docs/design/handoff/05-desk (origin/lane-05-desk/design) for the diffs.
export default defineConfig({
  testDir: './e2e/desk-shots',
  outputDir: join(tmpdir(), 'pos-client-desk-shots'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 3_600_000,
  reporter: [['list']],
  use: { trace: 'off', actionTimeout: 15_000, locale: 'en-GB', timezoneId: 'Asia/Karachi' },
  projects: [{ name: 'kiosk', use: { viewport: { width: 1920, height: 1080 } } }],
});
