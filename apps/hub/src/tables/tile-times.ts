import { lateFromDishes, nextFoodAt, type LateFacts, type PromisedRound } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { roundCooking, roundInFlight, roundPromise } from '../orders/round-promise.js';
import { NOT_LATE, roundLate, roundsLate } from '../orders/round-late.js';
import { pointOfLine } from '../kds/details.js';

// ⚠️ 02a v1.1.14 §6.17 (owner 2026-11-30 DINE, DN-3 / DN-G3): the tile numbers read from engine memory (0 statements),
// per open seating, over the seating's live orders (02a `seating_orders`, statement 3).
//
// ⚠️ 02a v1.1.17 DN-34 / DN-35, 03a v1.2.18 LN-1 / LN-6 (QA2 D2-1, D2-9, D2-13, D2-14): one promise and one late rule
// for the tile, the sheet and the alert. The projected land is no longer read (it lives only in kitchen priority, LN-4).
// - `next_promise_ms` = `@pos/domain` nextFoodAt over the seating's rounds (⚠️ 02a v1.1.29 DN-87, QA21-14: the EARLIEST
//   round promise still owed — live, not held rounds of any bill with food still to cook; was the latest, not billed). Each round's promise is the one the sheet reads
//   (`roundPromise`, seating-orders' own helper), so the tile equals the sheet's "Food together at".
// - `late_promise_ms` = the smallest round promise P among the rounds with a line in flight (`roundInFlight`: EQ1-1 /
//   EQ1-8; ⚠️ 03a v1.2.24 LN-10: a counter line until its Ready tap), null when none; kept for an older client only.
// - ⚠️ 03b v1.0.55 KR4-2: late is each dish by its own time. `late_dishes` / `late_queue_ms` (orders/round-late.ts) are the
//   facts the client counts from every second (`@pos/domain` lateFromDishes); `late_min` is that number at the read.

/** One live order of the seating as statement 3 reads it (02a §6.17). */
export interface TileOrderFacts {
  order_id: string;
  ready_at_ms: number | null;
  /** orders.held = 1 and not billed (02b S6b) */
  held: boolean;
  billed: boolean;
  /** a live food line not served (the sheet's unserved food) */
  unserved_food: boolean;
}

export interface TileTimes extends LateFacts {
  next_promise_ms: number | null;
  /** ⚠️ 02a v1.1.17 DN-35 (additive, R29) */
  late_promise_ms: number | null;
  late_min: number | null;
  /** ⚠️ 02a v1.1.29 DN-86 (QA21-4; additive, R29): live, not held rounds (any bill) with food still to cook */
  cooking_rounds: number;
}

export const NO_TIMES: TileTimes = { next_promise_ms: null, late_promise_ms: null, late_min: null, cooking_rounds: 0, ...NOT_LATE };

/** The tile times of one seating from its live orders at `now`. */
export function tileTimes(state: Readonly<EngineState>, orders: readonly TileOrderFacts[], now: number): TileTimes {
  let late: number | null = null;
  let cooking = 0;
  const rounds: PromisedRound[] = [];
  for (const o of orders) {
    const owed = !o.held && o.unserved_food && roundCooking(state, o.order_id, now);
    if (owed) cooking += 1;
    const promise_ms = roundPromise(state, o, now);
    if (promise_ms !== null && roundInFlight(state, o.order_id, now) && (late === null || promise_ms < late)) late = promise_ms;
    // ⚠️ 02a v1.1.29 DN-87 (QA21-14): any bill — a paid round still cooking is still owed
    rounds.push({ promise_ms, held: o.held, cancelled: false, cooking: owed });
  }
  const facts = roundsLate(orders.map((o) => roundLate(state, o, now)));
  return { next_promise_ms: nextFoodAt(rounds), late_promise_ms: late, late_min: lateFromDishes({ ...facts, now_ms: now })?.minutes ?? null, cooking_rounds: cooking, ...facts };
}

/** Statement 3's `order_facts` column: `order_id|ready_at_ms|held|billed|unserved_food` per live order, comma-joined. */
export function parseOrderFacts(s: string | null): TileOrderFacts[] {
  if (s === null || s === '') return [];
  return s.split(',').map((x) => {
    const [order_id, ready, held, billed, unserved] = x.split('|');
    return { order_id: order_id!, ready_at_ms: ready === undefined || ready === '' ? null : Number(ready), held: held === '1', billed: billed === '1', unserved_food: unserved === '1' };
  });
}

/**
 * ⚠️ 02a v1.1.35 DN-105 (03b v1.0.48 KQ28-1, owner ruling 11): where a done line of the seating waits — 03b's
 * `pointOfLine` and nothing else. A line with a Pass point waits at the Pass (the counter's too: it goes out with the
 * hand-over); a line with none (no station has none while 01a gives every station a point) is the counter's.
 * Was: DN-52 / DN-57 / DN-98 read `is_counter`.
 */
const waitsAtPass = (state: Readonly<EngineState>, id: string): boolean => pointOfLine(state as EngineState, id) !== null;

/**
 * ⚠️ 02a v1.1.20 DN-57, v1.1.31 DN-94; ⚠️ Changed by v1.1.35 DN-105: the seating's done, unserved dine-in lines of a
 * round not held that wait at NO Pass point (`counter_ready_units` / `counter_item_ids`), never a handed-over line.
 * 0 statements (engine memory + the config holder).
 */
export function counterReady(state: Readonly<EngineState>, orders: readonly TileOrderFacts[], handed: ReadonlySet<string> = new Set()): { lines: number; units: number; ids: string[] } {
  const out = { lines: 0, units: 0, ids: [] as string[] };
  for (const o of orders) {
    const order = state.orders[o.order_id];
    if (order === undefined || order.order_type !== 'dine_in' || o.held) continue;
    for (const id of order.line_ids) {
      const l = state.lines[id];
      if (l === undefined || l.stage !== 'done' || handed.has(id) || waitsAtPass(state, id)) continue;
      out.lines += 1;
      out.units += l.units;
      out.ids.push(id);
    }
  }
  return out;
}

/**
 * ⚠️ 02a v1.1.32 DN-98 (QA24-4 MINOR; changes DN-86 (c), DN-K / #77): THE "Food ready" count — the seating's food done
 * and waiting at the Pass, "Ready to serve" tapped or not, exactly the lines the sheet lists under "Ready at the Pass"
 * (client `serveWhere` → `at_pass`): a food line of a not-held round (`food` = statement 3's `food_ids`: live, unserved,
 * `is_food`, not a deal header, not zone-served), engine stage `done`, not weight-pending, waiting at a Pass point
 * (⚠️ Changed by v1.1.35 DN-105: the counter's lines included; was "not of an `is_counter` station") and not handed over
 * (`handed` = 03b's `handed_item_ids`: "With you", DN-86). `lines` / `units` (engine live units) are the tile's
 * `ready_lines` / `ready_units`. 0 statements.
 */
export function passReady(state: Readonly<EngineState>, orders: readonly TileOrderFacts[], food: ReadonlySet<string>, handed: ReadonlySet<string>): { lines: number; units: number } {
  const out = { lines: 0, units: 0 };
  for (const o of orders) {
    const order = state.orders[o.order_id];
    if (order === undefined || order.order_type !== 'dine_in' || o.held) continue;
    for (const id of order.line_ids) {
      if (!food.has(id) || handed.has(id)) continue;
      const l = state.lines[id];
      if (l === undefined || l.stage !== 'done' || l.weight_pending === true || !waitsAtPass(state, id)) continue;
      out.lines += 1;
      out.units += l.units;
    }
  }
  return out;
}
