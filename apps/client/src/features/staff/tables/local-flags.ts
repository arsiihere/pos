import type { LocalFlags } from './contracts';

// 02a Q-16 (§3.13 v1.1.6): "Call sent · n min" from this device's own CallWaiter, in memory only — lost on reload,
// never shown on another device (the map carries no call field).
// ⚠️ 02a v1.1.38 LF-3 (QA P1-20): shown only while the call is open on the hub: 5 minutes (§3.13 `closes_on`), and never on
// the next guests of the table (another device may have cleaned it).
const CALL_OPEN_MS = 300_000;

export function createLocalFlags(): LocalFlags {
  const calls = new Map<string, { at_ms: number; seating_id: string }>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const l of [...listeners]) l();
  };
  return {
    callSentAt(table_id, now) {
      const call = calls.get(table_id);
      if (call === undefined) return null;
      if (now !== undefined && (call.seating_id !== now.seating_id || now.now_ms - call.at_ms >= CALL_OPEN_MS)) return null;
      return call.at_ms;
    },
    markCallSent(table_id, at_ms, seating_id) {
      calls.set(table_id, { at_ms, seating_id });
      changed();
    },
    clearCallSent(table_id) {
      if (calls.delete(table_id)) changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
