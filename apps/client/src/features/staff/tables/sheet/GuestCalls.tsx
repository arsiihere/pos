import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { dishesText } from '../../../alerts/labels';
import { useShell } from '../../shell/hooks';
import type { MapTile } from '../contracts';
import { tableErrorKey } from '../errors';
import { guestItemsOf, type MapAlertRow } from '../map/filters';
import { HAS_DONE, needsTitle } from '../map/FloorNeeds';

/** 02q B-1: what the guests of this table asked for, each with Done. A banner, the inbox and a phone's floor all lead here. */
export function GuestCalls({ rows, tile, off }: { rows: readonly MapAlertRow[]; tile: MapTile; off: boolean }) {
  const { tables, toasts, clock, permissions } = useShell();
  const calls = guestItemsOf(rows, [tile]).filter((c) => c.kind === 'guest_bill' || HAS_DONE.has(c.kind));
  if (calls.length === 0) return null;
  const done = (alert_id: string) =>
    void tables.closeGuestCall({ alert_id }).then((r) => {
      if (!r.ok) toasts.show({ text: t(tableErrorKey(r.error)), tone: 'warn' });
    });
  return (
    <div className="dn-gcalls" data-guest-calls="">
      {calls.map((c) => (
        <div key={c.alert_id} className="dn-gcalls__r">
          <span>
            <b>{c.kind === 'guest_bill' ? [t('alert.guest_call.card_bill'), c.word].filter((x) => x !== null).join(' · ') : needsTitle({ kind: c.kind, ...(c.word === null ? {} : { word: c.word }) })}</b>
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
