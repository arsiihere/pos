// ⚠️ 05 v1.0.50 S6 (owner 2026-11-30 DESK simplify; replaces 05 v1.0.48 QB-13's choice): Paid on a dine-in / parking
// bill fires every unsent line at once. The engine fires a line at its planned time (03a §3.4 FireDispatched sets the
// line's `fired_at`; the station ticket prints then). A line is UNSENT while the engine holds it as `added` with no
// `fired_at`, its planned fire still ahead (or a hold with none — QA's 2× Raita held from the phone), and it carries
// units (an AD-8 placeholder is not a line). Lines the engine does not hold (a station-less drink, a zone-served item, an
// order out of the engine) are sent; a line whose planned fire is due now goes with the engine's next tick.
// The closing AddPayment / CloseSplit of a DINE-IN or PARKING split fires its unsent lines in the same transaction: one
// FireDispatched per station (reason 'pulled', as the engine's own fire) with `paid: true`, so the station ticket says
// "PAID" (print/render/jobs.ts). No choice, no refusal: the Send now / Void / Pack choice, `unsent` on the payloads and
// the `unsent_items` block are removed. A paid-first bill (takeaway, delivery) is unchanged: its tickets print after
// payment as always. A void stays the normal void before payment. `UnsentLinesPacked` (QB-13's pack) stays readable:
// an old packed line's ticket says "PAID" too. Engine reads are in memory; 0 statements (+1: the fires guard, 03a v1.2.18 LN-5).
import type { EngineState } from '@pos/engine';
import type { EventDraft } from '@pos/events';
import type { CommandCtx } from '../commands/registry.js';
import { guardFires } from '../engine-host/fire-guard.js';

/** Food before money: only these bills fire their unsent food on Paid. */
export const unsentApplies = (order_type: string): boolean => order_type === 'dine_in' || order_type === 'parking';

/** The unsent line ids among `ids` (the bill's or a split's line ids), in `ids` order. */
export function unsentLines(state: Readonly<EngineState>, ids: Iterable<string>, now: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const l = state.lines?.[id];
    if (l === undefined || l.stage !== 'added' || l.fired_at !== null || l.units <= 0) continue;
    if (l.fire_ms !== null && l.fire_ms <= now) continue; // due now: the engine's next tick sends it
    out.push(id);
  }
  return out;
}

/**
 * ⚠️ 02b v1.0.52 DN-B61 (QA17-39, lead ruling 9 Dec; changes 05 v1.0.50 S6): of the unsent lines among `ids`, only those
 * of a round HELD waiting for payment (02b S6b: the order's `held`, or a line the engine holds with no planned fire) —
 * a line planned to finish with its round keeps its fire time. Each such round goes WHOLE (every unsent line of the
 * order, in this split or another): a bill split never splits a kitchen ticket (one ticket per round per station).
 */
export function paidHeldLines(state: Readonly<EngineState>, ids: Iterable<string>, now: number): string[] {
  const rounds = new Set<string>();
  for (const id of unsentLines(state, ids, now)) {
    const l = state.lines[id]!;
    if (state.orders?.[l.order_id]?.held === true || l.fire_ms === null) rounds.add(l.order_id);
  }
  if (rounds.size === 0) return [];
  const all = Object.values(state.lines).filter((l) => rounds.has(l.order_id)).map((l) => l.order_item_id);
  return unsentLines(state, all, now).filter((id) => {
    const l = state.lines[id]!;
    return state.orders?.[l.order_id]?.held === true || l.fire_ms === null;
  });
}

/**
 * The closing command's step: for a dine-in / parking split, the rounds held for payment among `ids` are fired now,
 * whole — one FireDispatched per station, `paid: true` (the ticket says PAID). Nothing held, or a paid-first bill → [].
 */
export function firePaidStep(ctx: CommandCtx, o: { order_type: string; ids: readonly string[] }): EventDraft[] {
  if (!unsentApplies(o.order_type)) return [];
  return firePaidNow(ctx, paidHeldLines(ctx.state as Readonly<EngineState>, o.ids, ctx.clock.branchNow()));
}

/**
 * ⚠️ 02b v1.0.52 DN-B61 (lead ruling 9 Dec): the pay prompt's Send now (`SendHeldOrder { at_pay: true }`) — the held
 * round `order_id` fires now, whole, as Paid fired it (PAID on its ticket): the cashier's explicit "now" while the
 * customer pays. Not dine-in / parking, or nothing held → [].
 */
export function fireHeldAtPay(ctx: CommandCtx, o: { order_type: string; order_id: string }): EventDraft[] {
  if (!unsentApplies(o.order_type)) return [];
  const state = ctx.state as Readonly<EngineState>;
  const ids = Object.values(state.lines).filter((l) => l.order_id === o.order_id).map((l) => l.order_item_id);
  // ⚠️ 03b v1.0.35 KQ21-10 (QA21-10): sent before the money is taken — `at_pay: true`, no PAID on the line or ticket
  return firePaidNow(ctx, paidHeldLines(state, ids, ctx.clock.branchNow()), true);
}

/** One FireDispatched per station for `unsent`, `paid: true` (+ `at_pay: true` from the pay prompt), through the fires guard. */
function firePaidNow(ctx: CommandCtx, unsent: readonly string[], atPay = false): EventDraft[] {
  if (unsent.length === 0) return [];
  const now = ctx.clock.branchNow();
  const state = ctx.state as Readonly<EngineState>;
  const env = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const byStation = new Map<string, string[]>();
  for (const id of unsent) {
    const station_id = state.lines[id]!.station_id;
    byStation.set(station_id, [...(byStation.get(station_id) ?? []), id]);
  }
  const fires: EventDraft[] = [...byStation].map(([station_id, order_item_ids]) => ({
    stream_type: 'station' as const,
    stream_id: station_id,
    event_type: 'FireDispatched',
    schema_version: 1,
    payload: { station_id, order_item_ids: [...order_item_ids].sort(), load_id: null, due_at: now, reason: 'pulled', paid: true, ...(atPay ? { at_pay: true } : {}) },
    ...env,
  }));
  // ⚠️ 03a v1.2.18 LN-5 (lead H-2): the paid fire runs the fires guard like every fire (a counter station's line is
  // started and done in this transaction; a served part group / cleaned table never fires). 1 statement.
  return guardFires(ctx.tx.db, state as EngineState, fires, now);
}
