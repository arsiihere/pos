// 15 v0.3 §5: the projection of the purchase orders (O-7, O-10 to O-14). Names and amounts are invented.
import { payloadSchema, type PosEvent } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PURCHASE_TABLES, purchaseProjection } from '../../src/purchase/projection';
import { nextOrderNo } from '../../src/purchase/reads';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { startVoids } from '../voids/fixtures';

let hub: TestHub;
beforeEach(async () => {
  hub = await startVoids();
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

const db = () => hub.deps.db;
function write(event_type: string, payload: { order_id: string } & Record<string, unknown>): PosEvent {
  hub.clock.advance(1_000);
  return hub.deps.writer.run((tx) => tx.append([{ stream_type: 'purchase', stream_id: payload.order_id, event_type, schema_version: 1, payload: payloadSchema(event_type, 1).parse(payload) as PosEvent['payload'], occurred_at: hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' }])).appended[0]!;
}
const line = (id: string, item: string, qty: number, more: Record<string, unknown> = {}) => ({ order_line_id: id, stock_item_id: item, name: `n${item}`, stock_unit: 'g', proposed_qty: null, qty, ...more });
const sent = (order_id: string, order_no: number, more: Record<string, unknown> = {}) =>
  write('PurchaseOrderSent', { order_id, order_no, version: 1, supplier_id: 'A', due_date: '2026-12-29', lines: [line('L1', 'I1', 12_000, { rate_minor: 170_000, rate_per: 'kg' }), line('L2', 'I2', 500)], by: 'copy', waits: false, ...more });
const order = (id: string) => db().prepare('SELECT * FROM purchase_orders WHERE order_id = ?').get(id) as Record<string, unknown>;
const lines = (id: string) => db().prepare('SELECT order_line_id AS id, qty, rate_minor, closed_reason FROM purchase_order_lines WHERE order_id = ? ORDER BY position').all(id);
const snapshot = () => Object.fromEntries(PURCHASE_TABLES.map((t) => [t, db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));

describe('purchase orders [15 §5]', () => {
  it('an order as it was sent; the day moved keeps the first one', () => {
    const e = sent('PO1', 41);
    expect(order('PO1')).toMatchObject({ order_no: 41, supplier_id: 'A', due_date: '2026-12-29', version: 1, waits: 0, first_sent_seq: e.seq, last_seq: e.seq, actor_id: 'S_MGR' });
    expect(lines('PO1')).toEqual([{ id: 'L1', qty: 12_000, rate_minor: 170_000, closed_reason: null }, { id: 'L2', qty: 500, rate_minor: null, closed_reason: null }]);
    const m = write('PurchaseOrderMoved', { order_id: 'PO1', due_date: '2026-12-31' });
    expect(order('PO1')).toMatchObject({ due_date: '2026-12-31', first_due_date: '2026-12-29', last_seq: m.seq });
  });
  it('[O-11] a new version replaces the lines; when the supplier was first told stays', () => {
    const first = sent('PO1', 41);
    const e = sent('PO1', 41, { version: 2, due_date: '2026-12-30', lines: [line('L1', 'I1', 15_000)] });
    expect(order('PO1')).toMatchObject({ version: 2, due_date: '2026-12-30', first_due_date: '2026-12-29', first_sent_seq: first.seq, last_seq: e.seq });
    expect(lines('PO1')).toEqual([{ id: 'L1', qty: 15_000, rate_minor: null, closed_reason: null }]);
  });
  it('[O-10] an order that waits was told to nobody until it is approved', () => {
    sent('PO1', 41, { waits: true });
    expect(order('PO1')).toMatchObject({ waits: 1, first_sent_at: null, first_sent_seq: null });
    const e = sent('PO1', 41, { version: 2 });
    expect(order('PO1')).toMatchObject({ waits: 0, first_sent_seq: e.seq });
  });
  it('[O-13] lines are closed with their reason, the others stay', () => {
    sent('PO1', 41);
    const e = write('PurchaseOrderLinesClosed', { order_id: 'PO1', line_ids: ['L2'], reason: 'had_none' });
    expect(lines('PO1')).toMatchObject([{ closed_reason: null }, { closed_reason: 'had_none' }]);
    expect(order('PO1').last_seq).toBe(e.seq);
  });
  it('[O-14] numbers only go up; two orders may use the same line ids', () => {
    expect(nextOrderNo(db())).toBe(1);
    sent('PO1', 41);
    sent('PO2', 42);
    sent('PO1', 41, { version: 2 });
    expect(nextOrderNo(db())).toBe(43);
    expect(lines('PO2')).toHaveLength(2);
  });
  it('a rebuild gives the same tables', () => {
    sent('PO1', 41, { waits: true });
    sent('PO1', 41, { version: 2, lines: [line('L1', 'I1', 9_000)] });
    sent('PO2', 42);
    write('PurchaseOrderMoved', { order_id: 'PO2', due_date: '2027-01-02' });
    write('PurchaseOrderLinesClosed', { order_id: 'PO2', line_ids: ['L1', 'L2'], reason: 'elsewhere' });
    const live = snapshot();
    const p = purchaseProjection();
    p.reset!(db());
    expect(snapshot()).not.toEqual(live);
    for (const e of db().prepare('SELECT * FROM events ORDER BY seq').all() as Array<PosEvent & { payload: unknown }>)
      if (p.eventTypes.includes(e.event_type)) p.apply(db(), { ...e, payload: JSON.parse(e.payload as unknown as string) as PosEvent['payload'] }, 'catchup');
    expect(snapshot()).toEqual(live);
  });
});
