import type { LiveBus } from '../../shell/live';

// 02b-TK C1-1 (02b §8 Queue "Day not started", §6.14; audit #1): is a business day open, from what the staff socket
// already carries — the catch-up `stock` part's `business_day` (hub ws/restaurant-catch-up.ts: null before the first
// day, `closed_at` set once closed) and the BusinessDayOpened / BusinessDayClosed frames. 'unknown' until a catch-up
// with a `stock` part arrived (the screen then waits for eta-preview or Send to say so). Logs nothing.

export type DayOpen = 'open' | 'closed' | 'unknown';

/**
 * ⚠️ 02b v1.0.41 QA7-9 (R7-9): "Start day" answered yes on THIS page — every screen of the page takes the day as open
 * at once (the day watch, the order screen's Send block, the eta preview asks again), never waiting only for the
 * BusinessDayOpened frame (QA: the takeaway screen kept "The day hasn't started" until a reload).
 */
export const DAY_STARTED_HERE = 'pos:day-started-here';
export function dayStartedHere(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DAY_STARTED_HERE));
}
export function onDayStartedHere(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(DAY_STARTED_HERE, listener);
  return () => window.removeEventListener(DAY_STARTED_HERE, listener);
}

export interface DayWatch {
  state(): DayOpen;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function fromStock(part: unknown): DayOpen {
  if (typeof part !== 'object' || part === null || !('business_day' in part)) return 'unknown';
  const day = (part as { business_day: unknown }).business_day;
  if (day === null || typeof day !== 'object') return 'closed';
  return (day as { closed_at?: unknown }).closed_at == null ? 'open' : 'closed';
}

export function createDayWatch(live: LiveBus): DayWatch {
  let state: DayOpen = fromStock(live.part('stock'));
  // ⚠️ QA19-1: and the day frames since that catch-up (a panel mounted after Start day)
  for (const m of live.since?.() ?? []) {
    if (m.event.event_type === 'BusinessDayOpened') state = 'open';
    if (m.event.event_type === 'BusinessDayClosed') state = 'closed';
  }
  const listeners = new Set<() => void>();
  const set = (next: DayOpen) => {
    if (next === state) return;
    state = next;
    for (const l of [...listeners]) l();
  };
  const off = live.subscribe((m) => {
    if (m.kind === 'catch_up' && m.state['stock'] !== undefined) set(fromStock(m.state['stock']));
    if (m.kind === 'event' && m.event.event_type === 'BusinessDayOpened') set('open');
    if (m.kind === 'event' && m.event.event_type === 'BusinessDayClosed') set('closed');
  });
  const offHere = onDayStartedHere(() => set('open'));
  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      off();
      offHere();
    },
  };
}
