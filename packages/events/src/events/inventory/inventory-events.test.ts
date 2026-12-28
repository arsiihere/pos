// 08 v1.4 Part D §10.5 test 33 (the six inventory events, §5.3 with Dp-2, Dp-5) and the §4.2 / §6 wires (P0.3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENGINE_REPLAY_EVENTS } from '../../../../engine/src/replay-events';
import {
  CloseDailySheetPayload,
  CountRecordedPayload,
  DailySheetClosedPayload,
  DailySheetItem,
  GoodsReceivedPayload,
  InventoryEntryReversedPayload,
  latestVersion,
  parseEvent,
  payloadSchema,
  InventoryCountWire,
  ReceiveGoodsPayload,
  ReceiveGoodsResult,
  ReceiveTransferPayload,
  ReceiveTransferResult,
  RecordCountPayload,
  RecordCountResult,
  RecordWastePayload,
  RecordWasteResult,
  ReverseInventoryEntryPayload,
  ReverseInventoryEntryResult,
  StockTransferReceivedPayload,
  TodaysCostWire,
  WasteRecordedPayload,
} from '../../index.js';

const TYPES = ['GoodsReceived', 'StockTransferReceived', 'WasteRecorded', 'CountRecorded', 'InventoryEntryReversed', 'DailySheetClosed', 'ReceiptPriced'] as const;
const STREAM_PREFIX: Record<(typeof TYPES)[number], RegExp> = {
  GoodsReceived: /^grn:/,
  StockTransferReceived: /^xfer:/,
  WasteRecorded: /^waste:/,
  CountRecorded: /^sheet:/,
  InventoryEntryReversed: /^(grn|xfer|waste):/, // the reversed event's stream (S1)
  DailySheetClosed: /^sheet:/,
  ReceiptPriced: /^grn:/, // the receipt's own stream (08 v1.4.8 E5-1)
};

type Fixture = { stream_type: string; stream_id: string; event_type: string; schema_version: number; payload: Record<string, unknown> };
function fixture(type: string): Fixture {
  return JSON.parse(readFileSync(new URL(`../../../fixtures/${type}.v1.json`, import.meta.url), 'utf8')) as Fixture;
}
const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => schema.safeParse(v).success;

describe('[08d §5.3] inventory events v1', () => {
  it('[08d #33] one fixture per event v1 parses unchanged on stream inventory; each registered at v1', () => {
    for (const type of TYPES) {
      const f = fixture(type);
      expect(f.stream_type, type).toBe('inventory');
      expect(f.stream_id, type).toMatch(STREAM_PREFIX[type]);
      expect(f.event_type, type).toBe(type);
      expect(latestVersion(type), type).toBe(1);
      expect(ok(payloadSchema(type, 1), f.payload), type).toBe(true);
      expect(payloadSchema(type, 1).parse(f.payload), type).toEqual(f.payload);
      expect(parseEvent(JSON.parse(JSON.stringify(f))), type).toEqual(f);
      // S1: every payload carries the day it belongs to and its label
      expect(f.payload, type).toMatchObject({ business_day_id: expect.any(String), business_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    }
  });

  it('[08d #33] GoodsReceived.mode is v1-only (quick_receive; a later mode is a v2, S3)', () => {
    const base = fixture('GoodsReceived').payload;
    expect(ok(GoodsReceivedPayload, { ...base, mode: 'quick_receive' })).toBe(true);
    for (const mode of ['full_receive', 'po_receive', '', undefined]) expect(ok(GoodsReceivedPayload, { ...base, mode }), String(mode)).toBe(false);
  });

  it('[08d #33] replaces_event_id round-trips on GoodsReceived, StockTransferReceived and WasteRecorded; optional', () => {
    for (const type of ['GoodsReceived', 'StockTransferReceived', 'WasteRecorded'] as const) {
      const f = fixture(type);
      expect(f.payload, type).not.toHaveProperty('replaces_event_id');
      const replacement = { ...f, payload: { ...f.payload, replaces_event_id: '01J00000000000000000000070' } };
      expect(ok(payloadSchema(type, 1), replacement.payload), type).toBe(true);
      const back = parseEvent(JSON.parse(JSON.stringify(replacement)));
      expect(back, type).toEqual(replacement);
      expect(back.payload.replaces_event_id, type).toBe('01J00000000000000000000070');
      expect(ok(payloadSchema(type, 1), { ...f.payload, replaces_event_id: 7 }), type).toBe(false);
    }
  });

  it('[08d #33] InventoryEntryReversed has no replacement_event_id and .strict() refuses one (Dp-2)', () => {
    const base = fixture('InventoryEntryReversed').payload;
    expect(base).not.toHaveProperty('replacement_event_id');
    expect(ok(InventoryEntryReversedPayload, base)).toBe(true);
    expect(ok(InventoryEntryReversedPayload, { ...base, replacement_event_id: '01J00000000000000000000071' })).toBe(false);
    expect(ok(InventoryEntryReversedPayload, { ...base, extra: 1 })).toBe(false);
    expect(ok(InventoryEntryReversedPayload, { ...base, reversed_event_type: 'CountRecorded' })).toBe(false); // S19: moves only
    expect(ok(InventoryEntryReversedPayload, { ...base, note: '' })).toBe(false); // note 1 … 200
    expect(ok(InventoryEntryReversedPayload, { ...base, note: 'x'.repeat(201) })).toBe(false);
  });

  it('[08d #33] DailySheetClosed.period_business_day_ids has exactly one id (Dp-5)', () => {
    const base = fixture('DailySheetClosed').payload;
    expect(base.period_business_day_ids).toEqual([base.business_day_id]);
    expect(ok(DailySheetClosedPayload, base)).toBe(true);
    expect(ok(DailySheetClosedPayload, { ...base, period_business_day_ids: [] })).toBe(false);
    expect(ok(DailySheetClosedPayload, { ...base, period_business_day_ids: [base.business_day_id, 'BD0'] })).toBe(false);
  });

  it('[08d #33] CountRecorded.required_set and DailySheetClosed.excluded round-trip (v0.4 N-2, n-3); both optional', () => {
    const count = fixture('CountRecorded');
    expect(count.payload.required_set).toEqual({ a_item_ids: ['BEEF', 'GHEE', 'PAYE', 'TP-1'], cooked_item_ids: ['PAYE-COOKED'] });
    expect(ok(CountRecordedPayload, count.payload)).toBe(true);
    expect(parseEvent(JSON.parse(JSON.stringify(count))).payload.required_set).toEqual(count.payload.required_set);
    const later = { ...count.payload };
    delete later.required_set; // only on the day's first CountRecorded
    expect(CountRecordedPayload.parse(later)).toEqual(later);
    expect(ok(CountRecordedPayload, { ...count.payload, required_set: { a_item_ids: ['BEEF'] } })).toBe(false);
    // null = not counted (S9)
    expect(ok(CountRecordedPayload, { ...later, entered: null, qty_stock_units: null })).toBe(true);

    const sheet = fixture('DailySheetClosed');
    expect(sheet.payload.excluded).toEqual([{ stock_item_id: 'TP-1', reason: 'no_longer_tracked' }]);
    expect(parseEvent(JSON.parse(JSON.stringify(sheet))).payload.excluded).toEqual(sheet.payload.excluded);
    const none = { ...sheet.payload };
    delete none.excluded;
    expect(DailySheetClosedPayload.parse(none)).toEqual(none);
    expect(ok(DailySheetClosedPayload, { ...sheet.payload, excluded: [{ stock_item_id: 'TP-1', reason: 'archived' }] })).toBe(false);
  });

  it('[08d #33] the frozen shapes refuse an unknown field at every level; money and µ-minor are decimal strings', () => {
    for (const type of TYPES) expect(ok(payloadSchema(type, 1), { ...fixture(type).payload, extra: 1 }), type).toBe(false);
    const grn = fixture('GoodsReceived').payload as { lines: Record<string, unknown>[] };
    expect(ok(GoodsReceivedPayload, { ...grn, lines: [{ ...grn.lines[0], extra: 1 }] })).toBe(false);
    expect(ok(GoodsReceivedPayload, { ...grn, lines: [{ ...grn.lines[0], price_total_minor: 3330000 }] })).toBe(false);
    expect(ok(GoodsReceivedPayload, { ...grn, lines: [] })).toBe(false);
    const sheet = fixture('DailySheetClosed').payload as { items: Record<string, unknown>[] };
    expect(ok(DailySheetClosedPayload, { ...sheet, items: [{ ...sheet.items[0], extra: 1 }] })).toBe(false);
    expect(ok(DailySheetClosedPayload, { ...sheet, items: [{ ...sheet.items[0], unit_cost_micro: 155000000 }] })).toBe(false);
    expect(ok(DailySheetClosedPayload, { ...sheet, items: [{ ...sheet.items[0], unreliable_reasons: ['chain_broken'] }] })).toBe(false); // Dp-5
    const waste = fixture('WasteRecorded').payload;
    expect(ok(payloadSchema('WasteRecorded', 1), { ...waste, unit_cost_micro: '-1x' })).toBe(false);
  });

  it('[08d #33] the DailySheetClosed fixture is consistent: required = the day\'s CountRecorded.required_set; excluded ⊆ required (v0.4 n-3)', () => {
    const count = fixture('CountRecorded').payload as { business_day_id: string; required_set: { a_item_ids: string[]; cooked_item_ids: string[] } };
    for (const name of ['v1', 'latest']) {
      const sheet = JSON.parse(readFileSync(new URL(`../../../fixtures/DailySheetClosed.${name}.json`, import.meta.url), 'utf8')) as Fixture;
      const p = sheet.payload as { business_day_id: string; required: typeof count.required_set; excluded: { stock_item_id: string }[]; items: { stock_item_id: string }[] };
      expect(p.business_day_id, name).toBe(count.business_day_id);
      expect(p.required, name).toEqual(count.required_set);
      const required = new Set([...p.required.a_item_ids, ...p.required.cooked_item_ids]);
      expect(p.excluded.length, name).toBeGreaterThan(0);
      for (const e of p.excluded) expect(required.has(e.stock_item_id), `${name} ${e.stock_item_id}`).toBe(true);
      // items: the required A-items still tracked (not the excluded ones)
      const excluded = new Set(p.excluded.map((e) => e.stock_item_id));
      expect(p.items.map((i) => i.stock_item_id), name).toEqual(p.required.a_item_ids.filter((id) => !excluded.has(id)));
    }
  });

  it('[08d #33] money: price_total_minor 1 … 10¹⁰ (S5, §3.3); settings.value_minor 0 … 10⁸ (S16); variance_value_minor signed', () => {
    const grn = fixture('GoodsReceived').payload as { lines: Record<string, unknown>[] };
    const price = (v: unknown) => ok(GoodsReceivedPayload, { ...grn, lines: [{ ...grn.lines[0], price_total_minor: v }] });
    expect(price('1')).toBe(true);
    expect(price('10000000000')).toBe(true);
    // §5.3: `_minor` values are `z.string().regex(/^-?\d+$/)`; S5 / §3.3 give the range 1 … 10¹⁰ — a leading zero is in both
    for (const v of ['01', '0010000000000']) expect(price(v), v).toBe(true);
    for (const v of ['0', '-0', '-1', '-3330000', '10000000001', '1.5', '', ' 1']) expect(price(v), v).toBe(false);

    const xfer = fixture('StockTransferReceived').payload as { lines: Record<string, unknown>[] };
    expect(ok(StockTransferReceivedPayload, { ...xfer, lines: [{ ...xfer.lines[0], unit_cost_micro: '0' }] })).toBe(true);
    const sheet = fixture('DailySheetClosed').payload as { items: Record<string, unknown>[]; settings: Record<string, unknown> };
    expect(ok(DailySheetItem, { ...sheet.items[0], variance_qty: -400, variance_value_minor: '-62000', variance_flag: 'under', flag: 'under' })).toBe(true);
    expect(ok(DailySheetClosedPayload, { ...sheet, settings: { ...sheet.settings, value_minor: '0' } })).toBe(true);
    expect(ok(DailySheetClosedPayload, { ...sheet, settings: { ...sheet.settings, value_minor: '100000000' } })).toBe(true);
    for (const v of ['-50000', '100000001']) expect(ok(DailySheetClosedPayload, { ...sheet, settings: { ...sheet.settings, value_minor: v } }), v).toBe(false);
    for (const v of ['00', '050000', '-0']) expect(ok(DailySheetClosedPayload, { ...sheet, settings: { ...sheet.settings, value_minor: v } }), v).toBe(true);
  });

  it('[08d P0.3] DailySheetClosed quantities: §5.3 "quantities are `number` (≤ 10⁹)", §5.2 INTEGER; no lower bound; null only where S13 says', () => {
    const sheet = fixture('DailySheetClosed').payload as { items: Record<string, unknown>[] };
    const item = sheet.items[0] as Record<string, unknown>;
    const QTYS = ['opening', 'received', 'transfer_in', 'user_waste', 'closing', 'closing_raw', 'closing_cooked_equiv', 'sold', 'comp', 'void_waste', 'staff_meal', 'theoretical_usage', 'sold_after_count_qty'];
    for (const f of QTYS) {
      expect(ok(DailySheetItem, { ...item, [f]: 1_000_000_000 }), `${f} 10^9`).toBe(true);
      expect(ok(DailySheetItem, { ...item, [f]: -1 }), `${f} -1`).toBe(true); // the spec states no lower bound
      expect(ok(DailySheetItem, { ...item, [f]: 1_000_000_001 }), `${f} 10^9+1`).toBe(false);
      expect(ok(DailySheetItem, { ...item, [f]: 1.5 }), `${f} 1.5`).toBe(false);
      expect(ok(DailySheetItem, { ...item, [f]: null }), `${f} null`).toBe(f === 'opening'); // S13: opening may be null
    }
  });

  it('[08d P0.3] no range the spec does not state: line_no, from_label, coverage_bp', () => {
    const grn = fixture('GoodsReceived').payload as { lines: Record<string, unknown>[] };
    const xfer = fixture('StockTransferReceived').payload as { lines: Record<string, unknown>[] };
    for (const n of [0, 21, 1000]) {
      expect(ok(GoodsReceivedPayload, { ...grn, lines: [{ ...grn.lines[0], line_no: n }] }), `grn line_no ${n}`).toBe(true);
      expect(ok(StockTransferReceivedPayload, { ...xfer, lines: [{ ...xfer.lines[0], line_no: n }] }), `xfer line_no ${n}`).toBe(true);
    }
    // §3.3 "Lines per command: 1 … 20" is the array length, kept
    expect(ok(GoodsReceivedPayload, { ...grn, lines: Array.from({ length: 21 }, (_, i) => ({ ...grn.lines[0], line_no: i + 1, stock_item_id: `I${i}` })) })).toBe(false);
    // S8: from_label ≤ 40, no minimum
    expect(ok(StockTransferReceivedPayload, { ...xfer, from_label: '' })).toBe(true);
    expect(ok(StockTransferReceivedPayload, { ...xfer, from_label: 'x'.repeat(41) })).toBe(false);
    expect(ok(ReceiveTransferPayload, { from_label: '', lines: [{ stock_item_id: 'TP-1', unit_name: 'g', qty_num: 1 }] })).toBe(true);
    expect(ok(ReceiveTransferPayload, { from_label: 'x'.repeat(41), lines: [{ stock_item_id: 'TP-1', unit_name: 'g', qty_num: 1 }] })).toBe(false);
    const sheet = fixture('DailySheetClosed').payload;
    for (const bp of [-1, 10_001]) expect(ok(DailySheetClosedPayload, { ...sheet, coverage_bp: bp }), `coverage_bp ${bp}`).toBe(true);
    expect(ok(DailySheetClosedPayload, { ...sheet, coverage_bp: 9_500.5 })).toBe(false);
  });

  it('[08d #33] cross-field: cooked waste freezes no cost (S11, §5.3 "raw only"); unit_cost_micro null ⇔ unit_cost_source null (S6 todaysCost, S8 "null / null", S13)', () => {
    const waste = fixture('WasteRecorded').payload;
    const cooked = { ...waste, stage: 'cooked', stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 6, qty_stock_units: 6 };
    expect(ok(WasteRecordedPayload, { ...cooked, unit_cost_micro: null, unit_cost_source: null })).toBe(true);
    expect(ok(WasteRecordedPayload, cooked)).toBe(false); // cooked with the raw fixture's cost
    expect(ok(WasteRecordedPayload, { ...cooked, unit_cost_micro: null, unit_cost_source: 'mwa' })).toBe(false);
    expect(ok(WasteRecordedPayload, { ...waste, unit_cost_micro: null, unit_cost_source: null })).toBe(true); // raw, no cost
    expect(ok(WasteRecordedPayload, { ...waste, unit_cost_micro: null })).toBe(false);
    expect(ok(WasteRecordedPayload, { ...waste, unit_cost_source: null })).toBe(false);
    expect(ok(WasteRecordedPayload, { ...waste, extra: 1, unit_cost_micro: null, unit_cost_source: null })).toBe(false); // still .strict()

    const xfer = fixture('StockTransferReceived').payload as { lines: Record<string, unknown>[] };
    expect(ok(StockTransferReceivedPayload, { ...xfer, lines: [{ ...xfer.lines[0], unit_cost_source: null }] })).toBe(false);
    expect(ok(StockTransferReceivedPayload, { ...xfer, lines: [{ ...xfer.lines[1], unit_cost_source: 'menu' }] })).toBe(false);

    const sheet = fixture('DailySheetClosed').payload as { items: Record<string, unknown>[] };
    expect(ok(DailySheetItem, { ...sheet.items[0], unit_cost_micro: null, unit_cost_source: null, variance_value_minor: null })).toBe(true);
    expect(ok(DailySheetItem, { ...sheet.items[0], unit_cost_micro: null })).toBe(false);
    expect(ok(DailySheetItem, { ...sheet.items[0], unit_cost_source: null })).toBe(false);
    expect(ok(DailySheetClosedPayload, { ...sheet, items: [{ ...sheet.items[0], unit_cost_source: null }] })).toBe(false);
    expect(ok(DailySheetItem, { ...sheet.items[0], extra: 1 })).toBe(false); // still .strict()
  });

  it('[08d #33] stock_unit (G-7 b) is required on every inventory event line, g | ml | piece; reversals and command wires carry none', () => {
    const grn = fixture('GoodsReceived').payload as { lines: Record<string, unknown>[] };
    const xfer = fixture('StockTransferReceived').payload as { lines: Record<string, unknown>[] };
    const sheet = fixture('DailySheetClosed').payload as { items: Record<string, unknown>[] };
    const waste = fixture('WasteRecorded').payload;
    const count = fixture('CountRecorded').payload;
    expect(grn.lines.map((l) => l.stock_unit)).toEqual(['g', 'g']);
    expect(xfer.lines.map((l) => l.stock_unit)).toEqual(['g', 'g']);
    expect(sheet.items.map((i) => i.stock_unit)).toEqual(['g', 'g', 'g']);
    expect(waste.stock_unit).toBe('g');
    expect(count.stock_unit).toBe('piece');
    const without = (o: Record<string, unknown>): Record<string, unknown> => {
      const c = { ...o };
      delete c.stock_unit;
      return c;
    };
    const cases: [string, (u: unknown) => boolean][] = [
      ['GoodsReceived', (u) => ok(GoodsReceivedPayload, { ...grn, lines: [u === undefined ? without(grn.lines[0]) : { ...grn.lines[0], stock_unit: u }] })],
      ['StockTransferReceived', (u) => ok(StockTransferReceivedPayload, { ...xfer, lines: [u === undefined ? without(xfer.lines[0]) : { ...xfer.lines[0], stock_unit: u }] })],
      ['WasteRecorded', (u) => ok(WasteRecordedPayload, u === undefined ? without(waste) : { ...waste, stock_unit: u })],
      ['CountRecorded', (u) => ok(CountRecordedPayload, u === undefined ? without(count) : { ...count, stock_unit: u })],
      ['DailySheetClosed', (u) => ok(DailySheetClosedPayload, { ...sheet, items: [u === undefined ? without(sheet.items[0]) : { ...sheet.items[0], stock_unit: u }] })],
    ];
    for (const [type, parses] of cases) {
      for (const u of ['g', 'ml', 'piece']) expect(parses(u), `${type} ${u}`).toBe(true);
      for (const u of [undefined, null, 'kg', '', 'G']) expect(parses(u), `${type} ${String(u)}`).toBe(false);
    }
    // InventoryEntryReversed has no lines: it gets nothing (.strict() refuses one)
    expect(ok(InventoryEntryReversedPayload, { ...fixture('InventoryEntryReversed').payload, stock_unit: 'g' })).toBe(false);
    // command wires never carry it: the hub fills it from the snapshot at record time
    const line = { stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 1, qty_den: 1 };
    expect(ok(ReceiveGoodsPayload, { lines: [line] })).toBe(true);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, stock_unit: 'g' }] })).toBe(false);
  });

  it('[08d #33] no engine replay list holds an inventory event (C3: the engine never reads the stream)', () => {
    for (const list of Object.values(ENGINE_REPLAY_EVENTS)) for (const type of TYPES) expect(list as readonly string[]).not.toContain(type);
  });
});

describe('[08d P0.3] inventory wires (§4.2, §6)', () => {
  const line = { stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 185, qty_den: 10, piece_count: 92, price_total_minor: '3330000' };

  it('[08d P0.3] TodaysCostWire: µ-minor as a decimal string, source mwa | menu, display_per kg | l | piece', () => {
    const cost = { unit_cost_micro: '180000000', source: 'mwa', display_per: { unit: 'kg', minor: '180000' } };
    expect(ok(TodaysCostWire, cost)).toBe(true);
    expect(TodaysCostWire.parse(cost)).toEqual(cost);
    expect(ok(TodaysCostWire, { ...cost, unit_cost_micro: 180000000 })).toBe(false);
    expect(ok(TodaysCostWire, { ...cost, source: 'grn' })).toBe(false);
    expect(ok(TodaysCostWire, { ...cost, display_per: { unit: 'g', minor: '180' } })).toBe(false);
    // §5.3: µ-minor and _minor values are `z.string().regex(/^-?\d+$/)`
    expect(ok(TodaysCostWire, { ...cost, unit_cost_micro: '-5', display_per: { unit: 'kg', minor: '-5' } })).toBe(true);
    for (const v of ['1.5', '', '1e6']) {
      expect(ok(TodaysCostWire, { ...cost, unit_cost_micro: v }), v).toBe(false);
      expect(ok(TodaysCostWire, { ...cost, display_per: { unit: 'kg', minor: v } }), v).toBe(false);
    }
  });

  it('[08d P0.3] ReceiveGoods: qty_den defaults to 1; 1 … 20 lines, one per item; price 1 … 10¹⁰ as a string', () => {
    expect(ok(ReceiveGoodsPayload, { lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 12 }] })).toBe(true);
    expect(ReceiveGoodsPayload.parse({ lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 12 }] })).toEqual({ lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 12, qty_den: 1 }] });
    expect(ok(ReceiveGoodsPayload, { lines: [line] })).toBe(true);
    expect(ok(ReceiveGoodsPayload, { lines: [] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: [line, line] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: Array.from({ length: 21 }, (_, i) => ({ ...line, stock_item_id: `I${i}` })) })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, price_total_minor: '0' }] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, price_total_minor: '10000000000' }] })).toBe(true);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, price_total_minor: '10000000001' }] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, qty_num: 0 }] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, qty_den: 1_000_001 }] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { lines: [{ ...line, piece_count: 100_001 }] })).toBe(false);
    expect(ok(ReceiveGoodsPayload, { supplier_name_freetext: 'x'.repeat(61), lines: [line] })).toBe(false);
  });

  it('[08d P0.3] RecordWaste: business_day_id only with stage cooked (Dp-4); reason other needs a note', () => {
    const waste = { stage: 'cooked', stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 6, reason: 'spoiled' };
    expect(ok(RecordWastePayload, waste)).toBe(true);
    expect(ok(RecordWastePayload, { ...waste, business_day_id: 'BD1' })).toBe(true);
    expect(ok(RecordWastePayload, { ...waste, stage: 'raw', stock_item_id: 'GHEE', unit_name: 'g', business_day_id: 'BD1' })).toBe(false);
    expect(ok(RecordWastePayload, { ...waste, stage: 'raw', stock_item_id: 'GHEE', unit_name: 'g' })).toBe(true);
    expect(ok(RecordWastePayload, { ...waste, reason: 'other' })).toBe(false);
    expect(ok(RecordWastePayload, { ...waste, reason: 'other', note: 'rats' })).toBe(true);
    // §3.3: "Waste `reason = 'other'` without `note`" → 400; "any `note` ≤ 200" — a note present is a note (no trim)
    for (const note of ['', '  ']) {
      expect(ok(RecordWastePayload, { ...waste, reason: 'other', note }), JSON.stringify(note)).toBe(true);
      expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo', replacement: { ...waste, reason: 'other', note } }), JSON.stringify(note)).toBe(true);
    }
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo', replacement: { ...waste, reason: 'other' } })).toBe(false);
    expect(ok(RecordWastePayload, { ...waste, reason: 'other', note: 'x'.repeat(201) })).toBe(false);
  });

  it('[08d P0.3] result wires: qty_stock_units ≤ 10⁹ (§5.3, §3.3)', () => {
    const big = 1_000_000_001;
    const line = { stock_item_id: 'PAYE', qty_stock_units: 1_000_000_000, todays_cost: null };
    expect(ok(ReceiveGoodsResult, { grn_id: 'G1', lines: [line] })).toBe(true);
    expect(ok(ReceiveGoodsResult, { grn_id: 'G1', lines: [{ ...line, qty_stock_units: big }] })).toBe(false);
    expect(ok(ReceiveTransferResult, { transfer_id: 'T1', lines: [{ ...line, qty_stock_units: big }] })).toBe(false);
    expect(ok(RecordWasteResult, { waste_id: 'W1', qty_stock_units: 1_000_000_000, unit_cost: null })).toBe(true);
    expect(ok(RecordWasteResult, { waste_id: 'W1', qty_stock_units: big, unit_cost: null })).toBe(false);
    const counted = { stock_item_id: 'BEEF', qty_stock_units: 1_000_000_000, superseded: false };
    expect(ok(RecordCountResult, { business_day_id: 'BD1', counts: [counted] })).toBe(true);
    expect(ok(RecordCountResult, { business_day_id: 'BD1', counts: [{ ...counted, qty_stock_units: null }] })).toBe(true);
    expect(ok(RecordCountResult, { business_day_id: 'BD1', counts: [{ ...counted, qty_stock_units: big }] })).toBe(false);
    const cw = { qty_stock_units: 1_000_000_000, is_estimated: false, counted_by_name: null, counted_at: 1 };
    expect(ok(InventoryCountWire, cw)).toBe(true);
    expect(ok(InventoryCountWire, { ...cw, qty_stock_units: big })).toBe(false);
  });

  it('[08d P0.3] RecordCount: business_day_id optional on the wire (Dp-12: the screen always sends it); qty null = not counted, 0 allowed', () => {
    const entry = { stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 0 } };
    expect(ok(RecordCountPayload, { business_day_id: 'BD1', entries: [entry] })).toBe(true);
    expect(RecordCountPayload.parse({ business_day_id: 'BD1', entries: [entry] })).toEqual({ business_day_id: 'BD1', entries: [{ ...entry, qty: { ...entry.qty, qty_den: 1 }, is_estimated: false }] });
    expect(ok(RecordCountPayload, { entries: [{ stock_item_id: 'BEEF', qty: null }] })).toBe(true);
    expect(ok(RecordCountPayload, { entries: [entry, entry] })).toBe(false);
    expect(ok(RecordCountPayload, { entries: [{ ...entry, qty: { unit_name: 'kg', qty_num: -1 } }] })).toBe(false);
  });

  it('[08d P0.3] ReverseInventoryEntry: note 1 … 200; replacement of one command shape; result has replacement_ref, no replacement_event_id (Dp-2)', () => {
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo' })).toBe(true);
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: '' })).toBe(false);
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo', replacement: { lines: [line] } })).toBe(true);
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo', replacement: { from_label: 'CK', lines: [{ stock_item_id: 'TP-1', unit_name: 'g', qty_num: 2400 }] } })).toBe(true);
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo', replacement: { stage: 'raw', stock_item_id: 'GHEE', unit_name: 'g', qty_num: 400, reason: 'spoiled' } })).toBe(true);
    // a replacement waste takes the reversed event's day, never its own
    expect(ok(ReverseInventoryEntryPayload, { event_id: 'E1', note: 'typo', replacement: { stage: 'cooked', stock_item_id: 'P', unit_name: 'piece', qty_num: 1, reason: 'burnt', business_day_id: 'BD1' } })).toBe(false);
    const result = { reversed_event_id: 'E1', replacement_ref: { grn_id: 'G2' }, items: [{ stock_item_id: 'PAYE', todays_cost: null }] };
    expect(ReverseInventoryEntryResult.parse(result)).toEqual(result);
    expect(ReverseInventoryEntryResult.parse({ ...result, replacement_event_id: 'E2' })).not.toHaveProperty('replacement_event_id');
    expect(ok(ReverseInventoryEntryResult, { ...result, replacement_ref: { event_id: 'E2' } })).toBe(false);
  });

  it('[08d P0.3] CloseDailySheet takes no supersedes / note (Dp-7)', () => {
    expect(ok(CloseDailySheetPayload, { business_day_id: 'BD1' })).toBe(true);
    expect(ok(CloseDailySheetPayload, { business_day_id: 'BD1', confirm_moves_after_count: true })).toBe(true);
    expect(ok(CloseDailySheetPayload, { business_day_id: 'BD1', supersedes: 'E1' })).toBe(false);
    expect(ok(CloseDailySheetPayload, { business_day_id: 'BD1', note: 'n' })).toBe(false);
    expect(ok(CloseDailySheetPayload, {})).toBe(false);
  });

  it('[08e #81] E5-1: a receipt with and without its bill; ReceiptPriced takes an amount away with null, and nothing unknown', () => {
    const grn = fixture('GoodsReceived').payload as { lines: Record<string, unknown>[] };
    const bill = { bill_total_minor: '5250000', rounded: true, confirm_bill_difference: true, already_counted: true };
    expect(ok(GoodsReceivedPayload, { ...grn, ...bill, lines: [{ ...grn.lines[0], confirm_large_price: true }] })).toBe(true);
    for (const bad of [{ bill_total_minor: '0' }, { bill_total_minor: '10000000001' }, { rounded: false }, { already_counted: false }]) expect(ok(GoodsReceivedPayload, { ...grn, ...bad }), JSON.stringify(bad)).toBe(false);

    const p = fixture('ReceiptPriced').payload as { lines: Record<string, unknown>[] };
    expect(ok(payloadSchema('ReceiptPriced', 1), { ...p, lines: [], bill_total_minor: null, rounded: undefined })).toBe(true);
    for (const bad of [{ extra: 1 }, { note: '' }, { lines: [{ ...p.lines[0], price_total_minor: undefined }] }, { lines: Array.from({ length: 21 }, (_, i) => ({ ...p.lines[0], line_no: i })) }])
      expect(ok(payloadSchema('ReceiptPriced', 1), { ...p, ...bad }), JSON.stringify(bad).slice(0, 60)).toBe(false);
  });
});
