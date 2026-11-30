import { defaultBillingSettings } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { addMachine, addQrMode, build, documentOf, fieldFor, needsTaxRate, parsePercentBp, referenceError, taxRateField, toDraft, validationErrors } from './form-state';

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

  // ⚠️ 05 v1.0.50 S7 supersedes DB-6's dine-in default: one switch + one rate
  it('[05 v1.0.50 S7] one toggle + one rate: saved as service_charge_on + a number service_charge_bp; an old document (per-order-type + on_dine_in) loads as on at the dine-in rate and saves in the new shape (service_charge_default dropped)', () => {
    const { service_charge_on: _on, ...noSwitch } = doc;
    void _on;
    const old = { ...noSwitch, service_charge_bp: { dine_in: 1_000, takeaway: 700, parking: 0, delivery: 0 }, service_charge_default: 'on_dine_in' as const };
    const draft = toDraft(old);
    expect([draft.service_on, draft.service_rate]).toEqual([true, '10']);
    const saved = build(draft, old);
    expect(saved).toMatchObject({ ok: true, body: { service_charge_on: true, service_charge_bp: 1_000 } });
    expect(saved.ok && 'service_charge_default' in saved.body).toBe(false);
    expect(build({ ...draft, service_on: false, service_rate: '5' }, old)).toMatchObject({ ok: true, body: { service_charge_on: false, service_charge_bp: 500 } });
    expect(fieldFor('service_charge_bp')).toBe('service_charge_bp');
    expect(fieldFor('service_charge_on')).toBe('service_charge_on');
  });

  it('[05 v1.0.41 DB-9, 01a v2.13 BD-3] the drawer limit for a cash drop: blank keeps the default (no key); a typed amount is saved in paisa; bad text is a money error', () => {
    const draft = toDraft(doc);
    expect(draft.drawer_drop).toBe('');
    draft.drawer_drop = '50,000';
    expect(build(draft, doc)).toMatchObject({ ok: true, body: { drawer_drop_limit_minor: 5_000_000 } });
    expect(toDraft({ ...doc, drawer_drop_limit_minor: 300_000 }).drawer_drop).toBe(toDraft({ ...doc, petty_cash_limit_minor: 300_000 }).petty);
    const blank = build({ ...toDraft({ ...doc, drawer_drop_limit_minor: 300_000 }), drawer_drop: '' }, { ...doc, drawer_drop_limit_minor: 300_000 });
    expect(blank.ok && 'drawer_drop_limit_minor' in blank.body).toBe(false);
    draft.drawer_drop = 'abc';
    expect(build(draft, doc)).toEqual({ ok: false, errors: { drawer_drop_limit_minor: 'money' } });
  });

  it('percent parses to basis points with at most 2 decimals; 30 is the top', () => {
    expect(parsePercentBp('5')).toBe(500);
    expect(parsePercentBp('2.5')).toBe(250);
    expect(parsePercentBp('0.05')).toBe(5);
    expect(parsePercentBp('1.234')).toBeNull();
    expect(parsePercentBp('-1')).toBeNull();
    expect(parsePercentBp('')).toBeNull();
    const draft = toDraft(doc);
    draft.service_rate = '30.01';
    expect(build(draft, doc)).toEqual({ ok: false, errors: { service_charge_bp: 'service_range' } });
    draft.service_rate = '30';
    expect(build(draft, doc).ok).toBe(true);
  });

  it('[R-36] a cloud field maps onto the input it equals or sits under; others have none', () => {
    expect(fieldFor('fiscal.integration_status')).toBe('fiscal.integration_status');
    expect(fieldFor('receipt.header_lines.2')).toBe('receipt.header_lines');
    expect(fieldFor('payment_modes.0.payment_class')).toBeNull();
    expect(referenceError({ field: 'fiscal.integration_status' })).toEqual({ field: 'fiscal.integration_status', path: 'fiscal.integration_status', key: 'integration_status' });
    expect(referenceError({ field: 'jurisdiction_id', reason: 'profile_missing' }).key).toBe('profile_missing');
    expect(referenceError({ field: 'fiscal.adapter_settings.PRA', reason: 'invalid' }).field).toBeNull();
    // ⚠️ 05 v1.0.50 S7: one rate field — any service_charge_bp path lands on it
    expect(validationErrors({ issues: [{ path: 'service_charge_bp' }, { path: 'nope' }] })).toEqual({ service_charge_bp: 'service_range' });
  });

  it('[01a v2.13 BD-1] a QR / wallet method: added as static_qr (digital, reference required) after the stored modes; its wallet and on / off edited; a blank name is refused', () => {
    let draft = addQrMode(toDraft(doc), doc, 'easypaisa', 'Easypaisa');
    draft = addQrMode(draft, doc, 'easypaisa', 'Easypaisa 2');
    expect(draft.qr_modes.map((m) => m.mode_id)).toEqual(['easypaisa', 'easypaisa_2']);
    draft.qr_modes[1] = { ...draft.qr_modes[1]!, wallet: 'jazzcash', name: 'JazzCash', is_active: false };
    const built = build(draft, doc);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.body.payment_modes.map((m) => m.mode_id)).toEqual(['cash', 'easypaisa', 'easypaisa_2']);
    expect(built.body.payment_modes[1]).toEqual({ mode_id: 'easypaisa', name: 'Easypaisa', kind: 'static_qr', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 1, authority_codes: [], wallet: 'easypaisa' });
    expect(built.body.payment_modes[2]).toMatchObject({ wallet: 'jazzcash', is_active: false, sort_order: 2 });
    // a stored QR mode keeps its place, sort order and codes
    const saved = { ...doc, payment_modes: built.body.payment_modes };
    expect(build(toDraft(saved), saved)).toEqual({ ok: true, body: documentOf(saved) });
    draft.qr_modes[0] = { ...draft.qr_modes[0]!, name: ' ' };
    expect(build(draft, doc)).toEqual({ ok: false, errors: { 'qr_modes.0': 'invalid' } });
  });

  it('[01a v2.13 BD-3] card machines: none = no key (the default machine); added ones are saved; a blank name is refused; a cloud path lands on its row', () => {
    let draft = addMachine(toDraft(doc), 'HBL');
    draft = addMachine(draft, 'MCB');
    expect(build(draft, doc)).toMatchObject({ ok: true, body: { card_machines: [{ machine_id: 'machine_1', name: 'HBL', is_active: true }, { machine_id: 'machine_2', name: 'MCB', is_active: true }] } });
    expect(build(addMachine(toDraft(doc), ''), doc)).toEqual({ ok: false, errors: { 'card_machines.0': 'invalid' } });
    expect(fieldFor('card_machines.1.machine_id')).toBe('card_machines.1');
    const untouched = build(toDraft(doc), doc);
    expect(untouched.ok && 'card_machines' in untouched.body).toBe(false);
  });

  it('[01a v2.13 BD-1, 05 v1.0.41 DB-2] "Tax rate %" per payment mode: blank = not set (no key, "Set the tax rate"); 16 → 1 600 bp; 5.5 → 550; above 100 or bad text → tax_rate on that mode', () => {
    const draft = toDraft(doc);
    expect(draft.tax_rates).toEqual({ cash: '' });
    expect(needsTaxRate(doc.payment_modes[0]!, draft.tax_rates['cash'])).toBe(true);
    const untouched = build(draft, doc);
    expect(untouched.ok && 'tax_rate_bp' in untouched.body.payment_modes[0]!).toBe(false);
    draft.tax_rates['cash'] = '16';
    expect(build(draft, doc)).toMatchObject({ ok: true, body: { payment_modes: [{ mode_id: 'cash', tax_rate_bp: 1_600 }] } });
    draft.tax_rates['cash'] = '5.5';
    expect(build(draft, doc)).toMatchObject({ ok: true, body: { payment_modes: [{ tax_rate_bp: 550 }] } });
    expect(needsTaxRate(doc.payment_modes[0]!, '5.5')).toBe(false);
    for (const bad of ['100.01', 'abc', '-1']) {
      draft.tax_rates['cash'] = bad;
      expect(build(draft, doc)).toEqual({ ok: false, errors: { [taxRateField(0)]: 'tax_rate' } });
    }
    // a stored rate shows as its percent and saves back unchanged
    const rated = { ...doc, payment_modes: [{ ...doc.payment_modes[0]!, tax_rate_bp: 1_600 }] };
    expect(toDraft(rated).tax_rates).toEqual({ cash: '16' });
    expect(build(toDraft(rated), rated)).toEqual({ ok: true, body: documentOf(rated) });
    // the cloud's A-2 path for a mode's rate lands on its input
    expect(fieldFor('payment_modes.0.tax_rate_bp')).toBe('payment_modes.0.tax_rate_bp');
  });
});
