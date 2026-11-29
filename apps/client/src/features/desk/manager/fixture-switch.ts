import type { ManagerScenario } from '../data/manager-fixture';

// PHASE 1 ONLY (05 v1.0.42 DU-20 – DU-24): a build-shot run sets `window.__POS_DESK_U3_FIXTURE__` (Playwright
// addInitScript) to draw My shift and Manager tools from the frames' data (data/manager-fixture.ts); nothing else
// reads it, and PHASE 2 deletes it with the fixtures.

export type U3Scenario = ManagerScenario | 'offline';

declare global {
  interface Window {
    __POS_DESK_U3_FIXTURE__?: { scenario: U3Scenario; now: number };
  }
}

export function u3Fixture(): { scenario: U3Scenario; now: number } | undefined {
  return typeof window === 'undefined' ? undefined : window.__POS_DESK_U3_FIXTURE__;
}
