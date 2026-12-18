import type { OrderCostedPayload } from '@pos/events';
import type { ProjectionRegistry, Projection } from '../../projections/registry.js';

// 08 v1.4 Part C §5.1, C4, C4a (08c AD-1: the registry's `{ name, eventTypes, apply, reset }`): the one projection
// `sale_cost`, one checkpoint. Events: OrderCosted only. The fold is ONE statement per event, whatever its line count:
// every line comes from `json_each(:lines)`. bill_close / day_close: INSERT OR IGNORE (C4, first wins — a line already
// costed keeps its row); weight_change: the same insert with ON CONFLICT DO UPDATE (C4a, latest wins). `costed_seq` is
// the event's seq, `recipe_ids_json` the line's `recipe_version_ids` as SQLite's json text. Every value comes from the
// event, so live, catch-up and a rebuild (`reset` + replay) give byte-equal rows (test #22). No other event is folded
// (C19).

const SELECT_LINES = `
  SELECT json_extract(value, '$.order_item_id'), @order_id, json_extract(value, '$.quantity'),
         json_extract(value, '$.recipe_version_ids'), json_extract(value, '$.line_cost_minor'),
         json_extract(value, '$.cost_status'), @costed_seq, @trigger
  FROM json_each(@lines) WHERE true`;

const COLUMNS = '(order_item_id, order_id, quantity, recipe_ids_json, line_cost_minor, cost_status, costed_seq, trigger)';

const FIRST_WINS = `INSERT OR IGNORE INTO sale_line_costs ${COLUMNS} ${SELECT_LINES}`;

const LATEST_WINS = `INSERT INTO sale_line_costs ${COLUMNS} ${SELECT_LINES}
  ON CONFLICT (order_item_id) DO UPDATE SET
    quantity = excluded.quantity, recipe_ids_json = excluded.recipe_ids_json, line_cost_minor = excluded.line_cost_minor,
    cost_status = excluded.cost_status, costed_seq = excluded.costed_seq, trigger = excluded.trigger`;

export function saleCostProjection(): Projection {
  return {
    name: 'sale_cost',
    eventTypes: ['OrderCosted'],
    apply(tx, event) {
      if (event.event_type !== 'OrderCosted') return;
      const p = event.payload as OrderCostedPayload;
      tx.prepare(p.trigger === 'weight_change' ? LATEST_WINS : FIRST_WINS).run({
        order_id: p.order_id,
        costed_seq: event.seq,
        trigger: p.trigger,
        lines: JSON.stringify(p.lines),
      });
    },
    reset(tx) {
      tx.prepare('DELETE FROM sale_line_costs').run();
    },
  };
}

/** 08c §5.1: inside registerHubProjections (boot, the test hub, the big fixture); reads no other projection's rows. */
export function registerSaleCostProjection(projections: ProjectionRegistry): void {
  projections.register(saleCostProjection());
}
