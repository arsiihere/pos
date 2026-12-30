import { expect } from 'vitest';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../src/billing/fiscal/port';
import { drawerDevice, FX, post, sendToKitchen, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { toStage } from '../voids/fixtures';

// 02q, the owner's condition of 30 Dec 2026: a day without QR — a table with two rounds, a move and a void, a takeaway,
// a parked car, cash and card, the shift and the day closed — through the staff's own commands only. Nothing of 02q is
// imported here, so that the same file runs on a hub from before 02q too (`dump`, compared by hand at the merge).

export interface Day {
  hub: TestHub;
  /** every answer the staff's screens read on the way, in order */
  reads: Array<[string, unknown]>;
  /** the names of the commands, in order, with the status of their answer */
  commands: Array<[string, number]>;
}

export async function normalDay(): Promise<Day> {
  registerFiscalAdapter(noneAdapter);
  const hub = await startBilling({ stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  const day: Day = { hub, reads: [], commands: [] };
  const waiter = signIn(hub, STAFF.orderTaker);
  const manager = signIn(hub, STAFF.manager);
  const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter'));
  const kebab = (s: string) => s.replace(/(?!^)([A-Z])/g, '-$1').toLowerCase();
  const send = async (who: Who, type: string, payload: Record<string, unknown>): Promise<Reply> => {
    hub.clock.advance(20_000);
    const r = await post(hub, who, kebab(type), type, payload);
    day.commands.push([type, r.status]);
    return r;
  };
  const ok = async (...a: Parameters<typeof send>): Promise<Record<string, unknown>> => {
    const r = await send(...a);
    expect(r.status, `${a[1]} ${JSON.stringify(r.error)}`).toBe(200);
    return r.result ?? {};
  };
  const read = async (who: Who, path: string): Promise<Record<string, unknown>> => {
    const res = await hub.app.inject({ url: `/queries/${path}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
    expect(res.statusCode, `${path} ${res.body}`).toBe(200);
    const data = (res.json() as { data: Record<string, unknown> }).data;
    day.reads.push([path, data]);
    return data;
  };
  const due = async (ref: string, mode: string): Promise<number> => ((await read(cashier, `bill?${ref}`))['totals_by_mode'] as Array<{ mode_id: string; total_minor: number }>).find((m) => m.mode_id === mode)!.total_minor;
  const pay = async (bill_ref: Record<string, string>, tendered?: number): Promise<void> => {
    const [key, id] = Object.entries(bill_ref)[0]!;
    sendToKitchen(hub);
    const total = await due(`${key}=${id}`, 'cash');
    await ok(cashier, 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, ...(tendered === undefined ? {} : { tendered_minor: tendered }) });
    await ok(cashier, 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: total });
  };
  const line = (order_item_id: string, item_id: string, quantity: number, more: Record<string, unknown> = {}) => ({ order_item_id, item_id, quantity, ...more });

  await ok(cashier, 'OpenShift', { float_minor: 500_000, as_drawer: true });

  // a table: two rounds, one dish voided by the manager, moved, served, billed, paid, cleaned
  const { seating_id } = (await ok(waiter, 'OpenTable', { table_id: VX.tables.T4, party_size: 4 })) as { seating_id: string };
  await ok(waiter, 'SubmitOrder', { order_id: 'DAY-D1', order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: [line('D1-A', FX.piece, 2, { options: [{ option_id: FX.option, order_item_id: 'D1-O', quantity: 1 }], kitchen_note: 'No nuts' }), line('D1-B', FX.naan, 6)] });
  toStage(hub, 'DAY-D1', ['D1-B'], 'done');
  for (const q of ['open-orders?order_type=dine_in', `seating-orders?seating_id=${seating_id}`, 'order-view?order_id=DAY-D1']) await read(waiter, q);
  await ok(waiter, 'SubmitOrder', { order_id: 'DAY-D2', order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: [line('D2-A', FX.piece, 4)] });
  toStage(hub, 'DAY-D2', ['D2-A'], 'cooking');
  await ok(manager, 'VoidItems', { order_id: 'DAY-D2', reason_code: 'customer_changed_mind', lines: [{ order_item_id: 'D2-A', units: 1, disposition: 'wastage' }] });
  await ok(waiter, 'MarkServed', { lines: [{ order_id: 'DAY-D1', order_item_ids: ['D1-B'] }] });
  await ok(waiter, 'RequestBill', { table_id: VX.tables.T4, seating_id });
  await read(cashier, 'open-bills');
  await pay({ seating_id }, 800_000);
  await ok(waiter, 'CleanTable', { table_id: VX.tables.T4, seating_id, unserved_ok: true });

  // a takeaway and a parked car
  await ok(cashier, 'SubmitOrder', { order_id: 'DAY-T1', order_type: 'takeaway', lines: [line('T1-A', FX.naan, 3), line('T1-B', VX.drink, 1)] });
  await pay({ order_id: 'DAY-T1' });
  await ok(cashier, 'SubmitOrder', { order_id: 'DAY-P1', order_type: 'parking', parking: { car_number: 'LEB1234', car_type: 'sedan' }, lines: [line('P1-A', FX.piece, 1)] });
  await read(cashier, 'open-orders?order_type=all');
  await pay({ order_id: 'DAY-P1' });

  for (const q of ['bills-today', 'open-bills', 'shift', 'alerts-inbox', 'requests-to-answer']) await read(cashier, q);
  for (const q of ['alerts-inbox', 'desk-money']) {
    const res = await hub.app.inject({ url: `/queries/${q}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    day.reads.push([q, res.json()]);
  }
  const shift = hub.deps.db.prepare("SELECT shift_id, expected_cash_minor FROM shifts WHERE state = 'open'").get() as { shift_id: string; expected_cash_minor: number };
  await ok(cashier, 'CountShift', { shift_id: shift.shift_id, counted_minor: shift.expected_cash_minor });
  const close = await send(manager, 'CloseBusinessDay', {});
  expect(close.status, JSON.stringify(close.error)).toBe(200);
  return day;
}

/** The whole day as text: the commands, what the screens read, every event and every row of every table; ids by their first appearance. */
export function dump(day: Day): Record<string, string[]> {
  const db = day.hub.deps.db;
  const seen = new Map<string, string>();
  const plain = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (Buffer.isBuffer(v) ? v.toString('hex') : v)).replace(/\b(?:[0-9A-HJKMNP-TV-Z]{26}|[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g, (id) => seen.get(id) ?? (seen.set(id, `#${seen.size + 1}`), seen.get(id)!));
  const out: Record<string, string[]> = { commands: day.commands.map(plain), reads: day.reads.map(plain) };
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all() as string[];
  for (const t of ['events', ...tables.filter((x) => x !== 'events')]) {
    const rows = db.prepare(`SELECT * FROM ${t}`).all() as Array<Record<string, unknown>>;
    // a column that a later migration added and nothing filled is no difference
    out[t] = rows.map((r) => plain(Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null))));
  }
  return out;
}
