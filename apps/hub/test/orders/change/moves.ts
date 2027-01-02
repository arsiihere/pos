import type { OrderLinesMovedPayload } from '@pos/events';
import type { TestHub } from '../../helpers/test-hub';

// 21 §4: the events of a change, as the writer (task 4) makes them, for the tests of their folds and readers.
export type Row = Record<string, unknown>;
export const orderRow = (hub: TestHub, id: string) => hub.deps.db.prepare('SELECT * FROM orders WHERE order_id = ?').get(id) as Row;
export const lineRow = (hub: TestHub, id: string) => hub.deps.db.prepare('SELECT * FROM order_lines WHERE order_item_id = ?').get(id) as Row;

/** one event through the real writer, the clock a second on; its time */
export function put(hub: TestHub, stream_id: string, event_type: string, payload: object, stream_type: 'order' | 'table' | 'bill' | 'station' | 'delivery' = 'order'): number {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append([{ stream_type, stream_id, event_type, schema_version: 1, payload: payload as Record<string, unknown>, occurred_at: now, actor_id: 'S_CASH', device_id: 'D_FIXTURE' }]));
  return now;
}

export type MovedLine = OrderLinesMovedPayload['lines'][number];

/** the lines of `from` go to a new takeaway `to`; groups and times as the engine has them */
export function movedEv(hub: TestHub, from: string, to: string, lines: Array<Partial<MovedLine> & { order_item_id: string }>, o: Partial<Omit<OrderLinesMovedPayload, 'order'>> & { order?: Partial<OrderLinesMovedPayload['order']> } = {}): OrderLinesMovedPayload {
  const src = orderRow(hub, from);
  const engine = hub.deps.state.get();
  const ids = new Set(lines.map((l) => l.order_item_id));
  const groups = Object.entries(engine.orders[from]?.groups ?? {}).flatMap(([gid, g]) => {
    const own = Object.values(engine.lines).filter((l) => l.group_id === gid && ids.has(l.order_item_id)).map((l) => l.order_item_id);
    return own.length === 0 ? [] : [{ from_group_id: gid, target_land_ms: g.target_land_ms, promise_ms: g.promise_ms ?? null, order_item_ids: own }];
  });
  return {
    order_id: to,
    from_order_id: from,
    change_id: `C-${to}`,
    lines: lines.map((l) => {
      const units = (lineRow(hub, l.order_item_id) as { units: number }).units;
      return { from_units: units, units, stage: engine.lines[l.order_item_id]?.stage ?? 'added', point_id: null, ...l };
    }),
    groups: groups.map((g, n) => ({ group_id: `${to}:${n}`, ...g })),
    replan: [],
    pack: [],
    fall_minor: 0,
    ok_alert_id: null,
    guest_has_not: [],
    ...o,
    order: {
      first_placed_by: src.placed_by as string,
      order_type: 'takeaway',
      table_key: `takeaway:${to}`,
      bill_key: `takeaway:${to}`,
      adds_to_order_id: null,
      token: 9,
      business_date: src.business_date as string,
      held: false,
      pickup_at_ms: null,
      first_placed_at_ms: src.first_placed_at as number,
      ...o.order,
    },
  };
}
