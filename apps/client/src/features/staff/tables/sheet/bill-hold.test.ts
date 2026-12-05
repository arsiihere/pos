import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILL_HOLD_MS, createBillHold, type BillHold } from './bill-hold';

// 02a v1.1.15 §3.13 DN-19c (owner 2026-12-05, D7 Option 1): Ask for bill is held on the tablet for 5 s; RequestBill goes
// out when the 5 s end, AT ONCE when the page is hidden, the sheet closes or the app navigates away; only Undo drops it.
// Tests #101, #102, #107 – #109.

let hold: BillHold;
let sent: string[];
const send = (id: string) => () => void sent.push(id);

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  window.location.hash = '#/tables/T5';
  hold = createBillHold();
});
afterEach(() => {
  hold.dispose();
  vi.useRealTimers();
});

describe('[02a #101 – #109] [02a v1.1.15 DN-19c] the 5 s ask hold', () => {
  it('[#101] a tap sends nothing; after 5 s RequestBill is sent once', () => {
    expect(hold.start('S1', send('S1'))).toBe(true);
    expect(sent).toEqual([]);
    expect(hold.pending('S1')).toBe(true);
    vi.advanceTimersByTime(BILL_HOLD_MS - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual(['S1']);
    expect(hold.pending('S1')).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(sent).toEqual(['S1']);
  });

  it('[#102] Undo within 5 s → nothing sent, ever; Undo after the 5 s does nothing', () => {
    hold.start('S1', send('S1'));
    vi.advanceTimersByTime(4_000);
    expect(hold.undo('S1')).toBe(true);
    vi.advanceTimersByTime(60_000);
    hold.flush();
    expect(sent).toEqual([]);
    hold.start('S2', send('S2'));
    vi.advanceTimersByTime(BILL_HOLD_MS);
    expect(hold.undo('S2')).toBe(false);
    expect(sent).toEqual(['S2']);
  });

  it('[#107] page hidden (visibilitychange → hidden) inside the 5 s → sent at once, once', () => {
    hold.start('S1', send('S1'));
    vi.advanceTimersByTime(1_000);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    expect(sent).toEqual(['S1']);
    vi.advanceTimersByTime(10_000);
    expect(sent).toEqual(['S1']);
  });

  it('[#107] pagehide inside the 5 s → sent at once, once', () => {
    hold.start('S1', send('S1'));
    window.dispatchEvent(new Event('pagehide'));
    expect(sent).toEqual(['S1']);
    vi.advanceTimersByTime(10_000);
    expect(sent).toEqual(['S1']);
  });

  it('[#108] the sheet closes (flush) inside the 5 s → sent at once, once', () => {
    hold.start('S1', send('S1'));
    hold.start('S2', send('S2'));
    hold.flush();
    expect(sent).toEqual(['S1', 'S2']);
    vi.advanceTimersByTime(10_000);
    expect(sent).toEqual(['S1', 'S2']);
  });

  it('[#108] the app navigates to another route inside the 5 s → sent at once; a focus change on the same route is not a navigation', () => {
    hold.start('S1', send('S1'));
    window.location.hash = '#/tables/T5?focus=line:L1';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(sent).toEqual([]);
    window.location.hash = '#/orders/new';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(sent).toEqual(['S1']);
    vi.advanceTimersByTime(10_000);
    expect(sent).toEqual(['S1']);
  });

  it('[#109] a double tap inside the 5 s → one ask', () => {
    expect(hold.start('S1', send('S1'))).toBe(true);
    expect(hold.start('S1', send('S1'))).toBe(false);
    vi.advanceTimersByTime(BILL_HOLD_MS);
    expect(sent).toEqual(['S1']);
  });

  it('subscribers hear start, send and undo (the sheet repaints its Bill slot)', () => {
    const heard = vi.fn();
    const off = hold.subscribe(heard);
    hold.start('S1', send('S1'));
    hold.undo('S1');
    hold.start('S1', send('S1'));
    vi.advanceTimersByTime(BILL_HOLD_MS);
    expect(heard).toHaveBeenCalledTimes(4);
    off();
  });

  it('a send that throws is not retried by the hold (the queue owns retries) and does not stop the others', () => {
    hold.start('S1', () => {
      throw new Error('boom');
    });
    hold.start('S2', send('S2'));
    expect(() => hold.flush()).not.toThrow();
    expect(sent).toEqual(['S2']);
  });
});
