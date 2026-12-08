import { describe, expect, it } from 'vitest';
import type { QueueEntry } from '../contracts';
import { paidRefusals } from './QueuedPaidNotice';

// ⚠️ 02b v1.0.40 S6b-6 (DESK QA6 R6-2): a queued round the hub refused because its bill was paid is kept and shown —
// the notice lists exactly the queue log's SubmitOrder entries refused BILL_NOT_OPEN (never a sent, queued or other one)

const entry = (o: Partial<QueueEntry>): QueueEntry => ({ entry_id: 'E', command_type: 'SubmitOrder', payload: {}, queued_at: 1, staff_id: 'S_OWAIS', device_id: 'D', label: 'T4 + T5 · round 2', state: 'log', ...o });

describe('[02b v1.0.40 S6b-6 R6-2] a refused queued round is never dropped silently', () => {
  it('the log\'s SubmitOrder refused BILL_NOT_OPEN — and nothing else', () => {
    const list = [
      entry({ entry_id: 'paid', log_reason: 'BILL_NOT_OPEN' }),
      entry({ entry_id: 'queued', state: 'queued' }),
      entry({ entry_id: 'other', log_reason: 'ITEM_UNAVAILABLE' }),
      entry({ entry_id: 'ask', command_type: 'RequestBill', log_reason: 'BILL_NOT_OPEN' }),
    ];
    expect(paidRefusals(list).map((e) => e.entry_id)).toEqual(['paid']);
  });
});
