// 24 v0.3 §3: what only the order's own events still know: each row as it was sent to the kitchen, its real Done, and who
// handed it over. The engine forgets an order 30 minutes after its last serving; `ticket_lines.done_at` is no source (a
// serving fills it too).
import type { HandoverPayload, ItemAddedPayload, ItemDonePayload, OrderLinePayload, OrderLinesAddedHeader, OrderLinesAddedPayload, OrderPlacedPayload } from '@pos/events';
import type Database from 'better-sqlite3';

export interface RowHistory {
  /** its ItemAdded, as sent */
  item: ItemAddedPayload;
  /** as OrderPlaced / OrderLinesAdded listed it; null for a row the kitchen never gets */
  line: OrderLinePayload | null;
  /** the last Done no Undo follows, min(done_at, recorded_at); null = not marked done */
  done_at: number | null;
}

export interface OrderHistory {
  /** the order's header (02b E-4) */
  header: OrderLinesAddedHeader | null;
  rows: Map<string, RowHistory>;
  /** handover_id → who handed it over */
  handed_by: Map<string, string | null>;
}

const EVENTS = `
SELECT event_type, payload, actor_id, recorded_at FROM events
 WHERE stream_type = 'order' AND stream_id IN (SELECT value FROM json_each(?))
   AND event_type IN ('OrderPlaced', 'OrderLinesAdded', 'ItemAdded', 'ItemDone', 'ItemDoneUndone', 'Handover')
 ORDER BY seq`;

/** 1 statement, by the index `events_stream`. `streams`: the order's own stream; the header is the first stream's. */
export function orderHistory(db: Database.Database, streams: readonly string[]): OrderHistory {
  const out: OrderHistory = { header: null, rows: new Map(), handed_by: new Map() };
  const listed = new Map<string, OrderLinePayload>();
  const done = new Map<string, number>();
  for (const e of db.prepare(EVENTS).all(JSON.stringify(streams)) as Array<{ event_type: string; payload: string; actor_id: string | null; recorded_at: number }>) {
    const payload = JSON.parse(e.payload) as unknown;
    switch (e.event_type) {
      case 'OrderPlaced': {
        const p = payload as OrderPlacedPayload;
        if (p.order_id === streams[0]) out.header = { order_type: p.order_type, table_key: p.table_key, table_id: p.table_id, follow_up: p.follow_up, pickup_at_ms: p.pickup_at_ms, placed_by: e.actor_id };
        for (const l of p.lines ?? []) listed.set(l.order_item_id, l);
        break;
      }
      case 'OrderLinesAdded':
        for (const l of (payload as OrderLinesAddedPayload).lines) listed.set(l.order_item_id, l);
        break;
      case 'ItemAdded': {
        const item = payload as ItemAddedPayload;
        out.rows.set(item.order_item_id, { item, line: null, done_at: null });
        break;
      }
      case 'ItemDone': {
        const p = payload as ItemDonePayload;
        done.set(p.order_item_id, Math.min(p.done_at, e.recorded_at));
        break;
      }
      case 'ItemDoneUndone':
        done.delete((payload as { order_item_id: string }).order_item_id);
        break;
      default:
        out.handed_by.set((payload as HandoverPayload).handover_id, e.actor_id);
    }
  }
  for (const [id, row] of out.rows) {
    row.line = listed.get(id) ?? null;
    row.done_at = done.get(id) ?? null;
  }
  return out;
}
