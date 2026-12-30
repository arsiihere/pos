// 08 v1.4.8 Part D §3.6 `PriceReceipt` (permission `receive-stock`), E5-5: what a delivery's bill says, added or changed
// later, of any past day, with or without a sheet and with or without an open day. It moves no stock.
//
// Order (E5-5, the only one): payload Zod (400) → session kind + static permission (pipeline, 403) → inventory configured
// (409) → the receipt (1 read; unknown or another entry 404, reversed 409) → the last price event the sender saw (409) →
// its lines, and a note for a change (400) → E5-4 (1 read: the last deliveries) → E5-3 on the receipt as it would stand →
// `ReceiptPriced` on the receipt's own stream. The result: each priced item's cost before and after, folded from the
// stored steps as the projection's recompute does (1 history read + 2 per item). Handler statements: 3 + 2 per item.
import { DomainError, foldItemCost, latestAmounts, type ItemStep, type Unit } from '@pos/domain';
import { draftOf, PriceReceiptPayload, ReceiptPriced, type PriceReceiptResult, type ReceiptPricedPayload, type TodaysCostWire } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { guardFirstAmount, wholeAmount } from '../../suppliers/receiving.js';
import { guardBill, guardLargePrice, lastDeliveries } from '../bills.js';
import { narrowStockUnit, todaysCostFromRow, toTodaysCostWire } from '../cost.js';
import { costHistories, itemSteps } from '../item-steps.js';
import { requireInventory } from '../items.js';
import { costAt, moveEnvelope } from './receive-goods.js';

const RECEIPT = `SELECT r.business_day_id, r.business_date, r.bill_total_minor, r.rounded, r.price_event_id, r.reversed, r.seq, e.stream_id,
       m.line_no, m.stock_item_id, m.stock_unit, COALESCE(m.charged_qty, m.qty_stock_units) AS qty_stock_units, m.price_total_minor
  FROM inventory_receipts r JOIN events e ON e.event_id = r.event_id JOIN inventory_moves m ON m.event_id = r.event_id
 WHERE r.event_id = ? ORDER BY m.line_no`;

interface ReceiptLine {
  business_day_id: string;
  business_date: string;
  bill_total_minor: number | null;
  rounded: number;
  price_event_id: string | null;
  reversed: number;
  seq: number;
  stream_id: string;
  line_no: number;
  stock_item_id: string;
  stock_unit: Unit;
  /** what the amount is asked for: good + bad they charged for (⚠️ 15 v0.3 O-27) */
  qty_stock_units: number;
  price_total_minor: number | null;
}

function invalid(path: string, message: string): DomainError {
  return new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
}

const big = (n: number | null): bigint | null => (n === null ? null : BigInt(n));

function priceReceipt(ctx: CommandCtx, p: PriceReceiptPayload): PriceReceiptResult {
  const inv = requireInventory(branchConfig());
  const db = ctx.tx.db;
  const lines = db.prepare(RECEIPT).all(p.event_id) as ReceiptLine[]; // 1
  const receipt = lines[0];
  if (receipt === undefined) throw new DomainError('INVENTORY_ENTRY_NOT_FOUND', { event_id: p.event_id });
  if (receipt.reversed === 1) throw new DomainError('INVENTORY_ENTRY_REVERSED', { event_id: p.event_id });
  if (receipt.price_event_id !== p.seen_price_event_id) throw new DomainError('INVENTORY_PRICE_CHANGED', { event_id: p.event_id });

  const byNo = new Map(lines.map((l) => [l.line_no, l]));
  // a stored value that gets another one, or none, needs a word why; what is not stored cannot be taken away
  const changes = (stored: bigint | null, sent: string | null, path: string): boolean => {
    if (stored === null && sent === null) throw invalid(path, 'nothing to take away');
    return stored !== null && (sent === null || BigInt(sent) !== stored);
  };
  const changed = p.lines.map((l, i) => {
    const line = byNo.get(l.line_no);
    if (line === undefined) throw invalid(`lines.${i}.line_no`, 'unknown line');
    return changes(big(line.price_total_minor), l.price_total_minor, `lines.${i}.price_total_minor`);
  });
  if (p.bill_total_minor !== undefined) changed.push(changes(big(receipt.bill_total_minor), p.bill_total_minor, 'bill_total_minor'));
  if (changed.includes(true) && p.note === undefined) throw invalid('note', 'a changed amount needs a note');

  const at = costAt(ctx);
  const priced = p.lines.map((l) => ({ ...byNo.get(l.line_no)!, amount: l.price_total_minor === null ? null : BigInt(l.price_total_minor), confirm_large_price: l.confirm_large_price }));
  const ids = [...new Set(priced.map((l) => l.stock_item_id))];
  guardLargePrice(inv, priced, lastDeliveries(db, ids), at, p.event_id); // 2
  const after = latestAmounts({ amounts: new Map(lines.map((l) => [l.line_no, big(l.price_total_minor)])), bill_total: big(receipt.bill_total_minor), rounded: receipt.rounded === 1 }, p);
  guardBill({ ...after, amounts: [...after.amounts.values()] }, p.confirm_bill_difference);
  // ⚠️ 14 v0.3 P-15
  guardFirstAmount(ctx, p.event_id, wholeAmount(lines.map((l) => big(l.price_total_minor)), big(receipt.bill_total_minor)), wholeAmount([...after.amounts.values()], after.bill_total), p.confirm_same);

  const histories = costHistories(db); // 3
  const items = ids.map((stock_item_id) => {
    const stored = itemSteps(db, stock_item_id);
    const cost = (steps: readonly ItemStep[]): TodaysCostWire | null => {
      const unit = narrowStockUnit(inv.inputs.items.get(stock_item_id)?.stock_unit ?? '');
      return unit === null ? null : toTodaysCostWire(todaysCostFromRow(inv.inputs, stock_item_id, foldItemCost(steps, histories.of(stock_item_id)), at), unit);
    };
    // the receipt's own lines are the steps with its seq
    const with_bill = stored.map((s): ItemStep => (s.kind === 'move' && s.seq === receipt.seq ? { ...s, price_total_minor: after.amounts.get(s.line_no)?.toString() ?? null } : s));
    return { stock_item_id, before: cost(stored), after: cost(with_bill) };
  });
  const payload: ReceiptPricedPayload = {
    receipt_event_id: p.event_id,
    business_day_id: receipt.business_day_id,
    business_date: receipt.business_date,
    lines: priced.map((l) => ({
      line_no: l.line_no,
      stock_item_id: l.stock_item_id,
      price_total_minor: l.amount?.toString() ?? null,
      ...(l.confirm_large_price === undefined ? {} : { confirm_large_price: l.confirm_large_price }),
    })),
    ...(p.bill_total_minor === undefined ? {} : { bill_total_minor: after.bill_total?.toString() ?? null }),
    ...(p.rounded === undefined ? {} : { rounded: p.rounded }),
    ...(p.confirm_bill_difference === undefined ? {} : { confirm_bill_difference: p.confirm_bill_difference }),
    ...(p.note === undefined ? {} : { note: p.note }),
  };
  // appended here, not returned: the result carries the event's id (minted at append)
  const [event] = ctx.tx.append([draftOf(ReceiptPriced, { stream_type: 'inventory', stream_id: receipt.stream_id, payload, ...moveEnvelope(ctx) })]);
  return { event_id: p.event_id, price_event_id: event!.event_id, items };
}

export function registerPriceReceipt(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'PriceReceipt',
      payloadSchema: PriceReceiptPayload,
      sessionKind: 'device',
      permission: 'receive-stock',
      hashOmit: ['note'], // 00 H-4: free text never reaches payload_hash
      handle: (ctx, payload) => ({ events: [], result: priceReceipt(ctx, payload) }),
    }),
  );
}
