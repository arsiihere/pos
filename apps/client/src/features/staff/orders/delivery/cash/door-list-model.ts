import type { HubError, HubResult } from '../../../../../api/hub-admin';
import { newUlid } from '../../../../../app/ulid';
import { t } from '../../../../../i18n';
import { errorKey, fill } from '../../../../../i18n/en';
import { withShortDate } from '../../../../../i18n/token-label';
import { billingErrorKey, refusalName } from '../../../../billing/errors';
import type { StaffTransport } from '../../api';
import type { GiveBack } from './model';

// 12r v0.10 §3.7a, §6.4 #17 / #19, §6.7a (12r-plan 4.6; frame DoorList): Rider cash → Door payments, the pure part: what each payment
// of the last 30 days needs now, the search over the rows read, and the calls. The hub decides who gets how much.

/** one row of `door-payments` */
export interface DoorPayment {
  door_payment_id: string;
  order_id: string;
  trip_id: string;
  token_label: string;
  business_date: string;
  recorded_at: number;
  rider: { staff_id: string; name: string };
  mode_id: string;
  shown_minor: number;
  seen_minor: number | null;
  state: 'live' | 'unmatched' | 'settled' | 'not_counted' | 'closed';
  reason: string | null;
  owed_to: 'customer' | 'rider' | null;
  owed_minor: number;
  source: 'rider' | 'cashier';
  order_state: string;
  reference: string | null;
  customer_name: string | null;
  has_photo: boolean;
  /** ⚠️ 12r v0.12 PH-2 (QA R-58), additive: his phone still has to send it */
  photo_due?: boolean;
  returned: { at: number; alert_id: string; to_customer_minor: number; to_rider_minor: number } | null;
  /** ⚠️ v0.12 second round (QA R-25): its open request, whoever asked */
  asked_alert_id: string | null;
}

/**
 * `settle` = its order is not settled yet (Check later): the settle answers it · `return` = it is on no bill: when it is in the
 * account, cash goes back · `owed` = counted, and too much was paid · `done` = nothing is left to do
 */
export type DoorNeed = 'settle' | 'return' | 'owed' | 'done';
const FINISHED = new Set(['settled', 'came_back', 'cancelled']);
export function needOf(p: DoorPayment): DoorNeed {
  if (p.state === 'closed') return 'done';
  if (p.state === 'settled') return p.owed_minor > 0 ? 'owed' : 'done';
  return p.state === 'live' || !FINISHED.has(p.order_state) ? 'settle' : 'return';
}
export const amountOf = (p: DoorPayment): number => (needOf(p) === 'owed' ? p.owed_minor : (p.seen_minor ?? p.shown_minor));

const plain = (s: string): string => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** number, order or name; spaces and dashes of a number do not matter */
export function matches(p: DoorPayment, search: string): boolean {
  const q = plain(search);
  return q === '' || [p.reference, p.token_label, p.customer_name, p.rider.name].some((x) => x !== null && plain(x).includes(q));
}
/** what still needs somebody first; each part newest first, as the hub sends them */
export const listed = (rows: readonly DoorPayment[], search: string): DoorPayment[] => {
  const found = rows.filter((p) => matches(p, search));
  return [...found.filter((p) => needOf(p) !== 'done'), ...found.filter((p) => needOf(p) === 'done')];
};

export type ReturnTarget = { door_payment_id: string } | { door_payment_id: string; order_id: string; trip_id: string } | GiveBack['target'];
export interface AskReturn {
  target: ReturnTarget;
  mode_id?: string;
  reference?: string;
  seen_minor?: number;
}
export type AskResult =
  | { changed: false }
  | { pending: { alert_id: string }; already_asked?: true; to?: 'customer' | 'rider' | null; cash_minor?: number; rider_name?: string; ask_whose?: boolean; customer_minor?: number; rider_minor?: number; card_code_used_before?: true };

/** §6.4a: who gets how much; `name` = the rider's, null for the customer */
export interface DoorSlip {
  printed: boolean;
  token_label: string;
  to: 'customer' | 'rider';
  name: string | null;
  cash_minor: number;
}
export type DoorTransport = Pick<StaffTransport, 'query' | 'command'> & { page<T>(path: string): Promise<HubResult<{ data: T; next_cursor: string | null }>> };
export const doorListApi = (staff: DoorTransport) => ({
  page: (cursor: string | null) => staff.page<{ payments: DoorPayment[] }>(`/queries/door-payments${cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`}`),
  ask: (p: AskReturn) => staff.command<AskResult>('CloseDoorPayment', p),
  /** ⚠️ QA R-40: what the order costs, by method; empty = not known */
  prices: (order_id: string) => staff.page<{ order_prices?: Record<string, number> }>(`/queries/door-payments?order_id=${encodeURIComponent(order_id)}`),
  close: (door_payment_id: string, note: string) => staff.command<{ changed: boolean }>('ResolveDoorPayment', { door_payment_id, note }),
  withdraw: (alert_id: string) => staff.command('WithdrawRequest', { alert_id }),
  slip: (alert_id: string) => staff.command<DoorSlip>('PrintDoorReturnSlip', { alert_id }),
});
/** row 10: a payment nobody recorded, on that trip of the order */
export const newPayment = (order_id: string, trip_id: string): ReturnTarget => ({ door_payment_id: newUlid(), order_id, trip_id });

/** `order`: the order she asked for, where a text names it */
export function doorError(e: HubError, order = ''): string {
  if (e.kind !== 'api') return t('line.err.lost'); // 12r QA R-67
  const d = e.details;
  const id = typeof d['identifier'] === 'string' ? withShortDate(d['identifier']) : null;
  if (e.code === 'PAYMENT_REFERENCE_DUPLICATE') return id === null ? t('ds.err.duplicate_reference') : fill(t('dpay.err.used'), { d: id });
  if (e.code === 'DELIVERY_ID_ALREADY_EXISTS') return t('dpay.err.in_list');
  if (e.code === 'PERMISSION_DENIED' && d['reason'] === 'own_request') return t('dpay.err.own');
  if (e.code === 'DELIVERY_STATE_CHANGED') {
    if (d['reason'] === 'payment_not_received') return t('dpay.err.not_received');
    if (d['reason'] === 'not_settled') return t('dpay.err.not_settled');
    if (d['reason'] === 'not_paid_without_it') return fill(t('dpay.err.verify_first'), { order, verify: t('billing.verify.title') }); // ⚠️ 12r QA R-22
  }
  const key = billingErrorKey(e.code, d);
  return key === 'errors.UNKNOWN' ? t(errorKey(e.code)) : fill(t(key), { name: refusalName(d) });
}
