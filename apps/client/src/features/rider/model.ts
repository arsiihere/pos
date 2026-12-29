import type { PhoneSetting, RiderNotice, RiderState, RiderStop, RiderTrip } from './native';

// 12r §8.1, pseudocode 03 "Screens": which screen the state asks for. Pure; the state is native's, the rest is what he
// has open. No hub call and no storage here.

export type Open =
  | { at: 'home' }
  | { at: 'address' }
  | { at: 'pin' }
  | { at: 'sign_out' }
  | { at: 'stop' | 'cash' | 'tell' | 'why'; order_id: string };

export type Screen =
  | { at: 'address' | 'code' | 'first_run' | 'pin' | 'no_trip' | 'list' | 'finished' | 'sign_out' }
  | { at: 'notice'; notice: RiderNotice }
  | { at: 'stop' | 'cash' | 'tell' | 'why'; stop: RiderStop };

export const SETTINGS: readonly PhoneSetting[] = ['notifications', 'battery', 'exact_alarms'];

/** The signed-in rider's own trips; with nobody signed in, whatever is on the phone (RS-2). Oldest dispatch first (RT-2). */
export function myTrips(s: RiderState): RiderTrip[] {
  return s.trips.filter((t) => s.session === null || t.staff_id === s.session.staff_id).sort((a, b) => a.dispatched_at - b.dispatched_at);
}

export const stopsOf = (s: RiderState): RiderStop[] => myTrips(s).flatMap((t) => t.stops);
export const isOut = (x: RiderStop): boolean => x.state === 'out';

/** The newest trip that has it: an order that was sent again is on two. */
export const stopOf = (s: RiderState, order_id: string): RiderStop | undefined => stopsOf(s).findLast((x) => x.order_id === order_id);

export const queuedOf = (s: RiderState, order_id: string) => s.queue.find((q) => q.order_id === order_id);
/** Not those that fail again and again (RS-4). */
export const unsentOf = (s: RiderState): number => s.queue.filter((q) => !q.stuck && (s.session === null || q.staff_id === s.session.staff_id)).length;

export const cashDue = (x: RiderStop): number => x.dues.find((d) => d.kind === 'cash')?.due_minor ?? 0;
export const signedIn = (s: RiderState): boolean => s.session?.signed_in === true;

export function screenOf(s: RiderState, open: Open, firstRunDone: boolean): Screen {
  if (!s.paired) return { at: s.pairing.code === null || open.at === 'address' ? 'address' : 'code' };
  if (!firstRunDone && SETTINGS.some((k) => !s.permissions[k])) return { at: 'first_run' };
  if (s.notices[0] !== undefined) return { at: 'notice', notice: s.notices[0] };
  const stops = stopsOf(s);
  if (open.at === 'pin' || (!signedIn(s) && stops.length === 0)) return { at: 'pin' };
  if (open.at === 'sign_out' && unsentOf(s) > 0) return { at: 'sign_out' };
  if ('order_id' in open) {
    const stop = stopOf(s, open.order_id);
    if (stop !== undefined && isOut(stop)) return { at: open.at, stop }; // else the counter marked it meanwhile
  }
  if (stops.length === 0) return { at: 'no_trip' };
  return { at: stops.some(isOut) ? 'list' : 'finished' };
}

/**
 * RT-4: cash of the stops he marked cash, and the change money he left with. The phone's own sum: it may not know what
 * the counter changed, so it is never the hub's "should".
 */
export function toBring(s: RiderState): { cash: number; float: number; bags: RiderStop[] } {
  const stops = stopsOf(s);
  return {
    // also when the counter marked it something else meanwhile: he still has that cash in his pocket
    cash: stops.filter((x) => x.said === 'cash' && x.state !== 'out' && x.state !== 'settled').reduce((sum, x) => sum + cashDue(x), 0),
    float: myTrips(s).reduce((sum, t) => sum + t.float_minor, 0),
    bags: stops.filter((x) => (x.state === 'came_back' && x.said == null) || x.state === 'came_back_here'), // not one he says he handed over
  };
}

/** What the counter screen shows has no port (Devices); the hub's own is 3000. */
export const withPort = (typed: string): string => (/:\d+\/?$/.test(typed.trim()) ? typed.trim() : `${typed.trim().replace(/\/$/, '')}:3000`);
