import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '../../testing/index';
import { BranchConfigSnapshotSchemaV4 } from '../config.js';
import {
  CARD_CHECK_AT_DAY_CLOSE_DEFAULT,
  serviceChargeSetting,
  DRAWER_DROP_LIMIT_MAJOR,
  BillingSettings,
  billingSettingsConfigIssue,
  billingSettingsDocument,
  billingSettingsReferenceIssue,
  defaultBillingSettings,
  FISCAL_ADAPTER_SETTINGS_SCHEMAS,
  putBillingSettingsBody,
  RATE_BP_TAX_CODE,
  roundingStepMaxMinor,
  SERVICE_CHARGE_DEFAULT,
  SERVICE_CHARGE_DEFAULTS,
  snapshotReceipt,
} from './billing.js';
import { NoneAdapterSettings } from './fiscal-adapters/none.js';
import { PraAdapterSettings } from './fiscal-adapters/pra.js';

// 05 §4.5 rows A-1 (3) and A-2: the billing settings document's wire shape. Shape and bounds refuse at parse
// (400 VALIDATION_FAILED, C6 duplicates at <list>.N.<key>); the rules A-2 maps to 422 CONFIG_REFERENCE_INVALID
// are returned by billingSettingsConfigIssue for the cloud service to throw (P0.9b).

type Doc = Record<string, unknown> & { fiscal: Record<string, unknown>; receipt: Record<string, unknown> };

function doc(): Doc {
  return {
    jurisdiction_id: 'PK',
    payment_modes: [
      {
        mode_id: 'cash',
        name: 'Cash',
        kind: 'cash',
        payment_class: 'cash',
        reference_required: false,
        is_active: true,
        sort_order: 0,
        authority_codes: [{ adapter_key: 'PRA', code: '1' }],
      },
      {
        mode_id: 'card',
        name: 'Card',
        kind: 'card',
        payment_class: 'digital',
        reference_required: true,
        is_active: true,
        sort_order: 1,
        authority_codes: [{ adapter_key: 'PRA', code: '2' }],
      },
    ],
    service_charge_bp: { dine_in: 0, takeaway: 0, parking: 0, delivery: 0 },
    service_charge_tax_profile_id: null,
    discount_reasons: [{ code: 'regular_customer', label: 'Regular customer' }],
    max_discount_pct: 100,
    variance_threshold_minor: 10_000,
    petty_cash_limit_minor: 500_000,
    petty_categories: [{ category_id: 'pc1', name: 'Vegetables', is_active: true }],
    open_bill_flag_minutes: 240,
    receipt: {
      header_lines: ['Arif Chatkhara'],
      footer_lines: ['Thank you'],
      show: { tax_reg_no: true, address: true, phone: true, cashier: true, order_no: true, bill_no: true },
      tax_registrations: [{ code: 'NTN', number: '1234567' }],
      address: 'Lake City, Lahore',
      phone: '042-0000000',
      invoice_prefix: 'AC1',
    },
    fiscal: {
      environment: 'sandbox',
      pos_ids: [{ pos_id: 'P1', label: 'Counter' }],
      default_pos_id: 'P1',
      device_pos_ids: [{ device_id: 'd1', pos_id: 'P1' }],
      integration_status: 'integrated',
      fiscalize_by_order_type: { dine_in: true, takeaway: true, parking: true, delivery: false },
      stuck_after_ms: 1_800_000,
      switched_at: null,
      adapter_settings: {},
    },
    rate_overrides: [],
  };
}

const PKR = billingSettingsDocument(2);

function issuePaths(result: { success: boolean; error?: { issues: ReadonlyArray<{ path: PropertyKey[] }> } }) {
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map((issue) => issue.path.join('.'));
}

describe('billing settings document — shape', () => {
  it('[05 row A-2] accepts a full document', () => {
    expect(PKR.safeParse(doc()).success).toBe(true);
  });

  it('[05 row A-1 (3)] the owner overrides are optional and accepted when sent', () => {
    const body = { ...doc(), prices_include_tax: true, rounding_step_minor: 100, rounding_method: 'up', rounding_applies_to: 'cash' };
    expect(PKR.safeParse(body).success).toBe(true);
  });

  it('[05 v1.0.41 DB-9, 01a v2.13 BD-3] drawer_drop_limit_minor: optional Int ≥ 0; absent stays absent', () => {
    expect(PKR.parse({ ...doc(), drawer_drop_limit_minor: 10_000_000 }).drawer_drop_limit_minor).toBe(10_000_000);
    expect(PKR.safeParse({ ...doc(), drawer_drop_limit_minor: 0 }).success).toBe(true);
    expect('drawer_drop_limit_minor' in PKR.parse(doc())).toBe(false);
    expect(issuePaths(PKR.safeParse({ ...doc(), drawer_drop_limit_minor: -1 }))).toEqual(['drawer_drop_limit_minor']);
    expect(issuePaths(PKR.safeParse({ ...doc(), drawer_drop_limit_minor: 1.5 }))).toEqual(['drawer_drop_limit_minor']);
    expect(DRAWER_DROP_LIMIT_MAJOR).toBe(100_000);
  });

  it('[05 row A-2 H16-10] no field carries a mixed_class_rule (it is jurisdiction data, higher_rate only)', () => {
    const parsed = PKR.parse({ ...doc(), mixed_class_rule: 'pro_rata' });
    expect(parsed).not.toHaveProperty('mixed_class_rule');
  });

  it('[05 row A-2] putBillingSettingsBody needs expected_version', () => {
    const body = putBillingSettingsBody(2);
    expect(body.safeParse(doc()).success).toBe(false);
    expect(body.safeParse({ ...doc(), expected_version: 'v1' }).success).toBe(true);
  });
});

describe('billing settings document — C6 keyed lists', () => {
  it('[05 row A-2 C6] payment_modes keyed by mode_id', () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    d.payment_modes = [...modes, { ...modes[1], mode_id: 'card2' }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.payment_modes = [...modes, { ...modes[1] }];
    expect(issuePaths(PKR.safeParse(d))).toContain('payment_modes.2.mode_id');
  });

  it('[05 row A-2 C6] authority_codes keyed by adapter_key', () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    modes[0] = { ...modes[0], authority_codes: [{ adapter_key: 'PRA', code: '1' }, { adapter_key: 'SRB', code: '1' }] };
    expect(PKR.safeParse(d).success).toBe(true);
    modes[0] = { ...modes[0], authority_codes: [{ adapter_key: 'PRA', code: '1' }, { adapter_key: 'PRA', code: '5' }] };
    expect(issuePaths(PKR.safeParse(d))).toContain('payment_modes.0.authority_codes.1.adapter_key');
  });

  it('[05 row A-2 C6] discount_reasons keyed by code', () => {
    const d = doc();
    d.discount_reasons = [{ code: 'a', label: 'A' }, { code: 'b', label: 'B' }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.discount_reasons = [{ code: 'a', label: 'A' }, { code: 'a', label: 'B' }];
    expect(issuePaths(PKR.safeParse(d))).toContain('discount_reasons.1.code');
  });

  it('[05 row A-2 C6] petty_categories keyed by category_id', () => {
    const d = doc();
    d.petty_categories = [{ category_id: 'x', name: 'X', is_active: true }, { category_id: 'y', name: 'Y', is_active: false }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.petty_categories = [{ category_id: 'x', name: 'X', is_active: true }, { category_id: 'x', name: 'Y', is_active: false }];
    expect(issuePaths(PKR.safeParse(d))).toContain('petty_categories.1.category_id');
  });

  it('[05 row A-2 C6] fiscal.pos_ids keyed by pos_id', () => {
    const d = doc();
    d.fiscal.pos_ids = [{ pos_id: 'P1', label: 'A' }, { pos_id: 'P2', label: 'B' }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.fiscal.pos_ids = [{ pos_id: 'P1', label: 'A' }, { pos_id: 'P1', label: 'B' }];
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.pos_ids.1.pos_id');
  });

  it('[05 row A-2 C6] fiscal.device_pos_ids keyed by device_id', () => {
    const d = doc();
    d.fiscal.device_pos_ids = [{ device_id: 'd1', pos_id: 'P1' }, { device_id: 'd2', pos_id: 'P1' }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.fiscal.device_pos_ids = [{ device_id: 'd1', pos_id: 'P1' }, { device_id: 'd1', pos_id: 'P2' }];
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.device_pos_ids.1.device_id');
  });

  it('[05 row A-2 C6 H9-5] receipt.tax_registrations keyed by code', () => {
    const d = doc();
    d.receipt.tax_registrations = [{ code: 'NTN', number: '1' }, { code: 'STRN', number: '2' }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.receipt.tax_registrations = [{ code: 'NTN', number: '1' }, { code: 'NTN', number: '2' }];
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.tax_registrations.1.code');
  });

  it('[05 row A-2] rate_overrides keyed by (tax_class_id, tax_code, payment_class, integration_status, effective_from)', () => {
    const d = doc();
    const row = {
      tax_class_id: 'tc1',
      tax_code: 'PST',
      payment_class: 'cash',
      integration_status: 'integrated',
      rate_bp: 1600,
      effective_from: '2026-02-19',
      notification_ref: null,
    };
    d.rate_overrides = [row, { ...row, effective_from: '2026-07-01' }, { ...row, payment_class: 'digital' }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.rate_overrides = [row, { ...row, rate_bp: 500 }];
    expect(issuePaths(PKR.safeParse(d))).toContain('rate_overrides.1');
  });
});

// ⚠️ 05 v1.0.50 S1 (replaces the DB-5 `card_machines` test): card machines are not a product concept. An old
// document's `card_machines` is ignored (stripped), never refused (R29); a card is a payment method — several allowed,
// each with its own reference_pattern and tax rate; `card_check_at_day_close` is an optional boolean (absent = true).
describe('[05 v1.0.50 S1] card methods, no card machines', () => {
  const machines = [
    { machine_id: 'hbl', name: 'HBL', is_active: true },
    { machine_id: 'hbl', name: ' ', is_active: false },
  ];
  it('[05 v1.0.50 S1] an old billing document with card_machines still loads — the field is ignored, not rejected', () => {
    const parsed = PKR.parse({ ...doc(), card_machines: machines });
    expect(parsed).not.toHaveProperty('card_machines');
    expect(BillingSettings.parse({ ...doc(), card_machines: machines })).not.toHaveProperty('card_machines');
    expect(putBillingSettingsBody(0).safeParse({ ...doc(), expected_version: 'v1', card_machines: machines }).success).toBe(true);
  });
  it('[05 v1.0.50 S1] card_check_at_day_close is an optional boolean (absent = on, CARD_CHECK_AT_DAY_CLOSE_DEFAULT)', () => {
    expect(PKR.parse(doc()).card_check_at_day_close).toBeUndefined();
    expect(CARD_CHECK_AT_DAY_CLOSE_DEFAULT).toBe(true);
    expect(PKR.parse({ ...doc(), card_check_at_day_close: false }).card_check_at_day_close).toBe(false);
    expect(issuePaths(PKR.safeParse({ ...doc(), card_check_at_day_close: 'yes' }))).toContain('card_check_at_day_close');
  });
  it('[05 v1.0.50 S1] several card methods, each with its own reference_pattern and tax rate', () => {
    const d = doc();
    const card = (d.payment_modes as Array<Record<string, unknown>>).find((m) => m['kind'] === 'card')!;
    d.payment_modes = [
      ...(d.payment_modes as unknown[]),
      { ...card, mode_id: 'card_hbl', name: 'Card · HBL', reference_pattern: '^[A-Z0-9]{6}$', tax_rate_bp: 500 },
      { ...card, mode_id: 'card_meezan', name: 'Card · Meezan', reference_pattern: '^[0-9]{8}$', tax_rate_bp: 800 },
    ];
    const parsed = PKR.parse(d);
    expect(billingSettingsConfigIssue(parsed)).toBeNull();
    expect(parsed.payment_modes.filter((m) => m.kind === 'card').map((m) => [m.name, m.reference_pattern, m.tax_rate_bp])).toEqual(
      expect.arrayContaining([
        ['Card · HBL', '^[A-Z0-9]{6}$', 500],
        ['Card · Meezan', '^[0-9]{8}$', 800],
      ]),
    );
  });
});

describe('billing settings document — A-1 (3) bounds', () => {
  it('[05 row A-1 (3) H16-13] rounding_step_minor 1 … 10^(exponent + 4), by the exponent', () => {
    expect(roundingStepMaxMinor(0)).toBe(10_000);
    expect(roundingStepMaxMinor(2)).toBe(1_000_000);
    expect(roundingStepMaxMinor(3)).toBe(10_000_000);
    for (const [exponent, max] of [[0, 10_000], [2, 1_000_000], [3, 10_000_000]] as const) {
      const schema = billingSettingsDocument(exponent);
      expect(schema.safeParse({ ...doc(), rounding_step_minor: 1 }).success).toBe(true);
      expect(schema.safeParse({ ...doc(), rounding_step_minor: max }).success).toBe(true);
      expect(issuePaths(schema.safeParse({ ...doc(), rounding_step_minor: max + 1 }))).toContain('rounding_step_minor');
      expect(issuePaths(schema.safeParse({ ...doc(), rounding_step_minor: 0 }))).toContain('rounding_step_minor');
    }
    expect(billingSettingsDocument(0).safeParse({ ...doc(), rounding_step_minor: 1_000_000 }).success).toBe(false);
  });

  it('[05 row A-1 (3)] rounding_step_minor is an integer', () => {
    expect(issuePaths(PKR.safeParse({ ...doc(), rounding_step_minor: 1.5 }))).toContain('rounding_step_minor');
  });

  it('[05 row A-1 (3)] the exponent itself must be an integer 0 or more', () => {
    expect(() => billingSettingsDocument(-1)).toThrow();
    expect(() => billingSettingsDocument(1.5)).toThrow();
  });

  it('[05 row A-1 (3)] service_charge_bp per order type 0–3 000', () => {
    const d = doc();
    d.service_charge_bp = { dine_in: 3000, takeaway: 0, parking: 0, delivery: 0 };
    expect(PKR.safeParse(d).success).toBe(true);
    d.service_charge_bp = { dine_in: 3001, takeaway: 0, parking: 0, delivery: 0 };
    expect(issuePaths(PKR.safeParse(d))).toContain('service_charge_bp.dine_in');
    d.service_charge_bp = { dine_in: 0, takeaway: -1, parking: 0, delivery: 0 };
    expect(issuePaths(PKR.safeParse(d))).toContain('service_charge_bp.takeaway');
  });

  it('[05 v1.0.41 DB-6, 01a v2.13 BD-3] service_charge_default: optional (absent = off), off | on_dine_in only', () => {
    const d = doc();
    expect(PKR.safeParse(d).success).toBe(true);
    expect(SERVICE_CHARGE_DEFAULT).toBe('off');
    for (const v of SERVICE_CHARGE_DEFAULTS) expect(PKR.safeParse({ ...d, service_charge_default: v }).success, v).toBe(true);
    expect(issuePaths(PKR.safeParse({ ...d, service_charge_default: 'on' }))).toContain('service_charge_default');
    expect(issuePaths(PKR.safeParse({ ...d, service_charge_default: 'on_takeaway' }))).toContain('service_charge_default');
  });

  it('[05 v1.0.50 S7] one branch setting: service_charge_on (boolean) + one rate service_charge_bp 0–3 000; R29: an old per-order-type document reads as on = on_dine_in, rate = the dine-in rate', () => {
    const d = doc();
    expect(PKR.safeParse({ ...d, service_charge_on: true, service_charge_bp: 1_000 }).success).toBe(true);
    expect(PKR.safeParse({ ...d, service_charge_on: 'yes', service_charge_bp: 1_000 }).success).toBe(false);
    expect(PKR.safeParse({ ...d, service_charge_bp: 3_001 }).success).toBe(false);
    expect(serviceChargeSetting({ service_charge_on: true, service_charge_bp: 1_000 })).toEqual({ on: true, rate_bp: 1_000, scope: 'every_bill' });
    expect(serviceChargeSetting({ service_charge_on: false, service_charge_bp: 1_000 })).toEqual({ on: false, rate_bp: 1_000, scope: 'every_bill' });
    const old = { dine_in: 1_000, takeaway: 700, parking: 0, delivery: 0 };
    expect(serviceChargeSetting({ service_charge_bp: old, service_charge_default: 'on_dine_in' })).toEqual({ on: true, rate_bp: 1_000, scope: 'every_bill' });
    expect(serviceChargeSetting({ service_charge_bp: old, service_charge_default: 'off' })).toEqual({ on: false, rate_bp: 1_000, scope: 'every_bill' });
    expect(serviceChargeSetting({ service_charge_bp: old })).toEqual({ on: false, rate_bp: 1_000, scope: 'every_bill' });
  });

  it('[05 row A-1 (3) K-12] header_lines and footer_lines: ≤ 6 lines of ≤ 48 chars', () => {
    const d = doc();
    d.receipt.header_lines = Array.from({ length: 6 }, () => 'x'.repeat(48));
    d.receipt.footer_lines = Array.from({ length: 6 }, () => 'y'.repeat(48));
    expect(PKR.safeParse(d).success).toBe(true);
    d.receipt.header_lines = Array.from({ length: 7 }, () => 'x');
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.header_lines');
    d.receipt.header_lines = ['x'.repeat(49)];
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.header_lines.0');
    d.receipt.header_lines = [];
    d.receipt.footer_lines = ['y'.repeat(49)];
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.footer_lines.0');
    d.receipt.footer_lines = Array.from({ length: 7 }, () => 'y');
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.footer_lines');
  });

  it('[05 row A-1 (3)] invoice_prefix ≤ 6', () => {
    const d = doc();
    d.receipt.invoice_prefix = 'ABCDEF';
    expect(PKR.safeParse(d).success).toBe(true);
    d.receipt.invoice_prefix = 'ABCDEFG';
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.invoice_prefix');
  });

  it('[05 row A-1 (3) H9-5] a registration number ≤ 30', () => {
    const d = doc();
    d.receipt.tax_registrations = [{ code: 'NTN', number: '1'.repeat(30) }];
    expect(PKR.safeParse(d).success).toBe(true);
    d.receipt.tax_registrations = [{ code: 'NTN', number: '1'.repeat(31) }];
    expect(issuePaths(PKR.safeParse(d))).toContain('receipt.tax_registrations.0.number');
  });

  it('[05 row A-1 (3) J-5] an authority code is 1–20 chars', () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    modes[0] = { ...modes[0], authority_codes: [{ adapter_key: 'PRA', code: '1'.repeat(20) }] };
    expect(PKR.safeParse(d).success).toBe(true);
    modes[0] = { ...modes[0], authority_codes: [{ adapter_key: 'PRA', code: '1'.repeat(21) }] };
    expect(issuePaths(PKR.safeParse(d))).toContain('payment_modes.0.authority_codes.0.code');
    modes[0] = { ...modes[0], authority_codes: [{ adapter_key: 'PRA', code: '' }] };
    expect(issuePaths(PKR.safeParse(d))).toContain('payment_modes.0.authority_codes.0.code');
  });

  it('[05 row A-1 (3) H9-4] adapter_settings ≤ 4 KB (UTF-8 JSON)', () => {
    const d = doc();
    // {"X":{"k":"…"}} is 14 bytes around the value
    d.fiscal.adapter_settings = { X: { k: 'a'.repeat(4096 - 14) } };
    expect(PKR.safeParse(d).success).toBe(true);
    d.fiscal.adapter_settings = { X: { k: 'a'.repeat(4096 - 13) } };
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.adapter_settings');
    // multi-byte characters count as bytes, not chars
    d.fiscal.adapter_settings = { X: { k: 'é'.repeat(2100) } };
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.adapter_settings');
  });

  it('[05 row A-1 (3) H10-6] fiscal.base_urls keyed by adapter_key, https:// only', () => {
    const d = doc();
    d.fiscal.base_urls = { PRA: { sandbox: 'https://ims.example.pk/sandbox', production: 'https://ims.example.pk/live' } };
    expect(PKR.safeParse(d).success).toBe(true);
    d.fiscal.base_urls = { PRA: { sandbox: 'http://ims.example.pk/sandbox' } };
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.base_urls.PRA.sandbox');
    d.fiscal.base_urls = { PRA: { production: 'ftp://ims.example.pk/x' } };
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.base_urls.PRA.production');
    d.fiscal.base_urls = { PRA: { production: 'not a url' } };
    expect(issuePaths(PKR.safeParse(d))).toContain('fiscal.base_urls.PRA.production');
  });

  it('[05 row A-1 (3) B22] the document has no secret field: fiscal refuses nothing it does not know, it drops it', () => {
    const d = doc();
    d.fiscal.token = 'test-token';
    const parsed = PKR.parse(d);
    expect(parsed.fiscal).not.toHaveProperty('token');
  });
});

describe('billing settings document — 422 CONFIG_REFERENCE_INVALID rules (A-2)', () => {
  it('[05 row A-2] a valid document has no issue', () => {
    expect(billingSettingsConfigIssue(BillingSettings.parse(doc()))).toBeNull();
  });

  it("[05 row A-2] kind 'cash' needs payment_class 'cash'", () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    modes[1] = { ...modes[1], kind: 'cash', payment_class: 'digital' };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({ field: 'payment_modes.1.payment_class' });
    modes[1] = { ...modes[1], kind: 'cash', payment_class: 'cash' };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toBeNull();
  });

  it('[05 row A-2] at least one active cash mode', () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    d.payment_modes = [{ ...modes[0], is_active: false }, modes[1]];
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({ field: 'payment_modes' });
    d.payment_modes = [modes[1]];
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({ field: 'payment_modes' });
    // a cash mode is a mode of kind 'cash' (A-2); a cash-class mode of another kind does not count
    d.payment_modes = [{ ...modes[1], mode_id: 'x', kind: 'other', payment_class: 'cash' }, modes[1]];
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({ field: 'payment_modes' });
    d.payment_modes = [{ ...modes[0], is_active: false }, { ...modes[0], mode_id: 'cash2' }];
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toBeNull();
  });

  // ⚠️ 05 v1.0.41 DB-1 / DB-3, 01a v2.13 BD-1 (owner 2026-11-29 DESK-BUILD)
  const qr = (patch: Record<string, unknown> = {}) => ({
    mode_id: 'ep',
    name: 'Easypaisa',
    kind: 'static_qr',
    payment_class: 'digital',
    reference_required: true,
    is_active: true,
    sort_order: 2,
    authority_codes: [{ adapter_key: 'PRA', code: '3' }],
    wallet: 'easypaisa',
    ...patch,
  });
  const withModes = (...extra: Array<Record<string, unknown>>) => {
    const d = doc();
    d.payment_modes = [...(d.payment_modes as Array<Record<string, unknown>>), ...extra];
    return BillingSettings.parse(d);
  };

  it('[05 v1.0.41 DB-1; 01a BD-1] a static_qr mode needs a wallet, payment_class digital and reference_required', () => {
    expect(billingSettingsConfigIssue(withModes(qr()))).toBeNull();
    expect(billingSettingsConfigIssue(withModes(qr({ wallet: undefined })))).toEqual({ field: 'payment_modes.2.wallet' });
    expect(billingSettingsConfigIssue(withModes(qr({ payment_class: 'cash' })))).toEqual({ field: 'payment_modes.2.payment_class' });
    expect(billingSettingsConfigIssue(withModes(qr({ reference_required: false })))).toEqual({ field: 'payment_modes.2.reference_required' });
  });

  it('[05 v1.0.41 DB-1; 01a BD-1] a wallet only on a static_qr mode', () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    modes[1] = { ...modes[1], wallet: 'jazzcash' };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({ field: 'payment_modes.1.wallet' });
  });

  it('[05 v1.0.41 DB-1; 01a BD-1] one active static_qr mode per wallet (an inactive one does not count)', () => {
    expect(billingSettingsConfigIssue(withModes(qr(), qr({ mode_id: 'ep2' })))).toEqual({ field: 'payment_modes.3.wallet' });
    expect(billingSettingsConfigIssue(withModes(qr(), qr({ mode_id: 'ep2', is_active: false })))).toBeNull();
    expect(billingSettingsConfigIssue(withModes(qr(), qr({ mode_id: 'jc', wallet: 'jazzcash' }), qr({ mode_id: 'bk', wallet: 'bank_raast' })))).toBeNull();
  });

  it('[05 v1.0.41 DB-3; 01a BD-1] a reference_pattern must compile; ≤ 60 characters at parse', () => {
    const d = doc();
    const modes = d.payment_modes as Array<Record<string, unknown>>;
    modes[1] = { ...modes[1], reference_pattern: '^[A-Z0-9]{6}$' };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toBeNull();
    modes[1] = { ...modes[1], reference_pattern: '^[A-Z' };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({ field: 'payment_modes.1.reference_pattern' });
    modes[1] = { ...modes[1], reference_pattern: 'x'.repeat(61) };
    expect(issuePaths(PKR.safeParse(d))).toContain('payment_modes.1.reference_pattern');
  });

  it('[05 row A-2 H9-4] adapter_settings[key] is parsed by that key’s settingsSchema', () => {
    const d = doc();
    d.fiscal.adapter_settings = { PRA: {}, none: {} };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toBeNull();
    d.fiscal.adapter_settings = { PRA: { ntn: '1234567' } };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({
      field: 'fiscal.adapter_settings.PRA',
      reason: 'invalid',
    });
    d.fiscal.adapter_settings = { none: { x: 1 } };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({
      field: 'fiscal.adapter_settings.none',
      reason: 'invalid',
    });
  });

  it('[05 row A-2 H9-4] adapter_settings for a key with no settingsSchema is invalid', () => {
    const d = doc();
    d.fiscal.adapter_settings = { SRB: {} };
    expect(billingSettingsConfigIssue(BillingSettings.parse(d))).toEqual({
      field: 'fiscal.adapter_settings.SRB',
      reason: 'invalid',
    });
  });

  it('[05 row A-2 H9-4] the settings schemas are shared from fiscal-adapters/<key>.ts', () => {
    expect(FISCAL_ADAPTER_SETTINGS_SCHEMAS.none).toBe(NoneAdapterSettings);
    expect(FISCAL_ADAPTER_SETTINGS_SCHEMAS.PRA).toBe(PraAdapterSettings);
    expect(Object.keys(FISCAL_ADAPTER_SETTINGS_SCHEMAS).sort()).toEqual(['PRA', 'none']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// P0.9b: the built-in default document, the A-2 checks that read the catalog, the snapshot `billing` key.
// ---------------------------------------------------------------------------------------------------------------

describe('[05 P0.9b] built-in default document (A-1 (5); R-10, R-14, R-15)', () => {
  it('[05 row A-1 (5) R-10 R-15] minimal discount_reasons and petty_categories lists from the §4.4 examples', () => {
    const d = defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 });
    expect(d.discount_reasons.map((r) => r.code)).toEqual(['regular_customer', 'staff', 'owner_guest', 'complaint', 'other']);
    expect(d.petty_categories.map((c) => c.category_id)).toEqual(['supplies', 'utilities', 'staff_advance', 'transport', 'other']);
    expect(d.petty_categories.every((c) => c.is_active)).toBe(true);
  });

  it('[12 BL-5] [05 v1.0.99 BL-5] a new document fiscalizes every order type, delivery included', () => {
    const d = defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 });
    expect(d.fiscal.fiscalize_by_order_type).toEqual({ dine_in: true, takeaway: true, parking: true, delivery: true });
  });

  it('[05 row A-1 (5) R-14] invoice_prefix and receipt header / footer empty; the A-1 (3) defaults', () => {
    const d = defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 });
    expect(d.receipt.invoice_prefix).toBe('');
    expect(d.receipt.header_lines).toEqual([]);
    expect(d.receipt.footer_lines).toEqual([]);
    expect(d.receipt.show).toEqual({ tax_reg_no: true, address: true, phone: true, cashier: true, order_no: true, bill_no: true });
    expect(d.max_discount_pct).toBe(100);
    expect(d.open_bill_flag_minutes).toBe(240);
    expect(d.fiscal.stuck_after_ms).toBe(1_800_000);
    expect(d.variance_threshold_minor).toBe(10_000);
    expect(d.petty_cash_limit_minor).toBe(500_000);
    expect(d.fiscal.fiscalize_by_order_type.delivery).toBe(true); // ⚠️ Changed by 12 v1.4 (05 v1.0.99 BL-5; was Q17 false)
    expect(d.rate_overrides).toEqual([]);
  });

  it('[05 row A-1 (3)] jurisdiction PK for a PKR tenant, none otherwise; thresholds scale by the exponent', () => {
    expect(defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }).jurisdiction_id).toBe('PK');
    const jpy = defaultBillingSettings({ currency_code: 'JPY', currency_exponent: 0 });
    expect(jpy.jurisdiction_id).toBe('none');
    expect(jpy.variance_threshold_minor).toBe(100);
    expect(jpy.petty_cash_limit_minor).toBe(5_000);
  });

  it('[05 row A-2] the default document is a valid document with no A-2 config issue', () => {
    for (const currency of [
      { currency_code: 'PKR', currency_exponent: 2 },
      { currency_code: 'KWD', currency_exponent: 3 },
    ]) {
      const d = defaultBillingSettings(currency);
      expect(billingSettingsDocument(currency.currency_exponent).safeParse(d).success).toBe(true);
      expect(billingSettingsConfigIssue(d)).toBeNull();
    }
  });
});

describe('[05 P0.9b] A-2 checks that read the catalog (billingSettingsReferenceIssue)', () => {
  const PK_PB = {
    jurisdiction_id: 'PK-PB',
    adapter_key: 'PRA',
    currency_code: 'PKR',
    tax_reg_codes: ['NTN'],
    profile_taxes: [{ fiscal_category: 'restaurant_service', tax_code: 'PST' }],
    rate_integration_statuses: ['integrated'] as const,
  };
  const PK = { jurisdiction_id: 'PK', adapter_key: 'none', currency_code: 'PKR', tax_reg_codes: [], profile_taxes: [], rate_integration_statuses: [] };
  const classes = [
    { tax_class_id: 'tc1', is_archived: false, fiscal_category: 'restaurant_service' },
    { tax_class_id: 'tc2', is_archived: true, fiscal_category: null },
  ];
  const ctx = (o: Partial<Parameters<typeof billingSettingsReferenceIssue>[1]> = {}) => ({
    tenant_currency_code: 'PKR',
    jurisdiction: PK_PB,
    tax_classes: classes,
    ...o,
  });
  const valid = (): BillingSettings => PKR.parse({ ...doc(), jurisdiction_id: 'PK-PB' });

  it('[05 row A-2] a valid PK-PB document has no issue', () => {
    expect(billingSettingsReferenceIssue(valid(), ctx())).toBeNull();
  });

  it('[05 row A-2 C1] unknown jurisdiction_id → not_found', () => {
    expect(billingSettingsReferenceIssue(valid(), ctx({ jurisdiction: null }))).toEqual({ field: 'jurisdiction_id', reason: 'not_found' });
  });

  it('[05 #14c] a jurisdiction whose currency is not the tenant’s → currency_mismatch; none (NULL) never mismatches', () => {
    expect(billingSettingsReferenceIssue(valid(), ctx({ tenant_currency_code: 'EUR' }))).toEqual({
      field: 'jurisdiction_id',
      reason: 'currency_mismatch',
    });
    const none = { jurisdiction_id: 'none', adapter_key: 'none', currency_code: null, tax_reg_codes: [], profile_taxes: [], rate_integration_statuses: [] };
    const d = PKR.parse({ ...doc(), jurisdiction_id: 'none', receipt: { ...doc().receipt, tax_registrations: [] } });
    expect(billingSettingsReferenceIssue(d, ctx({ tenant_currency_code: 'EUR', jurisdiction: none }))).toBeNull();
  });

  it('[05 row A-2] the DB-free config issues come after the jurisdiction checks', () => {
    const d = valid();
    d.payment_modes[0]!.payment_class = 'digital';
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'payment_modes.0.payment_class' });
    expect(billingSettingsReferenceIssue(d, ctx({ jurisdiction: null }))).toEqual({ field: 'jurisdiction_id', reason: 'not_found' });
  });

  it('[05 row A-2 R-13 G-11] adapter ≠ none without default_pos_id → fiscal.default_pos_id; adapter none may omit it', () => {
    const d = valid();
    d.fiscal.default_pos_id = null;
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'fiscal.default_pos_id' });
    const pk = PKR.parse({ ...doc(), receipt: { ...doc().receipt, tax_registrations: [] } });
    pk.fiscal.default_pos_id = null;
    expect(billingSettingsReferenceIssue(pk, ctx({ jurisdiction: PK }))).toBeNull();
  });

  it('[05 row A-1 (3) J-5] adapter ≠ none: an active mode on a fiscalized order type needs a code for that adapter', () => {
    const d = valid();
    d.payment_modes[1]!.authority_codes = [{ adapter_key: 'OTHER', code: '9' }];
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'payment_modes.1.authority_codes' });
    d.payment_modes[1]!.is_active = false;
    expect(billingSettingsReferenceIssue(d, ctx())).toBeNull();
    const off = valid();
    off.payment_modes[1]!.authority_codes = [];
    off.fiscal.fiscalize_by_order_type = { dine_in: false, takeaway: false, parking: false, delivery: false };
    expect(billingSettingsReferenceIssue(off, ctx())).toBeNull();
  });

  it('[05 row A-2 R-36] fiscal.integration_status with no rate rows in the jurisdiction’s catalog → fiscal.integration_status', () => {
    const d = valid();
    d.fiscal.integration_status = 'not_integrated';
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'fiscal.integration_status' });
    // after the R-13 / J-5 fiscal checks, before the registration / tax-class references
    d.fiscal.default_pos_id = null;
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'fiscal.default_pos_id' });
    const later = valid();
    later.fiscal.integration_status = 'not_integrated';
    later.receipt.tax_registrations = [{ code: 'STRN', number: '2' }];
    expect(billingSettingsReferenceIssue(later, ctx())).toEqual({ field: 'fiscal.integration_status' });
    // a status the catalog has rows for passes
    expect(billingSettingsReferenceIssue(later, ctx({ jurisdiction: { ...PK_PB, rate_integration_statuses: ['integrated', 'not_integrated'] } }))).toEqual({
      field: 'receipt.tax_registrations.0.code',
      reason: 'not_found',
    });
    // no profile rows (none, PK): one tax at rate_bp, synthesized for both statuses (G-23) → never refused
    const pk = PKR.parse({ ...doc(), receipt: { ...doc().receipt, tax_registrations: [] } });
    pk.fiscal.integration_status = 'not_integrated';
    expect(billingSettingsReferenceIssue(pk, ctx({ jurisdiction: PK }))).toBeNull();
  });

  it('[05 row A-2 H9-5] a tax_registrations code not in the jurisdiction’s labels → not_found', () => {
    const d = valid();
    d.receipt.tax_registrations = [{ code: 'NTN', number: '1' }, { code: 'STRN', number: '2' }];
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'receipt.tax_registrations.1.code', reason: 'not_found' });
  });

  it('[05 row A-2 C1] unknown service_charge_tax_profile_id → not_found', () => {
    const d = valid();
    d.service_charge_tax_profile_id = 'tc-x';
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'service_charge_tax_profile_id', reason: 'not_found' });
    d.service_charge_tax_profile_id = 'tc1';
    expect(billingSettingsReferenceIssue(d, ctx())).toBeNull();
  });

  it('[05 row A-2 C1] an override with an unknown tax_class_id, or a tax_code not in that class’s profile list → not_found', () => {
    const override = { tax_class_id: 'tc1', tax_code: 'PST', payment_class: 'cash', integration_status: 'integrated', rate_bp: 1500, effective_from: '2026-03-01', notification_ref: null } as const;
    const d = valid();
    d.rate_overrides = [override];
    expect(billingSettingsReferenceIssue(d, ctx())).toBeNull();
    d.rate_overrides = [override, { ...override, tax_class_id: 'tc-x' }];
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'rate_overrides.1.tax_class_id', reason: 'not_found' });
    d.rate_overrides = [{ ...override, tax_code: 'TAX' }];
    expect(billingSettingsReferenceIssue(d, ctx())).toEqual({ field: 'rate_overrides.0.tax_code', reason: 'not_found' });
    // a jurisdiction with no profile rows (none, PK): every class has the one rate_bp tax
    const pk = PKR.parse({ ...doc(), receipt: { ...doc().receipt, tax_registrations: [] } });
    pk.rate_overrides = [{ ...override, tax_code: RATE_BP_TAX_CODE }];
    expect(billingSettingsReferenceIssue(pk, ctx({ jurisdiction: PK }))).toBeNull();
    pk.rate_overrides = [{ ...override, tax_code: 'PST' }];
    expect(billingSettingsReferenceIssue(pk, ctx({ jurisdiction: PK }))).toEqual({ field: 'rate_overrides.0.tax_code', reason: 'not_found' });
  });

  it('[05 row A-2] an active tax class whose fiscal_category has no profile row there → profile_missing with ids', () => {
    const many = [
      ...classes,
      { tax_class_id: 'tc4', is_archived: false, fiscal_category: null },
      { tax_class_id: 'tc3', is_archived: false, fiscal_category: 'alcohol' },
    ];
    expect(billingSettingsReferenceIssue(valid(), ctx({ tax_classes: many }))).toEqual({
      field: 'jurisdiction_id',
      reason: 'profile_missing',
      ids: ['tc3', 'tc4'],
    });
    // PK has no profile rows: one tax per class at rate_bp, nothing is missing
    const pk = PKR.parse({ ...doc(), receipt: { ...doc().receipt, tax_registrations: [] } });
    expect(billingSettingsReferenceIssue(pk, ctx({ jurisdiction: PK, tax_classes: many }))).toBeNull();
  });
});

describe('[05 P0.9b] snapshot receipt (G-3)', () => {
  it('[05 G-3] a null seed receipt_fiscal maps to a receipt with a null label and empty lists', () => {
    expect(snapshotReceipt(null)).toEqual({
      fiscal_number_label: null,
      tax_reg_labels: [],
      show_qr: false,
      qr_url_template: null,
      buyer_id_on_receipt: false,
    });
  });

  it('[05 G-3] a non-null receipt_fiscal is copied (fresh arrays)', () => {
    const r = { fiscal_number_label: 'PRA invoice no.', tax_reg_labels: [{ code: 'NTN', label: 'NTN' }], show_qr: true, qr_url_template: 'https://x/{fiscal_number}', buyer_id_on_receipt: true };
    const out = snapshotReceipt(r);
    expect(out).toEqual(r);
    expect(out.tax_reg_labels).not.toBe(r.tax_reg_labels);
  });
});

describe('[05 P0.9b] snapshot V4 optional `billing` key (A-1 (5))', () => {
  function billingKey() {
    const settings = defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 });
    return {
      ...settings,
      jurisdiction: {
        jurisdiction_id: 'PK',
        adapter_key: 'none',
        currency_code: 'PKR',
        currency_exponent: 2,
        rules: [
          {
            effective_from: '2000-01-01',
            prices_include_tax: false,
            rounding_step_minor: 100,
            rounding_mode: 'nearest',
            rounding_applies_to: 'all',
            mixed_class_rule: 'higher_rate',
            buyer_id: { threshold_minor: null, accepted_types: [] },
            receipt: snapshotReceipt(null),
            catch_up_window_ms: null,
            credit_support: 'credit_invoice',
            ref: null,
          },
        ],
      },
      tax_profiles: [
        {
          tax_class_id: 'tc1',
          taxes: [
            {
              seq: 1,
              tax_code: 'TAX',
              label: 'Sales tax',
              compound: false,
              rates: [{ payment_class: 'cash', integration_status: 'integrated', effective_from: '2000-01-01', rate_bp: 1600, ref: null }],
            },
          ],
        },
      ],
    };
  }

  it('[05 row A-1 (5) R29] a snapshot without `billing` parses (the hub uses its built-in defaults)', () => {
    const parsed = BranchConfigSnapshotSchemaV4.parse(aBranchConfig());
    expect(parsed.billing).toBeUndefined();
  });

  it('[05 row A-1 (5)] a snapshot with `billing` (settings, jurisdiction, tax_profiles) parses and keeps them', () => {
    const parsed = BranchConfigSnapshotSchemaV4.parse({ ...aBranchConfig(), billing: billingKey() });
    expect(parsed.billing?.jurisdiction.rules[0]?.rounding_step_minor).toBe(100);
    expect(parsed.billing?.tax_profiles[0]?.taxes[0]?.rates[0]?.rate_bp).toBe(1600);
    expect(parsed.billing?.discount_reasons).toHaveLength(5);
  });

  it('[05 v1.0.41 DB-1; 01a v2.13 BD-2] a mode may carry qr_image { sha256, content_type, data_base64 } or null; absent parses', () => {
    const b = billingKey();
    const qr_image = { sha256: 'a'.repeat(64), content_type: 'image/png', data_base64: 'iVBORw0KGgo=' };
    const withQr = { ...b, payment_modes: [{ ...b.payment_modes[0]!, qr_image }] };
    expect(BranchConfigSnapshotSchemaV4.parse({ ...aBranchConfig(), billing: withQr }).billing?.payment_modes[0]?.qr_image).toEqual(qr_image);
    const nullQr = { ...b, payment_modes: [{ ...b.payment_modes[0]!, qr_image: null }] };
    expect(BranchConfigSnapshotSchemaV4.parse({ ...aBranchConfig(), billing: nullQr }).billing?.payment_modes[0]?.qr_image).toBeNull();
    const gif = { ...b, payment_modes: [{ ...b.payment_modes[0]!, qr_image: { ...qr_image, content_type: 'image/gif' } }] };
    expect(BranchConfigSnapshotSchemaV4.safeParse({ ...aBranchConfig(), billing: gif }).success).toBe(false);
  });

  it('[05 row A-2 H16-10 #15] the snapshot parser accepts only higher_rate', () => {
    const b = billingKey();
    const proRata = { ...b, jurisdiction: { ...b.jurisdiction, rules: [{ ...b.jurisdiction.rules[0]!, mixed_class_rule: 'pro_rata' }] } };
    expect(BranchConfigSnapshotSchemaV4.safeParse({ ...aBranchConfig(), billing: proRata }).success).toBe(false);
  });

  it('[05 G-3] the snapshot rule carries `receipt` (label nullable), not the seed’s nullable receipt_fiscal', () => {
    const b = billingKey();
    const nullReceipt = { ...b, jurisdiction: { ...b.jurisdiction, rules: [{ ...b.jurisdiction.rules[0]!, receipt: null }] } };
    expect(BranchConfigSnapshotSchemaV4.safeParse({ ...aBranchConfig(), billing: nullReceipt }).success).toBe(false);
  });
});
