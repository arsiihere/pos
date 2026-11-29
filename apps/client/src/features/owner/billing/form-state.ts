import type { BillingDocument, PutBillingBody } from '../../../api/cloud-admin';
import { SERVICE_CHARGE_DEFAULT, type ServiceChargeDefault } from '@pos/events';
import { formatRupees, parseRupees } from '../money';

// 01a v2.7.1 §8.1 (05 row A-1 (6)): the Billing page's draft. The owner edits text; this module turns it into the
// document (or names the fields that fail) and maps the cloud's 422 / 400 answers onto the same fields. Every value the
// page does not edit (payment modes, discount reasons, petty categories, POS ids, rate overrides, adapter settings,
// rounding overrides) is carried from the loaded document unchanged, so a save never drops a part of it.
export const ORDER_TYPES = ['dine_in', 'takeaway', 'parking', 'delivery'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export const SHOW_KEYS = ['tax_reg_no', 'address', 'phone', 'cashier', 'order_no', 'bill_no'] as const;
export type ShowKey = (typeof SHOW_KEYS)[number];

export interface Draft {
  jurisdiction_id: string;
  service: Record<OrderType, string>;
  /** ⚠️ 05 v1.0.41 DB-6 / 01a v2.13 BD-3: a new dine-in bill opens with the service charge on ('on_dine_in') or off */
  service_default: ServiceChargeDefault;
  max_discount_pct: string;
  variance: string;
  petty: string;
  /** ⚠️ 05 v1.0.40 DG-4: the daily advance cap per person; blank = the default (Rs 5,000) */
  advance_cap: string;
  /** ⚠️ 05 v1.0.41 DB-9 / 01a v2.13 BD-3: the drawer limit for the cash-drop prompt; blank = the default (Rs 100,000) */
  drawer_drop: string;
  open_bill_flag_minutes: string;
  header: string;
  footer: string;
  address: string;
  phone: string;
  invoice_prefix: string;
  show: Record<ShowKey, boolean>;
  registrations: Record<string, string>;
  environment: 'sandbox' | 'production';
  integration_status: 'integrated' | 'not_integrated';
  default_pos_id: string;
  fiscalize: Record<OrderType, boolean>;
  /** ⚠️ 01a v2.13 BD-1 (05 v1.0.41 DB-2): "Tax rate %" per payment mode, by mode_id; blank = not set */
  tax_rates: Record<string, string>;
  /** ⚠️ 01a v2.13 BD-1 (05 v1.0.41 DB-1): the QR / wallet (`static_qr`) modes, edited here; every other mode is kept */
  qr_modes: QrModeDraft[];
  /** ⚠️ 01a v2.13 BD-3 (05 v1.0.41 DB-5): the counter card machines; none = the one default machine */
  machines: MachineDraft[];
}

export const WALLETS = ['easypaisa', 'jazzcash', 'bank_raast'] as const;
export type Wallet = (typeof WALLETS)[number];
type Mode = BillingDocument['payment_modes'][number];

export interface QrModeDraft {
  mode_id: string;
  name: string;
  wallet: Wallet;
  is_active: boolean;
}

export interface MachineDraft {
  machine_id: string;
  name: string;
  is_active: boolean;
}

/** ⚠️ 05 v1.0.41 DB-3: the card code rule the page shows for a card mode with no pattern of its own. */
export const CARD_CODE_RULE = '^[A-Z0-9]{6}$';

/** BD-1: a new QR / wallet method for `wallet`, its id the wallet (or `<wallet>_<n>` when taken). */
export function addQrMode(draft: Draft, base: BillingDocument, wallet: Wallet, name: string): Draft {
  const taken = new Set([...base.payment_modes.map((m) => m.mode_id), ...draft.qr_modes.map((m) => m.mode_id)]);
  let mode_id: string = wallet;
  for (let n = 2; taken.has(mode_id); n += 1) mode_id = `${wallet}_${n}`;
  return { ...draft, qr_modes: [...draft.qr_modes, { mode_id, name, wallet, is_active: true }] };
}

/** BD-3: a new card machine (`machine_<n>`, the first free number). */
export function addMachine(draft: Draft, name: string): Draft {
  const taken = new Set(draft.machines.map((m) => m.machine_id));
  let n = draft.machines.length + 1;
  while (taken.has(`machine_${n}`)) n += 1;
  return { ...draft, machines: [...draft.machines, { machine_id: `machine_${n}`, name, is_active: true }] };
}

/** BD-1 / BD-2: the QR / wallet modes as the document stores them (digital, reference required; codes and order kept). */
function qrModesOf(draft: Draft, base: BillingDocument, errors: FieldErrors): Mode[] {
  const stored = new Map(base.payment_modes.map((m) => [m.mode_id, m]));
  let next = Math.max(0, ...base.payment_modes.map((m) => m.sort_order)) + 1;
  return draft.qr_modes.map((q, i) => {
    if (q.name.trim() === '') errors[`qr_modes.${i}`] = 'invalid';
    const kept = stored.get(q.mode_id);
    return {
      ...(kept ?? { authority_codes: [], sort_order: next++ }),
      mode_id: q.mode_id,
      name: q.name.trim(),
      kind: 'static_qr',
      payment_class: 'digital',
      reference_required: true,
      is_active: q.is_active,
      wallet: q.wallet,
    } as Mode;
  });
}

const percent = (bp: number): string => String(bp / 100);

export function toDraft(doc: BillingDocument): Draft {
  return {
    jurisdiction_id: doc.jurisdiction_id,
    service: Object.fromEntries(ORDER_TYPES.map((o) => [o, percent(doc.service_charge_bp[o])])) as Record<OrderType, string>,
    service_default: doc.service_charge_default ?? SERVICE_CHARGE_DEFAULT,
    max_discount_pct: String(doc.max_discount_pct),
    variance: formatRupees(doc.variance_threshold_minor),
    petty: formatRupees(doc.petty_cash_limit_minor),
    advance_cap: doc.advance_daily_cap_minor === undefined ? '' : formatRupees(doc.advance_daily_cap_minor),
    drawer_drop: doc.drawer_drop_limit_minor === undefined ? '' : formatRupees(doc.drawer_drop_limit_minor),
    open_bill_flag_minutes: String(doc.open_bill_flag_minutes),
    header: doc.receipt.header_lines.join('\n'),
    footer: doc.receipt.footer_lines.join('\n'),
    address: doc.receipt.address ?? '',
    phone: doc.receipt.phone ?? '',
    invoice_prefix: doc.receipt.invoice_prefix,
    show: { ...doc.receipt.show },
    registrations: Object.fromEntries(doc.receipt.tax_registrations.map((r) => [r.code, r.number])),
    environment: doc.fiscal.environment,
    integration_status: doc.fiscal.integration_status,
    default_pos_id: doc.fiscal.default_pos_id ?? '',
    fiscalize: { ...doc.fiscal.fiscalize_by_order_type },
    qr_modes: doc.payment_modes
      .filter((m) => m.kind === 'static_qr')
      .map((m) => ({ mode_id: m.mode_id, name: m.name, wallet: m.wallet ?? 'easypaisa', is_active: m.is_active })),
    machines: (doc.card_machines ?? []).map((m) => ({ ...m })),
    tax_rates: Object.fromEntries(doc.payment_modes.map((m) => [m.mode_id, m.tax_rate_bp === undefined ? '' : percent(m.tax_rate_bp)])),
  };
}

/** ⚠️ 01a v2.13 BD-1: the input name of a payment mode's tax rate (the cloud's A-2 path). */
export const taxRateField = (index: number): string => `payment_modes.${index}.tax_rate_bp`;
/** BD-1: an active mode with no rate takes no payment (05 DB-2 (5)) — the page marks it "Set the tax rate". */
export const needsTaxRate = (m: { is_active: boolean }, text: string | undefined): boolean => m.is_active && (text ?? '').trim() === '';
export const TAX_RATE_MAX_BP = 10_000;

// The A-1 (3) service charge: 0 – 30 % in whole basis points (two decimals).
const PERCENT_RE = /^(\d+)(?:\.(\d{1,2}))?$/;
export function parsePercentBp(text: string): number | null {
  const m = PERCENT_RE.exec(text.trim());
  return m === null ? null : Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

const WHOLE_RE = /^\d{1,9}$/;
export const SERVICE_MAX_BP = 3000;
export const LINE_MAX_CHARS = 48;
export const LINES_MAX = 6;
export const PREFIX_MAX_CHARS = 6;

export function splitLines(text: string): string[] {
  return text === '' ? [] : text.split(/\r?\n/);
}

export type ErrorKey =
  | 'service_range'
  | 'whole'
  | 'money'
  | 'lines_count'
  | 'line_length'
  | 'prefix_length'
  | 'reference'
  | 'not_found'
  | 'currency_mismatch'
  | 'profile_missing'
  | 'integration_status'
  | 'tax_rate'
  | 'invalid';

export type FieldErrors = Record<string, ErrorKey>;

/** The input names the page shows; a cloud field path lands on the one it equals or sits under. */
export const SERVICE_FIELDS = ORDER_TYPES.map((o) => `service_charge_bp.${o}`);
export const REGISTRATION_PREFIX = 'receipt.tax_registrations.';
const FIELD_NAMES: readonly string[] = [
  'jurisdiction_id',
  // ⚠️ 01a v2.13 BD-3: a card machine row (`card_machines.N`)
  ...SERVICE_FIELDS,
  'service_charge_default',
  'max_discount_pct',
  'variance_threshold_minor',
  'petty_cash_limit_minor',
  'advance_daily_cap_minor',
  'drawer_drop_limit_minor',
  'open_bill_flag_minutes',
  'receipt.header_lines',
  'receipt.footer_lines',
  'receipt.address',
  'receipt.phone',
  'receipt.invoice_prefix',
  'fiscal.environment',
  'fiscal.integration_status',
  'fiscal.default_pos_id',
  ...ORDER_TYPES.map((o) => `fiscal.fiscalize_by_order_type.${o}`),
];

export function fieldFor(path: string): string | null {
  const direct = FIELD_NAMES.find((name) => path === name || path.startsWith(`${name}.`));
  // ⚠️ 01a v2.13 BD-3: `card_machines.N.<key>` lands on that machine's row
  const machine = /^card_machines\.(\d+)/.exec(path);
  if (direct === undefined && /^payment_modes\.\d+\.tax_rate_bp$/.test(path)) return path; // BD-1: the mode's rate input
  return direct ?? (machine === null ? null : `card_machines.${machine[1]}`);
}

/** The document without its wire parts (branch and version): what a PUT carries beside `expected_version`. */
export function documentOf(wire: BillingDocument): Omit<BillingDocument, 'branch_id' | 'version'> {
  const copy: Partial<BillingDocument> = { ...wire };
  delete copy.branch_id;
  delete copy.version;
  return copy as Omit<BillingDocument, 'branch_id' | 'version'>;
}

export type Built = { ok: true; body: Omit<PutBillingBody, 'expected_version'> } | { ok: false; errors: FieldErrors };

export function build(draft: Draft, base: BillingDocument): Built {
  const errors: FieldErrors = {};
  const service = {} as Record<OrderType, number>;
  for (const o of ORDER_TYPES) {
    const bp = parsePercentBp(draft.service[o]);
    if (bp === null || bp > SERVICE_MAX_BP) errors[`service_charge_bp.${o}`] = 'service_range';
    else service[o] = bp;
  }
  const whole = (text: string, name: string): number => {
    if (!WHOLE_RE.test(text.trim())) {
      errors[name] = 'whole';
      return 0;
    }
    return Number(text.trim());
  };
  const maxDiscount = whole(draft.max_discount_pct, 'max_discount_pct');
  const openBill = whole(draft.open_bill_flag_minutes, 'open_bill_flag_minutes');
  const money = (text: string, name: string): number => {
    const parsed = parseRupees(text);
    if (!parsed.ok) {
      errors[name] = 'money';
      return 0;
    }
    return parsed.value;
  };
  const variance = money(draft.variance, 'variance_threshold_minor');
  const petty = money(draft.petty, 'petty_cash_limit_minor');
  const advanceCap = draft.advance_cap.trim() === '' ? undefined : money(draft.advance_cap, 'advance_daily_cap_minor');
  const drawerDrop = draft.drawer_drop.trim() === '' ? undefined : money(draft.drawer_drop, 'drawer_drop_limit_minor');
  const header = splitLines(draft.header);
  const footer = splitLines(draft.footer);
  for (const [name, lines] of [['receipt.header_lines', header], ['receipt.footer_lines', footer]] as const) {
    if (lines.length > LINES_MAX) errors[name] = 'lines_count';
    else if (lines.some((l) => l.length > LINE_MAX_CHARS)) errors[name] = 'line_length';
  }
  if (draft.invoice_prefix.length > PREFIX_MAX_CHARS) errors['receipt.invoice_prefix'] = 'prefix_length';
  // ⚠️ 01a v2.13 BD-1 / BD-3: the QR / wallet modes (in their stored place) and the card machines
  const qrModes = qrModesOf(draft, base, errors);
  draft.machines.forEach((m, i) => {
    if (m.name.trim() === '') errors[`card_machines.${i}`] = 'invalid';
  });
  const qrById = new Map(qrModes.map((m) => [m.mode_id, m]));
  const composed = [
    ...base.payment_modes.filter((m) => m.kind !== 'static_qr' || qrById.has(m.mode_id)).map((m) => qrById.get(m.mode_id) ?? m),
    ...qrModes.filter((m) => !base.payment_modes.some((b) => b.mode_id === m.mode_id)),
  ];
  // BD-1: a mode's "Tax rate %" (0 – 100, stored as bp); blank leaves the rate not set
  const payment_modes = composed.map((m, i) => {
    const rest = { ...m };
    delete rest.tax_rate_bp;
    const typed = (draft.tax_rates[m.mode_id] ?? '').trim();
    if (typed === '') return rest;
    const bp = parsePercentBp(typed);
    if (bp === null || bp > TAX_RATE_MAX_BP) {
      errors[taxRateField(i)] = 'tax_rate';
      return rest;
    }
    return { ...rest, tax_rate_bp: bp };
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const document = documentOf(base);
  delete document.advance_daily_cap_minor;
  delete document.card_machines;
  const machines = draft.machines.map((m) => ({ machine_id: m.machine_id, name: m.name.trim(), is_active: m.is_active }));
  // DB-6: absent = 'off'; the key is written once the owner picks 'on_dine_in' (or the loaded document had it)
  const keepDefault = draft.service_default !== SERVICE_CHARGE_DEFAULT || base.service_charge_default !== undefined;
  delete document.service_charge_default;
  delete document.drawer_drop_limit_minor;
  // A registration the page shows is replaced by the typed number (blank removes it); the others stay as loaded.
  const registrations: BillingDocument['receipt']['tax_registrations'] = [];
  const seen = new Set<string>();
  for (const r of base.receipt.tax_registrations) {
    seen.add(r.code);
    const typed = draft.registrations[r.code];
    if (typed === undefined) registrations.push(r);
    else if (typed.trim() !== '') registrations.push({ code: r.code, number: typed.trim() });
  }
  for (const [code, typed] of Object.entries(draft.registrations)) {
    if (!seen.has(code) && typed.trim() !== '') registrations.push({ code, number: typed.trim() });
  }
  return {
    ok: true,
    body: {
      ...document,
      jurisdiction_id: draft.jurisdiction_id,
      payment_modes,
      service_charge_bp: service,
      ...(keepDefault ? { service_charge_default: draft.service_default } : {}),
      max_discount_pct: maxDiscount,
      variance_threshold_minor: variance,
      petty_cash_limit_minor: petty,
      ...(advanceCap === undefined ? {} : { advance_daily_cap_minor: advanceCap }),
      ...(machines.length === 0 && base.card_machines === undefined ? {} : { card_machines: machines }),
      ...(drawerDrop === undefined ? {} : { drawer_drop_limit_minor: drawerDrop }),
      open_bill_flag_minutes: openBill,
      receipt: {
        ...base.receipt,
        header_lines: header,
        footer_lines: footer,
        address: draft.address.trim() === '' ? null : draft.address,
        phone: draft.phone.trim() === '' ? null : draft.phone,
        invoice_prefix: draft.invoice_prefix,
        show: { ...draft.show },
        tax_registrations: registrations,
      },
      fiscal: {
        ...base.fiscal,
        environment: draft.environment,
        integration_status: draft.integration_status,
        default_pos_id: draft.default_pos_id === '' ? null : draft.default_pos_id,
        fiscalize_by_order_type: { ...draft.fiscalize },
      },
    },
  };
}

// 01a §6.25 / 05 A-2: `422 CONFIG_REFERENCE_INVALID { field, reason? }` names a document path. A path with an input
// maps to it; any other (a payment mode, an adapter setting, a rate override) is `unmapped` and the page names it.
const REASONS: Record<string, ErrorKey> = {
  not_found: 'not_found',
  currency_mismatch: 'currency_mismatch',
  profile_missing: 'profile_missing',
  invalid: 'invalid',
};

export function referenceError(details: Record<string, unknown>): { field: string | null; path: string; key: ErrorKey } {
  const path = typeof details['field'] === 'string' ? details['field'] : '';
  const reason = typeof details['reason'] === 'string' ? details['reason'] : '';
  const field = fieldFor(path);
  // R-36: no catalog rate row for the chosen integration status has its own text.
  const key = path === 'fiscal.integration_status' ? 'integration_status' : (REASONS[reason] ?? 'reference');
  return { field, path, key };
}

/** C6: a `400 VALIDATION_FAILED` lists `issues[{ path }]`; each path with an input lands on it. */
export function validationErrors(details: Record<string, unknown>): FieldErrors {
  const issues = details['issues'];
  const found: FieldErrors = {};
  if (!Array.isArray(issues)) return found;
  for (const issue of issues as { path?: unknown }[]) {
    const field = typeof issue.path === 'string' ? fieldFor(issue.path) : null;
    if (field !== null) found[field] = field.startsWith('service_charge_bp') ? 'service_range' : 'invalid';
  }
  return found;
}

/** The names of the fields that differ from the loaded document, for the unsaved-changes guard. */
export function changedFields(draft: Draft, doc: BillingDocument): string[] {
  const base = toDraft(doc);
  return (Object.keys(base) as (keyof Draft)[]).filter((k) => JSON.stringify(base[k]) !== JSON.stringify(draft[k])).map(String);
}
