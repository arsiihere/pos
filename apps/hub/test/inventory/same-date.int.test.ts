// 08 v1.4 Part D §6.7, S1 (stream `sheet:<business_day_id>`), C1 (business_day_id is the key, business_date only its
// label), §10.2 test 18: two business days with one `business_date` → two sheets, two stream ids, two `daily_sheets`
// rows; the second day's previous business day is the first (Dp-5: its sheet gives the opening). D§11 step 13; 08d
// plan c1.
import { DailySheetClosedPayload, type BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { openDay } from '../voids/fixtures';
import { KIT_STOCK } from './fixtures/bills';
import { closeSheetDay, currentBusinessDayId, SHEET_A_ITEMS, SHEET_STOCK_UNITS, sheetMenu, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

let n = 0;
const cid = (p: string) => `${p}-${(n += 1)}`;
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const close = (who: Who, business_day_id: string): Promise<Reply> => post(kit!.hub, who, 'close-daily-sheet', 'CloseDailySheet', { business_day_id }, cid('close'));
function countAll(business_day_id: string, beef: number): Promise<Reply> {
  const entries = [...SHEET_A_ITEMS, SX.payeCooked].map((id) => ({ stock_item_id: id, qty: { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: id === SX.beef ? beef : 0 } }));
  return post(kit!.hub, kit!.storeKeeper, 'record-count', 'RecordCount', { business_day_id, entries }, cid('count'));
}

describe('[08d #18] two business days with one business_date', () => {
  it('[08d #18] → two sheets on two streams (sheet:<business_day_id>), two daily_sheets rows, one label; the second opens from the first', async () => {
    kit = await startSheetKit();
    ok(await countAll(kit.business_day_id, 5_000));
    const d1 = await closeSheetDay(kit);
    openDay(kit.hub, { menu: sheetMenu() as BranchConfig, stock: KIT_STOCK }); // the same date: a second business day
    const d2 = currentBusinessDayId(kit.hub);
    expect(d2).not.toBe(d1.business_day_id);
    kit.business_day_id = d2;
    ok(await countAll(d2, 3_000));
    const d2Closed = await closeSheetDay(kit);
    expect(d2Closed.business_date).toBe(d1.business_date);

    const r1 = ok(await close(kit.manager, d1.business_day_id));
    const r2 = ok(await close(kit.manager, d2));
    const events = (
      kit.hub.deps.db.prepare(`SELECT event_id, stream_id, payload FROM events WHERE event_type = 'DailySheetClosed' ORDER BY seq`).all() as Array<{ event_id: string; stream_id: string; payload: string }>
    ).map((e) => ({ ...e, payload: DailySheetClosedPayload.parse(JSON.parse(e.payload)) }));
    expect(events.map((e) => e.stream_id)).toEqual([`sheet:${d1.business_day_id}`, `sheet:${d2}`]);
    expect(events.map((e) => e.payload.business_day_id)).toEqual([d1.business_day_id, d2]);
    expect(events.map((e) => e.payload.business_date)).toEqual([d1.business_date, d1.business_date]);
    expect(events.map((e) => e.payload.period_business_day_ids)).toEqual([[d1.business_day_id], [d2]]);
    expect([r1.result?.['event_id'], r2.result?.['event_id']]).toEqual(events.map((e) => e.event_id));
    const rows = kit.hub.deps.db.prepare('SELECT business_day_id, business_date, event_id FROM daily_sheets ORDER BY day_seq').all();
    expect(rows).toEqual([
      { business_day_id: d1.business_day_id, business_date: d1.business_date, event_id: events[0]?.event_id },
      { business_day_id: d2, business_date: d1.business_date, event_id: events[1]?.event_id },
    ]);
    // Dp-5: d2's previous business day is d1 (same label), whose sheet gives beef's opening
    const beef = events[1]?.payload.items.find((i) => i.stock_item_id === SX.beef);
    expect(beef).toMatchObject({ opening: 5_000, closing: 3_000, actual_usage: 2_000 });
  });
});
