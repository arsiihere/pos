// 08 v1.4 Part C §6.1, C2, C2a, C4, C4a, C6, C8, C17, §6.7 (C§11 task 6; 08c plan b1): the bill-close appender.
// 05 row Q-1: CloseSplit calls it at the last open split only, after OrdersBilled / BillClosed, and appends its drafts in
// its one transaction. Read 1 is ONE statement (05 row Q-2: the pinned CloseSplit handler count + 1; C19); the costing is
// k2's pure `costLines` over the memoised CostInputs of the config applied now (C5, C8). One `OrderCosted` per order
// with new lines (`bill_close`) and one per order with re-costed lines (`weight_change`, C4a). The sale_cost fold runs in
// the append (1 per OrderCosted).
//
// C2a: the whole body is in one try, the drafts' `OrderCostedPayload.safeParse` included; an order whose payload does not
// parse is dropped; any error → `sale_cost.failed { trigger, bill_id, code }` at error and `[]`. The one exception (run 2
// N-1): an error after which the transaction has ended (`!ctx.tx.db.inTransaction`: SQLITE_FULL / IOERR / NOMEM) is
// rethrown, so the close fails cleanly instead of going on in autocommit. Logs carry ids and outcomes only (C11a).
//
// The logger is bound at registration (08c AD-17: CommandCtx has no logger; the bindDayClose pattern). Unbound → no log.
import { draftOf, OrderCosted, OrderCostedPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { registerBillCloseAppender } from '../../billing/close-hooks.js';
import type { CommandCtx } from '../../commands/registry.js';
import { currentConfigEntry } from '../../sync/branch-config-holder.js';
import { costInputsFor } from '../inputs.js';
import { costLines, type CostedOrder, type CostRow } from './cost-lines.js';

type LogFields = Record<string, unknown>;
interface SaleCostLog {
  info(fields: LogFields, msg: string): void;
  warn(fields: LogFields, msg: string): void;
  error(fields: LogFields, msg: string): void;
}

let log: SaleCostLog | null = null;

/**
 * C§6.1 read 1 (one statement; `cost-lines.ts` CostRow documents every column). Bound: `order_ids` (JSON array),
 * `branch_id`, `recost` (1 when `ctx.state.business_day?.closed_at === null`, the C4a flag, 0 statements; AD-19).
 *  - `lines`: the bill's orders' lines with NO cost row, plus (C4a) the weighed non-return lines whose cost row's
 *    quantity differs from the live one (null included); `has_cost` marks the latter.
 *  - `opens`: MATERIALIZED, the `BusinessDayOpened` seqs of the hub stream (index events_branch_stream) from the one
 *    below the lowest `added_seq` onward, each with the next open's seq; a line's placing day is the open with
 *    `open.seq < added_seq < next.seq` (C17, C19 run 4 m-5). None → `business_day_id` NULL (costLines skips it).
 *  - a re-cost is kept only when the line's placing open is the newest open (and the flag is set).
 *  - `walk`: a return line's `return_of` chain inside its order, bounded (depth ≤ 5), to the first non-return line (C6,
 *    m-1); `O` = that first original, `OPD` its parent deal line; its live station-less option children (M-2), found
 *    by `order_lines_order` (`c.order_id = O.order_id`) and ordered `added_seq, order_item_id` (as b2's read).
 *  - `is_remake`: an `ItemReturned` on the line's own order stream names it as the replacement (C14).
 */
export const BILL_CLOSE_READ = `
WITH RECURSIVE
lines AS (
  SELECT l.order_item_id, l.order_id, l.line_kind, l.parent_order_item_id, l.item_id, l.deal_id, l.sale_unit, l.units,
         l.quantity, l.option_refs_json, l.return_of, l.added_seq, l.added_order_id, c.order_item_id IS NOT NULL AS has_cost
    FROM order_lines l
    LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id
   WHERE l.order_id IN (SELECT value FROM json_each(@order_ids))
     AND (c.order_item_id IS NULL
          OR (@recost = 1 AND l.sale_unit IN ('g', 'ml') AND l.return_of IS NULL AND l.quantity IS NOT c.quantity))
),
opens AS MATERIALIZED (
  SELECT event_id, seq, LEAD(seq) OVER (ORDER BY seq) AS next_seq
    FROM events
   WHERE branch_id = @branch_id AND stream_type = 'hub' AND event_type = 'BusinessDayOpened'
     AND seq >= COALESCE((SELECT MAX(seq) FROM events
                           WHERE branch_id = @branch_id AND stream_type = 'hub' AND event_type = 'BusinessDayOpened'
                             AND seq < (SELECT MIN(added_seq) FROM lines)), 0)
),
walk (start_id, order_id, node_id, next_id, depth) AS (
  SELECT order_item_id, order_id, order_item_id, return_of, 0 FROM lines WHERE return_of IS NOT NULL
  UNION ALL
  SELECT w.start_id, w.order_id, o.order_item_id, o.return_of, w.depth + 1
    FROM walk w JOIN order_lines o ON o.order_item_id = w.next_id AND o.order_id = w.order_id
   WHERE w.next_id IS NOT NULL AND w.depth < 5
),
origin AS (SELECT start_id, node_id AS orig_id FROM walk WHERE next_id IS NULL AND depth > 0)
SELECT L.order_item_id, L.order_id, L.line_kind, L.parent_order_item_id, L.item_id, L.deal_id, L.sale_unit, L.units,
       L.quantity, L.option_refs_json, L.return_of,
       CASE WHEN L.return_of IS NULL THEN 0 ELSE EXISTS (
         SELECT 1 FROM events r
          WHERE r.stream_type = 'order' AND r.stream_id = L.added_order_id AND r.event_type = 'ItemReturned'
            AND json_extract(r.payload, '$.replacement_order_item_id') = L.order_item_id) END AS is_remake,
       L.added_seq,
       D.event_id AS business_day_id,
       PD.quantity AS parent_deal_quantity,
       O.item_id AS orig_item_id, O.sale_unit AS orig_sale_unit, O.quantity AS orig_quantity,
       O.option_refs_json AS orig_option_refs_json, O.line_kind AS orig_line_kind,
       OPD.quantity AS orig_parent_deal_quantity,
       CASE WHEN O.order_item_id IS NULL THEN NULL ELSE (
         SELECT json_group_array(json_object('item_id', k.item_id, 'quantity', k.quantity))
           FROM (SELECT c.item_id, c.quantity FROM order_lines c
                  WHERE c.order_id = O.order_id AND c.parent_order_item_id = O.order_item_id AND c.line_kind = 'option_child'
                    AND c.station_id IS NULL AND c.units - c.removed_units - c.voided_units > 0
                  ORDER BY +c.added_seq, c.order_item_id) k) END AS orig_linked_json,
       L.has_cost AS recost
  FROM lines L
  LEFT JOIN opens D ON D.seq < L.added_seq AND (D.next_seq IS NULL OR L.added_seq < D.next_seq)
  LEFT JOIN order_lines PD ON L.line_kind = 'deal_part' AND PD.order_item_id = L.parent_order_item_id
  LEFT JOIN origin G ON G.start_id = L.order_item_id
  LEFT JOIN order_lines O ON O.order_item_id = G.orig_id
  LEFT JOIN order_lines OPD ON O.line_kind = 'deal_part' AND OPD.order_item_id = O.parent_order_item_id
 WHERE L.has_cost = 0 OR D.seq = (SELECT MAX(seq) FROM opens)
 ORDER BY L.order_id, L.added_seq, L.order_item_id`;

/** Log ids capped (as b2): the first 20 and the total count. */
const LOGGED_IDS = 20;
function capped(ids: Array<string | null>): { order_item_ids: Array<string | null>; count: number } {
  return { order_item_ids: ids.slice(0, LOGGED_IDS), count: ids.length };
}

function codeOf(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : error.name;
  }
  return typeof error;
}

function logSafe(level: 'info' | 'warn' | 'error', fields: LogFields, msg: string): void {
  try {
    log?.[level](fields, msg);
  } catch {
    // a broken logger never fails a close
  }
}

/** C2a: true unless the error has ended the transaction (then the close must fail as a whole). */
function transactionAlive(ctx: CommandCtx): boolean {
  try {
    return ctx.tx.db.inTransaction;
  } catch {
    return false;
  }
}

/** §6.1: the bill-close appender (05 Q-1 `BillCloseAppender`). Never throws, except C2a's run 2 N-1 case. */
export function costOnBillClose(ctx: CommandCtx, input: { bill_id: string; order_ids: string[] }): EventDraft[] {
  const trigger = 'bill_close' as const;
  let bill_id: string | null = null;
  try {
    bill_id = input.bill_id;
    const started = ctx.clock.branchNow();
    const recost = ctx.state.business_day?.closed_at === null ? 1 : 0; // C4a flag (AD-19), 0 statements
    const rows = ctx.tx.db.prepare(BILL_CLOSE_READ).all({ order_ids: JSON.stringify(input.order_ids), branch_id: ctx.branch.branchId, recost }) as CostRow[];
    const entry = currentConfigEntry();
    const inputs = costInputsFor(entry?.config ?? null); // C8: the memo of the config applied now (C5)
    const result = costLines(inputs, rows, { branch_id: ctx.branch.branchId, now_ms: started });

    const skipped = (reason: string) => result.skipped.filter((s) => s.reason === reason).map((s) => s.order_item_id);
    const withoutDay = skipped('no_business_day');
    if (withoutDay.length > 0) logSafe('warn', { trigger, bill_id, ...capped(withoutDay) }, 'sale_cost.line_without_day'); // C17: once per close
    const malformed = skipped('malformed');
    if (malformed.length > 0) logSafe('error', { trigger, bill_id, code: 'line_malformed', ...capped(malformed) }, 'sale_cost.failed');
    const duplicate = skipped('duplicate');
    if (duplicate.length > 0) logSafe('error', { trigger, bill_id, code: 'line_duplicate', ...capped(duplicate) }, 'sale_cost.failed');

    const env = { occurred_at: started, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
    const drafts: EventDraft[] = [];
    const tally = { orders: 0, lines: 0, partial: 0, no_recipe: 0 };
    const draft = (group: CostedOrder, t: 'bill_close' | 'weight_change'): void => {
      const parsed = OrderCostedPayload.safeParse({
        order_id: group.order_id,
        trigger: t,
        bill_id,
        cost_basis: 'menu',
        config_version: entry?.configVersion ?? null,
        snapshot_hash: entry?.snapshotHash ?? null,
        lines: group.lines,
      });
      if (!parsed.success) {
        logSafe('error', { trigger, bill_id, code: 'payload_invalid', order_id: group.order_id }, 'sale_cost.failed');
        return;
      }
      drafts.push(draftOf(OrderCosted, { stream_type: 'order', stream_id: group.order_id, payload: parsed.data, ...env }));
      tally.orders += 1;
      for (const l of parsed.data.lines) {
        tally.lines += 1;
        if (l.cost_status === 'partial') tally.partial += 1;
        if (l.cost_status === 'no_recipe') tally.no_recipe += 1;
      }
    };
    for (const group of result.new_lines) draft(group, 'bill_close');
    for (const group of result.weight_change) draft(group, 'weight_change');
    // §7 Logging: once per hook call, counts only (b2's field names)
    logSafe('info', { trigger, ...tally, ms: ctx.clock.branchNow() - started }, 'sale_cost.costed');
    return drafts;
  } catch (error) {
    if (!transactionAlive(ctx)) throw error; // C2a run 2 N-1: nothing half-committed in autocommit
    logSafe('error', { trigger, bill_id, code: codeOf(error) }, 'sale_cost.failed');
    return [];
  }
}

/**
 * Hub boot (server.ts, after registerBilling; so the test hub too, 05 Q-2 run 2 n-11): binds this server's logger
 * (AD-17) and registers the appender (a repeat registration is ignored by the 05 list).
 */
export function registerCostOnBillClose(app: FastifyInstance): void {
  const bound: SaleCostLog = { info: (f, m) => app.log.info(f, m), warn: (f, m) => app.log.warn(f, m), error: (f, m) => app.log.error(f, m) };
  log = bound;
  registerBillCloseAppender(costOnBillClose);
  app.addHook('onClose', async () => {
    if (log === bound) log = null;
  });
}
