import type { CameBackReason } from '../detail/model';
import type { RiderCash, RiderCashDelivery } from './model';

// 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 SettleRider, §8 desk Riders (§11 task 11b; frames RiderReturn, RiderReturnFix,
// SettleExact, SettleShort, BuyerId): the pure part of settling a rider. What the cashier tapped ("only tap what went
// wrong": paid another way at the door, a buyer ID) → what he should bring (the hub's S-4 formula: Σ cash due of his
// unpaid OUT / DELIVERED keys not paid at the door + Σ his open floats), the count's verdict, and #8's payload. The
// hub stays the guard (S-5 pre-checks); this only says what is missing before sending. Every short asks a manager
// (owner 12-Q37) — there is no threshold here.
// ⚠️ 12r v0.10 RC-5, RC-8: first the bags that came back, then "Delivered or Came back?" for every OUT stop, then the money.
// A stop that came back is marked with #4 before #8 and is in neither the total nor #8.

export type ShortReason = 'counted_wrong' | 'change_given' | 'lost' | 'other';
export const SHORT_REASONS: readonly ShortReason[] = ['counted_wrong', 'change_given', 'lost', 'other'];

/** 12r v0.10 RC-5: the cashier's answer for an OUT stop; #4 needs its reason, and a note for Other (12 D-4) */
export type StopAnswer = { kind: 'delivered' } | { kind: 'came_back'; reason: CameBackReason | null; note: string };

export interface SettleTaps {
  /** S-12: an unpaid COD key the customer paid at the door by a wallet / bank mode, with its reference */
  door_paid: Record<string, { mode_id: string; reference: string }>;
  /** S-5: a buyer ID typed for a key (never stored by 12; passed into the settle's own close) */
  buyers: Record<string, { name: string; type: string; value: string }>;
  /** by order; read only while the order is still OUT: the rider's own tap wins */
  stops: Record<string, StopAnswer>;
}

export type Verdict = { kind: 'left'; minor: number } | { kind: 'exact' } | { kind: 'short'; minor: number } | { kind: 'extra'; minor: number };

const isBack = (d: RiderCashDelivery, taps: SettleTaps): boolean => d.state === 'out' && taps.stops[d.order_id]?.kind === 'came_back';
/** the OUT stops she says came back: #4 for each, before #8 */
export const cameBackStops = (r: RiderCash, taps: SettleTaps): RiderCashDelivery[] => r.deliveries.filter((d) => isBack(d, taps));
/** what #8 settles */
export const settledHere = (r: RiderCash, taps: SettleTaps): RiderCashDelivery[] => r.deliveries.filter((d) => !isBack(d, taps));

export function settleCount(r: RiderCash, taps: SettleTaps, given_minor: number): { should_minor: number; verdict: Verdict } {
  const cash = settledHere(r, taps).reduce((a, d) => a + (d.paid || taps.door_paid[d.order_id] !== undefined ? 0 : d.cash_due_minor), 0);
  const should_minor = cash + r.floats.reduce((a, f) => a + f.float_minor, 0);
  const verdict: Verdict =
    given_minor === 0 && should_minor > 0
      ? { kind: 'left', minor: should_minor }
      : given_minor === should_minor
        ? { kind: 'exact' }
        : given_minor < should_minor
          ? { kind: 'short', minor: should_minor - given_minor }
          : { kind: 'extra', minor: given_minor - should_minor };
  return { should_minor, verdict };
}

export type SettleReady = 'ok' | 'bags' | 'stops' | 'stop_reason' | 'stop_note' | 'nothing' | 'count' | 'short_reason' | 'short_note' | 'door_reference';

export function settleReady(r: RiderCash, taps: SettleTaps, given_minor: number, short: { reason: ShortReason | null; note: string }): SettleReady {
  if (r.came_back.some((c) => c.bag === 'waiting')) return 'bags';
  const out = r.deliveries.filter((d) => d.state === 'out').map((d) => taps.stops[d.order_id]);
  if (out.some((x) => x === undefined)) return 'stops';
  if (out.some((x) => x?.kind === 'came_back' && x.reason === null)) return 'stop_reason';
  if (out.some((x) => x?.kind === 'came_back' && x.reason === 'other' && x.note.trim() === '')) return 'stop_note';
  const here = settledHere(r, taps);
  // all he had came back: only the marks are sent, and there is nothing cash could be for
  if (here.length === 0 && r.floats.length === 0) return cameBackStops(r, taps).length > 0 && given_minor === 0 ? 'ok' : 'nothing';
  if (here.some((d) => taps.door_paid[d.order_id]?.reference.trim() === '')) return 'door_reference';
  const { verdict } = settleCount(r, taps, given_minor);
  if (verdict.kind === 'left') return 'count';
  if (verdict.kind === 'short') {
    if (short.reason === null) return 'short_reason';
    if (short.reason === 'other' && short.note.trim() === '') return 'short_note';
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
  door_paid?: Array<{ order_id: string; mode_id: string; reference: string }>;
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
  const door = here.filter((d) => taps.door_paid[d.order_id] !== undefined).map((d) => ({ order_id: d.order_id, mode_id: taps.door_paid[d.order_id]!.mode_id, reference: taps.door_paid[d.order_id]!.reference.trim() }));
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
  };
}

/** the modes a door payment of this key may use (Q2 `door_dues`, the hub's S-12 list) */
export function doorModesOf(d: RiderCash['deliveries'][number]): string[] {
  return [...new Set(d.door_dues.flatMap((x) => x.mode_ids))];
}
