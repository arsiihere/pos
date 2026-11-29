import { describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { billingApi } from './api';
import { BILLING_KEYS_05_41_A1, billingErrorKey, CARD_CODE_PATTERN, walletKey } from './errors';

// 05 v1.0.41 (owner 2026-11-29 DESK-BUILD) DB-22, lane A1: the contract calls of DB-1 / DB-4 / DB-5 and their strings.

const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });

function transport() {
  const query = vi.fn<(path: string) => Promise<{ ok: true; data: unknown }>>(() => ok({}));
  const page = vi.fn<(path: string) => Promise<{ ok: true; data: unknown }>>(() => ok({ data: {}, next_cursor: null }));
  const command = vi.fn<(type: string, payload: unknown, o?: { commandId?: string }) => Promise<{ ok: true; data: unknown }>>(() => ok({}));
  return { query, page, command, api: billingApi({ query, page, command } as never, () => 'CMD1') };
}

describe('[05 v1.0.41 DB-22] lane A1 contract calls', () => {
  it('paymentModes, cardSettlement → the queries; toVerify → a page of 50 with its filters and cursor', async () => {
    const t = transport();
    await t.api.paymentModes();
    await t.api.cardSettlement();
    await t.api.cardSettlement('2026-11-29');
    expect(t.query.mock.calls.map((c) => c[0])).toEqual(['/queries/payment-modes', '/queries/card-settlement', '/queries/card-settlement?business_date=2026-11-29']);
    await t.api.toVerify();
    await t.api.toVerify({ business_date: '2026-11-29', state: 'flagged', cursor: 'abc' });
    expect(t.page.mock.calls.map((c) => c[0])).toEqual(['/queries/to-verify?limit=50', '/queries/to-verify?limit=50&business_date=2026-11-29&state=flagged&cursor=abc']);
  });

  it('VerifyPayment, RecordCardSettlement and AddPayment with card_machine_id are commands; a note edit keeps the command id', async () => {
    const t = transport();
    await t.api.verifyPayment({ payment_id: 'P1', outcome: 'flagged', note: 'not seen' });
    await t.api.recordCardSettlement({ machine_id: 'hbl', machine_total_minor: 149_000 });
    await t.api.addPayment({ bill_ref: { bill_id: 'B1' }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: 1_000, expected_due_minor: 1_000, reference: '48K291', card_machine_id: 'hbl' });
    expect(t.command.mock.calls.map((c) => c[0])).toEqual(['VerifyPayment', 'RecordCardSettlement', 'AddPayment']);
    expect(t.command.mock.calls[2]![1]).toMatchObject({ card_machine_id: 'hbl' });
  });
});

describe('[05 v1.0.41 DB-3, DB-4, DB-5] lane A1 refusal texts', () => {
  it('the card code rule, an owner pattern, the verify refusals and the card machine', () => {
    expect(billingErrorKey('PAYMENT_REFERENCE_INVALID', { pattern: CARD_CODE_PATTERN })).toBe('errors.PAYMENT_REFERENCE_INVALID_card');
    expect(billingErrorKey('PAYMENT_REFERENCE_INVALID', { pattern: '^\\d{4}$' })).toBe('errors.PAYMENT_REFERENCE_INVALID');
    expect(billingErrorKey('PAYMENT_NOT_VERIFIABLE', { reason: 'removed' })).toBe('errors.PAYMENT_NOT_VERIFIABLE.removed');
    expect(billingErrorKey('PAYMENT_NOT_VERIFIABLE', { reason: 'not_to_verify' })).toBe('errors.PAYMENT_NOT_VERIFIABLE.not_to_verify');
    expect(billingErrorKey('PERMISSION_DENIED', { permission: 'close-shift-for-others', reason: 'own_payment' })).toBe('errors.PERMISSION_DENIED.own_payment');
    expect(billingErrorKey('VALIDATION_FAILED', { field: 'card_machine_id', issues: [] })).toBe('billing.pay.card_machine_pick');
    expect(billingErrorKey('CONFIG_REFERENCE_INVALID', { field: 'card_machine_id' })).toBe('billing.pay.card_machine_unknown');
    expect(en[walletKey('bank_raast')]).toBe('Bank / Raast');
  });

  it('[DB-28] the card-settlement day-close blocker (count / one) and the difference note', () => {
    expect(billingErrorKey('DAY_CLOSE_BLOCKED', { reason: 'card_settlement_missing', machine_ids: ['hbl', 'mcb'], count: 2 })).toBe('errors.DAY_CLOSE_BLOCKED.card_settlement_missing');
    expect(billingErrorKey('DAY_CLOSE_BLOCKED', { reason: 'card_settlement_missing', machine_ids: ['hbl'], count: 1 })).toBe('errors.DAY_CLOSE_BLOCKED.card_settlement_missing_one');
    expect(billingErrorKey('VALIDATION_FAILED', { field: 'note', issues: [] })).toBe('billing.card_settlement.note_required');
    expect(en['billing.report.credit_reason.payment_not_received']).toBe('Payment not received');
  });

  it('every lane A1 key is in en and ur (draft), with the same placeholders; plain words', () => {
    const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
    for (const key of BILLING_KEYS_05_41_A1) {
      const e = (en as Record<string, string>)[key];
      const u = (ur as Record<string, string | undefined>)[key];
      expect(e, key).toBeTruthy();
      expect(u, key).toBeTruthy();
      expect(holes(u!), key).toBe(holes(e!));
      expect(e!.toLowerCase(), key).not.toContain('variance');
    }
  });
});
