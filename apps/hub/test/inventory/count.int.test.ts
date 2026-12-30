// 08 v1.4 Part D §6.4 RecordCount, S9, S14, S19, v0.4 N-2, §10.2 tests 12 and 13, with the v1.0.1 patch (Dp-7: a sheeted
// day refuses every count — no manager recount, no `out_of_date` in the pilot; Dp-10: an unknown day → `404
// BUSINESS_DAY_NOT_FOUND`; Dp-12: the screen always sends the day; Dp-13: the `superseded` read is counted). Owner
// rulings: G-7 (the event carries the item's stock_unit from the snapshot), G-5 (a cooked count upserts the cooked item's
// cost row like a raw one), G-6 (raw vs cooked from the day's frozen set). D§11 step 9; 08d plan h4. Receipts and sheets
// are seeded with appendFixtureEvent (the moves' commands are h3's).
import { CountRecordedPayload, type BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, STAFF, type Reply, type Who } from '../billing/fixtures';
import { openDay } from '../voids/fixtures';
import { KIT_STOCK } from './fixtures/bills';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, seedDirectory } from '../helpers/test-hub';
import { registerFiscalAdapter } from '../../src/billing/fiscal/port';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { signIn } from '../billing/fixtures';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { useInventory } from './fixtures/peak-day';
import {
  appendFixtureEvent,
  appendSheet,
  closeSheetDay,
  currentBusinessDayId,
  nextSheetDay,
  SHEET_A_ITEMS,
  sheetInventory,
  sheetDirectory,
  sheetMenu,
  STORE,
  startSheetKit,
  SX,
  type SheetKit,
} from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const A_SORTED = [...SHEET_A_ITEMS].sort(byCodePoint);
/** ⚠️ 08 v1.4.6 E3-3: what the kit's one linked prepared item touches. */
const PAYE_REACH = [{ stock_item_id: SX.payeCooked, usage: [SX.ghee, SX.paye], partial: [] }];

type Qty = { unit_name: string; qty_num: number; qty_den?: number };
type Entry = { stock_item_id: string; qty: Qty | null; is_estimated?: boolean; confirm_large?: boolean };

const qty = (unit_name: string, qty_num: number, qty_den?: number): Qty => (qty_den === undefined ? { unit_name, qty_num } : { unit_name, qty_num, qty_den });

/** RecordCount as the screen sends it (Dp-12: with the day) unless `business_day_id: undefined` is asked. */
function count(who: Who, entries: Entry[], o: { business_day_id?: string | undefined; command_id?: string } = {}): Promise<Reply> {
  const day = 'business_day_id' in o ? o.business_day_id : kit!.business_day_id;
  const payload: Record<string, unknown> = day === undefined ? { entries } : { business_day_id: day, entries };
  return post(kit!.hub, who, 'record-count', 'RecordCount', payload, o.command_id);
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

/** A priced GoodsReceived of one g item on a day, through the real writer (h3's command is not here). */
function receive(day: { business_day_id: string; business_date: string }, stock_item_id: string, grams: number, n: number): void {
  appendFixtureEvent(kit!.hub, {
    event_type: 'GoodsReceived',
    stream_id: `grn:G${n}`,
    payload: {
      grn_id: `G${n}`,
      business_day_id: day.business_day_id,
      business_date: day.business_date,
      mode: 'quick_receive',
      lines: [{ line_no: 1, stock_item_id, stock_unit: 'g', unit_name: 'g', qty_num: grams, qty_den: 1, conv_num: 1, conv_den: 1, qty_stock_units: grams, price_total_minor: String(grams * 160) }],
    },
  });
}

const today = () => ({ business_day_id: kit!.business_day_id, business_date: kit!.business_date });

function countEvents(): Array<{ event_id: string; stream_id: string; actor_id: string | null; payload: CountRecordedPayload }> {
  return (
    db()
      .prepare(`SELECT event_id, stream_id, actor_id, payload FROM events WHERE event_type = 'CountRecorded' ORDER BY seq`)
      .all() as Array<{ event_id: string; stream_id: string; actor_id: string | null; payload: string }>
  ).map((r) => ({ ...r, payload: CountRecordedPayload.parse(JSON.parse(r.payload)) }));
}

function countRow(business_day_id: string, stock_item_id: string): Record<string, unknown> | undefined {
  return db()
    .prepare('SELECT qty_stock_units, is_estimated, counted_by, event_id FROM inventory_counts WHERE business_day_id = ? AND stock_item_id = ?')
    .get(business_day_id, stock_item_id) as Record<string, unknown> | undefined;
}

function costRow(stock_item_id: string): { on_hand_stock_units: number; max_seen: number | null; stock_unit: string | null } | undefined {
  return db().prepare('SELECT on_hand_stock_units, max_seen, stock_unit FROM inventory_item_cost WHERE stock_item_id = ?').get(stock_item_id) as
    | { on_hand_stock_units: number; max_seen: number | null; stock_unit: string | null }
    | undefined;
}

function daySet(business_day_id: string): { a_item_ids: string[]; cooked_item_ids: string[] } | undefined {
  const row = db().prepare('SELECT a_item_ids, cooked_item_ids FROM inventory_day_sets WHERE business_day_id = ?').get(business_day_id) as
    | { a_item_ids: string; cooked_item_ids: string }
    | undefined;
  return row === undefined ? undefined : { a_item_ids: JSON.parse(row.a_item_ids) as string[], cooked_item_ids: JSON.parse(row.cooked_item_ids) as string[] };
}

/** The kit's inventory key with BIRYANI ticked ("Count daily"): a tracked cooked item (its recipe uses GHEE). */
function tickBiryani(): void {
  const inv = sheetInventory() as { items: Array<{ stock_item_id: string; is_a_item: boolean }> };
  useInventory({ ...inv, items: inv.items.map((i) => (i.stock_item_id === SX.biryani ? { ...i, is_a_item: true } : i)) });
}

/**
 * The hub db spy meter (helpers/statement-counter) on RecordCount: `handler` = the handler's own statements; `append` =
 * the pipeline's `tx.append` of the handler's drafts (event rows + every projection fold + checkpoints), metered apart
 * (fixtures/meters' meterCommand only sees an append made inside `handle`; this command returns its drafts).
 */
function meterRecordCount(): { handler: number; append: number; handlerSql: string[] } {
  const def = commandRegistry(kit!.hub.app).byPath('record-count') as CommandDef;
  const counter = statementCounter(db());
  // the SQL of every statement run while the handler runs, in order (layered over the counter's wrap)
  const log: string[] = [];
  let logging = false;
  const dbx = db();
  const prepare = dbx.prepare.bind(dbx);
  dbx.prepare = ((sql: string) => {
    const st = prepare(sql);
    const logged =
      <A extends unknown[], R>(original: (...args: A) => R) =>
      (...args: A): R => {
        if (logging) log.push(sql.replace(/\s+/g, ' ').trim());
        return original(...args);
      };
    st.get = logged(st.get.bind(st));
    st.all = logged(st.all.bind(st));
    st.run = logged(st.run.bind(st));
    return st;
  }) as typeof dbx.prepare;
  const last = { handler: -1, append: -1, handlerSql: [] as string[] };
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    log.length = 0;
    logging = true;
    let handled: ReturnType<typeof original>;
    try {
      handled = original.call(def, ctx, payload, cmd);
    } finally {
      logging = false;
    }
    last.handler = counter.count;
    last.handlerSql = [...log];
    const tx = ctx.tx;
    const real = tx.append.bind(tx);
    tx.append = (drafts) => {
      const before = counter.count;
      try {
        return real(drafts);
      } finally {
        last.append = counter.count - before;
      }
    };
    return handled;
  };
  return last;
}

const countEventCount = () => db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'CountRecorded'`).pluck().get() as number;

// ================================================================================================ test 12

describe('[08d #12] RecordCount', () => {
  it('[08d #12] null vs 0: a null entry is "not counted", an explicit 0 is zero; one CountRecorded per entry on sheet:<day> with the snapshot stock_unit (G-7); the result', async () => {
    kit = await startSheetKit();
    const r = ok(
      await count(kit.storeKeeper, [
        { stock_item_id: SX.beef, qty: qty('g', 0) },
        { stock_item_id: SX.paye, qty: null },
        { stock_item_id: SX.anday, qty: qty('darjan', 3, 2), is_estimated: true }, // 1.5 darjan = 18 pieces (S3)
      ]),
    );
    expect(r.result).toEqual({
      business_day_id: kit.business_day_id,
      counts: [
        { stock_item_id: SX.beef, qty_stock_units: 0, superseded: false },
        { stock_item_id: SX.paye, qty_stock_units: null, superseded: false },
        { stock_item_id: SX.anday, qty_stock_units: 18, superseded: false },
      ],
    });
    const events = countEvents();
    expect(events).toHaveLength(3);
    for (const e of events) {
      expect(e.stream_id).toBe(`sheet:${kit.business_day_id}`);
      expect(e.actor_id).toBe(kit.storeKeeper.staffId);
    }
    expect(events.map((e) => e.payload)).toEqual([
      {
        business_day_id: kit.business_day_id,
        business_date: kit.business_date,
        stock_item_id: SX.beef,
        stock_unit: 'g',
        kind: 'closing',
        entered: { unit_name: 'g', qty_num: 0, qty_den: 1, conv_num: 1, conv_den: 1 },
        qty_stock_units: 0,
        is_estimated: false,
        required_set: { a_item_ids: A_SORTED, cooked_item_ids: [SX.payeCooked], cooked_reach: PAYE_REACH },
      },
      {
        business_day_id: kit.business_day_id,
        business_date: kit.business_date,
        stock_item_id: SX.paye,
        stock_unit: 'g',
        kind: 'closing',
        entered: null,
        qty_stock_units: null,
        is_estimated: false,
      },
      {
        business_day_id: kit.business_day_id,
        business_date: kit.business_date,
        stock_item_id: SX.anday,
        stock_unit: 'piece',
        kind: 'closing',
        entered: { unit_name: 'darjan', qty_num: 3, qty_den: 2, conv_num: 12, conv_den: 1 },
        qty_stock_units: 18,
        is_estimated: true,
      },
    ]);
    expect(countRow(kit.business_day_id, SX.beef)).toMatchObject({ qty_stock_units: 0, is_estimated: 0, counted_by: kit.storeKeeper.staffId });
    expect(countRow(kit.business_day_id, SX.paye)).toMatchObject({ qty_stock_units: null });
    expect(countRow(kit.business_day_id, SX.anday)).toMatchObject({ qty_stock_units: 18, is_estimated: 1 });
  });

  it('[08d #12] a recount supersedes (S9): `superseded: true`, inventory_counts holds the later count, the history both; another day is not a recount', async () => {
    kit = await startSheetKit();
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 5) }]));
    const r = ok(
      await count(kit.manager, [
        { stock_item_id: SX.beef, qty: qty('kg', 4) },
        { stock_item_id: SX.ghee, qty: qty('kg', 1) },
      ]),
    );
    expect(r.result).toEqual({
      business_day_id: kit.business_day_id,
      counts: [
        { stock_item_id: SX.beef, qty_stock_units: 4_000, superseded: true },
        { stock_item_id: SX.ghee, qty_stock_units: 1_000, superseded: false },
      ],
    });
    const later = countEvents()[1]!;
    expect(countRow(kit.business_day_id, SX.beef)).toEqual({ qty_stock_units: 4_000, is_estimated: 0, counted_by: STAFF.manager, event_id: later.event_id });
    expect(db().prepare('SELECT COUNT(*) FROM inventory_count_history WHERE stock_item_id = ?').pluck().get(SX.beef)).toBe(2);
    // a null recount also supersedes (it replaces the row: "not counted")
    const n = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: null }]));
    expect(n.result).toMatchObject({ counts: [{ stock_item_id: SX.beef, qty_stock_units: null, superseded: true }] });
    expect(countRow(kit.business_day_id, SX.beef)).toMatchObject({ qty_stock_units: null });
    // the next business day: the first count of beef there is not a recount
    await nextSheetDay(kit);
    const d2 = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 3) }]));
    expect(d2.result).toMatchObject({ business_day_id: kit.business_day_id, counts: [{ stock_item_id: SX.beef, superseded: false }] });
  });

  it('[08d #12] raw A-item and cooked counts: PAYE-COOKED 14 pieces, BIRYANI 3 plates once ticked — each in its own stock unit, the cooked cost row upserted (G-5)', async () => {
    kit = await startSheetKit();
    const r = ok(
      await count(kit.storeKeeper, [
        { stock_item_id: SX.payeCooked, qty: qty('piece', 14) },
        { stock_item_id: SX.paye, qty: qty('kg', 1) },
      ]),
    );
    expect(r.result).toMatchObject({ counts: [{ stock_item_id: SX.payeCooked, qty_stock_units: 14 }, { stock_item_id: SX.paye, qty_stock_units: 1_000 }] });
    const [cooked, raw] = countEvents();
    expect(cooked!.payload).toMatchObject({ stock_item_id: SX.payeCooked, stock_unit: 'piece', qty_stock_units: 14 });
    expect(raw!.payload).toMatchObject({ stock_item_id: SX.paye, stock_unit: 'g', qty_stock_units: 1_000 });
    // G-5: the cooked count raises the cooked item's own max_seen (the cooked guard's base)
    expect(costRow(SX.payeCooked)).toMatchObject({ max_seen: 14, stock_unit: 'piece' });
    // biryani in plates (stock unit piece) once the owner ticks it: a tracked cooked item; before that, refused
    const before = await count(kit.storeKeeper, [{ stock_item_id: SX.biryani, qty: qty('piece', 3) }]);
    expect(before.status).toBe(422);
    expect(before.error).toEqual({ code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.biryani, reason: 'not_cooked_item' } });
    tickBiryani();
    const plates = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.biryani, qty: qty('piece', 3) }]));
    expect(plates.result).toMatchObject({ counts: [{ stock_item_id: SX.biryani, qty_stock_units: 3 }] });
    expect(countEvents()[2]!.payload).toMatchObject({ stock_item_id: SX.biryani, stock_unit: 'piece', qty_stock_units: 3 });
    expect(costRow(SX.biryani)).toMatchObject({ max_seen: 3, stock_unit: 'piece' });
  });

  it('[08d #12] a closing raw count re-anchors on_hand (S7): receipts before the count are replaced by it, later ones add; a null count never anchors', async () => {
    kit = await startSheetKit();
    receive(today(), SX.beef, 20_000, 1);
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(20_000);
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 12) }]));
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(12_000);
    receive(today(), SX.beef, 3_000, 2);
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(15_000);
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: null }]));
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(15_000);
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 11) }]));
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(11_000);
  });

  it('[08d #12] the day set is frozen into the day\'s first CountRecorded (v0.4 N-2): later counts carry none; an item ticked later is accepted but not added; the next day freezes its own set', async () => {
    kit = await startSheetKit();
    ok(
      await count(kit.storeKeeper, [
        { stock_item_id: SX.ghee, qty: qty('g', 500) },
        { stock_item_id: SX.beef, qty: qty('g', 700) },
      ]),
    );
    const frozen = { a_item_ids: A_SORTED, cooked_item_ids: [SX.payeCooked] };
    expect(countEventCount()).toBe(2);
    const [first, second] = countEvents();
    expect(first!.payload.required_set).toEqual({ ...frozen, cooked_reach: PAYE_REACH });
    expect(second!.payload.required_set).toBeUndefined();
    expect(daySet(kit.business_day_id)).toEqual(frozen);
    tickBiryani();
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.biryani, qty: qty('piece', 2) }]));
    expect(countEvents()[2]!.payload.required_set).toBeUndefined();
    expect(daySet(kit.business_day_id)).toEqual(frozen);
    // the next day (openNextSheetDay applies the kit key again: biryani unticked) — tick it, then the first count
    await nextSheetDay(kit);
    tickBiryani();
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 100) }]));
    const next = { a_item_ids: A_SORTED, cooked_item_ids: [SX.biryani, SX.payeCooked] };
    expect(countEvents()[3]!.payload.required_set).toEqual({ ...next, cooked_reach: [{ stock_item_id: SX.biryani, usage: [SX.ghee], partial: [] }, ...PAYE_REACH] });
    expect(daySet(kit.business_day_id)).toEqual(next);
  });

  it('[08d #12] count guard (S19): above 5 × max_seen needs confirm_large (raw against receipts and counts, cooked against its largest count); a null entry is never guarded', async () => {
    kit = await startSheetKit();
    receive(today(), SX.beef, 20_000, 1);
    const big = await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 185_000) }]);
    expect(big.status).toBe(422);
    expect(big.error).toEqual({ code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.beef, qty_stock_units: 185_000, max_seen: 20_000 } });
    expect(countEventCount()).toBe(0);
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 185_000), confirm_large: true }]));
    expect(countEvents()[0]!.payload).toMatchObject({ qty_stock_units: 185_000, confirm_large: true });
    // cooked: against PAYE-COOKED's largest count (14): 70 = 5 × 14 passes, 71 does not
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.payeCooked, qty: qty('piece', 14) }]));
    const over = await count(kit.storeKeeper, [{ stock_item_id: SX.payeCooked, qty: qty('piece', 71) }]);
    expect(over.error).toEqual({ code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.payeCooked, qty_stock_units: 71, max_seen: 14 } });
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.payeCooked, qty: qty('piece', 70) }]));
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.payeCooked, qty: null }]));
  });

  it('[08d #12] each error: not configured, not found, not tracked, not convertible, above 10⁹, payload 400s, no permission, unknown day 404, has_sheet (store keeper), later_sheet — nothing appended', async () => {
    kit = await startSheetKit();
    const k = kit;
    const expectError = async (r: Promise<Reply>, status: number, code: string, details?: Record<string, unknown>) => {
      const reply = await r;
      expect(reply.status, JSON.stringify(reply.error)).toBe(status);
      expect(reply.error?.code).toBe(code);
      if (details !== undefined) expect(reply.error?.details).toEqual(details);
    };
    const beef = (q: Qty | null): Entry[] => [{ stock_item_id: SX.beef, qty: q }];
    // S2: not configured (no key; buildCostInputs returns no items)
    useInventory(null);
    await expectError(count(k.storeKeeper, beef(qty('g', 1))), 409, 'INVENTORY_NOT_CONFIGURED');
    useInventory({ items: [], units: [], prices: [], yields: [], recipes: [] });
    await expectError(count(k.storeKeeper, beef(qty('g', 1))), 409, 'INVENTORY_NOT_CONFIGURED');
    useInventory(sheetInventory());
    // S2 per entry
    await expectError(count(k.storeKeeper, [{ stock_item_id: 'NOPE', qty: qty('g', 1) }]), 404, 'STOCK_ITEM_NOT_FOUND', { stock_item_id: 'NOPE' });
    await expectError(count(k.storeKeeper, [{ stock_item_id: SX.rice, qty: qty('g', 1) }]), 422, 'INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: SX.rice, reason: 'not_a_item' });
    await expectError(count(k.storeKeeper, [{ stock_item_id: SX.biryani, qty: qty('piece', 1) }]), 422, 'INVENTORY_ITEM_NOT_TRACKED', {
      stock_item_id: SX.biryani,
      reason: 'not_cooked_item',
    });
    // S3: the unit does not resolve for the item (beef in pieces); the second entry's field path
    await expectError(
      count(k.storeKeeper, [
        { stock_item_id: SX.ghee, qty: qty('g', 1) },
        { stock_item_id: SX.beef, qty: qty('piece', 1) },
      ]),
      422,
      'CONFIG_REFERENCE_INVALID',
      { field: 'entries.1.qty.unit_name', reason: 'not_convertible' },
    );
    // §3.3: qty_stock_units ≤ 10⁹ (10⁷ kg = 10¹⁰ g)
    await expectError(count(k.storeKeeper, beef(qty('kg', 10_000_000))), 400, 'VALIDATION_FAILED');
    // payload (Zod): one entry per item, 1 … 20 entries, qty_num 0 … 10⁹, qty_den 1 … 10⁶
    await expectError(count(k.storeKeeper, [...beef(qty('g', 1)), ...beef(qty('g', 2))]), 400, 'VALIDATION_FAILED');
    await expectError(count(k.storeKeeper, []), 400, 'VALIDATION_FAILED');
    await expectError(count(k.storeKeeper, Array.from({ length: 21 }, (_, i) => ({ stock_item_id: `X${i}`, qty: null }))), 400, 'VALIDATION_FAILED');
    await expectError(count(k.storeKeeper, beef(qty('g', -1))), 400, 'VALIDATION_FAILED');
    await expectError(count(k.storeKeeper, beef(qty('g', 1, 0))), 400, 'VALIDATION_FAILED');
    // the static permission: the cashier holds no count-inventory
    await expectError(count(k.cashier, beef(qty('g', 1))), 403, 'PERMISSION_DENIED');
    // S14 / Dp-10: an unknown day
    await expectError(count(k.storeKeeper, beef(qty('g', 1)), { business_day_id: 'NO-SUCH-DAY' }), 404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: 'NO-SUCH-DAY' });
    // S14 / Dp-7: D−1 sheeted → its counts refused (has_sheet); D−2 refused (later_sheet)
    const { closed: dMinus2 } = await nextSheetDay(k);
    const { closed: dMinus1 } = await nextSheetDay(k);
    appendSheet(k.hub, dMinus1);
    await expectError(count(k.storeKeeper, beef(qty('g', 1)), { business_day_id: dMinus1.business_day_id }), 409, 'INVENTORY_DAY_NOT_ALLOWED', {
      business_day_id: dMinus1.business_day_id,
      reason: 'has_sheet',
    });
    await expectError(count(k.storeKeeper, beef(qty('g', 1)), { business_day_id: dMinus2.business_day_id }), 409, 'INVENTORY_DAY_NOT_ALLOWED', {
      business_day_id: dMinus2.business_day_id,
      reason: 'later_sheet',
    });
    expect(countEventCount()).toBe(0);
    // the open day still counts
    ok(await count(k.storeKeeper, beef(qty('g', 1))));
  });

  it('[08d #12] retransmit: the same command_id returns the stored result, one event', async () => {
    kit = await startSheetKit();
    const entries: Entry[] = [{ stock_item_id: SX.beef, qty: qty('kg', 2) }];
    const a = ok(await count(kit.storeKeeper, entries, { business_day_id: kit.business_day_id, command_id: 'h4-count-1' }));
    const b = ok(await count(kit.storeKeeper, entries, { business_day_id: kit.business_day_id, command_id: 'h4-count-1' }));
    expect(b.result).toEqual(a.result);
    expect(a.result).toEqual({ business_day_id: kit.business_day_id, counts: [{ stock_item_id: SX.beef, qty_stock_units: 2_000, superseded: false }] });
    expect(countEventCount()).toBe(1);
  });

  it('[08d #12] an admin session is refused (sessionKind device): /admin/commands/record-count → 404 ROUTE_NOT_FOUND, nothing appended', async () => {
    kit = await startSheetKit();
    const admin = openSession(kit.hub, { kind: 'admin', staffId: 'S_OWNER', deviceId: kit.owner.deviceId });
    const res = await kit.hub.app.inject({
      method: 'POST',
      url: '/admin/commands/record-count',
      headers: { authorization: `Bearer ${kit.owner.token}`, 'x-admin-session': admin.token },
      payload: {
        command_id: 'h4-admin-1',
        tenant_id: 'tenant-a',
        branch_id: 'branch-1',
        command_type: 'RecordCount',
        payload: { business_day_id: kit.business_day_id, entries: [{ stock_item_id: SX.beef, qty: qty('g', 1) }] },
        occurred_at: kit.hub.clock.branchNow(),
        actor_id: 'S_OWNER',
        device_id: kit.owner.deviceId,
      },
    });
    expect(res.statusCode).toBe(404);
    expect((res.json() as { error: { code: string } }).error.code).toBe('ROUTE_NOT_FOUND');
    expect(countEventCount()).toBe(0);
  });

  it('[08d #12] atomic: a command refused on its last entry appends nothing for its earlier valid entries', async () => {
    kit = await startSheetKit();
    receive(today(), SX.beef, 20_000, 1);
    const r = await count(kit.storeKeeper, [
      { stock_item_id: SX.ghee, qty: qty('g', 500) },
      { stock_item_id: SX.payeCooked, qty: qty('piece', 4) },
      { stock_item_id: SX.beef, qty: qty('g', 185_000) }, // > 5 × 20 000 without confirm_large
    ]);
    expect(r.status).toBe(422);
    expect(r.error?.code).toBe('INVENTORY_LARGE_QUANTITY');
    expect(countEventCount()).toBe(0);
    expect(db().prepare('SELECT COUNT(*) FROM inventory_counts').pluck().get()).toBe(0);
    expect(daySet(kit.business_day_id)).toBeUndefined();
  });

  it('[08d #12] statements (meter): handler 5 fixed (day row, later sheets, cost rows, day set, superseded); the append = 1 seq read + N event rows + the inventory fold (h1: 4 per count, +1 day-set insert on the day\'s first) + 1 checkpoint UPDATE per projection', async () => {
    kit = await startSheetKit();
    const meter = meterRecordCount();
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 2) }]));
    const first = { handler: meter.handler, append: meter.append };
    const firstSql = [...meter.handlerSql];
    ok(
      await count(kit.storeKeeper, [
        { stock_item_id: SX.beef, qty: qty('kg', 1) },
        { stock_item_id: SX.payeCooked, qty: qty('piece', 4) },
        { stock_item_id: SX.ghee, qty: null },
      ]),
    );
    const three = { handler: meter.handler, append: meter.append };
    // the handler's statements in order, by shape: day row (Dp-11), later sheets, cost rows (IN), day set, superseded
    const shape = [/^WITH d AS \(.*FROM events o .*BusinessDayOpened.*LEFT JOIN daily_sheets s/, /^SELECT 1 FROM daily_sheets WHERE day_seq > \?/, /^SELECT stock_item_id, avg_micro, max_seen, stock_unit FROM inventory_item_cost WHERE stock_item_id IN/, /^SELECT 1 FROM inventory_day_sets WHERE business_day_id = \?/, /^SELECT stock_item_id FROM inventory_counts WHERE business_day_id = \? AND stock_item_id IN/];
    for (const sql of [firstSql, meter.handlerSql]) {
      expect(sql).toHaveLength(shape.length);
      sql.forEach((q, i) => expect(q).toMatch(shape[i]!));
    }
    // the writer's per-append part (append-events.ts: 1 MAX(seq) read; registry.ts: 1 checkpoint UPDATE per projection)
    const checkpoints = db().prepare('SELECT COUNT(*) FROM projection_checkpoints').pluck().get() as number;
    // [08d sync] 22 since 08c's final sync: + the `table_ordering` projection (02a v1.1.25 DN-78), one more checkpoint UPDATE per append (AD-40)
    // ⚠️ 13 v1.1 §5: + 1, the `customers` checkpoint UPDATE (00 M48, one per registered projection per append)
    expect(checkpoints).toBe(26); // ⚠️ 15 v0.3 §5: + 1, the `purchase` checkpoint UPDATE; ⚠️ 14 v0.3 §5: + 1, `suppliers`; ⚠️ 12 v1.3 §5: + 1, the `delivery` checkpoint UPDATE (00 M48, one per registered projection per append);
    const writer = (events: number) => 1 + events + checkpoints;
    const fold = { first: 5 + 1 + 1, three: 3 * 4 }; // ⚠️ 08 v1.4.6 E3-14: + the UPDATE and the history read of a first (restart) set; // h1's per-event inventory apply, metered in rebuild.int.test.ts
    expect({ first, three }).toEqual({
      first: { handler: 5, append: writer(1) + fold.first },
      three: { handler: 5, append: writer(3) + fold.three },
    });
    expect({ first: first.append, three: three.append }).toEqual({ first: 35, three: 42 }); // ⚠️ 15 v0.3 §5: + 1, the `purchase` checkpoint UPDATE; ⚠️ 14 v0.3 §5: + 1, the `suppliers` checkpoint UPDATE; ⚠️ 08 v1.4.6 E3-14: + 2; // ⚠️ 12 v1.3 §5: + 1, the `delivery` checkpoint UPDATE; ⚠️ 13 v1.1 §5: + 1, the `customers` checkpoint UPDATE; [08d sync] +1 each: table_ordering checkpoint (AD-40)
  });
});

// ================================================================================================ test 13

describe('[08d #13] RecordCount — days', () => {
  it('[08d #13] last night\'s closed day after this morning\'s open → accepted, lands on that day; without a day the open day (Dp-12: the screen always sends it)', async () => {
    kit = await startSheetKit();
    const { closed, opened } = await nextSheetDay(kit);
    const r = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 7), is_estimated: true }], { business_day_id: closed.business_day_id }));
    expect(r.result).toEqual({ business_day_id: closed.business_day_id, counts: [{ stock_item_id: SX.beef, qty_stock_units: 7_000, superseded: false }] });
    expect(countEvents()[0]).toMatchObject({ stream_id: `sheet:${closed.business_day_id}`, payload: { business_day_id: closed.business_day_id, business_date: closed.business_date } });
    expect(countRow(closed.business_day_id, SX.beef)).toMatchObject({ qty_stock_units: 7_000, is_estimated: 1 });
    expect(countRow(opened.business_day_id, SX.beef)).toBeUndefined();
    expect(daySet(closed.business_day_id)).toBeDefined();
    expect(daySet(opened.business_day_id)).toBeUndefined();
    // the default (tests / admin): the open day
    const d = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.ghee, qty: qty('g', 5) }], { business_day_id: undefined }));
    expect(d.result).toMatchObject({ business_day_id: opened.business_day_id });
  });

  it('[08d #13] after the close and before the next open, the default day is the closed day (no sheet)', async () => {
    kit = await startSheetKit();
    const closed = await closeSheetDay(kit);
    const r = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 9) }], { business_day_id: undefined }));
    expect(r.result).toMatchObject({ business_day_id: closed.business_day_id });
  });

  it('[08d #13] two business days with one business_date → two separate count sets (two streams, two rows, two day sets)', async () => {
    kit = await startSheetKit();
    const d1 = await closeSheetDay(kit);
    openDay(kit.hub, { menu: sheetMenu() as BranchConfig, stock: KIT_STOCK }); // the same date: a second business day
    const d2 = currentBusinessDayId(kit.hub);
    expect(d2).not.toBe(d1.business_day_id);
    kit.business_day_id = d2;
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 300) }], { business_day_id: d1.business_day_id }));
    const r = ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 400) }], { business_day_id: d2 }));
    expect(r.result).toMatchObject({ business_day_id: d2, counts: [{ stock_item_id: SX.beef, superseded: false }] });
    const [e1, e2] = countEvents();
    expect([e1!.stream_id, e2!.stream_id]).toEqual([`sheet:${d1.business_day_id}`, `sheet:${d2}`]);
    expect(e1!.payload.business_date).toBe(e2!.payload.business_date);
    expect(countRow(d1.business_day_id, SX.beef)).toMatchObject({ qty_stock_units: 300 });
    expect(countRow(d2, SX.beef)).toMatchObject({ qty_stock_units: 400 });
    expect(e1!.payload.required_set).toBeDefined();
    expect(e2!.payload.required_set).toBeDefined();
  });

  it('[08d #13] Dp-7: a sheeted day refuses the manager\'s and the owner\'s recount too (409 has_sheet; out_of_date is 08d-3)', async () => {
    kit = await startSheetKit();
    const { closed } = await nextSheetDay(kit);
    appendSheet(kit.hub, closed);
    for (const who of [kit.manager, kit.owner, kit.storeKeeper]) {
      const r = await count(who, [{ stock_item_id: SX.beef, qty: qty('g', 1) }], { business_day_id: closed.business_day_id });
      expect(r.status).toBe(409);
      expect(r.error).toEqual({ code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: closed.business_day_id, reason: 'has_sheet' } });
    }
    expect(db().prepare('SELECT out_of_date FROM daily_sheets WHERE business_day_id = ?').pluck().get(closed.business_day_id)).toBe(0);
    expect(countEventCount()).toBe(0);
  });
  it('[08d #13] the default day is the open day, else the latest closed day WITHOUT a sheet: D−1 unsheeted, D closed and sheeted → D−1, refused later_sheet', async () => {
    kit = await startSheetKit();
    const { closed: dMinus1 } = await nextSheetDay(kit);
    const d = await closeSheetDay(kit);
    appendSheet(kit.hub, d);
    const r = await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('g', 1) }], { business_day_id: undefined });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: dMinus1.business_day_id, reason: 'later_sheet' } });
    expect(countEventCount()).toBe(0);
  });

  it('[08d #13] no business day yet and no day sent → 404 BUSINESS_DAY_NOT_FOUND { business_day_id: null } (Part D names no answer for "no day yet"; pinned as built)', async () => {
    registerFiscalAdapter(noneAdapter);
    const hub = await createTestHub();
    try {
      await seedDirectory(hub, await sheetDirectory());
      const menu = sheetMenu();
      swapBranchConfig({ config: menu, snapshotHash: 'f'.repeat(64), configVersion: menu.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
      expect(hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'BusinessDayOpened'`).pluck().get()).toBe(0);
      const store = signIn(hub, STORE.staff);
      const r = await post(hub, store, 'record-count', 'RecordCount', { entries: [{ stock_item_id: SX.beef, qty: qty('g', 1) }] });
      expect(r.status).toBe(404);
      expect(r.error).toEqual({ code: 'BUSINESS_DAY_NOT_FOUND', details: { business_day_id: null } });
      expect(hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'CountRecorded'`).pluck().get()).toBe(0);
    } finally {
      await hub.close();
    }
  });

  it('[08d #13] anchor by day_seq: D receives 3 000 g, then a count for D−1 of 12 kg → on_hand 15 000', async () => {
    kit = await startSheetKit();
    const { closed: dMinus1 } = await nextSheetDay(kit);
    receive(today(), SX.beef, 3_000, 1);
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(3_000);
    ok(await count(kit.storeKeeper, [{ stock_item_id: SX.beef, qty: qty('kg', 12) }], { business_day_id: dMinus1.business_day_id }));
    expect(costRow(SX.beef)!.on_hand_stock_units).toBe(15_000);
  });
});
