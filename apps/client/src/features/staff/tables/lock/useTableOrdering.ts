import { useEffect, useRef } from 'react';
import { useShell, type Shell } from '../../shell/hooks';
import { TOUCH_EVERY_MS } from './touch';

// ⚠️ 02a v1.1.25 DN-78 (QA17-7): the order screen of a FREE table (before its first send) takes a light "ordering"
// presence — `MarkTableOrdering { on: true }` on open and at the lock's Touch period (the same heartbeat, no timer of its
// own), `{ on: false }` on leaving (unmount, or the first send's seating: `table_id` turns null). Offline it is dropped,
// never queued: the hub's lock tick ends a silent one. It never blocks anything on this screen.

type Mark = (p: { table_id: string; on: boolean }) => Promise<unknown>;

export function useTableOrdering(table_id: string | null): void {
  const shell = useShell();
  const shellRef = useRef<Shell>(shell);
  shellRef.current = shell;
  const online = shell.online;
  useEffect(() => {
    if (table_id === null || !online) return;
    const mark = (on: boolean) => {
      const m = (shellRef.current.tables as { markTableOrdering?: Mark }).markTableOrdering;
      if (m === undefined || !shellRef.current.online) return;
      void m({ table_id, on }).catch(() => undefined);
    };
    mark(true);
    const beat = setInterval(() => mark(true), TOUCH_EVERY_MS);
    return () => {
      clearInterval(beat);
      mark(false);
    };
  }, [table_id, online]);
}
