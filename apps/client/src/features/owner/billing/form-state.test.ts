import { defaultBillingSettings } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { addCardMode, addQrMode, build, changedFields, documentOf, fieldFor, needsTaxRate, parsePercentBp, referenceError, taxRateField, toDraft, validationErrors } from './form-state';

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

  it('[05 v1.0.67 SM-1, owner 2026-12-06] "Service charge on: Every bill | Dine-in only": an old document (no key) loads as Every bill and saves without the key; Dine-in only is saved; a loaded key is kept', () => {
    const { service_charge_scope: _s, ...old } = doc as typeof doc & { service_charge_scope?: unknown };
    void _s;
    const draft = toDraft(old);
    expect(draft.service_scope).toBe('every_bill');
    const kept = build(draft, old);
    expect(kept.ok && 'service_charge_scope' in kept.body).toBe(false);
    expect(build({ ...draft, service_scope: 'dine_in' }, old)).toMatchObject({ ok: true, body: { service_charge_scope: 'dine_in' } });
    const scoped = { ...old, service_charge_scope: 'dine_in' as const };
    expect(toDraft(scoped).service_scope).toBe('dine_in');
    expect(build({ ...toDraft(scoped), service_scope: 'every_bill' }, scoped)).toMatchObject({ ok: true, body: { service_charge_scope: 'every_bill' } });
    expect(fieldFor('service_charge_scope')).toBe('service_charge_scope');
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

  it("[05 v1.0.114 BD-2] the amount for the buyer's details: blank = the tax rule's (no key); a typed amount is saved in paisa; 0 and bad text are money errors", () => {
    const draft = toDraft(doc);
    expect(draft.buyer_limit).toBe('');
    expect(build({ ...draft, buyer_limit: '1,00,000' }, doc)).toMatchObject({ ok: true, body: { buyer_id_threshold_minor: 10_000_000 } });
    const saved = { ...doc, buyer_id_threshold_minor: 3_000_000 };
    expect(build(toDraft(saved), saved)).toMatchObject({ ok: true, body: { buyer_id_threshold_minor: 3_000_000 } });
    const blank = build({ ...toDraft(saved), buyer_limit: '' }, saved);
    expect(blank.ok && 'buyer_id_threshold_minor' in blank.body).toBe(false);
    for (const bad of ['0', 'abc']) expect(build({ ...draft, buyer_limit: bad }, doc)).toEqual({ ok: false, errors: { buyer_id_threshold_minor: 'money' } });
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

  // ⚠️ 05 v1.0.50 S1 (replaces BD-3's card machines): a card is a payment method — the owner adds several ("Card · HBL",
  // "Card · Meezan"), each with its own reference pattern (blank = the 6-character rule) and tax rate
  it('[05 v1.0.50 S1] several card methods: added ones are saved as card modes with their own pattern and tax rate; a blank name or a pattern that does not compile is refused; a stored one keeps its place', () => {
    let draft = addCardMode(toDraft(doc), doc, 'Card · HBL');
    draft = addCardMode(draft, doc, 'Card · Meezan');
    draft.card_modes[1] = { ...draft.card_modes[1]!, pattern: '^[0-9]{8}$' };
    draft.tax_rates = { ...draft.tax_rates, [draft.card_modes[0]!.mode_id]: '5', [draft.card_modes[1]!.mode_id]: '8' };
    const built = build(draft, doc);
    if (!built.ok) throw new Error(JSON.stringify(built.errors));
    const cards = built.body.payment_modes.filter((m) => m.kind === 'card');
    expect(cards).toEqual([
      { mode_id: 'card', name: 'Card · HBL', kind: 'card', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 },
      { mode_id: 'card_2', name: 'Card · Meezan', kind: 'card', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 2, authority_codes: [], reference_pattern: '^[0-9]{8}$', tax_rate_bp: 800 },
    ]);
    // the cloud's indexes of the new methods' tax rates (after the stored modes)
    expect(taxRateField(built.body.payment_modes.findIndex((m) => m.mode_id === 'card_2'))).toBe('payment_modes.2.tax_rate_bp');
    const saved = { ...doc, payment_modes: built.body.payment_modes };
    expect(toDraft(saved).card_modes).toEqual([
      { mode_id: 'card', name: 'Card · HBL', pattern: '', is_active: true },
      { mode_id: 'card_2', name: 'Card · Meezan', pattern: '^[0-9]{8}$', is_active: true },
    ]);
    expect(build(toDraft(saved), saved)).toEqual({ ok: true, body: documentOf(saved) });
    expect(build(addCardMode(toDraft(doc), doc, ' '), doc)).toEqual({ ok: false, errors: { 'card_modes.0': 'invalid' } });
    const bad = addCardMode(toDraft(doc), doc, 'Card · X');
    bad.card_modes[0] = { ...bad.card_modes[0]!, pattern: '([' };
    expect(build(bad, doc)).toEqual({ ok: false, errors: { 'card_modes.0.pattern': 'invalid' } });
  });

  it('[05 v1.0.50 S1] an old document with card_machines still loads and saves; the field is dropped on save (card machines are not a product concept)', () => {
    const old = { ...doc, card_machines: [{ machine_id: 'm1', name: 'HBL machine', is_active: true }] } as typeof doc;
    const built = build(toDraft(old), old);
    expect(built.ok).toBe(true);
    expect(built.ok && 'card_machines' in built.body).toBe(false);
  });

  it('[05 v1.0.50 S1] "Check card totals at day close": absent reads on and stays absent; off is saved; a loaded key is kept', () => {
    const draft = toDraft(doc);
    expect(draft.card_check).toBe(true);
    const untouched = build(draft, doc);
    expect(untouched.ok && 'card_check_at_day_close' in untouched.body).toBe(false);
    expect(build({ ...draft, card_check: false }, doc)).toMatchObject({ ok: true, body: { card_check_at_day_close: false } });
    const stored = { ...doc, card_check_at_day_close: true };
    expect(build(toDraft(stored), stored)).toMatchObject({ ok: true, body: { card_check_at_day_close: true } });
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

describe('[01a v2.20 ST-4] discount reasons (QA27 #11): edited on the Billing page, codes kept', () => {
  it('the loaded reasons are the draft; renaming keeps the code; a new reason gets a code from its label, never a taken one', () => {
    const draft = toDraft(doc);
    expect(draft.discount_reasons.map((r) => r.label)).toEqual(['Regular customer', 'Staff', 'Owner guest', 'Complaint', 'Other']);
    draft.discount_reasons[0] = { ...draft.discount_reasons[0]!, label: 'Loyal guest' };
    draft.discount_reasons.splice(1, 1); // Staff removed in this edit
    draft.discount_reasons.push({ code: null, label: 'Eid offer!' }, { code: null, label: 'Staff' }, { code: null, label: '۱۰ فیصد' });
    const built = build(draft, doc);
    expect(built.ok && built.body.discount_reasons).toEqual([
      { code: 'regular_customer', label: 'Loyal guest' },
      { code: 'owner_guest', label: 'Owner guest' },
      { code: 'complaint', label: 'Complaint' },
      { code: 'other', label: 'Other' },
      { code: 'eid_offer', label: 'Eid offer!' },
      { code: 'staff_2', label: 'Staff' },
      { code: 'reason', label: '۱۰ فیصد' },
    ]);
  });

  it('1–10 reasons of 1–30 characters; two equal names (any case) are refused', () => {
    const draft = toDraft(doc);
    expect(build({ ...draft, discount_reasons: [] }, doc)).toEqual({ ok: false, errors: { discount_reasons: 'reasons_count' } });
    const eleven = Array.from({ length: 11 }, (_, i) => ({ code: null, label: `R${i}` }));
    expect(build({ ...draft, discount_reasons: eleven }, doc)).toEqual({ ok: false, errors: { discount_reasons: 'reasons_count' } });
    expect(build({ ...draft, discount_reasons: [{ code: null, label: '  ' }] }, doc)).toEqual({ ok: false, errors: { discount_reasons: 'reason_length' } });
    expect(build({ ...draft, discount_reasons: [{ code: null, label: 'x'.repeat(31) }] }, doc)).toEqual({ ok: false, errors: { discount_reasons: 'reason_length' } });
    expect(build({ ...draft, discount_reasons: [{ code: null, label: 'Staff' }, { code: 'staff', label: 'staff ' }] }, doc)).toEqual({ ok: false, errors: { discount_reasons: 'reasons_duplicate' } });
    expect(fieldFor('discount_reasons.2.label')).toBe('discount_reasons');
  });
});

describe('[QA P8B-21] the unsaved-changes question', () => {
  const [a, b] = doc.petty_categories.map((c) => c.category_id) as [string, string];
  it('the ticks "money for goods" in another order than the list are no change', () => {
    const saved = { ...doc, petty_categories: doc.petty_categories.map((c) => ([a, b].includes(c.category_id) ? { ...c, for_goods: true } : c)) };
    expect(changedFields({ ...toDraft(saved), petty_goods: [b, a] }, saved)).toEqual([]);
    expect(changedFields({ ...toDraft(saved), petty_goods: [b] }, saved)).toEqual(['petty_goods']);
  });
  it('every field has a name', () => {
    expect(Object.keys(toDraft(doc)).filter((k) => !(`billing.field.${k}` in en))).toEqual([]);
  });
});
