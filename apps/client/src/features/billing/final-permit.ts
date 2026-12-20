// ⚠️ 05 v1.0.103 FB-13 (1) (owner 2026-12-20): "Final bill" by a cashier whose grant is "ask a manager". The close
// answers `{ pending: { alert_id } }`; the screen shows "Asked a manager…" and waits; on the manager's yes the close is
// sent again with `approval_alert_id` (the hub uses the permit once). A no (or a permit the hub refuses) ends the wait.

export type PermitState = 'pending' | 'approved' | 'rejected' | 'gone';

export const FINAL_PERMIT_POLL_MS = 3_000;

export type FinalPermitWait = 'approved' | 'refused' | 'stopped';

/**
 * Polls `readState` until the request is answered: approved, or no longer listed (answered and closed — the re-sent
 * close lets the hub decide), → 'approved'; a no → 'refused'; the screen gone → 'stopped'. The caller then sends the
 * close again with `approval_alert_id` (once).
 */
export async function waitFinalPermit(o: {
  alert_id: string;
  readState: (alert_id: string) => Promise<PermitState>;
  alive: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  every_ms?: number;
}): Promise<FinalPermitWait> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  while (o.alive()) {
    const state = await o.readState(o.alert_id).catch((): PermitState => 'pending');
    if (!o.alive()) break;
    if (state === 'rejected') return 'refused';
    if (state !== 'pending') return 'approved';
    await sleep(o.every_ms ?? FINAL_PERMIT_POLL_MS);
  }
  return 'stopped';
}

/** my-requests rows → the state of `alert_id` (01d: a row no longer listed = answered and closed). */
export function permitStateIn(rows: readonly unknown[], alert_id: string): PermitState {
  for (const r of rows) {
    if (typeof r !== 'object' || r === null || (r as { alert_id?: unknown }).alert_id !== alert_id) continue;
    const st = (r as { state?: unknown }).state;
    return st === 'pending' ? 'pending' : st === 'approved' ? 'approved' : st === 'rejected' ? 'rejected' : 'gone';
  }
  return 'gone';
}

/** `{ pending: { alert_id } }` of a close answer, else null. */
export function pendingOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || !('pending' in data)) return null;
  const p = (data as { pending?: { alert_id?: unknown } }).pending;
  return typeof p?.alert_id === 'string' ? p.alert_id : null;
}
