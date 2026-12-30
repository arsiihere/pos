import type { GuestsNow } from '@pos/events';
import { useMemo, useSyncExternalStore } from 'react';
import type { LiveBus } from './live';

const NOBODY: GuestsNow = [];

/** 02q C-6, S-1a: the guests' phones as the hub last said; nobody with an older hub or without a socket yet. */
export function useGuestsNow(live: LiveBus): GuestsNow {
  const subscribe = useMemo(() => (onChange: () => void) => live.subscribe((m) => (m.kind === 'guests' || m.kind === 'catch_up') && onChange()), [live]);
  return useSyncExternalStore(subscribe, () => (live.part('guests') as GuestsNow | undefined) ?? NOBODY);
}

/** C-6: free table → how many phones choose there */
export function useChoosing(live: LiveBus): ReadonlyMap<string, number> {
  const now = useGuestsNow(live);
  return useMemo(() => new Map(now.filter((g) => g.seating_id === null).map((g) => [g.table_id, g.phones])), [now]);
}
