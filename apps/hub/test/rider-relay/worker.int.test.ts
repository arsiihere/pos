import { RELAY_MESSAGE_LIMIT, type RelayHubAnswer, type RelayHubRequest } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RelayResult } from '../../src/rider-relay/client';
import { createRelayWorker, type RelayWorker } from '../../src/rider-relay/worker';
import { MIN, ok, OWAIS, BILAL, startDoor, ulid as newId, type DoorHub } from '../delivery/door-fixtures';
import { applyRiderApp, pinIn } from '../helpers/rider-device';
import { PIN } from '../helpers/fixtures';
import { hashOf, openDown, sealUp, setOnline, signIn, tapCall, tripsCall, type Up } from './phone';

// 12r v0.10 §3.11 RL-1 – RL-4, RL-6, RL-8, §6.12: the hub's side of R24 and R25, with a cloud played by the test. R23 runs
// against the real cloud app: apps/cloud/test/rider-relay/hub-e2e.int.test.ts.

const HOUR = 60 * MIN;
let d: DoorHub;
let worker: RelayWorker;
let asks: RelayHubRequest[];
let waiting: Up[];
let reply: (ask: RelayHubRequest) => RelayResult;

const answer = (o: Partial<RelayHubAnswer> = {}): RelayResult => ({ kind: 'ok', data: { up: waiting.splice(0), need_devices: false, ...o } });
const last = () => asks.at(-1)!;
const newWorker = (): RelayWorker =>
  createRelayWorker({
    app: d.h.hub.app,
    db: d.db(),
    clock: d.h.hub.clock,
    port: 3000,
    client: { ask: async (ask) => (asks.push(structuredClone(ask)), reply(ask)) },
    log: d.h.hub.app.log,
  });
/** The messages go up with one ask; their answers come with the next. */
async function through(...ups: Up[]) {
  waiting.push(...ups);
  await worker.tick();
  await worker.tick();
  return last().down;
}

beforeEach(async () => {
  d = await startDoor();
  setOnline(true);
  asks = [];
  waiting = [];
  reply = () => answer();
  worker = newWorker();
});
afterEach(async () => {
  worker.stop();
  await d.stop();
});

describe('[12r §6.12, RL-3] the key at sign-in', () => {
  it('on: a rider phone gets url, token, key id and a 32-byte key, new at each sign-in; the hub keeps the token only as its hash', async () => {
    const p = await signIn(d.h.hub, OWAIS);
    expect(p.relay).toEqual({ url: 'https://cloud.example/v1/rider-relay/phone', token: expect.stringMatching(/^[0-9a-f]{64}$/), key_id: expect.any(String), key: expect.any(String) });
    expect(Buffer.from(p.relay.key, 'base64')).toHaveLength(32);
    const again = await signIn(d.h.hub, OWAIS, { deviceId: p.who.deviceId, token: p.who.token });
    for (const field of ['token', 'key_id', 'key'] as const) expect(again.relay[field]).not.toBe(p.relay[field]);
    expect(d.db().prepare('SELECT token_hash FROM rider_relay_keys WHERE device_id = ? ORDER BY rowid').pluck().all(p.who.deviceId)).toEqual([hashOf(p).token_hash, hashOf(again).token_hash]);
  });

  it('off or absent → null, and no key is made; a refused PIN makes none', async () => {
    for (const on of [false, undefined]) {
      setOnline(on);
      expect((await signIn(d.h.hub, OWAIS)).relay).toBeNull();
    }
    setOnline(true);
    const phone = d.phone(BILAL);
    expect((await pinIn(d.h.hub, phone.token, BILAL, PIN.c)).statusCode).toBe(401);
    expect(d.db().prepare('SELECT COUNT(*) FROM rider_relay_keys').pluck().get()).toBe(0);
  });

  it('[R24] the newest key and the last used one are kept, no other', async () => {
    await d.out();
    const a = await signIn(d.h.hub, OWAIS);
    const device = { deviceId: a.who.deviceId, token: a.who.token };
    const kept = () => d.db().prepare('SELECT key_id FROM rider_relay_keys ORDER BY rowid').pluck().all();
    await through(sealUp(a, tripsCall(a), 'trips'));
    const b = await signIn(d.h.hub, OWAIS, device); // never used
    const c = await signIn(d.h.hub, OWAIS, device);
    expect(kept()).toEqual([a.relay.key_id, c.relay.key_id]);
    // the older one still opens (its answer to the new sign-in was lost on the way)
    const [viaA, viaB, viaC] = await through(sealUp({ ...a, who: c.who }, tripsCall(c), 'trips'), sealUp(b, tripsCall(c), 'trips'), sealUp(c, tripsCall(c), 'trips'));
    expect(openDown(a, viaA!).status).toBe(200);
    expect(viaB).toMatchObject({ error: 'unknown_key' });
    expect(openDown(c, viaC!).status).toBe(200);
    expect(kept()).toEqual([c.relay.key_id]);
  });
});

describe('[12r RL-1, RL-8; R25] when the hub asks', () => {
  it('only while something is OUT and 2 h after the last one; every 5 s, at once with answers to hand over', async () => {
    const p = await signIn(d.h.hub, OWAIS);
    expect(await worker.tick()).toBe(30_000);
    expect(asks).toEqual([]);
    const bag = await d.out();
    expect(await worker.tick()).toBe(5_000);
    waiting.push(sealUp(p, tripsCall(p), 'trips'));
    expect(await worker.tick()).toBe(0);
    expect(await worker.tick()).toBe(5_000);
    expect(last().down).toHaveLength(1);

    ok(await d.done(bag));
    d.h.hub.clock.advance(2 * HOUR - 1);
    expect(await worker.tick()).toBe(5_000);
    // a hub started again in between knows it from its tables
    const restarted = newWorker();
    expect(await restarted.tick()).toBe(5_000);
    d.h.hub.clock.advance(1);
    const n = asks.length;
    expect(await worker.tick()).toBe(30_000);
    expect(await newWorker().tick()).toBe(30_000);
    expect(asks).toHaveLength(n);
  });

  it('off or absent: never, also with a trip out; switched off: `devices: []` once, tried again until the cloud has it', async () => {
    await d.out();
    for (const on of [undefined, false]) {
      setOnline(on);
      expect(await worker.tick()).toBe(30_000);
    }
    expect(asks).toEqual([]);

    setOnline(true);
    const p = await signIn(d.h.hub, OWAIS);
    await worker.tick();
    expect(last().devices).toEqual([hashOf(p)]);
    setOnline(false);
    reply = () => ({ kind: 'failed', status: null });
    expect(await worker.tick()).toBe(5_000);
    reply = () => answer();
    expect(await worker.tick()).toBe(30_000);
    expect(last()).toEqual({ ack: [], down: [], devices: [] });
    const n = asks.length;
    await worker.tick();
    expect(asks).toHaveLength(n);
    // on again: the list goes again
    setOnline(true);
    await worker.tick();
    expect(last().devices).toEqual([hashOf(p)]);
  });

  it('switched off while the hub was down: it says so once after the start; before any config it says nothing', async () => {
    await signIn(d.h.hub, OWAIS);
    setOnline(false);
    await worker.tick();
    await worker.tick();
    expect(asks).toEqual([{ ack: [], down: [], devices: [] }]);
  });

  it('a call that waits when it is switched off is not run', async () => {
    const bag = await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    reply = () => {
      setOnline(false);
      return answer({ up: [sealUp(p, tapCall(d, p, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: bag.order_id, trip_id: bag.trip_id }))] });
    };
    await worker.tick();
    expect(d.key(bag.order_id)['state']).toBe('out');
  });

  it('the cloud down: 5, 10, 20, 40, 60, 60 s; the answers and acks wait; back at once at the first answer (≤ 5 min)', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    waiting.push(sealUp(p, tripsCall(p), 'trips'));
    expect(await worker.tick()).toBe(0);
    reply = () => ({ kind: 'failed', status: 503 });
    const waits: number[] = [];
    for (let i = 0; i < 7; i += 1) waits.push(await worker.tick());
    expect(waits).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
    // the Wi-Fi path does not notice
    expect((await d.h.query(p.who, 'my-trips', {})).status).toBe(200);
    reply = () => answer();
    expect(await worker.tick()).toBe(5_000);
    expect(last().down).toHaveLength(1);
    expect(last().ack).toHaveLength(1);
    reply = () => ({ kind: 'failed', status: null });
    expect(await worker.tick()).toBe(5_000);
  });

  it('a call the cloud refuses as malformed is not sent again and again', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    waiting.push(sealUp(p, tripsCall(p), 'trips'));
    await worker.tick();
    reply = () => ({ kind: 'failed', status: 400 });
    await worker.tick();
    reply = () => answer();
    await worker.tick();
    expect(last()).toEqual({ ack: [], down: [], devices: [hashOf(p)] });
  });
});

describe('[12r RL-4; R25] the token list', () => {
  it('goes at the first ask, after every change and on need_devices, else not', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    await worker.tick();
    expect(last().devices).toEqual([hashOf(p)]);
    await worker.tick();
    expect(last()).toEqual({ ack: [], down: [] });
    const q = await signIn(d.h.hub, BILAL);
    await worker.tick();
    expect(last().devices).toEqual([hashOf(p), hashOf(q)]);
    // the cloud was restarted
    reply = () => answer({ need_devices: true });
    expect(await worker.tick()).toBe(0);
    reply = () => answer();
    await worker.tick();
    expect(last().devices).toEqual([hashOf(p), hashOf(q)]);
  });

  it('a revoke reaches the phone: DEVICE_REVOKED for 24 h, then its token leaves the list and its keys are deleted', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    d.db().prepare('UPDATE devices SET revoked_at = ? WHERE device_id = ?').run(d.h.hub.clock.branchNow(), p.who.deviceId);
    const [down] = await through(sealUp(p, tripsCall(p), 'trips'));
    expect(openDown(p, down!)).toMatchObject({ status: 403, body: { error: { code: 'DEVICE_REVOKED' } } });
    d.h.hub.clock.advance(24 * HOUR - 1);
    await worker.tick();
    expect(last().devices).toBeUndefined();
    d.h.hub.clock.advance(1);
    await worker.tick();
    expect(last().devices).toEqual([]);
    expect(d.db().prepare('SELECT COUNT(*) FROM rider_relay_keys').pluck().get()).toBe(0);
  });
});

describe('[12r RL-3; R24] what is opened', () => {
  it('changed text, a wrong key, another device\'s envelope, an answer sent back as a call, no JSON → dropped, acknowledged and counted, no answer', async () => {
    const bag = await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    const q = await signIn(d.h.hub, BILAL);
    const good = sealUp(p, tapCall(d, p, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: bag.order_id, trip_id: bag.trip_id }));
    const bytes = Buffer.from(good.sealed, 'base64');
    bytes[20]! ^= 1;
    const [back] = await through(sealUp(p, tripsCall(p), 'trips'));
    if (!('sealed' in back!)) throw new Error('no answer');
    const bad: Up[] = [
      { ...good, msg_id: newId() }, // bound to its id
      { ...good, sealed: bytes.toString('base64') },
      { ...good, device_id: q.who.deviceId, key_id: q.relay.key_id },
      { ...sealUp({ ...p, relay: { ...p.relay, key: q.relay.key } }, tripsCall(p)) },
      { device_id: p.who.deviceId, slot: 'trips', msg_id: back.msg_id, key_id: p.relay.key_id, sealed: back.sealed },
      sealUp(p, 'not json'),
      { ...good, sealed: 'AAAA' },
    ];
    waiting.push(...bad);
    await worker.tick();
    await worker.tick();
    expect(last().down).toEqual([]);
    expect(last().ack.map((a) => a.msg_id)).toEqual(bad.map((b) => b.msg_id));
    expect(worker.dropped()).toBe(bad.length);
    expect(d.key(bag.order_id)['state']).toBe('out');
  });

  it('[R25] a hub restored from yesterday: `unknown_key`, unsealed and with no content; the next PIN on the Wi-Fi mends it', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    d.db().prepare('DELETE FROM rider_relay_keys').run();
    const up = sealUp(p, tripsCall(p), 'trips');
    expect(await through(up)).toEqual([{ device_id: p.who.deviceId, msg_id: up.msg_id, error: 'unknown_key' }]);
    const again = await signIn(d.h.hub, OWAIS, { deviceId: p.who.deviceId, token: p.who.token });
    const [down] = await through(sealUp(again, tripsCall(again), 'trips'));
    expect(openDown(again, down!).status).toBe(200);
  });

  it('every answer has its own nonce', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    const downs = await through(...Array.from({ length: 20 }, () => sealUp(p, tripsCall(p), 'trips')));
    expect(new Set(downs.map((x) => ('sealed' in x ? x.sealed.slice(0, 16) : ''))).size).toBe(20);
  });
});

describe('[12r RL-2] what is run', () => {
  it('[12r v0.12 SW-2, SW-4; QA R-89] the rider app off: a trip from before is still answered and its tap counts; one that left after it is not there, its tap is refused', async () => {
    const p = await signIn(d.h.hub, OWAIS);
    await applyRiderApp(d.h.hub, true);
    const before = await d.out();
    await applyRiderApp(d.h.hub, false);
    const after = await d.out();
    const tap = (b: { order_id: string; trip_id: string }) => sealUp(p, tapCall(d, p, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: b.order_id, trip_id: b.trip_id, rider_said: 'cash' }));
    const [trips, late, good] = (await through(sealUp(p, tripsCall(p), 'trips'), tap(after), tap(before))).map((x) => openDown(p, x));
    expect((trips!.body.data as unknown as { trips: Array<{ trip_id: string }> }).trips.map((t) => t.trip_id)).toEqual([before.trip_id]);
    expect(late).toMatchObject({ status: 409, body: { error: { code: 'RIDER_APP_OFF' } } });
    expect(good!.status).toBe(200);
    expect([d.key(before.order_id)['state'], d.key(after.order_id)['state']]).toEqual(['delivered', 'out']);
  });

  it('the same message again → the same answer from memory, run once', async () => {
    const bag = await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    const up = sealUp(p, tapCall(d, p, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: bag.order_id, trip_id: bag.trip_id }));
    const events = () => d.db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'DeliveryDelivered'").pluck().get();
    const [first] = await through(up);
    const [second] = await through(up);
    expect(second).toEqual(first);
    expect(events()).toBe(1);
  });

  it('[attack 2026-12-30] a message that breaks the call itself is dropped alone: the other riders are answered in the same step', async () => {
    await d.out();
    const [p, q] = [await signIn(d.h.hub, OWAIS), await signIn(d.h.hub, BILAL)];
    // 40 KB of nested brackets: read without a fault, but too deep to be written out again
    const poison = sealUp(p, `{"call":"track","device_token":"${p.who.token}","body":${'['.repeat(20_000)}${']'.repeat(20_000)}}`, 'track');
    const good = sealUp(q, tripsCall(q), 'trips');
    const down = await through(poison, good);
    expect(down.map((m) => m.msg_id)).toEqual([good.msg_id]);
    expect(asks.some((a) => a.ack.some((x) => x.msg_id === poison.msg_id))).toBe(true);
    expect(worker.dropped()).toBe(1);
  });

  it('an answer over 64 KB is not sent: the phone gets 503, the others go on', async () => {
    await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    // an address longer than any real one
    d.db().prepare("UPDATE delivery_texts SET text = ? WHERE field = 'address_text'").run('x'.repeat(RELAY_MESSAGE_LIMIT));
    const q = await signIn(d.h.hub, BILAL);
    const downs = await through(sealUp(p, tripsCall(p), 'trips'), sealUp(q, tripsCall(q), 'trips'));
    expect(openDown(p, downs[0]!)).toMatchObject({ status: 503, body: { error: { code: 'SERVICE_UNAVAILABLE' } } });
    expect(openDown(q, downs[1]!).status).toBe(200);
    for (const x of downs) expect('sealed' in x && x.sealed.length <= RELAY_MESSAGE_LIMIT).toBe(true);
  });

  it('[§7] nothing of a message is logged: no sealed text, key, token, phone number, address or payment number', async () => {
    const bag = await d.out();
    const p = await signIn(d.h.hub, OWAIS);
    const up = sealUp(p, tapCall(d, p, 'record-door-payment', 'RecordDoorPayment', { door_payment_id: newId(), order_id: bag.order_id, trip_id: bag.trip_id, mode_id: 'jazzcash', shown_minor: d.price(bag.order_id, 'jazzcash'), reference: 'TX-SECRET-77' }));
    const trips = sealUp(p, tripsCall(p), 'trips');
    const [a, b] = await through(up, trips);
    expect(openDown(p, a!).status).toBe(200);
    expect(openDown(p, b!).body).toMatchObject({ data: { trips: [{ stops: [{ phone: '03001234567', address_text: 'Flat 504' }] }] } });
    await through({ ...up, msg_id: newId() });
    const sealed = [up, trips, a!, b!].map((x) => ('sealed' in x ? x.sealed : ''));
    for (const secret of [...sealed, p.relay.key, p.relay.token, hashOf(p).token_hash, p.who.token, p.who.sessionToken, 'TX-SECRET-77', '3001234567', 'Flat 504']) {
      expect(d.h.hub.logs(), secret.slice(0, 12)).not.toContain(secret);
    }
    expect(d.h.hub.logs()).toContain('rider_relay.dropped');
  });
});

describe('[12r Y-1] the loop', () => {
  it('start asks by itself and stop ends it, also with an ask on its way', async () => {
    await d.out();
    let release: () => void = () => undefined;
    const p = await signIn(d.h.hub, OWAIS);
    const slow = createRelayWorker({
      app: d.h.hub.app, db: d.db(), clock: d.h.hub.clock, port: 3000, log: d.h.hub.app.log, firstMs: 0,
      client: { ask: (ask) => new Promise((resolve) => { asks.push(ask); release = () => resolve({ kind: 'ok', data: { up: [sealUp(p, tripsCall(p), 'trips')], need_devices: false } }); }) },
    });
    slow.start();
    await expect.poll(() => asks.length).toBe(1);
    slow.stop();
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(asks).toHaveLength(1);
  });
});
