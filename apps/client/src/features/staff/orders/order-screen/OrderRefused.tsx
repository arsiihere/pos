import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { Dialog, Ico } from '../../../alerts/ui';

// ⚠️ 02a v1.1.14 §8 (DN-10, frame OrderRefused; owner ruling 2026-12-03): the table was given to someone else while
// this cart was open — the hub would refuse it, so nothing was sent and the cart is kept. "Keep as held" (primary) keeps
// it on this tablet; "Send it to Owais" only for a take-order-anywhere holder (the lock hook's `can_send`), else the
// plain note that only a manager can send to someone else's table. Never sent to a table the waiter did not see.

export function OrderRefused(p: { table: string; who: string | null; items: number; canSend: boolean; sheet: boolean; onKeep(): void; onSendTo(): void; onClose(): void }) {
  const who = p.who ?? t('lock.someone');
  return (
    <Dialog sheet={p.sheet} labelledBy="refused-t" onClose={p.onClose}>
      <div className="dlg__h">
        <div className="dlg__t">
          <h2 id="refused-t">{fill(t('dn.err.moved_t'), { c: p.table, who })}</h2>
          <div className="ac__who">{fill(t('dn.err.moved_p'), { n: String(p.items) })}</div>
        </div>
      </div>
      <div className="acts acts--eq dn-refused">
        <button type="button" className="btn btn--primary btn--lg" onClick={p.onKeep}>
          <Ico name="pause" />
          {t('dn.err.keep')}
        </button>
        {p.canSend ? (
          <button type="button" className="btn btn--lg" onClick={p.onSendTo}>
            {fill(t('dn.err.send_to'), { who })}
          </button>
        ) : (
          <small className="dn-refused__note">{t('dn.err.no_grant')}</small>
        )}
      </div>
    </Dialog>
  );
}
