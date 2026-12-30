import { useCallback, useEffect, useRef, useState } from 'react';
import { useShell } from '../../shell/hooks';
import type { TableCall } from '../contracts';
import type { MapAlertRow } from '../map/filters';

const AGAIN_MS = 10_000;

/**
 * 02q B-14, V-11: reads now, and again while the sheet stands open. What the guests do sends no event, and a call reaches
 * only whoever is alerted: the sheet of anybody else looks again by itself.
 */
export function useReadWhileOpen(on: boolean, read: () => Promise<void>): void {
  const { live } = useShell();
  useEffect(() => {
    if (!on) return;
    void read();
    const stop = live.subscribe((m) => {
      if (m.kind === 'guests' || m.kind === 'reconnect' || m.kind === 'visible') void read();
    });
    const again = setInterval(() => void read(), AGAIN_MS);
    return () => {
      stop();
      clearInterval(again);
    };
  }, [on, read, live]);
}

/** 02q B-14: the open calls of the table. `rows` = this person's own alerts: one that comes or goes is a reason to read again. */
export function useTableCalls(table_id: string, rows: readonly MapAlertRow[]): { calls: readonly TableCall[]; read: () => Promise<void> } {
  const { tables, config } = useShell();
  const [calls, setCalls] = useState<readonly TableCall[]>([]);
  const asked = useRef(0);
  const own = rows.flatMap((r) => (r.kind === 'guest_call' ? [`${r.alert_id}${r.state}`] : [])).join();
  const read = useCallback(async () => {
    const mine = (asked.current += 1);
    const r = await tables.tableGuests(table_id);
    if (r.ok && mine === asked.current) setCalls(r.data.calls ?? []);
    // `own` only says when
  }, [tables, table_id, own]);
  // a phone may still call after ordering was switched off (R12-2)
  useReadWhileOpen(config.snapshot()?.table_qr != null, read);
  return { calls, read };
}
