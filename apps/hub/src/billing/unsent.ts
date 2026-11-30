// ⚠️ 05 v1.0.48 QB-13 (R2-34 MAJOR; lead 2026-11-30 DESK QA2 attack 28, with the lead's correction): food before money.
// The engine fires a line at its planned time (03a §3.4 FireDispatched sets the line's `fired_at`; the station ticket
// prints then), so a dine-in / parking bill paid early used to close silently with food not yet sent. A line is UNSENT
// while the engine holds it as `added` with no `fired_at`, its planned fire still ahead (or a hold with none), it carries
// units (an AD-8 placeholder is not a line) and it was not packed. Lines the engine does not hold (a station-less drink,
// a zone-served item, an order out of the engine) are sent; a line whose planned fire is due now goes with the engine's
// next tick.
// Only DINE-IN and PARKING bills (food before money). A paid-first bill (takeaway, delivery) never carries the block:
// its tickets print after payment as always.
// The closing AddPayment / CloseSplit carries the cashier's choice `unsent: 'send_now' | 'pack'`:
// - send_now: the lines are fired now, in the same transaction (one FireDispatched per station, reason 'pulled', as the
//   engine's own fire — the tickets print), then the bill closes;
// - pack: the money is taken and the lines keep their planned firing (`UnsentLinesPacked` on the bill stream, audit
//   `unsent_packed`); their kitchen ticket prints "PAID - PACK" (print/render/jobs.ts);
// - none of them → 409 BILL_CLOSE_BLOCKED { reason: 'unsent_items', order_item_ids, lines }.
// "Void them (manager)" is the existing 04 void request (the close then waits on the void as today).
// Engine reads are in memory; the packed lines are one indexed read of the bill's stream, only on the unsent path.
import { DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { draftOf, UnsentLinesPacked, UnsentLinesPackedPayload, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { CommandCtx } from '../commands/registry.js';

export interface UnsentLine {
  order_item_id: string;
  name: string;
  units: number;
}

/** The closing payment's / close's choice for the unsent food. */
export const UnsentChoice = z.enum(['send_now', 'pack']);
export type UnsentChoice = z.infer<typeof UnsentChoice>;

/** Food before money: only these bills carry the unsent-food rule. */
export const unsentApplies = (order_type: string): boolean => order_type === 'dine_in' || order_type === 'parking';

/** SQL: the bill's packed line ids (a JSON array) from its own stream, `billIdExpr` the bill id. */
export const PACKED_JSON = (billIdExpr: string): string => `(SELECT json_group_array(j.value) FROM events pe, json_each(pe.payload, '$.order_item_ids') j
   WHERE pe.stream_type = 'bill' AND pe.stream_id = ${billIdExpr} AND pe.event_type = 'UnsentLinesPacked')`;

/** The bill's packed line ids (1 statement). */
export function packedOf(db: Database.Database, bill_id: string | null): Set<string> {
  if (bill_id === null) return new Set();
  const json = db.prepare(`SELECT ${PACKED_JSON('?')} AS ids`).pluck().get(bill_id) as string | null;
  return new Set(JSON.parse(json ?? '[]') as string[]);
}

/** The unsent lines among `ids` (the bill's or a split's line ids), names from `nameOf`; in `ids` order. */
export function unsentLines(
  state: Readonly<EngineState>,
  ids: Iterable<string>,
  nameOf: (order_item_id: string) => string | null,
  now: number,
  packed: ReadonlySet<string> = new Set(),
): UnsentLine[] {
  const out: UnsentLine[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const l = state.lines?.[id];
    if (l === undefined || l.stage !== 'added' || l.fired_at !== null || l.units <= 0 || packed.has(id)) continue;
    if (l.fire_ms !== null && l.fire_ms <= now) continue; // due now: the engine's next tick sends it
    out.push({ order_item_id: id, name: nameOf(id) ?? id, units: l.units });
  }
  return out;
}

/** `409 BILL_CLOSE_BLOCKED { reason: 'unsent_items', order_item_ids, lines }` (≤ 40). */
export const unsentBlocked = (lines: readonly UnsentLine[]) =>
  new DomainError('BILL_CLOSE_BLOCKED', { reason: 'unsent_items', order_item_ids: lines.slice(0, 40).map((l) => l.order_item_id), lines: lines.slice(0, 40) });

/**
 * The closing command's unsent-food step: for a dine-in / parking bill with unsent lines among `ids`, no choice →
 * the refusal; `send_now` → the FireDispatched drafts; `pack` → UnsentLinesPacked. Nothing to do → []. Reads the
 * bill's packed lines (+1 statement) only when the engine holds an unsent candidate.
 */
export function unsentStep(
  ctx: CommandCtx,
  o: { order_type: string; bill_id: string; created: boolean; ids: readonly string[]; nameOf: (id: string) => string | null; choice: UnsentChoice | undefined },
): EventDraft[] {
  if (!unsentApplies(o.order_type)) return [];
  const now = ctx.clock.branchNow();
  const state = ctx.state as Readonly<EngineState>;
  if (unsentLines(state, o.ids, o.nameOf, now).length === 0) return [];
  const unsent = unsentLines(state, o.ids, o.nameOf, now, o.created ? new Set() : packedOf(ctx.tx.db, o.bill_id)); // +1
  if (unsent.length === 0) return [];
  if (o.choice === undefined) throw unsentBlocked(unsent);
  const env = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  if (o.choice === 'pack') {
    const payload = UnsentLinesPackedPayload.parse({ bill_id: o.bill_id, order_item_ids: unsent.map((l) => l.order_item_id), by_staff_id: ctx.actor.staffId });
    return [draftOf(UnsentLinesPacked, { stream_type: 'bill', stream_id: o.bill_id, payload, ...env })];
  }
  // send_now: one FireDispatched per station, as the engine's own fire (03a §3.4)
  const byStation = new Map<string, string[]>();
  for (const l of unsent) {
    const station_id = state.lines[l.order_item_id]!.station_id;
    byStation.set(station_id, [...(byStation.get(station_id) ?? []), l.order_item_id]);
  }
  return [...byStation].map(([station_id, order_item_ids]) => ({
    stream_type: 'station' as const,
    stream_id: station_id,
    event_type: 'FireDispatched',
    schema_version: 1,
    payload: { station_id, order_item_ids: [...order_item_ids].sort(), load_id: null, due_at: now, reason: 'pulled' },
    ...env,
  }));
}
