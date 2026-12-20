import { RETURN_REASONS } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { reasonText } from '../alerts/labels';
import { billingApi, type BillingTransport } from './api';
import { BILLING_KEYS_05_41_D2, billingErrorKey, RETURN_REASON_CODES, returnableUnits, returnReasonKey } from './errors';

// ⚠️ 05 v1.0.41 DB-12, DB-22 (lane D2): the return / refund contract layer — the two commands on the staff transport,
// the refusal texts, the reason labels; every key in en and an Urdu draft (docs/plans/05-urdu-todo.md).

const EN = en as Record<string, string>;
const UR = ur as Record<string, string | undefined>;
const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();

function fakeTransport(): { transport: BillingTransport; sent: Array<{ type: string; payload: unknown; commandId: string | undefined }> } {
  const sent: Array<{ type: string; payload: unknown; commandId: string | undefined }> = [];
  const transport: BillingTransport = {
    query: () => Promise.reject(new Error('no query')),
    page: () => Promise.reject(new Error('no page')),
    command: <T>(type: string, payload: unknown, opts?: { commandId?: string }) => {
      sent.push({ type, payload, commandId: opts?.commandId });
      return Promise.resolve({ ok: false, error: { kind: 'network' } } as never as T);
    },
  };
  return { transport, sent };
}

describe('[05 v1.0.41 DB-12, DB-22] return / refund contract layer', () => {
  it('ReturnFromInvoice and RecordReturnRefund go out as hub commands; a resend after a lost reply keeps its command id; ⚠️ 05 v1.0.50 S8: a refund is { return_id } only', async () => {
    const { transport, sent } = fakeTransport();
    let n = 0;
    const api = billingApi(transport, () => `CMD${(n += 1)}`);
    await api.returnFromInvoice({ invoice_id: 'I1', lines: [{ order_item_id: 'L1', units: 1 }], reason_code: 'cold' });
    await api.returnFromInvoice({ invoice_id: 'I1', lines: [{ order_item_id: 'L1', units: 1 }], reason_code: 'cold' });
    await api.recordReturnRefund({ return_id: 'R1' });
    await api.recordReturnRefund({ return_id: 'R1' });
    expect(sent.map((s) => [s.type, s.commandId])).toEqual([
      ['ReturnFromInvoice', 'CMD1'],
      ['ReturnFromInvoice', 'CMD1'],
      ['RecordReturnRefund', 'CMD2'],
      ['RecordReturnRefund', 'CMD2'],
    ]);
    expect(sent[0]!.payload).toEqual({ invoice_id: 'I1', lines: [{ order_item_id: 'L1', units: 1 }], reason_code: 'cold' });
  });

  it('refusals read their texts: INVOICE_NOT_RETURNABLE by reason; RETURN_UNITS_EXCEEDED shows the returnable units', () => {
    expect(billingErrorKey('RETURN_PENDING', { alert_id: 'A1' })).toBe('errors.RETURN_PENDING');
    expect(billingErrorKey('RETURN_UNITS_EXCEEDED', { order_item_id: 'L1', returnable_units: 3 })).toBe('errors.RETURN_UNITS_EXCEEDED');
    expect(returnableUnits({ order_item_id: 'L1', returnable_units: 3 })).toBe(3);
    for (const reason of ['credited', 'bill_open', 'nothing_left']) expect(billingErrorKey('INVOICE_NOT_RETURNABLE', { reason })).toBe(`errors.INVOICE_NOT_RETURNABLE.${reason}`);
    expect(billingErrorKey('INVOICE_NOT_RETURNABLE', { reason: 'new' })).toBe('errors.UNKNOWN');
    expect(billingErrorKey('RETURN_REFUNDED', { return_id: 'R1' })).toBe('errors.RETURN_REFUNDED');
    expect(billingErrorKey('RETURN_NOT_FOUND', { return_id: 'R1' })).toBe('errors.RETURN_NOT_FOUND');
    expect(EN['errors.RETURN_UNITS_EXCEEDED']).toBe('Only {units} of this item can be returned');
  });

  it('a label per RETURN_REASONS code, in the hub\'s order', () => {
    expect(RETURN_REASON_CODES).toEqual(['cold', 'wrong_item', 'quality', 'late', 'other']);
    expect(RETURN_REASONS.map((r) => EN[returnReasonKey(r)])).toEqual(['Cold / not fresh', 'Wrong item served', 'Taste / quality', 'Took too long', 'Other', 'Delivery came back', 'Delivery cancelled']); // ⚠️ 05 v1.0.76 QA17 NIT 36: the return sheet's words; ⚠️ 12 v1.5 (05 BL-3): + the two delivery reasons (a delivery's paid cancel), never on the desk sheet (RETURN_REASON_CODES above)
  });

  it('the return_items request card reads the reason label, not the code', () => {
    expect(reasonText('cold', { kind_label_key: 'alert.return_items.card' })).toBe('Cold / not fresh');
    expect(reasonText('wrong_item', { kind_label_key: 'alert.return_items.lock' })).toBe('Wrong item served');
  });

  it('every key is in en and has an Urdu draft with the same placeholders', () => {
    for (const key of BILLING_KEYS_05_41_D2) {
      expect(EN[key], key).toBeTruthy();
      const u = UR[key];
      expect(u, key).toBeTruthy();
      expect(holes(u!), key).toBe(holes(EN[key]!));
    }
  });
});
