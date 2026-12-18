import { isOrderInEngine, stockEffects, type EngineState } from '@pos/engine';
import type { EventDraft, ItemServedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import { servedDrafts, type ServeEntry } from './commands/mark-served.js';
import { orderLines } from './exports.js';

// ⚠️ 03b v1.0.29 KQ14-1, 02a v1.1.20 DN-58 (QA14-14 MAJOR, lead ruling 2026-12-08): a bill returned in full has nothing
// left to cook. When a return's approval leaves its invoice with no unit left, every line of that invoice that is not
// served yet (a live food line, the whole line on this invoice) is closed in the same batch:
// `ItemServed { source: 'estimated', reason: 'refunded' }` per order (the system close, as 03a EQ1-6's), then
// OrderFoodServed and the stock effects (02b servedDrafts). The engine drops it from its station, the Pass settles it,
// the tablet stops counting it as coming, the station's paper gets "REFUNDED - DON'T COOK" (03c v1.0.26 PQ14-1). No
// money moves: the credit note already took it back (05 DB-12). Envelope and alert_id: the return's own. 1 statement (orderLines).

/** The bill returned in full: its lines (Σ units over its live invoices) → the closing drafts; [] when nothing is unserved. */
export function refundCancelDrafts(
  db: Database.Database,
  state: EngineState,
  invoiceLines: ReadonlyArray<{ order_item_id: string; units: number }>,
  env: { occurred_at: number; actor_id: string | null; device_id: string },
  now: number,
  alert_id: string,
): EventDraft[] {
  const onInvoice = new Map(invoiceLines.map((l) => [l.order_item_id, l.units]));
  const orderIds = [...new Set(invoiceLines.map((l) => state.lines[l.order_item_id]?.order_id).filter((x): x is string => x !== undefined))];
  if (orderIds.length === 0) return [];
  const lines = orderLines(db, orderIds); // 1
  const serves: ServeEntry[] = [];
  for (const order_id of orderIds) {
    const ids = (lines.get(order_id) ?? [])
      .filter((l) => l.is_food && l.line_kind !== 'deal' && l.served_at === null && l.live_units > 0 && (onInvoice.get(l.order_item_id) ?? 0) >= l.live_units)
      .map((l) => l.order_item_id);
    // hostile H-7: an order the engine no longer holds (a closed day's, a carried one) is left alone
    if (ids.length > 0 && isOrderInEngine(state, order_id, now)) serves.push({ order_id, ids, inEngine: true });
  }
  if (serves.length === 0) return [];
  // hostile H-3: a line never started was never cooked — its reservations are released (03a §3.7 ItemRemoved's
  // releases, reason 'removed'), ahead of the close, and its serve consumes nothing; a started line consumed at its Start
  const unstarted = new Set(serves.flatMap((s) => s.ids).filter((id) => state.lines[id]?.started_at === null));
  const releases = [...unstarted].flatMap((order_item_id) =>
    stockEffects(state, { event_type: 'ItemRemoved', payload: { order_item_id } as EventDraft['payload'], occurred_at: env.occurred_at }).map((d) => ({ ...d, ...env }) as EventDraft),
  );
  const served = servedDrafts(state, lines, serves, env, 'estimated').filter(
    (d) => !(d.event_type === 'StockConsumed' && unstarted.has((d.payload as { order_item_id: string }).order_item_id)),
  );
  // 01d §3.5: every draft of the approval carries its alert_id (ItemServed / OrderFoodServed / Stock*: optional)
  return [...releases, ...served].map((d) =>
    d.event_type === 'ItemServed'
      ? { ...d, payload: { ...(d.payload as ItemServedPayload), reason: 'refunded', alert_id } satisfies ItemServedPayload }
      : { ...d, payload: { ...d.payload, alert_id } as EventDraft['payload'] },
  );
}
