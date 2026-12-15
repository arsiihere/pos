import { useCallback, useEffect, useState } from 'react';
import type { OwnerViewHead } from '@pos/domain';
import type { OwnerError, OwnerRangeRead, OwnerResult } from './api';
import { headOf, type RangeHead } from './rangeLabel';

// One read per key (a tab's range): the newest answer wins; a failed re-read keeps the last figures, marked stale.
export type ReadState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: OwnerError }
  | { status: 'ok'; data: T; stale: boolean; /** Client time of the last good read. */ at: number };

/** Q07-11 (07 §8 "a stale figure is dimmed with its As of"): a figure with no good read for this long is stale. */
export const STALE_AFTER_MS = 120_000;

/** The client clock, ticking every 15 s and when the page shows again: what ages a read. */
export function useClock(every = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, every);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [every]);
  return now;
}

export function useRead<T>(key: string, read: () => Promise<OwnerResult<T>>): [ReadState<T>, () => void] {
  const [state, setState] = useState<ReadState<T>>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);
  const now = useClock();
  useEffect(() => {
    let live = true;
    void read().then((answer) => {
      if (!live) return;
      setState((prev) => {
        if (answer.ok) return { status: 'ok', data: answer.data, stale: false, at: Date.now() };
        if (prev.status === 'ok' && answer.error.kind === 'network') return { ...prev, stale: true };
        return { status: 'error', error: answer.error };
      });
    });
    return () => {
      live = false;
    };
    // the key names the read (`read` is a new closure every render)
  }, [key, nonce]);
  // a read with no good answer for over 2 min reads as stale, though no read failed
  const aged = state.status === 'ok' && !state.stale && now - state.at > STALE_AFTER_MS;
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return [aged && state.status === 'ok' ? { ...state, stale: true } : state, retry];
}

/** Q07-6: hand the range read's head (its time, earlier-hub sessions, staleness) up to the status strip. */
export function useHead<V extends OwnerViewHead>(state: ReadState<OwnerRangeRead<V>>, onHead?: (head: RangeHead | null) => void): void {
  const head = state.status === 'ok' && !state.data.building ? headOf(state.data.view, state.stale) : null;
  const key = head === null ? '' : `${head.at}|${head.offset}|${head.earlier}|${head.stale}|${head.notLive}`;
  useEffect(() => {
    onHead?.(head);
    // the key names the head (a new object every render)
  }, [key, onHead]);
}
