import { describe, expect, it } from 'vitest';
import { distanceMeters, trailOf, type TrailGap, type TrailPoint } from './trail.js';

// ⚠️ 12r v0.9 §3.10 GH-1 – GH-4 (R20)
const SHOP = { lat: 31.45, lng: 74.35 };
const MIN = 60_000;
/** metres north and east of the shop */
const at = (north: number, east = 0) => ({ lat: SHOP.lat + north / 111_195.08, lng: SHOP.lng + east / (111_195.08 * Math.cos((SHOP.lat * Math.PI) / 180)) });
const p = (t: number, north: number, more: Partial<TrailPoint> = {}): TrailPoint => ({ t, ...at(north), acc: 10, ...more });
/** standing `north` metres away from `from` to `to`, one point a minute and one at the end */
const stand = (from: number, to: number, north: number): TrailPoint[] => {
  const out: TrailPoint[] = [];
  for (let t = from; t < to; t += MIN) out.push(p(t, north));
  return [...out, p(to, north)];
};
const trail = (points: TrailPoint[], gaps: TrailGap[] = [], taps: { order_id: string; t: number }[] = [], restaurant: typeof SHOP | null = SHOP) => trailOf(points, gaps, taps, restaurant);
const times = (x: { from: number; to: number }[]) => x.map((s) => [s.from, s.to]);

describe('[12r GH-3] distanceMeters', () => {
  it('haversine: 1 degree of latitude, a known pair, the same point', () => {
    expect(distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195.08, 0);
    expect(distanceMeters({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 })).toBeCloseTo(111_195.08, 0);
    expect(distanceMeters(SHOP, SHOP)).toBe(0);
    expect(distanceMeters(SHOP, at(300, 400))).toBeCloseTo(500, 1);
  });
});

describe('[12r GH-2, GT-4] segments and gaps', () => {
  it('nothing in, nothing out', () => {
    expect(trail([])).toEqual({ segments: [], gaps: [], stops: [], distance_m: 0, mock_count: 0 });
  });

  it('no position at all, only the reason why', () => {
    const gaps: TrailGap[] = [{ from: 0, to: 9 * MIN, reason: 'location_off' }];
    expect(trail([], gaps)).toMatchObject({ segments: [], gaps, distance_m: 0 });
  });

  it('2 min between points is one line; one millisecond more is a gap without a known reason, and no distance', () => {
    const joined = trail([p(0, 1000), p(2 * MIN, 2000)]);
    expect(joined.segments).toHaveLength(1);
    expect(joined.gaps).toEqual([]);
    expect(joined.distance_m).toBeCloseTo(1000, 0);
    const cut = trail([p(0, 1000), p(2 * MIN + 1, 2000)]);
    expect(cut.segments.map((s) => s.length)).toEqual([1, 1]);
    expect(cut.gaps).toEqual([{ from: 0, to: 2 * MIN + 1, reason: 'no_gps' }]);
    expect(cut.distance_m).toBe(0);
  });

  it('a reported gap cuts, however short, and gives its reason', () => {
    const r = trail([p(0, 1000), p(MIN, 1500), p(2 * MIN, 2000)], [{ from: MIN + 1000, to: MIN + 20_000, reason: 'location_off' }]);
    expect(r.segments.map((s) => s.length)).toEqual([2, 1]);
    expect(r.gaps).toEqual([{ from: MIN, to: 2 * MIN, reason: 'location_off' }]);
    expect(r.distance_m).toBeCloseTo(500, 0);
  });

  it('a gap that only touches a point does not cut before it', () => {
    const r = trail([p(0, 0), p(MIN, 100), p(4 * MIN, 200)], [{ from: MIN, to: 4 * MIN, reason: 'battery_saver' }]);
    expect(r.segments.map((s) => s.length)).toEqual([2, 1]);
    expect(r.gaps).toEqual([{ from: MIN, to: 4 * MIN, reason: 'battery_saver' }]);
  });

  it('two reasons in one gap: the longer one', () => {
    const r = trail([p(0, 0), p(10 * MIN, 100)], [{ from: 0, to: 2 * MIN, reason: 'app_closed' }, { from: 2 * MIN, to: 10 * MIN, reason: 'location_off' }]);
    expect(r.gaps).toEqual([{ from: 0, to: 10 * MIN, reason: 'location_off' }]);
  });

  // ⚠️ 12r QA R-83: the phone reports a silence while it lasts, each time from its start, and once more when it is over
  it('[R-83] the reports of one silence are one gap, with the reason of the last one; two silences stay two', () => {
    const said = (to: number, reason: TrailGap['reason'], from = MIN): TrailGap => ({ from, to, reason });
    const reports = [said(3 * MIN, 'no_gps'), said(4 * MIN, 'location_off', MIN + 40), said(5 * MIN, 'location_off')];
    const one = [{ from: MIN, to: 5 * MIN, reason: 'location_off' }];
    expect(trail([], reports).gaps).toEqual(one);
    expect(trail([], [...reports].reverse()).gaps).toEqual(one);
    expect(trail([p(0, 0), p(MIN, 100)], reports).gaps).toEqual(one);
    expect(trail([p(0, 0), p(MIN, 100), p(5 * MIN, 200)], reports).gaps).toEqual(one);
    expect(trail([], [...reports, said(9 * MIN, 'app_closed', 5 * MIN)]).gaps).toEqual([...one, { from: 5 * MIN, to: 9 * MIN, reason: 'app_closed' }]);
    // still open: the time since the last report is not a second gap
    expect(trailOf([p(0, 0), p(MIN, 100)], reports, [], SHOP, { from: 0, to: 6 * MIN + 30_000 }).gaps).toEqual(one);
  });

  it('a gap before the first point and after the last is told too', () => {
    const r = trail([p(5 * MIN, 0), p(6 * MIN, 100)], [{ from: 0, to: 5 * MIN, reason: 'app_closed' }, { from: 6 * MIN, to: 8 * MIN, reason: 'no_gps' }]);
    expect(r.segments).toHaveLength(1);
    expect(r.gaps).toEqual([{ from: 0, to: 5 * MIN, reason: 'app_closed' }, { from: 6 * MIN, to: 8 * MIN, reason: 'no_gps' }]);
  });

  it('points in any order, and sent twice: the same answer; the input is left alone', () => {
    const points = [...stand(0, 4 * MIN, 1000), p(5 * MIN, 2000), p(6 * MIN, 3000, { mock: true, tap: 'c1' })];
    const gaps: TrailGap[] = [{ from: 4 * MIN + 1, to: 4 * MIN + 2, reason: 'no_gps' }, { from: 8 * MIN, to: 9 * MIN, reason: 'app_closed' }];
    const want = trail(points, gaps);
    const mixed = [...points].reverse().concat(points);
    const before = structuredClone(mixed);
    expect(trail(mixed, [...gaps].reverse().concat(gaps))).toEqual(want);
    expect(mixed).toEqual(before);
    expect(want.mock_count).toBe(1);
  });
});

describe('[12r GH-3] stops', () => {
  it('moving is not a stop', () => {
    expect(trail(Array.from({ length: 40 }, (_, k) => p(k * 15_000, 1000 + k * 100))).stops).toEqual([]);
  });

  it('2 min 59 s is not a stop, 3 min is', () => {
    const around = (ms: number) => [p(0, 1000), ...stand(MIN, MIN + ms, 2000), p(MIN + ms + 15_000, 3000)];
    expect(trail(around(3 * MIN - 1000)).stops).toEqual([]);
    expect(times(trail(around(3 * MIN)).stops)).toEqual([[MIN, 4 * MIN]]);
    // also when the trail ends there
    expect(trail(stand(0, 3 * MIN - 1000, 2000)).stops).toEqual([]);
    expect(times(trail(stand(0, 3 * MIN, 2000)).stops)).toEqual([[0, 3 * MIN]]);
  });

  it('drift up to 50 m stays inside; 51 m ends it', () => {
    const drift = (m: number) => trail([p(0, 2000), p(MIN, 2000 + m), p(2 * MIN, 2000 + m), p(3 * MIN, 2000 - m), p(4 * MIN, 2000)]).stops;
    expect(times(drift(49.99))).toEqual([[0, 4 * MIN]]);
    expect(drift(51)).toEqual([]);
  });

  it('one stop across two chunks, whichever came first', () => {
    const first = stand(0, 2 * MIN, 2000);
    const second = stand(3 * MIN, 5 * MIN, 2000);
    expect(times(trail([...second, ...first]).stops)).toEqual([[0, 5 * MIN]]);
  });

  it('a gap ends a stop: each side must be 3 min by itself', () => {
    const gap: TrailGap = { from: 2 * MIN + 1, to: 3 * MIN - 1, reason: 'location_off' };
    expect(trail(stand(0, 5 * MIN, 2000), [gap]).stops).toEqual([]);
    expect(times(trail(stand(0, 7 * MIN, 2000), [gap]).stops)).toEqual([[3 * MIN, 7 * MIN]]);
    expect(times(trail([...stand(0, 3 * MIN, 2000), ...stand(6 * MIN, 9 * MIN, 2000)]).stops)).toEqual([[0, 3 * MIN], [6 * MIN, 9 * MIN]]);
  });

  it('one GPS jump alone, back within 30 s, does not end a stop', () => {
    const jump = (backAfter: number, more: TrailPoint[] = []) =>
      times(trail([p(0, 2000), p(MIN, 2000), p(2 * MIN, 2300), ...more, p(2 * MIN + backAfter, 2000), p(4 * MIN, 2000)]).stops);
    expect(jump(30_000)).toEqual([[0, 4 * MIN]]);
    expect(jump(30_001)).toEqual([]); // 31 s: he was away
    expect(jump(20_000, [p(2 * MIN + 10_000, 2300)])).toEqual([]); // two are not an outlier
    expect(times(trail([...stand(0, 3 * MIN, 2000), p(3 * MIN + 15_000, 2300)]).stops)).toEqual([[0, 3 * MIN]]); // never came back
  });

  it('two stops one after the other', () => {
    expect(times(trail([...stand(0, 3 * MIN, 2000), ...stand(4 * MIN, 8 * MIN, 3000)]).stops)).toEqual([[0, 3 * MIN], [4 * MIN, 8 * MIN]]);
  });
});

describe('[12r GH-3] the name of a stop', () => {
  const stopAt = (north: number, taps: { order_id: string; t: number }[] = [], restaurant: typeof SHOP | null = SHOP) => trail(stand(MIN, 5 * MIN, north), [], taps, restaurant).stops.map((s) => s.name);

  it('the order tapped there, first and last moment included; two orders at one door', () => {
    expect(stopAt(2000, [{ order_id: 'D12', t: 3 * MIN }])).toEqual([{ kind: 'orders', order_ids: ['D12'] }]);
    expect(stopAt(2000, [{ order_id: 'D13', t: 5 * MIN }, { order_id: 'D12', t: MIN }])).toEqual([{ kind: 'orders', order_ids: ['D12', 'D13'] }]);
    expect(stopAt(2000, [{ order_id: 'D12', t: MIN - 1 }, { order_id: 'D13', t: 5 * MIN + 1 }])).toEqual([null]);
  });

  it('the restaurant up to 150 m; a tap goes first', () => {
    expect(stopAt(149.99)).toEqual([{ kind: 'restaurant' }]);
    expect(stopAt(151)).toEqual([null]);
    expect(stopAt(0, [{ order_id: 'D12', t: 2 * MIN }])).toEqual([{ kind: 'orders', order_ids: ['D12'] }]);
  });

  it('unknown: only where and how long', () => {
    expect(stopAt(0, [], null)).toEqual([null]);
    const [stop] = trail(stand(MIN, 19 * MIN, 2000)).stops;
    expect(stop).toEqual({ from: MIN, to: 19 * MIN, ...at(2000), name: null });
  });
});

describe('[12r v0.12 GH-1, QA R-46] the whole trip counts', () => {
  const on = (points: TrailPoint[], gaps: TrailGap[], from: number, to: number) => trailOf(points, gaps, [], SHOP, { from, to }).gaps;
  const seen = stand(144 * MIN, 146 * MIN, 1000);

  it('from leaving to the first position, and from the last one to the end; 2 min are no gap', () => {
    expect(on(seen, [], 0, 146 * MIN)).toEqual([{ from: 0, to: 144 * MIN, reason: 'no_gps' }]);
    expect(on(seen, [], 142 * MIN, 160 * MIN)).toEqual([{ from: 146 * MIN, to: 160 * MIN, reason: 'no_gps' }]);
    expect(on(seen, [], 142 * MIN, 148 * MIN)).toEqual([]);
    expect(on(seen, [], 145 * MIN, 145 * MIN), 'back before the last position').toEqual([]);
  });

  it('what the phone reported keeps its reason, the rest is told beside it, nothing twice', () => {
    expect(on(seen, [{ from: 142 * MIN, to: 144 * MIN, reason: 'location_off' }], 0, 146 * MIN)).toEqual([
      { from: 0, to: 142 * MIN, reason: 'no_gps' },
      { from: 142 * MIN, to: 144 * MIN, reason: 'location_off' },
    ]);
    expect(on(seen, [{ from: 150 * MIN, to: 155 * MIN, reason: 'battery_saver' }], 144 * MIN, 160 * MIN)).toEqual([
      { from: 146 * MIN, to: 150 * MIN, reason: 'no_gps' },
      { from: 150 * MIN, to: 155 * MIN, reason: 'battery_saver' },
      { from: 155 * MIN, to: 160 * MIN, reason: 'no_gps' },
    ]);
  });

  it('no position at all is told by itself', () => expect(on([], [], 0, 60 * MIN)).toEqual([]));
});

describe('[12r v0.12 GH-1, QA R-61] faster than 150 km/h is a wrong fix', () => {
  const ride = (from: number, n: number) => Array.from({ length: n }, (_, k) => p(from + k * 15_000, 500 + k * 100));
  const FAR = { lat: 37.42, lng: -122.08 };

  it('a wrong first position does not count, no line goes to it, and the road after it stays', () => {
    const r = trail([{ t: 0, ...FAR, acc: 5 }, ...ride(15_000, 10)]);
    expect(r.distance_m).toBeCloseTo(900, 0);
    expect(r.segments).toHaveLength(1);
    expect(r.segments[0]).toHaveLength(10);
  });

  it('nor one in the middle or at the end; the line goes on over it', () => {
    const road = ride(0, 10);
    const r = trail([...road, { t: 62_000, ...FAR, acc: 5 }, { t: 140_000, ...FAR, acc: 5 }]);
    expect(r.distance_m).toBeCloseTo(900, 0);
    expect(r.segments).toEqual([road]);
  });

  it('149 km/h counts, 151 does not; two fixes of one place a second apart are no jump', () => {
    const step = (kmh: number) => trail([p(0, 0, { acc: 0 }), p(60_000, (kmh / 3.6) * 60, { acc: 0 })]).distance_m;
    expect(step(149)).toBeGreaterThan(2_400);
    expect(step(151)).toBe(0);
    expect(trail([p(0, 1000, { acc: 30 }), p(1_000, 1050, { acc: 30, tap: 'C1' })]).segments[0]).toHaveLength(2);
  });

  it('a made-up position that jumps is still counted as made up', () => {
    expect(trail([...ride(0, 5), { t: 70_000, ...FAR, acc: 5, mock: true }]).mock_count).toBe(1);
  });
});

describe('[12r GH-1, GH-4] distance and mock points', () => {
  it('an accuracy of 100 m counts, a worse one is left out', () => {
    const road = (acc: number) => trail([p(0, 1000), p(60_000, 1500, { ...at(1500, 2000), acc }), p(120_000, 2000)]).distance_m; // GH-1 v0.12: below 150 km/h
    expect(road(100)).toBeGreaterThan(4000);
    expect(road(100.1)).toBeCloseTo(1000, 0);
  });

  it('mock points stay in the line and are counted', () => {
    const r = trail([p(0, 1000), p(15_000, 1100, { mock: true }), p(30_000, 1200, { mock: true }), p(45_000, 1300, { mock: false })]);
    expect(r.mock_count).toBe(2);
    expect(r.segments[0]).toHaveLength(4);
  });
});
