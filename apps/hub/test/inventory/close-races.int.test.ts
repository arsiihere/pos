// 08 v1.4 Part D §10.3 races (08d-2 cases: #24, #26, #27), S14, S20, §6.4, §6.7, with the v1.0.1 patch (Dp-5: one-day
// period, a previous day without a sheet → baseline; Dp-7: a sheeted day refuses counts and reversals for everyone, no
// re-close — races 24 / 26 lose their sheeted-day manager branches). 08d plan t2, written by a session that wrote none
// of the hub code (lane H c1, h5). Real hub through the 08d sheet kit (fixtures/sheet.ts, P0.6): real commands over HTTP
// (POST /commands/*), the boot's projections; nothing mocked.
//
// How a race is run (as t1's races.int.test.ts and 08c's sale-cost-races.int.test.ts): better-sqlite3 is synchronous and
// the hub has one writer. Each case runs rounds of four modes. The two same-tick modes are the true race: both commands
// are issued in one tick (either first), both requests in flight together before either commits (asserted), the winner
// observed. The two forced-order modes are sequential, not a race: the second command is issued only once the first has
// committed its event, so each commit order is pinned and certainly covered. Each round starts on a fresh kit. No timing
// asserts.
import { DailySheetClosedPayload } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { closeSheetDay, openNextSheetDay, SHEET_A_ITEMS, SHEET_STOCK_UNITS, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ------------------------------------------------------------------------------------------------ helpers

const db = () => kit!.hub.deps.db;
type Day = { business_day_id: string; business_date: string };
const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};
const scalar = (sql: string, ...args: unknown[]): number => (db().prepare(sql).pluck().get(...args) as number | null) ?? 0;
const maxSeq = () => scalar('SELECT MAX(seq) FROM events');
const committed = (type: string, since: number) => scalar('SELECT COUNT(*) FROM events WHERE event_type = ? AND seq > ?', type, since) > 0;

let cmdSeq = 0;
const send = (who: Who, path: string, type: string, payload: Record<string, unknown>): Promise<Reply> => {
  cmdSeq += 1;
  return post(kit!.hub, who, path, type, payload, `close-race-${path}-${cmdSeq}`);
};

/** RecordCount of every A-item and PAYE-COOKED in its stock unit on `day` (0 unless given in `qty`). */
const countAll = (who: Who, day: Day, qty: Partial<Record<string, number>> = {}): Promise<Reply> =>
  send(who, 'record-count', 'RecordCount', {
    business_day_id: day.business_day_id,
    entries: [...SHEET_A_ITEMS, SX.payeCooked].map((id) => ({ stock_item_id: id, qty: { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: qty[id] ?? 0 }, is_estimated: false })),
  });
const countBeef = (who: Who, day: Day, grams: number): Promise<Reply> =>
  send(who, 'record-count', 'RecordCount', { business_day_id: day.business_day_id, entries: [{ stock_item_id: SX.beef, qty: { unit_name: SHEET_STOCK_UNITS[SX.beef]!, qty_num: grams }, is_estimated: false }] });
const closeSheet = (who: Who, day: Day): Promise<Reply> => send(who, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: day.business_day_id });

type SheetRow = { event_id: string; seq: number; stream_id: string; payload: DailySheetClosedPayload };
const sheets = (): SheetRow[] =>
  (db().prepare(`SELECT event_id, seq, stream_id, payload FROM events WHERE event_type = 'DailySheetClosed' ORDER BY seq`).all() as Array<Omit<SheetRow, 'payload'> & { payload: string }>).map((r) => ({
    ...r,
    payload: DailySheetClosedPayload.parse(JSON.parse(r.payload)),
  }));
const beefOf = (s: SheetRow) => {
  const i = s.payload.items.find((x) => x.stock_item_id === SX.beef);
  expect(i, `beef on the sheet of ${s.payload.business_day_id}`).toBeDefined();
  return i!;
};
const daySeq = (business_day_id: string) => scalar(`SELECT seq FROM events WHERE event_id = ? AND event_type = 'BusinessDayOpened'`, business_day_id);

const MODES = ['same_tick_a_first', 'same_tick_b_first', 'a_built_first', 'b_built_first'] as const;
type Mode = (typeof MODES)[number];
/** 8 rounds: every mode twice. */
const ROUNDS = MODES.length * 2;

/**
 * Runs `a` and `b` as `mode` says (t1's helper). Same-tick modes (the race): both issued in one tick, and no event
 * committed by the time both are issued, so both requests are in flight together. Forced-order modes (sequential, pin
 * the commit order): issue the first, wait (setImmediate turns, no clock) until it has committed `marker` after `since`,
 * then issue the second.
 */
async function race(mode: Mode, a: () => Promise<Reply>, aMarker: string, b: () => Promise<Reply>, bMarker: string): Promise<[Reply, Reply]> {
  if (mode === 'same_tick_a_first' || mode === 'same_tick_b_first') {
    const since = maxSeq();
    let pa: Promise<Reply>;
    let pb: Promise<Reply>;
    if (mode === 'same_tick_a_first') {
      pa = a();
      pb = b();
    } else {
      pb = b();
      pa = a();
    }
    expect(maxSeq(), `${mode}: nothing committed while both requests are issued`).toBe(since);
    return Promise.all([pa, pb]);
  }
  const built = async (first: () => Promise<Reply>, marker: string, second: () => Promise<Reply>): Promise<[Reply, Reply]> => {
    const since = maxSeq();
    const p1 = first();
    for (let i = 0; i < 10_000 && !committed(marker, since); i += 1) await new Promise((r) => setImmediate(r));
    expect(committed(marker, since), `${mode}: ${marker} committed before the second command`).toBe(true);
    const p2 = second();
    return [await p1, await p2];
  };
  if (mode === 'a_built_first') return built(a, aMarker, b);
  const [rb, ra] = await built(b, bMarker, a);
  return [ra, rb];
}

// ================================================================================================================ #24

describe('[08d #24, D§10.3] CloseDailySheet ∥ a late RecordCount on the same day', () => {
  it('[08d #24] the manager closes day D while the store keeper recounts beef on D, 8 rounds, both orders: the writer serialises; a count before the sheet is in it, a count after the sheet → 409 has_sheet and nothing appended', { timeout: 120_000 }, async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      kit = await startSheetKit();
      const mode = MODES[round % MODES.length]!;
      // day D: every required item counted (beef 5 000 g), then the business day closed (D+1 not opened): closable
      ok(await countAll(kit.storeKeeper, kit, { [SX.beef]: 5_000 }), 'RecordCount (all)');
      const day = await closeSheetDay(kit);
      const since = maxSeq();
      // a = the manager closes D; b = the store keeper's late recount of beef on D (7 000 g)
      const [close, late] = await race(mode, () => closeSheet(kit!.manager, day), 'DailySheetClosed', () => countBeef(kit!.storeKeeper, day, 7_000), 'CountRecorded');
      ok(close, `round ${round} (${mode}): CloseDailySheet`);

      const all = sheets();
      expect(all, `round ${round}: one sheet`).toHaveLength(1);
      const sheet = all[0]!;
      expect(sheet.stream_id).toBe(`sheet:${day.business_day_id}`);
      expect((close.result as { event_id: string }).event_id).toBe(sheet.event_id);
      const lateCounts = db().prepare(`SELECT seq, actor_id FROM events WHERE event_type = 'CountRecorded' AND seq > ?`).all(since) as Array<{ seq: number; actor_id: string }>;
      // never a count of D committed after D's sheet
      expect(lateCounts.filter((c) => c.seq > sheet.seq), `round ${round}: no CountRecorded after the sheet`).toEqual([]);

      if (late.status === 200) {
        // the count committed first: the sheet is closed on it (S9: the later count of the day wins)
        expect(lateCounts, `round ${round}`).toHaveLength(1);
        expect(lateCounts[0]!.actor_id).toBe(kit.storeKeeper.staffId);
        expect(lateCounts[0]!.seq).toBeLessThan(sheet.seq);
        expect(late.result).toMatchObject({ business_day_id: day.business_day_id, counts: [{ stock_item_id: SX.beef, qty_stock_units: 7_000, superseded: true }] });
        expect(beefOf(sheet).closing_raw, `round ${round}: the sheet saw the recount`).toBe(7_000);
        expect(scalar('SELECT qty_stock_units FROM inventory_counts WHERE business_day_id = ? AND stock_item_id = ?', day.business_day_id, SX.beef)).toBe(7_000);
        outcomes.push(`${mode}:count-first`);
      } else {
        // the sheet committed first: the count is refused (Dp-7, for everyone) and nothing of it lands
        expect([late.status, late.error], `round ${round} (${mode})`).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);
        expect(lateCounts).toEqual([]);
        expect(beefOf(sheet).closing_raw, `round ${round}: the sheet kept the first count`).toBe(5_000);
        expect(scalar('SELECT qty_stock_units FROM inventory_counts WHERE business_day_id = ? AND stock_item_id = ?', day.business_day_id, SX.beef)).toBe(5_000);
        expect(scalar('SELECT COUNT(*) FROM inventory_count_history WHERE stock_item_id = ?', SX.beef)).toBe(1);
        outcomes.push(`${mode}:sheet-first`);
      }
      // Dp-7: on the sheeted day a manager's recount is refused too (no sheeted-day manager branch in the pilot)
      const mgr = await countBeef(kit.manager, day, 6_000);
      expect([mgr.status, mgr.error], `round ${round}: manager after the sheet`).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);
      expect(scalar(`SELECT COUNT(*) FROM events WHERE event_type = 'CountRecorded' AND seq > ?`, sheet.seq)).toBe(0);
      await kit.hub.close();
      kit = undefined;
    }
    // the forced-order modes pin each commit order
    expect(outcomes).toContain('a_built_first:sheet-first');
    expect(outcomes).toContain('b_built_first:count-first');
  });
});

// ================================================================================================================ #26

describe('[08d #26, D§10.3] ReverseInventoryEntry ∥ CloseDailySheet', () => {
  // Dp-7: in the pilot only the store keeper branch stays — a reversal after the sheet → 409 has_sheet for everyone (no
  // sheeted-day manager reversal, no out_of_date sheet).
  it('[08d #26] the store keeper reverses his beef receipt of D while the manager closes D, 8 rounds, both orders: one wins; reversal first → the sheet is closed without the receipt; sheet first → the reversal 409 has_sheet, nothing appended, the receipt stays in the sheet', { timeout: 120_000 }, async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      kit = await startSheetKit();
      const mode = MODES[round % MODES.length]!;
      // day D: the store keeper receives 2 kg beef, every required item counted (beef 1 500 g), the business day closed
      // (D+1 not opened): closable, and the receipt reversible (no sheet yet)
      ok(await send(kit.storeKeeper, 'receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }] }), 'ReceiveGoods');
      const receipts = db().prepare(`SELECT event_id FROM events WHERE event_type = 'GoodsReceived'`).pluck().all() as string[];
      expect(receipts, 'one receipt').toHaveLength(1);
      const receipt = receipts[0]!;
      ok(await countAll(kit.storeKeeper, kit, { [SX.beef]: 1_500 }), 'RecordCount (all)');
      const day = await closeSheetDay(kit);
      const since = maxSeq();
      const reverse = (who: Who) => send(who, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: receipt, note: 'wrong delivery' });
      // a = the manager closes D; b = the store keeper reverses his own receipt of D
      const [close, rev] = await race(mode, () => closeSheet(kit!.manager, day), 'DailySheetClosed', () => reverse(kit!.storeKeeper), 'InventoryEntryReversed');
      ok(close, `round ${round} (${mode}): CloseDailySheet`);

      const all = sheets();
      expect(all, `round ${round}: one sheet`).toHaveLength(1);
      const sheet = all[0]!;
      expect(sheet.stream_id).toBe(`sheet:${day.business_day_id}`);
      expect((close.result as { event_id: string }).event_id).toBe(sheet.event_id);
      const reversals = db().prepare(`SELECT seq, actor_id, stream_id FROM events WHERE event_type = 'InventoryEntryReversed' AND seq > ?`).all(since) as Array<{
        seq: number;
        actor_id: string;
        stream_id: string;
      }>;
      // never a reversal of D committed after D's sheet
      expect(reversals.filter((r) => r.seq > sheet.seq), `round ${round}: no InventoryEntryReversed after the sheet`).toEqual([]);
      const reversedLines = () => scalar('SELECT COUNT(*) FROM inventory_moves WHERE event_id = ? AND reversed = 1', receipt);
      expect(beefOf(sheet).closing_raw).toBe(1_500);

      if (rev.status === 200) {
        // the reversal committed first: the sheet is closed without the receipt
        expect(reversals, `round ${round}`).toHaveLength(1);
        expect(reversals[0]!.actor_id).toBe(kit.storeKeeper.staffId);
        expect(reversals[0]!.seq).toBeLessThan(sheet.seq);
        expect(rev.result).toMatchObject({ reversed_event_id: receipt });
        expect(reversedLines(), `round ${round}: the receipt's line is reversed`).toBe(1);
        expect(beefOf(sheet).received, `round ${round}: the sheet saw the reversal`).toBe(0);
        outcomes.push(`${mode}:reversal-first`);
      } else {
        // the sheet committed first: the reversal is refused (Dp-7) and nothing of it lands
        expect([rev.status, rev.error], `round ${round} (${mode})`).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);
        expect(reversals).toEqual([]);
        expect(reversedLines()).toBe(0);
        expect(beefOf(sheet).received, `round ${round}: the sheet kept the receipt`).toBe(2_000);
        // Dp-7: the manager (close-daily-sheet, listed device) is refused too on the sheeted day
        const mgr = await reverse(kit.manager);
        expect([mgr.status, mgr.error], `round ${round}: manager after the sheet`).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);
        outcomes.push(`${mode}:sheet-first`);
      }
      expect(scalar(`SELECT COUNT(*) FROM events WHERE event_type = 'InventoryEntryReversed' AND seq > ?`, sheet.seq)).toBe(0);
      expect(scalar('SELECT COUNT(*) FROM daily_sheets')).toBe(1);
      await kit.hub.close();
      kit = undefined;
    }
    // the forced-order modes pin each commit order
    expect(outcomes).toContain('a_built_first:sheet-first');
    expect(outcomes).toContain('b_built_first:reversal-first');
  });
});

// ================================================================================================================ #27

describe('[08d #27, D§10.3] two managers close D−1 and D at once', () => {
  it('[08d #27] the manager closes D−1 while the owner closes D, 8 rounds, both orders: serialised; D−1 first → both sheets, D opens on D−1\'s closing; D first → D−1 refused 409 later_sheet, D baseline', { timeout: 180_000 }, async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      kit = await startSheetKit();
      const mode = MODES[round % MODES.length]!;
      // D−1: counted (beef 4 000 g), closed; D: counted (beef 3 000 g), closed; neither sheeted
      ok(await countAll(kit.storeKeeper, kit, { [SX.beef]: 4_000 }), 'RecordCount D−1');
      const dPrev = await closeSheetDay(kit);
      await openNextSheetDay(kit);
      ok(await countAll(kit.storeKeeper, kit, { [SX.beef]: 3_000 }), 'RecordCount D');
      const d = await closeSheetDay(kit);
      expect(daySeq(dPrev.business_day_id)).toBeLessThan(daySeq(d.business_day_id));

      // a = the manager closes D−1; b = the owner closes D
      const [prev, cur] = await race(mode, () => closeSheet(kit!.manager, dPrev), 'DailySheetClosed', () => closeSheet(kit!.owner, d), 'DailySheetClosed');
      ok(cur, `round ${round} (${mode}): CloseDailySheet D`);
      const all = sheets();
      // serialised: sheets commit in business-day order, never an earlier day's sheet after a later day's
      for (let i = 1; i < all.length; i += 1) expect(daySeq(all[i]!.payload.business_day_id), `round ${round}: sheet order`).toBeGreaterThan(daySeq(all[i - 1]!.payload.business_day_id));
      const sheetD = all.find((s) => s.payload.business_day_id === d.business_day_id);
      expect(sheetD, `round ${round}: D's sheet`).toBeDefined();
      expect(sheetD!.payload.period_business_day_ids).toEqual([d.business_day_id]);
      expect(beefOf(sheetD!).closing_raw).toBe(3_000);

      if (prev.status === 200) {
        // D−1 first: two sheets; D's opening is D−1's closing (Dp-5: the previous business day has a sheet)
        expect(all.map((s) => s.payload.business_day_id), `round ${round}`).toEqual([dPrev.business_day_id, d.business_day_id]);
        expect(beefOf(all[0]!).closing_raw).toBe(4_000);
        expect(beefOf(sheetD!).opening, `round ${round}: D opens on D−1's closing`).toBe(4_000);
        expect(beefOf(sheetD!).unreliable_reasons).not.toContain('baseline');
        outcomes.push(`${mode}:prev-first`);
      } else {
        // D first: D−1 refused, nothing appended for it; D closed as baseline (its previous business day has no sheet)
        expect([prev.status, prev.error], `round ${round} (${mode})`).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: dPrev.business_day_id, reason: 'later_sheet' } }]);
        expect(all.map((s) => s.payload.business_day_id), `round ${round}`).toEqual([d.business_day_id]);
        expect(beefOf(sheetD!).opening).toBeNull();
        expect(beefOf(sheetD!).unreliable_reasons).toContain('baseline');
        expect(scalar('SELECT COUNT(*) FROM daily_sheets WHERE business_day_id = ?', dPrev.business_day_id)).toBe(0);
        outcomes.push(`${mode}:d-first`);
      }
      expect(scalar('SELECT COUNT(*) FROM daily_sheets')).toBe(all.length);
      await kit.hub.close();
      kit = undefined;
    }
    // the forced-order modes pin each commit order
    expect(outcomes).toContain('a_built_first:prev-first');
    expect(outcomes).toContain('b_built_first:d-first');
  });
});
