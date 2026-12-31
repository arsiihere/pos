import { CARD_CODE_PATTERN, cardCodeOk } from '../../../../billing/reference';
import type { CameBackReason } from '../detail/model';
import type { RiderCash, RiderCashDelivery, RiderDoorPayment } from './model';

// 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 SettleRider, §8 desk Riders (§11 task 11b; frames RiderReturn, RiderReturnFix,
// SettleExact, SettleShort, BuyerId): the pure part of settling a rider. What the cashier tapped ("only tap what went
// wrong": paid another way at the door, a buyer ID) → what he should bring (the hub's S-4 formula: Σ cash due of his
// unpaid OUT / DELIVERED keys not paid at the door + Σ his open floats), the count's verdict, and #8's payload. The
// hub stays the guard (S-5 pre-checks); this only says what is missing before sending. Every short asks a manager
// (owner 12-Q37) — there is no threshold here.
// ⚠️ 12r v0.10 RC-5, RC-8: first the bags that came back, then "Delivered or Came back?" for every OUT stop, then the money.
// A stop that came back is marked with #4 before #8 and is in neither the total nor #8.
// ⚠️ 12r v0.10 DP-5, DP-9, DP-14, DP-16 (12r pseudocode 02): every open door payment is answered: It is there (a tick with the
// number and amount she saw) / Not there (his cash) / Check later (left out of #8); extra cash gets an order; "He has no cash".

export type ShortReason = 'counted_wrong' | 'change_given' | 'lost' | 'other';
export const SHORT_REASONS: readonly ShortReason[] = ['counted_wrong', 'change_given', 'lost', 'other'];

/** 12r v0.10 RC-5: the cashier's answer for an OUT stop; #4 needs its reason, and a note for Other (12 D-4) */
export type StopAnswer = { kind: 'delivered' } | { kind: 'came_back'; reason: CameBackReason | null; note: string };

/** a payment she found in the account: `door_payment_id` = the recorded one (absent = typed by hand, DP-9); `seen_minor` absent = the
 *  due; `rider_took_cash: false` = she asked this trip's rider about an earlier trip's payment */
export interface DoorTick {
  mode_id: string;
  reference: string;
  door_payment_id?: string;
  seen_minor?: number;
  /** ⚠️ 12r QA R-84: the amount the screen filled in by itself; she typed none. Never sent */
  filled_minor?: number;
  rider_took_cash?: false;
}

/** the orders extra cash is for; none = "I don't know" */
export type ExtraNamed = readonly string[];

export interface SettleTaps {
  /** S-12, 12r DP-5: by order, at most one: paid at the door by a wallet / card / bank mode, with its reference */
  door_paid: Record<string, DoorTick>;
  /** 12r DP-5: the door payments that are "Not there" (`SAID` + order id: he said "already paid" and nothing is recorded) */
  passed: string[];
  /** ⚠️ 12r QA R-20: of `passed`, those she found in the account, but this rider has cash for the order as well */
  has_cash: string[];
  /** 12r DP-14: orders to "Check later": left out of this settle */
  later: string[];
  /** 12r DP-16: what his extra cash is for; null = not asked yet */
  extra_for: ExtraNamed | null;
  /** 12r pseudocode P-13: 0 counted means that he has nothing, not that nothing was counted */
  no_cash: boolean;
  /** S-5: a buyer ID typed for a key (never stored by 12; passed into the settle's own close) */
  buyers: Record<string, { name: string; type: string; value: string }>;
  /** by order; read only while the order is still OUT: the rider's own tap wins */
  stops: Record<string, StopAnswer>;
}

export const NO_TAPS: SettleTaps = { door_paid: {}, passed: [], has_cash: [], later: [], extra_for: null, no_cash: false, buyers: {}, stops: {} };

export type Verdict = { kind: 'left'; minor: number } | { kind: 'exact' } | { kind: 'short'; minor: number } | { kind: 'extra'; minor: number };

const isBack = (d: RiderCashDelivery, taps: SettleTaps): boolean => d.state === 'out' && taps.stops[d.order_id]?.kind === 'came_back';
/** the OUT stops she says came back: #4 for each, before #8 */
export const cameBackStops = (r: RiderCash, taps: SettleTaps): RiderCashDelivery[] => r.deliveries.filter((d) => isBack(d, taps));

/** what she must answer for an order: a recorded payment, or (`payment` null) he said "already paid" and none is recorded */
export interface DoorAsk {
  id: string;
  payment: RiderDoorPayment | null;
}
const SAID = 'said:';
/** a payment of an earlier trip of the order (it was sent again) */
export const isEarlier = (d: RiderCashDelivery, x: RiderDoorPayment): boolean => x.trip_id !== d.trip_id;
/** DP-5: when this trip's rider said cash, an earlier trip's payment cannot be ticked: it stays in Door payments, nothing is asked */
export function asksOf(d: RiderCashDelivery): DoorAsk[] {
  if (d.paid) return [];
  if (d.door_payments.length === 0) return d.rider_said === 'already_paid' ? [{ id: SAID + d.order_id, payment: null }] : [];
  return d.door_payments.filter((x) => !(isEarlier(d, x) && d.rider_said === 'cash')).map((x) => ({ id: x.door_payment_id, payment: x }));
}
/** her tick while it still holds for the fresh Q2: its payment is still open, or it is typed by hand and none is recorded (DP-9) */
export function tickOf(d: RiderCashDelivery, taps: SettleTaps): DoorTick | null {
  const x = taps.door_paid[d.order_id];
  if (x === undefined || d.paid) return null;
  if (x.door_payment_id === undefined) {
    if (d.door_payments.length > 0) return null;
    // ⚠️ 12r v0.12 DP-5, second round (QA R-84): what the screen filled in stands only while the order costs that; 0 = she types what she saw
    return x.filled_minor !== undefined && x.filled_minor !== (doorDue(d, x.mode_id) ?? 0) ? { ...x, seen_minor: 0 } : x;
  }
  return asksOf(d).some((a) => a.id === x.door_payment_id) ? x : null;
}
/** DP-5: a tick on an earlier trip's payment of a rider who said nothing: "Did Bilal take cash?" */
export function asksCash(d: RiderCashDelivery, taps: SettleTaps): boolean {
  const x = tickOf(d, taps);
  return x !== null && x.rider_took_cash !== false && d.rider_said === null && d.door_payments.some((y) => y.door_payment_id === x.door_payment_id && isEarlier(d, y));
}
/** the door price of a mode now; null = Q2 has none (a mode switched off since: the hub prices it, DP-7) */
export const doorDue = (d: RiderCashDelivery, mode_id: string): number | null => d.door_dues.find((x) => x.mode_ids.includes(mode_id))?.due_minor ?? null;

export type DoorAnswer = 'none' | 'open' | 'ticked' | 'not_there' | 'later';
export function doorAnswer(d: RiderCashDelivery, taps: SettleTaps): DoorAnswer {
  if (tickOf(d, taps) !== null) return 'ticked';
  const asks = asksOf(d);
  if (asks.length === 0) return 'none';
  if (taps.later.includes(d.order_id)) return 'later';
  return asks.every((a) => taps.passed.includes(a.id)) ? 'not_there' : 'open';
}

/** the cash he brings for an order (DP-16: less the extra he handed in for it before); 0 while its door payment is not answered */
export function cashFor(d: RiderCashDelivery, taps: SettleTaps): number {
  const a = doorAnswer(d, taps);
  return d.paid || (a !== 'none' && a !== 'not_there') ? 0 : Math.max(0, d.cash_due_minor - d.extra_minor);
}

/** what #8 settles */
export const settledHere = (r: RiderCash, taps: SettleTaps): RiderCashDelivery[] => r.deliveries.filter((d) => !isBack(d, taps) && doorAnswer(d, taps) !== 'later');
/** DP-14: the stops still OUT that are checked later: #3 for each, before #8 */
export const laterStops = (r: RiderCash, taps: SettleTaps): RiderCashDelivery[] => r.deliveries.filter((d) => d.state === 'out' && !isBack(d, taps) && doorAnswer(d, taps) === 'later');

export interface ExtraChoice {
  order_id: string;
  token_label: string;
  area_name: string;
  why: 'came_back' | 'ticked';
  /** its cash price; null = an older hub does not say (an order that came back before) */
  amount_minor: number | null;
}
/** DP-16: the orders extra cash may be for: his that came back, and the ones ticked here */
export function extraChoices(r: RiderCash, taps: SettleTaps): ExtraChoice[] {
  const of = (d: RiderCashDelivery, why: ExtraChoice['why']): ExtraChoice => ({ order_id: d.order_id, token_label: d.token_label, area_name: d.area_name, why, amount_minor: d.cash_due_minor });
  return [
    ...r.came_back.filter((c) => c.cash_due_minor !== 0).map((c) => ({ order_id: c.order_id, token_label: c.token_label, area_name: c.area_name, why: 'came_back' as const, amount_minor: c.cash_due_minor ?? null })),
    ...cameBackStops(r, taps).map((d) => of(d, 'came_back')),
    ...settledHere(r, taps).filter((d) => tickOf(d, taps) !== null).map((d) => of(d, 'ticked')),
  ];
}
/** #8 `extra_for`: each named order at most its cash price; one whose price Q2 does not say takes the rest; what is left is plain extra */
export function extraFor(r: RiderCash, taps: SettleTaps, extra_minor: number): Array<{ order_id: string; amount_minor: number }> {
  const named = extraChoices(r, taps).filter((x) => taps.extra_for?.includes(x.order_id) === true);
  let left = extra_minor;
  return [...named.filter((x) => x.amount_minor !== null), ...named.filter((x) => x.amount_minor === null)].flatMap((x) => {
    const amount_minor = Math.min(left, x.amount_minor ?? left);
    left -= amount_minor;
    return amount_minor > 0 ? [{ order_id: x.order_id, amount_minor }] : [];
  });
}
/** a tap on an order: named or not; of the orders without a price only one can be named (the rest could not be shared out) */
export function toggleExtra(choices: readonly ExtraChoice[], named: ExtraNamed, order_id: string): ExtraNamed {
  if (named.includes(order_id)) return named.filter((x) => x !== order_id);
  const open = (id: string) => choices.find((x) => x.order_id === id)?.amount_minor === null;
  return [...(open(order_id) ? named.filter((x) => !open(x)) : named), order_id];
}

export function settleCount(r: RiderCash, taps: SettleTaps, given_minor: number): { should_minor: number; verdict: Verdict } {
  const cash = settledHere(r, taps).reduce((a, d) => a + cashFor(d, taps), 0);
  const should_minor = cash + r.floats.reduce((a, f) => a + f.float_minor, 0);
  const verdict: Verdict =
    given_minor === 0 && should_minor > 0 && !taps.no_cash
      ? { kind: 'left', minor: should_minor }
      : given_minor === should_minor
        ? { kind: 'exact' }
        : given_minor < should_minor
          ? { kind: 'short', minor: should_minor - given_minor }
          : { kind: 'extra', minor: given_minor - should_minor };
  return { should_minor, verdict };
}

export type SettleReady = 'ok' | 'bags' | 'stops' | 'stop_reason' | 'stop_note' | 'doors' | 'took_cash' | 'nothing' | 'count' | 'short_reason' | 'short_note' | 'door_reference' | 'door_number' | 'door_amount' | 'door_low' | 'extra';

/** the first order whose door payment is not answered yet ("First check D12") */
export const openDoor = (r: RiderCash, taps: SettleTaps): RiderCashDelivery | null => settledHere(r, taps).find((d) => doorAnswer(d, taps) === 'open') ?? null;

/** what 05 DB-3 needs of a payment mode of the snapshot */
export interface NumberMode {
  mode_id: string;
  kind: string;
  reference_pattern?: string | null;
}
export type NumberError = 'errors.PAYMENT_REFERENCE_INVALID' | 'errors.PAYMENT_REFERENCE_INVALID_card';
/** ⚠️ 12r QA R-19 (05 DB-3): what is wrong with a number typed for this mode, by the mode's own rule (a card: 6 letters or digits); null = right, or empty */
export function numberError(mode: NumberMode | undefined, reference: string): NumberError | null {
  const ref = reference.trim();
  if (mode === undefined || ref === '' || (mode.kind !== 'card' && (mode.reference_pattern ?? null) === null)) return null;
  if (cardCodeOk(mode, mode.kind === 'card' ? ref.toUpperCase() : ref)) return null;
  return (mode.reference_pattern ?? CARD_CODE_PATTERN) === CARD_CODE_PATTERN ? 'errors.PAYMENT_REFERENCE_INVALID_card' : 'errors.PAYMENT_REFERENCE_INVALID';
}

/** the first order settled here whose typed number breaks its mode's rule */
export function wrongNumber(r: RiderCash, taps: SettleTaps, modes: readonly NumberMode[]): { d: RiderCashDelivery; why: NumberError } | null {
  for (const d of settledHere(r, taps)) {
    const x = tickOf(d, taps);
    const why = x === null ? null : numberError(modes.find((m) => m.mode_id === x.mode_id), x.reference);
    if (why !== null) return { d, why };
  }
  return null;
}

export function settleReady(r: RiderCash, taps: SettleTaps, given_minor: number, short: { reason: ShortReason | null; note: string }, modes: readonly NumberMode[] = []): SettleReady {
  if (r.came_back.some((c) => c.bag === 'waiting')) return 'bags';
  const out = r.deliveries.filter((d) => d.state === 'out').map((d) => taps.stops[d.order_id]);
  if (out.some((x) => x === undefined)) return 'stops';
  if (out.some((x) => x?.kind === 'came_back' && x.reason === null)) return 'stop_reason';
  if (out.some((x) => x?.kind === 'came_back' && x.reason === 'other' && x.note.trim() === '')) return 'stop_note';
  const here = settledHere(r, taps);
  if (openDoor(r, taps) !== null) return 'doors';
  if (here.some((d) => asksCash(d, taps))) return 'took_cash';
  // all he had came back or is checked later: only the marks are sent, and there is nothing cash could be for
  if (here.length === 0 && r.floats.length === 0) return cameBackStops(r, taps).length + laterStops(r, taps).length > 0 && given_minor === 0 ? 'ok' : 'nothing';
  const ticks = here.flatMap((d) => {
    const x = tickOf(d, taps);
    return x === null ? [] : [{ d, x }];
  });
  if (ticks.some(({ x }) => x.reference.trim() === '')) return 'door_reference';
  if (wrongNumber(r, taps, modes) !== null) return 'door_number';
  if (ticks.some(({ x }) => x.seen_minor === 0)) return 'door_amount';
  if (ticks.some(({ d, x }) => x.seen_minor !== undefined && x.seen_minor < (doorDue(d, x.mode_id) ?? 1))) return 'door_low';
  const { verdict } = settleCount(r, taps, given_minor);
  if (verdict.kind === 'left') return 'count';
  if (verdict.kind === 'short') {
    if (short.reason === null) return 'short_reason';
    if (short.reason === 'other' && short.note.trim() === '') return 'short_note';
  }
  if (verdict.kind === 'extra') {
    const choices = extraChoices(r, taps);
    const said = taps.extra_for;
    if (choices.length > 0 && (said === null || said.some((id) => !choices.some((c) => c.order_id === id)))) return 'extra';
  }
  return 'ok';
}

export interface SettlePayload {
  settlement_id: string;
  attempt_id: string;
  rider_staff_id: string;
  order_ids: string[];
  trip_ids: string[];
  given_minor: number;
  mode_id: string;
  short_reason_code?: ShortReason;
  short_reason_note?: string;
  short_approval_alert_id?: string;
  buyers?: Array<{ order_id: string; name: string; tax_id: { type: string; value: string } }>;
  door_paid?: Array<{ order_id: string } & DoorTick>;
  door_payments_seen?: string[];
  extra_for?: Array<{ order_id: string; amount_minor: number }>;
}

/** #8's body as the hub's schema takes it (`settle.ts` SettleRiderPayload) */
export function settlePayload(
  r: RiderCash,
  taps: SettleTaps,
  given_minor: number,
  short: { reason: ShortReason | null; note: string },
  ids: { settlement_id: string; attempt_id: string; mode_id: string; short_approval_alert_id?: string },
): SettlePayload {
  const { verdict } = settleCount(r, taps, given_minor);
  const note = short.note.trim();
  const here = settledHere(r, taps);
  const door = here.flatMap((d) => {
    const x = tickOf(d, taps);
    if (x === null) return [];
    const tick = { order_id: d.order_id, ...x, reference: x.reference.trim() };
    delete tick.filled_minor; // the screen's own
    return [tick];
  });
  const seen = here.flatMap((d) => d.door_payments.map((x) => x.door_payment_id));
  const extra = verdict.kind === 'extra' ? extraFor(r, taps, verdict.minor) : [];
  const buyers = here
    .filter((d) => taps.buyers[d.order_id] !== undefined)
    .map((d) => {
      const b = taps.buyers[d.order_id]!;
      return { order_id: d.order_id, name: b.name.trim(), tax_id: { type: b.type.trim(), value: b.value.trim() } };
    });
  return {
    settlement_id: ids.settlement_id,
    attempt_id: ids.attempt_id,
    rider_staff_id: r.staff_id,
    order_ids: here.map((d) => d.order_id),
    trip_ids: r.floats.map((f) => f.trip_id),
    given_minor,
    mode_id: ids.mode_id,
    ...(verdict.kind === 'short' && short.reason !== null ? { short_reason_code: short.reason, ...(note === '' ? {} : { short_reason_note: note }) } : {}),
    ...(ids.short_approval_alert_id === undefined ? {} : { short_approval_alert_id: ids.short_approval_alert_id }),
    ...(buyers.length === 0 ? {} : { buyers }),
    ...(door.length === 0 ? {} : { door_paid: door }),
    ...(seen.length === 0 ? {} : { door_payments_seen: seen }),
    ...(extra.length === 0 ? {} : { extra_for: extra }),
  };
}

/** the modes a door payment of this key may use (Q2 `door_dues`); ⚠️ 12r v0.10: Q2 prices cash too, which is never a door payment (#8 `cash_mode`) */
export function doorModesOf(d: RiderCash['deliveries'][number], cash: readonly string[] = []): string[] {
  return [...new Set(d.door_dues.flatMap((x) => x.mode_ids))].filter((id) => !cash.includes(id));
}
