import { GUEST_ACTOR_ID } from '@pos/domain';
import { SnapshotBillingSchema, SnapshotTableQrSchema, type BranchConfig, type EventDraft, type PosEvent } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guestServiceOf } from '../../src/guest';
import { UNDO_MS } from '../../src/guest/pending';
import { buildGuestDoor } from '../../src/guest/listener';
import { GuestService } from '../../src/guest/service';
import { hubBilling } from '../../src/billing/defaults';
import { cryptoSecrets } from '../../src/lib/secrets';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { drawerDevice, FX, post, sendToKitchen, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';

// 02q §3.11 (T-13, T-14): the guests call somebody and ask for the bill; real staff commands beside it.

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
