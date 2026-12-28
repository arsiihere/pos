// 08 v1.4 Part D §5.2 (projection group), Dp-2, Dp-13, S7, S9, S19, §10.2 test 22 (D§11 step 6; 08d plan h1). A two-day
// inventory history written through the hub's real writer (the commands come in h3 – h5): receipts priced and
// unpriced (a packet's priced line too), a transfer, raw and cooked waste, counts with a recount, a null count and a
// late count, a typo receipt reversed after the day's count with a priced replacement, and a DailySheetClosed. The one
// `inventory` projection's six tables are snapshotted; `reset` + catch-up gives them back byte-equal; a rebuild after a
// tick change keeps each past day's required set (v0.4 N-2). The per-event apply statements are metered.
import { BusinessDayClosed, CountRecorded, DailySheetClosed, GoodsReceived, InventoryEntryReversed, parseEvent, StockTransferReceived, WasteRecorded, type BranchConfig, type DailySheetItem, type PosEvent } from '@pos/events';
import { divRound, stepItemCost, type ItemFoldState } from '@pos/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INVENTORY_TABLES, inventoryProjection } from '../../src/inventory/projections/inventory';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, startVoids, voidsMenu } from '../voids/fixtures';
import { meterRead } from './fixtures/meters';

let hub: TestHub | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined;
});

const db = () => hub!.deps.db;
const branchId = () => hub!.deps.config.provisioned!.branch_id;

// ------------------------------------------------------------------------------------------- snapshot `inventory` key

const BEEF = 'SI_BEEF';
const PAYE = 'SI_PAYE';
const TP1 = 'SI_TP1'; // a packet (G-6: folds like any item; its cost is always menu, todaysCost)
const PAYE_COOKED = 'SI_PAYE_COOKED'; // a tracked cooked item (prepared, ticked)
const GHEE = 'SI_GHEE'; // ticked later (the tick change)

/** [08d G-7] the unit frozen on every event line of an item (the `inventory` key's stock_unit) */
const UNIT: Record<string, 'g' | 'piece'> = { [PAYE_COOKED]: 'piece' };
const unitOf = (id: string): 'g' | 'piece' => UNIT[id] ?? 'g';

const item = (id: string, kind: string, is_a_item: boolean, stock_unit = 'g') => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item });

function inventoryKey(ticks: { paye: boolean; ghee: boolean }): unknown {
  return {
    items: [item(BEEF, 'ingredient', true), item(PAYE, 'ingredient', ticks.paye), item(TP1, 'packet', true), item(PAYE_COOKED, 'prepared', true, 'piece'), item(GHEE, 'ingredient', ticks.ghee)],
    units: [],
    prices: [],
    yields: [],
    recipes: [],
  };
}

/** The applied config gains the `inventory` key (a new config object: the 08c memo builds its inputs on first use). */
function useInventory(ticks = { paye: true, ghee: false }): void {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, inventory: inventoryKey(ticks) } as BranchConfig });
}

// ------------------------------------------------------------------------------------------- the writer

type Draft = { stream_id: string; event_type: string; schema_version: number; payload: unknown };

/** Appends inventory drafts in ONE writer transaction (as a command's append), payloads parsed by their schema. */
function write(drafts: Draft[], actor = 'S_MGR'): PosEvent[] {
  hub!.clock.advance(1_000);
  const now = hub!.clock.branchNow();
  return hub!.deps.writer.run((tx) =>
    tx.append(drafts.map((d) => ({ stream_type: 'inventory', ...d, payload: d.payload as PosEvent['payload'], occurred_at: now, actor_id: actor, device_id: 'D_INV' }))),
  ).appended;
}

const entered = { unit_name: 'g', qty_den: 1, conv_num: 1, conv_den: 1 };
type GrnLine = { stock_item_id: string; qty: number; price?: string; pieces?: number; unit?: 'g' | 'piece'; line_no?: number };

function grnDraft(grn_id: string, day: Day, lines: GrnLine[], replaces?: string): Draft {
  const payload = GoodsReceived.payload.parse({
    grn_id,
    business_day_id: day.id,
    business_date: day.date,
    mode: 'quick_receive',
    ...(replaces === undefined ? {} : { replaces_event_id: replaces }),
    lines: lines.map((l, i) => ({
      line_no: l.line_no ?? i + 1,
      stock_item_id: l.stock_item_id,
      stock_unit: l.unit ?? unitOf(l.stock_item_id),
      ...entered,
      qty_num: l.qty,
      qty_stock_units: l.qty,
      ...(l.price === undefined ? {} : { price_total_minor: l.price }),
      ...(l.pieces === undefined ? {} : { piece_count: l.pieces }),
    })),
  });
  return { stream_id: `grn:${grn_id}`, event_type: 'GoodsReceived', schema_version: 1, payload };
}

const grn = (grn_id: string, day: Day, lines: GrnLine[], actor?: string) => write([grnDraft(grn_id, day, lines)], actor)[0]!;

function transfer(transfer_id: string, day: Day, stock_item_id: string, qty: number, unit_cost_micro: string | null): PosEvent {
  const payload = StockTransferReceived.payload.parse({
    transfer_id,
    business_day_id: day.id,
    business_date: day.date,
    from_label: 'Central kitchen',
    lines: [{ line_no: 1, stock_item_id, stock_unit: unitOf(stock_item_id), ...entered, qty_num: qty, qty_stock_units: qty, unit_cost_micro, unit_cost_source: unit_cost_micro === null ? null : 'menu' }],
  });
  return write([{ stream_id: `xfer:${transfer_id}`, event_type: 'StockTransferReceived', schema_version: 1, payload }])[0]!;
}

function waste(waste_id: string, day: Day, stage: 'raw' | 'cooked', stock_item_id: string, qty: number, unit_cost_micro: string | null): PosEvent {
  const payload = WasteRecorded.payload.parse({
    waste_id,
    business_day_id: day.id,
    business_date: day.date,
    stage,
    stock_item_id,
    stock_unit: unitOf(stock_item_id),
    ...entered,
    unit_name: stage === 'raw' ? 'g' : 'piece',
    qty_num: qty,
    qty_stock_units: qty,
    reason: 'spoiled',
    unit_cost_micro,
    unit_cost_source: unit_cost_micro === null ? null : 'mwa',
  });
  return write([{ stream_id: `waste:${waste_id}`, event_type: 'WasteRecorded', schema_version: 1, payload }])[0]!;
}

type RequiredSet = { a_item_ids: string[]; cooked_item_ids: string[] };

function count(
  day: Day,
  stock_item_id: string,
  qty: number | null,
  o: { required_set?: RequiredSet; estimated?: boolean; actor?: string; unit?: 'g' | 'piece' } = {},
): PosEvent {
  const payload = CountRecorded.payload.parse({
    business_day_id: day.id,
    business_date: day.date,
    stock_item_id,
    stock_unit: o.unit ?? unitOf(stock_item_id),
    kind: 'closing',
    entered: qty === null ? null : { ...entered, qty_num: qty },
    qty_stock_units: qty,
    is_estimated: o.estimated ?? false,
    ...(o.required_set === undefined ? {} : { required_set: o.required_set }),
  });
  return write([{ stream_id: `sheet:${day.id}`, event_type: 'CountRecorded', schema_version: 1, payload }], o.actor)[0]!;
}

/** S19: InventoryEntryReversed alone (no replacement), on the reversed event's stream. */
function reverse(reversed: PosEvent, day: Day): PosEvent {
  const payload = InventoryEntryReversed.payload.parse({
    reversed_event_id: reversed.event_id,
    reversed_event_type: reversed.event_type,
    business_day_id: day.id,
    business_date: day.date,
    note: 'wrong entry',
  });
  return write([{ stream_id: reversed.stream_id, event_type: 'InventoryEntryReversed', schema_version: 1, payload }])[0]!;
}

/** S19 / Dp-2: InventoryEntryReversed on the reversed event's stream, then the replacement, in one append. */
function reverseWithReplacement(reversed: PosEvent, day: Day, replacement: Draft): [PosEvent, PosEvent] {
  const payload = InventoryEntryReversed.payload.parse({
    reversed_event_id: reversed.event_id,
    reversed_event_type: reversed.event_type,
    business_day_id: day.id,
    business_date: day.date,
    note: 'kg typed as g',
  });
  const [rev, rep] = write([{ stream_id: reversed.stream_id, event_type: 'InventoryEntryReversed', schema_version: 1, payload }, replacement]);
  return [rev!, rep!];
}

function sheetItem(stock_item_id: string, flag: DailySheetItem['flag']): DailySheetItem {
  return {
    stock_item_id,
    stock_unit: unitOf(stock_item_id),
    opening: null,
    received: 0,
    transfer_in: 0,
    user_waste: 0,
    closing: 0,
    closing_raw: 0,
    closing_cooked_equiv: 0,
    actual_usage: null,
    sold: 0,
    comp: 0,
    void_waste: 0,
    staff_meal: 0,
    theoretical_usage: 0,
    sold_after_count_qty: 0,
    variance_qty: null,
    variance_bp: null,
    variance_value_minor: null,
    unit_cost_micro: null,
    unit_cost_source: null,
    cost_from: 'close',
    variance_flag: flag === 'unreliable' ? null : flag,
    flag,
    unreliable_reasons: flag === 'unreliable' ? ['baseline'] : [],
  };
}

function closeSheet(day: Day, required: RequiredSet, items: DailySheetItem[]): PosEvent {
  const payload = DailySheetClosed.payload.parse({
    business_day_id: day.id,
    business_date: day.date,
    period_business_day_ids: [day.id],
    required,
    settings: { pct_bp: 300, value_minor: '50000' },
    coverage_bp: 10_000,
    items,
  });
  return write([{ stream_id: `sheet:${day.id}`, event_type: 'DailySheetClosed', schema_version: 1, payload }])[0]!;
}

// ------------------------------------------------------------------------------------------- days

interface Day {
  id: string;
  date: string;
  seq: number;
}

function currentDay(): Day {
  const row = db().prepare(`SELECT event_id, seq, payload FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).get() as { event_id: string; seq: number; payload: string };
  return { id: row.event_id, seq: row.seq, date: (JSON.parse(row.payload) as { business_date: string }).business_date };
}

/** The raw day change (a bare BusinessDayClosed, as 08c's nextDay { raw: true }) and the next day opened at noon. */
function nextDay(): Day {
  hub!.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'hub', stream_id: branchId(), event_type: BusinessDayClosed.eventType, schema_version: BusinessDayClosed.version, payload: {} as PosEvent['payload'], occurred_at: hub!.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D_INV' }]),
  );
  const noon = new Date(hub!.clock.branchNow());
  noon.setDate(noon.getDate() + 1);
  noon.setHours(12, 0, 0, 0);
  hub!.clock.set(noon.getTime());
  openDay(hub!, { menu: voidsMenu() });
  useInventory();
  return currentDay();
}

// ------------------------------------------------------------------------------------------- reads

/** Byte-level rows of a table: every column quote()d (type and value), ordered. */
function tableBytes(table: string): string[] {
  const cols = db().prepare(`SELECT name FROM pragma_table_info(?) ORDER BY cid`).pluck().all(table) as string[];
  return db()
    .prepare(`SELECT ${cols.map((c) => `quote(${c})`).join(` || '|' || `)} AS r FROM ${table} ORDER BY r`)
    .pluck()
    .all() as string[];
}

const snapshot = () => Object.fromEntries(INVENTORY_TABLES.map((t) => [t, tableBytes(t)]));

function costRow(id: string) {
  return db().prepare('SELECT * FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as {
    fold_state: string;
    avg_micro: string | null;
    on_hand_stock_units: number;
    max_seen: number | null;
    updated_seq: number;
  };
}

/** reset + catch-up: no checkpoint row → catchUp resets the projection, then replays from seq 0 (the 0021 pattern). */
function rebuild(): Record<string, number> {
  db().prepare(`DELETE FROM projection_checkpoints WHERE projection = 'inventory'`).run();
  return hub!.deps.projections.catchUp(db(), branchId()).replayed;
}

function inventoryEvents(): PosEvent[] {
  const rows = db().prepare(`SELECT * FROM events WHERE stream_type = 'inventory' OR event_type = 'BusinessDayOpened' ORDER BY seq`).all() as Array<Record<string, unknown> & { payload: string }>; // ⚠️ 08 v1.4.6 E3-14: + the opened days
  return rows.map((r) => parseEvent({ ...r, payload: JSON.parse(r.payload) } as unknown as PosEvent));
}

// ------------------------------------------------------------------------------------------- the history

interface History {
  d1: Day;
  d2: Day;
  set1: RequiredSet;
  typo: PosEvent;
  cookedWaste: PosEvent;
  firstCount: PosEvent;
  reversal: PosEvent;
  replacement: PosEvent;
  events: PosEvent[];
}

async function history(): Promise<History> {
  hub = await startVoids();
  useInventory();
  const d1 = currentDay();
  const set1: RequiredSet = { a_item_ids: [BEEF, PAYE, TP1], cooked_item_ids: [PAYE_COOKED] };
  // day 1: priced beef + paye (with pieces); unpriced beef + a packet's priced line; a transfer; raw + cooked waste
  grn('G1', d1, [
    { stock_item_id: BEEF, qty: 12_000, price: '1440000' },
    { stock_item_id: PAYE, qty: 18_500, price: '3330000', pieces: 92 },
  ]);
  grn('G2', d1, [
    { stock_item_id: BEEF, qty: 5_000 },
    { stock_item_id: TP1, qty: 1_200, price: '360000' },
  ]);
  transfer('X1', d1, TP1, 2_400, '300000000');
  waste('W1', d1, 'raw', BEEF, 500, '120000000');
  const cookedWaste = waste('W2', d1, 'cooked', PAYE_COOKED, 6, null);
  // the typo: 18 500 kg typed for 18.5 kg (by the store keeper, before the count)
  const typo = grn('G3', d1, [{ stock_item_id: BEEF, qty: 18_500_000, price: '2590000' }], 'S_STORE');
  // the night count: the day's first count freezes the required set; a cooked count; paye at 0; a recount; a null
  const firstCount = count(d1, BEEF, 15_000, { required_set: set1 });
  count(d1, PAYE_COOKED, 14);
  count(d1, PAYE, 0, { estimated: true });
  count(d1, BEEF, 15_200);
  count(d1, TP1, null);
  // day 2: last night's late count of the packet; a priced beef receipt; then the typo reversed with its replacement
  const d2 = nextDay();
  count(d1, TP1, 2_400);
  grn('G4', d2, [{ stock_item_id: BEEF, qty: 10_000, price: '1500000' }]);
  const [reversal, replacement] = reverseWithReplacement(typo, d1, grnDraft('G5', d1, [{ stock_item_id: BEEF, qty: 18_500, price: '2590000' }], typo.event_id));
  // day 1's sheet
  closeSheet(d1, set1, [sheetItem(BEEF, 'over'), sheetItem(PAYE, 'ok'), sheetItem(TP1, 'unreliable')]);
  return { d1, d2, set1, typo, cookedWaste, firstCount, reversal, replacement, events: inventoryEvents() };
}

// ------------------------------------------------------------------------------------------- tests

describe('[08d h1] projection `inventory` (D§5.2, Dp-13)', () => {
  it('[08d #22] rebuild: one reset + catch-up reproduces the six tables byte-equal (reversed lines, replacement order_seq, late count, day sets; same fold as live)', async () => {
    const h = await history();
    const live = snapshot();

    // the live tables hold what the events say
    expect(live.inventory_moves).toHaveLength(10); // G1 ×2, G2 ×2, X1, W1, W2, G3, G4, G5
    const typoLine = db().prepare('SELECT reversed, order_seq, seq FROM inventory_moves WHERE event_id = ?').get(h.typo.event_id) as { reversed: number; order_seq: number; seq: number };
    expect(typoLine).toEqual({ reversed: 1, order_seq: h.typo.seq, seq: h.typo.seq });
    const repLine = db().prepare('SELECT reversed, order_seq, seq, day_seq, business_day_id FROM inventory_moves WHERE event_id = ?').get(h.replacement.event_id) as Record<string, unknown>;
    // v0.4 N-1 / Dp-2: the replacement keeps the typo's place (before the night count): never "after count"
    expect(repLine).toEqual({ reversed: 0, order_seq: h.typo.seq, seq: h.replacement.seq, day_seq: h.d1.seq, business_day_id: h.d1.id });
    expect(h.typo.seq).toBeLessThan(h.firstCount.seq);

    // S6 / S7 / S19: beef as if the typo never happened. Fold order: G1, G2, W1, G5 (at G3's place), count 15 000,
    // recount 15 200 (anchor), G4 (day 2).
    const afterG5 = divRound((12_000n + 5_000n - 500n) * 120_000_000n + 2_590_000n * 1_000_000n, 16_500n + 18_500n);
    const afterG4 = divRound(15_200n * afterG5 + 1_500_000n * 1_000_000n, 15_200n + 10_000n);
    expect(costRow(BEEF)).toMatchObject({ avg_micro: afterG4.toString(), on_hand_stock_units: 25_200, max_seen: 18_500, updated_seq: h.replacement.seq });
    // paye: first priced receipt (Rs 1.80/g), then counted 0 (anchor 0)
    expect(costRow(PAYE)).toMatchObject({ avg_micro: '180000000', on_hand_stock_units: 0, max_seen: 18_500 });
    // the packet folds like any item (G-6: no kind read): its priced line set the average; the late count of day 1
    // re-anchors at 2 400 (no later-day moves)
    expect(costRow(TP1)).toMatchObject({ avg_micro: '300000000', on_hand_stock_units: 2_400, max_seen: 2_400 });
    // the cooked item: its cooked count raised its own max_seen (§5.2, S19; G-5); no MWA
    expect(costRow(PAYE_COOKED)).toMatchObject({ avg_micro: null, max_seen: 14 });

    // counts: latest per (day, item), the recount wins; the late count lands on day 1; a null count stays null
    const counts = db().prepare('SELECT business_day_id, stock_item_id, qty_stock_units, is_estimated, counted_by FROM inventory_counts ORDER BY stock_item_id').all();
    expect(counts).toEqual([
      { business_day_id: h.d1.id, stock_item_id: BEEF, qty_stock_units: 15_200, is_estimated: 0, counted_by: 'S_MGR' },
      { business_day_id: h.d1.id, stock_item_id: PAYE, qty_stock_units: 0, is_estimated: 1, counted_by: 'S_MGR' },
      { business_day_id: h.d1.id, stock_item_id: PAYE_COOKED, qty_stock_units: 14, is_estimated: 0, counted_by: 'S_MGR' },
      { business_day_id: h.d1.id, stock_item_id: TP1, qty_stock_units: 2_400, is_estimated: 0, counted_by: 'S_MGR' },
    ]);
    expect(live.inventory_count_history).toHaveLength(6);
    expect(db().prepare('SELECT * FROM inventory_day_sets').all()).toEqual([
      { business_day_id: h.d1.id, a_item_ids: JSON.stringify(h.set1.a_item_ids), cooked_item_ids: JSON.stringify(h.set1.cooked_item_ids), frozen_seq: h.firstCount.seq, cooked_reach_json: null }, // ⚠️ 08 v1.4.6: an event without it
    ]);
    expect(db().prepare('SELECT business_day_id, day_seq, flag_summary, out_of_date, closed_by FROM daily_sheets').all()).toEqual([
      { business_day_id: h.d1.id, day_seq: h.d1.seq, flag_summary: JSON.stringify({ over: 1, under: 0, unreliable: 1, ok: 1 }), out_of_date: 0, closed_by: 'S_MGR' },
    ]);
    // µ-minor as TEXT, money as written
    expect(db().prepare(`SELECT typeof(avg_micro) FROM inventory_item_cost WHERE stock_item_id = ?`).pluck().get(BEEF)).toBe('text');
    expect(db().prepare(`SELECT typeof(unit_cost_micro), unit_cost_micro FROM inventory_moves WHERE stock_item_id = ? AND move = 'transfer_in'`).raw().get(TP1)).toEqual(['text', '300000000']);

    // one projection, one checkpoint, at the tip
    expect(db().prepare(`SELECT last_seq FROM projection_checkpoints WHERE projection = 'inventory'`).pluck().all()).toEqual([h.events.at(-1)!.seq]);

    // damage every table, then reset + catch-up
    for (const t of INVENTORY_TABLES) db().prepare(`DELETE FROM ${t} WHERE rowid IN (SELECT rowid FROM ${t} LIMIT 1)`).run();
    db().prepare(`UPDATE inventory_item_cost SET avg_micro = '1'`).run();
    const replayed = rebuild();
    expect(replayed.inventory).toBe(h.events.length);
    expect(snapshot()).toEqual(live);
  });

  it('[08d #22] rebuild after a tick change keeps each past day\'s required set (from required_set, v0.4 N-2)', async () => {
    const h = await history();
    // the owner unticks paye and ticks ghee; day 2's first count freezes the new set
    useInventory({ paye: false, ghee: true });
    const set2: RequiredSet = { a_item_ids: [BEEF, GHEE, TP1], cooked_item_ids: [PAYE_COOKED] };
    const second = count(h.d2, BEEF, 24_000, { required_set: set2 });
    const live = snapshot();
    const sets = () => db().prepare('SELECT business_day_id, a_item_ids, cooked_item_ids, frozen_seq FROM inventory_day_sets ORDER BY frozen_seq').all();
    const expected = [
      { business_day_id: h.d1.id, a_item_ids: JSON.stringify(h.set1.a_item_ids), cooked_item_ids: JSON.stringify(h.set1.cooked_item_ids), frozen_seq: h.firstCount.seq },
      { business_day_id: h.d2.id, a_item_ids: JSON.stringify(set2.a_item_ids), cooked_item_ids: JSON.stringify(set2.cooked_item_ids), frozen_seq: second.seq },
    ];
    expect(sets()).toEqual(expected);
    rebuild();
    expect(sets()).toEqual(expected);
    expect(snapshot()).toEqual(live);
    expect(branchConfig()).not.toBeNull();
  });

  it('[08d #22] per-event apply statements (meter): receipt 1 + 2 × lines; count 1 + 2 + 1 cost, raw or cooked (+1 day set); reversal 1 + 1 + 3 × items; replacement 1 + lines + 3 × items; sheet 1 + 1', async () => {
    const h = await history();
    const live = snapshot();
    // replay the stored events one by one through a fresh instance of the projection (the catch-up path), metered
    const projection = inventoryProjection();
    expect(projection.eventTypes).toEqual(['GoodsReceived', 'StockTransferReceived', 'WasteRecorded', 'CountRecorded', 'InventoryEntryReversed', 'DailySheetClosed', 'ReceiptPriced', 'BusinessDayOpened']);
    projection.reset!(db());
    expect(snapshot()).toEqual(Object.fromEntries(INVENTORY_TABLES.map((t) => [t, []])));
    const measured = h.events.map((e) => {
      const label = e.event_id === h.replacement.event_id ? 'replacement' : e.event_type;
      return [label, meterRead(db(), () => projection.apply(db(), e, 'catchup')).statements] as const;
    });
    expect(measured).toEqual([
      ['BusinessDayOpened', 1], // ⚠️ 08 v1.4.6 E3-14
      ['GoodsReceived', 1 + 1 + 2 * 2], // G1: 2 lines; ⚠️ 08 v1.4.8 E5-6: each receipt + its row, its reversal + the mark on it
      ['GoodsReceived', 1 + 1 + 2 * 2], // G2: 2 lines (a packet's priced line)
      ['StockTransferReceived', 1 + 2 * 1],
      ['WasteRecorded', 1 + 2 * 1], // raw
      ['WasteRecorded', 1 + 2 * 1], // cooked (§6.3: raw and cooked alike)
      ['GoodsReceived', 1 + 1 + 2 * 1], // G3, the typo
      ['CountRecorded', 1 + 2 + 1 + 1 + 1 + 1 + 3 * 3], // the day's first: + day set + raw cost; ⚠️ 08 v1.4.6 E3-14: + the UPDATE, and as a restart set + 1 + 3 per held item with a cost row
      ['CountRecorded', 1 + 2 + 1], // cooked count: + its cost upsert (max_seen, G-5)
      ['CountRecorded', 1 + 2 + 1], // raw
      ['CountRecorded', 1 + 2 + 1], // raw recount
      ['CountRecorded', 1 + 2 + 1], // raw, null (not counted)
      ['BusinessDayOpened', 1],
      ['CountRecorded', 1 + 2 + 1], // late count (day 1, after day 2's open)
      ['GoodsReceived', 1 + 1 + 2 * 1], // G4
      ['InventoryEntryReversed', 1 + 1 + 1 + 1 + 3 * 1], // one reversed item; ⚠️ 08 v1.4.6 E3-14: + the history read
      ['replacement', 1 + 1 + 1 + 1 + 3 * 1], // one line, one item; + the history read
      ['DailySheetClosed', 1 + 1],
    ]);
    // the metered replay is the same fold: equal tables
    expect(snapshot()).toEqual(live);
  });

  it('[08d #22] a cooked item: live max_seen = reversal recompute = rebuild, never null after its cooked count (G-5, S19)', async () => {
    const h = await history();
    const live = costRow(PAYE_COOKED);
    expect(live.max_seen).toBe(14); // the cooked-waste guard (h3) reads a non-null max_seen
    // its cooked waste reversed (no replacement): the item is recomputed from its rows (moves without the reversed
    // line + count history), and the fold gives the same max_seen as the live steps did
    const payload = InventoryEntryReversed.payload.parse({
      reversed_event_id: h.cookedWaste.event_id,
      reversed_event_type: 'WasteRecorded',
      business_day_id: h.d1.id,
      business_date: h.d1.date,
      note: 'wrong item',
    });
    const [rev] = write([{ stream_id: h.cookedWaste.stream_id, event_type: 'InventoryEntryReversed', schema_version: 1, payload }]);
    const recomputed = costRow(PAYE_COOKED);
    expect(recomputed).toMatchObject({ max_seen: 14, avg_micro: null, updated_seq: rev!.seq });
    // the same state, but its unit run now starts at the count (the reversed waste was its first step; G-7 unitRun)
    expect((JSON.parse(live.fold_state) as ItemFoldState).unit_from_seq).toBe(h.cookedWaste.seq);
    const firstLeft = db().prepare('SELECT MIN(seq) FROM inventory_count_history WHERE stock_item_id = ?').pluck().get(PAYE_COOKED) as number;
    expect(JSON.parse(recomputed.fold_state)).toEqual({ ...(JSON.parse(live.fold_state) as ItemFoldState), unit_from_seq: firstLeft });
    const before = snapshot();
    rebuild();
    expect(costRow(PAYE_COOKED)).toEqual(recomputed);
    expect(snapshot()).toEqual(before);
  });

  it('[08d #22] boot catch-up before config = live (S7)', async () => {
    const h = await history();
    const live = snapshot();
    // boot order: catch-up (step 4) runs before the config is loaded (step 5) — no config applied, empty checkpoint
    swapBranchConfig(null);
    expect(branchConfig()).toBeNull();
    const replayed = rebuild();
    expect(replayed.inventory).toBe(h.events.length);
    expect(snapshot()).toEqual(live);
  });

  it('[08d #22] re-kinded items in the config, then a rebuild: equal tables (the projection reads no kind, G-6)', async () => {
    await history();
    const live = snapshot();
    const entry = currentConfigEntry()!;
    const rekinded = { ...(inventoryKey({ paye: true, ghee: false }) as { items: Array<{ stock_item_id: string; kind: string }> }) };
    rekinded.items = rekinded.items.map((i) => ({ ...i, kind: i.stock_item_id === TP1 ? 'ingredient' : i.stock_item_id === PAYE_COOKED ? 'ingredient' : i.stock_item_id === BEEF ? 'packet' : 'prepared' }));
    swapBranchConfig({ ...entry, config: { ...entry.config, inventory: rekinded } as BranchConfig });
    rebuild();
    expect(snapshot()).toEqual(live);
  });

  it('[08d h1] fallbacks never throw and warn with ids only: a day id that is no BusinessDayOpened; a replacement of an unknown event', async () => {
    const h = await history();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      // the reversal's id is an event, but not a BusinessDayOpened: the day_seq read filters by type → fallback
      const notADay: Day = { id: h.reversal.event_id, date: h.d2.date, seq: 0 };
      const g = grn('GX', notADay, [{ stock_item_id: BEEF, qty: 100 }]);
      expect(db().prepare('SELECT day_seq FROM inventory_moves WHERE event_id = ?').pluck().get(g.event_id)).toBe(g.seq);
      // two lines, one warning: the fallback is warned once per event (the lines share the reversed id)
      const [rep] = write([grnDraft('GY', h.d2, [{ stock_item_id: GHEE, qty: 50 }, { stock_item_id: GHEE, qty: 60 }], 'NO_SUCH_EVENT')]);
      expect(db().prepare('SELECT order_seq FROM inventory_moves WHERE event_id = ?').pluck().all(rep!.event_id)).toEqual([rep!.seq, rep!.seq]);
      const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string) as Record<string, unknown>);
      expect(lines).toEqual([
        { msg: 'inventory.day_seq_fallback', event_id: g.event_id, business_day_id: h.reversal.event_id, seq: g.seq },
        { msg: 'inventory.replacement_order_seq_fallback', event_id: rep!.event_id, replaces_event_id: 'NO_SUCH_EVENT', seq: rep!.seq },
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('[08d #22] meter: a reversal of a 2-item receipt = 1 + 1 + 3 × 2; a replacement of 3 lines over 2 items = 1 + 3 + 3 × 2', async () => {
    const h = await history();
    const g1 = h.events.find((e) => e.event_type === 'GoodsReceived' && (e.payload as { grn_id: string }).grn_id === 'G1')!;
    const [rev, rep] = reverseWithReplacement(g1, h.d1, grnDraft('G6', h.d1, [
      { stock_item_id: BEEF, qty: 11_000, price: '1320000' },
      { stock_item_id: PAYE, qty: 18_000, price: '3240000', pieces: 90 },
      { stock_item_id: BEEF, qty: 1_000 },
    ], g1.event_id));
    const live = snapshot();
    const projection = inventoryProjection();
    projection.reset!(db());
    const measured = inventoryEvents().map((e) => [e.event_id, meterRead(db(), () => projection.apply(db(), e, 'catchup')).statements] as const);
    const byId = new Map(measured);
    expect(byId.get(rev.event_id)).toBe(1 + 1 + 1 + 1 + 3 * 2); // ⚠️ 08 v1.4.6 E3-14: + the history read
    expect(byId.get(rep.event_id)).toBe(1 + 1 + 3 + 1 + 3 * 2);
    expect(snapshot()).toEqual(live);
  });

  it('[08d h1] the boot registers the projection once; reset clears the six tables', async () => {
    await history();
    expect(db().prepare(`SELECT COUNT(*) FROM projection_checkpoints WHERE projection = 'inventory'`).pluck().get()).toBe(1);
    inventoryProjection().reset!(db());
    for (const t of INVENTORY_TABLES) expect(db().prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get(), t).toBe(0);
  });

  it('[08d h1] raw vs cooked count from the frozen day set: the cooked item\'s later count leaves on_hand 0 and no anchor; an item outside the day\'s set folds raw', async () => {
    const h = await history();
    // PAYE_COOKED is in set1's cooked ids; its count (after the day's first) read the set in the history insert
    const cooked = costRow(PAYE_COOKED);
    expect(cooked.on_hand_stock_units).toBe(0);
    expect((JSON.parse(cooked.fold_state) as ItemFoldState).anchor).toBeNull();
    // GHEE is in neither list of set1: its count folds as raw (anchor + on_hand)
    const c = count(h.d1, GHEE, 300);
    const ghee = costRow(GHEE);
    expect(ghee).toMatchObject({ on_hand_stock_units: 300, max_seen: 300 });
    expect((JSON.parse(ghee.fold_state) as ItemFoldState).anchor).toEqual({ day_seq: h.d1.seq, order_seq: c.seq, qty: 300 });
    const live = snapshot();
    rebuild();
    expect(snapshot()).toEqual(live);
  });

  it('[08d h1] a later count that carries another required_set (odd data) folds by the frozen set: live = rebuild = recompute', async () => {
    const h = await history();
    // the day's set is frozen (INSERT OR IGNORE); this payload calls BEEF cooked, the frozen set does not: raw count
    const odd = count(h.d1, BEEF, 15_100, { required_set: { a_item_ids: [PAYE], cooked_item_ids: [BEEF] } });
    expect(db().prepare('SELECT cooked_item_ids FROM inventory_day_sets WHERE business_day_id = ?').pluck().get(h.d1.id)).toBe(JSON.stringify(h.set1.cooked_item_ids));
    const live = costRow(BEEF);
    expect(live).toMatchObject({ on_hand_stock_units: 15_100 + 10_000 });
    expect((JSON.parse(live.fold_state) as ItemFoldState).anchor).toEqual({ day_seq: h.d1.seq, order_seq: odd.seq, qty: 15_100 });
    // a recompute of BEEF (a reversal of an unrelated empty-effect line: GX added then reversed) reads the same set
    const gx = grn('GX', h.d2, [{ stock_item_id: BEEF, qty: 1 }]);
    reverse(gx, h.d2);
    expect(costRow(BEEF).fold_state).toBe(live.fold_state);
    const before = snapshot();
    rebuild();
    expect(snapshot()).toEqual(before);
  });

  it('[08d h1] a cooked item ticked after the day\'s first count folds raw; the one figure read for a cooked item (max_seen, S19) is the same either way', async () => {
    const h = await history();
    // SI_LATE_COOKED is not in set1 (ticked after the first count): its count folds as a raw count
    const LATE = 'SI_LATE_COOKED';
    const c = count(h.d1, LATE, 9);
    const row = costRow(LATE);
    const state = JSON.parse(row.fold_state) as ItemFoldState;
    expect(state.anchor).toEqual({ day_seq: h.d1.seq, order_seq: c.seq, qty: 9 });
    // a cooked fold of the same count: max_seen and avg_micro equal; only on_hand / anchor differ, and nothing reads
    // on_hand for a cooked item (the cooked guard reads max_seen; a cooked item is valued at close, S11)
    const asCooked = stepItemCost({ ...state, anchor: null, max_seen: null }, { kind: 'cooked_count', day_seq: h.d1.seq, order_seq: c.seq, seq: c.seq, line_no: 0, stock_unit: 'g', qty: 9 });
    expect({ max_seen: asCooked.max_seen, avg_micro: asCooked.avg_micro }).toEqual({ max_seen: row.max_seen, avg_micro: row.avg_micro });
  });

  it('[08d h1] one item on two lines of one receipt, the lines shuffled in the payload: steps carry line_no, so live = recompute = rebuild (fold order order_seq, seq, line_no)', async () => {
    const h = await history();
    // G9: BEEF twice, line 2 listed before line 1 (the payload's array order is not the fold order)
    const g9 = grn('G9', h.d2, [
      { stock_item_id: BEEF, qty: 300, price: '45000', line_no: 2 },
      { stock_item_id: BEEF, qty: 700, line_no: 1 },
    ]);
    const live = costRow(BEEF);
    const state = JSON.parse(live.fold_state) as ItemFoldState;
    // the two lines folded in line_no order: line 1 (700) then line 2 (300)
    expect(state.pending.filter((p) => p.order_seq === g9.seq).map((p) => p.qty_signed)).toEqual([700, 300]);
    // a recompute of BEEF (GX added then reversed): the stored rows folded again give the live state byte-for-byte
    const gx = grn('GX', h.d2, [{ stock_item_id: BEEF, qty: 1 }]);
    reverse(gx, h.d2);
    expect(costRow(BEEF).fold_state).toBe(live.fold_state);
    // a shuffled replay: reset, then the events applied again (catch-up) give the same tables
    const before = snapshot();
    rebuild();
    expect(snapshot()).toEqual(before);
    expect(db().prepare('SELECT line_no, qty_stock_units FROM inventory_moves WHERE event_id = ? ORDER BY line_no').raw().all(g9.event_id)).toEqual([[1, 700], [2, 300]]);
    // statements unchanged (meter): the receipt 1 + 2 × lines; the reversal 1 + 1 + 3 × 1
    const projection = inventoryProjection();
    projection.reset!(db());
    const byId = new Map(inventoryEvents().map((e) => [e.event_id, meterRead(db(), () => projection.apply(db(), e, 'catchup')).statements] as const));
    const rev = inventoryEvents().find((e) => e.event_type === 'InventoryEntryReversed' && (e.payload as { reversed_event_id: string }).reversed_event_id === gx.event_id)!;
    expect([byId.get(g9.event_id), byId.get(rev.event_id)]).toEqual([1 + 1 + 2 * 2, 1 + 1 + 1 + 1 + 3 * 1]); // ⚠️ 08 v1.4.6 E3-14: + the history read
    expect(snapshot()).toEqual(before);
  });

  it('[08d G-7] a unit change restarts the fold: rows carry the line unit; old history ignored; a flip back does not revive it; live = recompute = rebuild byte-for-byte; same statements', async () => {
    const h = await history();
    const beefG = costRow(BEEF);
    expect(beefG).toMatchObject({ on_hand_stock_units: 25_200, max_seen: 18_500, stock_unit: 'g' });
    // the owner re-units beef to pieces: 40 pieces for Rs 2 000
    const g7 = grn('G7', h.d2, [{ stock_item_id: BEEF, qty: 40, price: '200000', unit: 'piece' }]);
    expect(db().prepare('SELECT stock_unit FROM inventory_moves WHERE event_id = ?').pluck().get(g7.event_id)).toBe('piece');
    // g and piece never in one sum: on_hand 40 (not 25 240), avg from the piece line alone, max_seen 40 (not 18 500)
    const piece = { avg_micro: '5000000000', on_hand_stock_units: 40, max_seen: 40, stock_unit: 'piece', unit_from_seq: g7.seq };
    expect(costRow(BEEF)).toMatchObject(piece);
    const c = count(h.d2, BEEF, 38, { unit: 'piece' });
    expect(db().prepare('SELECT stock_unit FROM inventory_count_history WHERE event_id = ?').pluck().get(c.event_id)).toBe('piece');
    expect(costRow(BEEF)).toMatchObject({ ...piece, on_hand_stock_units: 38 });
    const pieceState = costRow(BEEF).fold_state;
    expect(JSON.parse(pieceState)).toEqual({
      avg_micro: '5000000000',
      anchor: { day_seq: h.d2.seq, order_seq: c.seq, qty: 38 },
      pending: [],
      max_seen: 40,
      stock_unit: 'piece',
      unit_from_seq: g7.seq,
      unpriced_qty: 0,
    });
    // a reversal of an old g receipt (G4, before the change): the recompute folds the piece run only
    const g4 = h.events.find((e) => e.event_type === 'GoodsReceived' && (e.payload as { grn_id: string }).grn_id === 'G4')!;
    reverse(g4, h.d2);
    expect(costRow(BEEF)).toMatchObject({ ...piece, on_hand_stock_units: 38, fold_state: pieceState });
    // a flip back to g starts a fresh run: the old g history (avg, 25 200 on hand, max_seen 18 500) stays out
    const g8 = grn('G8', h.d2, [{ stock_item_id: BEEF, qty: 1_000, price: '150000' }]);
    expect(costRow(BEEF)).toMatchObject({ avg_micro: '150000000', on_hand_stock_units: 1_000, max_seen: 1_000, stock_unit: 'g', unit_from_seq: g8.seq });
    expect((JSON.parse(costRow(BEEF).fold_state) as ItemFoldState).anchor).toBeNull();
    const live = snapshot();
    rebuild();
    expect(snapshot()).toEqual(live);
    // the flip back reversed: the recompute (unitRun) is back on the piece run, equal to the live state before it
    reverse(g8, h.d2);
    expect(costRow(BEEF)).toMatchObject({ ...piece, on_hand_stock_units: 38, fold_state: pieceState });
    const afterRev = snapshot();
    rebuild();
    expect(snapshot()).toEqual(afterRev);
    // statements per event are those of the same event in one unit
    const projection = inventoryProjection();
    projection.reset!(db());
    const byId = new Map(inventoryEvents().map((e) => [e.event_id, meterRead(db(), () => projection.apply(db(), e, 'catchup')).statements] as const));
    expect([g7, c, g8].map((e) => byId.get(e.event_id))).toEqual([1 + 1 + 2 * 1, 1 + 2 + 1, 1 + 1 + 2 * 1]);
    expect(snapshot()).toEqual(afterRev);
  });

  it.each([1, 2, 3, 4, 5, 6])('[08 #60] a random history (seed %i): live = every item recomputed = rebuild', async (seed) => {
    let x = seed * 7_919;
    const rnd = (n: number) => (x = (x * 48_271) % 2_147_483_647) % n;
    hub = await startVoids();
    useInventory();
    const items = [BEEF, PAYE, GHEE];
    const units: Record<string, 'g' | 'piece'> = {};
    const days = [currentDay()];
    const live: PosEvent[] = [];
    let k = 0;
    const lineOf = (id: string): GrnLine => ({ stock_item_id: id, qty: 1 + rnd(20) * 500, unit: units[id] ?? 'g', ...(rnd(4) === 0 ? {} : { price: String(10_000 + rnd(90) * 1_000) }) });
    for (let d = 0; d < 14; d += 1) {
      const today = days.at(-1)!;
      const pause = rnd(3) === 0; // a day nobody counts: pauses of more than 7 days come up over the seeds
      for (let i = rnd(4); i > 0; i -= 1) live.push(grn(`R${(k += 1)}`, today, [...new Set([items[rnd(3)]!, items[rnd(3)]!])].map(lineOf)));
      if (rnd(5) === 0) live.push(waste(`W${(k += 1)}`, today, 'raw', items[rnd(3)]!, 1 + rnd(900), null));
      if (rnd(12) === 0) units[items[rnd(3)]!] = rnd(2) === 0 ? 'piece' : 'g';
      if (!pause && !(seed % 2 === 0 && d > 2 && d < 12)) {
        const held = items.filter(() => rnd(3) > 0);
        const set: RequiredSet = { a_item_ids: held, cooked_item_ids: [PAYE_COOKED] };
        // now and then last night's day is counted this morning: its set freezes late
        const day = days.length > 1 && rnd(5) === 0 ? days.at(-2)! : today;
        held.forEach((id, i) => count(day, id, rnd(6) === 0 ? null : rnd(9_000), { unit: units[id] ?? 'g', ...(i === 0 ? { required_set: set } : {}) }));
      }
      if (live.length > 0 && rnd(2) === 0) {
        const [old] = live.splice(rnd(live.length), 1);
        const p = old!.payload as { business_day_id: string; lines?: Array<{ stock_item_id: string; stock_unit: 'g' | 'piece' }> };
        const day = days.find((o) => o.id === p.business_day_id)!;
        if (p.lines === undefined || rnd(2) === 0) reverse(old!, day);
        else live.push(reverseWithReplacement(old!, day, grnDraft(`R${(k += 1)}`, day, p.lines.map((l) => ({ ...lineOf(l.stock_item_id), unit: l.stock_unit })), old!.event_id))[1]);
      }
      if (rnd(3) === 0 || d === 13) {
        const before = snapshot();
        rebuild();
        expect(snapshot(), `day ${d}: rebuild`).toEqual(before);
      }
      if (d < 13) days.push(nextDay());
    }
    // every item recomputed from its rows: a receipt entered and undone leaves the figures as they were
    const figures = () => items.map((id) => { const c = costRow(id); return c === undefined ? null : { avg: c.avg_micro, on_hand: c.on_hand_stock_units, max: c.max_seen }; });
    const same = figures();
    const known = items.filter((_, i) => same[i] !== null);
    reverse(grn('LAST', days.at(-1)!, known.map((id) => ({ stock_item_id: id, qty: 1, unit: db().prepare('SELECT stock_unit FROM inventory_item_cost WHERE stock_item_id = ?').pluck().get(id) as 'g' | 'piece' }))), days.at(-1)!);
    expect(figures()).toEqual(same);
    expect(db().prepare('SELECT COUNT(*) FROM inventory_day_sets').pluck().get()).toBeGreaterThan(0);
  });
});
