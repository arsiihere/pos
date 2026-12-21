import { MyRequestRow } from '@pos/events';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../../../../i18n';
import { errorKey } from '../../../../../i18n/en';
import type { Shell } from '../../../shell/hooks';
import { PHONE_RE, phoneDigits } from '../../order-screen/contact';
import type { CartDelivery, CartPermit } from '../shared/intake-model';
import type { CardState, DeliveryCard } from './DeliveryPanel';
import { onRequestClosed } from '../../../../alerts/request-closes';

// ⚠️ 12 v1.4 §8 "Delivery — New order", §6.1 #7, §6.2; 13 §6.2 Q1 `customer-by-phone`; 01d my-requests /
// WithdrawRequest: the data the delivery panel shows. A typed phone (10–13 digits) is looked up once it rests
// (LOOKUP_MS); my blacklisted-cod permit is read from my-requests while it waits (on mount, on an alert event, on a
// reconnect, on its own request's alert_closed frame (12 v1.5 §8), every PERMIT_POLL_MS as the fallback).

export const LOOKUP_MS = 300;
export const PERMIT_POLL_MS = 15_000;

/** my-requests → the permit's state (an unknown id = gone: answered and closed, or withdrawn elsewhere). Pure. */
export function permitStateOf(rows: readonly unknown[], alert_id: string, was: CartPermit): CartPermit {
  for (const r of rows) {
    const p = MyRequestRow.safeParse(r);
    if (!p.success || p.data.alert_id !== alert_id) continue;
    const state = p.data.state === 'pending' ? 'pending' : p.data.state === 'approved' ? 'approved' : p.data.state === 'rejected' ? 'rejected' : 'gone';
    return { alert_id, state, waiting_for: p.data.waiting_for ?? was.waiting_for };
  }
  return { ...was, state: was.state === 'approved' ? 'approved' : 'gone' };
}

/** Q1 by the typed phone; `none` until it is a whole number. */
export function useDeliveryCard(shell: Pick<Shell, 'api'>, phone: string | undefined): CardState {
  const digits = phone === undefined ? null : phoneDigits(phone);
  const whole = digits !== null && PHONE_RE.test(digits) ? digits : null;
  const [state, setState] = useState<{ for: string; card: CardState } | null>(null);
  const api = useRef(shell.api);
  api.current = shell.api;
  useEffect(() => {
    if (whole === null) return;
    let live = true;
    const timer = setTimeout(() => {
      setState({ for: whole, card: { kind: 'looking' } });
      void api.current
        .query<{ customer: DeliveryCard | null }>(`/queries/customer-by-phone?phone=${encodeURIComponent(whole)}`)
        .then((r) => {
          if (!live) return;
          setState({ for: whole, card: !r.ok ? { kind: 'failed' } : r.data.customer === null ? { kind: 'new' } : { kind: 'card', card: r.data.customer } });
        })
        .catch(() => live && setState({ for: whole, card: { kind: 'failed' } }));
    }, LOOKUP_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [whole]);
  if (whole === null) return { kind: 'none' };
  return state?.for === whole ? state.card : { kind: 'looking' };
}

/** ⚠️ 12 v1.6 #7 (QA, owner 12-Q51): what the manager's card shows — a placed delivery's root, or the cart total. */
export interface PermitAbout {
  order_id?: string;
  amount?: number;
}

/** #7 ask, the wait (my-requests), and Take back (01d WithdrawRequest). `about` is read when the ask is sent. */
export function useCashPermit(
  shell: Pick<Shell, 'api' | 'live' | 'toasts' | 'online'>,
  d: CartDelivery | undefined,
  customer_id: string | null,
  onChange: (next: CartDelivery) => void,
  about?: () => PermitAbout,
) {
  const ref = useRef({ shell, d, onChange, about });
  ref.current = { shell, d, onChange, about };
  const pending = d?.permit?.state === 'pending' ? d.permit.alert_id : null;
  useEffect(() => {
    if (pending === null) return;
    let live = true;
    const read = async () => {
      const r = await ref.current.shell.api.query<{ requests?: unknown }>('/queries/my-requests').catch(() => null);
      const cur = ref.current.d;
      if (!live || r === null || !r.ok || cur?.permit?.alert_id !== pending) return;
      const rows = Array.isArray(r.data?.requests) ? r.data.requests : [];
      const next = permitStateOf(rows, pending, cur.permit);
      if (next.state !== cur.permit.state || next.waiting_for.join() !== cur.permit.waiting_for.join()) ref.current.onChange({ ...cur, permit: next, ...(next.state === 'approved' ? { pay_plan: 'cod' as const } : {}) });
    };
    void read();
    const timer = setInterval(() => void read(), PERMIT_POLL_MS);
    const off = ref.current.shell.live.subscribe((m) => {
      if (m.kind === 'reconnect' || (m.kind === 'event' && m.event.event_type.startsWith('Alert'))) void read();
    });
    // ⚠️ 12 v1.5 §8 (owner 2026-12-20): the answer shows at once — its own request's 01d `alert_closed` frame (01d §6.2 (10))
    const offClosed = onRequestClosed((id) => {
      if (id === pending) void read();
    });
    return () => {
      live = false;
      clearInterval(timer);
      off();
      offClosed();
    };
  }, [pending]);
  const ask =
    customer_id === null || !shell.online
      ? undefined
      : async () => {
          const a = ref.current.about?.() ?? {};
          const payload = { customer_id, ...(a.order_id === undefined ? {} : { order_id: a.order_id }), ...(a.order_id !== undefined || a.amount === undefined ? {} : { amount: a.amount }) };
          const r = await ref.current.shell.api.command<{ needed?: false; pending?: { alert_id: string; sent_to: string[] } }>('RequestBlacklistedCod', payload).catch(() => null);
          const cur = ref.current.d;
          if (cur === undefined) return;
          if (r === null || !r.ok) {
            ref.current.shell.toasts.show({ text: r !== null && r.error.kind === 'api' ? t(errorKey(r.error.code)) : t('send.failed'), tone: 'warn' });
            return;
          }
          if (r.data.pending !== undefined) ref.current.onChange({ ...cur, permit: { alert_id: r.data.pending.alert_id, state: 'pending', waiting_for: r.data.pending.sent_to } });
        };
  const takeBack =
    pending === null
      ? undefined
      : async () => {
          const r = await ref.current.shell.api.command('WithdrawRequest', { alert_id: pending }).catch(() => null);
          // ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): a Take back that failed says so; the
          // ask stays pending
          if (r === null || !r.ok) return ref.current.shell.toasts.show({ text: t('ds.take_back_failed'), tone: 'warn' });
          const cur = ref.current.d;
          if (cur === undefined) return;
          const { permit: _p, ...rest } = cur;
          void _p;
          ref.current.onChange(rest);
        };
  return { ask, takeBack };
}
