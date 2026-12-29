// 14 v0.3 P-32, P-34, §9 T-14, T-15 (hub side): the suppliers' entries go up with the days, in order, each until confirmed.
import { gunzipSync } from 'node:zlib';
import { OwnerPushRequest, SupplierPushAdded, SupplierPushLine, type SupplierAck, type SupplierStatementResponse } from '@pos/events';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { localDate } from '../../src/commands/open-business-day';
import type { OwnerSyncClient } from '../../src/owner-view/cloud-client';
import { OWNER_PUSH_PACK_BYTES, pushOwnerDays } from '../../src/owner-view/push';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { closeSheetDay, openNextSheetDay, startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
let sent: Array<{ bytes: number; body: OwnerPushRequest; lines: SupplierPushLine[] }>;
let answer: 'take' | 'refuse' | 'lost' | 'old cloud';
const db = () => kit.hub.deps.db;

const client: OwnerSyncClient = {
  reset: async () => ({ kind: 'unavailable' }),
  async push(gz) {
    const body = OwnerPushRequest.parse(JSON.parse(gunzipSync(gz).toString()));
    const lines = body.suppliers!.lines.map((l) => SupplierPushLine.parse(l));
    sent.push({ bytes: gz.length, body, lines });
    if (answer === 'lost') return { kind: 'offline' };
    const ack: SupplierAck = answer === 'refuse' ? null : { up_to: lines.at(-1)?.line_id ?? null };
    return { kind: 'ok', data: { status: 'ok', results: [], ...(answer === 'old cloud' ? {} : { supplier_ack: ack }) } };
  },
};
const push = () => pushOwnerDays({ db: db(), clock: kit.hub.clock, client, suppliers: true }, { id: null, current: false });
const generation = (g: number) => db().prepare("INSERT INTO owner_sync_state (k, generation, status, status_at, last_ok_at) VALUES (1, ?, 'ok', 1, NULL) ON CONFLICT (k) DO UPDATE SET generation = excluded.generation").run(g);
const suppliers = (list: Array<{ supplier_id: string; name: string }>) => {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, suppliers: list.map((s) => ({ ...s, cadence: null, late_after_days: null, active: true })) } });
};
let n = 0;
async function send(route: string, type: string, payload: unknown, who = kit.manager): Promise<Record<string, unknown>> {
  const r = await post(kit.hub, who, route, type, payload as never, `sp-${(n += 1)}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result as never;
}

beforeEach(async () => {
  kit = await startSheetKit();
  db().prepare('DELETE FROM owner_sync_state').run();
  db().prepare('DELETE FROM owner_days').run();
  generation(4);
  suppliers([{ supplier_id: 'A', name: 'Karim Meat' }]);
  sent = [];
  answer = 'take';
});
afterEach(async () => {
  swapBranchConfig(null);
  await kit.hub.close();
});

it('[P-32, P-34] a new supplier and its line go up once; words without a phone number, the bank reference never', async () => {
  const { supplier_id } = (await send('add-supplier', 'AddSupplier', { name: 'Bashir Chickpeas' })) as { supplier_id: string };
  await send('add-supplier-bill', 'AddSupplierBill', { supplier_id, date: kit.business_date, amount_minor: 500, what: 'Gas 0300 1234567' });
  await send('record-supplier-payment', 'RecordSupplierPayment', { supplier_id: 'A', source: 'bank', amount_minor: 900, paid_on: kit.business_date, reference: 'REF-SECRET', seen_seq: 0, confirm_advance: true, note: 'call 0300-1234567 later' });
  const counter = statementCounter(db());
  await push();
  expect(counter.count).toBe(6); // pending, the suppliers' 3, the ack, the status
  const { body, lines } = sent[0]!;
  expect(body.suppliers!.added.map((a) => SupplierPushAdded.parse(a))).toEqual([{ supplier_id, name: 'Bashir Chickpeas' }]);
  expect(lines.map((l) => [l.kind, l.debt_minor, l.what, l.note, l.written_on])).toEqual([
    ['bill', 500, 'Gas', null, kit.business_date],
    ['paid', -900, null, 'call later', kit.business_date],
  ]);
  expect(body.suppliers!.head).toBe(lines.at(-1)!.line_id);
  expect(JSON.stringify(body)).not.toMatch(/REF-SECRET|1234567/);

  // confirmed: nothing twice; the supplier goes until the snapshot has it
  await push();
  expect(sent[1]!.lines).toEqual([]);
  expect(sent[1]!.body.suppliers).toMatchObject({ added: [{ supplier_id }], head: body.suppliers!.head });
  suppliers([{ supplier_id: 'A', name: 'Karim Meat' }, { supplier_id, name: 'Bashir Chickpeas' }]);
  await push();
  expect(sent[2]!.body.suppliers!.added).toEqual([]);
});

it('[P-33, P7-11] the reason of a lowered and of an undone delivery goes up with its line, without a phone number', async () => {
  const { event_id } = (await send('receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, confirm_large: true, price_total_minor: '22000', confirm_large_price: true }], supplier_id: 'A', settle: 'later' }, kit.storeKeeper)) as { event_id?: string; bill_id: string } & Record<string, string>;
  const id = event_id ?? (db().prepare("SELECT receipt_event_id FROM supplier_bills").pluck().get() as string);
  await send('price-receipt', 'PriceReceipt', { event_id: id, seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: '20900', confirm_large_price: true }], note: 'sour milk 0300 1234567' }, kit.storeKeeper);
  await send('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: id, note: 'never came' }, kit.storeKeeper);
  await push();
  expect(sent[0]!.lines.map((l) => [l.kind, l.note])).toEqual([['delivery', null], ['amount_changed', 'sour milk'], ['undone', 'never came']]);
});

it('[P-33, P7-30] "already paid" given to a delivery without a supplier goes up with its reason, also when its amount comes later', async () => {
  const receive = (price?: string) => send('receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, confirm_large: true, ...(price === undefined ? {} : { price_total_minor: price, confirm_large_price: true }) }] }, kit.storeKeeper);
  const last = () => db().prepare('SELECT receipt_event_id FROM supplier_bills ORDER BY seq DESC LIMIT 1').pluck().get() as string;
  const give = (receipt_event_id: string, note: string) => send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id, supplier_id: 'A', settle: 'petty_cash', note });
  await receive('600');
  await give(last(), 'paid that day 0300 1234567');
  await receive();
  const id = last();
  await give(id, 'bill comes later');
  await send('price-receipt', 'PriceReceipt', { event_id: id, seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: '900', confirm_large_price: true }] }, kit.storeKeeper);
  await push();
  expect(sent[0]!.lines.map((l) => [l.kind, l.amount_minor, l.note])).toEqual([['delivery', 600, 'paid that day'], ['delivery', null, 'bill comes later'], ['amount_written', 900, 'bill comes later']]);
});

it('[T-14] a refused batch, a lost answer and an old cloud: the same lines again; a reset starts them again', async () => {
  await send('add-supplier-bill', 'AddSupplierBill', { supplier_id: 'A', date: kit.business_date, amount_minor: 500, what: 'Gas' });
  for (const how of ['refuse', 'lost', 'old cloud', 'take'] as const) {
    answer = how;
    await push();
    expect(sent.at(-1)!.lines, how).toHaveLength(1);
  }
  await push();
  expect(sent.at(-1)!.lines).toHaveLength(0);
  generation(5);
  await push();
  expect(sent.at(-1)!.lines).toHaveLength(1);
});

it('[T-14] 4,500 lines go in three pushes, in order, none twice, each inside the push limit', async () => {
  const put = db().prepare(`INSERT INTO supplier_lines (seq, line_no, supplier_id, kind, debt_minor, date, recorded_at, entry_id, bill_id, bill_date, settle, amount_minor)
    VALUES (?, ?, 'A', 'bill', 100, '2026-12-01', 1, ?, ?, '2026-12-01', 'later', 100)`);
  db().transaction(() => {
    for (let i = 0; i < 4_500; i += 1) put.run(1_000_000 + Math.floor(i / 3), i % 3, `E${i}`, `E${i}`);
  })();
  for (let i = 0; i < 4; i += 1) await push();
  expect(sent.map((s) => s.lines.length)).toEqual([2_000, 2_000, 500, 0]);
  expect(sent.flatMap((s) => s.lines.map((l) => l.entry_id))).toEqual(Array.from({ length: 4_500 }, (_, i) => `E${i}`));
  for (const s of sent) expect(s.bytes).toBeLessThanOrEqual(OWNER_PUSH_PACK_BYTES);
});

it("[P-7, 08e P7B-05] an entry written between two days keeps the day it was written on, on the tablet and in the push, after the next day has opened", async () => {
  const about = kit.business_date;
  await closeSheetDay(kit);
  await send('add-supplier-bill', 'AddSupplierBill', { supplier_id: 'A', date: about, amount_minor: 500, what: 'Gas' });
  const wrote = localDate(kit.hub.clock.branchNow());
  await openNextSheetDay(kit);
  suppliers([{ supplier_id: 'A', name: 'Karim Meat' }]);
  expect(kit.business_date).not.toBe(wrote);
  await push();
  expect(sent.at(-1)!.lines.map((l) => l.written_on)).toEqual([wrote]);
  const res = await kit.hub.app.inject({ url: `/queries/supplier-statement?supplier_id=A&from=${about}&to=${kit.business_date}`, headers: { authorization: `Bearer ${kit.manager.token}`, 'x-session-token': kit.manager.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  const [row] = (res.json() as { data: SupplierStatementResponse }).data.rows;
  expect(row!.written_on ?? row!.date).toBe(wrote);
});
