import { GUEST_ACTOR_ID } from '@pos/domain';
import { SnapshotBillingSchema, SnapshotTableQrSchema, type BranchConfig, type EventDraft, type PosEvent } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guestServiceOf } from '../../src/guest';
import { paidTimes } from '../../src/guest/bill';
import { UNDO_MS } from '../../src/guest/pending';
import { buildGuestDoor } from '../../src/guest/listener';
import { GUESTS_KEPT_MS, purgeGuests } from '../../src/guest/retention';
import { GuestService } from '../../src/guest/service';
import { mostOrdered, SENT } from '../../src/guest/today';
import { hubBilling } from '../../src/billing/defaults';
import { cryptoSecrets } from '../../src/lib/secrets';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, drawerDevice, FX, post, sendToKitchen, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { connectWs } from '../helpers/ws-client';
import { currentDirectory } from '../../src/auth/guards';
import { openDay, voidsMenu, toStage } from '../voids/fixtures';

// 02q §3.11 , §3.7 M-4 (T-12 – T-14): the guests call somebody, ask for the bill and read it; real staff commands beside it.

const HOST = '192.168.10.2:8090';
const T = VX.tables.T4;
const CODE = 'AAAAAAAAAAA4';

let hub: TestHub;
let door: FastifyInstance;
let service: GuestService;
let manager: Who;

const menu = (qr: Record<string, unknown> = {}, change: (c: BranchConfig) => Partial<BranchConfig> = () => ({})): BranchConfig => {
  const base = { ...voidsMenu(), table_qr: SnapshotTableQrSchema.parse({ enabled: true, ...qr }) };
  return { ...base, ...change(base) };
};
let configs = 0;
const setConfig = (config: BranchConfig) => swapBranchConfig({ ...currentConfigEntry()!, config, snapshotHash: String((configs += 1)).padStart(64, 'c') });
const append = (stream_type: string, event_type: string, stream_id: string, payload: Record<string, unknown>) =>
  hub.deps.writer.run((tx) => void tx.append([{ stream_type, stream_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: 'D1' } as EventDraft]));
const events = (type?: string): PosEvent[] =>
  (hub.deps.db.prepare(`SELECT * FROM events ${type === undefined ? '' : 'WHERE event_type = ?'} ORDER BY seq`).all(...(type === undefined ? [] : [type])) as Array<{ payload: string }>).map((r) => ({ ...r, payload: JSON.parse(r.payload) })) as unknown as PosEvent[];

const openDoor = () => buildGuestDoor({ service, clock: hub.clock, ids: hub.deps.ids, host: HOST, log: hub.app.log });
beforeEach(async () => {
  hub = await startBilling({ open: false });
  hub.deps.secrets = cryptoSecrets;
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 0, [VX.naanStock]: 0 } });
  append('table', 'TableQrCodeSet', T, { table_id: T, code: CODE, by_staff_id: STAFF.manager });
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub));
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  service = guestServiceOf(hub.app);
  door = openDoor();
});
afterEach(async () => {
  await door.close();
  swapBranchConfig(null);
  await hub.close();
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
/* eslint-disable @typescript-eslint/no-explicit-any -- test JSON */
interface Answer {
  status: number;
  data: any;
  code?: string;
  reason?: string;
  details: any;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
let ip = 0;
async function call(method: 'GET' | 'POST', url: string, token?: string, body?: unknown): Promise<Answer> {
  const res = await door.inject({ method, url: `/g/v1${url}`, remoteAddress: `10.1.${(ip += 1) % 250}.1`, headers: { host: HOST, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) }, ...(body === undefined ? {} : { payload: body as object }) });
  const json = res.body === '' ? {} : JSON.parse(res.body);
  return { status: res.statusCode, data: json.data, code: json.error?.code, reason: json.error?.details?.reason, details: json.error?.details };
}
async function enter(name: string): Promise<string> {
  let r = await call('POST', '/join', undefined, { code: CODE, name });
  if (r.data.ask !== undefined) r = await call('POST', '/join', undefined, { code: CODE, name, together: true, asked: r.data.ask.visit_id });
  expect(r.status).toBe(200);
  return r.data.token as string;
}
let ops = 0;
const add = async (token: string, item_id: string = FX.naan, more: Record<string, unknown> = {}) =>
  call('POST', '/cart', token, { op_id: `o${(ops += 1)}`, op: { kind: 'add', item_id, options: [], deal_choices: [], chips: [], note: '', ...more } });
const quote = async (token: string) => (await call('POST', '/quote', token, {})).data;
let ids = 0;
async function send(token: string, o: { send_id?: string; quote_hash?: string; serve?: string } = {}): Promise<Answer & { send_id: string }> {
  const body = { send_id: `send-no-${(ids += 1)}`, serve: 'sync', ...o, quote_hash: o.quote_hash ?? (await quote(token)).quote_hash };
  return { ...(await call('POST', '/send', token, body)), send_id: body.send_id };
}
const later = (ms = UNDO_MS) => {
  hub.clock.advance(ms);
  service.tick();
};
const view = async (token: string) => {
  const { data } = await call('GET', '/me', token);
  return data.view ?? data;
};
interface Raised {
  kind: string;
  values: Record<string, unknown>;
  details: Record<string, unknown> | null;
  target: Record<string, unknown>;
}
const raised = (kind: string): Raised[] => events('AlertRaised').map((e) => e.payload as unknown as Raised).filter((a) => a.kind === kind);
const settle = () => new Promise((r) => setImmediate(r));

const SHORTCUTS = [
  { shortcut_id: 'water', kind: 'call', name_en: 'Water', name_ur: 'پانی', icon: 'water' },
  { shortcut_id: 'clean', kind: 'call', name_en: 'Clean the table', name_ur: 'میز صاف کریں', icon: 'clean' },
  { shortcut_id: 'roti', kind: 'order', name_en: '4 roti', name_ur: '4 روٹی', icon: 'bread', item_id: FX.naan, quantity: 4 },
];
const MIN = 60_000;
const ring = (token: string, shortcut_id: string) => call('POST', '/call', token, { shortcut_id });
const ask = (token: string, mode_id: string) => call('POST', '/ask-bill', token, { mode_id });
const open = (reason: string) =>
  (hub.deps.db.prepare(`SELECT alert_id, values_json, details_json, display_json FROM alerts WHERE kind = 'guest_call' AND state = 'open' ORDER BY raised_at`).all() as Array<{ alert_id: string; values_json: string; details_json: string | null; display_json: string }>)
    .map((r) => ({ alert_id: r.alert_id, values: JSON.parse(r.values_json), details: r.details_json === null ? null : JSON.parse(r.details_json), display: JSON.parse(r.display_json) }))
    .filter((a) => a.values.reason === reason);
const done = (alert_id: string) => post(hub, manager, 'close-guest-call', 'CloseGuestCall', { alert_id });
const ordered = async (name = 'Ali') => {
  const token = await enter(name);
  await add(token, FX.naan, { quantity: 2 });
  await send(token);
  later();
  return token;
};
const orderId = () => hub.deps.db.prepare('SELECT order_id FROM orders ORDER BY placed_at DESC').pluck().get() as string;
const seatingNow = () => hub.deps.db.prepare(`SELECT seating_id, state, bill_requested_at FROM seatings WHERE state <> 'CLOSED'`).get() as { seating_id: string; state: string; bill_requested_at: number | null };
const payAll = async (seating_id: string) => {
  const bill_ref = { seating_id };
  sendToKitchen(hub);
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  const total = res.json().data.totals_by_mode.find((m: { mode_id: string }) => m.mode_id === 'cash').total_minor as number;
  ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, expected_due_minor: total, tendered_minor: total }));
  ok(await post(hub, manager, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: total }));
  await settle();
};
/** cash and a card, both without tax */
const branch = (qr: Record<string, unknown> = {}) =>
  menu({ shortcuts: SHORTCUTS, ...qr }, (c) => {
    const { settings, jurisdiction, tax_profiles } = hubBilling({ currency_code: c.currency_code, tax_classes: [], billing: undefined });
    const cash = { ...settings.payment_modes[0]!, tax_rate_bp: 0 };
    return { billing: SnapshotBillingSchema.parse({ ...settings, jurisdiction, tax_profiles, payment_modes: [cash, { ...cash, mode_id: 'visa', name: 'Card', kind: 'card', payment_class: 'digital', sort_order: 1 }] }) };
  });
beforeEach(() => setConfig(branch()));

describe('[02q G-3, PR-4, T-23] what stands out on the menu', () => {
  const said = async (token: string) => {
    let last: { special: string[]; most_ordered: string | null } | undefined;
    service.open(service.who(token), { send: (event, data) => void (event === 'availability' && (last = data as never)), close: () => undefined })();
    return last!;
  };
  const minute = () => later(60_000);

  it('the dishes of the day in the owner’s order, in their hours, while they can be had', async () => {
    const at = (h: number) => h * 3_600_000;
    const local = (hub.clock.branchNow() + 5 * 3_600_000) % 86_400_000;
    const hour = Math.floor(local / 3_600_000);
    setConfig(menu({ highlights: [{ item_id: FX.naan, windows: [{ start_ms: at(hour), end_ms: at(hour + 1) }] }, { item_id: VX.slow, windows: [] }, { item_id: FX.piece, windows: [{ start_ms: at(hour + 1), end_ms: at(hour + 2) }] }] }));
    const ali = await enter('Ali');
    expect((await said(ali)).special).toEqual([FX.naan, VX.slow]);
    later(3_600_000);
    expect((await said(ali)).special).toEqual([VX.slow, FX.piece]);
    append('stock', 'ItemMadeUnavailable', VX.slow, { item_id: VX.slow });
    service.tick();
    expect((await said(ali)).special).toEqual([FX.piece]);
  });

  it('nine have no tag, ten have it; what the staff take off counts no more; not of a category the owner has not named, not on a tie, not when it is off', async () => {
    const base = menu();
    const cat = base.items.find((i) => i.item_id === FX.piece)!.category_id;
    const own = (more: Partial<BranchConfig> = {}) => ({ ...base, items: base.items.map((i) => ({ ...i, category_id: i.item_id === FX.naan ? 'BREAD' : i.item_id === FX.piece || i.item_id === VX.slow ? cat : 'REST' })), table_qr: { ...base.table_qr!, best_seller_category_ids: [cat] }, ...more });
    setConfig(own());
    const ali = await enter('Ali');
    const order = async (item_id: string, quantity: number) => {
      await add(ali, item_id, { quantity });
      expect((await send(ali)).status).toBe(200);
      later();
      minute();
    };
    await order(FX.naan, 30);
    await order(FX.piece, 9);
    expect((await said(ali)).most_ordered).toBeNull();
    await order(FX.piece, 1);
    expect((await said(ali)).most_ordered).toBe(FX.piece);
    await order(VX.slow, 10);
    expect((await said(ali)).most_ordered, 'a tie').toBeNull();
    const one = hub.deps.db.prepare('SELECT order_id, order_item_id FROM order_lines WHERE item_id = ? AND units = 1 ORDER BY rowid LIMIT 1').get(VX.slow) as { order_id: string; order_item_id: string };
    ok(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: one.order_id, seating_id: hub.deps.db.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').pluck().get(one.order_id), lines: [{ order_item_id: one.order_item_id, units: 1 }] }));
    minute();
    expect((await said(ali)).most_ordered).toBe(FX.piece);
    append('stock', 'ItemMadeUnavailable', FX.piece, { item_id: FX.piece });
    service.tick();
    expect((await said(ali)).most_ordered, 'at once').toBeNull();
    append('stock', 'ItemMadeAvailable', FX.piece, { item_id: FX.piece });
    service.tick();
    expect((await said(ali)).most_ordered).toBe(FX.piece);
    append('hub', 'BusinessDayClosed', hub.deps.config.provisioned!.branch_id, {});
    service.tick();
    expect((await said(ali)).most_ordered, 'QA P7-11: the day is closed, nothing is sold today').toBeNull();
    const plan = hub.deps.db.prepare(`EXPLAIN QUERY PLAN ${SENT}`).all({ day: '2026-01-01', dishes: '[]' }) as Array<{ detail: string }>;
    expect(plan.filter((x) => /SCAN (orders|o|l)\b/.test(x.detail))).toEqual([]);
  });

  it('the sizes of a dish count together, by the id of the dish; one size left is enough', () => {
    const base = menu();
    const items = base.items.map((i) => (i.item_id === FX.piece || i.item_id === VX.slow ? { ...i, variant_group_id: 'G' } : i));
    const config = { ...base, items };
    expect(mostOrdered(config, new Map([['G', 12], [FX.naan, 11]]), new Map([[FX.piece, 'off']]))).toBe('G');
    expect(mostOrdered(config, new Map([['G', 12]]), new Map([[FX.piece, 'off'], [VX.slow, 'sold_out']]))).toBeNull();
  });
});

describe('[02q G-1, G-4] what goes beside a dish', () => {
  it('the menu carries it; a phone says "shown"; written once every 10 s; a pair the owner never made is not counted', async () => {
    const base = menu();
    setConfig({ ...base, items: base.items.map((i) => (i.item_id === FX.naan ? { ...i, companions: [{ item_id: VX.slow, quantity: 2 }, { item_id: 'GONE', quantity: 1 }] } : i)) });
    const ali = await enter('Ali');
    const { data } = await call('GET', '/menu', ali);
    expect(data.items.find((i: { item_id: string }) => i.item_id === FX.naan).with).toEqual([{ item_id: VX.slow, quantity: 2 }]);
    const shown = (from_item_id: string, item_id: string) => call('POST', '/suggestion-shown', ali, { from_item_id, item_id });
    const rows = () => hub.deps.db.prepare('SELECT from_item_id, item_id, shown FROM qr_suggestion_shown').all();
    for (let n = 0; n < 3; n += 1) expect((await shown(FX.naan, VX.slow)).status).toBe(200);
    await shown(VX.slow, FX.naan);
    expect(rows()).toEqual([]);
    later(10_000);
    expect(rows()).toEqual([{ from_item_id: FX.naan, item_id: VX.slow, shown: 3 }]);
    await shown(FX.naan, VX.slow);
    later(1_000);
    expect(rows()).toMatchObject([{ shown: 3 }]);
    later(10_000);
    expect(rows()).toMatchObject([{ shown: 4 }]);
    expect((await call('POST', '/suggestion-shown', undefined, { from_item_id: FX.naan, item_id: VX.slow })).status).toBe(401);
  });

  it('an accepted one is on the order line, so what it brought is read from there', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.naan, { suggested_from: 'KARAHI', quantity: 2 });
    await send(ali);
    later();
    expect(hub.deps.db.prepare('SELECT suggested_from, SUM(units) AS units FROM order_lines GROUP BY suggested_from').all()).toEqual([{ suggested_from: 'KARAHI', units: 2 }]);
  });
});

describe('02q T-13: a call', () => {
  it('ten taps ring once; after five minutes it rings anew; after Done at once; the phones read it', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    const first = await ring(ali, 'water');
    expect(first.data).toEqual({ first_at: hub.clock.branchNow(), repeated: false });
    for (let i = 0; i < 9; i += 1) expect((await ring(i % 2 === 0 ? ali : sara, 'water')).data).toEqual({ first_at: first.data.first_at, repeated: true });
    expect(raised('guest_call')).toHaveLength(1);
    expect(open('shortcut')).toMatchObject([{ values: { shortcut_id: 'water', table_id: T, seating_id: null }, details: { reason: 'Water · پانی' }, display: { kind_label_key: 'alert.guest_call.lock_shortcut', table_code: 'T4' } }]);
    expect((await view(sara)).calls).toEqual([{ shortcut_id: 'water', at: first.data.first_at, done: false }]);

    hub.clock.advance(5 * MIN);
    expect((await ring(ali, 'water')).data.repeated).toBe(false);
    expect(open('shortcut')).toHaveLength(1);
    expect(raised('guest_call')).toHaveLength(2);

    expect(ok(await done(open('shortcut')[0]!.alert_id)).result).toEqual({ done: true });
    await settle();
    expect((await view(sara)).calls).toEqual([{ shortcut_id: 'water', at: expect.any(Number), done: true }]);
    expect((await ring(sara, 'water')).data.repeated).toBe(false);
    expect((await view(ali)).calls).toMatchObject([{ done: false }]);
  });

  it('two different ones are two; the word of a guest or his name is in none', async () => {
    const ali = await enter('Ali');
    await ring(ali, 'water');
    await ring(ali, 'clean');
    expect(open('shortcut').map((a) => a.values.shortcut_id).sort()).toEqual(['clean', 'water']);
    expect(JSON.stringify(events('AlertRaised'))).not.toContain('Ali');
  });

  it('what is no call: unknown, or one that orders', async () => {
    const ali = await enter('Ali');
    for (const id of ['nothing', 'roti']) expect((await ring(ali, id)).code).toBe('VALIDATION_FAILED');
    expect(raised('guest_call')).toEqual([]);
  });

  it('Done twice, or after it ended: false; another kind of alert: not found', async () => {
    const ali = await ordered();
    await ring(ali, 'water');
    const [a] = open('shortcut');
    await done(a!.alert_id);
    expect(ok(await done(a!.alert_id)).result).toEqual({ done: false });
    const other = hub.deps.db.prepare(`SELECT alert_id FROM alerts WHERE kind = 'guest_order'`).pluck().get() as string;
    expect((await done(other)).error).toMatchObject({ code: 'ALERT_NOT_FOUND' });
  });

  it('B-14 (QA P4-3): whoever opens the table’s sheet reads all its calls, alerted or not, oldest first; no other table’s', async () => {
    const ali = await ordered();
    const calls = async (who: Who, table_id: string = T) =>
      (await hub.app.inject({ method: 'GET', url: `/queries/table-guests?table_id=${table_id}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } })).json().data.calls;
    expect(await calls(manager)).toEqual([]);
    const at = (await ring(ali, 'water')).data.first_at as number;
    hub.clock.advance(MIN);
    expect((await call('POST', '/ask-bill', ali, { mode_id: 'visa' })).status).toBe(200);
    const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Second drawer'));
    const seen = await calls(cashier);
    expect(seen).toEqual([
      { alert_id: expect.any(String), reason: 'shortcut', word: 'Water · پانی', dishes: [], raised_at: at },
      { alert_id: expect.any(String), reason: 'bill', word: 'Card', dishes: [], raised_at: at + MIN },
    ]);
    expect(await calls(manager)).toEqual(seen);
    expect(await calls(manager, VX.tables.T5)).toEqual([]);
    ok(await post(hub, manager, 'close-guest-call', 'CloseGuestCall', { alert_id: seen[0].alert_id }));
    expect((await calls(cashier)).map((c: { reason: string }) => c.reason)).toEqual(['bill']);
  });

  it('phones switched off: a call still goes, from a phone that is at the table (R12-2)', async () => {
    const ali = await ordered();
    setConfig(branch({ enabled: false }));
    expect((await ring(ali, 'water')).status).toBe(200);
  });

  it('the table’s team once somebody holds it; Clean ends all of the party’s calls (B-3a)', async () => {
    const ali = await ordered();
    const { seating_id } = seatingNow();
    await ring(ali, 'water');
    expect(raised('guest_call')).toMatchObject([{ target: { kind: 'table_team', table_id: T }, values: { seating_id } }]);
    await payAll(seating_id);
    expect(open('shortcut'), 'paid: they may still want their water').toHaveLength(1);
    ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id: T, seating_id, unserved_ok: true }));
    expect(open('shortcut')).toEqual([]);
  });
});

describe('02q T-14: "Bill please"', () => {
  it('writes what RequestBill writes, with the mode; no payment; the same tap again is the same ask', async () => {
    const ali = await ordered();
    const r = await ask(ali, 'cash');
    expect(r.data).toMatchObject({ repeated: false });
    const { seating_id, state, bill_requested_at } = seatingNow();
    expect(state).toBe('BILL_REQUESTED');
    expect(events('BillRequested')).toMatchObject([{ actor_id: GUEST_ACTOR_ID, payload: { table_id: T, seating_id, by_staff_id: GUEST_ACTOR_ID } }]);
    expect(events('GuestBillAsked')).toMatchObject([{ payload: { mode_id: 'cash', seating_id } }]);
    expect(open('bill')).toMatchObject([{ values: { mode_id: 'cash' }, details: { reason: 'Cash' }, display: { kind_label_key: 'alert.guest_call.lock_bill' } }]);
    expect((await view(ali)).bill_asked).toEqual({ mode_id: 'cash', at: bill_requested_at });
    expect((await ask(ali, 'cash')).data).toEqual({ first_at: r.data.first_at, repeated: true });
    expect(events('GuestBillAsked')).toHaveLength(1);
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM bill_payments').pluck().get()).toBe(0);
  });

  it('another mode: the last one counts, one card, asked once at the desk', async () => {
    const ali = await ordered();
    await ask(ali, 'cash');
    expect((await ask(ali, 'visa')).data).toMatchObject({ repeated: false });
    expect(open('bill')).toMatchObject([{ values: { mode_id: 'visa' } }]);
    expect(events('BillRequested')).toHaveLength(1);
    expect((await view(ali)).bill_asked.mode_id).toBe('visa');
  });

  it('nothing ordered: TABLE_NO_ORDERS; a mode that is not taken here: refused', async () => {
    const ali = await enter('Ali');
    expect((await ask(ali, 'cash')).code).toBe('TABLE_NO_ORDERS');
    const sara = await ordered('Sara');
    expect((await ask(sara, 'shells')).code).toBe('VALIDATION_FAILED');
    expect(raised('guest_call')).toEqual([]);
  });

  it('the cashier’s list says how they want to pay, while the bill is asked for (X-9)', async () => {
    const row = async () => (await hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } })).json().data.bills[0];
    const ali = await ordered();
    expect('asked_mode' in (await row())).toBe(false);
    await ask(ali, 'visa');
    expect(await row()).toMatchObject({ bill_id: null, asked_mode: 'Card', asked_at: expect.any(Number) });
    ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { seating_id: seatingNow().seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000, expected_due_minor: (await row()).due_minor, tendered_minor: 1_000 }));
    expect(await row()).toMatchObject({ bill_id: expect.any(String), asked_mode: 'Card' });
  });

  it('asked by the staff: the phone reads it, without a mode', async () => {
    const ali = await ordered();
    ok(await post(hub, manager, 'request-bill', 'RequestBill', { table_id: T, seating_id: seatingNow().seating_id }));
    expect((await view(ali)).bill_asked).toEqual({ mode_id: null, at: expect.any(Number) });
    expect((await ask(ali, 'cash')).status).toBe(200);
    expect(events('BillRequested')).toHaveLength(1);
  });

  it('paid: the ask is over and cannot come again; a paused table may ask', async () => {
    const ali = await ordered();
    hub.deps.db.prepare('INSERT INTO qr_pauses (table_id, by_staff_id, paused_at) VALUES (?, ?, 1)').run(T, STAFF.manager);
    expect((await ask(ali, 'cash')).status).toBe(200);
    await payAll(seatingNow().seating_id);
    expect(open('bill')).toEqual([]);
    expect(await view(ali)).toMatchObject({ shown: 'paid', bill_asked: null });
    expect((await ask(ali, 'cash')).reason).toBe('bill_paid');
    expect((await ring(ali, 'water')).status, 'a call goes also after the payment').toBe(200);
  });
});

describe('02q B-4: they sit at a table that is not clean yet', () => {
  it('rings once per visit, for who may clean and take it; Clean ends it', async () => {
    await ordered();
    const { seating_id } = seatingNow();
    await payAll(seating_id);
    const sara = await enter('Sara');
    expect((await view(sara)).shown).toBe('being_cleaned');
    await enter('Omar');
    expect(open('dirty')).toMatchObject([{ values: { table_id: T }, display: { kind_label_key: 'alert.guest_call.lock_dirty' } }]);
    expect(raised('guest_call')).toHaveLength(1);
    ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id: T, seating_id, unserved_ok: true }));
    expect(open('dirty')).toEqual([]);
    expect((await view(sara)).shown).toBe('open');
  });
});

describe('02q T-12, M-4: the bill on the phone', () => {
  const bill = async (token: string) => call('GET', '/bill', token);
  const deskView = async (ref: string) => (await hub.app.inject({ method: 'GET', url: `/queries/bill?${ref}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } })).json().data;
  /** every key anywhere in it */
  const keysOf = (x: unknown): string[] => (Array.isArray(x) ? x.flatMap(keysOf) : x !== null && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...keysOf(v)]) : []);

  it('has the desk’s own figures per payment mode, before any bill is opened and after', async () => {
    const ali = await ordered();
    const { seating_id } = seatingNow();
    const before = (await bill(ali)).data;
    const desk = await deskView(`seating_id=${seating_id}`);
    expect(before.bills).toHaveLength(1);
    expect(before.bills[0]).toMatchObject({ state: 'open', invoices: [], lines: [{ name: 'Naan', units: 2, amount_minor: desk.lines.reduce((n: number, l: { base_minor: number }) => n + l.base_minor, 0) }] }); // the kitchen split the line
    expect(before.bills[0].sums.map((s: { mode_id: string; total_minor: number; left_minor: number }) => [s.mode_id, s.total_minor, s.left_minor])).toEqual(
      ['cash', 'visa'].map((m) => [m, desk.summary_by_mode[m].total_minor, desk.summary_by_mode[m].left_minor]),
    );
    ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000, expected_due_minor: desk.summary_by_mode.cash.total_minor, tendered_minor: 1_000 }));
    expect((await bill(ali)).data.bills[0].sums[0]).toMatchObject({ mode_id: 'cash', paid_minor: 1_000, left_minor: desk.summary_by_mode.cash.total_minor - 1_000 });
  });

  it('nothing of the staff in it: exactly these keys, no name of anybody', async () => {
    const ali = await ordered();
    const { seating_id } = seatingNow();
    await payAll(seating_id);
    const { data } = await bill(ali);
    expect([...new Set(keysOf(data))].sort()).toEqual(
      ['amount_minor', 'bills', 'by_name', 'currency', 'exponent', 'fiscal', 'included', 'invoices', 'kind', 'left_minor', 'lines', 'minor', 'mode_id', 'modes', 'name', 'options', 'paid_minor', 'prices', 'quantity', 'rate_bp', 'returned_minor', 'returned_units', 'rows', 'sale_unit', 'state', 'sums', 'total_minor', 'units'].sort(),
    );
    const text = JSON.stringify(data);
    for (const s of hub.deps.db.prepare('SELECT * FROM staff_names').all() as Array<Record<string, string>>) for (const v of Object.values(s)) if (typeof v === 'string' && v.length > 2) expect(text).not.toContain(v);
    expect(text).not.toContain(seating_id);
  });

  it('[02q §3.8] who added what: each unit by whose tap it was, what the staff took down apart; it adds up to the dishes; nothing where nobody can say', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    const names = async () => (await bill(ali)).data.bills[0].by_name as Array<{ name: string | null; minor: number }> | null;
    await add(ali, FX.naan, { quantity: 1 });
    await send(ali);
    later();
    expect(await names(), 'one name says nothing').toBeNull();
    // one line of three: two taps of Ali, one of Sara; Sara presses Send
    await add(ali, FX.naan, { quantity: 2 });
    await add(sara, FX.naan, { quantity: 1 });
    await add(sara, FX.piece, { quantity: 1 });
    await send(sara);
    later();
    const { data } = await bill(ali);
    const price = (id: string) => menu().items.find((i) => i.item_id === id)!.price_minor;
    expect(await names()).toEqual(expect.arrayContaining([{ name: 'Ali', minor: 3 * price(FX.naan) }, { name: 'Sara', minor: price(FX.naan) + price(FX.piece) }]));
    expect((await names())!.reduce((n, x) => n + x.minor, 0)).toBe(data.bills[0].lines.reduce((n: number, l: { amount_minor: number }) => n + l.amount_minor, 0));
    const { seating_id } = seatingNow();
    ok(await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', table_id: T, seating_id, lines: [{ order_item_id: hub.deps.ids.next(), item_id: FX.naan, quantity: 2 }] }));
    expect(await names()).toContainEqual({ name: null, minor: 2 * price(FX.naan) });
    const one = hub.deps.db.prepare('SELECT order_id, order_item_id FROM order_lines ORDER BY rowid LIMIT 1 OFFSET 1').get() as { order_id: string; order_item_id: string };
    ok(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: one.order_id, seating_id, lines: [{ order_item_id: one.order_item_id, units: 1 }] }));
    expect(await names(), 'a dish was taken off').toBeNull();
  });

  it('[02q §3.12] to keep: a page for each bill; provisional until it is paid, then a copy with its number; nothing of the staff; no token, no bill', async () => {
    const get = (token?: string) => door.inject({ url: '/g/v1/bill.pdf', remoteAddress: '10.2.0.1', headers: { host: HOST, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) } });
    const empty = await enter('Sara');
    expect((await get(empty)).statusCode).toBe(404);
    const ali = await ordered();
    const res = await get(ali);
    expect([res.statusCode, res.headers['content-type'], res.headers['cache-control'], res.rawPayload.toString('latin1', 0, 8)]).toEqual([200, 'application/pdf', 'no-store', '%PDF-1.4']);
    expect(res.rawPayload.toString('latin1')).toContain('/Count 1 ');
    expect((await get()).statusCode).toBe(401);
    setConfig(menu({ show_bill: false }));
    expect((await get(ali)).statusCode, 'the owner shows no bill').toBe(409);
  });

  it('paid: as it was paid, with its invoice number, for two hours after Clean; then no more', async () => {
    const ali = await ordered();
    const { seating_id } = seatingNow();
    await payAll(seating_id);
    const paid = (await bill(ali)).data.bills;
    expect(paid).toMatchObject([{ state: 'paid', sums: [{ mode_id: null, left_minor: 0 }], invoices: [expect.any(String)] }]);
    // QA P8-5: its copy bears the time of the invoice
    const { issued_at } = hub.deps.db.prepare('SELECT issued_at FROM invoices WHERE invoice_ref = ?').get(paid[0].invoices[0]) as { issued_at: number };
    expect(paidTimes(hub.deps.db, [...paid, { state: 'open', invoices: paid[0].invoices }])).toEqual([issued_at, null]);
    ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id: T, seating_id, unserved_ok: true }));
    await settle();
    hub.clock.advance(119 * MIN);
    expect((await bill(ali)).data.bills).toEqual(paid);
    hub.clock.advance(2 * MIN);
    expect((await bill(ali)).reason).toBe('ended');
  });

  it('the next family reads only its own, the first one only its own (V-8b)', async () => {
    const ali = await ordered();
    const { seating_id } = seatingNow();
    await payAll(seating_id);
    ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id: T, seating_id, unserved_ok: true }));
    await settle();
    const sara = await enter('Sara');
    expect((await bill(sara)).data.bills).toEqual([]);
    await add(sara, FX.piece, { quantity: 1 });
    await send(sara);
    later();
    expect((await bill(sara)).data.bills.flatMap((b: { lines: Array<{ name: string }> }) => b.lines.map((l) => l.name))).not.toContain('Naan');
    expect((await bill(ali)).data.bills).toMatchObject([{ state: 'paid', lines: [{ name: 'Naan' }] }]);
  });

  it('a dish that waits for its weight has no amount; the owner may keep the bill off the phone', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.gram, { wanted_g: 1000 });
    await add(ali, FX.naan, { quantity: 1 });
    await send(ali);
    later();
    expect((await bill(ali)).data.bills[0].lines).toEqual(expect.arrayContaining([expect.objectContaining({ quantity: null, amount_minor: null }), expect.objectContaining({ name: 'Naan', units: 1 })]));
    setConfig(branch({ show_bill: false }));
    expect((await bill(ali)).reason).toBe('off');
    expect((await ask(ali, 'cash')).status, 'asking for it still works').toBe(200);
  });

  it('nothing ordered: no bill', async () => {
    expect((await bill(await enter('Ali'))).data.bills).toEqual([]);
  });
});

describe('02q V-11, V-12, §6.4: what the order taker may do about the phones', () => {
  const phones = async () => (await hub.app.inject({ method: 'GET', url: `/queries/table-guests?table_id=${T}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } })).json().data;
  const pause = async (paused: boolean, table_id: string = T) => ok(await post(hub, manager, 'pause-guest-orders', 'PauseGuestOrders', { table_id, paused })).result;

  it('sees them, seated or not; a removed one is out and may scan again', async () => {
    const ali = await enter('Ali');
    const sara = await enter('Sara');
    await add(ali, FX.naan, { quantity: 3 });
    const { party } = await phones();
    expect(party).toMatchObject({ items: 3, phones: [{ name: 'Ali', here: false }, { name: 'Sara' }] });
    const gone = { visit_id: party.visit_id, member_id: party.phones[1].member_id };
    expect(ok(await post(hub, manager, 'remove-guest-phone', 'RemoveGuestPhone', gone)).result).toEqual({ removed: true });
    expect(ok(await post(hub, manager, 'remove-guest-phone', 'RemoveGuestPhone', gone)).result).toEqual({ removed: false });
    expect((await call('GET', '/me', sara)).code).toBe('GUEST_TOKEN_INVALID');
    expect((await phones()).party.phones.map((p: { name: string }) => p.name)).toEqual(['Ali']);
    expect((await view(ali)).cart.lines, 'its lines stay: they are the table’s').toHaveLength(1);
    await enter('Sara');
    expect((await phones()).party.phones).toHaveLength(2);
    await send(ali);
    later();
    expect((await phones()).party.phones.map((p: { name: string }) => p.name)).toEqual(['Ali', 'Sara']);
  });

  it('stops one table: no cart, no send, a waiting order comes back, a rescan does not help; calls and the bill go on; allowed again', async () => {
    const ali = await ordered();
    await add(ali);
    await send(ali);
    expect(await pause(true)).toEqual({ paused: true });
    later();
    expect(await view(ali)).toMatchObject({ shown: 'paused', notice: { reason: 'paused' }, cart: { lines: [] } });
    expect((await add(ali)).reason).toBe('paused');
    const omar = await enter('Omar');
    expect((await add(omar)).reason).toBe('paused');
    expect((await ring(ali, 'water')).status).toBe(200);
    expect((await ask(ali, 'cash')).status).toBe(200);
    expect((await phones()).paused).toBe(true);
    await pause(true);
    expect(events('GuestOrdersPaused'), 'pressed twice: one fact').toHaveLength(1);
    await pause(false);
    expect(await view(ali)).toMatchObject({ shown: 'open', cart: { lines: [{ quantity: 1 }] } });
    expect(hub.deps.db.prepare(`SELECT action FROM audit_entries WHERE action LIKE 'guest_orders%' ORDER BY rowid`).pluck().all()).toEqual(['guest_orders_paused', 'guest_orders_allowed']);
  });

  it('a table nobody sits at can be stopped too (K-12); joined tables are allowed together; an unknown table is refused', async () => {
    await pause(true);
    expect((await view(await enter('Ali'))).shown).toBe('paused');
    const open = async (table_id: string) => ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id, party_size: 2 })).result!['seating_id'];
    const [t4, t5] = [await open(T), await open(VX.tables.T5)];
    ok(await post(hub, manager, 'merge-tables', 'MergeTables', { table_id: T, table_seating_id: t4, into_table_id: VX.tables.T5, into_seating_id: t5 }));
    expect((await phones()).paused).toBe(true);
    await pause(false, VX.tables.T5);
    expect((await phones()).paused).toBe(false);
    expect((await post(hub, manager, 'pause-guest-orders', 'PauseGuestOrders', { table_id: 'nowhere', paused: true })).error).toMatchObject({ code: 'TABLE_NOT_FOUND' });
  });
});

describe('02q T-26, §7.4: after thirty days', () => {
  it('visits, carts and phones are gone; one that ordered stays without its name, and its order still reads', async () => {
    const ali = await ordered();
    await enter('Sara');
    const { seating_id } = seatingNow();
    await payAll(seating_id);
    ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id: T, seating_id, unserved_ok: true }));
    await settle();
    await enter('Omar');
    service.flushCarts();
    const count = (table: string) => hub.deps.db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
    hub.clock.advance(GUESTS_KEPT_MS - MIN);
    expect(purgeGuests(hub.deps, hub.clock.branchNow())).toBe(0);
    hub.clock.advance(2 * MIN);
    expect(purgeGuests(hub.deps, hub.clock.branchNow())).toBeGreaterThan(0);
    expect(hub.deps.db.prepare('SELECT name FROM qr_members ORDER BY joined_at').pluck().all(), 'Omar’s visit has not ended').toEqual([null, 'Omar']);
    expect(count('qr_visits')).toBe(2);
    expect((await call('GET', '/me', ali)).status).toBe(200);
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM orders WHERE guest_member_id IS NOT NULL').pluck().get()).toBe(1);
    expect(purgeGuests(hub.deps, hub.clock.branchNow())).toBe(0);
  });
});

describe('02q §3.6, §6.2 (T-11, T-23): how far the food is', () => {
  /** [quantity, name, status] of the last round */
  const now = async (token: string) => (await view(token)).rounds.at(-1).lines.map((l: { quantity: number; name: string; status: string | null }) => [l.quantity, l.name, l.status]);
  const step = (type: string, payload: Record<string, unknown>) => append('order', type, orderId(), payload);
  const lineIds = () => hub.deps.db.prepare(`SELECT order_item_id FROM order_lines ORDER BY rowid`).pluck().all() as string[];
  const started = (order_item_id: string, source = 'tap') => step('ItemStarted', { order_item_id, started_at: hub.clock.branchNow(), source });
  const finished = (order_item_id: string, source = 'tap') => step('ItemDone', { order_item_id, done_at: hub.clock.branchNow(), source });

  it('only what a person has tapped is cooking, ready or served; a step taken back is gone', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.piece, { quantity: 1 });
    await send(ali);
    later();
    const [id] = lineIds();
    const name = (await now(ali))[0][1];
    const is = async (status: string) => expect(await now(ali)).toEqual([[1, name, status]]);
    await is('queued');
    sendToKitchen(hub);
    started(id!, 'inferred');
    await is('queued');
    started(id!);
    await is('cooking');
    finished(id!);
    await is('ready');
    step('ItemDoneUndone', { order_item_id: id });
    await is('cooking');
    const order_id = orderId();
    step('ReadyToServe', { order_id, point_id: 'P1', order_item_ids: [id], table_id: T, alert_id: null });
    await is('ready');
    step('ReadyToServeUndone', { order_id, point_id: 'P1', alert_id: null });
    await is('cooking');
    finished(id!, 'inferred');
    await is('in_kitchen');
    step('ItemServed', { order_item_ids: [id], source: 'estimated' });
    await is('in_kitchen');
    step('ItemDoneUndone', { order_item_id: id });
    finished(id!);
    await is('ready');
    const was = (await view(ali)).rounds[0];
    expect(was, 'a guess about serving brings no waiting time back').toMatchObject({ promise_ms: null });
    step('ReadyToServe', { order_id, point_id: 'P1', order_item_ids: [id], table_id: T, alert_id: null });
    step('ItemDoneUndone', { order_item_id: id });
    expect((await now(ali))[0][2], 'taken back at the fire: not ready any more').not.toBe('ready');
  });

  it('QA P6-14: a dish made again is there once, with its own time; the bill says why it costs nothing', async () => {
    setConfig(branch({ show_promise: true }));
    const ali = await enter('Ali');
    await add(ali, FX.piece, { quantity: 1 });
    await send(ali);
    later();
    const [id] = lineIds();
    const order_id = orderId();
    toStage(hub, order_id, [id!], 'served');
    const name = (await now(ali))[0][1];
    expect(await now(ali)).toEqual([[1, name, 'served']]);
    const first = hub.deps.db.prepare('SELECT ready_at_ms FROM orders').pluck().get() as number;
    hub.clock.advance(10 * MIN);
    const back = hub.deps.ids.next();
    ok(await post(hub, manager, 'return-to-kitchen', 'ReturnToKitchen', { order_item_id: id, return_order_item_id: back, mode: 'remake' }));
    sendToKitchen(hub);
    const round = (await view(ali)).rounds[0];
    expect(round.lines).toEqual([{ item_id: FX.piece, name, quantity: 1, wanted_g: null, status: 'queued', again: true }]);
    expect(round.promise_ms, 'the new plate, not the old promise').toBeGreaterThan(Math.max(first, hub.clock.branchNow()));
    const bill = (await call('GET', '/bill', ali)).data.bills[0];
    expect(bill.lines.map((l: { again?: true; amount_minor: number }) => [l.again === true, l.amount_minor === 0])).toEqual([[false, false], [true, true]]);
    toStage(hub, order_id, [back], 'served');
    expect((await view(ali)).rounds[0]).toMatchObject({ promise_ms: null, lines: [{ quantity: 1, status: 'served', again: true }] });
    expect((await view(ali)).rounds[0].lines).toHaveLength(1);
  });

  it('[02q PR-6, T-23] after the meal: only when nothing is awaited and a person has served something; all of it by a tap says more', async () => {
    const ali = await enter('Ali');
    const meal = async () => (await view(ali)).after_meal;
    await add(ali, FX.piece, { quantity: 1 });
    await add(ali, FX.naan, { quantity: 1 });
    await send(ali);
    expect(await meal(), 'five seconds').toBeNull();
    later();
    const [first, second] = lineIds();
    const served = (id: string, source: string) => step('ItemServed', { order_item_ids: [id], source });
    served(first!, 'tap');
    expect(await meal(), 'one is awaited').toBeNull();
    served(second!, 'tap');
    expect(await meal()).toBe('served');
    expect((await view(ali)).rounds[0]).not.toHaveProperty('ends');
    setConfig(menu({ show_status: false }));
    service.tick();
    expect(await meal(), 'the owner keeps the progress to himself').toBe('over');
    await add(ali);
    await send(ali);
    later();
    expect(await meal(), 'more is on its way').toBeNull();
    setConfig(menu());
    service.tick();
    served(lineIds()[2]!, 'estimated');
    expect(await meal(), 'part of it is a guess').toBe('over');
  });

  it('[02q PR-6] what only the system believes is on the table is no end of the meal', async () => {
    const ali = await ordered();
    step('ItemServed', { order_item_ids: lineIds(), source: 'estimated' });
    expect((await view(ali)).after_meal).toBeNull();
  });

  it('a phone hears each step of the kitchen by itself', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.piece, { quantity: 1 });
    await send(ali);
    later();
    const got: Array<{ rounds: Array<{ lines: Array<{ status: string }> }> }> = [];
    const leave = service.open(service.who(ali), { send: (event, data) => void (event === 'view' && got.push(data as never)), close: () => undefined });
    sendToKitchen(hub);
    started(lineIds()[0]!);
    await settle();
    await new Promise((r) => setTimeout(r, 250));
    expect(got.at(-1)!.rounds[0]!.lines[0]!.status).toBe('cooking');
    leave();
  });

  it('a dish the staff took off stays, as removed, beside what is left; a cancelled round too (R11-8)', async () => {
    const ali = await ordered();
    const round = hub.deps.db.prepare('SELECT order_id, order_item_id FROM order_lines ORDER BY rowid LIMIT 1').get() as { order_id: string; order_item_id: string };
    append('order', 'ItemRemoved', round.order_id, { order_item_id: round.order_item_id, units: 1 });
    const lines = await now(ali);
    expect(lines.filter((l: unknown[]) => l[2] === 'removed')).toEqual([[1, 'Naan', 'removed']]);
    expect(lines).toHaveLength(2);
    append('order', 'OrderCancelled', round.order_id, { order_id: round.order_id });
    expect(await now(ali)).toEqual([[2, 'Naan', 'removed']]);
  });

  it('the owner keeps the progress to himself: no word but "removed"', async () => {
    const ali = await ordered();
    setConfig(branch({ show_status: false }));
    append('order', 'OrderBoosted', orderId(), { order_id: orderId() });
    expect((await now(ali)).every((l: unknown[]) => l[2] === null)).toBe(true);
  });

  it('the promise only where the owner shows it (R5-3)', async () => {
    const ali = await ordered();
    expect((await view(ali)).rounds[0].promise_ms).toBeNull();
    setConfig(branch({ show_promise: true }));
    expect((await view(ali)).rounds[0].promise_ms).toEqual(hub.deps.db.prepare('SELECT ready_at_ms FROM orders').pluck().get());
  });
});

describe('02q, the two reviews of Phase 4', () => {
  const T5 = VX.tables.T5;
  const merge = async (into_first: string) => {
    const t5 = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T5, party_size: 2 })).result!['seating_id'] as string;
    ok(await post(hub, manager, 'merge-tables', 'MergeTables', { table_id: T, table_seating_id: into_first, into_table_id: T5, into_seating_id: t5 }));
    await settle();
    return t5;
  };
  const clean = async (seating_id: string, table_id: string = T) => (ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id, seating_id, unserved_ok: true })), settle());
  const everything = () => ['shortcut', 'bill', 'dirty'].flatMap((r) => open(r).map((a) => [r, a.values.table_id]));

  it('a party that moves takes its calls along: they ring at the new table, once, and Done is there', async () => {
    const ali = await ordered();
    await ring(ali, 'water');
    await ask(ali, 'visa');
    ok(await post(hub, manager, 'move-table', 'MoveTable', { seating_id: seatingNow().seating_id, from_table_id: T, to_table_id: T5 }));
    await settle();
    expect(everything()).toEqual([['shortcut', T5], ['bill', T5]]);
    expect(open('shortcut')[0]).toMatchObject({ details: { reason: expect.stringContaining('Water') }, display: { table_code: 'T5' } });
    expect(open('bill')[0]!.values).toMatchObject({ mode_id: 'visa' });
    expect((await ring(ali, 'water')).data).toMatchObject({ repeated: true });
    await done(open('shortcut')[0]!.alert_id);
    await settle();
    expect((await view(ali)).calls).toMatchObject([{ shortcut_id: 'water', done: true }]);
  });

  it('two tables joined: the old phone reads the bill before it is stored, when it is paid, and for two hours more (V-6)', async () => {
    const ali = await ordered();
    await merge(seatingNow().seating_id);
    const at = () => call('GET', '/bill', ali);
    expect(await call('GET', '/me', ali)).toMatchObject({ data: { ended: true, reason: 'merged', bill_until: expect.any(Number) } });
    expect((await at()).data.bills).toMatchObject([{ state: 'open', lines: [{ name: 'Naan', units: 2 }] }]);
    await payAll(seatingNow().seating_id);
    expect((await at()).data.bills).toMatchObject([{ state: 'paid' }]);
    await clean(seatingNow().seating_id, T5);
    hub.clock.advance(2 * 3_600_000 - MIN);
    expect((await at()).status).toBe(200);
    hub.clock.advance(2 * MIN);
    expect((await at()).reason).toBe('ended');
  });

  it('[02q V-10, §3.8] QA P7-9: two tables joined, the phone scans again: who added what never says one name twice', async () => {
    const ali = await ordered();
    await merge(seatingNow().seating_id);
    const again = await enter('Ali');
    await add(again, FX.piece, { quantity: 1 });
    await send(again);
    later();
    for (const token of [ali, again]) {
      const [b] = (await call('GET', '/bill', token)).data.bills;
      expect(b.by_name.map((x: { name: string }) => x.name).sort()).toEqual(['Ali', 'Ali 2']);
      expect(b.by_name.reduce((n: number, x: { minor: number }) => n + x.minor, 0)).toBe(b.lines.reduce((n: number, l: { amount_minor: number }) => n + l.amount_minor, 0));
    }
  });

  it('a joined table that was never paid shows its bill no longer than it stands', async () => {
    const ali = await ordered();
    await merge(seatingNow().seating_id);
    append('order', 'OrderCancelled', orderId(), { order_id: orderId() });
    await clean(seatingNow().seating_id, T5);
    expect((await call('GET', '/bill', ali)).reason).toBe('ended');
  });

  it('Clean ends the calls of the joined table, and one from before anybody was seated; also with phones switched off', async () => {
    const ali = await enter('Ali');
    await ring(ali, 'water');
    expect(open('shortcut')[0]!.values.seating_id).toBeNull();
    await add(ali);
    await send(ali);
    later();
    await ask(ali, 'visa');
    await merge(seatingNow().seating_id);
    expect(everything(), 'their water is still wanted, the bill is another one now').toEqual([['shortcut', T]]);
    await payAll(seatingNow().seating_id);
    setConfig(branch({ enabled: false }));
    await clean(seatingNow().seating_id, T5);
    expect(everything()).toEqual([]);
  });

  it('QA P4-12: two tables joined: the phones still show what they asked for, a second tap is the same call, and Done reaches them', async () => {
    const ali = await ordered();
    await ring(ali, 'water');
    await ring(ali, 'clean');
    await merge(seatingNow().seating_id);
    const again = await enter('Ali');
    expect((await view(again)).calls).toMatchObject([{ shortcut_id: 'water', done: false }, { shortcut_id: 'clean', done: false }]);
    expect((await ring(again, 'clean')).data).toMatchObject({ repeated: true });
    expect(open('shortcut')).toHaveLength(2);
    await done(open('shortcut')[0]!.alert_id);
    await settle();
    expect((await view(again)).calls).toMatchObject([{ shortcut_id: 'clean', done: false }, { shortcut_id: 'water', done: true }]);
    hub.clock.advance(6 * MIN);
    expect((await ring(again, 'clean')).data).toMatchObject({ repeated: false });
    expect(open('shortcut'), 'the new one takes the place of the old one').toHaveLength(1);
  });

  it('QA P4-14: Clean ends the row about an order of the party that left, not one of a party that moved away', async () => {
    const news = () => hub.deps.db.prepare(`SELECT json_extract(values_json, '$.order_id') FROM alerts WHERE kind = 'guest_order' AND state = 'open'`).pluck().all();
    await ordered();
    const moved = orderId();
    ok(await post(hub, manager, 'move-table', 'MoveTable', { seating_id: seatingNow().seating_id, from_table_id: T, to_table_id: T5 }));
    await settle();
    hub.clock.advance(MIN);
    const sara = await enter('Sara');
    await add(sara);
    await send(sara);
    later();
    expect(news()).toHaveLength(2);
    const seating_id = hub.deps.db.prepare('SELECT seating_id FROM seating_tables WHERE table_id = ?').pluck().get(T) as string;
    await payAll(seating_id);
    await clean(seating_id);
    expect(news()).toEqual([moved]);
  });

  it('QA P4-29: the table’s order taker, the zone’s too, has signed out: its calls and orders reach the manager who is there', async () => {
    vi.spyOn(currentDirectory(hub.app), 'assignedOrderTaker').mockReturnValue(STAFF.orderTaker);
    const taker = signIn(hub, STAFF.orderTaker);
    const ws = await connectWs(hub.app);
    ws.send({ type: 'auth', device_token: manager.token, session_token: manager.sessionToken });
    await ws.untilCount(1);
    const seating_id = ok(await post(hub, taker, 'open-table', 'OpenTable', { table_id: T, party_size: 2 })).result!['seating_id'] as string;
    hub.deps.db.prepare(`UPDATE staff_sessions SET ended_at = ? WHERE staff_id = ?`).run(hub.clock.branchNow(), STAFF.orderTaker);
    const ali = await ordered();
    await ring(ali, 'water');
    await ask(ali, 'visa');
    const reached = (kind: string) => {
      const ids = hub.deps.db.prepare(`SELECT alert_id FROM alerts WHERE kind = ? AND state = 'open' ORDER BY raised_at`).pluck().all(kind) as string[];
      return ids.map((id) => events('AttemptSent').map((e) => e.payload as { alert_id: string; routes: Array<{ staff_id: string }> }).filter((p) => p.alert_id === id).flatMap((p) => p.routes.map((r) => r.staff_id)));
    };
    expect(seatingNow().seating_id).toBe(seating_id);
    expect(reached('guest_call')).toEqual([[STAFF.manager], [STAFF.manager]]);
    expect(reached('guest_order')).toEqual([[STAFF.manager]]);
    await done(open('shortcut')[0]!.alert_id);
    expect((await ring(ali, 'water')).data).toMatchObject({ repeated: false });
    ws.close();
  });

  it('QA P4-27: a party that moves takes the news of its order along: one row, at the new table, with its items', async () => {
    await ordered();
    const { seating_id } = seatingNow();
    ok(await post(hub, manager, 'move-table', 'MoveTable', { seating_id, from_table_id: T, to_table_id: T5 }));
    await settle();
    const rows = hub.deps.db.prepare(`SELECT values_json, details_json, display_json FROM alerts WHERE kind = 'guest_order' AND state = 'open'`).all() as Array<Record<string, string>>;
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!['values_json']!)).toMatchObject({ table_id: T5, seating_id, order_id: orderId() });
    expect(JSON.parse(rows[0]!['display_json']!)).toMatchObject({ table_code: 'T5' });
    expect(JSON.parse(rows[0]!['details_json']!)).toEqual({ quantity: 2 });
  });

  it('QA P4-28: a table that gets another holder: its calls and the news of its order ring anew at whoever has it now, once, with the time of the first tap (B-3c)', async () => {
    const seating_id = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T, party_size: 2 })).result!['seating_id'] as string;
    const ali = await ordered();
    const first_at = (await ring(ali, 'water')).data.first_at as number;
    await ask(ali, 'visa');
    hub.clock.advance(MIN);
    const rows = () =>
      (hub.deps.db.prepare(`SELECT alert_id, kind FROM alerts WHERE kind IN ('guest_call', 'guest_order') AND state = 'open' ORDER BY kind, alert_id`).all() as Array<{ alert_id: string; kind: string }>).map((a) => {
        const step = events('AttemptSent').map((e) => e.payload as { alert_id: string; recipients: Array<{ staff_id: string }> }).find((x) => x.alert_id === a.alert_id)!;
        return [a.kind, step.recipients.map((r) => r.staff_id)];
      });
    const all = (staff_id: string) => [['guest_call', [staff_id]], ['guest_call', [staff_id]], ['guest_order', [staff_id]]];
    expect(rows()).toEqual(all(STAFF.manager));
    // moved by the manager
    const taker = signIn(hub, STAFF.orderTaker);
    ok(await post(hub, manager, 'force-move-table', 'ForceMoveTable', { table_id: T, seating_id, to_staff_id: STAFF.orderTaker, reason: 'Break' }));
    await settle();
    expect(rows()).toEqual(all(STAFF.orderTaker));
    expect(open('bill')[0]!.values).toMatchObject({ mode_id: 'visa', table_id: T });
    // an accepted handover, back again
    const asked = ok(await post(hub, taker, 'request-table-handover', 'RequestTableHandover', { table_id: T, seating_id, to_staff_id: STAFF.manager })).result!['alert_id'] as string;
    ok(await post(hub, manager, 'answer-request', 'AnswerRequest', { alert_id: asked, decision: 'accept', method: 'session' }));
    await settle();
    expect(rows()).toEqual(all(STAFF.manager));
    // the phone and the next tap within five minutes: still the first one
    expect((await view(ali)).calls).toMatchObject([{ shortcut_id: 'water', at: first_at, done: false }]);
    hub.clock.advance(3 * MIN);
    expect((await ring(ali, 'water')).data).toEqual({ first_at, repeated: true });
    hub.clock.advance(2 * MIN);
    expect((await ring(ali, 'water')).data).toMatchObject({ repeated: false });
  });

  it('P4-28: a table without a call changes hands: nothing rings; claiming nobody\'s table rings nothing anew', async () => {
    const ali = await ordered();
    await ring(ali, 'water');
    const { alert_id } = open('shortcut')[0]!;
    const { seating_id } = seatingNow();
    ok(await post(hub, manager, 'claim-table', 'ClaimTable', { table_id: T, seating_id }));
    await settle();
    expect(open('shortcut').map((a) => a.alert_id)).toEqual([alert_id]);
    await done(alert_id);
    signIn(hub, STAFF.orderTaker);
    const calls = () => hub.deps.db.prepare(`SELECT COUNT(*) FROM alerts WHERE kind = 'guest_call' AND state = 'open'`).pluck().get();
    ok(await post(hub, manager, 'force-move-table', 'ForceMoveTable', { table_id: T, seating_id, to_staff_id: STAFF.orderTaker, reason: 'Break' }));
    await settle();
    expect(calls()).toBe(0);
  });

  it('QA P4-13: a dish returned, the bill opened again and paid: the returned one counts nothing, the lines add up to Items', async () => {
    const ali = await ordered();
    const { seating_id } = seatingNow();
    await payAll(seating_id);
    const { bill_id, invoice_id } = hub.deps.db.prepare('SELECT bill_id, invoice_id FROM invoices ORDER BY rowid LIMIT 1').get() as { bill_id: string; invoice_id: string };
    const order_item_id = hub.deps.db.prepare('SELECT order_item_id FROM order_lines').pluck().get() as string;
    const asked = ok(await post(hub, signIn(hub, STAFF.cashier), 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id, units: 1 }], reason_code: 'cold' }));
    ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' }));
    await settle();
    await add(ali, FX.naan, { quantity: 2 });
    await send(ali);
    later();
    const bill = async () => (await call('GET', '/bill', ali)).data.bills[0];
    const again = await bill();
    const { total_minor, left_minor } = again.sums[0];
    sendToKitchen(hub);
    ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: left_minor, expected_due_minor: left_minor, tendered_minor: left_minor }));
    ok(await post(hub, manager, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: total_minor }));
    await settle();
    const paid = await bill();
    expect([again.state, paid.state]).toEqual(['open', 'paid']);
    for (const b of [again, paid]) {
      const items = b.sums[0].rows.find((r: { kind: string }) => r.kind === 'items').minor;
      expect(b.lines.reduce((n: number, l: { amount_minor: number }) => n + l.amount_minor, 0), b.state).toBe(items);
      expect(b.lines).toMatchObject([{ units: 2, returned_units: 1 }, { units: 2, returned_units: 0 }]);
    }
  });

  it('guests who gave way to others are not called for any more', async () => {
    const ali = await enter('Ali');
    await ring(ali, 'water');
    ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T, party_size: 2 }));
    await settle();
    expect(everything()).toEqual([]);
  });

  it('three groups at a dirty table: "clean it" once', async () => {
    await ordered();
    await payAll(seatingNow().seating_id);
    for (const name of ['Sara', 'Omar', 'Zoya']) {
      const r = await call('POST', '/join', undefined, { code: CODE, name });
      if (r.data.ask !== undefined) await call('POST', '/join', undefined, { code: CODE, name, together: false, asked: r.data.ask.visit_id });
    }
    expect(everything()).toEqual([['dirty', T]]);
  });

  it('the staff’s own ask has no payment mode, whatever the guests chose before (B-3a)', async () => {
    const ali = await ordered();
    await ask(ali, 'visa');
    append('table', 'BillRequested', T, { seating_id: seatingNow().seating_id, table_id: T, by_staff_id: STAFF.manager });
    expect((await view(ali)).bill_asked).toMatchObject({ mode_id: null });
  });

  it('nobody "chooses" once phone ordering is off', async () => {
    await enter('Ali');
    expect(service.floor()).toHaveLength(1);
    setConfig(branch({ enabled: false }));
    expect(service.floor()).toEqual([]);
  });
});
