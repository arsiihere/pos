import type { AddressInfo } from 'node:net';
import type { RelayPhoneAnswer, RelayUp } from '@pos/events';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { httpRelayClient } from '../../../hub/src/rider-relay/client';
import { createRelayWorker, type RelayWorker } from '../../../hub/src/rider-relay/worker';
import { JC, OWAIS, startDoor, ulid as newId, type DoorHub } from '../../../hub/test/delivery/door-fixtures';
import { sendQueued } from '../../../hub/test/helpers/rider-device';
import { openDown, sealUp, setOnline, setTracking, signIn, tapCall, tokens, tripsCall, type Phone } from '../../../hub/test/rider-relay/phone';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

// 12r v0.10 R23 (and R25 end to end): a phone, the real cloud app over HTTP, the real hub. The four calls of a trip and the
// track upload.

let cloud: TestCloud;
let base: string;
let f: RestaurantFixture;
let d: DoorHub;
let worker: RelayWorker;
let phone: Phone;

beforeAll(async () => {
  cloud = await createTestCloud();
  await cloud.app.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(cloud.app.server.address() as AddressInfo).port}`;
  f = await restaurantFixture(cloud);
});
afterAll(async () => {
  await cloud.close();
});
const startWorker = () => createRelayWorker({ app: d.h.hub.app, db: d.db(), clock: d.h.hub.clock, port: 3000, client: httpRelayClient(base, f.branchKey), log: d.h.hub.app.log });
beforeEach(async () => {
  d = await startDoor();
  setOnline(true);
  worker = startWorker();
  phone = await signIn(d.h.hub, OWAIS);
});
afterEach(async () => {
  await d.stop();
});

async function atCloud(body: { up?: RelayUp; ack?: string[] }): Promise<{ status: number; data?: RelayPhoneAnswer }> {
  cloud.clock.set(cloud.clock.branchNow() + 1_000); // the 60 a minute are the mailbox's own test
  const response = await fetch(`${base}/v1/rider-relay/phone`, {
    method: 'POST',
    headers: { authorization: `Bearer ${phone.relay.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ack: [], ...body }),
  });
  return { status: response.status, data: ((await response.json()) as { data?: RelayPhoneAnswer }).data };
}
/** The phone sends, the hub asks and hands over, the phone collects; null = no answer came. */
async function viaRelay(envelope: unknown, slot: RelayUp['slot'] = 'tap') {
  const { msg_id, key_id, sealed } = sealUp(phone, envelope, slot);
  const up = { slot, msg_id, key_id, sealed };
  expect((await atCloud({ up })).status).toBe(200);
  await worker.tick();
  await worker.tick();
  const { data } = await atCloud({});
  await atCloud({ ack: data!.down.map((x) => x.msg_id) });
  const mine = data!.down.find((x) => x.msg_id === up.msg_id);
  return mine === undefined ? null : openDown(phone, mine);
}
const count = (type: string) => d.db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type);

describe('[12r R23] the calls, phone → cloud → hub → phone', () => {
  it('my-trips, a door payment, Delivered, Came back: the same result as on the Wi-Fi', async () => {
    const [a, b] = [await d.out(), await d.out()];
    await worker.tick(); // the list
    const trips = await viaRelay(tripsCall(phone), 'trips');
    expect(trips).toEqual({ status: 200, body: (await d.h.query(phone.who, 'my-trips', {})).body });
    expect((trips!.body.data as { trips: unknown[] }).trips).toHaveLength(2);

    const paid = await viaRelay(tapCall(d, phone, 'record-door-payment', 'RecordDoorPayment', { door_payment_id: newId(), order_id: a.order_id, trip_id: a.trip_id, mode_id: JC, shown_minor: d.price(a.order_id, JC), reference: 'TX 1' }));
    expect(paid).toMatchObject({ status: 200, body: { data: { result: { changed: true, state: 'live' } } } });

    // the tap's own time, minutes before it got through
    const tapped = d.h.hub.clock.branchNow();
    d.h.hub.clock.advance(6 * 60_000);
    const done = await viaRelay(tapCall(d, phone, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: a.trip_id }, { queued_at: tapped }));
    expect(done!.status, JSON.stringify(done)).toBe(200);
    expect(d.key(a.order_id)).toMatchObject({ state: 'delivered', delivered_at: tapped });

    const back = await viaRelay(tapCall(d, phone, 'mark-delivery-came-back', 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id: b.trip_id, came_back_id: newId(), reason: 'refused' }));
    expect(back!.status, JSON.stringify(back)).toBe(200);
    expect(d.key(b.order_id)).toMatchObject({ state: 'came_back', bag: 'waiting' });
  });

  it('the fifth call: the track upload, stored once also when it comes by Wi-Fi too; [R25] a full backlog fits 64 KB', async () => {
    setTracking(true);
    const a = await d.out();
    d.h.hub.clock.advance(3 * 3_600_000);
    await worker.tick();
    const now = d.h.hub.clock.branchNow();
    // RL-6: 2 chunks a message, 100 points each, 5 decimals, whole metres; every field in use, and as many gaps as fit between
    const chunk = (first: number) => ({
      chunk_id: newId(), trip_id: a.trip_id, staff_id: OWAIS,
      points: Array.from({ length: 100 }, (_, i) => ({ t: now - (first + i) * 15_000, lat: 31.35 + (i + 1) / 100_000, lng: 74.25 + (i + 1) / 100_000, acc: 1_999, spd: 88, mock: true, tap: newId() })),
      gaps: Array.from({ length: 99 }, (_, i) => ({ from: now - (first + i + 1) * 15_000, to: now - (first + i) * 15_000, reason: 'battery_saver' })),
    });
    const chunks = [chunk(0), chunk(100)];
    const call = { call: 'track', device_token: phone.who.token, body: { chunks } }; // no session: the device is enough (§6.9)
    const { slot, msg_id, key_id, sealed } = sealUp(phone, call, 'track');
    expect(JSON.stringify({ ack: Array.from({ length: 50 }, () => newId()), up: { slot, msg_id, key_id, sealed } }).length).toBeLessThan(65_536);
    expect(await viaRelay(call, 'track')).toEqual({ status: 200, body: { data: { chunks: chunks.map((c) => ({ chunk_id: c.chunk_id, result: 'stored' })) } } });
    const wifi = await d.h.hub.app.inject({ method: 'POST', url: '/delivery/track', headers: { authorization: `Bearer ${phone.who.token}` }, payload: { chunks } });
    expect(wifi.statusCode).toBe(200);
    expect(d.db().prepare('SELECT COUNT(*) FROM rider_track_chunks').pluck().get()).toBe(2);
    for (const text of ['31.35001', '74.25001']) expect(d.h.hub.logs()).not.toContain(text);

    setTracking(false);
    expect(await viaRelay(call, 'track')).toMatchObject({ status: 409, body: { error: { code: 'RIDER_TRACKING_OFF' } } });
  });

  it('the same tap also by Wi-Fi → one event, one result', async () => {
    const a = await d.out();
    await worker.tick();
    const payload = { order_id: a.order_id, trip_id: a.trip_id };
    const at = d.h.hub.clock.branchNow();
    const relay = await viaRelay(tapCall(d, phone, 'mark-delivery-delivered', 'MarkDeliveryDelivered', payload, { command_id: 'tap-both', queued_at: at }));
    const wifi = await sendQueued(d.h.hub, phone.who, 'mark-delivery-delivered', 'MarkDeliveryDelivered', payload, at, 'tap-both');
    expect(relay!.status).toBe(200);
    expect(wifi).toMatchObject({ status: 200, replay: true, result: (relay!.body.data as { result: unknown }).result });
    expect(count('DeliveryDelivered')).toBe(1);
  });

  it('the hub\'s own guards decide: no session → 401, another phone\'s command → 400, a revoked phone → DEVICE_REVOKED', async () => {
    const a = await d.out();
    await worker.tick();
    expect(await viaRelay({ call: 'my-trips', device_token: phone.who.token }, 'trips')).toMatchObject({ status: 401, body: { error: { code: 'SESSION_INVALID' } } });
    const tap = tapCall(d, phone, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: a.order_id, trip_id: a.trip_id });
    expect(await viaRelay({ ...tap, body: { ...tap.body, device_id: 'OTHER' } })).toMatchObject({ status: 400 });
    // the path is the call's: a body that names another command is refused by the command route
    expect(await viaRelay({ ...tap, body: { ...tap.body, command_type: 'SettleRider' } })).toMatchObject({ status: 400 });
    d.db().prepare('UPDATE devices SET revoked_at = 1 WHERE device_id = ?').run(phone.who.deviceId);
    d.db().prepare('UPDATE devices SET revoked_at = ? WHERE device_id = ?').run(d.h.hub.clock.branchNow(), phone.who.deviceId);
    expect(await viaRelay(tripsCall(phone), 'trips')).toMatchObject({ status: 403, body: { error: { code: 'DEVICE_REVOKED' } } });
    expect(count('DeliveryDelivered')).toBe(0);
  });

  it('PIN, pairing, picture, admin and setup pages, a staff command, a path in place of a name → dropped, each by name', async () => {
    await d.out();
    await worker.tick();
    const before = d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const calls = [
      'pin', '/auth/pin', 'auth/pin', 'pair', '/pair/requests', 'photo', '/delivery/door-photo', '/admin/auth/bootstrap', '/admin/login-roster', '/pair/console', '/setup/provision',
      'settle-rider', '/commands/settle-rider', 'submit-order', 'staff-roster', '/queries/my-trips', '../commands/settle-rider', 'constructor', '__proto__', '/delivery/track', '',
    ];
    for (const call of calls) expect(await viaRelay({ call, ...tokens(phone), body: { staff_id: OWAIS, pin: '1234' } }), call).toBeNull();
    for (const extra of [{ path: '/auth/pin' }, { method: 'POST' }, { url: '/auth/pin' }, { headers: { 'x-admin-session': 'x' } }]) {
      expect(await viaRelay({ ...tripsCall(phone), ...extra }, 'trips'), Object.keys(extra)[0]).toBeNull();
    }
    expect(worker.dropped()).toBe(calls.length + 4);
    expect(d.db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
    expect((await viaRelay(tripsCall(phone), 'trips'))!.status).toBe(200);
  });

  it('[R25] switched off at the branch: the hub sends the empty list once and the phone gets 401; on again: live again', async () => {
    await d.out();
    await worker.tick();
    expect((await atCloud({})).status).toBe(200);
    setOnline(false);
    await worker.tick();
    expect((await atCloud({})).status).toBe(401);
    setOnline(true);
    await worker.tick();
    expect((await viaRelay(tripsCall(phone), 'trips'))!.status).toBe(200);
  });

  it('[R25] a wrong branch key or an unreachable cloud is a failure, never a throw', async () => {
    expect(await httpRelayClient(base, 'nothing').ask({ ack: [], down: [] })).toEqual({ kind: 'failed', status: 401 });
    expect(await httpRelayClient('http://127.0.0.1:9', f.branchKey).ask({ ack: [], down: [] })).toEqual({ kind: 'failed', status: null });
  });
});
