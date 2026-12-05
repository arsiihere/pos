// ⚠️ 02a v1.1.15 §3.13 DN-19c (owner 2026-12-05, D7 Option 1): Ask for bill is held on the tablet for 5 s with an Undo
// toast. `RequestBill` goes out when the 5 s end; it goes out AT ONCE — never dropped — when the page is hidden
// (`visibilitychange` → hidden, `pagehide`), the sheet closes (the sheet calls `flush` on unmount) or the app navigates
// to another route (`hashchange` to another path); only Undo drops it. The send itself is the normal enqueue (a failed
// or offline send is queued like any RequestBill, P-1f); the hold never retries. One ask per seating while held
// (a double tap → one ask, #109). Memory only: a reload inside the 5 s is a page hide, so it has already sent.

export const BILL_HOLD_MS = 5_000;

export interface BillHold {
  /** holds the ask for `key` (the seating); false when one is already held for it (nothing new held) */
  start(key: string, send: () => void): boolean;
  /** drops the held ask; false when nothing is held for `key` (already sent or never asked) */
  undo(key: string): boolean;
  /** sends every held ask now */
  flush(): void;
  pending(key: string): boolean;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

const pathOf = (hash: string): string => {
  const h = hash.replace(/^#/, '');
  const q = h.indexOf('?');
  return q < 0 ? h : h.slice(0, q);
};

export function createBillHold(): BillHold {
  const held = new Map<string, { send: () => void; timer: ReturnType<typeof setTimeout> }>();
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const l of [...listeners]) l();
  };
  let path = typeof window === 'undefined' ? '' : pathOf(window.location.hash);

  const fire = (key: string): void => {
    const entry = held.get(key);
    if (entry === undefined) return;
    held.delete(key);
    clearTimeout(entry.timer);
    try {
      entry.send();
    } catch {
      // the send is the normal enqueue, which queues or reports its own failures; the hold has nothing to retry
    }
    tell();
  };
  const flush = (): void => {
    for (const key of [...held.keys()]) fire(key);
  };
  const onVisibility = (): void => {
    if (document.visibilityState === 'hidden') flush();
  };
  const onHash = (): void => {
    const next = pathOf(window.location.hash);
    if (next !== path) flush();
    path = next;
  };
  if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    window.addEventListener('hashchange', onHash);
  }

  return {
    start(key, send) {
      if (held.has(key)) return false;
      path = typeof window === 'undefined' ? path : pathOf(window.location.hash);
      held.set(key, { send, timer: setTimeout(() => fire(key), BILL_HOLD_MS) });
      tell();
      return true;
    },
    undo(key) {
      const entry = held.get(key);
      if (entry === undefined) return false;
      clearTimeout(entry.timer);
      held.delete(key);
      tell();
      return true;
    },
    flush,
    pending: (key) => held.has(key),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      for (const entry of held.values()) clearTimeout(entry.timer);
      held.clear();
      listeners.clear();
      if (typeof window !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', flush);
        window.removeEventListener('hashchange', onHash);
      }
    },
  };
}

let shared: BillHold | null = null;
/** The page's one hold (the sheet and its Undo toast share it). */
export function billHold(): BillHold {
  shared ??= createBillHold();
  return shared;
}
