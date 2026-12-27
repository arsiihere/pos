// 08 v1.4 Part D §6.2 `ReceiveTransfer` (permission `receive-stock`), S2, S3, S6, S8, S14, S19, §3.2, §3.3, Dp-8
// (D§11 step 8; 08d plan h3). Branch side, packets only (S8: an ingredient line → `422 not_packet`). The script is
// §6.1's (open day, S3 with the S4 weigh rule, one `IN` read of the cost rows, S19 guard; handler 2 statements) with
// the packet's menu cost at receipt frozen on each line as `unit_cost_micro` + `unit_cost_source: 'menu'` (null / null
// without a price; S6 `todaysCostFromRow`: a packet's cost is always its menu cost, G-6) and no MWA (an unpriced line).
// The result's `todays_cost` is that same cost: a packet reads menu at any moment. The projection's apply: 1 day_seq
// read + per line 1 move insert + 1 cost upsert. Device session, not queueable; the label is free text (00 H-4).
import { draftOf, ReceiveTransferPayload, StockTransferReceived, type ReceiveTransferResult, type StockTransferReceivedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { guardLargeQuantity, todaysCostFromRow, toTodaysCostWire } from '../cost.js';
import { checkLineItem, requireInventory } from '../items.js';
import { costAt, lineQty, moveEnvelope, openMoveDay, readCostRows } from './receive-goods.js';

export function registerReceiveTransfer(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'ReceiveTransfer',
      payloadSchema: ReceiveTransferPayload,
      sessionKind: 'device',
      permission: 'receive-stock',
      hashOmit: ['from_label'], // 00 H-4: free text never reaches payload_hash
      handle(ctx, payload) {
        const inv = requireInventory(branchConfig());
        const tracked = payload.lines.map((l) => checkLineItem(inv, l.stock_item_id, 'transfer').tracked);
        const day = openMoveDay(ctx, payload.expected_open_day_id);
        const qtys = payload.lines.map((l, i) => lineQty(inv, tracked[i]!, l, { prefix: `lines.${i}.`, weigh: true }));
        const rows = readCostRows(ctx.tx.db, payload.lines.map((l) => l.stock_item_id));
        payload.lines.forEach((l, i) => {
          guardLargeQuantity({ stock_item_id: l.stock_item_id, qty_stock_units: qtys[i]!.qty_stock_units, confirm_large: l.confirm_large }, rows.get(l.stock_item_id), tracked[i]!.stock_unit);
        });
        const at = costAt(ctx);
        // S8 / G-6: every line is a packet (checkLineItem 'transfer'), whose cost is its menu cost or none
        const costs = payload.lines.map((l) => todaysCostFromRow(inv.inputs, l.stock_item_id, rows.get(l.stock_item_id), at));
        const transfer_id = ctx.ids.next();
        const event: StockTransferReceivedPayload = {
          transfer_id,
          business_day_id: day.business_day_id,
          business_date: day.business_date,
          from_label: payload.from_label,
          lines: payload.lines.map((l, i) => ({
            line_no: i + 1,
            stock_item_id: l.stock_item_id,
            stock_unit: tracked[i]!.stock_unit,
            ...qtys[i]!,
            unit_cost_micro: costs[i]?.unit_cost_micro.toString() ?? null,
            unit_cost_source: (costs[i] ?? null) === null ? null : ('menu' as const),
            ...(l.confirm_large === undefined ? {} : { confirm_large: l.confirm_large }),
          })),
        };
        const result: ReceiveTransferResult = {
          transfer_id,
          lines: payload.lines.map((l, i) => ({
            stock_item_id: l.stock_item_id,
            qty_stock_units: qtys[i]!.qty_stock_units,
            todays_cost: toTodaysCostWire(costs[i] ?? null, tracked[i]!.stock_unit),
          })),
        };
        return {
          events: [draftOf(StockTransferReceived, { stream_type: 'inventory', stream_id: `xfer:${transfer_id}`, payload: event, ...moveEnvelope(ctx) })],
          result,
        };
      },
    }),
  );
}
