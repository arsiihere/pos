import { describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { billingApi } from './api';
import { billingErrorKey } from './errors';

// ⚠️ 05 v1.0.41 DB-22 (lane D1): the client contract of DB-15 (money flags). ⚠️ 05 v1.0.50 S7: DB-6's SetServiceCharge is
// removed; the removal is RemoveServiceCharge (a manager request).

describe('[05 v1.0.41 DB-22] billing api — lane D1', () => {
  it('[05 v1.0.50 S7] removeServiceCharge sends RemoveServiceCharge { bill_ref, reason_code, note? }; a resend after a lost reply keeps its command_id; no SetServiceCharge / ApplyServiceCharge', async () => {
    const command = vi.fn(async () => ({ ok: false as const, error: { kind: 'network' as const } }));
    let n = 0;
    const api = billingApi({ query: vi.fn(), page: vi.fn(), command } as never, () => `CMD${(n += 1)}`);
    await api.removeServiceCharge({ bill_ref: { bill_id: 'B1' }, reason_code: 'service_complaint', note: 'cold' });
    await api.removeServiceCharge({ bill_ref: { bill_id: 'B1' }, reason_code: 'service_complaint', note: 'cold' });
    expect(command.mock.calls).toEqual([
      ['RemoveServiceCharge', { bill_ref: { bill_id: 'B1' }, reason_code: 'service_complaint', note: 'cold' }, { commandId: 'CMD1' }],
      ['RemoveServiceCharge', { bill_ref: { bill_id: 'B1' }, reason_code: 'service_complaint', note: 'cold' }, { commandId: 'CMD1' }],
    ]);
    expect('setServiceCharge' in api).toBe(false);
    expect('applyServiceCharge' in api).toBe(false);
  });

  it('[DB-15] moneyFlags reads /queries/money-flags, with business_date when given', async () => {
    const query = vi.fn(async () => ({ ok: true as const, data: [] }));
    const api = billingApi({ query, page: vi.fn(), command: vi.fn() } as never, () => 'CMD');
    await api.moneyFlags();
    await api.moneyFlags('2026-11-29');
    expect(query.mock.calls).toEqual([['/queries/money-flags'], ['/queries/money-flags?business_date=2026-11-29']]);
  });

  it('[DB-6] VALIDATION_FAILED { reason: not_dine_in } has its own text (en + Urdu draft); other VALIDATION_FAILED unchanged', () => {
    expect(billingErrorKey('VALIDATION_FAILED', { reason: 'not_dine_in' })).toBe('errors.VALIDATION_FAILED.not_dine_in');
    expect(en['errors.VALIDATION_FAILED.not_dine_in']).toBe('Service charge is only for dine-in bills.');
    expect(ur['errors.VALIDATION_FAILED.not_dine_in']).toBeDefined();
    expect(billingErrorKey('VALIDATION_FAILED', { issues: [] })).not.toBe('errors.VALIDATION_FAILED.not_dine_in');
  });
});
