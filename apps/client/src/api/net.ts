// ⚠️ 00 v1.16 §8.7 (QA14 NET, CR-1 … CR-10): the shared request rules of every hub-served page and the tablet's staff
// page. One place for the numbers; the staff api (features/staff/api.ts), the KDS client and the shell use these.

/** CR-1: no request waits longer for its answer */
export const REQUEST_TIMEOUT_MS = 10_000;
/** CR-2: an identical read in flight longer than this is aborted and sent again (its callers get the new answer) */
export const JOIN_MAX_AGE_MS = 3_000;
/** CR-10: a hidden page polls at most this often */
export const HIDDEN_POLL_MS = 60_000;

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** CR-1: `fetch` with a 10 s time limit; the caller's own signal (if any) still aborts it first. */
export function withTimeout(fetchFn: FetchFn, timeoutMs: number = REQUEST_TIMEOUT_MS): FetchFn {
  return (input, init) => {
    const ctrl = new AbortController();
    const outer = init?.signal ?? null;
    const onOuter = () => ctrl.abort(outer?.reason);
    if (outer !== null) {
      if (outer.aborted) ctrl.abort(outer.reason);
      else outer.addEventListener('abort', onOuter, { once: true });
    }
    const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs);
    return fetchFn(input, { ...init, signal: ctrl.signal }).finally(() => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onOuter);
    });
  };
}

/** CR-6: are the hub's reads answering? false from a read with no answer until the next answer. */
export interface ReadHealth {
  ok(): boolean;
  report(answered: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createReadHealth(): ReadHealth {
  let ok = true;
  const listeners = new Set<() => void>();
  return {
    ok: () => ok,
    report(answered) {
      if (answered === ok) return;
      ok = answered;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** CR-5: one selection's read. `current()` is false once a newer selection (or `abort()`) replaced it. */
export interface Ticket {
  signal: AbortSignal;
  current(): boolean;
}

/** CR-5: the latest selection wins — a new ticket aborts the read of the previous one. */
export function createLatest(): { next(): Ticket; abort(): void } {
  let gen = 0;
  let ctrl: AbortController | null = null;
  const abort = () => {
    gen += 1;
    ctrl?.abort();
    ctrl = null;
  };
  return {
    next() {
      abort();
      const mine = gen;
      const c = new AbortController();
      ctrl = c;
      return { signal: c.signal, current: () => mine === gen && !c.signal.aborted };
    },
    abort,
  };
}

/**
 * CR-10: run `poll` every `ms` while the page is visible, at most every HIDDEN_POLL_MS while hidden, at once when it
 * turns visible (after the poll in flight, 00 v1.19 IQ26-1); a tick is skipped while the last poll is still in flight.
 * Returns stop().
 */
export function pollEvery(
  poll: () => Promise<unknown> | void,
  ms: number,
  o: { isHidden?: () => boolean; onVisible?: (fn: () => void) => () => void; hiddenMs?: number } = {},
): () => void {
  const isHidden = o.isHidden ?? (() => typeof document !== 'undefined' && document.hidden);
  const hiddenMs = Math.max(o.hiddenMs ?? HIDDEN_POLL_MS, ms);
  let busy = false;
  let again = false;
  let stopped = false;
  let sinceLast = 0;
  const run = () => {
    if (busy || stopped) return;
    busy = true;
    sinceLast = 0;
    void Promise.resolve()
      .then(poll)
      .catch(() => undefined)
      .finally(() => {
        busy = false;
        if (again) {
          again = false;
          run();
        }
      });
  };
  // ⚠️ Changed by 00 v1.19 (IQ26-1): the read on turning visible never takes the answer of a poll that left while the
  // page was hidden: it runs once more when that poll ends (an interval tick is still skipped, CR-10)
  const fresh = () => {
    if (busy) again = true;
    else run();
  };
  const timer = setInterval(() => {
    sinceLast += ms;
    if (isHidden() && sinceLast < hiddenMs) return;
    run();
  }, ms);
  const onVisible =
    o.onVisible ??
    ((fn: () => void) => {
      if (typeof document === 'undefined') return () => undefined;
      const h = () => {
        if (!document.hidden) fn();
      };
      document.addEventListener('visibilitychange', h);
      return () => document.removeEventListener('visibilitychange', h);
    });
  const off = onVisible(fresh);
  return () => {
    stopped = true;
    clearInterval(timer);
    off();
  };
}
