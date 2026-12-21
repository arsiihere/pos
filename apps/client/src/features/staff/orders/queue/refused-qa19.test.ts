import { describe, expect, it, vi } from 'vitest';
import type { QueueEntry } from '../contracts';
import { paidRefusals, refusedRounds, roundCard, roundLines, startNewBill } from './QueuedPaidNotice';

// ⚠️ 02b QA19-33 (MAJOR): a round queued offline on an open bill, the bill paid on a counter meanwhile — the hub refuses
// the replay with 409 TABLE_NEEDS_CLEANING (the whole bill paid closes the seating), not BILL_NOT_OPEN; the round lay
// in the queue log with no card. A refused round is never dropped: a card, "1 order not sent" on the tile, Held.
const entry = (log_reason: string, extra: Partial<QueueEntry> = {}): QueueEntry =>
  ({
    entry_id: 'e',
    command_type: 'SubmitOrder',
    payload: { order_id: 'o', order_type: 'dine_in', table_id: 'T9', seating_id: 'S9', bill_order_id: 'r1', lines: [{ order_item_id: 'a', item_id: 'kheer', quantity: 1 }] },
    queued_at: 1,
    staff_id: 's',
    device_id: 'd',
    table_id: 'T9',
    seating_id: 'S9',
    label: 'T9',
    state: 'log',
    log_reason,
    ...extra,
  }) as never;

describe('[02b QA19-33] a refused queued round is never dropped', () => {
  it('a paid bill (TABLE_NEEDS_CLEANING on the replay) is a paid refusal, as BILL_NOT_OPEN is', () => {
    expect(paidRefusals([entry('TABLE_NEEDS_CLEANING'), entry('BILL_NOT_OPEN', { entry_id: 'f' })]).map((e) => e.entry_id)).toEqual(['e', 'f']);
  });
  it('a dine-in round refused because the seating changed (the table freed meanwhile) is a refused round too', () => {
    expect(refusedRounds([entry('TABLE_SEATING_CHANGED'), entry('ITEM_UNAVAILABLE', { entry_id: 'x' })]).map((e) => e.entry_id)).toEqual(['e']);
  });
  it('its lines read "1 × Kheer" (the menu names)', () => {
    expect(roundLines(entry('TABLE_NEEDS_CLEANING'), { items: [{ item_id: 'kheer', name: 'Kheer' }] })).toBe('1 × Kheer');
  });
  it('the card follows the table now: its seating still there → Start a new bill on T9; the table free → Seat T9 again', () => {
    const tile = (state: string, seating_id: string | null) => ({ table_id: 'T9', name: 'T9', state, seating_id }) as never;
    expect(roundCard(entry('TABLE_NEEDS_CLEANING'), tile('NEEDS_CLEANING', 'S9'))).toBe('paid');
    expect(roundCard(entry('TABLE_NEEDS_CLEANING'), tile('FREE', null))).toBe('free');
    expect(roundCard(entry('TABLE_SEATING_CHANGED'), tile('FREE', null))).toBe('free');
    // another party sat down meanwhile: no card (the round stays in Held and the queue log)
    expect(roundCard(entry('TABLE_SEATING_CHANGED'), tile('SEATED', 'S10'))).toBe(null);
  });
});

// ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): "Start a new bill on T9" that the hub refused
// (or that needs the hub, or threw) says why and keeps the card — the answer was dropped and the round discarded
describe('[R3-22 (2)] Start a new bill that failed says why and keeps the round', () => {
  const run = async (answer: () => Promise<unknown>) => {
    const toasts: Array<{ text: string; tone?: string }> = [];
    const enqueue = vi.fn(answer);
    const discard = vi.fn(async () => {});
    const config = { items: [], deals: [] } as never;
    await startNewBill({ enqueue: enqueue as never, toasts: { show: (x: { text: string; tone?: string }) => void toasts.push(x) }, config, utcOffsetMs: 0 }, discard, entry('BILL_NOT_OPEN'));
    return { toasts, enqueue, discard };
  };
  it('refused → the reason, the round stays in the log', async () => {
    const r = await run(async () => ({ status: 'refused', error: { kind: 'api', status: 409, code: 'TABLE_NEEDS_CLEANING', details: {} } }));
    expect(r.enqueue).toHaveBeenCalledWith('SubmitOrder', expect.not.objectContaining({ bill_order_id: expect.anything() }), expect.objectContaining({ table_id: 'T9', seating_id: 'S9' }));
    expect(r.discard).not.toHaveBeenCalled();
    expect(r.toasts).toHaveLength(1);
    expect(r.toasts[0]!.tone).toBe('warn');
  });
  it('needs the hub → sign in again; threw → try again; the round stays', async () => {
    const a = await run(async () => ({ status: 'needs_hub' }));
    expect(a.discard).not.toHaveBeenCalled();
    expect(a.toasts).toEqual([{ text: 'Not sent — sign in again, then send', tone: 'warn' }]);
    const b = await run(async () => {
      throw new Error('store');
    });
    expect(b.discard).not.toHaveBeenCalled();
    expect(b.toasts).toEqual([{ text: 'Not sent — try again', tone: 'warn' }]);
  });
  it('sent or queued → the round leaves the log (as before), no toast', async () => {
    for (const answer of [{ status: 'sent', result: undefined }, { status: 'queued', entry_id: 'Q2' }]) {
      const r = await run(async () => answer);
      expect(r.discard).toHaveBeenCalledWith('e');
      expect(r.toasts).toEqual([]);
    }
  });
});
