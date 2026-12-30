import { describe, expect, it } from 'vitest';
import type { RiderState, RiderStop } from './native';
import { backFrom, notCash, screenOf, toBring, unsentOf, withPort, type Open } from './model';
import { EN, UR } from './strings';

const stop = (order_id: string, over: Partial<RiderStop> = {}): RiderStop => ({ order_id, token_label: order_id, state: 'out', paid: false, sent_again: false, dues: [{ mode_id: 'C', label: 'Cash', kind: 'cash', due_minor: 174_000 }], ...over });
const state = (over: Partial<RiderState> = {}): RiderState => ({
  version: { name: '1', code: 1, update: 'none' }, permissions: { notifications: true, battery: true, exact_alarms: true, location: false }, tracking: { on: false, told: false, recording: false }, language: 'en', network: 'wifi', hub: null, paired: true,
  pairing: { code: null, error: null }, people: [], session: { staff_id: 'A', name: 'Owais', signed_in: true, rules_read: true }, trips: [], queue: [], photos: [], notices: [], ...over,
});
const trip = (...stops: RiderStop[]) => ({ trip_id: 'T1', staff_id: 'A', dispatched_at: 5, float_minor: 50_000, stops });
const at = (s: RiderState, open: Open = { at: 'home' }, first = true) => screenOf(s, open, first).at;
const ended = { staff_id: 'A', name: 'Owais', signed_in: false, rules_read: false };
const tapOf = (order_id: string, stuck = false) => ({ command_id: order_id, staff_id: 'A', order_id, trip_id: 'T1', undo_ms: 0, stuck });

describe('[12r §8.1] which screen', () => {
  it('pairing: address, code, another address', () => {
    expect(at(state({ paired: false }))).toBe('address');
    const waiting = state({ paired: false, pairing: { code: '7KM4PX', error: null } });
    expect(at(waiting)).toBe('code');
    expect(at(waiting, { at: 'address' })).toBe('address');
  });

  // ⚠️ 12r QA R-16 (§3.9): a removed phone is not paired any more; its card is for the counter, so it comes first
  it('a card that was kept comes before "Connect this phone", until he taps OK', () => {
    const notices: RiderState['notices'] = [{ id: 1, kind: 'not_sent', rider: 'Owais', taps: [{ token_label: 'D80', what: 'door', amount_minor: 157_500, mode: 'JazzCash' }] }];
    expect(at(state({ paired: false, session: null, notices }))).toBe('notice');
    expect(at(state({ paired: false, session: null, notices, pairing: { code: '7KM4PX', error: null } }), { at: 'address' })).toBe('notice');
    expect(at(state({ paired: false, session: null }))).toBe('address');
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
    // ⚠️ 12r v0.12 RT-4, second round (QA R-64): no session = he signed out himself: "Who is riding?"
    expect(at({ ...s, session: null })).toBe('pin');
    expect(toBring({ ...s, session: null })).toEqual({ cash: 0, float: 0, bags: [] });
    expect(at(state({ session: ended }))).toBe('pin');
  });

  it('[RT-4, QA R-63] the phone\'s back button: one page back, as the page\'s own Back; from the first page it leaves the app', () => {
    const o = { order_id: 'D11' };
    expect(backFrom('number', { at: 'number', ...o, mode_id: 'J' })).toEqual({ at: 'paid', ...o });
    for (const at of ['cash', 'paid', 'why'] as const) expect(backFrom(at, { at, ...o })).toEqual({ at: 'stop', ...o });
    expect(backFrom('stop', { at: 'stop', ...o })).toEqual({ at: 'home' });
    for (const at of ['pin', 'address', 'sign_out'] as const) expect(backFrom(at, { at })).toEqual({ at: 'home' });
    for (const at of ['list', 'finished', 'no_trip', 'pin', 'address', 'notice', 'rules'] as const) expect(backFrom(at, { at: 'home' })).toBeNull();
    expect(backFrom('notice', { at: 'stop', ...o })).toBeNull(); // a card stands before the page
  });

  it('another rider sees only his own trips', () => {
    const s = state({ session: { staff_id: 'B', name: 'Kashif', signed_in: true, rules_read: true }, trips: [trip(stop('D11'))] });
    expect(at(s)).toBe('no_trip');
  });

  it('a card comes before the trip; a stop the counter marked closes itself', () => {
    const s = state({ trips: [trip(stop('D11'), stop('D12', { state: 'delivered' }))] });
    expect(at({ ...s, notices: [{ id: 1, kind: 'not_sent', taps: [] }] }, { at: 'stop', order_id: 'D11' })).toBe('notice');
    for (const open of ['stop', 'cash', 'paid', 'why'] as const) {
      expect(at(s, { at: open, order_id: 'D11' })).toBe(open);
      expect(at(s, { at: open, order_id: 'D12' })).toBe('list');
    }
  });

  it('[DP-4] the number: only for a mode of the stop that is not cash', () => {
    const s = state({ trips: [trip(stop('D11', { dues: [{ mode_id: 'C', label: 'Cash', kind: 'cash', due_minor: 1 }, { mode_id: 'JC', label: 'JazzCash', kind: 'wallet', due_minor: 1 }] }))] });
    expect(at(s, { at: 'number', order_id: 'D11', mode_id: 'JC' })).toBe('number');
    for (const mode_id of ['C', 'X']) expect(at(s, { at: 'number', order_id: 'D11', mode_id })).toBe('paid');
  });

  it('[DP-15] the rules come right after his sign-in, before a trip and a card; never without a session', () => {
    const s = state({ session: { staff_id: 'A', name: 'Owais', signed_in: true, rules_read: false }, trips: [trip(stop('D11'))], notices: [{ id: 1, kind: 'not_sent', taps: [] }] });
    expect(at(s)).toBe('rules');
    expect(at({ ...s, session: ended })).toBe('notice');
  });

  it('[GT-7, GT-8] the location is told once per phone, after the rules, and only while the branch has it on', () => {
    const s = (on: boolean, told: boolean) => state({ trips: [trip(stop('D11'))], tracking: { on, told, recording: false } });
    expect([at(s(false, false)), at(s(true, true)), at(s(true, false)), at({ ...s(true, false), session: ended })]).toEqual(['list', 'list', 'location', 'list']);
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
  it('[v0.11, R-01] every delivered stop at its cash price, whoever marked it; D16 too, which the counter marked Came back after he said cash; never "already paid", a paid, a settled or an open one', () => {
    const s = state({
      trips: [trip(
        stop('D11', { state: 'delivered_here', said: 'cash' }), stop('D12', { state: 'delivered', said: 'cash' }), stop('D13', { state: 'delivered', said: 'already_paid' }), stop('D15', { state: 'settled', said: 'cash' }), stop('D16', { state: 'came_back', said: 'cash' }),
        stop('D17', { state: 'delivered' }), stop('D18', { state: 'delivered', paid: true }), stop('D19'),
      )],
    });
    expect(toBring(s)).toMatchObject({ cash: 4 * 174_000, float: 50_000, bags: [] });
  });

  it('[v0.11, R-05] a bag only while the hub waits for it, or while his Came back is not sent', () => {
    const s = state({ trips: [trip(stop('D14', { state: 'came_back', bag: 'waiting' }), stop('D15', { state: 'came_back', bag: 'here' }), stop('D16', { state: 'came_back', bag: 'missing' }), stop('D17', { state: 'came_back' }), stop('D18', { state: 'came_back_here' }))] });
    expect(toBring(s).bags.map((b) => b.order_id)).toEqual(['D14', 'D18']);
  });

  it('[DP-14] wallet and card payments are "not cash"; "the counter is checking" once another stop of the trip is settled', () => {
    const jc = { paid_by: { label: 'JazzCash', kind: 'wallet', amount_minor: 158_000 } };
    const s = (d13: RiderStop['state']) =>
      state({ trips: [trip(stop('D11', { state: 'delivered', ...jc }), stop('D12', { state: 'delivered_here', ...jc }), stop('D13', { state: d13, said: 'cash' }), stop('D14', { state: 'settled', ...jc }))] });
    expect(notCash(s('settled')).map((x) => [x.stop.order_id, x.checking])).toEqual([['D11', true], ['D12', false]]);
    const none = state({ trips: [trip(stop('D11', { state: 'delivered', ...jc }), stop('D13', { state: 'delivered', said: 'cash' }))] });
    expect(notCash(none).map((x) => x.checking)).toEqual([false]);
    expect(toBring(none).cash).toBe(174_000);
  });
});

it('the Hub address, with or without its port', () => {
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
