import type { LiveBus } from '../staff/shell/live';
import type { Timers } from './store';

// 03b v1.0.55 KR4-5 (QA KR-12): an open "Running late" names its latest dish with its minutes now. A Start, a fire, a Done or
// a serve after the alert changes that dish or its time, and sends no alert frame: the inbox is read again (one debounced
// read), only while such an alert is open. No sound, no new banner (the store's onInbox).

/** slower than the floor map: in a rush such an alert is often open, and the inbox is the larger read */
export const LATE_READ_MS = 1_000;
const DISH_FRAMES: ReadonlySet<string> = new Set(['FireDispatched', 'ItemStarted', 'ItemDone', 'ItemDoneUndone', 'ItemServed', 'ItemsTakenBack', 'ItemRemoved', 'ItemVoided', 'BranchConfigApplied']);

export function followLateDishes(o: { live: Pick<LiveBus, 'subscribe'>; rows: () => ReadonlyArray<{ kind: string; state: string; card?: unknown }>; read: () => void; timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'> }): () => void {
  const timers = o.timers ?? { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  let timer: unknown = null;
  const open = () => o.rows().some((r) => r.kind === 'slip_warning' && r.state === 'open' && r.card !== undefined);
  const off = o.live.subscribe((m) => {
    if (m.kind !== 'event' || !DISH_FRAMES.has(m.event.event_type) || timer !== null || !open()) return;
    timer = timers.setTimeout(() => {
      timer = null;
      if (open()) o.read();
    }, LATE_READ_MS);
  });
  return () => {
    off();
    if (timer !== null) timers.clearTimeout(timer);
  };
}
