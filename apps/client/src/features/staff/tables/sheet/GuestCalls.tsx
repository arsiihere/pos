import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { dishesText } from '../../../alerts/labels';
import { useShell } from '../../shell/hooks';
import type { TableCall } from '../contracts';
import { tableErrorKey } from '../errors';
import type { MapAlertRow } from '../map/filters';
import { needsTitle } from '../map/FloorNeeds';

/** a call reaches only whoever is alerted; the sheet of anybody else looks again by itself */
const AGAIN_MS = 10_000;

const title = (c: TableCall): string => {
  if (c.reason === 'bill') return [t('alert.guest_call.card_bill'), c.word].filter((x) => x !== null).join(' · ');
  return needsTitle({ kind: c.reason === 'shortcut' ? 'guest' : c.reason === 'dirty' ? 'guest_dirty' : 'qr_not_sent', ...(c.word === null ? {} : { word: c.word }) });
};

/**
 * 02q B-1, B-14: what the guests of this table asked for, each with Done, for whoever opens the sheet. A banner, the inbox
 * and a phone's floor all lead here. `rows` = this person's own alerts: one that comes or goes is a reason to read again.
 */
export function GuestCalls({ rows, table_id, off }: { rows: readonly MapAlertRow[]; table_id: string; off: boolean }) {
  const { tables, toasts, clock, permissions, live, config } = useShell();
  const [calls, setCalls] = useState<readonly TableCall[]>([]);
  // a phone may still call after ordering was switched off (R12-2)
  const on = config.snapshot()?.table_qr != null;
  const asked = useRef(0);
  const read = useCallback(async () => {
    const mine = (asked.current += 1);
    const r = await tables.tableGuests(table_id);
    if (r.ok && mine === asked.current) setCalls(r.data.calls ?? []);
  }, [tables, table_id]);
  const own = rows.flatMap((r) => (r.kind === 'guest_call' ? [`${r.alert_id}${r.state}`] : [])).join();
  useEffect(() => {
    if (on) void read();
  }, [on, read, own]);
  useEffect(() => {
    if (!on) return;
    const stop = live.subscribe((m) => {
      if (m.kind === 'guests' || m.kind === 'reconnect' || m.kind === 'visible') void read();
    });
    const again = setInterval(() => void read(), AGAIN_MS);
    return () => {
      stop();
      clearInterval(again);
      asked.current += 1;
    };
  }, [on, read, live]);
  if (calls.length === 0) return null;
  const done = (alert_id: string) =>
    void tables.closeGuestCall({ alert_id }).then((r) => {
      if (!r.ok) toasts.show({ text: t(tableErrorKey(r.error)), tone: 'warn' });
      return read();
    });
  return (
    <div className="dn-gcalls" data-guest-calls="">
      {calls.map((c) => (
        <div key={c.alert_id} className="dn-gcalls__r">
          <span>
            <b>{title(c)}</b>
            <small>{fill(t('tables.ny.ago'), { n: String(Math.max(0, Math.floor((clock.nowMs() - c.raised_at) / 60_000))) })}{c.dishes.length === 0 ? '' : ` · ${dishesText(c.dishes)}`}</small>
          </span>
          {permissions.allowed('take-order') && (
            <button type="button" className="btn" data-done={c.alert_id} disabled={off} onClick={() => done(c.alert_id)}>
              {t('dn.ny.done')}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
