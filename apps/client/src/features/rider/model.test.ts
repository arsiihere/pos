import { describe, expect, it } from 'vitest';
import type { RiderState, RiderStop } from './native';
import { screenOf, toBring, unsentOf, withPort, type Open } from './model';
import { EN, UR } from './strings';

const stop = (order_id: string, over: Partial<RiderStop> = {}): RiderStop => ({ order_id, token_label: order_id, state: 'out', paid: false, sent_again: false, dues: [{ mode_id: 'C', label: 'Cash', kind: 'cash', due_minor: 174_000 }], ...over });
const state = (over: Partial<RiderState> = {}): RiderState => ({
  version: { name: '1', code: 1, update: 'none' }, permissions: { notifications: true, battery: true, exact_alarms: true, location: false }, tracking: { on: false, told: false, recording: false }, language: 'en', network: 'wifi', hub: null, paired: true,
  pairing: { code: null, error: null }, people: [], session: { staff_id: 'A', name: 'Owais', signed_in: true }, trips: [], queue: [], notices: [], ...over,
});
const trip = (...stops: RiderStop[]) => ({ trip_id: 'T1', staff_id: 'A', dispatched_at: 5, float_minor: 50_000, stops });
const at = (s: RiderState, open: Open = { at: 'home' }, first = true) => screenOf(s, open, first).at;
const ended = { staff_id: 'A', name: 'Owais', signed_in: false };
const tapOf = (order_id: string, stuck = false) => ({ command_id: order_id, staff_id: 'A', order_id, trip_id: 'T1', undo_ms: 0, stuck });

describe('[12r §8.1] which screen', () => {
  it('pairing: address, code, another address', () => {
    expect(at(state({ paired: false }))).toBe('address');
    const waiting = state({ paired: false, pairing: { code: '7KM4PX', error: null } });
    expect(at(waiting)).toBe('code');
    expect(at(waiting, { at: 'address' })).toBe('address');
  });

  it('the first run comes once, before the PIN, only when something is missing', () => {
    const missing = state({ session: null, permissions: { notifications: true, battery: false, exact_alarms: true, location: false } });
    expect(at(missing, { at: 'home' }, false)).toBe('first_run');
    expect(at(missing)).toBe('pin');
    expect(at(state({ session: null }), { at: 'home' }, false)).toBe('pin');
  });

  it('[RS-2] a trip opens without a PIN, also when the session has ended', () => {
    const s = state({ session: ended, trips: [trip(stop('D11'))] });
    expect(at(s)).toBe('list');
    expect(at(s, { at: 'pin' })).toBe('pin');
    expect(at({ ...s, session: null })).toBe('list');
    expect(at(state({ session: ended }))).toBe('pin');
  });

  it('another rider sees only his own trips', () => {
    const s = state({ session: { staff_id: 'B', name: 'Kashif', signed_in: true }, trips: [trip(stop('D11'))] });
    expect(at(s)).toBe('no_trip');
  });

  it('a card comes before the trip; a stop the counter marked closes itself', () => {
    const s = state({ trips: [trip(stop('D11'), stop('D12', { state: 'delivered' }))] });
    expect(at({ ...s, notices: [{ id: 1, kind: 'not_sent', taps: [] }] }, { at: 'stop', order_id: 'D11' })).toBe('notice');
    for (const open of ['stop', 'cash', 'tell', 'why'] as const) {
      expect(at(s, { at: open, order_id: 'D11' })).toBe(open);
      expect(at(s, { at: open, order_id: 'D12' })).toBe('list');
    }
  });

  it('no stop left → finished', () => expect(at(state({ trips: [trip(stop('D11', { state: 'delivered_here' }))] }))).toBe('finished'));

  it('[RS-5] sign-out is refused only while taps can still go', () => {
    const s = state({ trips: [trip(stop('D11', { state: 'delivered_here' }))] });
    expect(at({ ...s, queue: [tapOf('D11')] }, { at: 'sign_out' })).toBe('sign_out');
    expect(at({ ...s, queue: [tapOf('D11', true)] }, { at: 'sign_out' })).toBe('finished');
    expect(unsentOf({ ...s, queue: [tapOf('D11'), tapOf('D12', true)] })).toBe(1);
  });
});

describe('[12r RT-4] cash to bring', () => {
  it('cash he marked (D16 too, which the counter marked Came back), plus change money, plus the bags; never a wallet, a paid or a settled one', () => {
    const s = state({
      trips: [trip(stop('D11', { state: 'delivered_here', said: 'cash' }), stop('D12', { state: 'delivered', said: 'cash' }), stop('D13', { state: 'delivered', said: 'already_paid' }), stop('D14', { state: 'came_back' }), stop('D15', { state: 'settled', said: 'cash' }), stop('D16', { state: 'came_back', said: 'cash' }))],
    });
    expect(toBring(s)).toMatchObject({ cash: 522_000, float: 50_000, bags: [{ order_id: 'D14' }] });
  });
});

it('the address as the counter shows it, or with its port', () => {
  expect(withPort(' 192.168.1.20 ')).toBe('192.168.1.20:3000');
  expect(withPort('192.168.1.20:8080')).toBe('192.168.1.20:8080');
  expect(withPort('192.168.1.20/')).toBe('192.168.1.20:3000');
});

it('[12r RA-8] every English word has its Urdu, with the same values', () => {
  const marks = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(EN) as Array<keyof typeof EN>) {
    expect(marks(UR[k]), k).toEqual(marks(EN[k]));
    if (k !== 'other_language') expect(UR[k], k).toMatch(/[\u0600-\u06ff]/);
    expect(EN[k], k).not.toContain('—');
  }
});
