import type { BranchConfig } from '@pos/events';
import { useState } from 'react';
import type { HubResult } from '../../../../api/hub-admin';
import { t } from '../../../../i18n';
import { Ico } from '../../../alerts/ui';
import type { CartLine } from './cart';
import { PHONE_RE, phoneDigits } from './contact';
import { pastOrderLines, repeatCartLines, type CustomerOrders } from './repeat';

// ⚠️ 12 v1.5 DR-12 + 02b v1.0.25 §6.18b (frames OrderRegular / OrderRegular_800 "Ordered before · Repeat", 02b-TK TK-D01
// PhoneRepeat): "Past orders" one tap away under the caller's phone, on the delivery and the takeaway order screens.
// The read needs `view-customer-contact` (hidden without it; a 403 says so) and is logged by the hub
// (`countsAsActivity`), so it is made only when tapped. Repeat adds the visit's on-menu lines to the cart, priced from
// today's menu (the result has no prices, D25; an amount per visit is open as 12-Q47). Off-menu lines are greyed.

type Api = { query<T>(path: string): Promise<HubResult<T>> };
type State = { kind: 'closed' } | { kind: 'loading' } | { kind: 'denied' } | { kind: 'failed' } | { kind: 'list'; body: CustomerOrders };

export interface PastOrdersProps {
  phone: string | undefined;
  api: Api;
  /** the person may view customer contact (02b §6.18b permission) */
  allowed: boolean;
  config: BranchConfig;
  disabled: boolean;
  dateText(ms: number): string;
  newKey(): string;
  onRepeat(lines: CartLine[]): void;
}

export function PastOrders(p: PastOrdersProps) {
  const digits = p.phone === undefined ? null : phoneDigits(p.phone);
  const whole = digits !== null && PHONE_RE.test(digits) ? digits : null;
  const [state, setState] = useState<{ for: string; s: State } | null>(null);
  if (!p.allowed || whole === null) return null;
  const s: State = state?.for === whole ? state.s : { kind: 'closed' };
  const open = async () => {
    setState({ for: whole, s: { kind: 'loading' } });
    const r = await p.api.query<CustomerOrders>(`/queries/customer-orders?phone=${encodeURIComponent(whole)}`).catch(() => null);
    if (r === null || !r.ok) {
      const denied = r !== null && !r.ok && r.error.kind === 'api' && r.error.status === 403;
      setState({ for: whole, s: { kind: denied ? 'denied' : 'failed' } });
      return;
    }
    setState({ for: whole, s: { kind: 'list', body: r.data } });
  };
  if (s.kind === 'closed' || s.kind === 'failed') {
    return (
      <div className="past-orders">
        <button type="button" className="tk-btn" data-past-orders-open="" disabled={p.disabled} onClick={() => void open()}>
          <Ico name="repeat" />
          {t('rp.open')}
        </button>
        {s.kind === 'failed' && (
          <p className="fld__e" role="status" data-past-orders-failed="">
            {t('rp.failed')}
          </p>
        )}
      </div>
    );
  }
  return (
    <section className="past-orders" aria-label={t('rp.title')}>
      <header className="past-orders__head">
        <strong>{t('rp.title')}</strong>
        <button type="button" className="tk-btn" onClick={() => setState(null)}>
          {t('rp.close')}
        </button>
      </header>
      {s.kind === 'loading' && <p className="muted">{t('rp.loading')}</p>}
      {s.kind === 'denied' && (
        <p className="muted" data-past-orders-denied="">
          {t('rp.denied')}
        </p>
      )}
      {s.kind === 'list' && s.body.last.length === 0 && (
        <p className="muted" data-past-orders-empty="">
          {t('rp.empty')}
        </p>
      )}
      {s.kind === 'list' &&
        s.body.last.map((v) => {
          const rows = pastOrderLines(v.lines, p.config);
          const any = v.lines.some((l) => l.on_menu);
          return (
            <div key={v.order_id} className="past-order" data-past-order={v.order_id}>
              <div className="past-order__when num" dir="ltr">
                {p.dateText(v.placed_at)}
              </div>
              <ul className="past-order__lines">
                {rows.map((r, i) => (
                  <li key={i} className={r.on_menu ? undefined : 'muted'} {...(r.on_menu ? {} : { 'data-off-menu': '' })}>
                    <span className="num" dir="ltr">
                      {r.quantity === null ? '' : `${r.quantity}× `}
                    </span>
                    <span dir="auto">{r.name ?? t('rp.gone_item')}</span>
                    {r.quantity === null && r.on_menu && <span className="muted"> · {t('rp.weigh_again')}</span>}
                    {!r.on_menu && <span> · {t('rp.off_menu')}</span>}
                  </li>
                ))}
              </ul>
              <button type="button" className="tk-btn tk-btn--primary" data-repeat="" disabled={p.disabled || !any} onClick={() => p.onRepeat(repeatCartLines(v.lines, p.config, p.newKey))}>
                <Ico name="repeat" />
                {t('rp.repeat')}
              </button>
            </div>
          );
        })}
    </section>
  );
}
