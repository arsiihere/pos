// 08 v1.4 Part C §6.2, C3, C2a, C4, C4a, C8, C17, §7 Logging (C§11 task 7; 08c plan b2): the day-close appender
// `costOnDayClose`, on 01a's `CloseBusinessDay` appender list, registered in the hub boot after 05's (registerBilling
// runs first; 08c AD-2, 01a row A-3), so its drafts land after ZReportIssued and before 03a's releases and
// BusinessDayClosed — whose orders fold sets `day_closed_at`, so every order read here still has it NULL (C3).
//
// Script (C§6.2): read 1 (ONE statement, the §6.1 shape) over the lines of `orders WHERE day_closed_at IS NULL`
// (index `orders_not_day_closed`) with no `sale_line_costs` row, plus the C4a re-cost candidates; costLines (k2) costs
// them by C6 with the CostInputs of the config applied now (C5, C8); one `OrderCosted { trigger: 'day_close',
// bill_id: null }` per order for new lines, one `{ trigger: 'weight_change', bill_id: null }` per order for re-costed
// lines. Statements: 1 handler read; folds: 1 per OrderCosted (the `sale_cost` projection).
//
// C2a: the whole body is inside one try, the drafts' `OrderCostedPayload.safeParse` included; an order whose payload
// does not parse is dropped and logged; any other error → `sale_cost.failed`, `[]` — a costing bug never refuses the
// Z. Exception (run 2 N-1): an error that ended the transaction (`!ctx.tx.db.inTransaction`) is rethrown, so the close
// fails cleanly instead of half-committing in autocommit. Logs (AD-17: the logger is bound at registration, the
// `bindDayClose` pattern) carry ids and counts only — never a payload value, a name or a phone (C11a).
import { OrderCosted, OrderCostedPayload, type EventDraft } from '@pos/events';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { registerDayCloseAppender } from '../../commands/close-business-day.js';
import type { CommandCtx } from '../../commands/registry.js';
import { currentConfigEntry } from '../../sync/branch-config-holder.js';
import { costInputsFor } from '../inputs.js';
import { costLines, type CostedOrder, type CostRow } from './cost-lines.js';

/**
 * Read 1 (C§6.2 step 1; the C§6.1 shape, CostRow's documented columns + `after_close`). One statement.
 * - `cand`: lines of the not-day-closed orders (`orders_not_day_closed`, then `order_lines_order`) with no cost row,
 *   or (C4a, `@day_open` = `ctx.state.business_day?.closed_at === null`, AD-19) a weighed non-return line whose cost
 *   row's quantity differs from the live one (NULL included: `IS NOT`).
 * - `marks` / `opens`: the hub stream's BusinessDayOpened / BusinessDayClosed from the open below the lowest candidate
 *   `added_seq` onward (MATERIALIZED, `events_branch_stream`; no candidate → nothing read), each open with the next
 *   open's seq. A line's placing day = the open with `open_seq < added_seq < next_seq` (C17); none → NULL (costLines
 *   skips it as `no_business_day`). A C4a re-cost is kept only when its placing open is the newest open (C4a).
 * - `after_close`: a BusinessDayClosed between the placing open and the line (a line added after D's close and before
 *   D+1's open: costed under D, logged `sale_cost.line_after_close`).
 * - remakes: `is_remake` = an ItemReturned on the line's own order stream names it (return lines only, C14); the first
 *   original by a bounded `WITH RECURSIVE` on `return_of` inside the order (depth ≤ 5, m-1), its parent deal line and
 *   its live station-less option children at their own line quantity (C6, M-2).
 * - `ORDER BY order_id, added_seq, order_item_id` (AD-28, costLines' contract).
 */
export const DAY_CLOSE_READ = `
WITH
cand AS MATERIALIZED (
  SELECT l.order_item_id, l.order_id, l.line_kind, l.parent_order_item_id, l.item_id, l.deal_id, l.sale_unit, l.units,
         l.quantity, l.option_refs_json, l.return_of, l.added_seq, l.added_order_id, c.order_item_id IS NOT NULL AS recost
    FROM orders o INDEXED BY orders_not_day_closed
    JOIN order_lines l ON l.order_id = o.order_id
    LEFT JOIN sale_line_costs c ON c.order_item_id = l.order_item_id
   WHERE o.day_closed_at IS NULL
     AND (c.order_item_id IS NULL
          OR (@day_open = 1 AND l.sale_unit IN ('g', 'ml') AND l.return_of IS NULL AND c.quantity IS NOT l.quantity))
),
lo AS (SELECT MIN(added_seq) AS s FROM cand),
marks AS MATERIALIZED (
  SELECT e.seq, e.event_id, e.event_type
    FROM events e
   WHERE e.branch_id = @branch_id AND e.stream_type = 'hub' AND e.event_type IN ('BusinessDayOpened', 'BusinessDayClosed')
     AND e.seq >= COALESCE(
           (SELECT b.seq FROM events b
             WHERE b.branch_id = @branch_id AND b.stream_type = 'hub' AND b.event_type = 'BusinessDayOpened'
               AND b.seq < (SELECT s FROM lo)
             ORDER BY b.seq DESC LIMIT 1),
           (SELECT s FROM lo),
           9223372036854775807)
),
opens AS MATERIALIZED (
  SELECT event_id, seq AS open_seq, LEAD(seq) OVER (ORDER BY seq) AS next_seq
    FROM marks WHERE event_type = 'BusinessDayOpened'
),
chain (start_id, order_id, cur_id, next_id, depth) AS (
  SELECT order_item_id, order_id, order_item_id, return_of, 0 FROM cand WHERE return_of IS NOT NULL
  UNION ALL
  SELECT ch.start_id, ch.order_id, p.order_item_id, p.return_of, ch.depth + 1
    FROM chain ch JOIN order_lines p ON p.order_item_id = ch.next_id AND p.order_id = ch.order_id
   WHERE ch.depth < 5
),
first_orig AS (SELECT start_id, cur_id AS orig_id FROM chain WHERE next_id IS NULL AND depth > 0)
SELECT l.order_item_id, l.order_id, l.line_kind, l.parent_order_item_id, l.item_id, l.deal_id, l.sale_unit, l.units,
       l.quantity, l.option_refs_json, l.return_of, l.added_seq, l.recost,
       CASE WHEN l.return_of IS NULL THEN 0 ELSE EXISTS (
         SELECT 1 FROM events r
          WHERE r.stream_type = 'order' AND r.stream_id = l.added_order_id AND r.event_type = 'ItemReturned'
            AND json_extract(r.payload, '$.replacement_order_item_id') = l.order_item_id) END AS is_remake,
       op.event_id AS business_day_id,
       CASE WHEN op.event_id IS NULL THEN 0 ELSE EXISTS (
         SELECT 1 FROM marks m
          WHERE m.event_type = 'BusinessDayClosed' AND m.seq > op.open_seq AND m.seq < l.added_seq) END AS after_close,
       pd.quantity AS parent_deal_quantity,
       og.item_id AS orig_item_id,
       og.sale_unit AS orig_sale_unit,
       og.quantity AS orig_quantity,
       og.option_refs_json AS orig_option_refs_json,
       og.line_kind AS orig_line_kind,
       ogpd.quantity AS orig_parent_deal_quantity,
       CASE WHEN og.order_item_id IS NULL THEN NULL ELSE (
         SELECT json_group_array(json_object('item_id', k.item_id, 'quantity', k.quantity))
           FROM (SELECT c.item_id, c.quantity FROM order_lines c
                  WHERE c.order_id = og.order_id AND c.parent_order_item_id = og.order_item_id AND c.line_kind = 'option_child'
                    AND c.station_id IS NULL AND c.units - c.removed_units - c.voided_units > 0
                  ORDER BY +c.added_seq, c.order_item_id) k) END AS orig_linked_json
  FROM cand l
  LEFT JOIN opens op ON op.open_seq < l.added_seq AND (op.next_seq IS NULL OR l.added_seq < op.next_seq)
  LEFT JOIN order_lines pd ON l.line_kind = 'deal_part' AND pd.order_item_id = l.parent_order_item_id
  LEFT JOIN first_orig fo ON fo.start_id = l.order_item_id
  LEFT JOIN order_lines og ON og.order_item_id = fo.orig_id
  LEFT JOIN order_lines ogpd ON og.line_kind = 'deal_part' AND ogpd.order_item_id = og.parent_order_item_id
 WHERE l.recost = 0 OR op.open_seq = (SELECT MAX(open_seq) FROM opens)
 ORDER BY l.order_id, l.added_seq, l.order_item_id`;

type Log = Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
let log: Log | null = null;

/** Logging never fails the hook (a broken logger must not drop the drafts). */
function say(level: 'info' | 'warn' | 'error', fields: Record<string, unknown>, msg: string): void {
  try {
    log?.[level](fields, msg);
  } catch {
    // logging only
  }
}

/** Log ids capped: the first 20 and the total count. */
const LOGGED_IDS = 20;
function capped(ids: Array<string | null>): { order_item_ids: Array<string | null>; count: number } {
  return { order_item_ids: ids.slice(0, LOGGED_IDS), count: ids.length };
}

/** C2a `code`: the error's own code (SQLite / DomainError), else its class name; never its message. */
function codeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return typeof error;
}

/** C§6.2: the day-close appender. Reads only; returns the OrderCosted drafts (never throws but for C2a's rethrow). */
export function costOnDayClose(ctx: CommandCtx): EventDraft[] {
  const trigger = 'day_close' as const;
  try {
    const started = ctx.clock.branchNow();
    const dayOpen = ctx.state.business_day?.closed_at === null ? 1 : 0; // AD-19: a null business_day → no re-cost
    const rows = ctx.tx.db.prepare(DAY_CLOSE_READ).all({ branch_id: ctx.branch.branchId, day_open: dayOpen }) as Array<CostRow & { after_close: number }>;
    const entry = currentConfigEntry();
    const inputs = costInputsFor(entry?.config ?? null);
    const result = costLines(inputs, rows, { branch_id: ctx.branch.branchId, now_ms: started });
    // log codes and fields as b1's bill-close appender (ids and counts only)
    const withoutDay = result.skipped.filter((s) => s.reason === 'no_business_day').map((s) => s.order_item_id);
    if (withoutDay.length > 0) say('warn', { trigger, bill_id: null, ...capped(withoutDay) }, 'sale_cost.line_without_day');
    const malformed = result.skipped.filter((s) => s.reason === 'malformed').map((s) => s.order_item_id);
    if (malformed.length > 0) say('error', { trigger, bill_id: null, code: 'line_malformed', ...capped(malformed) }, 'sale_cost.failed');

    const drafts: EventDraft[] = [];
    const tally = { orders: 0, lines: 0, partial: 0, no_recipe: 0 };
    const wrap = (orders: CostedOrder[], t: 'day_close' | 'weight_change'): void => {
      for (const o of orders) {
        const parsed = OrderCostedPayload.safeParse({
          order_id: o.order_id,
          trigger: t,
          bill_id: null,
          cost_basis: 'menu',
          config_version: entry?.configVersion ?? null,
          snapshot_hash: entry?.snapshotHash ?? null,
          lines: o.lines,
        });
        if (!parsed.success) {
          say('error', { trigger, bill_id: null, code: 'payload_invalid', order_id: o.order_id }, 'sale_cost.failed');
          continue;
        }
        drafts.push({
          stream_type: 'order',
          stream_id: o.order_id,
          event_type: OrderCosted.eventType,
          schema_version: OrderCosted.version,
          payload: parsed.data,
          occurred_at: started,
          actor_id: ctx.actor.staffId,
          device_id: ctx.actor.deviceId,
        });
        tally.orders += 1;
        for (const l of parsed.data.lines) {
          tally.lines += 1;
          if (l.cost_status === 'partial') tally.partial += 1;
          if (l.cost_status === 'no_recipe') tally.no_recipe += 1;
        }
      }
    };
    wrap(result.new_lines, 'day_close');
    // a line after its day's close: counted only when it is in a day_close draft (not a fix, a C4a row or a skip)
    const drafted = new Set(drafts.filter((d) => (d.payload as OrderCostedPayload).trigger === 'day_close').flatMap((d) => (d.payload as OrderCostedPayload).lines.map((l) => l.order_item_id)));
    const afterClose = rows.filter((r) => r.after_close === 1 && drafted.has(r.order_item_id)).length;
    if (afterClose > 0) say('warn', { trigger, lines: afterClose }, 'sale_cost.line_after_close');
    wrap(result.weight_change, 'weight_change');
    say('info', { trigger, ...tally, ms: ctx.clock.branchNow() - started }, 'sale_cost.costed');
    return drafts;
  } catch (error) {
    let alive: boolean;
    try {
      alive = ctx.tx.db.inTransaction;
    } catch {
      alive = false; // cannot tell: treat the transaction as gone
    }
    if (!alive) throw error; // C2a (run 2 N-1): the transaction is gone — fail the close cleanly
    say('error', { trigger, bill_id: null, code: codeOf(error) }, 'sale_cost.failed');
    return [];
  }
}

/**
 * The hub boot (buildHubServer, after registerBilling: 05's appender first, AD-2): binds this hub's logger (AD-17) and
 * registers the appender (a repeat registration is ignored by 01a's list). A closed hub unbinds its logger.
 */
export function registerCostOnDayClose(app: FastifyInstance): void {
  log = app.log;
  registerDayCloseAppender(costOnDayClose);
  app.addHook('onClose', async () => {
    if (log === app.log) log = null;
  });
}
