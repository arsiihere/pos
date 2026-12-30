// 16 v0.2 K-1, K-6, K-7; tests K-T2, K-T4, K-T7, K-T8 (the hub's half): the day's closed sheet in the owner document, and
// when the worker takes the day again. Real commands and real days on the sheet kit.
import { foldOwnerDay, type OwnerDay } from '@pos/domain';
import { OwnerDaySchemaV1, type DailySheetClosedPayload } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { hubTime } from '../../src/lib/hub-time';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { OWNER_PICK_SQL, ownerWorker } from '../../src/owner-view/worker';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { appendSheet, closeSheetDay, nextSheetDay, openNextSheetDay, SHEET_A_ITEMS, SHEET_STOCK_UNITS, sheetItem, startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
beforeEach(async () => {
  kit = await startSheetKit();
  let generation = 0;
  kit.hub.deps.ownerSyncClient = { reset: async () => ({ kind: 'ok', generation: (generation += 1) }), push: async () => ({ kind: 'offline' }) };
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit.hub.close();
});

type Day = { business_day_id: string; business_date: string };
const db = () => kit.hub.deps.db;
const tick = async () => (await ownerWorker(kit.hub.app).tick()).closed;
const stored = (d: Day): OwnerDay => JSON.parse(db().prepare('SELECT doc_json FROM owner_days WHERE business_day_id = ?').pluck().get(d.business_day_id) as string) as OwnerDay;
const warn = vi.fn();
const read = (d: Day) => readOwnerInputs(kit.hub.deps.ownerReadDb, branchConfig()!, d.business_day_id, { now: kit.hub.clock.branchNow(), utc_offset_ms: hubTime(kit.hub.clock).utc_offset_ms, log: { warn } as never });
const doc = async (d: Day): Promise<OwnerDay> => OwnerDaySchemaV1.parse(foldOwnerDay((await read(d))!.inputs));
const over = (id: string, qty: number, value: string, more: Partial<DailySheetClosedPayload['items'][number]> = {}) =>
  sheetItem(id, { variance_qty: qty, variance_value_minor: value, variance_flag: 'over', flag: 'over', unreliable_reasons: [], unit_cost_micro: '160000000', unit_cost_source: 'menu', ...more });

let n = 0;
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function sheet(d: Day, beef: number): Promise<void> {
  const entries = [...SHEET_A_ITEMS, SX.payeCooked].map((id) => ({ stock_item_id: id, qty: { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: id === SX.beef ? beef : 0 }, is_estimated: false }));
  ok(await post(kit.hub, kit.storeKeeper, 'record-count', 'RecordCount', { business_day_id: d.business_day_id, entries }, `ow-${(n += 1)}`));
  ok(await post(kit.hub, kit.manager, 'close-daily-sheet', 'CloseDailySheet', { business_day_id: d.business_day_id }, `ow-${(n += 1)}`));
}

describe('[16 K-1, K-7] the document', () => {
  it('[K-T4, K-T8] no sheet: null, also while the day is open; closed by the real command: the figures of its own event', async () => {
    const open = { business_day_id: kit.business_day_id, business_date: kit.business_date };
    expect((await doc(open)).shortage).toBeNull();
    const d1 = await closeSheetDay(kit);
    expect((await doc(d1)).shortage).toBeNull();
    await sheet(d1, 10_003);
    expect((await doc(d1)).shortage).toMatchObject({ items: 5, count: 0, value_minor: 0, unreliable: SHEET_A_ITEMS.map((id) => ({ stock_item_id: id, reason: 'baseline' })).sort((a, b) => (a.stock_item_id < b.stock_item_id ? -1 : 1)) });

    await openNextSheetDay(kit);
    const d2 = await closeSheetDay(kit);
    await sheet(d2, 0);
    const event = JSON.parse(db().prepare("SELECT payload FROM events WHERE event_type = 'DailySheetClosed' ORDER BY seq DESC LIMIT 1").pluck().get() as string) as DailySheetClosedPayload;
    const beef = event.items.find((i) => i.stock_item_id === SX.beef)!;
    expect(beef).toMatchObject({ flag: 'over', variance_qty: 10_003, variance_value_minor: '1600480' });
    const s = (await doc(d2)).shortage!;
    expect(s).toMatchObject({ count: 1, value_minor: 1_600_480, top: [{ stock_item_id: SX.beef, qty: 10_003, stock_unit: 'g', value_minor: 1_600_480 }] });
    expect(s.limits).toEqual({ pct_bp: event.settings.pct_bp, value_minor: Number(event.settings.value_minor) });
    expect(s.closed_at).toBe(db().prepare('SELECT closed_at FROM daily_sheets WHERE business_day_id = ?').pluck().get(d2.business_day_id));
  });

  it("[K-T7] the sheet's two warnings; [K-T2] a big doubted value stays on the hub", async () => {
    const d = await closeSheetDay(kit);
    appendSheet(kit.hub, d, { payload: { items: [over(SX.beef, 2_400, '336000', { unpriced_qty: 5 }), sheetItem(SX.ghee, { variance_qty: 9, variance_value_minor: '777777', opening_doubt: ['used_after_count'], unreliable_reasons: [] })], uncalculated: [{ kind: 'dish', id: null, name: 'X', unit: 'piece', qty: 3, reason: 'no_recipe' }] } });
    const document = await doc(d);
    expect(document.shortage).toMatchObject({ top: [{ stock_item_id: SX.beef, unpriced: true, maybe_left_out: true }], unreliable: [{ stock_item_id: SX.ghee, reason: 'opening_used_after' }] });
    expect(JSON.stringify(document)).not.toContain('777777');
  });

  it('a sheet that gives no exact number: the day goes without the key, and the money still arrives', async () => {
    const d = await closeSheetDay(kit);
    appendSheet(kit.hub, d, { payload: { items: [over(SX.beef, 1, '9007199254740993')] } });
    const document = await doc(d);
    expect(document).not.toHaveProperty('shortage');
    expect(document.meta.closed).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('one statement more for a closed day, none for an open one', async () => {
    const run = async (d: Day) => {
      await read(d);
      const counter = statementCounter(kit.hub.deps.ownerReadDb);
      await read(d);
      return counter.count;
    };
    expect(await run({ business_day_id: kit.business_day_id, business_date: kit.business_date })).toBe(23); // ⚠️ 15 v0.3 O-37: + the purchases; ⚠️ 17 v0.4 C-T13: + the forms
    const d = await closeSheetDay(kit);
    appendSheet(kit.hub, d);
    expect(await run(d)).toBe(15);
  });
});

describe('[16 K-6, K-T4] the worker', () => {
  it('sheets closed late are taken before the older refreshes, one day per tick, the first closed first; then never again', async () => {
    const d1 = (await nextSheetDay(kit)).closed;
    const d2 = (await nextSheetDay(kit)).closed;
    const d3 = await closeSheetDay(kit);
    const ids = [d1, d2, d3].map((d) => d.business_day_id);
    for (let i = 0; i < 3; i += 1) await tick(); // each has a document
    expect([d1, d2, d3].map((d) => stored(d).shortage)).toEqual([null, null, null]);

    kit.hub.clock.advance(60_000);
    db().prepare('UPDATE owner_days SET built_at = 5 WHERE business_day_id = ?').run(d1.business_day_id); // the oldest refresh
    appendSheet(kit.hub, d2); // d1 is skipped: it can not be closed any more
    appendSheet(kit.hub, d3);
    expect([await tick(), await tick()]).toEqual([ids[1], ids[2]]);
    expect([d1, d2, d3].map((d) => stored(d).shortage?.items ?? null)).toEqual([null, 5, 5]);
    expect(await tick()).toBe(ids[0]);
  });

  it('after a day closed since its document, a day without one and an older version', async () => {
    const [d1, d2] = [(await nextSheetDay(kit)).closed, (await nextSheetDay(kit)).closed];
    for (let i = 0; i < 2; i += 1) await tick();
    appendSheet(kit.hub, d1);
    db().prepare('UPDATE owner_days SET schema_version = 0 WHERE business_day_id = ?').run(d2.business_day_id);
    expect([await tick(), await tick()]).toEqual([d2.business_day_id, d1.business_day_id]);
  });

  it('the pick reads no sheet (each is 100 KB and more), only the index of the events', () => {
    const plan = (db().prepare(`EXPLAIN QUERY PLAN ${OWNER_PICK_SQL}`).all({ open: null, version: 1 }) as { detail: string }[]).map((r) => r.detail);
    expect(plan.filter((d) => d.includes('daily_sheets'))).toEqual([]);
    expect(plan.some((d) => /SEARCH s USING COVERING INDEX/.test(d)), plan.join('\n')).toBe(true);
  });
});
