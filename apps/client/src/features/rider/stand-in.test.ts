import { beforeEach, describe, expect, it } from 'vitest';
import type { RiderStop } from './native';
import { riderStandIn, type StandIn } from './stand-in';

// 12r §8.2: the browser's stand-in, against a scripted hub. The phone's own rules are proved in apps/rider (Gradle).

const T0 = 1_798_500_000_000;
const OPEN: RiderStop = {
  order_id: 'O11', token_label: 'D11', state: 'out', customer_name: 'Omar', phone: '03001234567', area_name: 'Lake View', address_text: 'Tower 2', landmark: null, note: null,
  promised_at: T0, items: [{ qty: 2, name: 'Karahi' }], paid: false, sent_again: false, dues: [{ mode_id: 'M_CASH', label: 'Cash', kind: 'cash', due_minor: 174_000 }, { mode_id: 'M_JC', label: 'JazzCash', kind: 'static_qr', due_minor: 158_000 }],
  pays_with_minor: null, change_minor: null,
};

interface Req { path: string; headers: Record<string, string>; body: Record<string, unknown> | null }

let now: number;
let calls: Req[];
let ids: number;
let disk: Map<string, string>;
let trips: Array<{ trip_id: string; dispatched_at: number; float_minor: number; stops: RiderStop[] }>;
let answer: (r: Req) => { status: number; body: unknown } | null | 'offline';

const ok = (data: unknown) => ({ status: 200, body: { data } });
const no = (status: number, code: string, details: unknown = {}) => ({ status, body: { error: { code, message: code, details } } });

function hub(r: Req): { status: number; body: unknown } {
  switch (r.path) {
    case '/health': return ok({ status: 'ready', provisioned: true, hub_version: '1', branch_id: 'BR1' });
    case '/pair/requests': return ok({ request_id: 'R1', poll_secret: 'ps', display_code: 'K7M2QX', expires_at: T0 });
    case '/pair/requests/R1': return ok({ status: 'approved', device_id: 'DEV1', device_token: 'dt', device_type: 'rider', tenant_id: 'TEN', branch_id: 'BR1' });
    case '/queries/staff-roster': return ok({ staff: [{ staff_id: 'A', display_name: 'Owais' }, { staff_id: 'B', display_name: 'Kashif' }] });
    case '/auth/pin': return ok({ session_token: 'st', staff_id: r.body!['staff_id'], display_name: 'Owais' });
    case '/queries/my-trips': return ok({ now_ms: now, tracking: false, trips, returned: [] });
    default: return ok({});
  }
}

const make = (more: Partial<Parameters<typeof riderStandIn>[0]> = {}): StandIn =>
  riderStandIn({
    ...more,
    fetch: (async (url: string, init?: RequestInit) => {
      const r: Req = { path: url, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body === undefined ? null : (typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : { bytes: [...(init.body as Uint8Array).slice(0, 3)] }) };
      calls.push(r);
      const a = answer(r);
      if (a === 'offline') throw new TypeError('Failed to fetch');
      const { status, body } = a ?? hub(r);
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    }) as typeof fetch,
    now: () => now,
    newId: () => `ID${++ids}`,
    storage: { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => void disk.set(k, v) },
  });

let phone: StandIn;
const commands = () => calls.filter((c) => c.path.startsWith('/commands/'));

async function onTrip(...stops: RiderStop[]) {
  expect(await phone.setHub('hub.test:3000')).toBeNull();
  expect(await phone.pair()).toBeNull();
  await phone.round();
  expect(await phone.signIn({ staff_id: 'A', pin: '1234' })).toEqual({ result: 'done' });
  trips = [{ trip_id: 'T1', dispatched_at: T0 - 60_000, float_minor: 0, stops }];
  await phone.round();
  calls = [];
}

beforeEach(() => {
  now = T0;
  calls = [];
  ids = 0;
  disk = new Map();
  trips = [];
  answer = () => null;
  phone = make();
});

describe('[12r §8.2] riderStandIn', () => {
  it('a whole trip: address, code, approved, PIN, trip, cash, came back, sign-out', async () => {
    expect((await phone.state()).paired).toBe(false);
    await phone.setHub('hub.test:3000');
    await phone.pair('Owais phone');
    expect((await phone.state()).pairing).toEqual({ code: 'K7M2QX', error: null });
    expect(calls.at(-1)!.body).toEqual({ device_name: 'Owais phone', hardware_hint: 'rider' });
    await phone.round();
    let s = await phone.state();
    expect(s).toMatchObject({ paired: true, network: 'wifi', pairing: { code: null, error: null }, people: [{ staff_id: 'A', name: 'Owais' }, { staff_id: 'B', name: 'Kashif' }], session: null });

    await phone.signIn({ staff_id: 'A', pin: '1234' });
    trips = [{ trip_id: 'T1', dispatched_at: T0, float_minor: 50_000, stops: [OPEN, { ...OPEN, order_id: 'O12', token_label: 'D12' }] }];
    await phone.round();
    s = await phone.state();
    expect(s.trips[0]!.stops.map((x) => x.customer_name)).toEqual(['Omar', 'Omar']);

    calls = [];
    const id = await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    await phone.cameBack({ order_id: 'O12', reason: 'other', note: ' Gate closed ' });
    s = await phone.state();
    expect(s.trips[0]!.stops.map((x) => [x.state, x.said ?? null])).toEqual([['delivered_here', 'cash'], ['came_back_here', null]]);
    expect(s.queue[0]).toEqual({ command_id: id, staff_id: 'A', order_id: 'O11', trip_id: 'T1', undo_ms: 10_000, stuck: false });
    await phone.round();
    expect(commands()).toEqual([]);
    expect(await phone.signOut()).toEqual({ result: 'unsent', taps: 2 });

    now += 10_000;
    trips = [{ ...trips[0]!, stops: trips[0]!.stops.map((x) => ({ ...x, state: x.order_id === 'O11' ? 'delivered' : 'came_back' })) }];
    await phone.round();
    const [a, b] = commands();
    expect(a!.path).toBe('/commands/mark-delivery-delivered');
    expect(a!.headers).toMatchObject({ Authorization: 'Bearer dt', 'X-Session-Token': 'st', 'X-Queued-At': String(T0) });
    expect(a!.headers).not.toHaveProperty('X-Client-Version');
    expect(a!.body).toEqual({
      command_id: id, command_type: 'MarkDeliveryDelivered', tenant_id: 'TEN', branch_id: 'BR1', device_id: 'DEV1', actor_id: 'A', occurred_at: T0,
      payload: { order_id: 'O11', trip_id: 'T1', rider_said: 'cash' },
    });
    expect(b!.path).toBe('/commands/mark-delivery-came-back');
    expect(b!.body!['payload']).toMatchObject({ order_id: 'O12', trip_id: 'T1', reason: 'other', note: 'Gate closed', came_back_id: expect.any(String) as string });
    s = await phone.state();
    expect(s.queue).toEqual([]);
    expect(s.trips[0]!.stops.map((x) => [x.state, x.said ?? null, x.phone ?? null])).toEqual([['delivered', 'cash', null], ['came_back', null, null]]);
    expect(await phone.signOut()).toEqual({ result: 'done' });
    expect((await phone.state()).session).toBeNull();
  });

  it('[12r DP-3, DP-4, DP-9, PH-2] a wallet payment: #16, then #3, then its picture to the row that stands', async () => {
    await onTrip(OPEN);
    const photo_id = await phone.takePhoto({ order_id: 'O11', mode_id: 'M_JC', reference: '0412' });
    expect((await phone.state()).photos).toEqual([{ photo_id, order_id: 'O11', mode_id: 'M_JC', reference: '0412', at: T0, ready: true }]);
    const id = await phone.deliver({ order_id: 'O11', mode_id: 'M_JC', reference: ' 0412 77 ', photo_id: photo_id! });
    let s = await phone.state();
    expect(s.queue).toEqual([{ command_id: id, staff_id: 'A', order_id: 'O11', trip_id: 'T1', undo_ms: 10_000, stuck: false }]);
    expect(s.trips[0]!.stops[0]).toMatchObject({ state: 'delivered_here', said: null, paid_by: { label: 'JazzCash', kind: 'static_qr', amount_minor: 158_000 } });
    expect(s.photos).toEqual([]);
    now += 10_000;
    answer = (r) => (r.path === '/commands/record-door-payment' ? ok({ result: { changed: false, door_payment_id: 'THEIRS' } }) : null);
    trips = [{ ...trips[0]!, stops: [{ ...OPEN, state: 'delivered', door_payment: { door_payment_id: 'THEIRS', state: 'live', mode_id: 'M_JC', shown_minor: 158_000 } } as RiderStop] }];
    await phone.round();
    expect(calls.map((c) => c.path)).toEqual(['/commands/record-door-payment', '/commands/mark-delivery-delivered', '/queries/my-trips', '/delivery/door-payments/THEIRS/photo']);
    expect(calls[0]!.body!['payload']).toEqual({ order_id: 'O11', trip_id: 'T1', door_payment_id: expect.any(String) as string, mode_id: 'M_JC', shown_minor: 158_000, reference: '0412 77', with_photo: true });
    expect(calls[1]!.body!['payload']).toEqual({ order_id: 'O11', trip_id: 'T1' });
    expect(calls[3]).toMatchObject({ headers: { 'Content-Type': 'image/jpeg', 'X-Session-Token': 'st' }, body: { bytes: [0xff, 0xd8, 0xff] } });
    s = await phone.state();
    expect(s.trips[0]!.stops[0]).toMatchObject({ state: 'delivered', paid_by: { label: 'JazzCash' } });
    calls = [];
    await phone.round();
    expect(calls.map((c) => c.path)).toEqual(['/queries/my-trips']);
  });

  // ⚠️ 12r QA R-17: where there is a canvas the picture shows the order, the number and the amount; the kit's check looks at it in Chromium
  it('[R-17] the picture gets the order, the number typed and the amount', async () => {
    const lines: string[][] = [];
    phone = make({ picture: async (l: string[]) => (lines.push(l), new Uint8Array([0xff, 0xd8, 0xff, 0xd9])) });
    await onTrip(OPEN);
    const photo_id = (await phone.takePhoto({ order_id: 'O11', mode_id: 'M_JC', reference: '0412' }))!;
    await phone.deliver({ order_id: 'O11', mode_id: 'M_JC', reference: '0412 77', photo_id });
    now += 10_000;
    await phone.round();
    expect(lines).toEqual([['D11', 'JazzCash', 'Rs 1,580', '0412 77']]);
  });

  it('[R-24] cash given back to him: kept through a restart, never shown to another rider', async () => {
    const back = [{ token_label: 'D26', cash_minor: 174_000, at: T0 - 1, by_name: 'Sana' }];
    answer = (r) => (r.path === '/queries/my-trips' ? ok({ now_ms: now + 5_000, tracking: false, trips, returned: r.headers['X-Session-Token'] === 'st' ? back : [] }) : null);
    await onTrip();
    expect((await phone.state()).returned).toEqual(back);
    expect((await phone.state()).hub_ms).toBe(now + 5_000); // the hub's clock, not the phone's
    phone = make();
    expect((await phone.state()).returned).toEqual(back);
    await phone.signOut();
    expect((await phone.state()).returned).toEqual([]);
    answer = (r) => (r.path === '/queries/my-trips' ? 'offline' : null);
    expect(await phone.signIn({ staff_id: 'B', pin: '1234' })).toEqual({ result: 'done' });
    expect((await phone.state()).returned).toEqual([]);
  });

  it('undo takes the payment and its picture back; a refused payment is one card and does not stop Delivered', async () => {
    await onTrip(OPEN);
    const photo_id = (await phone.pickPhoto({ order_id: 'O11', mode_id: 'M_JC' }))!;
    expect(await phone.undo(await phone.deliver({ order_id: 'O11', mode_id: 'M_JC', photo_id }))).toBe(true);
    let s = await phone.state();
    expect([s.queue, s.photos, s.trips[0]!.stops[0]!.paid_by]).toEqual([[], [], null]);
    await phone.deliver({ order_id: 'O11', mode_id: 'M_JC' });
    now += 10_000;
    answer = (r) => (r.path === '/commands/record-door-payment' ? no(409, 'DELIVERY_STATE_CHANGED', { state: 'delivered' }) : null);
    await phone.round();
    expect(commands()).toHaveLength(2);
    s = await phone.state();
    expect(s.notices).toMatchObject([{ kind: 'refused', tap: { token_label: 'D11', what: 'door', amount_minor: 158_000, mode: 'JazzCash' } }]);
  });

  it('[12r DP-15] the rules: once per person, also after a revoke', async () => {
    await onTrip();
    expect((await phone.state()).session?.rules_read).toBe(false);
    await phone.understoodRules();
    expect((await phone.state()).session?.rules_read).toBe(true);
    await phone.signIn({ staff_id: 'B', pin: '1' });
    expect((await phone.state()).session?.rules_read).toBe(false);
    await phone.signIn({ staff_id: 'A', pin: '1' });
    expect((await phone.state()).session?.rules_read).toBe(true);
  });

  it('[12r RT-4, v0.11] the hub\'s word about the money and the bag: on a phone that made no tap, and over what this phone remembers; his own waiting tap goes first', async () => {
    const said = async () => (await phone.state()).trips[0]!.stops.map((x) => [x.state, x.said ?? null, x.bag ?? null, x.paid_by?.label ?? null]);
    const jc = { door_payment_id: 'P1', state: 'live', mode_id: 'M_JC', shown_minor: 158_000, has_reference: false, has_photo: false };
    const hubStop = (order_id: string, over: object) => ({ ...OPEN, order_id, door_payment: null, rider_said: null, bag: null, ...over }) as RiderStop;
    await onTrip(hubStop('O1', { state: 'delivered', rider_said: 'cash' }), hubStop('O2', { state: 'came_back', bag: 'waiting' }), hubStop('O3', { state: 'delivered', door_payment: jc }), hubStop('O4', {}), hubStop('O5', {}), hubStop('O6', {}));
    expect(await said()).toEqual([['delivered', 'cash', null, null], ['came_back', null, 'waiting', null], ['delivered', null, null, 'JazzCash'], ['out', null, null, null], ['out', null, null, null], ['out', null, null, null]]);
    await phone.deliver({ order_id: 'O4', mode_id: 'M_CASH' });
    await phone.deliver({ order_id: 'O5', mode_id: 'M_JC' });
    await phone.deliver({ order_id: 'O6', mode_id: 'M_CASH' });
    trips = [{ ...trips[0]!, stops: [hubStop('O4', { state: 'came_back', bag: 'here' }), hubStop('O5', { state: 'delivered' }), hubStop('O6', { state: 'delivered', door_payment: jc })] }];
    await phone.round(); // the taps wait for their 10 s
    expect(await said()).toEqual([['delivered_here', 'cash', 'here', null], ['delivered_here', null, null, 'JazzCash'], ['delivered_here', 'cash', null, null]]);
    now += 10_000;
    answer = (r) => (r.path.startsWith('/commands/') ? no(409, 'DELIVERY_NOT_OUT', { state: 'came_back' }) : null);
    await phone.round();
    // O4: he still has that cash; O5: the hub knows no payment, it is cash to bring; O6: the counter typed the wallet
    expect(await said()).toEqual([['came_back', 'cash', 'here', null], ['delivered', null, null, null], ['delivered', 'cash', null, 'JazzCash']]);
  });

  it('undo inside the 10 s; not after', async () => {
    await onTrip(OPEN);
    const id = await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    now += 9_999;
    expect(await phone.undo(id)).toBe(true);
    expect((await phone.state()).trips[0]!.stops[0]).toMatchObject({ state: 'out' });
    const again = await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    now += 10_000;
    expect(await phone.undo(again)).toBe(false);
  });

  it('on the road nothing is lost: the tap keeps its time and its id', async () => {
    await onTrip(OPEN);
    phone.setOnline(false);
    const id = await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    now += 3_600_000;
    await phone.round();
    expect(calls).toEqual([]);
    expect((await phone.state()).network).toBe('none');
    phone = make(); // the page was reloaded
    expect((await phone.state()).trips[0]!.stops[0]!.state).toBe('delivered_here');
    answer = (r) => (r.path.startsWith('/commands/') ? 'offline' : null);
    await phone.round();
    answer = () => null;
    await phone.round();
    expect(commands().map((c) => [c.body!['command_id'], c.headers['X-Queued-At']])).toEqual([[id, String(T0)], [id, String(T0)]]);
    expect(calls.map((c) => c.path)).toEqual(['/health', '/commands/mark-delivery-delivered', '/health', '/commands/mark-delivery-delivered', '/queries/my-trips']);
  });

  it('a refused tap leaves as a card; closing it removes it', async () => {
    await onTrip(OPEN);
    await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    now += 10_000;
    answer = (r) => (r.path.startsWith('/commands/') ? no(409, 'DELIVERY_STATE_CHANGED', { state: 'came_back' }) : null);
    await phone.round();
    const s = await phone.state();
    expect(s.queue).toEqual([]);
    expect(s.notices).toEqual([{ id: 1, kind: 'refused', tap: { token_label: 'D11', what: 'cash', amount_minor: 174_000 }, at: T0, code: 'DELIVERY_STATE_CHANGED', state: 'came_back' }]);
    await phone.closeNotice(1);
    expect((await phone.state()).notices).toEqual([]);
  });

  it('an ended session keeps the taps; the PIN sends them', async () => {
    await onTrip(OPEN);
    await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    now += 10_000;
    answer = (r) => (r.path.startsWith('/commands/') ? no(401, 'SESSION_EXPIRED') : null);
    await phone.round();
    expect(await phone.state()).toMatchObject({ session: { staff_id: 'A', signed_in: false }, queue: [{ order_id: 'O11' }] });
    answer = () => null;
    await phone.signIn({ staff_id: 'A', pin: '1234' });
    await phone.round();
    expect((await phone.state()).queue).toEqual([]);
  });

  it('a revoke wipes the phone and keeps one card', async () => {
    await onTrip(OPEN);
    await phone.setLanguage('ur');
    await phone.deliver({ order_id: 'O11', mode_id: 'M_CASH' });
    now += 10_000;
    answer = (r) => (r.path.startsWith('/commands/') ? no(403, 'DEVICE_REVOKED') : null);
    await phone.round();
    expect(await phone.state()).toMatchObject({ paired: false, session: null, trips: [], queue: [], language: 'ur', notices: [{ kind: 'not_sent', taps: [{ token_label: 'D11' }] }] });
  });

  it('no token before /health names the branch; a login page is no answer', async () => {
    await onTrip(OPEN);
    phone = make();
    answer = (r) => (r.path === '/health' ? ok({ status: 'ready', provisioned: true, hub_version: '1', branch_id: 'BR2' }) : null);
    await phone.round();
    expect(calls.map((c) => c.path)).toEqual(['/health']);
    expect(calls[0]!.headers).toEqual({});
    answer = (r) => (r.path === '/queries/my-trips' ? { status: 200, body: '<html>Log in</html>' } : null);
    await phone.round();
    expect((await phone.state()).trips).toHaveLength(1);
  });

  it('sign-in: taken by another rider, wrong PIN, no hub', async () => {
    await onTrip();
    answer = (r) => (r.path === '/auth/pin' ? no(409, 'DEVICE_SESSION_ACTIVE', { display_name: 'Kashif' }) : null);
    expect(await phone.signIn({ staff_id: 'B', pin: '1' })).toEqual({ result: 'take_over', name: 'Kashif' });
    answer = (r) => (r.path === '/auth/pin' ? no(401, 'PIN_INVALID') : null);
    expect(await phone.signIn({ staff_id: 'B', pin: '1' })).toEqual({ result: 'refused', code: 'PIN_INVALID' });
    // R-03: the wrong PIN that used the last try has locked him; the hub still calls it PIN_INVALID
    answer = (r) => (r.path === '/auth/pin' ? no(401, 'PIN_INVALID', { attempts_remaining: 1 }) : null);
    expect(await phone.signIn({ staff_id: 'B', pin: '1' })).toEqual({ result: 'refused', code: 'PIN_INVALID' });
    answer = (r) => (r.path === '/auth/pin' ? no(401, 'PIN_INVALID', { attempts_remaining: 0 }) : null);
    expect(await phone.signIn({ staff_id: 'B', pin: '1', takeover: true })).toEqual({ result: 'refused', code: 'PIN_LOCKED_OUT' });
    phone.setOnline(false);
    expect(await phone.signIn({ staff_id: 'B', pin: '1' })).toEqual({ result: 'no_wifi' });
  });

  it('approved as another kind, or too late', async () => {
    await phone.setHub('hub.test:3000');
    await phone.pair();
    answer = (r) => (r.path === '/pair/requests/R1' ? ok({ status: 'approved', device_type: 'tablet', device_token: 'x' }) : null);
    await phone.round();
    expect(await phone.state()).toMatchObject({ paired: false, pairing: { code: null, error: 'not_rider' } });
    answer = () => null;
    await phone.pair();
    answer = (r) => (r.path === '/pair/requests/R1' ? no(404, 'PAIRING_REQUEST_NOT_FOUND') : null);
    await phone.round();
    expect((await phone.state()).pairing.error).toBe('expired');
  });

  it('refuses what the phone refuses', async () => {
    await onTrip(OPEN, { ...OPEN, order_id: 'O12', paid: true, dues: [] });
    const why = (p: Promise<unknown>) => p.then(() => 'saved', (e: { why: string }) => e.why);
    expect(await why(phone.deliver({ order_id: 'O11', mode_id: 'M_NO' }))).toBe('bad_choice');
    expect(await why(phone.deliver({ order_id: 'O11', mode_id: 'M_CASH', reference: '1' }))).toBe('bad_choice');
    expect(await why(phone.deliver({ order_id: 'O11', mode_id: 'M_JC', photo_id: 'P9' }))).toBe('bad_choice');
    expect(await why(phone.deliver({ order_id: 'O11' }))).toBe('bad_choice');
    expect(await why(phone.deliver({ order_id: 'O11', already_paid: true }))).toBe('bad_choice');
    expect(await why(phone.cameBack({ order_id: 'O11', reason: 'other' }))).toBe('bad_choice');
    expect(await why(phone.deliver({ order_id: 'O99' }))).toBe('not_found');
    expect(await why(phone.takePhoto({ order_id: 'O11', mode_id: 'M_CASH' }))).toBe('bad_choice');
    expect(await why(phone.deliver({ order_id: 'O12' }))).toBe('saved');
    expect(await why(phone.deliver({ order_id: 'O12' }))).toBe('already_done');
  });

  it('the first run: a setting opened here counts as granted', async () => {
    expect((await phone.state()).permissions).toEqual({ notifications: false, battery: false, exact_alarms: false, location: false });
    await phone.openSetting('battery');
    expect((await phone.state()).permissions).toEqual({ notifications: false, battery: true, exact_alarms: false, location: false });
    expect((await phone.state()).tracking).toEqual({ on: false, told: false, recording: false });
    await phone.understoodLocation();
    expect((await phone.state()).tracking.told).toBe(true);
  });

  it('onState tells of every change until it is removed', async () => {
    const seen: string[] = [];
    const off = phone.onState((s) => seen.push(s.language));
    await phone.setLanguage('ur');
    off();
    await phone.setLanguage('en');
    expect(seen).toEqual(['ur']);
  });
});
