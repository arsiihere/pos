import type { TrailPoint as TrackPoint } from '@pos/domain';
import { listRouteGuards } from '../../../src/auth/guards';
import { retentionOnce } from '../../../src/auth/session-sweeper';
import { RiderPositions } from '../../../src/delivery/track/live';
import { branchConfig, swapBranchConfig } from '../../../src/sync/branch-config-holder';
import { wsHubFor } from '../../../src/ws/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Who } from '../../customers/fixtures';
import { statementCounter } from '../../helpers/statement-counter';
import { endSessionNow, pairDevice } from '../../helpers/test-hub';
import { signInOn } from '../../billing/fixtures';
import { BILAL, MANAGER, MIN, ok, OWAIS, SANA, startDoor, ulid as newId, type Bag, type DoorHub } from '../door-fixtures';

// 12r v0.10 §3.10, §6.9 – §6.11: tests R19, R22 and R21's hub part.

const DAY = 86_400_000;
const PLACE = { lat: 31.35, lng: 74.25 };
let d: DoorHub;
const now = () => d.h.hub.clock.branchNow();

function setDelivery(change: Record<string, unknown>): void {
  const cfg = branchConfig()!;
  swapBranchConfig({ config: { ...cfg, delivery: { ...cfg.delivery!, ...change } }, snapshotHash: 'f'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
}
beforeEach(async () => {
  d = await startDoor();
  setDelivery({ rider_tracking_enabled: true, branch_lat: PLACE.lat, branch_lng: PLACE.lng });
});
afterEach(() => d.stop());

const at = (t: number, o: Partial<TrackPoint> = {}): TrackPoint => ({ t, lat: 31.36, lng: 74.26, acc: 12, ...o });
const chunk = (trip_id: string, points: TrackPoint[], o: Record<string, unknown> = {}) => ({ chunk_id: newId(), trip_id, staff_id: OWAIS, points, gaps: [], ...o });
const send = (who: Pick<Who, 'token'>, ...chunks: object[]) => d.h.hub.app.inject({ method: 'POST', url: '/delivery/track', headers: { authorization: `Bearer ${who.token}` }, payload: { chunks } });
const results = async (who: Pick<Who, 'token'>, ...chunks: object[]) => {
  const res = await send(who, ...chunks);
  expect(res.statusCode, res.body).toBe(200);
  return (res.json().data.chunks as Array<{ result: string }>).map((c) => c.result);
};
const stored = () => (d.db().prepare('SELECT trip_id, rider_staff_id, from_ms, to_ms, points_json, received_at FROM rider_track_chunks ORDER BY rowid').all() as Array<{ points_json: string } & Record<string, unknown>>).map((r) => ({ ...r, ...(JSON.parse(r.points_json) as { points: TrackPoint[]; gaps: unknown[] }) }));

describe('[12r §6.9; R19] POST /delivery/track', () => {
  it('stores the points of his trip; the answer names each chunk; the same chunk twice is stored once', async () => {
    const bag = await d.out();
    d.h.hub.clock.advance(5 * MIN);
    const c = chunk(bag.trip_id, [at(now() - 60_000, { spd: 8, mock: true }), at(now() - 45_000, { tap: 'cmd-1' })], { gaps: [{ from: now() - 45_000, to: now(), reason: 'no_gps' }] });
    const first = await send(d.phone(), c);
    expect(first.json()).toEqual({ data: { chunks: [{ chunk_id: c.chunk_id, result: 'stored' }] } });
    expect(await results(d.phone(), c, c)).toEqual(['stored', 'stored']);
    expect(stored()).toEqual([expect.objectContaining({ trip_id: bag.trip_id, rider_staff_id: OWAIS, from_ms: now() - 60_000, to_ms: now(), received_at: now(), points: c.points, gaps: c.gaps })]);
  });

  it('another rider\'s trip, an unknown trip → not_your_trip, for good; the others of the same call are stored', async () => {
    const [mine, his] = [await d.out(), await d.out(BILAL)];
    const p = [at(now())];
    expect(await results(d.phone(), chunk(his.trip_id, p), chunk('NOPE', p), chunk(mine.trip_id, p), chunk(mine.trip_id, p, { staff_id: BILAL }))).toEqual(['not_your_trip', 'not_your_trip', 'stored', 'not_your_trip']);
    expect(stored()).toHaveLength(1);
  });

  it('[attack 2026-12-30] one trip keeps 10,000 points and gaps: the chunk past it → trip_full, for good; what is stored stays `stored`, a smaller one may still fit, another trip goes on', async () => {
    const [a, b] = [await d.out(), await d.out()];
    d.h.hub.clock.advance(60 * MIN);
    const many = (trip_id: string, points: number, gaps = 0) => chunk(trip_id, Array.from({ length: points }, (_, i) => at(now() - i * 1_000)), { gaps: Array.from({ length: gaps }, (_, i) => ({ from: now() - i * 1_000 - 500, to: now() - i * 1_000, reason: 'no_gps' })) });
    const first = many(a.trip_id, 50, 50);
    expect(await results(d.phone(), first)).toEqual(['stored']);
    for (let i = 0; i < 19; i++) expect(await results(d.phone(), ...Array.from({ length: 5 }, () => many(a.trip_id, 100)))).toEqual(Array(5).fill('stored'));
    expect(await results(d.phone(), many(a.trip_id, 100), many(a.trip_id, 100), many(a.trip_id, 100), many(a.trip_id, 99))).toEqual(Array(4).fill('stored')); // 9,999
    expect(await results(d.phone(), many(a.trip_id, 2), first, many(a.trip_id, 1), many(a.trip_id, 1), many(b.trip_id, 100))).toEqual(['trip_full', 'stored', 'stored', 'trip_full', 'stored']);
    expect(stored().filter((r) => (r as unknown as Bag).trip_id === a.trip_id).reduce((sum, r) => sum + r.points.length + r.gaps.length, 0)).toBe(10_000);
  });

  it('[build review 1 m-1] GT-1\'s end: nothing later than 1 h after the last outcome; one order still out → not yet; a gap is cut there', async () => {
    const trip = await d.placed();
    const second = await d.placed();
    for (const o of [trip, second]) d.ready(o.order_id);
    const trip_id = await d.go([trip.order_id, second.order_id]);
    const out = now();
    const times = () => stored().flatMap((r) => r.points.map((p) => p.t - out));
    d.h.hub.clock.advance(10 * MIN);
    ok(await d.done({ order_id: trip.order_id, trip_id }));
    d.h.hub.clock.advance(80 * MIN);
    await results(d.phone(), chunk(trip_id, [at(now())])); // 80 min after one outcome, the other still out
    expect(times()).toEqual([90 * MIN]);
    ok(await d.done({ order_id: second.order_id, trip_id })); // at 90 min: the end is 150 min
    d.h.hub.clock.advance(10 * 60 * MIN);
    expect(await results(d.phone(), chunk(trip_id, [at(out + 151 * MIN), at(out + 151 * MIN + 1), at(now())], { gaps: [{ from: out + 140 * MIN, to: now(), reason: 'app_closed' }] }))).toEqual(['stored']);
    expect(times()).toEqual([90 * MIN, 151 * MIN]);
    expect(stored().at(-1)!.gaps).toEqual([{ from: out + 140 * MIN, to: out + 151 * MIN, reason: 'app_closed' }]);
  });

  it('[build review 1 m-1] an order that never got an outcome: 4 h and no more', async () => {
    const open = await d.out();
    const left = now();
    d.h.hub.clock.advance(6 * 60 * MIN);
    expect(await results(d.phone(), chunk(open.trip_id, [at(left + 241 * MIN), at(left + 241 * MIN + 1)]), chunk(open.trip_id, [at(now())]))).toEqual(['stored', 'stored']);
    expect(stored().filter((r) => (r as unknown as Bag).trip_id === open.trip_id).map((r) => r.points.map((p) => p.t - left))).toEqual([[241 * MIN]]);
  });

  it('[build review 1 m-1] only from a phone he has signed in on: another rider\'s phone in his name → not_your_trip; the next rider of a shared phone still sends his backlog', async () => {
    const bag = await d.out();
    expect(await results(d.phone(BILAL), chunk(bag.trip_id, [at(now())]))).toEqual(['not_your_trip']);
    const phone = d.phone();
    endSessionNow(d.h.hub, phone.sessionId);
    signInOn(d.h.hub, BILAL, phone); // Bilal has the phone now
    expect(await results(phone, chunk(bag.trip_id, [at(now())]))).toEqual(['stored']);
    expect(stored()).toHaveLength(1);
  });

  it('two open trips: each chunk stays with the trip the phone names', async () => {
    const [a, b] = [await d.out(), await d.out()];
    expect(await results(d.phone(), chunk(a.trip_id, [at(now() - 1_000)]), chunk(b.trip_id, [at(now())]))).toEqual(['stored', 'stored']);
    expect(stored().map((r) => (r as unknown as Bag).trip_id)).toEqual([a.trip_id, b.trip_id]);
  });

  it('points before the dispatch, in the future or impossible are dropped; nothing left → stored, without a row', async () => {
    const bag = await d.out();
    const out = now();
    d.h.hub.clock.advance(5 * MIN);
    const bad = [at(out - 60_001), at(now() + 60_001), at(now(), { lat: 91 }), at(now(), { lng: -181 }), at(now(), { acc: 2_001 })];
    expect(await results(d.phone(), chunk(bag.trip_id, bad, { gaps: [{ from: out - 3_600_000, to: out - 1_800_000, reason: 'app_closed' }, { from: now(), to: now() - 5, reason: 'no_gps' }] }))).toEqual(['stored']);
    expect(stored()).toEqual([]);
    expect(await results(d.phone(), chunk(bag.trip_id, [...bad, at(out - 60_000), at(now() + 60_000)]))).toEqual(['stored']);
    expect(stored()[0]!.points.map((p) => p.t)).toEqual([out - 60_000, now() + 60_000]);
  });

  it('switched off or absent → 409 RIDER_TRACKING_OFF and nothing stored', async () => {
    const bag = await d.out();
    for (const rider_tracking_enabled of [false, undefined]) {
      setDelivery({ rider_tracking_enabled });
      const res = await send(d.phone(), chunk(bag.trip_id, [at(now())]));
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({ code: 'RIDER_TRACKING_OFF', details: {} });
    }
    expect(stored()).toEqual([]);
  });

  it('the device token is enough: an ended session still stores; a revoked phone, another device, no token → refused', async () => {
    const bag = await d.out();
    const phone = d.phone();
    endSessionNow(d.h.hub, phone.sessionId);
    expect(await results(phone, chunk(bag.trip_id, [at(now())]))).toEqual(['stored']);
    expect((await send(pairDevice(d.h.hub, { type: 'tablet' }), chunk(bag.trip_id, [at(now())]))).json().error.code).toBe('DEVICE_TYPE_NOT_ALLOWED');
    d.db().prepare('UPDATE devices SET revoked_at = ? WHERE device_id = ?').run(now(), phone.deviceId);
    expect((await send(phone, chunk(bag.trip_id, [at(now())]))).json().error.code).toBe('DEVICE_REVOKED');
    expect((await d.h.hub.app.inject({ method: 'POST', url: '/delivery/track', payload: { chunks: [] } })).statusCode).toBe(401);
    expect(stored()).toHaveLength(1);
    expect(listRouteGuards(d.h.hub.app).find((r) => r.url === '/delivery/track')).toMatchObject({ method: 'POST', guards: ['host', 'provisioned', 'guest', 'version', 'device'] });
  });

  it('at most 5 chunks of 100 points; a wrong shape → 400', async () => {
    const bag = await d.out();
    const c = () => chunk(bag.trip_id, [at(now())]);
    const many = Array.from({ length: 101 }, (_, i) => at(now() - i));
    for (const chunks of [[], [c(), c(), c(), c(), c(), c()], [chunk(bag.trip_id, many)], [{ ...c(), phone: '0300' }], [chunk(bag.trip_id, [], { gaps: [{ from: 1, to: 2, reason: 'asleep' }] })]]) {
      expect((await send(d.phone(), ...chunks)).statusCode).toBe(400);
    }
    expect(await results(d.phone(), chunk(bag.trip_id, many.slice(1)))).toEqual(['stored']);
  });

  it('one read and one insert for any number of chunks; no coordinate in an event, the log or a frame', async () => {
    const bag = await d.out();
    const board = signInOn(d.h.hub, SANA, pairDevice(d.h.hub, { type: 'cashier_kiosk', name: 'Board', profile: { access: 'everyone', screens: ['delivery'] } })) as unknown as Who;
    const other = signInOn(d.h.hub, SANA, pairDevice(d.h.hub, { type: 'tablet', name: 'Hall', profile: { access: 'everyone', screens: ['dine_in'] } })) as unknown as Who;
    const ws = wsHubFor(d.h.hub.app);
    const frames: Array<[readonly string[], unknown]> = [];
    vi.spyOn(ws, 'connectedSessions').mockReturnValue([board, other].map((w) => ({ kind: 'staff', sessionId: w.sessionId, deviceId: w.deviceId })) as never);
    vi.spyOn(ws, 'sendToSessions').mockImplementation(((ids: readonly string[], frame: unknown) => void frames.push([ids, frame])) as never);
    const phone = d.phone();
    const events = d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const reads = statementCounter(d.h.hub.deps.readDb);
    d.h.counter.reset();
    await results(phone, ...Array.from({ length: 5 }, (_, i) => chunk(bag.trip_id, [at(now() - i, { lat: 31.98765, lng: 74.12345 })])));
    // the device guard's read and the insert; the trips on the read connection
    expect([d.h.counter.count, reads.count]).toEqual([2, 1]);
    expect(d.db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(events);
    expect(frames).toEqual([[[board.sessionId], { type: 'rider_moved' }]]);
    for (const text of ['31.98765', '74.12345']) expect(d.h.hub.logs()).not.toContain(text);

    // at most one in 5 s; an old backlog moves nobody
    d.h.hub.clock.advance(4_999);
    await results(d.phone(), chunk(bag.trip_id, [at(now())]));
    expect(frames).toHaveLength(1);
    d.h.hub.clock.advance(1);
    await results(d.phone(), chunk(bag.trip_id, [at(now() - 60_000)]));
    expect(frames).toHaveLength(1);
    await results(d.phone(), chunk(bag.trip_id, [at(now())]));
    expect(frames).toHaveLength(2);
  });
});

describe('[12r GT-8; R21] my-trips.tracking', () => {
  it('follows the setting; absent = off', async () => {
    const tracking = async () => ((await d.h.query(d.phone(), 'my-trips', {})).body.data as { tracking: boolean }).tracking;
    expect(await tracking()).toBe(true);
    setDelivery({ rider_tracking_enabled: false });
    expect(await tracking()).toBe(false);
    setDelivery({ rider_tracking_enabled: undefined });
    expect(await tracking()).toBe(false);
  });
});

describe('[12r §6.10; R22] rider-live', () => {
  const live = async (who: Who = d.counter()) => {
    const r = await d.h.query(who, 'rider-live', {});
    expect(r.status, r.raw).toBe(200);
    return r;
  };

  it('each open trip with its last point, the reason it is quiet, its stops and the restaurant; no phone, address or money', async () => {
    const [a, b] = [await d.out(), await d.out(BILAL)];
    const left = now();
    d.h.hub.clock.advance(5 * MIN);
    await results(d.phone(), chunk(a.trip_id, [at(now() - 30_000), at(now() - 15_000, { lat: 31.37, mock: true })]));
    await results(d.phone(), chunk(a.trip_id, [at(now() - 120_000)])); // the backlog, later: not the last point
    await results(d.phone(BILAL), chunk(b.trip_id, [], { staff_id: BILAL, gaps: [{ from: left, to: now(), reason: 'location_off' }] }));
    const r = await live();
    expect(r.body.data).toEqual({
      now_ms: now(),
      restaurant: PLACE,
      trips: [
        { trip_id: a.trip_id, rider: { staff_id: OWAIS, name: 'Owais' }, dispatched_at: expect.any(Number), point: { lat: 31.37, lng: 74.26, acc: 12, at: now() - 15_000, mock: true }, gap: null, stop: null, stops: [{ order_id: a.order_id, token_label: expect.stringMatching(/^D\d+$/), state: 'out', at: null, point: null }] },
        { trip_id: b.trip_id, rider: { staff_id: BILAL, name: 'Bilal' }, dispatched_at: expect.any(Number), point: null, gap: 'location_off', stop: null, stops: [expect.objectContaining({ order_id: b.order_id, state: 'out' })] },
      ],
    });
    for (const secret of ['03001234567', 'Omar', 'Flat 504', '_minor']) expect(r.raw).not.toContain(secret);
    // back on: a newer point ends the reason
    d.h.hub.clock.advance(1_000);
    await results(d.phone(BILAL), chunk(b.trip_id, [at(now())], { staff_id: BILAL }));
    expect((await live()).body.data).toMatchObject({ trips: [{}, { gap: null, point: { at: now() } }] });
  });

  it('1 statement; a delivered stop carries its time; the trip leaves when nothing of it is out; a restarted hub knows the last points', async () => {
    const trip = await d.placed();
    const second = await d.placed();
    for (const o of [trip, second]) d.ready(o.order_id);
    const trip_id = await d.go([trip.order_id, second.order_id]);
    await results(d.phone(), chunk(trip_id, [at(now())]));
    ok(await d.done({ order_id: trip.order_id, trip_id }));
    const r = await live();
    expect(r.body.data).toMatchObject({ trips: [{ stops: [{ order_id: trip.order_id, state: 'delivered', at: now() }, { order_id: second.order_id, state: 'out', at: null }] }] });
    expect(new RiderPositions(d.db()).of(trip_id)).toMatchObject({ last: { t: now(), lat: 31.36 } });
    ok(await d.done({ order_id: second.order_id, trip_id }));
    expect((await live()).body.data).toMatchObject({ trips: [] });
    expect(new RiderPositions(d.db()).of(trip_id)).toBeUndefined();
  });

  it('[12-Q69] stood still for 3 min: since when, while he stands and after he left; never the wait at the restaurant; a done stop is pinned where he tapped it, one not done nowhere', async () => {
    const [x, y] = [await d.placed(), await d.placed()];
    for (const o of [x, y]) d.ready(o.order_id);
    const trip_id = await d.go([x.order_id, y.order_id]);
    const stop = async () => ((await live()).body.data as { trips: Array<{ stop: unknown }> }).trips[0]!.stop;
    const step = async (o: Partial<TrackPoint>, minutes = 1) => {
      d.h.hub.clock.advance(minutes * MIN);
      await results(d.phone(), chunk(trip_id, [at(now(), o)]));
    };
    for (let i = 0; i < 5; i += 1) await step(PLACE);
    expect(await stop()).toBeNull();
    await step({ lat: 31.355 });
    await step({ lat: 31.36 });
    const from = now();
    await step({ lat: 31.36 }, 2);
    expect(await stop()).toBeNull();
    await step({ lat: 31.36, tap: 'cmd-1' });
    expect(await stop()).toEqual({ from, to: now(), still: true });
    d.db().prepare("UPDATE delivery_keys SET state = 'delivered', delivered_at = ? WHERE root_order_id = ?").run(now(), x.order_id);
    const to = now();
    await step({ lat: 31.365 });
    expect(await stop()).toEqual({ from, to, still: false });
    expect((await live()).body.data).toMatchObject({ trips: [{ stops: [{ order_id: x.order_id, point: { lat: 31.36, lng: 74.26 } }, { order_id: y.order_id, state: 'out', point: null }] }] });
  });

  it('403 without a Delivery screen, without the right, and on a rider\'s phone', async () => {
    const hall = signInOn(d.h.hub, SANA, pairDevice(d.h.hub, { type: 'tablet', name: 'Hall', profile: { access: 'everyone', screens: ['dine_in'] } })) as unknown as Who;
    const waiter = signInOn(d.h.hub, 'S_C_NONE', pairDevice(d.h.hub, { type: 'cashier_kiosk', name: 'Desk', profile: { access: 'everyone', screens: ['delivery'] } })) as unknown as Who;
    for (const who of [hall, waiter, d.phone()]) expect((await d.h.query(who, 'rider-live', {})).status).toBe(403);
  });
});

describe('[12r §6.11; GH-1, GH-2, R22] rider-trips, rider-trail', () => {
  /** out 1 km, 4 min at the door, back to the restaurant */
  async function rode(): Promise<Bag & { left: number; delivered: number; back: number }> {
    const bag = await d.out();
    const left = now();
    const points: TrackPoint[] = [at(left, PLACE)];
    const step = (lat: number, o: Partial<TrackPoint> = {}) => {
      d.h.hub.clock.advance(60_000);
      points.push(at(now(), { lat, lng: PLACE.lng, ...o }));
    };
    step(31.355);
    for (let i = 0; i < 5; i += 1) step(31.36, i === 2 ? { tap: 'cmd-9' } : {});
    const delivered = left + 4 * MIN;
    d.db().prepare('UPDATE delivery_keys SET state = ?, delivered_at = ? WHERE root_order_id = ?').run('delivered', delivered, bag.order_id);
    step(31.355);
    step(PLACE.lat);
    await results(d.phone(), chunk(bag.trip_id, points.slice(0, 4)), chunk(bag.trip_id, points.slice(4)));
    return { ...bag, left, delivered, back: now() };
  }
  const manager = () => d.h.who(MANAGER);

  it('the list: rider, left, back, distance, stops, time without location; a trip without points too; 2 statements', async () => {
    const a = await rode();
    const b = await d.out(BILAL);
    const r = await d.h.query(manager(), 'rider-trips', {});
    expect(r.status, r.raw).toBe(200);
    const { trips } = r.body.data as { trips: Array<Record<string, unknown>> };
    expect(trips).toEqual([
      { trip_id: b.trip_id, rider: { staff_id: BILAL, name: 'Bilal' }, business_date: expect.any(String), dispatched_at: expect.any(Number), orders: 1, open: true, tracked: false, gap: null, back_at: null, last_outcome_at: null, distance_m: 0, stops: 0, without_location_ms: 0 },
      { trip_id: a.trip_id, rider: { staff_id: OWAIS, name: 'Owais' }, business_date: expect.any(String), dispatched_at: expect.any(Number), orders: 1, open: false, tracked: true, gap: null, back_at: a.back, last_outcome_at: a.delivered, distance_m: expect.any(Number), stops: 1, without_location_ms: 0 },
    ]);
    expect(trips[1]!['distance_m']).toBeGreaterThan(2_000);
    expect(trips[1]!['distance_m']).toBeLessThan(2_400);
    expect(r.body.meta).toEqual({ next_cursor: null });
    expect((r.body.data as { today: string }).today).toBe(trips[0]!['business_date']);
    expect((r.body.data as { kept: boolean }).kept).toBe(true);
  });

  it('one trip: the line, the stop named by the order tapped there, the outcome at its point, back', async () => {
    const a = await rode();
    const r = await d.h.query(manager(), 'rider-trail', { trip_id: a.trip_id });
    expect(r.status, r.raw).toBe(200);
    expect(r.body.data).toMatchObject({
      trip: { trip_id: a.trip_id, rider: { staff_id: OWAIS, name: 'Owais' }, back_at: a.back },
      restaurant: PLACE,
      orders: [{ order_id: a.order_id, state: 'delivered', came_back_reason: null, at: a.delivered, point: { lat: 31.36, lng: PLACE.lng } }],
      stops: [{ from: a.left + 2 * MIN, to: a.left + 6 * MIN, name: { kind: 'orders', order_ids: [a.order_id] } }],
      gaps: [],
      mock_count: 0,
    });
    const data = r.body.data as { segments: TrackPoint[][] };
    expect(data.segments.flat()).toHaveLength(9);
    for (const secret of ['03001234567', 'Omar', 'Flat 504', '_minor']) expect(r.raw).not.toContain(secret);
  });

  it('[GH-1, QA R-46] 144 min before the first position count, and after the last one until now; at most the 4 h that are recorded (GT-1)', async () => {
    const bag = await d.out();
    const left = now();
    d.h.hub.clock.advance(144 * MIN);
    const first = now();
    const points = [at(first, { lat: 31.36, lng: PLACE.lng })];
    d.h.hub.clock.advance(MIN);
    points.push(at(now(), { lat: 31.361, lng: PLACE.lng }));
    await results(d.phone(), chunk(bag.trip_id, points));
    let desk = 0;
    const both = async () => {
      desk += 1; // hours pass here: a fresh sign-in each time
      const boss = signInOn(d.h.hub, MANAGER, pairDevice(d.h.hub, { type: 'cashier_kiosk', name: `Desk ${desk}`, profile: { access: 'everyone', screens: ['delivery'] } })) as unknown as Who;
      const r = await d.h.query(boss, 'rider-trips', {});
      expect(r.status, r.raw).toBe(200);
      const list = r.body.data as { trips: Array<{ trip_id: string; without_location_ms: number }> };
      const one = (await d.h.query(boss, 'rider-trail', { trip_id: bag.trip_id })).body.data as { gaps: Array<{ from: number; to: number; reason: string }> };
      expect(list.trips.find((t) => t.trip_id === bag.trip_id)!.without_location_ms).toBe(one.gaps.reduce((sum, g) => sum + g.to - g.from, 0));
      return one.gaps;
    };
    expect(await both()).toEqual([{ from: left, to: first, reason: 'no_gps' }]);
    d.h.hub.clock.advance(10 * MIN);
    expect((await both())[1]).toEqual({ from: first + MIN, to: now(), reason: 'no_gps' });
    d.h.hub.clock.advance(5 * 60 * MIN);
    expect((await both())[1]!.to).toBe(left + 240 * MIN);
  });

  it('[12-Q69] whoever may see the live map sees the trails too; a manager on any device; neither → 403', async () => {
    const a = await rode();
    const on = (staff: string, name: string, screen: 'delivery' | 'dine_in') => signInOn(d.h.hub, staff, pairDevice(d.h.hub, { type: 'cashier_kiosk', name, profile: { access: 'everyone', screens: [screen] } })) as unknown as Who;
    const status = async (who: Who) => [(await d.h.query(who, 'rider-trips', {})).status, (await d.h.query(who, 'rider-trail', { trip_id: a.trip_id })).status];
    expect(await status(on(SANA, 'Desk', 'delivery'))).toEqual([200, 200]);
    expect(await status(manager())).toEqual([200, 200]);
    expect(await status(on(SANA, 'Hall', 'dine_in'))).toEqual([403, 403]);
    expect(await status(on('S_C_NONE', 'Desk 2', 'delivery'))).toEqual([403, 403]);
    expect(await status(d.phone())).toEqual([403, 403]);
  });

  it('an open trip comes first, however old; the pages keep that order', async () => {
    const open = await d.out(BILAL);
    d.h.hub.clock.advance(3 * 60 * MIN);
    const insert = d.db().prepare('INSERT INTO delivery_trips (trip_id, rider_staff_id, dispatched_at) VALUES (?, ?, ?)');
    for (let i = 0; i < 55; i += 1) insert.run(`T${String(i).padStart(2, '0')}`, OWAIS, now() - i);
    const first = (await d.h.query(manager(), 'rider-trips', {})).body as unknown as { data: { trips: Array<{ trip_id: string; open: boolean }> }; meta: { next_cursor: string } };
    expect(first.data.trips[0]).toMatchObject({ trip_id: open.trip_id, open: true });
    expect(first.data.trips[1]).toMatchObject({ trip_id: 'T00', open: false });
    const next = (await d.h.query(manager(), 'rider-trips', { cursor: first.meta.next_cursor })).body as unknown as typeof first;
    expect(next.data.trips.map((t) => t.trip_id)).toEqual(['T49', 'T50', 'T51', 'T52', 'T53', 'T54']);
  });

  it('an unknown trip, one older than 30 days → 404 TRIP_NOT_FOUND', async () => {
    const a = await rode();
    const gone = await d.h.query(manager(), 'rider-trail', { trip_id: 'NOPE' });
    expect(gone.status).toBe(404);
    expect(gone.body.error).toMatchObject({ code: 'TRIP_NOT_FOUND', details: { trip_id: 'NOPE' } });
    d.db().prepare('UPDATE delivery_trips SET dispatched_at = dispatched_at - ?').run(31 * DAY);
    expect((await d.h.query(manager(), 'rider-trail', { trip_id: a.trip_id })).status).toBe(404);
    expect((await d.h.query(manager(), 'rider-trips', {})).body.data).toMatchObject({ trips: [], kept: false });
  });

  it('50 a page by cursor, the newest first', async () => {
    const insert = d.db().prepare('INSERT INTO delivery_trips (trip_id, rider_staff_id, dispatched_at) VALUES (?, ?, ?)');
    for (let i = 0; i < 60; i += 1) insert.run(`T${String(i).padStart(2, '0')}`, OWAIS, now() - Math.floor(i / 2));
    const page = async (cursor?: string) => (await d.h.query(manager(), 'rider-trips', cursor === undefined ? {} : { cursor })).body as unknown as { data: { trips: Array<{ trip_id: string }> }; meta: { next_cursor: string | null } };
    const first = await page();
    const second = await page(first.meta.next_cursor!);
    expect([first.data.trips.length, second.data.trips.length, second.meta.next_cursor]).toEqual([50, 10, null]);
    expect(new Set([...first.data.trips, ...second.data.trips].map((t) => t.trip_id)).size).toBe(60);
    expect((await d.h.query(manager(), 'rider-trips', { cursor: 'x' })).status).toBe(400);
  });
});

describe('[12r GH-5; R22] the 30-day sweep', () => {
  it('at the maintenance hour, in batches, the trails older than 30 days go; the trips stay', async () => {
    const insert = d.db().prepare("INSERT INTO rider_track_chunks VALUES (?, 'T', ?, 0, ?, '{}', 0)");
    const hour = new Date(now());
    hour.setHours(4, 0, 0, 0);
    const night = hour.getTime() + DAY;
    for (let i = 0; i < 1_201; i += 1) insert.run(`old-${i}`, OWAIS, night - 30 * DAY - 1);
    insert.run('kept', OWAIS, night - 30 * DAY);
    d.h.hub.clock.set(night);
    retentionOnce(d.h.hub.deps, night);
    expect(d.db().prepare('SELECT chunk_id FROM rider_track_chunks').pluck().all()).toEqual(['kept']);
  });
});
