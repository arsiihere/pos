import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { dishesText } from '../../../alerts/labels';
import { useShell } from '../../shell/hooks';
import type { TableCall } from '../contracts';
import { tableErrorKey } from '../errors';
import { needsTitle } from '../map/FloorNeeds';

const title = (c: TableCall): string => {
  if (c.reason === 'bill') return [t('alert.guest_call.card_bill'), c.word].filter((x) => x !== null).join(' · ');
  return needsTitle({ kind: c.reason === 'shortcut' ? 'guest' : c.reason === 'dirty' ? 'guest_dirty' : 'qr_not_sent', ...(c.word === null ? {} : { word: c.word }) });
};

/**
 * 02q B-1, B-14: what the guests of this table asked for, each with Done, for whoever opens the sheet. A banner, the inbox
 * and a phone's floor all lead here.
 */
export function GuestCalls({ calls, read, off }: { calls: readonly TableCall[]; read: () => Promise<void>; off: boolean }) {
  const { tables, toasts, clock, permissions } = useShell();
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
