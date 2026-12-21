// ⚠️ 12 v1.5 DR-12 (§11 task 11a, test 72): 02b v1.0.25 §6.18b `GET /queries/customer-orders` (built as written), with
// 02b v1.0.69 row Q-3 (the customer link: any phone of the customer, or `phone_key` for an unlinked order) — 02b's own
// test 69 cases.
import type { BranchConfig } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { FX, openDay } from './fixtures';

let h: CustomersHub;
beforeEach(async () => {
  h = await startCustomers();
  openDay(h.hub);
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

const mgr = () => h.who('S_C_MGR'); // view-customer-contact branch
const cash = () => h.who('S_C_CASH'); // view-customer-contact own_tables
const wait = () => h.who('S_C_WAIT'); // no view-customer-contact

type Line = { order_item_id: string; item_id?: string; deal_id?: string; quantity?: number; options?: Array<{ option_id: string; quantity: number; order_item_id?: string }>; deal_choices?: Array<{ deal_part_id: string; item_id: string; order_item_id: string }> };
let seq = 0;
async function takeaway(who: Who, o: { phone?: string; name?: string; lines?: Line[]; adds_to?: string } = {}): Promise<string> {
  seq += 1;
  const order_id = `CO${seq}`;
  const lines = o.lines ?? [{ order_item_id: `CL${seq}`, item_id: FX.naan, quantity: 1 }];
  ok(
    await h.call(who, 'SubmitOrder', {
      order_id,
      order_type: 'takeaway',
      ...(o.adds_to === undefined ? { takeaway: { ...(o.phone === undefined ? {} : { phone: o.phone }), ...(o.name === undefined ? {} : { customer_name: o.name }) } } : { adds_to_order_id: o.adds_to }),
      lines,
    }),
  );
  h.hub.clock.advance(60_000);
  return order_id;
}
type Body = { name: string | null; orders_count: number; last: Array<{ order_id: string; placed_at: number; order_type: string; lines: Array<Record<string, unknown>> }> };
async function lookup(who: Who, phone: string): Promise<{ body: Body; statements: number }> {
  const reads = statementCounter(h.hub.deps.readDb);
  reads.reset();
  const r = await h.query(who, 'customer-orders', { phone });
  expect(r.status, r.raw).toBe(200);
  return { body: r.body.data as Body, statements: reads.count };
}

describe('[12 v1.5 DR-12, test 72; 02b §6.18b test 69] customer-orders', () => {
  it('no match: { name: null, orders_count: 0, last: [] } in 1 statement', async () => {
    const r = await lookup(mgr(), '03001234567');
    expect(r.body).toEqual({ name: null, orders_count: 0, last: [] });
    expect(r.statements).toBe(1);
  });

  it('the newest 3 visits, newest first; an addition is one visit with its root; name = newest non-null; 2 statements; every phone form', async () => {
    const a = await takeaway(mgr(), { phone: '03001234567', name: 'Usman' });
    await takeaway(mgr(), { phone: '03001234567' });
    const c = await takeaway(mgr(), { phone: '0300 1234567', name: 'Usman Ali' });
    const add = await takeaway(mgr(), { adds_to: c, lines: [{ order_item_id: `CLX${seq}`, item_id: FX.piece, quantity: 1 }] });
    const d = await takeaway(mgr(), { phone: '+92 300 1234567' });
    for (const phone of ['03001234567', '923001234567', '+92 300 1234567']) {
      const r = await lookup(mgr(), phone);
      expect(r.statements).toBe(2);
      expect(r.body.name).toBe('Usman Ali');
      expect(r.body.orders_count).toBe(4);
      expect(r.body.last.map((v) => v.order_id)).toEqual([d, c, expect.any(String)]);
      expect(r.body.last.map((v) => v.order_id)).not.toContain(a);
      const visitC = r.body.last[1]!;
      expect(visitC.order_type).toBe('takeaway');
      expect(visitC.lines.map((l) => l.item_id).sort()).toEqual([FX.piece, FX.naan].sort());
      expect(add).not.toBe(c);
    }
  });

  it('repeat lines: split / removed units merged, option child, deal choices, weighed → quantity null; no prices', async () => {
    const id = await takeaway(mgr(), {
      phone: '03001234567',
      lines: [
        { order_item_id: 'N1', item_id: FX.naan, quantity: 4 },
        { order_item_id: 'K1', item_id: FX.piece, quantity: 1, options: [{ option_id: FX.option, quantity: 1, order_item_id: 'K1R' }] },
        { order_item_id: 'F1', item_id: FX.gram },
        { order_item_id: 'DL1', deal_id: FX.deal, quantity: 1, deal_choices: [{ deal_part_id: FX.dealParts[0], item_id: FX.piece, order_item_id: 'DP1' }, { deal_part_id: FX.dealParts[1], item_id: FX.naan, order_item_id: 'DP2' }] },
      ],
    });
    // one naan unit removed before cooking (RemoveItems on one part of the split / one unit)
    const naans = h.hub.deps.db.prepare("SELECT order_item_id FROM order_lines WHERE order_id = ? AND item_id = ? AND line_kind = 'item' ORDER BY order_item_id").pluck().all(id, FX.naan) as string[];
    ok(await h.call(mgr(), 'RemoveItems', { order_id: id, lines: [{ order_item_id: naans[naans.length - 1]!, ...(naans.length === 1 ? { quantity: 1 } : {}) }] }));
    const r = await lookup(mgr(), '03001234567');
    const lines = r.body.last[0]!.lines;
    expect(lines).toContainEqual({ item_id: FX.naan, quantity: 3, options: [], on_menu: true });
    expect(lines).toContainEqual({ item_id: FX.piece, quantity: 1, options: [{ option_id: FX.option, quantity: 1 }], on_menu: true });
    expect(lines).toContainEqual({ item_id: FX.gram, quantity: null, options: [], on_menu: true });
    expect(lines).toContainEqual({
      deal_id: FX.deal,
      quantity: 1,
      options: [],
      deal_choices: [
        { deal_part_id: FX.dealParts[0], item_id: FX.piece, options: [] },
        { deal_part_id: FX.dealParts[1], item_id: FX.naan, options: [] },
      ],
      on_menu: true,
    });
    expect(lines).toHaveLength(4);
    expect(JSON.stringify(r.body)).not.toMatch(/price|_minor|kitchen_note|03001234567|923001234567/);
  });

  it('menu gone → on_menu false: an archived item, an option no longer in the item’s groups', async () => {
    await takeaway(mgr(), { phone: '03001234567', lines: [{ order_item_id: 'K2', item_id: FX.piece, quantity: 1, options: [{ option_id: FX.option, quantity: 1, order_item_id: 'K2R' }] }, { order_item_id: 'N2', item_id: FX.naan, quantity: 1 }] });
    const cfg = branchConfig()!;
    const next: BranchConfig = {
      ...cfg,
      items: cfg.items.filter((i) => i.item_id !== FX.naan).map((i) => (i.item_id === FX.piece ? { ...i, modifier_group_ids: [] } : i)),
    };
    swapBranchConfig({ ...currentConfigEntry()!, config: next });
    const lines = (await lookup(mgr(), '03001234567')).body.last[0]!.lines;
    expect(lines).toContainEqual(expect.objectContaining({ item_id: FX.naan, on_menu: false }));
    expect(lines).toContainEqual(expect.objectContaining({ item_id: FX.piece, on_menu: false }));
  });

  it('a cancelled order never matches', async () => {
    const id = await takeaway(mgr(), { phone: '03001234567' });
    const line = h.hub.deps.db.prepare('SELECT order_item_id FROM order_lines WHERE order_id = ?').pluck().get(id) as string;
    ok(await h.call(mgr(), 'RemoveItems', { order_id: id, lines: [{ order_item_id: line }] }));
    expect((await lookup(mgr(), '03001234567')).body).toEqual({ name: null, orders_count: 0, last: [] });
  });

  it('12 row Q-3: any phone of the linked customer finds the customer’s orders', async () => {
    const customer_id = ulid();
    ok(await h.call(h.listed('S_C_MGR'), 'CreateCustomer', { customer_id, phone: '03001234567', name: 'Rashid' }));
    ok(await h.call(h.listed('S_C_MGR'), 'AddCustomerPhone', { customer_id, phone: '03211234588' }));
    const id = await takeaway(mgr(), { phone: '03211234588' });
    const r = await lookup(mgr(), '03001234567');
    expect(r.body.orders_count).toBe(1);
    expect(r.body.last.map((v) => v.order_id)).toEqual([id]);
  });

  it('scope own_tables: only orders the caller placed', async () => {
    await takeaway(mgr(), { phone: '03001234567' });
    const mine = await takeaway(cash(), { phone: '03001234567' });
    const r = await lookup(cash(), '03001234567');
    expect(r.body.orders_count).toBe(1);
    expect(r.body.last.map((v) => v.order_id)).toEqual([mine]);
  });

  it('a waiter → 403; 9 digits → 400 path phone without the value; counts as activity', async () => {
    const no = await h.query(wait(), 'customer-orders', { phone: '03001234567' });
    expect(no.status).toBe(403);
    expect(no.body.error?.code).toBe('PERMISSION_DENIED');
    const bad = await h.query(mgr(), 'customer-orders', { phone: '030012345' });
    expect(bad.status).toBe(400);
    expect(bad.body.error?.code).toBe('VALIDATION_FAILED');
    expect(bad.raw).not.toContain('030012345');
  });
});
