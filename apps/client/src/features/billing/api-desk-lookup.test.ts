import { describe, expect, it, vi } from 'vitest';
import { billingApi, type BillingTransport } from './api';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';

// 05 v1.0.41 DB-22 (lane B): the contract layer of DB-11 (bills-today, open-bills q), DB-13 (pre-check labels) and
// DB-14 (bill-by-code): paths as the hub registers them, params URL-encoded, the page / query transports.
function transport(): BillingTransport & { query: ReturnType<typeof vi.fn>; page: ReturnType<typeof vi.fn> } {
  return {
    query: vi.fn(async () => ({ ok: true, data: {} })),
    page: vi.fn(async () => ({ ok: true, data: { data: { bills: [] }, next_cursor: null } })),
    command: vi.fn(async () => ({ ok: true, data: {} })),
  } as never;
}

describe('[05 v1.0.41 DB-22] desk lookup calls', () => {
  it('billsToday: GET /queries/bills-today on the page transport, only the set params, encoded', async () => {
    const t = transport();
    const api = billingApi(t);
    await api.billsToday();
    await api.billsToday({ q: '+92 300', state: 'paid', cursor: 'abc_-', limit: 20 });
    expect(t.page.mock.calls.map((c) => c[0])).toEqual(['/queries/bills-today', '/queries/bills-today?q=%2B92%20300&state=paid&cursor=abc_-&limit=20']);
  });

  it('billByCode: GET /queries/bill-by-code?code= (the scanner text as typed, encoded)', async () => {
    const t = transport();
    await billingApi(t).billByCode('POSB:K5F6G7H8K');
    expect(t.query).toHaveBeenCalledWith('/queries/bill-by-code?code=POSB%3AK5F6G7H8K');
  });

  it('openBills: floor_id and q are optional; the old call is unchanged', async () => {
    const t = transport();
    const api = billingApi(t);
    await api.openBills();
    await api.openBills('F1');
    await api.openBills(undefined, '4567');
    expect(t.query.mock.calls.map((c) => c[0])).toEqual(['/queries/open-bills', '/queries/open-bills?floor_id=F1', '/queries/open-bills?q=4567']);
  });

  it('the new strings are in en and ur; Urdu keeps the placeholders', () => {
    const keys = ['errors.BILL_CODE_NOT_FOUND', 'billing.precheck.void_pending', 'billing.precheck.weight_pending', 'billing.precheck.tax_unresolved', 'billing.precheck.mode_tax_not_set', 'billing.precheck.fiscal_not_ready', 'billing.phone_last4'] as const;
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
      expect(ur[k], k).toBeTruthy();
      expect((ur[k] ?? '').match(/\{\w+\}/g) ?? [], k).toEqual(en[k].match(/\{\w+\}/g) ?? []);
    }
  });
});
