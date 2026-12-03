import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// ⚠️ 02a-DINE lane U1a build shots (owner proof, never the gate, never `pnpm test:e2e`): the floor frames on a demo hub
// per scene (e2e/dine-shots/dine-demo.ts, started by the spec in the worker), saved next to the frames under
// docs/design/handoff/02a-dine/build-shots/ with the frames' names. After the client build:
//   cd apps/client && TZ=Asia/Karachi npx playwright test -c playwright.dine-shots.config.ts --trace off
// The files end in .shots.ts, so the e2e config (default *.spec.ts) never picks them up.
export default defineConfig({
  testDir: './e2e/dine-shots',
  testMatch: '*.shots.ts',
  outputDir: join(tmpdir(), 'pos-client-dine-shots'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [['list']],
  use: { trace: 'off', actionTimeout: 15_000, locale: 'en-GB', timezoneId: 'Asia/Karachi' },
  projects: [{ name: 'dine' }],
});
