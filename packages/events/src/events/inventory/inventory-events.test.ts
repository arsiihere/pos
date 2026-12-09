// 08 v1.4 Part D §10.5 test 33 (the six inventory events, §5.3 with Dp-2, Dp-5) and the §4.2 / §6 wires (P0.3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENGINE_REPLAY_EVENTS } from '../../../../engine/src/replay-events';
import {
  CloseDailySheetPayload,
  CountRecordedPayload,
  DailySheetClosedPayload,
  GoodsReceivedPayload,
  InventoryEntryReversedPayload,
  latestVersion,
  parseEvent,
  payloadSchema,
  ReceiveGoodsPayload,
  RecordCountPayload,
  RecordWastePayload,
  ReverseInventoryEntryPayload,
  ReverseInventoryEntryResult,
  TodaysCostWire,
} from '../../index.js';

const TYPES = ['GoodsReceived', 'StockTransferReceived', 'WasteRecorded', 'CountRecorded', 'InventoryEntryReversed', 'DailySheetClosed'] as const;
const STREAM_PREFIX: Record<(typeof TYPES)[number], RegExp> = {
  GoodsReceived: /^grn:/,
  StockTransferReceived: /^xfer:/,
  WasteRecorded: /^waste:/,
  CountRecorded: /^sheet:/,
  InventoryEntryReversed: /^(grn|xfer|waste):/, // the reversed event's stream (S1)
  DailySheetClosed: /^sheet:/,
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
    expect(sheet.payload.excluded).toEqual([{ stock_item_id: 'BIRYANI', reason: 'no_longer_tracked' }]);
    expect(parseEvent(JSON.parse(JSON.stringify(sheet))).payload.excluded).toEqual(sheet.payload.excluded);
    const none = { ...sheet.payload };
    delete none.excluded;
    expect(DailySheetClosedPayload.parse(none)).toEqual(none);
    expect(ok(DailySheetClosedPayload, { ...sheet.payload, excluded: [{ stock_item_id: 'BIRYANI', reason: 'archived' }] })).toBe(false);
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
});
