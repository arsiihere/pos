// 08 v1.4 Part D §6.3 `RecordWaste` (permission `record-waste`), S2, S3, S6, S11, S14, S19, §3.2, §3.3, Dp-4, Dp-10,
// Dp-11 (D§11 step 8; 08d plan h3). User waste only (S11): `raw` names an A-item, `cooked` a tracked cooked item.
// Order: payload Zod (400; `business_day_id` with `stage: 'raw'` → 400, `reason: 'other'` without a note → 400) →
// session kind + static permission (403) → inventory configured (409) → S2 (404 / 422) → the day → S3 (422 / 400) → 1
// read of the item's cost row → S19 guard (raw: the item's max_seen; cooked: the cooked item's, from its counts; 422) →
// `WasteRecorded`. Raw waste freezes today's cost at record (`todaysCostFromRow`: source `mwa` or `menu`, G-6 / G-10)
// with its source; cooked freezes none (valued at close, S11). The projection's apply: 1 day_seq read + 1 move insert
// + 1 cost upsert. Handler statements: 2 (open day + cost row); Dp-4 `business_day_id` (cooked only): the S14 count
// day rule replaces the open-day read with 2 reads — the Dp-11 day row (its sheet by LEFT JOIN) and any later day's
// sheet — so 3: unknown → `404 BUSINESS_DAY_NOT_FOUND`; not the open day and not closed → `409 not_closed`; a sheet on
// it → `has_sheet`; a sheet on a later day → `later_sheet` (`409 INVENTORY_DAY_NOT_ALLOWED`); not the open day without
// `close-daily-sheet` (ctx.directory, 05a session rules) → `403 PERMISSION_DENIED`. Device session, not queueable; the
// note is free text (00 H-4).
import { DomainError } from '@pos/domain';
import { draftOf, RecordWastePayload, WasteRecorded, type RecordWasteResult, type WasteRecordedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { guardLargeQuantity, todaysCostFromRow, toTodaysCostWire } from '../cost.js';
import { checkLineItem, requireInventory } from '../items.js';
import { costAt, lineQty, moveEnvelope, openMoveDay, readCostRows, type MoveDay } from './receive-goods.js';

const MAX_SEQ = '9223372036854775807';

/** Dp-11: the day row in one statement — its BusinessDayOpened by id, `closed` = a BusinessDayClosed before the next
 * open, its sheet (LEFT JOIN daily_sheets), and the latest opened day's id (the open day's, when one is open). No row =
 * unknown day. */
const DAY_ROW = `
SELECT o.seq AS day_seq, json_extract(o.payload, '$.business_date') AS business_date,
       EXISTS (SELECT 1 FROM events c
                WHERE c.stream_type = 'hub' AND c.stream_id = o.stream_id AND c.seq > o.seq AND c.event_type = 'BusinessDayClosed'
                  AND c.seq < COALESCE((SELECT n.seq FROM events n
                                         WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.seq > o.seq
                                           AND n.event_type = 'BusinessDayOpened'
                                         ORDER BY n.seq LIMIT 1), ${MAX_SEQ})) AS closed,
       s.event_id AS sheet_event_id,
       (SELECT l.event_id FROM events l
         WHERE l.branch_id = o.branch_id AND l.stream_type = 'hub' AND l.event_type = 'BusinessDayOpened'
         ORDER BY l.seq DESC LIMIT 1) AS latest_day_id
  FROM events o LEFT JOIN daily_sheets s ON s.business_day_id = o.event_id
 WHERE o.event_id = ? AND o.event_type = 'BusinessDayOpened' AND o.stream_type = 'hub'`;

/** S14: a sheet on a later business day (by day_seq). */
const LATER_SHEET = 'SELECT EXISTS (SELECT 1 FROM daily_sheets WHERE day_seq > ?) AS later';

function notAllowed(business_day_id: string, reason: 'not_closed' | 'has_sheet' | 'later_sheet'): DomainError {
  return new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id, reason });
}

/** Dp-4: a cooked waste's named day under the S14 count day rule. 2 statements. */
function namedDay(ctx: CommandCtx, business_day_id: string): MoveDay {
  const row = ctx.tx.db.prepare(DAY_ROW).get(business_day_id) as
    | { day_seq: number; business_date: string; closed: number; sheet_event_id: string | null; latest_day_id: string }
    | undefined;
  if (row === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id });
  const later = (ctx.tx.db.prepare(LATER_SHEET).get(row.day_seq) as { later: number }).later === 1;
  const state = ctx.state.business_day;
  // the open day = the latest BusinessDayOpened (read in the day row) while the engine holds an open day
  const isOpenDay = row.latest_day_id === business_day_id && row.closed === 0 && state !== null && state.closed_at === null;
  if (row.closed === 0 && !isOpenDay) throw notAllowed(business_day_id, 'not_closed');
  if (row.sheet_event_id !== null) throw notAllowed(business_day_id, 'has_sheet');
  if (later) throw notAllowed(business_day_id, 'later_sheet');
  if (!isOpenDay) {
    const staffId = ctx.actor.staffId;
    const grant = staffId === null ? 'not_granted' : ctx.directory.resolve(staffId, 'close-daily-sheet').grant;
    if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'close-daily-sheet', grant });
  }
  return { business_day_id, business_date: row.business_date, day_seq: row.day_seq };
}

export function registerRecordWaste(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'RecordWaste',
      payloadSchema: RecordWastePayload,
      sessionKind: 'device',
      permission: 'record-waste',
      hashOmit: ['note'], // 00 H-4: free text never reaches payload_hash
      handle(ctx, payload) {
        const inv = requireInventory(branchConfig());
        const { tracked } = checkLineItem(inv, payload.stock_item_id, payload.stage);
        const day = payload.business_day_id === undefined ? openMoveDay(ctx, payload.expected_open_day_id) : namedDay(ctx, payload.business_day_id);
        const qty = lineQty(inv, tracked, payload, { prefix: '', weigh: false });
        const row = readCostRows(ctx.tx.db, [payload.stock_item_id]).get(payload.stock_item_id);
        guardLargeQuantity({ stock_item_id: payload.stock_item_id, qty_stock_units: qty.qty_stock_units, confirm_large: payload.confirm_large }, row, tracked.stock_unit);
        // S11: raw waste freezes today's cost at record; cooked waste none
        const cost = payload.stage === 'raw' ? todaysCostFromRow(inv.inputs, payload.stock_item_id, row, costAt(ctx)) : null;
        const waste_id = ctx.ids.next();
        const event: WasteRecordedPayload = {
          waste_id,
          business_day_id: day.business_day_id,
          business_date: day.business_date,
          stage: payload.stage,
          stock_item_id: payload.stock_item_id,
          stock_unit: tracked.stock_unit,
          ...qty,
          reason: payload.reason,
          ...(payload.note === undefined ? {} : { note: payload.note }),
          unit_cost_micro: cost === null ? null : cost.unit_cost_micro.toString(),
          unit_cost_source: cost === null ? null : cost.source,
          ...(payload.confirm_large === undefined ? {} : { confirm_large: payload.confirm_large }),
        };
        const result: RecordWasteResult = { waste_id, qty_stock_units: qty.qty_stock_units, unit_cost: toTodaysCostWire(cost, tracked.stock_unit) };
        return {
          events: [draftOf(WasteRecorded, { stream_type: 'inventory', stream_id: `waste:${waste_id}`, payload: event, ...moveEnvelope(ctx) })],
          result,
        };
      },
    }),
  );
}
