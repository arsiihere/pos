// 14 v0.3 P-33: which entries stand in "Debt lowered, no cash from the drawer"
import { describe, expect, it } from 'vitest';
import { loweredOf, type LoweredLine } from './lowered.js';

const line = (kind: LoweredLine['kind'], debt_minor: number, over: Partial<LoweredLine> = {}): LoweredLine => ({
  line_id: '1:0', kind, debt_minor, date: '2026-12-20', entry_id: 'E', undoes_entry_id: null, bill_id: null, bill_date: null, settle: null, amount_minor: null, picks: [],
  source: null, reason: null, undoes_kind: null, corrects_entry_id: null, drawer: false, ...over,
});

describe('[14 P-33] debt lowered without cash from the drawer', () => {
  it.each([
    ['owner paid', line('paid', -100_000, { source: 'owner' }), 'owner_paid', 100_000],
    ['bank', line('paid', -50_000, { source: 'bank' }), 'bank_paid', 50_000],
    ['put right after its shift', line('paid', -9_000, { source: 'counter', corrects_entry_id: 'X' }), 'put_right', 9_000],
    ['goods sent back', line('reduced', -1_000, { reason: 'sent_back' }), 'sent_back', 1_000],
    ['price let off', line('reduced', -500, { reason: 'let_off' }), 'let_off', 500],
    ['bill undone', line('undone', -2_200, { undoes_kind: 'bill' }), 'bill_undone', 2_200],
    ['delivery undone', line('undone', -700, { undoes_kind: 'delivery' }), 'delivery_undone', 700],
    ['amount lowered', line('amount_changed', -300, { amount_minor: 700 }), 'amount_lowered', 300],
    ['amount taken away', line('amount_changed', -700), 'amount_taken', 700],
    ['given to another supplier', line('moved_out', -700, { amount_minor: 700 }), 'moved', 700],
    ['marked already paid', line('delivery', 0, { settle: 'petty_cash', amount_minor: 2_600 }), 'already_paid', 2_600],
    ['money back undone after its shift', line('undone', -400, { undoes_kind: 'money_back', source: 'counter' }), 'back_undone', 400],
    ['money back to the owner', line('money_back', 5_000, { source: 'owner' }), 'back_to_owner', 5_000],
    ['joined to petty cash (15 O-37)', line('petty', -4_000, { settle: 'later', amount_minor: 6_000 }), 'joined', 4_000],
  ])('%s', (_, l, what, amount_minor) => expect(loweredOf(l)).toEqual({ what, amount_minor }));

  it.each([
    ['paid from the counter', line('paid', -500, { source: 'counter' })],
    ['a counter payment undone', line('undone', 500, { undoes_kind: 'paid' })],
    ['money back into the counter', line('money_back', 500, { source: 'counter' })],
    ['money back undone, out of the open drawer', line('undone', -400, { undoes_kind: 'money_back', source: 'counter', drawer: true })],
    ['a delivery that is owed', line('delivery', 700, { settle: 'later', amount_minor: 700 })],
    ['already paid, amount to follow', line('delivery', 0, { settle: 'petty_cash' })],
    ['an amount that went up', line('amount_changed', 300, { amount_minor: 1_000 })],
    ['joined to a delivery that is already paid', line('petty', 0, { settle: 'petty_cash', amount_minor: 2_600 })],
    ['a join undone', line('undone', 4_000, { undoes_kind: 'petty' })],
  ])('not in it: %s', (_, l) => expect(loweredOf(l)).toBeNull());
});
