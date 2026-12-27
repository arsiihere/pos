import type { InventoryDayResponse } from '@pos/events';
import { useEffect, useRef, useState } from 'react';
import type { InventoryApi } from './api';
import type { DayRead } from './EntryCard';

const LOADING: DayRead = { k: 'loading' };

/** 08 v1.4.5 S1b-8 – S1b-10: one day of its own beside the shown one, read when `id` or `tick` changes; null = none. */
export function useDayRead(api: InventoryApi, id: string | null, tick: number, onRead: (v: InventoryDayResponse) => void, shown: InventoryDayResponse | null): DayRead {
  const [got, setGot] = useState<{ id: string | null; r: DayRead }>({ id: null, r: LOADING });
  const told = useRef(onRead);
  told.current = onRead;
  useEffect(() => {
    if (id === null) return;
    let on = true;
    void api.day(id).then((r) => {
      if (!on) return;
      if (r.ok) told.current(r.data);
      setGot({ id, r: r.ok ? { k: 'ok', view: r.data } : { k: r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_FOUND' ? 'gone' : 'failed' } });
    });
    return () => {
      on = false;
    };
  }, [api, id, tick]);
  // the page read the same day since: what it shows is newer (QA P2-12), no read more
  useEffect(() => {
    if (id !== null && shown?.business_day_id === id) setGot((g) => (g.id === id ? { id, r: { k: 'ok', view: shown } } : g));
  }, [id, shown]);
  return got.id === id ? got.r : LOADING;
}
