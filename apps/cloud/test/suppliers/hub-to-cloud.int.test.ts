/// <reference lib="dom" />
// 14 v0.3 §9 T-1: a real hub writes, its own push goes to the real cloud over HTTP, and the owner reads the same rows,
// balances and bills as the tablet. T-1b: a door supplier comes back to the hub in its next snapshot.
import type { AddressInfo } from 'node:net';
import type { OwnerLoweredData, OwnerStatementData, OwnerSuppliersData, SuppliersOwedResponse, SupplierStatementResponse } from '@pos/events';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { httpOwnerSyncClient } from '../../../hub/src/owner-view/cloud-client';
import { pushOwnerDays } from '../../../hub/src/owner-view/push';
import { currentConfigEntry, swapBranchConfig } from '../../../hub/src/sync/branch-config-holder';
import { post } from '../../../hub/test/billing/fixtures';
import { startSheetKit, SX, type SheetKit } from '../../../hub/test/inventory/fixtures/sheet';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { reset } from '../owner-view/helpers';

let cloud: TestCloud;
let f: RestaurantFixture;
let kit: SheetKit;
let n = 0;
beforeAll(async () => {
  cloud = await createTestCloud();
  await cloud.app.listen({ host: '127.0.0.1', port: 0 });
  f = await restaurantFixture(cloud);
  kit = await startSheetKit();
});
afterAll(async () => {
  swapBranchConfig(null);
  await kit.hub.close();
  await cloud.close();
});

const snapshotToHub = async () => {
  const r = await cloud.app.inject({ method: 'GET', url: '/v1/sync/config?config_version=0&directory_version=0', headers: { authorization: `Bearer ${f.branchKey}` } });
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, suppliers: r.json().data.config.snapshot.suppliers } });
};
async function send(route: string, type: string, payload: object): Promise<Record<string, unknown>> {
  kit.hub.clock.advance(1_000);
  const r = await post(kit.hub, kit.manager, route, type, payload as never, `h2c-${(n += 1)}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result as never;
}
const hubGet = async <T>(path: string): Promise<T> => {
  const who = kit.manager;
  const r = await kit.hub.app.inject({ method: 'GET', url: `/queries/${path}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().data as T;
};
const cloudGet = async <T>(path: string): Promise<T> => {
  const r = await cloud.app.inject({ method: 'GET', url: `/v1/admin/suppliers${path}`, headers: owner(f).headers });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().data as T;
};

it('[T-1] the owner’s statement and list say what the tablet says, line for line, petty cash joined with them (15 O-33)', async () => {
  const here = f.branches[0];
  const made = await cloud.app.inject({ method: 'POST', url: '/v1/admin/suppliers', headers: owner(f).headers, payload: { branch_id: here, name: 'Karim Meat', phone: null, cadence: 'daily', late_after_days: 1 } });
  const { supplier_id: s } = made.json().data.supplier as { supplier_id: string };
  await snapshotToHub();
  const date = kit.business_date;
  const lines = (amount: number | null) => [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2, confirm_large: true, ...(amount === null ? {} : { price_total_minor: String(amount), confirm_large_price: true }) }];
  await send('receive-goods', 'ReceiveGoods', { lines: lines(14_000), supplier_id: s, settle: 'later' });
  await send('receive-goods', 'ReceiveGoods', { lines: lines(null), supplier_id: s, settle: 'later' });
  const bill = await send('add-supplier-bill', 'AddSupplierBill', { supplier_id: s, date, amount_minor: 2_600, what: 'Gas cylinder' });
  const seen = () => kit.hub.deps.db.prepare('SELECT COALESCE(MAX(seq), 0) FROM supplier_lines WHERE supplier_id = ?').pluck().get(s) as number;
  await send('record-supplier-payment', 'RecordSupplierPayment', { supplier_id: s, source: 'owner', amount_minor: 20_000, paid_on: date, seen_seq: seen(), confirm_advance: true, note: 'given at the shop' });
  await send('undo-supplier-entry', 'UndoSupplierEntry', { entry_id: bill['bill_id'] ?? bill['entry_id'], note: 'written twice' });
  await send('add-supplier', 'AddSupplier', { name: 'Bashir Chickpeas' });
  // 15 v0.3 O-31, O-33: 4,000 of the delivery came from petty cash; a second join is taken back
  const delivery = kit.hub.deps.db.prepare("SELECT bill_id FROM supplier_bills WHERE kind = 'delivery' AND amount_minor = 14000").pluck().get() as string;
  await send('record-petty-cash', 'RecordPettyCash', { kind: 'in', amount_minor: 100_000, category_id: 'other' });
  const cash = await send('record-petty-cash', 'RecordPettyCash', { kind: 'out', amount_minor: 4_000, category_id: 'supplies' });
  const join = (join_id: string, seen_left_minor: number, amount_minor: number) =>
    send('join-petty-cash', 'JoinPettyCash', { join_id, entry_id: cash['entry_id'], seen_left_minor, parts: [{ bill_id: delivery, amount_minor }], rest_other: false, confirm_advance: true });
  await join('JOIN1', 4_000, 3_000);
  await join('JOIN2', 1_000, 1_000);
  await send('unjoin-petty-cash', 'UnjoinPettyCash', { join_id: 'JOIN2', note: 'wrong delivery' });

  const generation = (await reset(cloud, f.branchKey)).json().data.generation as number;
  const { db } = kit.hub.deps;
  db.prepare("INSERT OR REPLACE INTO owner_sync_state (k, generation, status, status_at, last_ok_at) VALUES (1, ?, 'ok', 1, NULL)").run(generation);
  const client = httpOwnerSyncClient(`http://127.0.0.1:${(cloud.app.server.address() as AddressInfo).port}`, f.branchKey);
  await pushOwnerDays({ db, clock: kit.hub.clock, client, suppliers: true }, { id: null, current: false });

  type Row = SupplierStatementResponse['rows'][number];
  const figures = ({ line_id, kind, date: on, debt_minor, balance_minor, amount_minor, bill_id, settle, source, reason, what, note, undone, paid, undoes, written_on }: Row) => ({
    line_id, kind, on, debt_minor, balance_minor, amount_minor, bill_id, settle, source, reason, what, note, undone, paid, undoes, written_on,
  });
  const q = `from=${date}&to=${date}`;
  const [hub, own] = [await hubGet<SupplierStatementResponse>(`supplier-statement?supplier_id=${s}&${q}`), await cloudGet<OwnerStatementData>(`/statement?branch_id=${here}&supplier_id=${s}&${q}`)];
  expect(hub.rows.length).toBeGreaterThanOrEqual(8);
  expect(own.rows.filter((r) => r.kind === 'petty').map((r) => [r.debt_minor, r.undone])).toEqual([[-3_000, false], [-1_000, true]]);
  expect(own.rows.map(figures)).toEqual(hub.rows.map(figures));
  expect(own).toMatchObject({ before_minor: hub.before_minor, after_minor: hub.after_minor, balance_minor: -9_000 });
  expect(hub.balance_minor).toBe(-9_000);
  expect(own.bills).toEqual(hub.bills.map(({ bill_id, date: d, amount_minor, open_minor, state, late }) => ({ bill_id, date: d, amount_minor, open_minor, state, late })));

  const lowered = await cloudGet<OwnerLoweredData>(`/lowered?branch_id=${here}&${q}`);
  expect(lowered.rows.filter((r) => r.what === 'joined').map((r) => r.amount_minor).sort()).toEqual([1_000, 3_000]);

  const [tablet, page] = [await hubGet<SuppliersOwedResponse>('suppliers-owed'), await cloudGet<OwnerSuppliersData>(`?branch_id=${here}`)];
  expect(page.state).toBe('ok');
  expect(page).toMatchObject({ total_owed_minor: tablet.total_owed_minor, total_advance_minor: tablet.total_advance_minor });
  expect(page.suppliers.map((x) => [x.name, x.balance_minor, x.cadence])).toEqual([['Bashir Chickpeas', 0, null], ['Karim Meat', -9_000, 'daily']]);
  await snapshotToHub();
  expect(currentConfigEntry()!.config.suppliers!.map((x) => x.name).sort()).toEqual(['Bashir Chickpeas', 'Karim Meat']);
});
