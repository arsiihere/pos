import type { PhoneSetting, RiderDue, RiderNotice, RiderPhoto, RiderState, RiderStop, RiderTrip } from './native';

// 12r §8.1, pseudocode 03 "Screens": which screen the state asks for. Pure; the state is native's, the rest is what he
// has open. No hub call and no storage here.

export type Open =
  | { at: 'home' }
  | { at: 'address' }
  | { at: 'pin' }
  | { at: 'sign_out' }
  | { at: 'stop' | 'cash' | 'paid' | 'why'; order_id: string }
  | { at: 'number'; order_id: string; mode_id: string };

export type Screen =
  | { at: 'address' | 'code' | 'first_run' | 'pin' | 'rules' | 'location' | 'no_trip' | 'list' | 'finished' | 'sign_out' }
  | { at: 'notice'; notice: RiderNotice }
  | { at: 'stop' | 'cash' | 'paid' | 'why'; stop: RiderStop }
  | { at: 'number'; stop: RiderStop; due: RiderDue };

export const SETTINGS: readonly PhoneSetting[] = ['notifications', 'battery', 'exact_alarms'];

/** The signed-in rider's own trips, also when his session ended (RS-2); nobody's when he signed out himself. Oldest dispatch first (RT-2). */
export function myTrips(s: RiderState): RiderTrip[] {
  return s.trips.filter((t) => t.staff_id === s.session?.staff_id).sort((a, b) => a.dispatched_at - b.dispatched_at);
}

export const stopsOf = (s: RiderState): RiderStop[] => myTrips(s).flatMap((t) => t.stops);
export const isOut = (x: RiderStop): boolean => x.state === 'out';

/** The newest trip that has it: an order that was sent again is on two. */
export const stopOf = (s: RiderState, order_id: string): RiderStop | undefined => stopsOf(s).findLast((x) => x.order_id === order_id);

export const queuedOf = (s: RiderState, order_id: string) => s.queue.find((q) => q.order_id === order_id);
/** Not those that fail again and again (RS-4). */
export const unsentOf = (s: RiderState): number => s.queue.filter((q) => !q.stuck && (s.session === null || q.staff_id === s.session.staff_id)).length;

export const cashDue = (x: RiderStop): number => x.dues.find((d) => d.kind === 'cash')?.due_minor ?? 0;
/** DP-3: is there another answer than cash? */
export const askHow = (x: RiderStop): boolean => x.sent_again || x.dues.some((d) => d.kind !== 'cash');
/** The picture of this stop that is not saved with a payment yet. */
export const photoOf = (s: RiderState, order_id: string): RiderPhoto | undefined => s.photos.findLast((p) => p.order_id === order_id && p.ready);
export const signedIn = (s: RiderState): boolean => s.session?.signed_in === true;

/** ⚠️ 12r v0.12 RT-4 (QA R-63): where the phone's back button goes: as the page's own "Back"; null = the first page, it leaves the app. */
export function backFrom(at: Screen['at'], open: Open): Open | null {
  if (at === 'number' && 'order_id' in open) return { at: 'paid', order_id: open.order_id };
  if ((at === 'cash' || at === 'paid' || at === 'why') && 'order_id' in open) return { at: 'stop', order_id: open.order_id };
  return open.at === at ? { at: 'home' } : null;
}

export function screenOf(s: RiderState, open: Open, firstRunDone: boolean): Screen {
  // ⚠️ 12r QA R-16 (§3.9): a removed phone keeps one card for the counter; it stands before "Connect this phone"
  if (!s.paired && s.notices[0] !== undefined) return { at: 'notice', notice: s.notices[0] };
  if (!s.paired) return { at: s.pairing.code === null || open.at === 'address' ? 'address' : 'code' };
  if (!firstRunDone && SETTINGS.some((k) => !s.permissions[k])) return { at: 'first_run' };
  if (signedIn(s) && s.session?.rules_read === false) return { at: 'rules' };
  if (signedIn(s) && s.tracking.on && !s.tracking.told) return { at: 'location' };
  if (s.notices[0] !== undefined) return { at: 'notice', notice: s.notices[0] };
  const stops = stopsOf(s);
  if (open.at === 'pin' || (!signedIn(s) && stops.length === 0)) return { at: 'pin' };
  if (open.at === 'sign_out' && unsentOf(s) > 0) return { at: 'sign_out' };
  if ('order_id' in open) {
    const stop = stopOf(s, open.order_id);
    if (stop !== undefined && isOut(stop)) {
      if (open.at !== 'number') return { at: open.at, stop };
      const due = stop.dues.find((d) => d.mode_id === open.mode_id && d.kind !== 'cash');
      return due === undefined ? { at: 'paid', stop } : { at: 'number', stop, due };
    } // else the counter marked it meanwhile
  }
  if (stops.length === 0) return { at: 'no_trip' };
  return { at: stops.some(isOut) ? 'list' : 'finished' };
}

/**
 * RT-4 (v0.11): the same on every phone of his. A delivered stop counts at its cash price, whoever marked it, unless it is
 * paid, has a wallet or card payment of this trip, or he said "already paid"; and the change money he left with. The phone's
 * own sum, never the hub's "should": extra cash (DP-16) and an earlier trip's payment are not in it.
 */
export function toBring(s: RiderState): { cash: number; float: number; bags: RiderStop[] } {
  const stops = stopsOf(s);
  const delivered = (x: RiderStop) => x.state === 'delivered' || x.state === 'delivered_here';
  // he said cash and the counter marked it something else meanwhile: he still has that cash in his pocket
  const inPocket = (x: RiderStop) => x.said === 'cash' && x.state !== 'out' && x.state !== 'settled';
  return {
    cash: stops.filter((x) => (delivered(x) || inPocket(x)) && !x.paid && x.paid_by == null && x.said !== 'already_paid').reduce((sum, x) => sum + cashDue(x), 0),
    float: myTrips(s).reduce((sum, t) => sum + t.float_minor, 0),
    bags: stops.filter((x) => (x.state === 'came_back' && x.bag === 'waiting') || x.state === 'came_back_here'), // the counter's own Came back is no bag to bring
  };
}

/** GT-6: the counter cannot see him; it holds nothing up. */
export const locationOff = (s: RiderState): boolean => s.tracking.on && s.tracking.told && !s.permissions.location;

/**
 * RT-4: his wallet and card payments that are not settled. `checking` = DP-14 "Check later": the counter settled another
 * stop of that trip and left this one out; the hub stores no more about it than that.
 */
export function notCash(s: RiderState): Array<{ stop: RiderStop; checking: boolean }> {
  return myTrips(s).flatMap((t) =>
    t.stops
      .filter((x) => x.paid_by != null && (x.state === 'delivered' || x.state === 'delivered_here'))
      .map((stop) => ({ stop, checking: stop.state === 'delivered' && t.stops.some((x) => x.state === 'settled') })),
  );
}

/** The Hub address may be typed without its port; the hub's own is 3000. */
export const withPort = (typed: string): string => (/:\d+\/?$/.test(typed.trim()) ? typed.trim() : `${typed.trim().replace(/\/$/, '')}:3000`);
