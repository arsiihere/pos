import type { BillingDocument, PutBillingBody } from '../../../api/cloud-admin';
import { CARD_CHECK_AT_DAY_CLOSE_DEFAULT, SERVICE_CHARGE_SCOPE_ABSENT, serviceChargeSetting } from '@pos/events';
import { formatRupees, parseRupees } from '../money';

// 01a v2.7.1 §8.1 (05 row A-1 (6)): the Billing page's draft. The owner edits text; this module turns it into the
// document (or names the fields that fail) and maps the cloud's 422 / 400 answers onto the same fields. Every value the
// page does not edit (payment modes other than QR / card, petty categories but their tick "Goods", POS ids, rate overrides, adapter settings,
// rounding overrides) is carried from the loaded document unchanged, so a save never drops a part of it.
export const ORDER_TYPES = ['dine_in', 'takeaway', 'parking', 'delivery'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export const SHOW_KEYS = ['tax_reg_no', 'address', 'phone', 'cashier', 'order_no', 'bill_no'] as const;
export type ShowKey = (typeof SHOW_KEYS)[number];

export interface Draft {
  jurisdiction_id: string;
  /** ⚠️ 05 v1.0.50 S7: the branch's ONE service charge setting — on / off, and one rate (percent text) for every bill */
  service_on: boolean;
  service_rate: string;
  /** ⚠️ 05 v1.0.67 SM-1: which bills get it — every bill | dine-in only */
  service_scope: 'every_bill' | 'dine_in';
  max_discount_pct: string;
  variance: string;
  petty: string;
  /** ⚠️ 15 v0.3 O-30: the petty cash categories that are money for goods, by category_id */
  petty_goods: string[];
  /** ⚠️ 05 v1.0.40 DG-4: the daily advance cap per person; blank = the default (Rs 5,000) */
  advance_cap: string;
  /** ⚠️ 05 v1.0.41 DB-9 / 01a v2.13 BD-3: the drawer limit for the cash-drop prompt; blank = the default (Rs 100,000) */
  drawer_drop: string;
  /** ⚠️ 05 v1.0.114 BD-2: above this a bill asks for the buyer's details; blank = the tax rule's amount */
  buyer_limit: string;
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
  /** ⚠️ 05 v1.0.50 S1: the card methods (`card`-kind modes, "Card · HBL"), edited here like the QR ones (replaces the
   *  BD-3 card machines: card machines are not a product concept) */
  card_modes: CardModeDraft[];
  /** ⚠️ 05 v1.0.50 S1: "Check card totals at day close" (`card_check_at_day_close`; absent = on) */
  card_check: boolean;
  /** ⚠️ 01a v2.20 ST-4 (QA27 #11): the discount reasons, edited here; `code` null = a reason added in this edit */
  discount_reasons: ReasonDraft[];
}

export interface ReasonDraft {
  code: string | null;
  label: string;
}

/** ⚠️ 01a v2.20 ST-4: 1–10 reasons of 1–30 characters. */
export const REASONS_MAX = 10;
export const REASON_MAX_CHARS = 30;
const CODE_MAX_CHARS = 40;

/** ⚠️ 01a v2.20 ST-4: a new reason's code from its label — lower case, other characters → `_`, ≤ 40, `reason` if empty. */
export function reasonCode(label: string, taken: ReadonlySet<string>): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, CODE_MAX_CHARS).replace(/_+$/, '') || 'reason';
  let code = base;
  for (let n = 2; taken.has(code); n += 1) code = `${base}_${n}`;
  return code;
}

/** ⚠️ 01a v2.20 ST-4: the reasons as the document stores them. A stored code never changes; a new reason's code is not
 * taken by any reason stored or removed in this edit. */
function reasonsOf(draft: Draft, base: BillingDocument, errors: FieldErrors): BillingDocument['discount_reasons'] {
  const rows = draft.discount_reasons.map((r) => ({ code: r.code, label: r.label.trim() }));
  if (rows.length < 1 || rows.length > REASONS_MAX) errors['discount_reasons'] = 'reasons_count';
  else if (rows.some((r) => r.label.length < 1 || r.label.length > REASON_MAX_CHARS)) errors['discount_reasons'] = 'reason_length';
  else if (new Set(rows.map((r) => r.label.toLowerCase())).size !== rows.length) errors['discount_reasons'] = 'reasons_duplicate';
  const taken = new Set([...base.discount_reasons.map((r) => r.code), ...rows.flatMap((r) => (r.code === null ? [] : [r.code]))]);
  return rows.map((r) => {
    if (r.code !== null) return { code: r.code, label: r.label };
    const code = reasonCode(r.label, taken);
    taken.add(code);
    return { code, label: r.label };
  });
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

/** ⚠️ 05 v1.0.50 S1: a card method; `pattern` '' = the card code rule (CARD_CODE_RULE) */
export interface CardModeDraft {
  mode_id: string;
  name: string;
  pattern: string;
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

/** ⚠️ 05 v1.0.50 S1: a new card method, its id `card` (or `card_<n>` when taken); the card code rule until a pattern is typed. */
export function addCardMode(draft: Draft, base: BillingDocument, name: string): Draft {
  const taken = new Set([...base.payment_modes.map((m) => m.mode_id), ...draft.qr_modes.map((m) => m.mode_id), ...draft.card_modes.map((m) => m.mode_id)]);
  let mode_id = 'card';
  for (let n = 2; taken.has(mode_id); n += 1) mode_id = `card_${n}`;
  return { ...draft, card_modes: [...draft.card_modes, { mode_id, name, pattern: '', is_active: true }] };
}

/** ⚠️ 05 v1.0.50 S1: the card methods as the document stores them (digital, reference required; codes and order kept). */
function cardModesOf(draft: Draft, base: BillingDocument, next: number, errors: FieldErrors): Mode[] {
  const stored = new Map(base.payment_modes.map((m) => [m.mode_id, m]));
  return draft.card_modes.map((c, i) => {
    if (c.name.trim() === '') errors[`card_modes.${i}`] = 'invalid';
    const pattern = c.pattern.trim();
    if (pattern !== '' && !compiles(pattern)) errors[`card_modes.${i}.pattern`] = 'invalid';
    const kept = stored.get(c.mode_id);
    const mode = {
      ...(kept ?? { authority_codes: [], sort_order: next++ }),
      mode_id: c.mode_id,
      name: c.name.trim(),
      kind: 'card',
      payment_class: kept?.payment_class ?? 'digital',
      reference_required: kept?.reference_required ?? true,
      is_active: c.is_active,
    } as Mode;
    delete mode.reference_pattern;
    return pattern === '' ? mode : { ...mode, reference_pattern: pattern };
  });
}

function compiles(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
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
    // ⚠️ 05 v1.0.50 S7 (R29: an old per-order-type document reads as on = on_dine_in, rate = the dine-in rate)
    service_on: serviceChargeSetting(doc).on,
    service_rate: percent(serviceChargeSetting(doc).rate_bp),
    service_scope: serviceChargeSetting(doc).scope,
    max_discount_pct: String(doc.max_discount_pct),
    variance: formatRupees(doc.variance_threshold_minor),
    petty: formatRupees(doc.petty_cash_limit_minor),
    petty_goods: doc.petty_categories.filter((c) => c.for_goods === true).map((c) => c.category_id),
    advance_cap: doc.advance_daily_cap_minor === undefined ? '' : formatRupees(doc.advance_daily_cap_minor),
    drawer_drop: doc.drawer_drop_limit_minor === undefined ? '' : formatRupees(doc.drawer_drop_limit_minor),
    buyer_limit: doc.buyer_id_threshold_minor === undefined ? '' : formatRupees(doc.buyer_id_threshold_minor),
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
    card_modes: doc.payment_modes.filter((m) => m.kind === 'card').map((m) => ({ mode_id: m.mode_id, name: m.name, pattern: m.reference_pattern ?? '', is_active: m.is_active })),
    card_check: doc.card_check_at_day_close ?? CARD_CHECK_AT_DAY_CLOSE_DEFAULT,
    tax_rates: Object.fromEntries(doc.payment_modes.map((m) => [m.mode_id, m.tax_rate_bp === undefined ? '' : percent(m.tax_rate_bp)])),
    discount_reasons: doc.discount_reasons.map((r) => ({ code: r.code, label: r.label })),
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
  | 'reasons_count'
  | 'reason_length'
  | 'reasons_duplicate'
  | 'invalid';

export type FieldErrors = Record<string, ErrorKey>;

/** The input names the page shows; a cloud field path lands on the one it equals or sits under. */
// ⚠️ 05 v1.0.50 S7: one rate field and one switch
export const SERVICE_FIELDS = ['service_charge_bp'];
export const REGISTRATION_PREFIX = 'receipt.tax_registrations.';
const FIELD_NAMES: readonly string[] = [
  'jurisdiction_id',
  ...SERVICE_FIELDS,
  'service_charge_on',
  'service_charge_scope', // ⚠️ 05 v1.0.67 SM-1
  'card_check_at_day_close', // ⚠️ 05 v1.0.50 S1
  'max_discount_pct',
  'discount_reasons', // ⚠️ 01a v2.20 ST-4
  'variance_threshold_minor',
  'petty_cash_limit_minor',
  'advance_daily_cap_minor',
  'drawer_drop_limit_minor',
  'buyer_id_threshold_minor',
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
  if (direct === undefined && /^payment_modes\.\d+\.tax_rate_bp$/.test(path)) return path; // BD-1: the mode's rate input
  return direct ?? null;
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
  // ⚠️ 05 v1.0.50 S7: one rate
  const serviceBp = parsePercentBp(draft.service_rate);
  if (serviceBp === null || serviceBp > SERVICE_MAX_BP) errors['service_charge_bp'] = 'service_range';
  const service = serviceBp ?? 0;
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
  const buyerLimit = draft.buyer_limit.trim() === '' ? undefined : money(draft.buyer_limit, 'buyer_id_threshold_minor');
  if (buyerLimit !== undefined && buyerLimit < 1) errors['buyer_id_threshold_minor'] = 'money'; // the contract's least is 1
  const drawerDrop = draft.drawer_drop.trim() === '' ? undefined : money(draft.drawer_drop, 'drawer_drop_limit_minor');
  const header = splitLines(draft.header);
  const footer = splitLines(draft.footer);
  for (const [name, lines] of [['receipt.header_lines', header], ['receipt.footer_lines', footer]] as const) {
    if (lines.length > LINES_MAX) errors[name] = 'lines_count';
    else if (lines.some((l) => l.length > LINE_MAX_CHARS)) errors[name] = 'line_length';
  }
  if (draft.invoice_prefix.length > PREFIX_MAX_CHARS) errors['receipt.invoice_prefix'] = 'prefix_length';
  // ⚠️ 01a v2.13 BD-1: the QR / wallet modes and ⚠️ 05 v1.0.50 S1 the card methods, each in its stored place; new ones
  // after the stored modes (QR first, then card)
  const qrModes = qrModesOf(draft, base, errors);
  const nextSort = Math.max(0, ...base.payment_modes.map((m) => m.sort_order), ...qrModes.map((m) => m.sort_order)) + 1;
  const cardModes = cardModesOf(draft, base, nextSort, errors);
  const editedById = new Map([...qrModes, ...cardModes].map((m) => [m.mode_id, m]));
  const edited = (m: Mode) => m.kind === 'static_qr' || m.kind === 'card';
  const composed = [
    ...base.payment_modes.filter((m) => !edited(m) || editedById.has(m.mode_id)).map((m) => editedById.get(m.mode_id) ?? m),
    ...qrModes.filter((m) => !base.payment_modes.some((b) => b.mode_id === m.mode_id)),
    ...cardModes.filter((m) => !base.payment_modes.some((b) => b.mode_id === m.mode_id)),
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
  const discount_reasons = reasonsOf(draft, base, errors);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const document = documentOf(base);
  delete document.advance_daily_cap_minor;
  // ⚠️ 05 v1.0.50 S1: an old document's card machines are not saved back (R29: the hub ignores them); the card check is
  // written once the owner turns it off (or the loaded document had the key)
  delete (document as { card_machines?: unknown }).card_machines;
  const keepCardCheck = draft.card_check !== CARD_CHECK_AT_DAY_CLOSE_DEFAULT || base.card_check_at_day_close !== undefined;
  delete document.card_check_at_day_close;
  // ⚠️ 05 v1.0.50 S7: the one switch replaces DB-6's dine-in default (an old document's key is dropped on save)
  delete document.service_charge_default;
  delete document.drawer_drop_limit_minor;
  delete document.buyer_id_threshold_minor;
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
      service_charge_on: draft.service_on,
      // ⚠️ 05 v1.0.67 SM-1: an old document without the key stays without it until the owner picks "Dine-in only" (R29)
      ...(draft.service_scope !== SERVICE_CHARGE_SCOPE_ABSENT || base.service_charge_scope !== undefined ? { service_charge_scope: draft.service_scope } : {}),
      max_discount_pct: maxDiscount,
      discount_reasons,
      variance_threshold_minor: variance,
      petty_cash_limit_minor: petty,
      // ⚠️ 15 v0.3 O-30: an untouched category stays as it is stored
      petty_categories: base.petty_categories.map((c) => ((c.for_goods === true) === draft.petty_goods.includes(c.category_id) ? c : { ...c, for_goods: draft.petty_goods.includes(c.category_id) })),
      ...(advanceCap === undefined ? {} : { advance_daily_cap_minor: advanceCap }),
      ...(keepCardCheck ? { card_check_at_day_close: draft.card_check } : {}),
      ...(drawerDrop === undefined ? {} : { drawer_drop_limit_minor: drawerDrop }),
      ...(buyerLimit === undefined ? {} : { buyer_id_threshold_minor: buyerLimit }),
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
  // the ticks are a set: tapped in another order they are the same (QA P8B-21)
  const now: Draft = { ...draft, petty_goods: doc.petty_categories.map((c) => c.category_id).filter((id) => draft.petty_goods.includes(id)) };
  return (Object.keys(base) as (keyof Draft)[]).filter((k) => JSON.stringify(base[k]) !== JSON.stringify(now[k])).map(String);
}
