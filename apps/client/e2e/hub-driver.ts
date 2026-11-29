import { askT1 } from './ipc';
import type { T1Request } from './t1-fixture';

// The global setup's test-hub driver (t1-fixture `startT1Driver`). Its own module (no support imports) so every
// support file may use it — ⚠️ 05 v1.0.40 DG-6: 02b-support's `shiftOpen`. The files are written whole and read
// only when whole by ipc.ts `askT1` (QA-R4 A-1).

/** One request to the global setup's T1 driver (t1-fixture `startT1Driver`; QA-R4 A-1: ipc.ts `askT1`). */
export async function t1Hub<T>(req: T1Request): Promise<T> {
  return askT1<T>(req);
}
