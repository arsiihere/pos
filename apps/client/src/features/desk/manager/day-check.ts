import { t, type MessageKey } from '../../../i18n';
import { isolated } from '../../inventory/qty';
import { notCountedText } from '../../inventory/reminder';
import type { DeskKey } from '../i18n';
import type { DayCheck } from '../data/manager-types';
import { money } from '../format';

// 05 v1.0.43 DU-24 (CHANGES D-14, D-22, D-25; GAPS G-5): the day-close checklist rows in the frames' order — void
// requests, open shifts, cash differences to sign off, orders not paid, card totals per card method (a blocker, 05 v1.0.41
// DB-28), wallet payments to verify (warn, never a blocker, DB-4), PRA invoices (warn). Close the day turns on only
// when no row is red; Manager home's "{n} things to finish first" is the same count. Orders not paid are red only on
// the hub's own day-close list (`confirmed`); §6.2's open bills alone cannot tell a carried bill, so they warn and the
// hub decides at Close (409 DAY_CLOSE_BLOCKED `unbilled_orders` turns the row red with its list).

export type CheckId = 'voids' | 'shifts' | 'diffs' | 'unbilled' | 'kitchen_unfired' | 'kitchen' | 'card' | 'refunds' | 'verify' | 'fiscal' | 'inventory' | DeliveryCheckId;
/** ⚠️ 05 v1.0.102 DZ-3: one warning row per non-empty part of the X's `delivery_open` */
export type DeliveryCheckId = 'delivery_paid_out' | 'delivery_floats' | 'delivery_owed' | 'delivery_held' | 'delivery_refunds' | 'delivery_door_open' | 'delivery_door_not_checked';
export interface CheckRow {
  id: CheckId;
  state: 'ok' | 'bad' | 'warn';
  /** ⚠️ 05 v1.0.52 QA4-25: red, yet Close stays pressable (the hub decides and names the orders to carry) */
  soft?: boolean;
  title: DeskKey;
  /** ⚠️ 05 v1.0.50 S1: a title from the app's own strings, drawn instead of `title` (the hand-off still says "card machine") */
  titleText?: MessageKey;
  /** null = no line (wallet payments when none is left: no key in the hand-off, urdu-todo) */
  sub: DeskKey | null;
  /** a line from the app's own strings (no hand-off key), drawn when `sub` is null */
  text?: MessageKey;
  /** ⚠️ 05 v1.0.50 QD-8: a row with no hand-off keys — its title and line from the app's own strings ({n}) */
  msg?: { title: MessageKey; sub: MessageKey };
  n: number;
  /** ⚠️ 05 v1.0.76 QA17-19: a warning the manager must tick before Close (the kitchen still working) */
  mustTick?: boolean;
  /** ⚠️ 05 v1.0.102 DZ-3: more words for `text` besides {n} (an amount, the riders) */
  vars?: Readonly<Record<string, string>>;
}

/** ⚠️ 05 v1.0.76 QA17-19: what the manager did on this screen — orders whose unfired paid lines they carried (with the
 *  confirm), and the "Kitchen still working" tick */
export interface KitchenAck {
  carried: ReadonlySet<string>;
  ticked: boolean;
}

/** ⚠️ 05 v1.0.76 QA17-19: the orders of the kitchen still working (cooking, not served / handed over, late), once each */
export function kitchenWorking(c: DayCheck): number {
  const k = c.kitchen;
  return k === undefined ? 0 : new Set([...k.cooking, ...k.waiting, ...k.late].map((o) => o.order_id)).size;
}

export function checkRows(c: DayCheck, ack: KitchenAck = { carried: new Set(), ticked: false }): CheckRow[] {
  const missing = c.card.filter((m) => m.typed_total_minor === null || m.changed_since_typed === true).length; // ⚠️ 05 v1.0.50 S1: per card method; ⚠️ v1.0.117 CT-1
  // ⚠️ 05 v1.0.52 QA4-25 (R4-25): unpaid orders block the close — red from the start (never orange until Close is
  // tried), with Carry to tomorrow offered at once
  const unbilled = c.unbilled.length > 0 ? 'bad' : 'ok';
  return [
    // ⚠️ 05 v1.0.57 P6 (R6-8): every request waiting for a manager, not only voids
    { id: 'voids', state: c.voids.count > 0 ? 'bad' : 'ok', title: 'close.voids', titleText: 'billing.day_close.requests_waiting', sub: c.voids.count > 0 ? 'close.voids_bad' : 'close.voids_ok', n: c.voids.count },
    { id: 'shifts', state: c.shifts.length > 0 ? 'bad' : 'ok', title: 'close.shifts', sub: c.shifts.length > 0 ? 'close.shifts_bad' : 'close.shifts_ok', n: c.shifts.length },
    { id: 'diffs', state: c.diffs.length > 0 ? 'bad' : 'ok', title: 'close.diffs', sub: c.diffs.length > 0 ? 'close.diffs_bad' : 'close.diffs_ok', n: c.diffs.length },
    { id: 'unbilled', state: unbilled, soft: unbilled === 'bad' && !c.unbilled.some((o) => o.confirmed), title: 'close.unbilled', sub: unbilled === 'ok' ? 'close.unbilled_ok' : 'close.unbilled_bad', n: c.unbilled.length },
    // ⚠️ 05 v1.0.76 QA17-19 (MAJOR): paid food the kitchen never got blocks the close until it is fired, given back with
    // a refund, or carried by the manager (with a confirm); the kitchen still working is a warning the manager ticks
    ...((n, left) =>
      n === 0 ? [] : [{ id: 'kitchen_unfired' as const, state: left > 0 ? ('bad' as const) : ('ok' as const), title: 'close.unbilled' as const, titleText: 'billing.day_close.kitchen_unfired' as const, sub: null, text: left > 0 ? ('billing.day_close.kitchen_unfired_bad' as const) : ('billing.day_close.kitchen_unfired_carried' as const), n: left > 0 ? left : n }])(
      c.kitchen?.unfired_paid.length ?? 0,
      (c.kitchen?.unfired_paid ?? []).filter((o) => !ack.carried.has(o.order_id)).length,
    ),
    ...((n) =>
      c.kitchen === undefined ? [] : [{ id: 'kitchen' as const, state: n > 0 && !ack.ticked ? ('warn' as const) : ('ok' as const), mustTick: n > 0 && !ack.ticked, title: 'close.unbilled' as const, titleText: 'billing.day_close.kitchen' as const, sub: null, text: n === 0 ? ('billing.day_close.kitchen_ok' as const) : ack.ticked ? ('billing.day_close.kitchen_ticked' as const) : ('billing.day_close.kitchen_warn' as const), n }])(kitchenWorking(c)),
    // ⚠️ 05 v1.0.50 S1: one typed total per card METHOD; no row when the day close asks none (the branch's card check
    // off, or no card method)
    ...(c.card.length === 0 ? [] : [{ id: 'card' as const, state: missing > 0 ? ('bad' as const) : ('ok' as const), title: 'close.card' as const, titleText: 'billing.card_check.title' as const, sub: null, text: missing > 0 ? ('billing.card_check.bad' as const) : ('billing.card_check.ok' as const), n: missing }]),
    // ⚠️ 05 v1.0.62 QA9-11 (R9-11): the wallet money carried from an earlier day counts here too (named in its detail)
    ((n) => ({ id: 'verify' as const, state: n > 0 ? ('warn' as const) : ('ok' as const), title: 'close.verify' as const, sub: n > 0 ? ('close.verify_warn' as const) : null, n }))(c.verify.count + (c.carried?.length ?? 0)),
    // ⚠️ 05 v1.0.102 DZ-3 (12 v1.6 §3.9): delivery money still out — amber, never a blocker, no Carry
    ...deliveryRows(c),
    // ⚠️ 05 v1.0.47 QA-13 (F42): a day whose invoices are all `not_required` reads "Not needed", never "All sent"
    c.fiscal_pending === 0 && c.fiscal_not_needed === true
      ? { id: 'fiscal', state: 'ok', title: 'close.fiscal', sub: null, text: 'desk.fiscal.not_needed', n: 0 }
      : { id: 'fiscal', state: c.fiscal_pending > 0 ? 'warn' : 'ok', title: 'close.fiscal', sub: c.fiscal_pending > 0 ? 'close.fiscal_warn' : 'close.fiscal_ok', n: c.fiscal_pending },
    ...inventoryRow(c.inventory),
  ];
}

/** ⚠️ 08 v1.4.7 E4-6 (08e S-4): the inventory count, last: a reminder, never red, never a tick */
function inventoryRow(v: DayCheck['inventory']): CheckRow[] {
  if (v === undefined) return [];
  const row = { id: 'inventory' as const, title: 'close.fiscal' as const, titleText: 'inventory.remind.row' as const, sub: null };
  if ('unreadable' in v) return [{ ...row, state: 'warn', text: 'inventory.remind.row_unreadable', n: 0 }];
  if (v.not_counted === 0) return [{ ...row, state: 'ok', text: 'inventory.remind.row_ok', n: v.total }];
  const more = v.not_counted - v.names.length;
  const names = `${v.names.map(isolated).join(t('inventory.remind.comma'))}${more > 0 ? ` +${more}` : ''}`;
  return [{ ...row, state: 'warn', text: v.needed > 0 ? 'inventory.remind.row_warn' : 'inventory.remind.row_left', n: v.not_counted, vars: { items: notCountedText(v.not_counted), names } }];
}

const ageText = (min: number): string => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);

/** ⚠️ 05 v1.0.102 DZ-3: "Paid deliveries on the road", "Rider floats out", "Riders owe", "Cancelled with money held",
 *  "Refunds owed" — each only when non-empty, with its count and amount (and the riders, by name when known). */
export function deliveryRows(c: DayCheck): CheckRow[] {
  const d = c.delivery;
  if (d === undefined) return [];
  const name = (id: string): string => c.riderNames?.[id] ?? id;
  const sum = (xs: ReadonlyArray<{ amount_minor: number }>) => xs.reduce((a, x) => a + x.amount_minor, 0);
  const row = (id: DeliveryCheckId, text: MessageKey, n: number, amount: number, who?: string): CheckRow => ({ id, state: 'warn', title: 'close.unbilled', titleText: `billing.day_close.${id}_t` as MessageKey, sub: null, text, n, vars: { amount: money(amount), ...(who === undefined ? {} : { who }) } });
  const rows: CheckRow[] = [];
  if (d.paid_out.count > 0) rows.push(row('delivery_paid_out', 'billing.day_close.delivery_paid_out', d.paid_out.count, d.paid_out.amount_minor));
  if (d.floats.length > 0) rows.push(row('delivery_floats', 'billing.day_close.delivery_floats', d.floats.length, sum(d.floats), d.floats.map((f) => `${name(f.rider_staff_id)} ${money(f.amount_minor)} · ${ageText(f.age_minutes)}`).join(', ')));
  if (d.receivables.length > 0) rows.push(row('delivery_owed', 'billing.day_close.delivery_owed', d.receivables.length, sum(d.receivables), d.receivables.map((r) => `${name(r.rider_staff_id)} ${money(r.amount_minor)} · ${r.from_business_date}`).join(', ')));
  if (d.money_held.count > 0) rows.push(row('delivery_held', 'billing.day_close.delivery_held', d.money_held.count, d.money_held.amount_minor));
  if (d.refunds_owed.count > 0) rows.push(row('delivery_refunds', 'billing.day_close.delivery_refunds', d.refunds_owed.count, d.refunds_owed.amount_minor));
  // ⚠️ 12r v0.10 DP-11, §3.7a row 3: a warning, never a block
  if (d.door_open !== undefined) rows.push(row('delivery_door_open', 'billing.day_close.delivery_door_open', d.door_open.count, d.door_open.amount_minor));
  if (d.door_not_checked !== undefined) rows.push(row('delivery_door_not_checked', 'billing.day_close.delivery_door_not_checked', d.door_not_checked.count, d.door_not_checked.amount_minor));
  return rows;
}

export const blockers = (c: DayCheck) => checkRows(c).filter((r) => r.state === 'bad' || r.mustTick === true).length;
/** ⚠️ 05 v1.0.54 QA5-9 (R5-9): "N to fix" = every red row (QA: "2 to fix" with 3 red) */
export const toFix = blockers;

/**
 * ⚠️ 05 v1.0.95 QA28-4b (QA27 #56): the refusal Close the day answered with stays only while what it says still holds —
 * never a stale red line once the block is gone.
 * - `recent` ("The day opened too recently"): until the time the hub's rule lifts it (`opened_at` + the branch's
 *   `day_min_gap_hours`, `closableAt`); with no gap known, until the next read of the checklist;
 * - `held` (a held round, QA14-12): while a read since names a held round, else until the next read;
 * - `other` (a refusal the checklist has no row for, an error): until the next read.
 * A new read happens on every live frame (a shift closed, a payment, a request answered) and on Retry.
 */
export type DayRefusal =
  | { kind: 'recent'; text: string; read: number; until: number | null }
  | { kind: 'held'; text: string; read: number }
  | { kind: 'other'; text: string; read: number };

export function refusalShown(m: DayRefusal | null, o: { read: number; now: number; held: boolean }): string | null {
  if (m === null) return null;
  if (m.kind === 'recent' && m.until !== null) return o.now < m.until ? m.text : null;
  if (m.kind === 'held') return o.read === m.read || o.held ? m.text : null;
  return o.read === m.read ? m.text : null;
}

/** ⚠️ 05 v1.0.95 QA28-4b: when a day opened at `opened_at` may close — the hub's CloseBusinessDay rule (01a §6.18b, close-business-day.ts: refused while now − opened_at < day_min_gap_hours) */
export function closableAt(opened_at: number | null | undefined, gapHours: number | null | undefined): number | null {
  return opened_at === null || opened_at === undefined || gapHours === null || gapHours === undefined ? null : opened_at + gapHours * 3_600_000;
}
