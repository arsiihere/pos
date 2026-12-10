import { describe, expect, it } from 'vitest';
import type { QueueEntry } from '../contracts';
import { paidRefusals, refusedRounds, roundCard, roundLines } from './QueuedPaidNotice';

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
