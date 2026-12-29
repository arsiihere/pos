import { useCallback, useEffect, useRef, useState } from 'react';
import { onRequestClosed } from '../../../../alerts/request-closes';
import { useShell } from '../../../shell/hooks';
import { PERMIT_POLL_MS, permitStateOf } from '../intake/use-intake';

// 12r v0.10 §3.7a: the returns this desk asked a manager for. The answers are read as RiderSettle reads its own: my-requests on
// opening, every 15 s, on a reconnect and at once on the request's close. They are heard with the list closed too, because the
// desk that asked prints the slip.

export interface Asked<T> {
  alert_id: string;
  waiting_for: string[];
  of: T;
}

export function useAsked<T>(onAnswer: (a: Asked<T>, state: 'approved' | 'rejected' | 'closed') => void) {
  const shell = useShell();
  const [asked, setAsked] = useState<Array<Asked<T>>>([]);
  const now = useRef(asked);
  now.current = asked;
  const tell = useRef(onAnswer);
  tell.current = onAnswer;
  const drop = useCallback((alert_id: string) => {
    now.current = now.current.filter((x) => x.alert_id !== alert_id);
    setAsked(now.current);
  }, []);
  const add = useCallback((a: Asked<T>) => {
    now.current = [...now.current.filter((x) => x.alert_id !== a.alert_id), a];
    setAsked(now.current);
  }, []);
  const some = asked.length > 0;
  useEffect(() => {
    if (!some) return;
    let live = true;
    const read = async () => {
      const res = await shell.api.query<{ requests?: unknown }>('/queries/my-requests').catch(() => null);
      if (!live || res === null || !res.ok) return;
      const rows = Array.isArray(res.data?.requests) ? res.data.requests : [];
      for (const a of now.current) {
        const next = permitStateOf(rows, a.alert_id, { alert_id: a.alert_id, state: 'pending', waiting_for: a.waiting_for });
        if (next.state === 'pending') {
          if (next.waiting_for.join() !== a.waiting_for.join()) add({ ...a, waiting_for: next.waiting_for });
          continue;
        }
        drop(a.alert_id);
        tell.current(a, next.state === 'approved' || next.state === 'rejected' ? next.state : 'closed');
      }
    };
    void read();
    const timer = setInterval(() => void read(), PERMIT_POLL_MS);
    const off = shell.live.subscribe((m) => {
      if (m.kind === 'reconnect') void read();
    });
    const offClosed = onRequestClosed((id) => {
      if (now.current.some((x) => x.alert_id === id)) void read();
    });
    return () => {
      live = false;
      clearInterval(timer);
      off();
      offClosed();
    };
  }, [some, shell.api, shell.live, add, drop]);
  return { asked, add, drop };
}
