// ⚠️ 05 v1.0.103 FB-13 (1), test FB-t11 (client): which pending answer is the Final bill request.
import { describe, expect, it } from 'vitest';
import type { FinalChoiceView } from './contracts';
import { asksFinalPermit } from './final-choice';
import { pendingOf, permitStateIn, waitFinalPermit, type PermitState } from './final-permit';

const fc = (o: Partial<FinalChoiceView> = {}): FinalChoiceView => ({
  available: true,
  authority: 'PRA',
  by_order_type: { dine_in: true, takeaway: true, parking: true, delivery: true },
  override: 'requires_approval',
  no_code_mode_ids: [],
  ...o,
});

describe('[05 v1.0.103 FB-t11] asksFinalPermit', () => {
  it('Final bill over a PRA default by an ask-a-manager person with no permit → the Final bill request', () => {
    expect(asksFinalPermit(fc(), 'delivery', { fiscalize: false }, false)).toBe(true);
  });
  it('not when a permit is already held, the grant is allowed, the default is already Final bill, PRA was sent, or not available', () => {
    expect(asksFinalPermit(fc(), 'delivery', { fiscalize: false }, true)).toBe(false);
    expect(asksFinalPermit(fc({ override: 'allowed' }), 'delivery', { fiscalize: false }, false)).toBe(false);
    expect(asksFinalPermit(fc({ by_order_type: { dine_in: true, takeaway: true, parking: true, delivery: false } }), 'delivery', { fiscalize: false }, false)).toBe(false);
    expect(asksFinalPermit(fc(), 'delivery', { fiscalize: true }, false)).toBe(false);
    expect(asksFinalPermit(fc({ available: false }), 'delivery', { fiscalize: false }, false)).toBe(false);
    expect(asksFinalPermit(null, 'delivery', { fiscalize: false }, false)).toBe(false);
  });
});


describe('[05 v1.0.103 FB-t11] waitFinalPermit', () => {
  it('waits while pending; approved or answered-and-gone → approved; a no → refused; the screen gone → stopped', async () => {
    const states: PermitState[] = ['pending', 'pending', 'approved'];
    let reads = 0;
    expect(await waitFinalPermit({ alert_id: 'A1', readState: async () => (reads++, states.shift()!), alive: () => true, sleep: async () => {} })).toBe('approved');
    expect(reads).toBe(3);
    expect(await waitFinalPermit({ alert_id: 'A1', readState: async () => 'gone', alive: () => true, sleep: async () => {} })).toBe('approved');
    expect(await waitFinalPermit({ alert_id: 'A1', readState: async () => 'rejected', alive: () => true, sleep: async () => {} })).toBe('refused');
    expect(await waitFinalPermit({ alert_id: 'A1', readState: async () => 'pending', alive: () => false })).toBe('stopped');
  });
  it('permitStateIn / pendingOf read the hub answers', () => {
    expect(permitStateIn([{ alert_id: 'A1', state: 'pending' }], 'A1')).toBe('pending');
    expect(permitStateIn([{ alert_id: 'A1', state: 'rejected' }], 'A1')).toBe('rejected');
    expect(permitStateIn([{ alert_id: 'A2', state: 'pending' }], 'A1')).toBe('gone');
    expect(pendingOf({ bill_id: 'B', pending: { alert_id: 'A9' } })).toBe('A9');
    expect(pendingOf({ invoice_id: 'I1' })).toBeNull();
  });
});
