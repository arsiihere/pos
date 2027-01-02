import { GUEST_ACTOR_ID } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { LineDetailSchema, SnapshotBillingSchema, SnapshotTableQrSchema, type BranchConfig, type EventDraft, type PosEvent } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guestServiceOf } from '../../src/guest';
import { UNDO_MS } from '../../src/guest/pending';
import { buildGuestDoor } from '../../src/guest/listener';
import { GuestService } from '../../src/guest/service';
import { hubBilling } from '../../src/billing/defaults';
import { buildLineDetails } from '../../src/kds/details';
import { cryptoSecrets } from '../../src/lib/secrets';
import { wsHubFor } from '../../src/ws/server';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { drawerDevice, FX, post, sendToKitchen, signInOn, STAFF, startBilling, VX, type Reply, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { commandAs } from './support';

// 02q §3.4, §6.3 (T-5, T-6, T-7, T-15): Send, its five seconds, and the order it becomes. Real staff commands beside it.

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
const orders = () => hub.deps.db.prepare(`SELECT * FROM orders ORDER BY placed_at, order_id`).all() as Array<{ order_id: string; placed_by: string; guest_member_id: string | null; placed_at: number }>;
interface Raised {
  kind: string;
  values: Record<string, unknown>;
  details: Record<string, unknown> | null;
  target: Record<string, unknown>;
}
const raised = (kind: string): Raised[] => events('AlertRaised').map((e) => e.payload as unknown as Raised).filter((a) => a.kind === kind);
const settle = () => new Promise((r) => setImmediate(r));
const cartNames = async (token: string) => (await view(token)).cart.lines.map((l: { name: string; quantity: number }) => `${l.quantity} ${l.name}`);

describe('02q §3.4: from Send to the kitchen', () => {
  it('five seconds with Undo on every phone, then one order at the table, opened for nobody or its order taker', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    await add(ali, FX.naan, { quantity: 4 });
    await add(sara, FX.naan, { quantity: 2 });
    await add(sara, FX.piece, { quantity: 1 });
    const r = await send(ali);
    expect(r.data).toEqual({ state: 'pending', send_id: r.send_id, by: 'Ali', remaining_ms: UNDO_MS });
    hub.clock.advance(1_500);
    const v = await view(sara);
    expect(v).toMatchObject({ pending: { send_id: r.send_id, by: 'Ali', remaining_ms: 3_500, lines: [{ name: 'Naan', quantity: 6 }, { quantity: 1 }] }, cart: { lines: [] }, rounds: [] });
    expect((await add(sara)).reason, 'nobody changes it now').toBe('cart_locked');
    expect((await call('POST', '/quote', sara, {})).reason).toBe('cart_locked');
    expect(orders()).toEqual([]);
    later(3_500);

    const [order] = orders();
    expect(orders()).toHaveLength(1);
    const placed = events('OrderPlaced')[0]!;
    expect(placed).toMatchObject({ actor_id: GUEST_ACTOR_ID, device_id: GUEST_ACTOR_ID, payload: { order_type: 'dine_in', guest: { member_id: order!.guest_member_id } } });
    expect(events('TableOpened')[0]).toMatchObject({ actor_id: GUEST_ACTOR_ID, payload: { table_id: T, party_size: null } });
    expect(events('TableLocked')).toEqual([]);
    const after = await view(sara);
    expect(after).toMatchObject({ state: 'SEATED', shown: 'open', pending: null, notice: null, cart: { lines: [] } });
    expect(after.rounds).toEqual([{ order_id: order!.order_id, source: 'qr', by: 'Ali', placed_at: expect.any(Number), promise_ms: null, lines: expect.arrayContaining([{ item_id: FX.naan, name: 'Naan', quantity: 6, wanted_g: null, status: 'queued' }]) }]);
    // §3.8: whoever pressed Send does not get everything
    const units = events('ItemAdded').filter((e) => (e.payload as { item_id: string }).item_id === FX.naan).flatMap((e) => (e.payload as { guest_units: Array<{ member_id: string; units: number }> }).guest_units);
    const byMember = new Map<string, number>();
    for (const u of units) byMember.set(u.member_id, (byMember.get(u.member_id) ?? 0) + u.units);
    expect([...byMember.values()]).toEqual([4, 2]);

    // the next round goes to the same seating
    await add(sara);
    await send(sara);
    later();
    expect(orders()).toHaveLength(2);
    expect(events('TableOpened')).toHaveLength(1);
    expect((await view(ali)).rounds.map((x: { by: string }) => x.by)).toEqual(['Ali', 'Sara']);
  });

  it('a weighed dish: no price in the total, and "2 kg" in what the table ordered', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.gram, { wanted_g: 2000 });
    await send(ali);
    later();
    expect((await view(ali)).rounds[0].lines).toMatchObject([{ quantity: 1, wanted_g: 2000 }]);
    expect(events('ItemAdded')[0]!.payload).toMatchObject({ wanted_g: 2000, quantity: null });
    const id = (events('ItemAdded')[0]!.payload as { order_item_id: string }).order_item_id;
    const detail = buildLineDetails(hub.deps.db, hub.deps.state.get() as EngineState, [id]).get(id);
    expect(LineDetailSchema.parse(detail), 'the kitchen and the Pass').toMatchObject({ qr: true, wanted_g: 2000, weight_pending: true });
  });

  it('Undo by any member: the lines are back; a second Undo says so again; too late says no', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    await add(ali);
    const r = await send(ali);
    expect((await call('POST', '/undo', sara, { send_id: r.send_id })).data).toMatchObject({ undone: true });
    expect((await call('POST', '/undo', ali, { send_id: r.send_id })).data).toMatchObject({ undone: true });
    expect(await cartNames(ali)).toEqual(['1 Naan']);
    later();
    expect(orders()).toEqual([]);
    expect((await send(ali, { send_id: r.send_id })).data, 'a late repeat never starts a new one').toEqual({ state: 'undone' });
    const again = await send(ali);
    later();
    expect((await call('POST', '/undo', ali, { send_id: again.send_id })).data).toEqual({ undone: false, state: 'sent' });
    expect(orders()).toHaveLength(1);
  });

  it('T-5: two sends at once, ten taps, the same send_id after a lost answer: one order', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    await add(ali);
    const { quote_hash } = await quote(ali);
    const taps = await Promise.all(Array.from({ length: 10 }, (_, i) => send(i % 2 === 0 ? ali : sara, { send_id: i < 5 ? 'send-same' : `send-tap-${i}`, quote_hash })));
    expect(new Set(taps.map((t) => t.data.send_id))).toEqual(new Set(['send-same']));
    expect(taps[9]!.data.by).toBe('Ali');
    later();
    expect((await send(sara, { send_id: 'send-same', quote_hash })).data).toEqual({ state: 'sent', order_id: orders()[0]!.order_id });
    later();
    expect(orders()).toHaveLength(1);
    const other = await send(sara, { send_id: 'send-same', quote_hash: 'another' });
    expect([other.status, other.code]).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('a cart that changed since the popup, an empty one, a dish that is gone: nothing starts', async () => {
    const [ali, sara] = [await enter('Ali'), await enter('Sara')];
    expect((await send(ali)).reason).toBe('empty');
    await add(ali);
    const seen = await quote(ali);
    await add(sara);
    const r = await send(ali, { quote_hash: seen.quote_hash });
    expect([r.status, r.code]).toEqual([409, 'QR_QUOTE_CHANGED']);
    expect(r.details.quote).toMatchObject({ quote_hash: (await quote(ali)).quote_hash, lines: [{ quantity: 2 }], choosing: ['Sara'] });
    await add(ali, FX.piece);
    append('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan });
    const refused = await send(ali);
    expect([refused.status, refused.code]).toEqual([409, 'QR_ITEMS_REFUSED']);
    expect(refused.details.lines).toEqual([{ line_id: expect.any(String), why: 'off' }]);
    expect((await view(ali)).pending).toBeNull();
  });
});

describe('02q §3.4 (4), T-6: what may happen in the five seconds', () => {
  let ali: string;
  beforeEach(async () => {
    ali = await enter('Ali');
    await add(ali, FX.naan, { quantity: 2 });
  });
  const goesNot = async (reason: string, o: { back?: boolean } = {}) => {
    await settle();
    later();
    expect(orders().filter((x) => x.placed_by === GUEST_ACTOR_ID)).toEqual([]);
    const v = await view(ali);
    expect(v.notice).toMatchObject({ kind: 'not_sent', reason });
    if (o.back !== false && v.cart !== undefined) expect(v.cart.lines).toHaveLength(1);
    return v;
  };

  it('sold out or switched off: nothing goes, the lines are back, the dish is named', async () => {
    await add(ali, FX.piece);
    await send(ali);
    append('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan });
    later();
    expect(orders()).toEqual([]);
    expect(await view(ali)).toMatchObject({ pending: null, notice: { reason: 'items', items: ['Naan'] }, cart: { lines: [{ blocked: 'off' }, { blocked: null }] } });
    expect(events('TableOpened'), 'the table stays free').toEqual([]);
    // the next Send clears the notice
    await call('POST', '/quote', ali, { drop_refused: true });
    await send(ali);
    expect((await view(ali)).notice).toBeNull();
  });

  it('another price; a change of the menu that touches none of it lets it go', async () => {
    await send(ali);
    setConfig(menu({}, (c) => ({ items: c.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: i.price_minor + 100 } : i)) })));
    await goesNot('price_changed');
    await send(ali);
    setConfig(menu({ show_status: false }, (c) => ({ items: c.items.map((i) => (i.item_id === FX.naan ? { ...i, price_minor: i.price_minor + 100 } : i)) })));
    later();
    expect(orders()).toHaveLength(1);
  });

  it('[20 P-13] a dearer extra on a dish that waits for its weight, by a price of the type: it does not go', async () => {
    const butter = (dine_in?: number) =>
      menu({}, (c) => ({
        items: c.items.map((i) => (i.item_id === FX.gram ? { ...i, modifier_group_ids: ['M_EXTRA'] } : i)),
        modifier_groups: [...c.modifier_groups, { modifier_group_id: 'M_EXTRA', name: 'Extras', min_choices: 0, max_choices: 2, sort_order: 9, has_plain_options: true, options: [{ option_id: 'O_BUTTER', name: 'Butter', price_minor: 10_000, max_quantity: 2, is_default: false, linked_item_id: null, sort_order: 0 }] }],
        ...(dine_in === undefined ? {} : { type_prices: { dine_in: { options: { O_BUTTER: dine_in } } } }),
      }));
    setConfig(butter());
    await call('POST', '/cart', ali, { op_id: 'fish', op: { kind: 'add', item_id: FX.gram, options: [{ option_id: 'O_BUTTER', quantity: 1 }], deal_choices: [], chips: [], note: '', wanted_g: 1000 } });
    await send(ali);
    setConfig(butter(20_000));
    later();
    expect([orders(), (await view(ali)).notice]).toMatchObject([[], { reason: 'price_changed' }]);
  });

  it('a service charge switched on, or a dearer kilo, in the five seconds: it does not go; a cheaper total does', async () => {
    const charge = (bp: number) => (c: BranchConfig): Partial<BranchConfig> => {
      const { settings, jurisdiction, tax_profiles } = hubBilling({ currency_code: c.currency_code, tax_classes: [], billing: undefined });
      return { billing: SnapshotBillingSchema.parse({ ...settings, payment_modes: settings.payment_modes.map((m) => ({ ...m, tax_rate_bp: 0 })), jurisdiction, tax_profiles, service_charge_on: bp > 0, service_charge_bp: bp, service_charge_scope: 'every_bill' }) };
    };
    setConfig(menu({}, charge(0)));
    await send(ali);
    setConfig(menu({}, charge(1_000)));
    await goesNot('price_changed');
    await call('POST', '/cart', ali, { op_id: 'fish', op: { kind: 'add', item_id: FX.gram, options: [], deal_choices: [], chips: [], note: '', wanted_g: 1000 } });
    await send(ali);
    const kilo = menu({}, charge(1_000));
    setConfig({ ...kilo, items: kilo.items.map((i) => (i.item_id === FX.gram ? { ...i, price_minor: i.price_minor * 2 } : i)) });
    later();
    expect((await view(ali)).notice).toMatchObject({ reason: 'price_changed' });
    setConfig(menu({}, charge(1_000)));
    await send(ali);
    setConfig(menu({}, charge(0)));
    later();
    expect(orders()).toHaveLength(1);
  });

  it('QR switched off; the table paused', async () => {
    await send(ali);
    setConfig(menu({ enabled: false }));
    await goesNot('off', { back: false }); // no cart is shown while phones may not order (§3.2)
    setConfig(menu());
    expect(await cartNames(ali)).toEqual(['2 Naan']);
    await send(ali);
    hub.deps.db.prepare(`INSERT INTO qr_pauses VALUES (?, 'S_MGR', 1)`).run(T);
    await goesNot('paused', { back: false });
    hub.deps.db.prepare('DELETE FROM qr_pauses').run();
    expect(await cartNames(ali)).toEqual(['2 Naan']);
  });

  it('T-15: the day closes with carts and a waiting send, and sends nothing; a refused close changes nothing for the guests', async () => {
    setConfig(menu({}, () => ({ day_min_gap_hours: 0 })));
    const admin = commandAs(hub, 'admin', STAFF.manager);
    await send(ali);
    expect((await admin('CloseBusinessDay', {})).status, 'a drawer is still open').toBe(409);
    await settle();
    expect(await view(ali)).toMatchObject({ shown: 'open', pending: { by: 'Ali' } });
    const shift_id = hub.deps.db.prepare('SELECT shift_id FROM shifts').pluck().get();
    ok(await post(hub, manager, 'count-shift', 'CountShift', { shift_id, counted_minor: 0 }));
    expect(await admin('CloseBusinessDay', {})).toMatchObject({ status: 200, result: { changed: true } });
    const v = await goesNot('day_closed', { back: false });
    expect(v).toMatchObject({ ended: true, reason: 'day_closed' });
    expect(raised('guest_call')).toEqual([]);
  });

  it('staff opened the table for others, or gave no answer: it does not go; the lines wait for the next scan (V-10a)', async () => {
    await send(ali);
    ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T, party_size: 3 }));
    const v = await goesNot('ask_staff', { back: false });
    expect(v).toMatchObject({ ended: true, reason: 'others_seated' });
    const again = await call('POST', '/join', undefined, { code: CODE, token: ali });
    expect(again.data.view.cart.lines).toMatchObject([{ name: 'Naan', quantity: 2 }]);
  });

  it('staff opened it for these guests: the order goes to their seating', async () => {
    await send(ali);
    const visit_id = hub.deps.db.prepare('SELECT visit_id FROM qr_visits').pluck().get();
    ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T, party_size: 3, guest_visit: visit_id }));
    await settle();
    later();
    expect(orders()).toHaveLength(1);
    expect(events('TableOpened')).toHaveLength(1);
    expect((await view(ali)).rounds).toHaveLength(1);
  });

  const seated = async (): Promise<string> => {
    await send(ali);
    later();
    await add(ali, FX.piece);
    return events('TableOpened')[0]!.payload['seating_id' as never] as string;
  };

  it('the party was moved: the order goes to its table', async () => {
    const seating_id = await seated();
    await send(ali);
    ok(await post(hub, manager, 'move-table', 'MoveTable', { seating_id, from_table_id: T, to_table_id: VX.tables.T5 }));
    await settle();
    later();
    expect(orders()).toHaveLength(2);
    expect((await view(ali)).rounds).toHaveLength(2);
    expect(hub.deps.db.prepare('SELECT COUNT(DISTINCT seating_id) FROM seating_orders').pluck().get()).toBe(1);
  });

  it('the bill was paid: it does not go, and nothing is on a bill of its own', async () => {
    const seating_id = await seated();
    await send(ali);
    sendToKitchen(hub);
    const bill = await hub.app.inject({ url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    const total = bill.json().data.totals_by_mode.find((m: { mode_id: string }) => m.mode_id === 'cash').total_minor as number;
    ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, expected_due_minor: total, tendered_minor: total }));
    ok(await post(hub, manager, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: total }));
    await settle();
    later();
    expect(orders()).toHaveLength(1);
    expect(await view(ali)).toMatchObject({ shown: 'paid', notice: { reason: 'bill_paid' } });
  });

  it('the hub fails while it writes: nothing of the order stays and the lines are back', async () => {
    await send(ali);
    hub.deps.db.exec(`CREATE TRIGGER no_order BEFORE INSERT ON processed_commands WHEN NEW.command_type = 'GuestSend' BEGIN SELECT RAISE(ABORT, 'disk'); END`);
    await goesNot('failed');
    expect(events('TableOpened')).toEqual([]);
    hub.deps.db.exec('DROP TRIGGER no_order');
    await send(ali);
    later();
    expect(orders()).toHaveLength(1);
  });
});

describe('02q §8.2, H-5: what the staff see', () => {
  const get = async (url: string) => (await hub.app.inject({ url, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } })).json().data;
  const tileOf = async (table_id: string) => (await get('/queries/table-map')).floors.flatMap((f: any) => f.zones.flatMap((z: any) => z.tables)).find((x: any) => x.table_id === table_id); // eslint-disable-line @typescript-eslint/no-explicit-any -- test JSON

  it('the tile has the last round; the sheet names who sent it; a waiter who opens the table at the same moment is told whose it is', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.naan, { quantity: 3 });
    expect((await get(`/queries/table-guests?table_id=${T}`)).choosing).toMatchObject({ name: 'Ali', items: 3, sending: false });
    await send(ali);
    expect((await get(`/queries/table-guests?table_id=${T}`)).choosing).toMatchObject({ items: 3, sending: true });
    expect((await tileOf(T)).guest).toBeUndefined();
    later();
    const open_table = { table_id: T, party_size: 2 };
    const clash = await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', open_table, lines: [{ order_item_id: hub.deps.ids.next(), item_id: FX.naan, quantity: 1 }] });
    const seating_id = hub.deps.db.prepare('SELECT seating_id FROM qr_visits').pluck().get() as string;
    expect(clash.error).toMatchObject({ code: 'TABLE_NOT_FREE', details: { guest: { seating_id, line_count: 3, name: 'Ali' } } });
    hub.clock.advance(1_000);
    await add(ali, FX.piece, { quantity: 2 });
    await send(ali);
    later();
    expect((await tileOf(T)).guest).toEqual({ last_round_at: orders()[1]!.placed_at, last_round_items: 2, items: 5, name: 'Ali' });
    const rounds = (await get(`/queries/seating-orders?seating_id=${seating_id}`)).orders;
    expect(rounds.map((o: { guest_name?: string }) => o.guest_name)).toEqual(['Ali', 'Ali']);
  });

  it('staff first: the plain refusal, no guest in it, and no guest on the tile or the round', async () => {
    const first = ok(await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', open_table: { table_id: T, party_size: 2 }, lines: [{ order_item_id: hub.deps.ids.next(), item_id: FX.naan, quantity: 1 }] })).result as { seating_id: string };
    const again = await post(hub, manager, 'submit-order', 'SubmitOrder', { order_id: hub.deps.ids.next(), order_type: 'dine_in', open_table: { table_id: T, party_size: 2 }, lines: [{ order_item_id: hub.deps.ids.next(), item_id: FX.naan, quantity: 1 }] });
    expect(again.error).toMatchObject({ code: 'TABLE_NOT_FREE', details: { table_id: T } });
    expect(JSON.stringify(again.error)).not.toContain('guest');
    expect((await tileOf(T)).guest).toBeUndefined();
    expect('guest_name' in (await get(`/queries/seating-orders?seating_id=${first.seating_id}`)).orders[0]).toBe(false);
  });
});

describe('02q C-6, S-1a (T-27): the frame of the guests', () => {
  it('phones that choose, a send while it waits, by table and seating; sent when it changed, to the staff only', async () => {
    const ws = wsHubFor(hub.app);
    const socket = (kind: string, sessionId: string) => ({ kind, sessionId, deviceId: 'd', deviceType: 'tablet', staffId: null, stationId: null });
    vi.spyOn(ws, 'connectedSessions').mockReturnValue([socket('staff', 'S'), socket('station', 'K')] as never);
    const told: unknown[] = [];
    vi.spyOn(ws, 'sendToSessions').mockImplementation((to, frame) => void ((frame as { type: string }).type === 'guests' && told.push([to, (frame as { tables: unknown }).tables])));
    const tick = () => (service.tick(), told.splice(0));
    expect(tick()).toEqual([]);
    const ali = await enter('Ali');
    await enter('Sara');
    const at = (o: object) => [[['S'], [{ table_id: T, seating_id: null, phones: 2, sending: false, ...o }]]];
    expect(tick()).toEqual(at({}));
    expect(tick(), 'nothing new').toEqual([]);
    await add(ali, FX.naan, { quantity: 3 });
    await send(ali);
    expect(tick()).toEqual(at({ sending: true }));
    later();
    expect(tick(), 'seated: no longer choosing').toEqual([[['S'], []]]);
    await add(ali, FX.naan, { quantity: 1 });
    const again = await send(ali);
    expect(tick()).toEqual(at({ seating_id: expect.any(String), sending: true }));
    await call('POST', '/undo', ali, { send_id: again.data.send_id });
    expect(tick(), 'taken back').toEqual([[['S'], []]]);
  });
});

describe('02q §6.5: what the staff hear', () => {
  const recipients = () => events('AttemptSent').flatMap((e) => (e.payload as unknown as { recipients: Array<{ staff_id?: string }> }).recipients.map((r) => r.staff_id));

  it('an order that went: the table’s team, with its items and the allergy, and no guest’s name', async () => {
    setConfig(menu({ note_chips: [{ chip_id: 'nuts', en: 'No nuts (allergy)', ur: 'گری دار میوے نہیں', allergy: true }, { chip_id: 'mild', en: 'Less spicy', ur: 'کم مرچ', allergy: false }] }));
    const ali = await enter('Ali');
    await add(ali, FX.naan, { quantity: 3 });
    await add(ali, FX.piece, { chips: ['nuts', 'mild'] });
    await send(ali);
    later();
    const [order] = orders();
    expect(raised('guest_order')).toMatchObject([{ target: { kind: 'table_team', table_id: T, depth: 'owner' }, values: { order_id: order!.order_id, table_id: T }, details: { quantity: 4, reason: 'No nuts (allergy)' } }]);
    expect(recipients()).toContain(STAFF.manager);
    expect(JSON.stringify(events('AlertRaised'))).not.toContain('Ali');
  });

  it('one that did not: what it was, one open card per visit; not when the staff closed the ordering themselves', async () => {
    const ali = await enter('Ali');
    await add(ali, FX.naan, { quantity: 6 });
    append('stock', 'ItemMadeAvailable', FX.naan, { item_id: FX.naan });
    for (let i = 0; i < 2; i += 1) {
      await send(ali);
      append('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan });
      later();
      append('stock', 'ItemMadeAvailable', FX.naan, { item_id: FX.naan });
    }
    expect(hub.deps.db.prepare("SELECT COUNT(*) FROM alerts WHERE kind = 'guest_call' AND state = 'open'").pluck().get()).toBe(1);
    expect(raised('guest_call').slice(-1)).toMatchObject([{ values: { reason: 'not_sent', table_id: T, seating_id: null }, details: { lines: [{ name: 'Naan', quantity: 6, state: 'not_sent' }] } }]);
    expect(recipients()).toContain(STAFF.manager);
    await send(ali);
    setConfig(menu({ enabled: false }));
    later();
    expect((await view(ali)).notice.reason).toBe('off');
    expect(raised('guest_call')).toHaveLength(2);
  });

  it('staff seated others: the person who opened the table hears what was not sent', async () => {
    const ali = await enter('Ali');
    await add(ali);
    await send(ali);
    const { seating_id } = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T, party_size: 3 })).result as { seating_id: string };
    await settle();
    expect(raised('guest_call')).toMatchObject([{ target: { kind: 'table_team', table_id: T }, values: { seating_id } }]);
  });

  it('tables joined while it waits: both visits are over, nothing goes (V-6)', async () => {
    const ali = await enter('Ali');
    await add(ali);
    await send(ali);
    later();
    const into = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T5, party_size: 2 })).result!['seating_id'];
    const seating_id = hub.deps.db.prepare('SELECT seating_id FROM qr_visits').pluck().get();
    await add(ali);
    await send(ali);
    ok(await post(hub, manager, 'merge-tables', 'MergeTables', { table_id: T, table_seating_id: seating_id, into_table_id: VX.tables.T5, into_seating_id: into }));
    await settle();
    later();
    expect(orders()).toHaveLength(1);
    expect(await view(ali)).toMatchObject({ ended: true, reason: 'merged', notice: { reason: 'ask_staff' } });
    expect(raised('guest_call')).toHaveLength(1);
  });
});

describe('02q, the review of tasks 9 and 10: races and losses', () => {
  const openCalls = () => (hub.deps.db.prepare("SELECT values_json FROM alerts WHERE kind = 'guest_call' AND state = 'open'").pluck().all() as string[]).length;

  it('something breaks after the order is saved: it is sent, not "not sent"; the lines do not come back', async () => {
    const ali = await enter('Ali');
    await add(ali);
    const { quote_hash } = await quote(ali);
    const r = await send(ali, { quote_hash });
    let once = true;
    hub.deps.writer.addAfterCommit((appended) => {
      if (once && appended.some((e) => e.event_type === 'OrderPlaced')) {
        once = false;
        throw new Error('a later hook broke');
      }
    });
    later();
    expect(orders()).toHaveLength(1);
    expect(await view(ali)).toMatchObject({ notice: null, pending: null, cart: { lines: [] }, rounds: [{ by: 'Ali' }] });
    expect(openCalls()).toBe(0);
    expect((await send(ali, { send_id: r.send_id, quote_hash })).data).toMatchObject({ state: 'sent' });
  });

  it('the fold of a join of tables failed: the order never goes to the seating that is gone', async () => {
    const ali = await enter('Ali');
    await add(ali);
    await send(ali);
    later();
    const seating_id = hub.deps.db.prepare('SELECT seating_id FROM qr_visits').pluck().get();
    const into = ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: VX.tables.T5, party_size: 2 })).result!['seating_id'];
    await add(ali);
    await send(ali);
    hub.deps.db.exec("CREATE TRIGGER no_fold BEFORE INSERT ON qr_party_joins BEGIN SELECT RAISE(ABORT, 'fold'); END");
    ok(await post(hub, manager, 'merge-tables', 'MergeTables', { table_id: T, table_seating_id: seating_id, into_table_id: VX.tables.T5, into_seating_id: into }));
    hub.deps.db.exec('DROP TRIGGER no_fold');
    later(); // no guest has asked anything since: the timer comes first
    expect(orders()).toHaveLength(1);
    expect(await view(ali)).toMatchObject({ ended: true, notice: { kind: 'not_sent' } });
  });

  it('the dish leaves the menu meanwhile: it still has its name, for the guests and for the staff', async () => {
    const ali = await enter('Ali');
    await add(ali);
    await send(ali);
    setConfig(menu({}, (c) => ({ items: c.items.filter((i) => i.item_id !== FX.naan) })));
    later();
    expect((await view(ali)).notice).toMatchObject({ reason: 'items', items: ['Naan'] });
    expect(raised('guest_call')).toMatchObject([{ details: { lines: [{ name: 'Naan' }] } }]);
  });

  it('"did not go" ends when the next order goes; a later failure is a card of its own', async () => {
    const ali = await enter('Ali');
    const fail = async () => {
      await send(ali);
      append('stock', 'ItemMadeUnavailable', FX.naan, { item_id: FX.naan });
      later();
      append('stock', 'ItemMadeAvailable', FX.naan, { item_id: FX.naan });
    };
    await add(ali, FX.naan, { quantity: 6 });
    await fail();
    expect(openCalls()).toBe(1);
    await fail();
    expect(openCalls(), 'the newer one takes the place of the older').toBe(1);
    await send(ali);
    later();
    expect([orders().length, openCalls()]).toEqual([1, 0]);
    await add(ali, FX.naan, { quantity: 3 });
    await fail();
    expect(openCalls()).toBe(1);
    expect(raised('guest_call').at(-1)).toMatchObject({ details: { lines: [{ quantity: 3 }] } });
    // QA P3-6: a weighed dish says how much was asked for
    await add(ali, FX.gram, { wanted_g: 2000 });
    await fail();
    expect(raised('guest_call').at(-1)!.details).toMatchObject({ lines: [{ name: 'Naan' }, { name: expect.stringMatching(/ 2 kg$/) as string }] });
  });

  it('a phone cannot walk away to another table while its order waits; afterwards it can', async () => {
    append('table', 'TableQrCodeSet', VX.tables.T5, { table_id: VX.tables.T5, code: 'AAAAAAAAAAA5', by_staff_id: STAFF.manager });
    const ali = await enter('Ali');
    await add(ali);
    const r = await send(ali);
    const away = () => call('POST', '/join', undefined, { code: 'AAAAAAAAAAA5', token: ali });
    expect((await away()).reason).toBe('cart_locked');
    expect((await call('POST', '/undo', ali, { send_id: r.send_id })).data).toMatchObject({ undone: true });
    expect((await away()).data.view.cart.lines).toHaveLength(1);
    expect(orders()).toEqual([]);
  });

  it('a send is on the disk before the phone hears "pending" (C-1); one that cannot be saved does not start', async () => {
    const ali = await enter('Ali');
    await add(ali);
    await send(ali);
    const stored = () => JSON.parse(hub.deps.db.prepare('SELECT cart_json FROM qr_carts').pluck().get() as string);
    expect(stored()).toMatchObject({ lines: [], pending: [{ lines: [{ quantity: 1 }] }] });
    later();
    await add(ali);
    const { quote_hash } = await quote(ali);
    hub.deps.db.exec("CREATE TRIGGER no_cart BEFORE UPDATE ON qr_carts BEGIN SELECT RAISE(ABORT, 'disk'); END");
    expect((await send(ali, { quote_hash })).status).toBe(500);
    hub.deps.db.exec('DROP TRIGGER no_cart');
    expect(await view(ali)).toMatchObject({ pending: null, cart: { lines: [{ quantity: 1 }] } });
    later();
    expect(orders()).toHaveLength(1);
  });

  it('lines that come along count beside the ones that wait (C-3)', async () => {
    append('table', 'TableQrCodeSet', VX.tables.T5, { table_id: VX.tables.T5, code: 'AAAAAAAAAAA5', by_staff_id: STAFF.manager });
    const ali = await enter('Ali');
    await add(ali);
    await send(ali);
    later(); // seated: a phone may join while the next order waits
    const fill = async (token: string) => {
      for (let i = 0; i < 40; i += 1) {
        hub.clock.advance(1_000);
        expect((await add(token, FX.naan, { note: `n${i}` })).status).toBe(200);
      }
    };
    await fill(ali);
    const sara = (await call('POST', '/join', undefined, { code: 'AAAAAAAAAAA5', name: 'Sara' })).data.token as string;
    await fill(sara);
    const r = await send(ali);
    const come = await call('POST', '/join', undefined, { code: CODE, token: sara });
    expect(come.status).toBe(200);
    expect(come.data.view.cart.lines).toEqual([]);
    await call('POST', '/undo', ali, { send_id: r.send_id });
    expect((await view(ali)).cart.lines).toHaveLength(40);
  });

  it('an ended visit that is only read does not come back into the memory', async () => {
    const ali = await enter('Ali');
    await add(ali);
    ok(await post(hub, manager, 'open-table', 'OpenTable', { table_id: T, party_size: 3 }));
    await settle();
    service.flushCarts();
    expect((await view(ali)).ended).toBe(true);
    expect(service.carts.size()).toBe(0);
  });
});

describe('02q T-7: a hub that stops', () => {
  /** the same database under a new process: nothing in the memory, the visits' folds as at boot */
  const restart = async () => {
    service.sends.stop(); // the timers of a dead process never fire
    await door.close();
    service = new GuestService(hub.deps, { onChanges: () => undefined, needsRepair: () => false, repaired: () => undefined }, hub.app.log, () => {
      throw new Error('not used');
    });
    door = openDoor();
  };

  it('while it waits: nothing went, the lines are back, "please send again"', async () => {
    const ali = await enter('Ali');
    await add(ali);
    const r = await send(ali); // saved with the send itself (C-1)
    await restart();
    expect(await view(ali)).toMatchObject({ pending: null, notice: { reason: 'restart' }, cart: { lines: [{ quantity: 1 }] } });
    expect(orders()).toEqual([]);
    await add(ali);
    expect((await view(ali)).notice).toBeNull();
    expect((await call('POST', '/undo', ali, { send_id: r.send_id })).data).toEqual({ undone: false, state: 'unknown' });
  });

  it('right after the commit: the order is there once, and its lines never come back', async () => {
    const ali = await enter('Ali');
    await add(ali);
    const { quote_hash } = await quote(ali);
    const r = await send(ali, { quote_hash });
    later();
    await restart(); // before the cart was saved again
    expect(orders()).toHaveLength(1);
    expect(await view(ali)).toMatchObject({ pending: null, notice: null, cart: { lines: [] }, rounds: [{ by: 'Ali' }] });
    expect((await send(ali, { send_id: r.send_id, quote_hash })).data).toMatchObject({ state: 'sent' });
  });
});
