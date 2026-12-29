import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../../../../i18n';
import type { LiveTrip, TripRow, TripTrail } from './api';
import { livePins, progressText, rowGap, rowTitle, rowWhen, stopText, timeline, trailPins, trailSummary, tripTitle, whereText } from './model';

// 12r v0.10 GL-1 – GL-3, GH-1 – GH-4, 12-Q69 (frames RiderMap, FindLine, TripList, RiderTrip): the words and the pins.

const PKT = 5 * 3_600_000;
const at = (h: number, m: number) => Date.UTC(2026, 11, 29, h + 12 - 5, m); // PM, Pakistan time
const MIN = 60_000;
const NOW = at(1, 30);
const owais = { staff_id: 'S_O', name: 'Owais' };
const trip = (o: Partial<LiveTrip> = {}): LiveTrip => ({
  trip_id: 'T1',
  rider: owais,
  dispatched_at: at(1, 2),
  point: { lat: 31.37, lng: 74.24, acc: 10, at: NOW - 2 * MIN, mock: false },
  gap: null,
  stop: null,
  stops: [
    { order_id: 'A', token_label: 'D10', state: 'delivered', at: at(1, 12), point: { lat: 31.371, lng: 74.241 } },
    { order_id: 'B', token_label: 'D12', state: 'out', at: null, point: null },
    { order_id: 'C', token_label: 'D13', state: 'out', at: null, point: null },
  ],
  ...o,
});
afterEach(() => setLanguage('en'));

describe('[12r GL-1 – GL-3] now', () => {
  it('says how old a position is, and why it is old only when the phone told; never "live"', () => {
    const point = (min: number) => ({ ...trip().point!, at: NOW - min * MIN });
    expect(whereText(trip({ point: point(0) }), NOW)).toBe('Just now');
    expect(whereText(trip(), NOW)).toBe('2 min ago');
    expect(whereText(trip({ point: point(14), gap: 'no_gps' }), NOW)).toBe('14 min ago: no GPS');
    expect(whereText(trip({ point: point(14) }), NOW)).toBe('14 min ago');
    expect(whereText(trip({ point: null, gap: 'location_off' }), NOW)).toBe('Location off');
    expect(whereText(trip({ point: null }), NOW)).toBe('No location yet');
  });

  it('what is done and what is left; the call line says which is next', () => {
    expect(progressText(trip().stops, PKT, 'left')).toBe('D10 delivered 1:12 PM. D12, D13 left');
    expect(progressText(trip().stops, PKT, 'next')).toBe('D10 delivered 1:12 PM. D12 is next');
    expect(progressText(trip().stops.slice(1), PKT, 'left')).toBe('D12, D13 left');
    expect(progressText([{ ...trip().stops[0]!, state: 'came_back' }], PKT, 'left')).toBe('D10 came back 1:12 PM');
  });

  it('[12-Q69] where he stood: the span, or since when while he is still there', () => {
    expect(stopText({ from: at(1, 20), to: at(1, 38), still: false }, PKT)).toBe('Stopped 18 min, 1:20 to 1:38 PM');
    expect(stopText({ from: at(1, 20), to: at(1, 28), still: true }, PKT)).toBe('Stopped 8 min, since 1:20 PM');
    setLanguage('ur');
    expect(stopText({ from: at(1, 20), to: at(1, 38), still: false }, PKT)).toContain('منٹ رکا');
  });

  it('pins the restaurant, the rider and the done order; an order still out has no pin, an old rider is grey', () => {
    const pins = livePins([trip()], { lat: 31.36, lng: 74.23 }, 'Arif', NOW);
    expect(pins.map((p) => [p.id, p.kind, p.label])).toEqual([['restaurant', 'restaurant', 'Arif'], ['A', 'done', 'D10'], ['T1', 'rider', 'Owais']]);
    expect(livePins([trip({ point: { ...trip().point!, at: NOW - 4 * MIN } })], null, 'Arif', NOW).map((p) => p.kind)).toEqual(['done', 'old']);
    expect(livePins([trip()], null, 'Arif', NOW, 'T1').map((p) => p.selected === true)).toEqual([false, true]); // his label lies on top
    expect(livePins([trip({ point: null, stops: [] })], null, 'Arif', NOW)).toEqual([]);
  });
});

const TRAIL: TripTrail = {
  trip: { trip_id: 'T1', rider: owais, dispatched_at: at(1, 2), back_at: at(2, 5) },
  restaurant: { lat: 31.36, lng: 74.23 },
  orders: [
    { order_id: 'A', token_label: 'D10', state: 'delivered', came_back_reason: null, at: at(1, 12), point: { lat: 31.371, lng: 74.241 } },
    { order_id: 'B', token_label: 'D12', state: 'delivered', came_back_reason: null, at: at(1, 44), point: null },
    { order_id: 'C', token_label: 'D13', state: 'came_back', came_back_reason: 'customer_not_found', at: at(2, 0), point: { lat: 31.38, lng: 74.25 } },
  ],
  segments: [[{ t: at(1, 2), lat: 31.36, lng: 74.23, acc: 10 }, { t: at(1, 50), lat: 31.37, lng: 74.24, acc: 10 }]],
  gaps: [
    { from: at(1, 50), to: at(1, 58), reason: 'location_off' },
    { from: at(1, 30), to: at(1, 30) + 20_000, reason: 'no_gps' },
  ],
  stops: [
    { from: at(1, 20), to: at(1, 38), lat: 31.372, lng: 74.242, name: null },
    { from: at(1, 42), to: at(1, 46), lat: 31.373, lng: 74.243, name: { kind: 'orders', order_ids: ['B'] } },
  ],
  distance_m: 9_400,
  mock_count: 0,
};

describe('[12r GH-2] one trip', () => {
  it('the time list in order: left, outcomes, stops, gaps, back; a gap under a minute is not listed', () => {
    expect(timeline(TRAIL, PKT).map((r) => [r.kind, r.title, r.sub ?? ''])).toEqual([
      ['start', 'Left the restaurant', ''],
      ['delivered', 'D10 delivered', ''],
      ['stop', 'Stopped 18 min', '1:20 to 1:38 PM'],
      ['stop', 'Stopped 4 min', '1:42 to 1:46 PM, at D12'],
      ['delivered', 'D12 delivered', ''],
      ['gap', 'Location off, 8 min', '1:50 to 1:58 PM: switched off'],
      ['back', 'D13 came back', 'Customer not found'],
      ['end', 'Back at the restaurant', ''],
    ]);
  });

  it('the head and the summary', () => {
    expect(tripTitle('Owais', at(1, 2), at(2, 5), PKT)).toBe('Owais, 1:02 to 2:05 PM');
    expect(tripTitle('Owais', at(1, 2), null, PKT)).toBe('Owais, since 1:02 PM');
    expect(tripTitle('Owais', at(-1, 50), at(1, 5), PKT)).toBe('Owais, 11:50 AM to 1:05 PM');
    expect(trailSummary(TRAIL)).toBe('9.4 km, 3 orders, 8 min without location');
    expect(trailSummary({ ...TRAIL, segments: [], gaps: [], orders: TRAIL.orders.slice(0, 1), mock_count: 2 })).toBe('1 order, 2 made-up positions');
  });

  it('in Urdu the name and the time stay two parts, whatever the script of the name', () => {
    setLanguage('ur');
    expect(tripTitle('Owais', at(1, 2), at(2, 5), PKT)).toMatch(/^\u2068Owais\u2069، \u2068.*سے.*\u2069$/);
  });

  it('pins each outcome where it was tapped and each unnamed stop', () => {
    expect(trailPins(TRAIL, 'Arif').map((p) => [p.kind, p.label])).toEqual([['restaurant', 'Arif'], ['stop', 'Stopped 18 min'], ['done', 'D10'], ['back', 'D13']]);
  });
});

describe('[12r GH-1] the list', () => {
  const row = (o: Partial<TripRow> = {}): TripRow => ({ trip_id: 'T1', rider: owais, business_date: '2026-12-29', dispatched_at: at(1, 2), orders: 3, open: false, tracked: true, gap: null, back_at: at(2, 5), last_outcome_at: at(2, 0), distance_m: 9_400, stops: 1, without_location_ms: 8 * MIN, ...o });
  it('rider and day, the time, and the time without location', () => {
    expect([rowTitle(row(), '2026-12-29'), rowWhen(row(), PKT), rowGap(row())]).toEqual(['Owais, today', '1:02 to 2:05 PM', '8 min without location']);
    expect([rowTitle(row(), '2026-12-30'), rowWhen(row({ back_at: null }), PKT), rowGap(row({ without_location_ms: 0 }))]).toEqual(['Owais, 29 Dec', '1:02 to 2:00 PM', null]);
    expect([rowTitle(row({ open: true }), '2026-12-29'), rowWhen(row({ open: true, back_at: null }), PKT)]).toEqual(['Owais, out now', 'since 1:02 PM']);
    expect([rowGap(row({ tracked: false, gap: 'location_off' })), rowGap(row({ tracked: false }))]).toEqual(['Location off', 'No location']);
  });
});
