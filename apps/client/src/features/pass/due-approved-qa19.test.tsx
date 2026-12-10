import { describe, expect, it, vi } from 'vitest';
import { createLiveBus } from '../staff/shell/live';
import { createUnpaidRequests } from '../staff/orders/unpaid/requests';
import { dueText } from './PassScreen';

// ⚠️ 03b v1.0.34 KQ19-19 (QA19-19): Imran approved Token 3's unpaid hand-over at 5:03; the Pass card still said only
// "Due Rs 2,923 — customer pays at counter". An approved Due reads "Due Rs 2,923 · approved by Imran".

const names = { name: (id: string | null) => (id === 'S_IMRAN' ? 'Imran' : null) };

describe('[03b v1.0.34 KQ19-19] the Pass shows who approved an unpaid hand-over', () => {
  it('the approval frame names the approver; it goes with the approval', () => {
    const live = createLiveBus();
    const store = createUnpaidRequests({ live, api: { command: vi.fn() as never, query: vi.fn(async () => ({ ok: true, data: { requests: [] } })) as never } });
    expect(store.approvedBy('O3')).toBeUndefined();
    live.frame({ type: 'event', seq: 1, event: { event_id: 'E1', event_type: 'UnpaidHandoverApproved', schema_version: 1, payload: { order_id: 'O3', alert_id: 'AL1', approved_by_staff_id: 'S_IMRAN', due_minor: 292_300 } } } as never);
    expect(store.approvedBy('O3')).toBe('S_IMRAN');
    live.frame({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'OrdersBilled', schema_version: 1, payload: { order_ids: ['O3'] } } } as never);
    expect(store.approvedBy('O3')).toBeUndefined();
  });

  it('"Due Rs 2,923 · approved by Imran"; "· approved" when the name is not known; unapproved as before', () => {
    expect(dueText(292_300, true, 'S_IMRAN', names)).toBe('Due Rs 2,923 · approved by Imran');
    expect(dueText(292_300, true, undefined, names)).toBe('Due Rs 2,923 · approved');
    expect(dueText(292_300, false, 'S_IMRAN', names)).toBe('Due Rs 2,923 — customer pays at counter');
  });
});
