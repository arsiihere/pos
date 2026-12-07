import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveMessage } from '../staff/shell/live';
import { followKitchen, KITCHEN_CHECK_MS, type KitchenState } from './follow';

// ⚠️ 05 v1.0.68 QA11-2 (R11-2; 03c v1.0.23 PQ11-1): the counter's Send toast ends in a final state for the token's
// kitchen ticket — "Not printed · <printer>" by the KDS card's rule, then "Printed"; no toast just disappears.

function shell() {
  const subs = new Set<(m: LiveMessage) => void>();
  const shown: Array<{ text: string; tone: string }> = [];
  return {
    shown,
    send: (m: LiveMessage) => subs.forEach((fn) => fn(m)),
    s: {
      live: { subscribe: (fn: (m: LiveMessage) => void) => (subs.add(fn), () => void subs.delete(fn)) },
      toasts: { show: (x: { text: string; tone: 'ok' | 'warn' }) => void shown.push({ text: x.text, tone: x.tone }) },
    },
  };
}

describe('[05 v1.0.68 QA11-2 (R11-2)] followKitchen', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('the fire of its line on a failing printer → "Token 11 · Not printed · Kitchen printer"; the ack → "Token 11 · Printed", then stops', async () => {
    const h = shell();
    let state: KitchenState = { lines: [{ fired: false, not_printed_on: null }] };
    const read = vi.fn(async () => state);
    followKitchen(h.s, 'O1', 'Token 11', read, { lineIds: ['L1'] });
    await vi.advanceTimersByTimeAsync(KITCHEN_CHECK_MS);
    expect(h.shown).toEqual([]); // not fired yet: nothing to say
    // the fire: the ticket waits on the kitchen printer (never tried: no print_job frame names it)
    state = { lines: [{ fired: true, not_printed_on: 'Kitchen printer' }] };
    h.send({ kind: 'event', seq: 1, event: { event_id: 'E1', event_type: 'FireDispatched', schema_version: 1, payload: { order_item_ids: ['L9'] } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.shown).toEqual([]); // another order's fire: no read
    h.send({ kind: 'event', seq: 2, event: { event_id: 'E2', event_type: 'FireDispatched', schema_version: 1, payload: { order_item_ids: ['L1'] } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.shown).toEqual([{ text: 'Token 11 · Not printed · Kitchen printer', tone: 'warn' }]);
    // the printer is back: the ticket's ack frame
    state = { lines: [{ fired: true, not_printed_on: null }] };
    h.send({ kind: 'print_job', job_id: 'J1', state: 'printed', printer_name: 'Kitchen printer', order_id: 'O1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.shown.at(-1)).toEqual({ text: 'Token 11 · Printed', tone: 'ok' });
    const reads = read.mock.calls.length;
    h.send({ kind: 'print_job', job_id: 'J1', state: 'printed', printer_name: 'Kitchen printer', order_id: 'O1' });
    await vi.advanceTimersByTimeAsync(KITCHEN_CHECK_MS);
    expect(read.mock.calls.length).toBe(reads); // stopped
  });

  it('a failed or shapeless read says nothing and throws nothing', async () => {
    const h = shell();
    const read = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue(undefined as never);
    followKitchen(h.s, 'O1', 'Token 11', read, { lineIds: ['L1'] });
    h.send({ kind: 'print_job', job_id: 'J1', state: 'printed', printer_name: 'Kitchen printer', order_id: 'O1' });
    await vi.advanceTimersByTimeAsync(KITCHEN_CHECK_MS * 2);
    expect(read).toHaveBeenCalled();
    expect(h.shown).toEqual([]);
  });
});
