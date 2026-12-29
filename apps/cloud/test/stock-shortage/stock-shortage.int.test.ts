import type { OwnerShortage } from '@pos/domain';
import type { StockShortageData } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { owner } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { inventoryFixture, type InventoryFixture } from '../inventory/fixtures';
import { doc, setSync, store } from '../owner-view/reads-helpers';

// 16 v0.2 K-5 to K-5b, K-8, K-9; tests K-T4 to K-T7 (the cloud's half): one branch's last 14 business dates.
const T = 1_761_000_000_000;
const MIN = 60_000;

describe('16 v0.2 stock shortage', () => {
  let cloud: TestCloud;
  let counter: ReturnType<typeof pgCounter>;
  let fx: InventoryFixture;
  let here: string;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    fx = await inventoryFixture(cloud);
    here = fx.lakeCity;
  });

  const shortage = (more: Partial<OwnerShortage> = {}): OwnerShortage => ({
    closed_at: 9, items: 3, limits: { pct_bp: 300, value_minor: 50_000 }, value_minor: 336_000, count: 1,
    top: [{ stock_item_id: fx.ids.beef, qty: 2_400, stock_unit: 'g', value_minor: 336_000 }],
    unreliable: [{ stock_item_id: fx.ids.ghee, reason: 'sales_after_count' }], under: 0, ...more,
  });
  /** the hub pushed this day; `s` undefined = a hub that does not know the key */
  const push = (id: string, date: string, s: OwnerShortage | null | undefined, o: { seq?: number; open?: boolean; generation?: number } = {}) =>
    store(cloud, fx.f.tenantId, doc(here, { id, date, ...(o.seq === undefined ? {} : { seq: o.seq }) }, (d) => {
      if (s !== undefined) d.shortage = s;
      d.meta.closed = o.open !== true;
    }), o.generation);
  const get = (branch: string, token?: string) => cloud.app.inject({ method: 'GET', url: `/v1/admin/stock-shortage?branch_id=${branch}`, headers: owner(fx.f, token ?? fx.f.tokenFor([...fx.f.branches])).headers });
  const read = async (): Promise<StockShortageData> => {
    const r = await get(here);
    expect(r.statusCode, r.body).toBe(200);
    return r.json().data as StockShortageData;
  };
  const states = async () => (await read()).days.map((d) => [d.business_day_id, d.state]);

  it('[K-T4, K-T5] the state of each day, the newest first, the shortage as the hub sent it', async () => {
    await push('OLD', '2026-12-23', undefined);
    await push('SKIPPED', '2026-12-24', null);
    await push('SHEET', '2026-12-25', shortage());
    await push('CLOSED', '2026-12-26', null);
    await push('OPEN', '2026-12-27', null, { open: true });
    const data = await read();
    expect(data).toMatchObject({ branch_id: here, has_items: true, not_live_since: null });
    expect(data.days.map((d) => [d.business_day_id, d.state, d.shortage])).toEqual([
      ['OPEN', 'open', null], ['CLOSED', 'no_sheet', null], ['SHEET', 'sheet', shortage()], ['SKIPPED', 'no_sheet_late', null], ['OLD', 'unknown', null],
    ]);
    expect(data.names).toEqual({ [fx.ids.beef]: 'Beef', [fx.ids.ghee]: 'Ghee' });
  });

  it('[K-T4] two sessions on one date stand apart with their number; the last 14 dates; 3 statements', async () => {
    for (let n = 1; n <= 16; n += 1) await push(`D${n}`, `2026-12-${String(n).padStart(2, '0')}`, null, { seq: n * 10 });
    await push('D16b', '2026-12-16', shortage(), { seq: 165 });
    const { days } = await read();
    expect(counter.count).toBe(3);
    expect(days.slice(0, 3).map((d) => [d.business_day_id, d.session_no, d.state])).toEqual([['D16b', 2, 'sheet'], ['D16', 1, 'no_sheet_late'], ['D15', null, 'no_sheet_late']]);
    expect(new Set(days.map((d) => d.business_date)).size).toBe(14);
  });

  it('[K-5] a replaced hub: its days without a sheet stay so, and a day it never closed is not known', async () => {
    await push('A', '2026-12-25', null);
    await push('B', '2026-12-26', null, { open: true });
    await setSync(cloud, fx.f.tenantId, here, { generation: 2, last_push_at: T, last_hub_time: T });
    expect(await states()).toEqual([['B', 'unknown'], ['A', 'no_sheet_late']]);
  });

  it("[K-T7] offline as 07 has it: when the branch last reported, on its own clock", async () => {
    await push('A', '2026-12-26', null, { open: true });
    const sync = { last_push_at: T - 2 * MIN, last_hub_time: 77, open_business_day_id: 'A', open_as_of: 77 };
    await setSync(cloud, fx.f.tenantId, here, sync);
    expect((await read()).not_live_since).toBeNull();
    await setSync(cloud, fx.f.tenantId, here, { ...sync, last_push_at: T - 4 * MIN });
    expect((await read()).not_live_since).toBe(77);
  });

  it('[K-T7] no items to count every day; a branch that sent nothing yet', async () => {
    expect(await read()).toMatchObject({ has_items: true, days: [], names: {} });
    await cloud.pool.query('UPDATE stock_items SET archived_at = 1 WHERE is_a_item');
    expect((await read()).has_items).toBe(false);
  });

  it("[K-T6] another branch's person is refused; an archived item keeps its name", async () => {
    await push('A', '2026-12-26', shortage());
    await cloud.pool.query('UPDATE stock_items SET archived_at = 1 WHERE stock_item_id = $1', [fx.ids.beef]);
    expect((await read()).names[fx.ids.beef]).toBe('Beef');
    await cloud.pool.query('UPDATE owner_users SET allowed_branch_ids = $2 WHERE user_id = $1', [fx.f.userId, [fx.f.branches[1]]]);
    const r = await get(here, fx.f.tokenFor([fx.f.branches[1]]));
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'BRANCH_NOT_FOUND']);
    expect((await get(fx.f.other.branchId)).statusCode).toBe(404);
  });
});
