import type { LatLng } from '@pos/domain';
import { language, t, type MessageKey } from '../../../../../i18n';
import { en, fill } from '../../../../../i18n/en';
import { carriedTag, shortDate } from '../../../../../i18n/token-label';
import { timeText } from '../../../../alerts/labels';
import type { LiveTrip, RiderTripList, TripRow, TripTrail } from './api';

// 12r v0.10 GL-1 – GL-3, GH-1 – GH-4, 12-Q69: the words and the pins of the map screens. Pure.

const MIN = 60_000;
/** GL-1: an older position is grey */
export const OLD_MS = 3 * MIN;

const f = (key: MessageKey, values: Record<string, string | number>) => fill(t(key), Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])));
const minutes = (ms: number) => Math.max(0, Math.round(ms / MIN));

/** "1:20 to 1:38 PM" */
export function spanText(from: number, to: number, offset: number): string {
  const [a, b] = [timeText(from, offset), timeText(to, offset)];
  return f('dl.map.span', { a: a.slice(-3) === b.slice(-3) ? a.slice(0, -3) : a, b });
}

/** "Owais, 2 min ago" */
export const line = (name: string, when: string): string => f('dl.trip.title', { name: apart(name), when: apart(when) });
/** in Urdu a Latin name must not pull the time after it to its own side: each part is isolated */
const apart = (text: string): string => (language() === 'ur' ? `\u2068${text}\u2069` : text);

// ---- now ---------------------------------------------------------------------------------------------------------

export const isOld = (trip: Pick<LiveTrip, 'point'>, nowMs: number): boolean => trip.point !== null && nowMs - trip.point.at > OLD_MS;

export function ageText(at: number, nowMs: number): string {
  const n = Math.max(0, Math.floor((nowMs - at) / MIN));
  return n === 0 ? t('dl.map.now') : f('dl.map.ago', { n });
}

/** GL-1, GL-3: how old his position is, and why when the phone told. Never "live". */
export function whereText(trip: Pick<LiveTrip, 'point' | 'gap'>, nowMs: number): string {
  const why = trip.gap === null ? null : t(`dl.map.gap.${trip.gap}`);
  if (trip.point === null) return trip.gap === 'location_off' ? t('dl.map.off') : (why ?? t('dl.map.none_yet'));
  const age = ageText(trip.point.at, nowMs);
  return why !== null && isOld(trip, nowMs) ? f('dl.map.ago_why', { ago: age, why }) : age;
}

const isDone = (s: { state: string | null; at: number | null }) => s.state !== 'out' && s.at !== null;

/** "D10 delivered 1:12 PM. D12, D13 left", or for a call: "… D12 is next" */
export function progressText(stops: LiveTrip['stops'], offset: number, form: 'left' | 'next'): string {
  const last = stops.filter(isDone).sort((a, b) => b.at! - a.at!)[0];
  const left = stops.filter((s) => s.state === 'out').map((s) => carriedTag(s.token_label));
  const parts = [
    ...(last === undefined ? [] : [f(last.state === 'came_back' ? 'dl.map.came_back_at' : 'dl.map.delivered_at', { d: carriedTag(last.token_label), t: timeText(last.at!, offset) })]),
    ...(left.length === 0 ? [] : [form === 'left' ? f('dl.map.left', { list: left.join(', ') }) : f('dl.map.next', { d: left[0]! })]),
  ];
  return parts.join('. ');
}

/** 12-Q69: "Stopped 18 min, 1:20 to 1:38 PM"; he stands there still: "Stopped 18 min, since 1:20 PM" */
export function stopText(stop: { from: number; to: number; still: boolean }, offset: number): string {
  if (stop.still) return f('dl.map.stopped_since', { n: minutes(stop.to - stop.from), t: timeText(stop.from, offset) });
  return f('dl.map.stopped_span', { n: minutes(stop.to - stop.from), span: spanText(stop.from, stop.to, offset) });
}

// ---- the pins ----------------------------------------------------------------------------------------------------

export interface Pin extends LatLng {
  id: string;
  /** `done` / `back` = an order, where he tapped its outcome */
  kind: 'restaurant' | 'rider' | 'old' | 'done' | 'back' | 'stop';
  label: string;
  sub?: string;
  /** the rider who was picked: his label lies over the others */
  selected?: boolean;
  /** tapping it opens this trip */
  trip_id?: string;
}

const restaurantPin = (at: LatLng | null, name: string): Pin[] => (at === null ? [] : [{ id: 'restaurant', kind: 'restaurant', lat: at.lat, lng: at.lng, label: name }]);
const orderPin = (o: { order_id: string; token_label: string; state: string | null; point: LatLng | null }): Pin[] =>
  // only a point the phone reported: a stop that is not done is never on the map
  o.point === null ? [] : [{ id: o.order_id, kind: o.state === 'came_back' ? 'back' : 'done', lat: o.point.lat, lng: o.point.lng, label: carriedTag(o.token_label) }];

export function livePins(trips: readonly LiveTrip[], restaurant: LatLng | null, name: string, nowMs: number, picked: string | null = null): Pin[] {
  return [
    ...restaurantPin(restaurant, name),
    ...trips.flatMap((x) => x.stops.flatMap(orderPin)),
    ...trips.flatMap((x): Pin[] => (x.point === null ? [] : [{ id: x.trip_id, kind: isOld(x, nowMs) ? 'old' : 'rider', lat: x.point.lat, lng: x.point.lng, label: x.rider.name, sub: ageText(x.point.at, nowMs), trip_id: x.trip_id, ...(x.trip_id === picked ? { selected: true } : {}) }])),
  ];
}

export function trailPins(x: TripTrail, name: string): Pin[] {
  return [
    ...restaurantPin(x.restaurant, name),
    ...x.stops.filter((s) => s.name === null).map((s): Pin => ({ id: `stop-${s.from}`, kind: 'stop', lat: s.lat, lng: s.lng, label: f('dl.map.stopped', { n: minutes(s.to - s.from) }) })),
    ...x.orders.flatMap(orderPin),
  ];
}

// ---- the past ----------------------------------------------------------------------------------------------------

export interface TimeRow {
  key: string;
  at: number;
  kind: 'start' | 'delivered' | 'back' | 'stop' | 'gap' | 'end';
  title: string;
  sub?: string;
}

/** a hub reason code's words; an unknown one shows as sent */
function reason(code: string): string {
  const key = `dl.board.reason.came_back.${code}`;
  return key in en ? t(key as MessageKey) : code;
}

/** GH-2: the time list of one trip. */
export function timeline(x: TripTrail, offset: number): TimeRow[] {
  const rows: TimeRow[] = [{ key: 'start', at: x.trip.dispatched_at, kind: 'start', title: t('dl.trip.left') }];
  for (const o of x.orders) {
    if (o.at === null || o.state === null) continue;
    const d = carriedTag(o.token_label);
    if (o.state === 'came_back') rows.push({ key: o.order_id, at: o.at, kind: 'back', title: f('dl.trip.came_back', { d }), ...(o.came_back_reason === null ? {} : { sub: reason(o.came_back_reason) }) });
    else rows.push({ key: o.order_id, at: o.at, kind: 'delivered', title: f('dl.trip.delivered', { d }) });
  }
  for (const s of x.stops) {
    const span = spanText(s.from, s.to, offset);
    const names = s.name?.kind === 'orders' ? s.name.order_ids.map((id) => x.orders.find((o) => o.order_id === id)).flatMap((o) => (o === undefined ? [] : [carriedTag(o.token_label)])) : [];
    const n = minutes(s.to - s.from);
    if (s.name?.kind === 'restaurant') rows.push({ key: `stop-${s.from}`, at: s.from, kind: 'start', title: f('dl.trip.at_restaurant', { n }), sub: span });
    else rows.push({ key: `stop-${s.from}`, at: s.from, kind: 'stop', title: f('dl.map.stopped', { n }), sub: names.length === 0 ? span : f('dl.trip.at_order', { span, d: names.join(', ') }) });
  }
  for (const g of x.gaps) {
    if (g.to - g.from < MIN) continue; // not worth a line
    const title = f(g.reason === 'location_off' ? 'dl.trip.off' : 'dl.trip.gap', { n: minutes(g.to - g.from) });
    rows.push({ key: `gap-${g.from}`, at: g.from, kind: 'gap', title, sub: f('dl.trip.gap_why', { span: spanText(g.from, g.to, offset), why: t(`dl.map.gap.${g.reason}`) }) });
  }
  if (x.trip.back_at !== null) rows.push({ key: 'end', at: x.trip.back_at, kind: 'end', title: t('dl.trip.back') });
  const order: Record<TimeRow['kind'], number> = { start: 0, gap: 1, stop: 2, delivered: 3, back: 3, end: 4 };
  return rows.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
}

export const kmText = (metres: number): string => f('dl.trip.km', { n: (metres / 1_000).toFixed(1) });
export const ordersText = (n: number): string => (n === 1 ? t('dl.trip.order_one') : f('dl.trip.orders', { n }));
const withoutText = (ms: number): string | null => (minutes(ms) === 0 ? null : f('dl.trip.without', { n: minutes(ms) }));

/** "Owais, 1:02 to 2:05 PM"; an open trip: "Owais, since 1:02 PM" */
export function tripTitle(name: string, from: number, to: number | null, offset: number): string {
  return line(name, to === null ? f('dl.trip.since', { t: timeText(from, offset) }) : spanText(from, to, offset));
}

export function trailSummary(x: TripTrail): string {
  const tracked = x.segments.length > 0;
  return [tracked ? kmText(x.distance_m) : null, ordersText(x.orders.length), withoutText(x.gaps.reduce((sum, g) => sum + g.to - g.from, 0)), x.mock_count === 0 ? null : f('dl.trip.mock', { n: x.mock_count })]
    .filter((p) => p !== null)
    .join(', ');
}

/** the end of a listed trip: back at the restaurant, else his last outcome; null = still out */
export const endOf = (r: TripRow): number | null => (r.open ? null : (r.back_at ?? r.last_outcome_at));
export function rowWhen(r: TripRow, offset: number): string {
  const end = endOf(r);
  if (r.open) return f('dl.trip.since', { t: timeText(r.dispatched_at, offset) });
  return end === null ? timeText(r.dispatched_at, offset) : spanText(r.dispatched_at, end, offset);
}
export function rowTitle(r: TripRow, today: RiderTripList['today']): string {
  const day = r.open ? t('dl.trip.out_now') : r.business_date === null ? null : r.business_date === today ? t('dl.trip.today') : shortDate(r.business_date);
  return day === null ? r.rider.name : line(r.rider.name, day);
}
export function rowGap(r: TripRow): string | null {
  if (!r.tracked) return r.gap === 'location_off' ? t('dl.map.off') : t('dl.trip.no_location');
  return withoutText(r.without_location_ms);
}
