import { useEffect, useState } from 'react';
import type { OwnerViewHead } from '@pos/domain';
import type { OwnerError, OwnerRangeRead, OwnerResult } from './api';
import { headOf, type RangeHead } from './rangeLabel';

// One read per key (a tab's range): the newest answer wins; a failed re-read keeps the last figures, marked stale.
export type ReadState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: OwnerError }
  | { status: 'ok'; data: T; stale: boolean };

export function useRead<T>(key: string, read: () => Promise<OwnerResult<T>>): [ReadState<T>, () => void] {
  const [state, setState] = useState<ReadState<T>>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let live = true;
    void read().then((answer) => {
      if (!live) return;
      setState((prev) => {
        if (answer.ok) return { status: 'ok', data: answer.data, stale: false };
        if (prev.status === 'ok' && answer.error.kind === 'network') return { ...prev, stale: true };
        return { status: 'error', error: answer.error };
      });
    });
    return () => {
      live = false;
    };
    // the key names the read (`read` is a new closure every render)
  }, [key, nonce]);
  return [state, () => setNonce((n) => n + 1)];
}

/** Q07-6: hand the range read's head (its time, earlier-hub sessions, staleness) up to the status strip. */
export function useHead<V extends OwnerViewHead>(state: ReadState<OwnerRangeRead<V>>, onHead?: (head: RangeHead | null) => void): void {
  const head = state.status === 'ok' && !state.data.building ? headOf(state.data.view, state.stale) : null;
  const key = head === null ? '' : `${head.now}|${head.offset}|${head.earlier}|${head.stale}`;
  useEffect(() => {
    onHead?.(head);
    // the key names the head (a new object every render)
  }, [key, onHead]);
}
