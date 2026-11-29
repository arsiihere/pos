import { defaultBillingSettings } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { build, documentOf, fieldFor, parsePercentBp, referenceError, toDraft, validationErrors } from './form-state';

const doc = { ...defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }), branch_id: 'B1', version: 'v1' };

describe('[01a v2.7.1 §8.1 A-1 (6)] billing form state', () => {
  it('an untouched draft builds the loaded document exactly (nothing dropped, branch and version left out)', () => {
    const built = build(toDraft(doc), doc);
    expect(built).toEqual({ ok: true, body: documentOf(doc) });
  });

  it('[05 v1.0.40 DG-4] the daily advance cap: blank keeps the default (no key); a typed amount is saved in paisa; bad text is a money error', () => {
    const draft = toDraft(doc);
    expect(draft.advance_cap).toBe('');
    draft.advance_cap = '3,000';
    expect(build(draft, doc)).toMatchObject({ ok: true, body: { advance_daily_cap_minor: 300_000 } });
    expect(toDraft({ ...doc, advance_daily_cap_minor: 300_000 }).advance_cap).toBe(toDraft({ ...doc, petty_cash_limit_minor: 300_000 }).petty);
    const blank = build({ ...toDraft({ ...doc, advance_daily_cap_minor: 300_000 }), advance_cap: '' }, { ...doc, advance_daily_cap_minor: 300_000 });
    expect(blank.ok && 'advance_daily_cap_minor' in blank.body).toBe(false);
    draft.advance_cap = 'abc';
    expect(build(draft, doc)).toEqual({ ok: false, errors: { advance_daily_cap_minor: 'money' } });
  });

  it('[05 v1.0.41 DB-6, 01a v2.13 BD-3] the dine-in service charge default: absent reads off and stays absent; on_dine_in is saved; a loaded key is kept', () => {
    const draft = toDraft(doc);
    expect(draft.service_default).toBe('off');
    const untouched = build(draft, doc);
    expect(untouched.ok && 'service_charge_default' in untouched.body).toBe(false);
    draft.service_default = 'on_dine_in';
    expect(build(draft, doc)).toMatchObject({ ok: true, body: { service_charge_default: 'on_dine_in' } });
    const loaded = { ...doc, service_charge_default: 'on_dine_in' as const };
    expect(toDraft(loaded).service_default).toBe('on_dine_in');
    expect(build({ ...toDraft(loaded), service_default: 'off' }, loaded)).toMatchObject({ ok: true, body: { service_charge_default: 'off' } });
    expect(build(toDraft(loaded), loaded)).toEqual({ ok: true, body: documentOf(loaded) });
    expect(fieldFor('service_charge_default')).toBe('service_charge_default');
  });

  it('percent parses to basis points with at most 2 decimals; 30 is the top', () => {
    expect(parsePercentBp('5')).toBe(500);
    expect(parsePercentBp('2.5')).toBe(250);
    expect(parsePercentBp('0.05')).toBe(5);
    expect(parsePercentBp('1.234')).toBeNull();
    expect(parsePercentBp('-1')).toBeNull();
    expect(parsePercentBp('')).toBeNull();
    const draft = toDraft(doc);
    draft.service.delivery = '30.01';
    expect(build(draft, doc)).toEqual({ ok: false, errors: { 'service_charge_bp.delivery': 'service_range' } });
    draft.service.delivery = '30';
    expect(build(draft, doc).ok).toBe(true);
  });

  it('[R-36] a cloud field maps onto the input it equals or sits under; others have none', () => {
    expect(fieldFor('fiscal.integration_status')).toBe('fiscal.integration_status');
    expect(fieldFor('receipt.header_lines.2')).toBe('receipt.header_lines');
    expect(fieldFor('payment_modes.0.payment_class')).toBeNull();
    expect(referenceError({ field: 'fiscal.integration_status' })).toEqual({ field: 'fiscal.integration_status', path: 'fiscal.integration_status', key: 'integration_status' });
    expect(referenceError({ field: 'jurisdiction_id', reason: 'profile_missing' }).key).toBe('profile_missing');
    expect(referenceError({ field: 'fiscal.adapter_settings.PRA', reason: 'invalid' }).field).toBeNull();
    expect(validationErrors({ issues: [{ path: 'service_charge_bp.dine_in' }, { path: 'nope' }] })).toEqual({ 'service_charge_bp.dine_in': 'service_range' });
  });
});
