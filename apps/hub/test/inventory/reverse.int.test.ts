// 08 v1.4 Part D §6.5 `ReverseInventoryEntry` (permission `reverse-inventory-entry`, handler narrowing S19), S14, S19,
// §3.2, §3.3, v0.4 N-1 / n-2 / n-6, with the v1.0.1 patch Dp-2 (no `replacement_event_id`; two applies), Dp-7 (a sheeted
// day → `409 has_sheet` for everyone), Dp-13 (the result's todays_cost reads are counted). D§11 step 10; 08d plan h5:
// test #14 through the real hub pipeline (POST /commands/reverse-inventory-entry) on the sheet kit (P0.6). Statements:
// the hub db spy meter (helpers/statement-counter) — the handler, the writer's append (event rows + every projection
// apply + checkpoints) and the inventory projection's apply of each event are metered apart.
import type { BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { useInventory } from './fixtures/peak-day';
import { appendSheet, closeSheetDay, nextSheetDay, sheetInventory, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

// The inventory projection (h1) registered as built, its `apply` wrapped by a pass-through statement meter (a spy: the
// real apply runs): one entry per applied event, so the reversal's apply and the replacement's apply are pinned apart.
const foldMeter = vi.hoisted(() => ({ count: (): number => 0, applies: [] as Array<{ event_type: string; statements: number }> }));
vi.mock('../../src/inventory/projections/inventory', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/inventory/projections/inventory')>();
  return {
    ...m,
    registerInventoryProjection: (projections: Parameters<typeof m.registerInventoryProjection>[0]) => {
      const p = m.inventoryProjection();
      projections.register({
        ...p,
        apply(tx, e, mode) {
          const before = foldMeter.count();
          try {
            p.apply(tx, e, mode);
          } finally {
            foldMeter.applies.push({ event_type: e.event_type, statements: foldMeter.count() - before });
          }
        },
      });
    },
  };
});

let kit: SheetKit | undefined;
const kits: SheetKit[] = [];

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  for (const k of [kit, ...kits]) await k?.hub.close();
  kit = undefined;
  kits.length = 0;
});

const db = () => kit!.hub.deps.db;

let cmdSeq = 0;
const send = (k: SheetKit, who: Who, path: string, type: string, payload: Record<string, unknown>, commandId?: string): Promise<Reply> => {
  cmdSeq += 1;
  return post(k.hub, who, path, type, payload, commandId ?? `${path}-${cmdSeq}`);
};
const reverse = (who: Who, payload: Record<string, unknown>, commandId?: string, k: SheetKit = kit!) =>
  send(k, who, 'reverse-inventory-entry', 'ReverseInventoryEntry', payload, commandId);
const receive = (who: Who, lines: unknown[], k: SheetKit = kit!) => send(k, who, 'receive-goods', 'ReceiveGoods', { lines }, undefined);
const kg = (stock_item_id: string, qty_num: number, o: Record<string, unknown> = {}) => ({ stock_item_id, unit_name: 'kg', qty_num, ...o });

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

/** The event id of the latest event of a type (a command's reply carries the events, not their ids). */
const lastEventId = (type: string, k: SheetKit = kit!) =>
  k.hub.deps.db.prepare('SELECT event_id FROM events WHERE event_type = ? ORDER BY seq DESC LIMIT 1').pluck().get(type) as string;
const eventCount = (type: string) => db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;

type CostRow = { fold_state: string; avg_micro: string | null; on_hand_stock_units: number; max_seen: number | null; stock_unit: string };
const costRow = (id: string, k: SheetKit = kit!) =>
  k.hub.deps.db.prepare('SELECT fold_state, avg_micro, on_hand_stock_units, max_seen, stock_unit FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as
    | CostRow
    | undefined;
const movesOf = (event_id: string) =>
  db().prepare('SELECT line_no, stock_item_id, move, qty_stock_units, business_day_id, reversed, seq, order_seq FROM inventory_moves WHERE event_id = ? ORDER BY line_no').all(event_id) as Array<{
    line_no: number;
    stock_item_id: string;
    move: string;
    qty_stock_units: number;
    business_day_id: string;
    reversed: number;
    seq: number;
    order_seq: number;
  }>;

/** The applied snapshot without its `inventory` key. */
function noInventoryKey(): void {
  const entry = currentConfigEntry()!;
  const config: Record<string, unknown> = { ...entry.config };
  delete config['inventory'];
  swapBranchConfig({ ...entry, config: config as unknown as BranchConfig });
}

/**
 * The hub db spy meter on ReverseInventoryEntry: `handler` = the handler's own statements; `append` = the pipeline's
 * `tx.append` of the handler's drafts (event rows + every projection apply + checkpoints); `applies` = the inventory
 * projection's apply of each appended event; `calls` = handler calls (a static-permission refusal never calls it).
 */
function meterReverse(): { handler: number; append: number; applies: Array<{ event_type: string; statements: number }>; calls: number } {
  const def = commandRegistry(kit!.hub.app).byPath('reverse-inventory-entry') as CommandDef;
  const counter = statementCounter(db());
  foldMeter.count = () => counter.count;
  const last = { handler: -1, append: -1, applies: [] as Array<{ event_type: string; statements: number }>, calls: 0 };
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    last.calls += 1;
    counter.reset();
    const handled = original.call(def, ctx, payload, cmd);
    last.handler = counter.count;
    const tx = ctx.tx;
    const real = tx.append.bind(tx);
    tx.append = (drafts) => {
      const before = counter.count;
      foldMeter.applies = [];
      try {
        return real(drafts);
      } finally {
        last.append = counter.count - before;
        last.applies = [...foldMeter.applies];
      }
    };
    return handled;
  };
  return last;
}

// ================================================================================================ test 14

describe('[08d #14] ReverseInventoryEntry — the typo fixed on its own day', () => {
  /** Day D: beef 20 kg priced; the receipt under test (`typo`: 18 500 kg, else 18.5 kg); the night count; close; D+1:
   * beef 10 kg priced. Returns the receipt's event id and the two days. */
  async function history(k: SheetKit, typo: boolean) {
    ok(await receive(k.storeKeeper, [kg(SX.beef, 20, { price_total_minor: '3200000' })], k));
    const line = typo ? kg(SX.beef, 18_500, { price_total_minor: '2960000', confirm_large: true, confirm_large_price: true }) : kg(SX.beef, 185, { qty_den: 10, price_total_minor: '2960000' });
    ok(await receive(k.storeKeeper, [line], k));
    const receipt = lastEventId('GoodsReceived', k);
    ok(await send(k, k.storeKeeper, 'record-count', 'RecordCount', { business_day_id: k.business_day_id, entries: [{ stock_item_id: SX.beef, qty: { unit_name: 'kg', qty_num: 30 } }] }));
    const { closed, opened } = await nextSheetDay(k);
    ok(await receive(k.storeKeeper, [kg(SX.beef, 10, { price_total_minor: '1700000' })], k));
    return { receipt, closed, opened };
  }

  it('[08d #14] own 18 500 kg receipt reversed with replacement 18.5 kg after today\'s open → lands on yesterday with the original\'s order_seq; avg / on_hand / max_seen / fold equal a history without the typo; today unaffected; proxy for "no after-count row": the replacement order_seq is before the night count (the close / day view that show the row are c1 and h6 of 08d-2, not in this base)', async () => {
    const control = await startSheetKit();
    kits.push(control);
    await history(control, false);
    kit = await startSheetKit();
    const { receipt, closed, opened } = await history(kit, true);
    const todayMoves = db().prepare('SELECT event_id, qty_stock_units, reversed, order_seq FROM inventory_moves WHERE business_day_id = ?').all(opened.business_day_id);
    expect(costRow(SX.beef)!.max_seen).toBe(18_500_000);

    const r = ok(await reverse(kit.storeKeeper, { event_id: receipt, note: 'kg for g', replacement: { lines: [kg(SX.beef, 185, { qty_den: 10, price_total_minor: '2960000', from_line_no: 1 })] } }));
    expect(r.events).toHaveLength(2);
    const [rev, rep] = r.events;
    const original = movesOf(receipt);
    expect(original).toHaveLength(1);
    expect(rev).toMatchObject({ event_type: 'InventoryEntryReversed', stream_type: 'inventory', stream_id: (db().prepare('SELECT stream_id FROM events WHERE event_id = ?').pluck().get(receipt) as string), actor_id: kit.storeKeeper.staffId });
    expect(rev!.payload).toEqual({ reversed_event_id: receipt, reversed_event_type: 'GoodsReceived', business_day_id: closed.business_day_id, business_date: closed.business_date, note: 'kg for g', replaced: true });
    const grn_id = (r.result as { replacement_ref: { grn_id: string } }).replacement_ref.grn_id;
    expect(rep).toMatchObject({ event_type: 'GoodsReceived', stream_id: `grn:${grn_id}` });
    expect(rep!.payload).toEqual({
      grn_id,
      business_day_id: closed.business_day_id,
      business_date: closed.business_date,
      mode: 'quick_receive',
      replaces_event_id: receipt,
      supplier_id: null, // ⚠️ 14 v0.3 P-10: as it stands
      purchase: { after: { order_id: expect.any(String) as string, order_no: expect.any(Number) as number } }, // ⚠️ 15 v0.3 O-29: as it was
      lines: [{ line_no: 1, stock_item_id: SX.beef, stock_unit: 'g', unit_name: 'kg', qty_num: 185, qty_den: 10, conv_num: 1000, conv_den: 1, qty_stock_units: 18_500, price_total_minor: '2960000' }],
    });
    // the reversed line is absent; yesterday's received = 20 000 + 18 500; the replacement keeps the original's place
    expect(original[0]!.reversed).toBe(1);
    const replacement = movesOf(lastEventId('GoodsReceived'));
    expect(replacement).toHaveLength(1);
    expect(replacement[0]).toMatchObject({ stock_item_id: SX.beef, qty_stock_units: 18_500, business_day_id: closed.business_day_id, reversed: 0, order_seq: original[0]!.order_seq });
    expect(db().prepare('SELECT SUM(qty_stock_units) FROM inventory_moves WHERE business_day_id = ? AND reversed = 0').pluck().get(closed.business_day_id)).toBe(38_500);
    // PROXY for "no after count — recount? row on yesterday" (until c1's close / h6's day view are in the base): the
    // replacement is ordered before the night count (v0.4 N-1), which is what those reads compare
    const countSeq = db().prepare('SELECT seq FROM inventory_counts WHERE business_day_id = ? AND stock_item_id = ?').pluck().get(closed.business_day_id, SX.beef) as number;
    expect(replacement[0]!.order_seq).toBeLessThan(countSeq);
    // today unaffected
    expect(db().prepare('SELECT event_id, qty_stock_units, reversed, order_seq FROM inventory_moves WHERE business_day_id = ?').all(opened.business_day_id)).toEqual(todayMoves);
    // avg / on_hand / max_seen (and the whole fold state) = the history without the typo (M-2, M-4)
    const want = costRow(SX.beef, control)!;
    expect(costRow(SX.beef)).toEqual(want);
    expect(want.max_seen).toBe(30_000); // the night count (30 kg), not the typo
    expect(r.result).toEqual({
      reversed_event_id: receipt,
      replacement_ref: { grn_id },
      items: [{ stock_item_id: SX.beef, todays_cost: { unit_cost_micro: want.avg_micro, source: 'mwa', display_per: { unit: 'kg', minor: String(BigInt(want.avg_micro!) / 1000n) } } }],
    });
  });

  it('[08d #14] statements (meter; ⚠️ 08 v1.4.6 E3-14: + 1 history read in the handler and in each apply): handler 2 + 2 × affected items; the reversal\'s apply 1 + 1 + 3 × reversed items, the replacement\'s 1 + lines + 3 × items; the append = 1 seq read + the events + the applies + 1 checkpoint per projection', async () => {
    kit = await startSheetKit();
    const meter = meterReverse();
    const checkpoints = db().prepare("SELECT COUNT(*) FROM projection_checkpoints WHERE branch_id = 'branch-1'").pluck().get() as number;
    const writer = (events: number, applies: number) => 1 + events + checkpoints + applies;
    // ⚠️ 14 v0.3 P-10: + 1 read of its bill in the handler; the suppliers projection reads and writes it (2)
    const BILL = 2;
    // ⚠️ 15 v0.3 O-29: the purchase projection takes back the reversal's fills (1); a replacement reads the old ones and raises the order number (2)
    const FILLS = 1;
    const FILLS_ANEW = 2;
    const sum = (a: Array<{ statements: number }>) => a.reduce((s, x) => s + x.statements, 0);

    // one item reversed, the same item replaced
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'x', replacement: { lines: [kg(SX.beef, 3)] } }));
    expect({ handler: meter.handler, applies: meter.applies, append: meter.append }).toEqual({
      handler: 4 + 2 * 1 + 1, // ⚠️ 08 v1.4.8 E5-4: + the last deliveries, with a replacement; each apply + the receipt row (E5-6)
      applies: [
        { event_type: 'InventoryEntryReversed', statements: 1 + 1 + 1 + 1 + 3 * 1 },
        { event_type: 'GoodsReceived', statements: 1 + 1 + 1 + 1 + 3 * 1 },
      ],
      append: writer(2, 14 + BILL + FILLS + FILLS_ANEW),
    });

    // two items reversed, two replaced
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2), kg(SX.ghee, 2)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'x', replacement: { lines: [kg(SX.beef, 1), kg(SX.ghee, 1)] } }));
    expect({ handler: meter.handler, applies: meter.applies.map((a) => a.statements) }).toEqual({ handler: 4 + 2 * 2 + 1, applies: [1 + 1 + 1 + 1 + 3 * 2, 1 + 1 + 2 + 1 + 3 * 2] });
    expect(meter.append).toBe(writer(2, sum(meter.applies) + BILL + FILLS + FILLS_ANEW));

    // two items reversed, no replacement: each reversed item's todays_cost reads its history (Dp-13, counted)
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2), kg(SX.ghee, 2)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'x' }));
    expect({ handler: meter.handler, applies: meter.applies.map((a) => a.statements), append: meter.append }).toEqual({ handler: 3 + 2 * 2 + 1, applies: [1 + 1 + 1 + 1 + 3 * 2], append: writer(1, 10 + BILL + FILLS) });

    // two reversed, one of them replaced, plus a new item: affected = reversed ∪ replacement = 3
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2), kg(SX.ghee, 2)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'x', replacement: { lines: [kg(SX.beef, 1), { stock_item_id: SX.anday, unit_name: 'darjan', qty_num: 1 }] } }));
    expect({ handler: meter.handler, applies: meter.applies.map((a) => a.statements) }).toEqual({ handler: 4 + 2 * 3 + 1, applies: [1 + 1 + 1 + 1 + 3 * 2, 1 + 1 + 2 + 1 + 3 * 2] });
    expect(meter.calls).toBe(4);
  });
});

describe('[08d #14] ReverseInventoryEntry — who (S19 handler narrowing, before the day rule)', () => {
  it('[08d #14] someone else\'s entry: a store keeper → 403 not_own_entry; a manager (close-daily-sheet on a listed device) → accepted', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.manager, [kg(SX.beef, 2)]));
    const theirs = lastEventId('GoodsReceived');
    const r = await reverse(kit.storeKeeper, { event_id: theirs, note: 'not mine' });
    expect([r.status, r.error?.code, r.error?.details['reason']]).toEqual([403, 'PERMISSION_DENIED', 'not_own_entry']);
    expect(eventCount('InventoryEntryReversed')).toBe(0);
    ok(await receive(kit.storeKeeper, [kg(SX.ghee, 2)]));
    const m = ok(await reverse(kit.manager, { event_id: lastEventId('GoodsReceived'), note: 'store keeper typo' }));
    expect(m.events.map((e) => e.event_type)).toEqual(['InventoryEntryReversed']);
    expect(m.events[0]!.actor_id).toBe(kit.manager.staffId);
    // the manager may reverse the store keeper's entry; the store keeper his own
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 1)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'mine' }));
    expect(eventCount('InventoryEntryReversed')).toBe(2);
  });

  it('[08d #14] a store keeper reversing someone else\'s entry on a sheeted day → 403 not_own_entry (narrowing before the day rule, v0.4 n-2)', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.manager, [kg(SX.beef, 2)]));
    const theirs = lastEventId('GoodsReceived');
    const closed = await closeSheetDay(kit);
    appendSheet(kit.hub, closed);
    const r = await reverse(kit.storeKeeper, { event_id: theirs, note: 'x' });
    expect([r.status, r.error?.code, r.error?.details['reason']]).toEqual([403, 'PERMISSION_DENIED', 'not_own_entry']);
  });

  it('[08d #14] without reverse-inventory-entry (cashier) → 403 before any read (the handler never runs)', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const meter = meterReverse();
    const r = await reverse(kit.cashier, { event_id: lastEventId('GoodsReceived'), note: 'x' });
    expect([r.status, r.error?.code]).toEqual([403, 'PERMISSION_DENIED']);
    const unknown = await reverse(kit.cashier, { event_id: 'NO-SUCH-EVENT', note: 'x' });
    expect([unknown.status, unknown.error?.code]).toEqual([403, 'PERMISSION_DENIED']);
    expect(meter.calls).toBe(0);
  });
});

describe('[08d #14] ReverseInventoryEntry — day rule (S19, Dp-7)', () => {
  it('[08d #14] a day with a sheet → 409 has_sheet for the store keeper and the manager alike (Dp-7); an earlier day under a later sheet → 409 later_sheet', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const d1Receipt = lastEventId('GoodsReceived');
    const d1 = await nextSheetDay(kit);
    ok(await receive(kit.storeKeeper, [kg(SX.ghee, 2)]));
    const d2Receipt = lastEventId('GoodsReceived');
    const d2 = await closeSheetDay(kit);
    appendSheet(kit.hub, d2);
    for (const who of [kit.storeKeeper, kit.manager]) {
      const has = await reverse(who, { event_id: d2Receipt, note: 'x' });
      expect([has.status, has.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: d2.business_day_id, reason: 'has_sheet' } }]);
      const later = await reverse(who, { event_id: d1Receipt, note: 'x', replacement: { lines: [kg(SX.beef, 1)] } });
      expect([later.status, later.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: d1.closed.business_day_id, reason: 'later_sheet' } }]);
    }
    expect(eventCount('InventoryEntryReversed')).toBe(0);
  });

  it('[08d #14] the open day and a closed day without a sheet → accepted', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'today' }));
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 3)]));
    const receipt = lastEventId('GoodsReceived');
    await closeSheetDay(kit); // closed, the next day not opened: a reversal needs no open day
    const r = ok(await reverse(kit.storeKeeper, { event_id: receipt, note: 'closed day', replacement: { lines: [kg(SX.beef, 4)] } }));
    expect(r.events.map((e) => e.event_type)).toEqual(['InventoryEntryReversed', 'GoodsReceived']);
  });
});

describe('[08d #14] ReverseInventoryEntry — types, errors, retransmit', () => {
  it('[08d #14] waste reversed (no replacement): the line absent, on_hand back, todays_cost of the item; with a replacement: a new WasteRecorded on the original day, cost frozen without the reversed line', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.ghee, 2, { price_total_minor: '180000' })]));
    ok(await send(kit, kit.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: SX.ghee, unit_name: 'g', qty_num: 500, reason: 'spoiled' }));
    const w1 = lastEventId('WasteRecorded');
    expect(costRow(SX.ghee)!.on_hand_stock_units).toBe(1_500);
    const r = ok(await reverse(kit.storeKeeper, { event_id: w1, note: 'not spoiled' }));
    expect(r.events[0]!.payload).toMatchObject({ reversed_event_id: w1, reversed_event_type: 'WasteRecorded', business_day_id: kit.business_day_id });
    expect(movesOf(w1)).toMatchObject([{ reversed: 1 }]);
    expect(costRow(SX.ghee)).toMatchObject({ on_hand_stock_units: 2_000, avg_micro: '90000000' });
    expect(r.result).toEqual({ reversed_event_id: w1, items: [{ stock_item_id: SX.ghee, todays_cost: { unit_cost_micro: '90000000', source: 'mwa', display_per: { unit: 'kg', minor: '90000' } } }] });

    ok(await send(kit, kit.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: SX.ghee, unit_name: 'g', qty_num: 500, reason: 'spoiled' }));
    const w2 = lastEventId('WasteRecorded');
    const { closed } = await nextSheetDay(kit);
    const rep = ok(await reverse(kit.storeKeeper, { event_id: w2, note: '400 not 500', replacement: { stage: 'raw', stock_item_id: SX.ghee, unit_name: 'g', qty_num: 400, reason: 'spoiled' } }));
    const waste_id = (rep.result as { replacement_ref: { waste_id: string } }).replacement_ref.waste_id;
    expect(rep.events[1]).toMatchObject({ event_type: 'WasteRecorded', stream_id: `waste:${waste_id}` });
    expect(rep.events[1]!.payload).toEqual({
      waste_id,
      business_day_id: closed.business_day_id,
      business_date: closed.business_date,
      stage: 'raw',
      replaces_event_id: w2,
      stock_item_id: SX.ghee,
      stock_unit: 'g',
      unit_name: 'g',
      qty_num: 400,
      qty_den: 1,
      conv_num: 1,
      conv_den: 1,
      qty_stock_units: 400,
      reason: 'spoiled',
      unit_cost_micro: '90000000',
      unit_cost_source: 'mwa',
    });
    expect(movesOf(lastEventId('WasteRecorded'))).toMatchObject([{ qty_stock_units: 400, order_seq: movesOf(w2)[0]!.order_seq, business_day_id: closed.business_day_id }]);
    expect(costRow(SX.ghee)!.on_hand_stock_units).toBe(1_600);
  });

  it('[08d #14] transfer reversed with a replacement: StockTransferReceived on the original day, stock_unit from the snapshot (G-7), menu cost frozen', async () => {
    kit = await startSheetKit();
    ok(await send(kit, kit.storeKeeper, 'receive-transfer', 'ReceiveTransfer', { from_label: 'CK', lines: [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 2 }] }));
    const t1 = lastEventId('StockTransferReceived');
    const r = ok(await reverse(kit.storeKeeper, { event_id: t1, note: 'three packets', replacement: { from_label: 'CK', lines: [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 3 }] } }));
    const transfer_id = (r.result as { replacement_ref: { transfer_id: string } }).replacement_ref.transfer_id;
    expect(r.events[0]!.payload).toMatchObject({ reversed_event_type: 'StockTransferReceived' });
    expect(r.events[1]!.payload).toEqual({
      transfer_id,
      business_day_id: kit.business_day_id,
      business_date: kit.business_date,
      from_label: 'CK',
      replaces_event_id: t1,
      lines: [{ line_no: 1, stock_item_id: SX.packet, stock_unit: 'g', unit_name: 'pkt', qty_num: 3, qty_den: 1, conv_num: 1000, conv_den: 1, qty_stock_units: 3_000, unit_cost_micro: '150000000', unit_cost_source: 'menu' }],
    });
    expect(costRow(SX.packet)!.on_hand_stock_units).toBe(3_000);
    expect(r.result).toMatchObject({ items: [{ stock_item_id: SX.packet, todays_cost: { unit_cost_micro: '150000000', source: 'menu' } }] });
  });

  it('[08d #14] count / sheet / reversal / unknown ids → 404 INVENTORY_ENTRY_NOT_FOUND; a second reversal → 409 INVENTORY_ENTRY_REVERSED', async () => {
    kit = await startSheetKit();
    ok(await send(kit, kit.storeKeeper, 'record-count', 'RecordCount', { business_day_id: kit.business_day_id, entries: [{ stock_item_id: SX.beef, qty: { unit_name: 'kg', qty_num: 5 } }] }));
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const receipt = lastEventId('GoodsReceived');
    ok(await reverse(kit.storeKeeper, { event_id: receipt, note: 'x' }));
    const closed = await closeSheetDay(kit);
    appendSheet(kit.hub, closed);
    for (const id of [lastEventId('CountRecorded'), lastEventId('DailySheetClosed'), lastEventId('InventoryEntryReversed'), lastEventId('BusinessDayOpened'), 'NO-SUCH-EVENT']) {
      const r = await reverse(kit.manager, { event_id: id, note: 'x' });
      expect([r.status, r.error], id).toEqual([404, { code: 'INVENTORY_ENTRY_NOT_FOUND', details: { event_id: id } }]);
    }
    // reversed already: 409 before the narrowing and the day rule (§3.2: the lookup first)
    const again = await reverse(kit.storeKeeper, { event_id: receipt, note: 'x' });
    expect([again.status, again.error]).toEqual([409, { code: 'INVENTORY_ENTRY_REVERSED', details: { event_id: receipt } }]);
    expect(eventCount('InventoryEntryReversed')).toBe(1);
  });

  it('[08d #14] replacement of the wrong shape for the reversed type → 400; nothing appended', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const receipt = lastEventId('GoodsReceived');
    const asWaste = await reverse(kit.storeKeeper, { event_id: receipt, note: 'x', replacement: { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 1, reason: 'spoiled' } });
    expect([asWaste.status, asWaste.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const asTransfer = await reverse(kit.storeKeeper, { event_id: receipt, note: 'x', replacement: { from_label: 'CK', lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1 }] } });
    expect([asTransfer.status, asTransfer.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    ok(await send(kit, kit.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 1, reason: 'spoiled' }));
    const asGoods = await reverse(kit.storeKeeper, { event_id: lastEventId('WasteRecorded'), note: 'x', replacement: { lines: [kg(SX.beef, 1)] } });
    expect([asGoods.status, asGoods.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const noNote = await reverse(kit.storeKeeper, { event_id: receipt, note: '' });
    expect([noNote.status, noNote.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(eventCount('InventoryEntryReversed')).toBe(0);
  });

  it('[08d #14] replacement checks (S2–S4) and the guard against the fold WITHOUT the reversed lines (v0.4 n-6); not configured → 409', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 20)]));
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 18_500, { confirm_large: true })]));
    const typo = lastEventId('GoodsReceived');
    // max_seen without the typo is 20 000: 150 kg > 5 × 20 kg
    const big = await reverse(kit.storeKeeper, { event_id: typo, note: 'x', replacement: { lines: [kg(SX.beef, 150)] } });
    expect([big.status, big.error]).toEqual([422, { code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.beef, qty_stock_units: 150_000, max_seen: 20_000 } }]);
    // ⚠️ 08 v1.4.6 E3-2: an unticked ingredient is taken; a prepared item is not
    const cooked = await reverse(kit.storeKeeper, { event_id: typo, note: 'x', replacement: { lines: [{ stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 1 }] } });
    expect(cooked.error).toEqual({ code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.payeCooked, reason: 'not_a_item' } });
    const pcs = await reverse(kit.storeKeeper, { event_id: typo, note: 'x', replacement: { lines: [{ stock_item_id: SX.paye, unit_name: 'pcs', qty_num: 2, piece_count: 2 }] } });
    expect(pcs.error).toMatchObject({ code: 'CONFIG_REFERENCE_INVALID', details: { reason: 'weigh_required' } });
    const pieces = await reverse(kit.storeKeeper, { event_id: typo, note: 'x', replacement: { lines: [kg(SX.paye, 2)] } });
    expect([pieces.status, pieces.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const unknown = await reverse(kit.storeKeeper, { event_id: typo, note: 'x', replacement: { lines: [kg('NOPE', 1)] } });
    expect(unknown.error).toEqual({ code: 'STOCK_ITEM_NOT_FOUND', details: { stock_item_id: 'NOPE' } });
    noInventoryKey();
    expect((await reverse(kit.storeKeeper, { event_id: typo, note: 'x' })).error?.code).toBe('INVENTORY_NOT_CONFIGURED');
    expect(eventCount('InventoryEntryReversed')).toBe(0);
  });

  it('[08d #14] the guard passes with confirm_large; an item seen only in the reversed lines has no guard', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 20)]));
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 18_500, { confirm_large: true })]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'x', replacement: { lines: [kg(SX.beef, 150, { confirm_large: true })] } }));
    expect(costRow(SX.beef)!.max_seen).toBe(150_000);
    ok(await receive(kit.storeKeeper, [kg(SX.ghee, 18_500)]));
    ok(await reverse(kit.storeKeeper, { event_id: lastEventId('GoodsReceived'), note: 'x', replacement: { lines: [kg(SX.ghee, 500)] } }));
    expect(costRow(SX.ghee)!.max_seen).toBe(500_000);
  });

  it('[08d #14] retransmit → the stored result, one reversal, one replacement', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const payload = { event_id: lastEventId('GoodsReceived'), note: 'x', replacement: { lines: [kg(SX.beef, 3)] } };
    const first = ok(await reverse(kit.storeKeeper, payload, 'rev-same'));
    const again = ok(await reverse(kit.storeKeeper, payload, 'rev-same'));
    expect(again.result).toEqual(first.result);
    expect(eventCount('InventoryEntryReversed')).toBe(1);
    expect(eventCount('GoodsReceived')).toBe(2);
  });

  it('[08d #14] retransmit changing only the replacement\'s free text (supplier) replays the stored result, one event each (G-13, 00 H-4: replacement.supplier_name_freetext / from_label / note are never hashed)', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const event_id = lastEventId('GoodsReceived');
    const first = ok(await reverse(kit.storeKeeper, { event_id, note: 'x', replacement: { supplier_name_freetext: 'Ali meat shop', lines: [kg(SX.beef, 3)] } }, 'rev-text'));
    const again = ok(await reverse(kit.storeKeeper, { event_id, note: 'y', replacement: { supplier_name_freetext: 'Ali Meat Shop (typo fixed)', lines: [kg(SX.beef, 3)] } }, 'rev-text'));
    expect(again.result).toEqual(first.result);
    expect(eventCount('InventoryEntryReversed')).toBe(1);
    expect(eventCount('GoodsReceived')).toBe(2);
    // the replacement's quantity stays in the hash: a changed line is another command
    const changed = await reverse(kit.storeKeeper, { event_id, note: 'x', replacement: { supplier_name_freetext: 'Ali meat shop', lines: [kg(SX.beef, 4)] } }, 'rev-text');
    expect([changed.status, changed.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(eventCount('GoodsReceived')).toBe(2);
  });

  it('[08d #14] one item on two replacement lines → 400 (§3.3 one line per item per command); nothing appended', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.beef, 2)]));
    const receipt = lastEventId('GoodsReceived');
    const goods = await reverse(kit.storeKeeper, { event_id: receipt, note: 'x', replacement: { lines: [kg(SX.beef, 1), kg(SX.beef, 2)] } });
    expect([goods.status, goods.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    ok(await send(kit, kit.storeKeeper, 'receive-transfer', 'ReceiveTransfer', { from_label: 'CK', lines: [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 2 }] }));
    const pkt = { stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 1 };
    const transfer = await reverse(kit.storeKeeper, { event_id: lastEventId('StockTransferReceived'), note: 'x', replacement: { from_label: 'CK', lines: [pkt, pkt] } });
    expect([transfer.status, transfer.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(eventCount('InventoryEntryReversed')).toBe(0);
    expect(movesOf(receipt)).toMatchObject([{ reversed: 0 }]);
  });

  it('[08d #14] a replacement after the item\'s unit changed (G-7, G-10): the line carries the new stock_unit; the guard reads no history in the old unit; the fold is the new unit\'s run alone; the result = the stored row', async () => {
    kit = await startSheetKit();
    ok(await receive(kit.storeKeeper, [kg(SX.ghee, 2, { price_total_minor: '180000' })]));
    ok(await receive(kit.storeKeeper, [kg(SX.ghee, 3, { price_total_minor: '270000' })]));
    const receipt = lastEventId('GoodsReceived');
    expect(costRow(SX.ghee)).toMatchObject({ stock_unit: 'g', on_hand_stock_units: 5_000, max_seen: 3_000 });
    // the owner unticks, changes GHEE's stock unit to ml and reticks (G-9); the hub applies the new snapshot
    const inv = sheetInventory() as { items: Array<{ stock_item_id: string; stock_unit: string }> };
    useInventory({ ...inv, items: inv.items.map((i) => (i.stock_item_id === SX.ghee ? { ...i, stock_unit: 'ml' } : i)) });
    // 50 000 ml > 5 × 3 000: no guard, the g history is not the item's history in ml (G-10)
    const r = ok(await reverse(kit.storeKeeper, { event_id: receipt, note: 'measured in ml', replacement: { lines: [{ stock_item_id: SX.ghee, unit_name: 'ml', qty_num: 50_000, price_total_minor: '4500000', from_line_no: 1 }] } }));
    expect(r.events).toHaveLength(2);
    expect((r.events[1]!.payload['lines'] as unknown[])[0]).toMatchObject({ stock_item_id: SX.ghee, stock_unit: 'ml', qty_stock_units: 50_000 });
    const replacement = movesOf(lastEventId('GoodsReceived'));
    expect(replacement).toHaveLength(1);
    expect(replacement[0]!.order_seq).toBe(movesOf(receipt)[0]!.order_seq);
    // the ml line is the newest seq → the fold's run is ml alone (never mixed with the 2 kg in g): 4 500 000 × 10⁶ / 50 000
    const row = costRow(SX.ghee)!;
    expect(row).toMatchObject({ stock_unit: 'ml', on_hand_stock_units: 50_000, max_seen: 50_000, avg_micro: '90000000' });
    expect(r.result).toEqual({
      reversed_event_id: receipt,
      replacement_ref: { grn_id: (r.result as { replacement_ref: { grn_id: string } }).replacement_ref.grn_id },
      items: [{ stock_item_id: SX.ghee, todays_cost: { unit_cost_micro: row.avg_micro, source: 'mwa', display_per: { unit: 'l', minor: '90000' } } }],
    });
  });
});
