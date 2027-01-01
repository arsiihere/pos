import { describe, expect, it } from 'vitest';
import { fill } from '../../i18n/en';
import { t } from '../../i18n';
import { billingErrorKey, refusalName } from './errors';

// 05 §8 "Errors" / §9: a billing refusal shows its errors.<code> text, picked by the reason / state the details carry.

describe('[05 §8 Errors; §9] billingErrorKey (task 43a)', () => {
  it('a plain §9 code reads errors.<code>', () => {
    expect(billingErrorKey('BILL_NOT_FOUND', { bill_id: 'b1' })).toBe('errors.BILL_NOT_FOUND');
    expect(billingErrorKey('LINE_IN_CLOSED_SPLIT', { order_item_id: 'i', bill_id: 'b', split_no: 1 })).toBe('errors.LINE_IN_CLOSED_SPLIT');
    expect(billingErrorKey('SERVICE_CHARGE_NOT_APPLIED', { bill_id: 'b1' })).toBe('errors.SERVICE_CHARGE_NOT_APPLIED');
  });

  it('[05 v1.0.105 PC-5] BILL_NOT_OPEN with state money_given_back says why the payment stays, not "already closed"', () => {
    expect(billingErrorKey('BILL_NOT_OPEN', { bill_id: 'b', state: 'money_given_back' })).toBe('billing.desk.rm.locked');
  });

  it('BILL_NOT_OPEN with state cancelled reads the cancelled text; any other state the closed one', () => {
    expect(billingErrorKey('BILL_NOT_OPEN', { bill_id: null, state: 'cancelled' })).toBe('errors.BILL_NOT_OPEN_cancelled');
    expect(billingErrorKey('BILL_NOT_OPEN', { bill_id: 'b', state: 'closed' })).toBe('errors.BILL_NOT_OPEN');
    expect(billingErrorKey('BILL_NOT_OPEN', { bill_id: 'b', state: 'absorbed' })).toBe('errors.BILL_NOT_OPEN');
  });

  it('[05 v1.0.40 DG-6, 02b v1.0.35 DO-2] SHIFT_NOT_OPEN drawer_of_other names the drawer\'s person; no_shift asks to open a shift', () => {
    const d = { reason: 'drawer_of_other', staff_name: 'Usman' };
    expect(billingErrorKey('SHIFT_NOT_OPEN', d)).toBe('errors.SHIFT_NOT_OPEN.drawer_of_other');
    expect(fill(t(billingErrorKey('SHIFT_NOT_OPEN', d)), { name: refusalName(d) })).toBe("This drawer is Usman's — take cash on your own drawer, or ask for a handover");
    expect(refusalName({ reason: 'drawer_of_other', staff_name: null })).toBe('someone');
    expect(t(billingErrorKey('SHIFT_NOT_OPEN', { reason: 'no_shift' }))).toBe('Open your shift to take money');
  });

  it('SHIFT_NOT_OPEN, BILL_SPLIT_INVALID and PERMISSION_DENIED read their reason text', () => {
    expect(billingErrorKey('SHIFT_NOT_OPEN', { reason: 'no_drawer_shift' })).toBe('errors.SHIFT_NOT_OPEN.no_drawer_shift');
    expect(billingErrorKey('SHIFT_NOT_OPEN', { reason: 'payment_shift_closed' })).toBe('errors.SHIFT_NOT_OPEN.payment_shift_closed');
    expect(billingErrorKey('DELIVERY_STATE_CHANGED', { state: 'settled', reason: 'cash_given_back' })).toBe('errors.DELIVERY_STATE_CHANGED.cash_given_back'); // 12r v0.10 §3.7a
    expect(billingErrorKey('DELIVERY_STATE_CHANGED', { state: 'out' })).toBe('errors.DELIVERY_STATE_CHANGED');
    expect(billingErrorKey('BILL_SPLIT_INVALID', { reason: 'deal_whole', order_item_id: 'i' })).toBe('errors.BILL_SPLIT_INVALID.deal_whole');
    expect(billingErrorKey('PERMISSION_DENIED', { reason: 'not_own_payment' })).toBe('errors.PERMISSION_DENIED.not_own_payment');
    expect(billingErrorKey('PERMISSION_DENIED', { reason: 'outside_scope' })).toBe('errors.PERMISSION_DENIED.outside_scope');
  });

  // ⚠️ 12r QA R-12: cash, a discount, a comp taken off: wherever the bill is frozen because nobody said where the bag is
  it('[12r R-12] DELIVERY_BILL_FROZEN of a Came back asks for the bag; of one that is out, not', () => {
    expect(billingErrorKey('DELIVERY_BILL_FROZEN', { order_id: 'O', state: 'came_back' })).toBe('errors.bag_not_checked');
    expect(billingErrorKey('DELIVERY_BILL_FROZEN', { order_id: 'O', state: 'out' })).toBe('errors.DELIVERY_BILL_FROZEN');
  });

  it('an unknown reason never shows a raw key: the generic text', () => {
    expect(billingErrorKey('SHIFT_NOT_OPEN', { reason: 'something_new' })).toBe('errors.UNKNOWN');
    expect(billingErrorKey('BILL_SPLIT_INVALID', {})).toBe('errors.UNKNOWN');
    expect(billingErrorKey('NOT_A_CODE', {})).toBe('errors.UNKNOWN');
  });

  it('PAYMENT_EXCEEDS_BALANCE at balance 0: nothing left (in) / nothing to give back (out); above 0 the cap text', () => {
    expect(billingErrorKey('PAYMENT_EXCEEDS_BALANCE', { balance_minor: 0 }, { direction: 'in' })).toBe('errors.PAYMENT_EXCEEDS_BALANCE_zero_in');
    expect(billingErrorKey('PAYMENT_EXCEEDS_BALANCE', { balance_minor: 0 }, { direction: 'out' })).toBe('errors.PAYMENT_EXCEEDS_BALANCE_zero_out');
    expect(billingErrorKey('PAYMENT_EXCEEDS_BALANCE', { balance_minor: 500 }, { direction: 'in' })).toBe('errors.PAYMENT_EXCEEDS_BALANCE');
    expect(billingErrorKey('PAYMENT_EXCEEDS_BALANCE', { balance_minor: 0 })).toBe('errors.PAYMENT_EXCEEDS_BALANCE');
  });

  it('BILL_HAS_PAYMENTS: with split_nos the split text, without (merge / seating split) the tables text', () => {
    expect(billingErrorKey('BILL_HAS_PAYMENTS', { bill_id: 'b', split_nos: [2] })).toBe('errors.BILL_HAS_PAYMENTS');
    expect(billingErrorKey('BILL_HAS_PAYMENTS', { bill_id: 'b' })).toBe('errors.BILL_HAS_PAYMENTS_tables');
  });

  it('reused codes with an existing text keep it (§9 "Reused")', () => {
    expect(billingErrorKey('PRINTER_NOT_FOUND', { printer_id: 'p' })).toBe('errors.PRINTER_NOT_FOUND');
    expect(billingErrorKey('VALIDATION_FAILED', {})).toBe('errors.VALIDATION_FAILED');
  });
});
