// 08 v1.4 Part D §6.7, S14, S20, §10.2 test 17 — what the pilot keeps of it. ⚠️ Changed by 08d v1.0.1 (Dp-7): the
// correction itself (manager recount after the sheet → out of date → close with `supersedes` + note, the superseded costs
// kept, `INVENTORY_SHEET_CLOSED`) is 08d-3's and not built. What stays: a day holding a sheet is never closed again — a
// second close is `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'has_sheet' }` for everyone (manager and owner too), and the
// command takes no `supersedes` / `note` (`.strict()` → `400 VALIDATION_FAILED`); the first sheet stays untouched.
// D§11 step 13; 08d plan c1.
import { DailySheetClosedPayload } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { closeSheetDay, SHEET_A_ITEMS, SHEET_STOCK_UNITS, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

let n = 0;
const close = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(kit!.hub, who, 'close-daily-sheet', 'CloseDailySheet', payload, `corr-${(n += 1)}`);

const sheets = () =>
  (kit!.hub.deps.db.prepare(`SELECT event_id, payload FROM events WHERE event_type = 'DailySheetClosed' ORDER BY seq`).all() as Array<{ event_id: string; payload: string }>).map((r) => ({
    event_id: r.event_id,
    payload: DailySheetClosedPayload.parse(JSON.parse(r.payload)),
  }));

describe('[08d #17] no correction in the pilot (Dp-7): a sheeted day is never closed again', () => {
  it('[08d #17] after the sheet a recount is refused, a second close → 409 has_sheet for the manager and the owner, `supersedes` / `note` → 400; the first sheet stays', async () => {
    kit = await startSheetKit();
    const entries = [...SHEET_A_ITEMS, SX.payeCooked].map((id) => ({ stock_item_id: id, qty: { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: id === SX.beef ? 4_000 : 0 } }));
    const counted = await post(kit.hub, kit.storeKeeper, 'record-count', 'RecordCount', { business_day_id: kit.business_day_id, entries }, 'corr-count-1');
    expect(counted.status, JSON.stringify(counted.error)).toBe(200);
    const day = await closeSheetDay(kit);
    const first = await close(kit.manager, { business_day_id: day.business_day_id });
    expect(first.status, JSON.stringify(first.error)).toBe(200);

    // the manager's recount after the sheet: refused (the S20 "out of date" path is 08d-3's)
    const recount = await post(kit.hub, kit.manager, 'record-count', 'RecordCount', { business_day_id: day.business_day_id, entries: [{ stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 3_000 } }] }, 'corr-count-2');
    expect([recount.status, recount.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);

    for (const who of [kit.manager, kit.owner]) {
      const again = await close(who, { business_day_id: day.business_day_id });
      expect([again.status, again.error], who.staffId).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);
    }
    const all = sheets();
    expect(all).toHaveLength(1);
    const corr = await close(kit.manager, { business_day_id: day.business_day_id, supersedes: all[0]!.event_id, note: 'beef recount' });
    expect([corr.status, corr.error?.code]).toEqual([400, 'VALIDATION_FAILED']);

    const after = sheets();
    expect(after).toHaveLength(1);
    expect(after[0]!.payload).not.toHaveProperty('supersedes');
    expect(after[0]!.payload.items.find((i) => i.stock_item_id === SX.beef)).toMatchObject({ closing: 4_000, cost_from: 'close' });
    expect(kit.hub.deps.db.prepare('SELECT event_id, supersedes, out_of_date FROM daily_sheets WHERE business_day_id = ?').get(day.business_day_id)).toEqual({
      event_id: all[0]!.event_id,
      supersedes: null,
      out_of_date: 0,
    });
  });
});
