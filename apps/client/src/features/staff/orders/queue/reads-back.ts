import { useEffect, useRef } from 'react';

/**
 * ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-3 → R3-10): when the hub's reads answer again after failing (the socket may have
 * stayed up, so no `reconnect`), the orders waiting to send go at once. Every recovery, no gap or rate limit (the live
 * re-read keeps its own, 00 CR-6); nothing waiting → no drain.
 */
export function useDrainOnReadsBack(readsOk: boolean, pending: () => number, drain: () => Promise<void>): void {
  const wasDown = useRef(false);
  useEffect(() => {
    if (!readsOk) {
      wasDown.current = true;
      return;
    }
    if (!wasDown.current) return;
    wasDown.current = false;
    if (pending() > 0) void drain().catch(() => undefined);
  }, [readsOk, pending, drain]);
}
