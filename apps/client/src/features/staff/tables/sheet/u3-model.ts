import { foodTogetherAt, waiterLate } from '@pos/domain';
import type { MarkServedPayload, SeatingLine, SeatingOrder } from '../../orders/contracts';
import { currentBillOrders } from '../../orders/table-view/current-bill';
import { isWeightPending, roundInFlight } from '../../orders/view/stage';
import type { MapTile } from '../contracts';
import type { PaidState } from '../paid-state';
import type { SheetAction, SheetModel } from './actions';
import type { MoreId, MoreOff } from './more-model';

// ⚠️ 02a v1.1.15 §8 DN-22 (desk lead U3 brief; frames SheetCooking, SheetReady, SheetLate, SheetNaan, SheetBill,
// SheetLocked): the table sheet's pure parts — the ONE promise box (one number by priority Late → Ready → Bill asked →
// Food together at), the ready lines "Served all n" sends, and the four fixed slots Add · Serve · Bill · More (always
// drawn, in this order; a slot that cannot act is greyed with its reason). All from the sheet's own 02b seating-orders
// read and the tile; no extra read (the DN-3 tile fields are not built, so nothing comes from the floor tile numbers).

const MIN = 60_000;

/** The current bill's live rounds (02b QA7-7): cancelled rounds and a paid earlier bill's rounds never count. */
export const liveRounds = (orders: readonly SeatingOrder[]): SeatingOrder[] => currentBillOrders(orders).filter((o) => !o.cancelled);

/** ⚠️ 02a v1.1.18 DN-51 (QA12-4): every live round of the seating, the paid bill's included — Late and Ready read these,
 *  as the hub's `late_promise_ms` (every order of the seating with a line in flight, DN-35) */
const seatingRounds = (orders: readonly SeatingOrder[]): SeatingOrder[] => orders.filter((o) => !o.cancelled);

const unservedFood = (l: SeatingLine): boolean => l.is_food && l.line_kind !== 'deal' && l.served_at === null && l.live_units > 0 && l.stage !== 'served';

/** A round still on the hold (02b S6b): its food is not in the kitchen, so it is neither late, ready nor promised. */
const isHeld = (o: SeatingOrder): boolean => o.held === true && !o.billed;

export interface ReadyServe {
  /** the MarkServed payload's lines (one entry per round), empty when nothing is ready */
  lines: MarkServedPayload['lines'];
  /** Σ live units of the ready lines ("3 dishes") */
  dishes: number;
}

/**
 * DN-22 / 02b DN-4 (#115): the food lines at the pass — stage `done`, unserved, live, weighed (a line still waiting for
 * its weight is never offered, 02b DN-9), of a round not held; `queued` = line ids already in a queued MarkServed.
 */
export function readyServe(orders: readonly SeatingOrder[], queued: ReadonlySet<string> = new Set()): ReadyServe {
  const lines: MarkServedPayload['lines'] = [];
  let dishes = 0;
  for (const o of seatingRounds(orders)) {
    if (isHeld(o)) continue;
    const ids = o.lines.filter((l) => unservedFood(l) && l.stage === 'done' && !isWeightPending(l) && !queued.has(l.order_item_id));
    if (ids.length === 0) continue;
    lines.push({ order_id: o.order_id, order_item_ids: ids.map((l) => l.order_item_id) });
    dishes += ids.reduce((n, l) => n + l.live_units, 0);
  }
  return { lines, dishes };
}

/** ⚠️ 02a QA19-35: the ready dishes by name, as readyServe takes them ("1 × Lassi, 2 × Tikka"); '' when none */
export function readyNames(orders: readonly SeatingOrder[]): string {
  const out: string[] = [];
  for (const o of seatingRounds(orders)) {
    if (isHeld(o)) continue;
    for (const l of o.lines) if (unservedFood(l) && l.stage === 'done' && !isWeightPending(l)) out.push(`${l.live_units} × ${l.name}`);
  }
  return out.join(', ');
}

export type PromiseBox =
  | { kind: 'late'; minutes: number; due_ms: number }
  /** ⚠️ 02a v1.1.20 DN-57 (QA14-13): `drinks` = the tile reads "Drinks ready" (only the counter's Ready-at-once lines) */
  /** ⚠️ 02a v1.1.22 DN-70 (QA16-2): `of` = every unserved food dish of the fired rounds, when more than `dishes` ("1 of 2 ready") */
  | { kind: 'ready'; dishes: number; drinks?: true; of?: number }
  | { kind: 'bill'; asked_at: number; minutes: number; printed: boolean }
  /** ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the ask this tablet holds for 5 s — "Asking… · Undo", not yet the counter's */
  | { kind: 'asking' }
  /** `karahi`: a naan-after-karahi round waits (held_after = karahi), so the box reads "Karahi lands" / "Naan waits";
   *  ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): `held`: only a plain held round waits — the box says "Held" */
  | { kind: 'together'; at_ms: number; minutes: number; karahi: boolean; held: boolean };

/**
 * #114: one number, by priority. **Late**: a fired food line, not at the pass, unserved past its round's `promise_ms`
 * (minutes since the earliest such promise). **Ready**: food at the pass. **Bill asked**: the tile's
 * `bill_requested_at` (or the ask this tablet holds, `heldAsk`). **Food together at**: the latest `promise_ms` of the
 * rounds in the engine with unserved food. Else null (nothing to promise).
 */
export function promiseBox(
  orders: readonly SeatingOrder[],
  tile: Pick<MapTile, 'bill_requested_at' | 'check_printed_at' | 'ready_lines' | 'ready_units' | 'counter_ready_units'>,
  now: number,
  heldAsk: number | null = null,
): PromiseBox | null {
  const rounds = liveRounds(orders).filter((o) => !isHeld(o));
  // ⚠️ 02a v1.1.18 DN-51: Late over every live round of the seating (the paid bill's too); the rest on the current bill
  const fired = seatingRounds(orders).filter((o) => !isHeld(o));
  // ⚠️ 03a v1.2.18 LN-1 / LN-6, 02b v1.0.45 DN-B41 (QA2 D2-1): THE waiter late rule (@pos/domain waiterLate): the
  // round's food is in flight (the hub's `in_flight`; an older hub → a fired, unserved line not yet at the Pass) and now
  // is past its promise. Minutes from the earliest such promise, as the tile's `late_promise_ms`.
  let due: number | null = null;
  for (const o of fired) {
    if (waiterLate({ in_flight: roundInFlight(o), promise_ms: o.promise_ms, now_ms: now }) === null) continue;
    if (due === null || (o.promise_ms as number) < due) due = o.promise_ms;
  }
  if (due !== null) return { kind: 'late', due_ms: due, minutes: waiterLate({ in_flight: true, promise_ms: due, now_ms: now }) as number };
  const ready = readyServe(orders);
  // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): one state with the tile — only the counter's drinks ready → "Drinks ready"
  const drinks = (tile.ready_units ?? tile.ready_lines ?? 0) === 0 && (tile.counter_ready_units ?? 0) > 0;
  // ⚠️ 02a v1.1.22 DN-70 (QA16-2, owner ruling 9 Dec): the ready dishes serve on their own; the box says "{n} of {all} ready"
  // while food of the same fired rounds still cooks (never the whole table ready)
  const all = ready.dishes + rounds.reduce((n, o) => n + o.lines.filter((l) => unservedFood(l) && l.stage !== 'done').reduce((k, l) => k + l.live_units, 0), 0);
  // ⚠️ QA19-4 (regression of QA13-1 / QA14-13): one state with the tile — only food really waiting: the tile's Pass Ready
  // dishes + the counter's, never a dish the Pass already handed to someone (its Ready closed); an older hub: every done line.
  // While food of the same rounds still cooks the Pass has no Ready (03b KQ1-1), so DN-70's "{n} of {all}" keeps every done dish
  const atPass = tile.ready_units === undefined || all > ready.dishes ? ready.dishes : Math.min(ready.dishes, tile.ready_units + (tile.counter_ready_units ?? 0));
  const of = all > atPass ? { of: all } : {};
  if (atPass > 0) return drinks ? { kind: 'ready', dishes: atPass, drinks: true, ...of } : { kind: 'ready', dishes: atPass, ...of };
  // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): "Bill asked {t} · the counter has it" only once bill_requested_at is set; the
  // 5 s hold this tablet holds is its own kind ("Asking… · Undo")
  const asked = tile.bill_requested_at;
  if (asked === null && heldAsk !== null) return { kind: 'asking' };
  if (asked !== null) {
    const printed = tile.check_printed_at !== undefined && tile.check_printed_at !== null && tile.check_printed_at >= asked;
    return { kind: 'bill', asked_at: asked, minutes: Math.max(0, Math.floor((now - asked) / MIN)), printed };
  }
  // ⚠️ 02b v1.0.45 DN-B39 (QA2 D2-1): "Food together at" is the one @pos/domain foodTogetherAt, as the tile's
  const at = foodTogetherAt(rounds.map((o) => ({ promise_ms: o.promise_ms, held: isHeld(o), billed: o.billed, cancelled: o.cancelled, unserved_food: o.lines.some(unservedFood) })));
  if (at === null) return null;
  // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): only a naan round (the hub's held_after = karahi) is "Karahi lands"
  const waiting = liveRounds(orders).filter((o) => isHeld(o) && o.lines.some((l) => l.live_units > 0));
  const karahi = waiting.some((o) => o.held_after === 'karahi');
  return { kind: 'together', at_ms: at, minutes: Math.max(0, Math.ceil((at - now) / MIN)), karahi, held: !karahi && waiting.length > 0 };
}

/** ⚠️ 02a v1.1.18 DN-48: a paid seating's fourth slot is Clean (Mark clean), in place of More */
export type SlotId = 'add' | 'serve' | 'bill' | 'more' | 'clean';

export type SlotSub =
  | { kind: 'add' }
  | { kind: 'add_locked'; name: string }
  | { kind: 'add_off'; action: SheetAction | null }
  /** ⚠️ 02a v1.1.18 DN-48: a paid seating's Add slot — "Start a new bill" */
  | { kind: 'new_bill' }
  /** ⚠️ 02a v1.1.18 DN-48: a paid seating's Bill slot, greyed "Paid" */
  | { kind: 'bill_paid' }
  /** ⚠️ 02a v1.1.18 DN-48: the Clean slot; `n` = dishes not served yet (DN-47's "N coming") */
  | { kind: 'clean'; n: number }
  | { kind: 'serve'; n: number }
  | { kind: 'serve_none' }
  | { kind: 'bill' }
  | { kind: 'bill_asked'; minutes: number }
  /** ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the 5 s hold — "Asking…" */
  | { kind: 'bill_asking' }
  | { kind: 'bill_off' }
  /** ⚠️ 02a v1.1.16 DN-29: a RequestBill for the seating waits in the queue (offline) */
  | { kind: 'bill_queued' }
  /** ⚠️ 02a v1.1.17 DN-40 (QA2 D2-29): the More rows this person can use now (`rows`), else why none can (`off`) */
  | { kind: 'more'; rows?: readonly MoreId[]; off?: MoreOff | null };

export interface Slot {
  id: SlotId;
  /** greyed: drawn, never removed (#113) */
  off: boolean;
  sub: SlotSub;
  /** the 02a action the slot runs (Add: take_order / add_items; Bill: bill) */
  action: SheetAction | null;
}

export interface SlotsInput {
  model: SheetModel;
  /** Σ dishes "Served all" would send */
  ready: number;
  /** the person may mark served (`mark-served`, any scope; the hub checks the scope) */
  canServe: boolean;
  /** the seating's ask: the tile's bill_requested_at */
  askedAt: number | null;
  /** ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): this tablet holds the ask (the 5 s Undo) and the hub has none yet → "Asking…" */
  asking?: boolean;
  now: number;
  /** ⚠️ 02a v1.1.16 DN-29 (frame SheetOffline): a RequestBill for this seating is in the queue → Bill "queued" */
  billQueued?: boolean;
  /** ⚠️ 02a v1.1.18 DN-48: the seating is paid (DN-47's paidState) → Start a new bill · Serve · Bill "Paid" · Clean */
  paid?: PaidState | null;
}

/** #113: the four slots, always Add · Serve · Bill · More. More holds every other sheet action (unchanged list). */
export function slotsOf({ model, ready, canServe, askedAt, asking = false, now, billQueued = false, paid = null }: SlotsInput): { slots: [Slot, Slot, Slot, Slot]; more: SheetAction[] } {
  const serve: Slot = { id: 'serve', off: !canServe || ready === 0, sub: ready > 0 ? { kind: 'serve', n: ready } : { kind: 'serve_none' }, action: null };
  if (paid !== null) {
    // ⚠️ 02a v1.1.18 DN-48 (QA12-1): the same frame after Paid — nothing jumps under a tap (DN-46's cause)
    const nb = model.acts.find((a) => a.id === 'new_bill') ?? null;
    const mc = model.acts.find((a) => a.id === 'mark_clean') ?? null;
    const add: Slot =
      nb === null
        ? { id: 'add', off: true, sub: { kind: 'add_off', action: null }, action: null }
        : nb.busy === true && model.lockedBy !== null
          ? { id: 'add', off: true, sub: { kind: 'add_locked', name: model.lockedBy.name }, action: nb }
          : { id: 'add', off: nb.off !== null, sub: { kind: 'new_bill' }, action: nb };
    const clean: Slot = { id: 'clean', off: mc === null || mc.off !== null, sub: { kind: 'clean', n: paid.kind === 'coming' ? paid.n : 0 }, action: mc };
    return { slots: [add, serve, { id: 'bill', off: true, sub: { kind: 'bill_paid' }, action: null }, clean], more: [] };
  }
  const p = model.primary;
  const addAct = p !== null && (p.id === 'add_items' || p.id === 'take_order') ? p : null;
  const add: Slot =
    addAct !== null && addAct.busy === true && model.lockedBy !== null
      ? { id: 'add', off: true, sub: { kind: 'add_locked', name: model.lockedBy.name }, action: addAct }
      : addAct !== null
        ? { id: 'add', off: addAct.off !== null, sub: addAct.off !== null ? { kind: 'add_off', action: addAct } : { kind: 'add' }, action: addAct }
        : { id: 'add', off: true, sub: { kind: 'add_off', action: null }, action: null };
  const billAct = model.acts.find((a) => a.id === 'bill') ?? null;
  const bill: Slot =
    billAct === null
      ? { id: 'bill', off: true, sub: { kind: 'bill_off' }, action: null }
      : billQueued
        ? { id: 'bill', off: false, sub: { kind: 'bill_queued' }, action: billAct }
        : askedAt === null && asking
          ? { id: 'bill', off: false, sub: { kind: 'bill_asking' }, action: billAct }
          : askedAt !== null
          ? { id: 'bill', off: false, sub: { kind: 'bill_asked', minutes: Math.max(0, Math.floor((now - askedAt) / MIN)) }, action: billAct }
          : { id: 'bill', off: billAct.off !== null, sub: { kind: 'bill' }, action: billAct };
  const more = [...model.acts.filter((a) => a.id !== 'bill' && a.id !== 'more'), ...model.more];
  // greyed only when empty: an offline list still opens, each greyed action saying why on tap (02a §8 Offline)
  const moreSlot: Slot = { id: 'more', off: more.length === 0, sub: { kind: 'more' }, action: null };
  return { slots: [add, serve, bill, moreSlot], more };
}
