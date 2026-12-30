import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HubResult } from '../../../../../api/hub-admin';
import { useShell } from '../../../shell/hooks';
import { useRiderApp } from '../shared/rider-app';
import { createMapApi, type MapApi, type RiderLive } from './api';

// 12r v0.10 §8.3: read again on `rider_moved` (and on what changes a trip or a missed frame), and every 15 s while open.

const EVERY_MS = 15_000;
const DEBOUNCE_MS = 150;

export interface Read<T> {
  data: T | null;
  failed: boolean;
  retry(): void;
}

/** `on: false` = nothing is read. A lost network keeps what was shown (GL-3: it shows its age). */
export function useRiderRead<T>(read: (api: MapApi) => Promise<HubResult<T>>, on: boolean, repeat = true): Read<T> {
  const shell = useShell();
  const api = useMemo(() => (on ? createMapApi(shell.api) : null), [shell.api, on]);
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    if (api === null) return;
    const mine = ++request.current;
    const answer = await (async () => read(api))().catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    if (mine !== request.current) return;
    setFailed(!answer.ok);
    if (answer.ok) setData(answer.data);
    else if (answer.error.kind !== 'network') setData(null);
  }, [api, read]);
  useEffect(() => {
    void load();
    return () => void (request.current += 1);
  }, [load]);
  useEffect(() => {
    if (!on || !repeat) return;
    let soon: ReturnType<typeof setTimeout> | null = null;
    const every = setInterval(() => void load(), EVERY_MS);
    const off = shell.live.subscribe((m) => {
      if (m.kind !== 'rider_moved' && m.kind !== 'delivery_board_changed' && m.kind !== 'reconnect' && m.kind !== 'visible') return;
      if (soon !== null) clearTimeout(soon);
      soon = setTimeout(() => void load(), DEBOUNCE_MS);
    });
    return () => {
      clearInterval(every);
      if (soon !== null) clearTimeout(soon);
      off();
    };
  }, [shell.live, load, on, repeat]);
  return { data, failed, retry: () => void load() };
}

const readLive = (api: MapApi) => api.live();
export const useRiderLive = (on: boolean): Read<RiderLive> => useRiderRead(readLive, on);

const firstPage = (api: MapApi) => api.trips(null);
/** Manager tools → Rider trips and the board's Map: while riders are tracked, and after that while a trail is still kept (one read). */
export function useRiderTripsShown(allowed: boolean): boolean {
  const shell = useShell();
  const may = useRiderApp() && allowed; // ⚠️ 12r v0.12 SW-3
  const on = shell.config.snapshot()?.delivery?.rider_tracking_enabled === true;
  const trips = useRiderRead(firstPage, may && !on, false);
  return may && (on || trips.data?.data.kept === true);
}
