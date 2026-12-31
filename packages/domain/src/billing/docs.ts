import type { SupplierDay } from '../suppliers/day.js';
import type { Doc, DocBlock } from '../print.js';
import { kvBlocks } from '../print-layout.js';
import type {
  FiscalCreditInvoiceFields,
  FiscalInvoiceFields,
  FiscalInvoiceTax,
  FiscalSaleInvoiceFields,
} from './fiscal-snapshot.js';
import { isFiscalized } from './fiscal-snapshot.js';
import type { ShiftRiderMoney } from './shift-cash.js';
import { groupByPartOf } from '../kds.js';
import type { PAYMENT_CLASSES } from './types.js';

// 05 §3.16, B17, B21, B29, §6.26; §11 task 4a: pure Doc builders over 03c's Doc / DocBlock (print.ts, unchanged).
// They lay out the numbers they are given: no tax, rounding, due or total is computed here (§3.5 is compute.ts's).
// The only arithmetic is summing the tax rows that share one (label, rate, class) into the one printed row (#34).
// Money is formatted with the currency exponent (row F-6), never an assumed 100. Browser-safe, 0 statements.
// Task 4b (rows P-3 / P-5; R-11 / G-2, G-24, G-25): the receipt / reprint / credit note take the invoice's fiscal state
// (PENDING / the number + QR / NOT ISSUED, B21); the receipt carries the buyer block as the fill block
// `{ fill: 'buyer_id', ref: invoice_id, last4 }`, filled at send by 03c's worker through 05's filler (B19: the full ID
// never enters a Doc, so never `print_jobs.payload`); a credit note prints only the last 4 (Q-3); inclusive prices
// print the tax inside the menu prices as a memo block, so the printed lines add up.

type PaymentClass = (typeof PAYMENT_CLASSES)[number];

// ---------------------------------------------------------------------------------------------------- formatting

/** Minor units → "5,996.00" with `exponent` decimals (F-6). */
export function formatMinor(amount_minor: number, exponent: number): string {
  if (!Number.isSafeInteger(amount_minor)) throw new RangeError(`not an integer amount: ${amount_minor}`);
  if (!Number.isInteger(exponent) || exponent < 0) throw new RangeError(`invalid currency exponent ${exponent}`);
  const sign = amount_minor < 0 ? '-' : '';
  const digits = String(Math.abs(amount_minor)).padStart(exponent + 1, '0');
  const whole = digits.slice(0, digits.length - exponent);
  const frac = digits.slice(digits.length - exponent);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (exponent > 0 ? `.${frac}` : '');
}

/**
 * ⚠️ 05 v1.0.41 DB-17, 03c v1.0.17 SL-4 (README P4): money on paper — whole units, comma-grouped ("6,624"); the
 * decimals only when the value has them ("913.60", a tax or rounding row). `signed` prints a `+` on a positive value.
 */
export function formatMoney(amount_minor: number, exponent: number, o: { signed?: boolean } = {}): string {
  const full = formatMinor(amount_minor, exponent);
  const whole = exponent > 0 && amount_minor % 10 ** exponent === 0 ? full.slice(0, full.length - exponent - 1) : full;
  return o.signed === true && amount_minor > 0 ? `+${whole}` : whole;
}

/** ⚠️ 05 v1.0.67 SM-9 (system map B10.4): a sale invoice's number as the hub writes it (B13) — the receipt prefix, "S",
 *  six digits ("QB" → "QBS000001"); the owner's preview shows the same. ONE place. */
export function saleInvoiceRef(prefix: string, number: number): string {
  return `${prefix}S${String(number).padStart(6, '0')}`;
}

/** ⚠️ 05 v1.0.54 R5-53: the day report's number as everyone reads it — "DR-0001" (title, screen, file name). */
export function dayReportNo(z_no: number): string {
  return `DR-${String(z_no).padStart(4, '0')}`;
}

/** DB-17: the currency as printed before a total — `Rs` for PKR, else the ISO code. */
export function currencyText(currency_code: string): string {
  return currency_code === 'PKR' ? 'Rs' : currency_code;
}

/** Basis points → "16%", "16.5%". */
export function formatRateBp(rate_bp: number): string {
  const whole = Math.trunc(rate_bp / 100);
  const frac = String(Math.abs(rate_bp % 100)).padStart(2, '0').replace(/0+$/, '');
  return frac === '' ? `${whole}%` : `${whole}.${frac}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1:22 PM", branch-local. */
function clockText(at: number, utc_offset_ms: number): string {
  const d = new Date(at + utc_offset_ms);
  const h = d.getUTCHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** ⚠️ 05 v1.0.62 QA9-3 (R9-3): the counter's reason on the slip (DIFF_REASONS, the desk's words); an unknown code as is */
const DIFF_REASON_TEXT: Readonly<Record<string, string>> = {
  change: 'Wrong change given',
  petty: 'Petty cash not written',
  card_as_cash: 'Card entered as cash',
  unknown: "Don't know",
  count_again: 'Count again',
};
const diffReasonText = (code: string): string => DIFF_REASON_TEXT[code] ?? code;
/** ⚠️ 05 v1.0.62 QA9-3 (R9-3): a difference's side, the ruling's words ("Extra Rs 62" / "Short Rs 10") */
const extraShort = (amount_minor: number): string => (amount_minor >= 0 ? 'Extra' : 'Short');

/** ⚠️ 05 v1.0.62 QA9-20 (R9-20): " 9:00 AM-1:30 PM" / " 2:05 PM-open"; nothing on a report without times (R29) */
function shiftTimes(sh: { opened_at?: number; closed_at?: number | null }, utc_offset_ms: number): string {
  if (sh.opened_at === undefined) return '';
  return ` ${clockText(sh.opened_at, utc_offset_ms)}-${sh.closed_at == null ? 'open' : clockText(sh.closed_at, utc_offset_ms)}`;
}

/** "19 Nov 2026", branch-local. */
function dayText(at: number, utc_offset_ms: number): string {
  const d = new Date(at + utc_offset_ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "19 Nov 2026 1:22 PM", branch-local. */
function dateTime(at: number, utc_offset_ms: number): string {
  return `${dayText(at, utc_offset_ms)} ${clockText(at, utc_offset_ms)}`;
}

const CLASS_LABEL: Record<PaymentClass, string> = { cash: 'cash', digital: 'card' };

// ------------------------------------------------------------------------------------------------------ context

/** B29: the owner's receipt template (billing settings `receipt`, row A-1 (3)). */
export interface DocTemplate {
  header_lines: readonly string[];
  footer_lines: readonly string[];
  show: { tax_reg_no: boolean; address: boolean; phone: boolean; cashier: boolean; order_no: boolean; bill_no: boolean };
  address: string | null;
  phone: string | null;
  /** ⚠️ 03c v1.0.17 SL-3: print the printer-stored logo on top (`FS p 1 0`); absent = off (the default) */
  logo?: boolean;
}

export interface DocContext {
  width_cols: 32 | 48;
  /** `currencyExponent(currency_code)` (row F-6); the snapshot's `billing.jurisdiction.currency_exponent`. */
  currency_exponent: number;
  /** hub time's offset: dates print branch-local. */
  utc_offset_ms: number;
  branch_name: string;
  template: DocTemplate;
}

/** A tax row as printed: one per (label, rate, payment class). */
export interface DocTaxRow {
  label: string;
  rate_bp: number;
  payment_class: PaymentClass;
  tax_minor: number;
  /** ⚠️ 05 v1.0.67 SM-10 (B10.5): the methods that paid a digital row ("Easypaisa", "card/Easypaisa"); absent = "card" */
  method?: string;
}

export interface DocLine {
  name: string;
  units: number;
  unit_price_minor: number;
  amount_minor: number;
  /** 05 v1.0.33 §3.16 (STAB-5): the first part of a split line (02b v1.0.20); absent / null = not split */
  part_of?: string | null;
  /** ⚠️ 05 v1.0.54 QA5-52: a person's fractional share of the line ("1/2"), printed instead of `units` */
  units_text?: string;
  /** ⚠️ 05 v1.0.69 DQ2-1: the line's plain options (02b `options_json`, per unit), printed under it by name; absent = none */
  options?: readonly DocLineOption[];
  /** ⚠️ 03c v1.0.35 PQ24-16 (05 v1.0.88 QA24-16): a comped line (02b `comped_units` > 0) — its 0 amount prints "Free" */
  free?: boolean;
}

/**
 * ⚠️ 03c v1.0.35 PQ24-16 (05 v1.0.88 QA24-16): THE amount text of a paper's line — "Free" for a comped line with nothing
 * to pay (never a bare "0" beside a dish: QAS000004 "1 Paye 0"), else the money. A deal's part (0 too, not comped) keeps
 * its 0 under its deal. Every paper line reads it: the receipt, its reprint, the check bill.
 */
export function lineAmountText(l: Pick<DocLine, 'amount_minor' | 'free'>, money: (minor: number) => string): string {
  return l.free === true && l.amount_minor === 0 ? 'Free' : money(l.amount_minor);
}

/** ⚠️ 05 v1.0.69 DQ2-1: a plain option of a line as ordered — its name and how many per unit. */
export interface DocLineOption {
  name: string;
  quantity: number;
}

/**
 * ⚠️ 05 v1.0.69 DQ2-1 (lead 2026-12-06, dine-in QA2 D2-18 / D1-7): THE one text of a line's plain options, by NAME only
 * — "+ Add butter", "+ 2 x Extra chutney" (more than one per unit; ASCII, PC437-safe) — never an amount: the line's
 * amount already includes a priced option. The desk bill column, the check bill, the receipt (and its reprint) and the
 * credit note all read this.
 */
export function optionLines(options: readonly DocLineOption[] | null | undefined): string[] {
  return (options ?? []).map((o) => `+ ${o.quantity > 1 ? `${o.quantity} x ` : ''}${o.name}`);
}

/**
 * 05 v1.0.33 §3.16 (STAB-5): printed lines with the same `part_of`, name, unit price and amount per part are one row at
 * the first part's place — the amount the parts' sum, the units their count ("Karahi  5,750" / "  5 x 1,150"). Sums of
 * the stored integers only; a line without `part_of` stays a row of its own.
 */
export function groupDocLines(lines: readonly DocLine[]): DocLine[] {
  const keyOf = (l: DocLine): string | null =>
    l.part_of === undefined || l.part_of === null ? null : JSON.stringify([l.part_of, l.name, l.unit_price_minor, l.units, l.amount_minor, optionLines(l.options)]);
  return groupByPartOf(lines, keyOf).map((g) => {
    const first = g[0]!;
    if (g.length === 1) return first;
    const units = g.reduce((n, l) => n + l.units, 0);
    const amount_minor = g.reduce((n, l) => n + l.amount_minor, 0);
    // ⚠️ 05 v1.0.79 QA18-25: parts with a share ("1/2 of 1") name the share of the WHOLE line ("1/2 of 2 Paye 650"),
    // never the first part's text over the summed money ("1/2 of 1 Paye 650")
    if (first.units_text === undefined) return { ...first, units, amount_minor };
    const share = shareText(units, first.unit_price_minor, amount_minor);
    return { name: first.name, unit_price_minor: first.unit_price_minor, part_of: first.part_of, ...(first.options === undefined ? {} : { options: first.options }), ...(first.free === true ? { free: true } : {}), ...share, amount_minor };
  });
}

export interface DocPayment {
  mode_name: string;
  payment_class: PaymentClass;
  direction: 'in' | 'out';
  amount_minor: number;
  /** ⚠️ 05 v1.0.41 DB-17 (README P6): a cash `in`'s tendered amount ("Cash given"); absent / null = the amount */
  tendered_minor?: number | null;
  /** ⚠️ DB-17: a non-cash payment's reference (the card approval code); absent / null = none */
  reference?: string | null;
  /** ⚠️ 05 v1.0.48 QB-19 (R2-38): the mode's kind — a `card` reference prints "Approval code", any other "Reference"; absent = card (older callers) */
  mode_kind?: string;
  /**
   * ⚠️ 05 v1.0.61 QA8-22 (R8-22): a payment carried over from before the bill's latest reopen — taken (or a refund
   * given) before this close. A re-close receipt nets these into one "Already paid" line; no "Cash given", no refund
   * line, no change, no drawer for them.
   */
  carried?: boolean;
}

/**
 * R-11 / G-2 (§3.16, B21, §6.22): the invoice's fiscal state as the hub holds it — the outbox row's state, and once
 * `FiscalNumberAssigned` exists the number and the answer's QR payload. `not_required` exactly when the invoice is
 * not fiscalized ({@link isFiscalized}); a state that disagrees with the snapshot is a caller bug (RangeError).
 */
export type DocFiscalState =
  | { state: 'not_required' }
  | { state: 'pending' }
  | { state: 'rejected' }
  | { state: 'acked'; fiscal_number: string; qr_payload: string | null };

/** B19, Q-3: what a Doc may know of a buyer tax ID — its type label and last 4; never the value, never the name. */
export interface DocBuyerMask {
  type_label: string;
  last4: string;
}

/**
 * Row P-5, §6.12 step 7: the fill block kind 05 registers with 03c's `registerDocumentFiller`. Its filler returns the
 * buyer block text (the buyer name and the full tax ID with its type label) from `invoice_buyers` by `ref` (the
 * invoice id); with no row, the worker prints the block's `last4` (the masked line).
 */
export const BUYER_ID_FILL = 'buyer_id';

/** 03c §3.6 (row P-3, R-26): a QR payload is 1–400 characters, counted as Unicode code points. */
const QR_MAX_CODE_POINTS = 400;

// ------------------------------------------------------------------------------------------------------ helpers

/** `left` and `right` on one line of `cols`, else `left` then `right` right-aligned (03c's ticket layout; the X / Z). */
function spread(left: string, right: string, cols: number, bold = false): DocBlock[] {
  const b = bold ? { bold: true } : {};
  if (left.length + 1 + right.length <= cols) return [{ text: left + ' '.repeat(cols - left.length - right.length) + right, ...b }];
  return [{ text: left, ...b }, { text: right, ...b, align: 'right' }];
}

const center = (text: string, bold = false): DocBlock => ({ text, align: 'center', ...(bold ? { bold: true } : {}) });

/** SL-3: an inverse bar, full width, bold, centred. */
const bar = (text: string, size: 1 | 2 = 2, h: 1 | 2 = size): DocBlock => ({ text, w: size, h, bold: true, inverse: true, align: 'center' });

/** ⚠️ 03c v1.0.17 SL-4 – SL-6: the golden KV line (left, right right-aligned on `cols / w`). */
const kv = (left: string, right: string, cols: number, o: { bold?: boolean; w?: 1 | 2; h?: 1 | 2 } = {}): DocBlock[] => kvBlocks(left, right, cols, o);

interface Vars {
  branch_name: string;
  tax_reg_no: string;
  address: string;
  phone: string;
  bill_no: string;
  date: string;
  cashier: string;
}

/** B29 variables in an owner line; `{tax_reg_no}` is every registration, one line each (a text block with \n). */
function substitute(line: string, vars: Vars): string {
  const fill = (text: string, v: Vars) =>
    // one pass with a function replacer: a value is never re-read as a pattern or a variable
    text.replace(/\{(branch_name|tax_reg_no|address|phone|bill_no|date|cashier)\}/g, (_m, key: keyof Vars) => v[key]).trimEnd();
  if (line.includes('{tax_reg_no}') && vars.tax_reg_no.includes('\n')) {
    return vars.tax_reg_no
      .split('\n')
      .map((reg) => fill(line, { ...vars, tax_reg_no: reg }))
      .join('\n');
  }
  return fill(line, vars);
}

function ownerLines(lines: readonly string[], vars: Vars): DocBlock[] {
  return lines.map((line) => center(substitute(line, vars)));
}

/** SL-4: a registration as printed — "NTN 0000000-0" (its label from the invoice snapshot). */
function registrationTexts(invoice: FiscalInvoiceFields): string[] {
  const labels = new Map(invoice.fiscal.receipt.tax_reg_labels.map((l) => [l.code, l.label]));
  return invoice.fiscal.seller_registrations.map((r) => `${labels.get(r.code) ?? r.code} ${r.number}`);
}

/** #34: one row per (label, rate, payment class), in first-seen order. */
function taxRows(taxes: ReadonlyArray<Pick<FiscalInvoiceTax, 'label' | 'rate_bp' | 'payment_class' | 'tax_minor'>>): DocTaxRow[] {
  const rows = new Map<string, DocTaxRow>();
  for (const t of taxes) {
    const key = JSON.stringify([t.label, t.rate_bp, t.payment_class]);
    const row = rows.get(key);
    if (row === undefined) rows.set(key, { label: t.label, rate_bp: t.rate_bp, payment_class: t.payment_class, tax_minor: t.tax_minor });
    else row.tax_minor += t.tax_minor;
  }
  return [...rows.values()];
}

interface Money {
  cols: number;
  /** ⚠️ 05 v1.0.57 P14: one currency unit in minor units (Rs 1 = 100) */
  unit: number;
  /** SL-4: whole rupees; the decimals only when the value has them */
  m: (minor: number, o?: { signed?: boolean }) => string;
  /** "Rs 6,624" */
  total: (minor: number) => string;
}

function moneyOf(ctx: DocContext, currency_code: string): Money {
  const m = (v: number, o: { signed?: boolean } = {}) => formatMoney(v, ctx.currency_exponent, o);
  return { cols: ctx.width_cols, unit: 10 ** ctx.currency_exponent, m, total: (v) => `${currencyText(currency_code)} ${m(v)}` };
}

/** SL-4: one row per (grouped) line — ` 6 Naan   360` — the units right-aligned in 2 columns, the line's amount;
 *  ⚠️ 05 v1.0.69 DQ2-1: then its options, one indented row each under the name ("   + Add butter"), no amount */
function lineBlocks(lines: readonly DocLine[], { cols, m }: Money): DocBlock[] {
  return groupDocLines(lines).flatMap((l) => [
    ...kv(`${l.units_text ?? String(l.units).padStart(2)} ${l.name}`, lineAmountText(l, m), cols), // ⚠️ 03c v1.0.35 PQ24-16
    ...optionLines(l.options).map((text): DocBlock => ({ text: `   ${text}` })),
  ]);
}

interface Totals {
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  taxes: readonly DocTaxRow[];
  rounding_minor: number;
  /** G-24: inclusive prices — the charge's own taxes (§3.5 (6)(a), its `service_charge.taxes`); else null. */
  inclusive: null | { service_charge_taxes: readonly DocTaxRow[] };
  /** ⚠️ 05 v1.0.103 D-15 (12 CH-1): Σ the delivery charge line's base inside `subtotal_minor`; absent = no charge row */
  delivery_charge_minor?: number;
}

const rowKey = (x: Pick<DocTaxRow, 'label' | 'rate_bp' | 'payment_class'>) => JSON.stringify([x.label, x.rate_bp, x.payment_class]);
/** SL-4: "Sales tax 16% (cash)" — one tax row per rate with its method. */
const rowLabel = (x: DocTaxRow) => `${x.label} ${formatRateBp(x.rate_bp)} (${x.method ?? CLASS_LABEL[x.payment_class]})`;
/** "Sales tax" → "sales tax"; an acronym ("PST") stays. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/**
 * G-24, §3.5 (6): with inclusive prices a tax row is the lines' included part plus the charge's added part. The
 * printed rows minus the charge's part = the tax inside the menu prices (the memo); zero rows are left out.
 */
function includedRows(t: Totals): DocTaxRow[] {
  if (t.inclusive === null) return [];
  const sc = new Map(taxRows(t.inclusive.service_charge_taxes).map((x) => [rowKey(x), x.tax_minor]));
  const memo = t.taxes.map((x) => ({ ...x, tax_minor: x.tax_minor - (sc.get(rowKey(x)) ?? 0) }));
  for (const key of sc.keys()) {
    if (!t.taxes.some((x) => rowKey(x) === key)) throw new RangeError('a service-charge tax has no invoice tax row');
  }
  if (memo.some((x) => x.tax_minor < 0)) throw new RangeError('a service-charge tax exceeds its invoice tax row');
  return memo.filter((x) => x.tax_minor !== 0);
}

/**
 * ⚠️ 05 v1.0.41 DB-17, 03c v1.0.17 SL-4 (README P5): `Items` only when a line sits between it and the total —
 * discount, service charge, an added tax row, rounding (`o.rounding: false` on the check bill, SL-6 golden) — then
 * those lines. Inclusive prices (G-24): only the charge's taxes are added here (the charge is never tax-inclusive,
 * §3.5 (4)); the rest is inside the menu prices and prints under the total as the `incl.` memo ({@link memoBlocks}).
 */
/** ⚠️ 05 v1.0.61 QA8-21: what a paper's lines add up to before rounding — items − discount + service charge + the taxes
 *  it adds (exclusive: every tax row; inclusive: the charge's own taxes; the rest is inside the items) */
function linesSum(t: Totals): number {
  const added = t.inclusive === null ? t.taxes : taxRows(t.inclusive.service_charge_taxes);
  return t.subtotal_minor - t.discount_minor + t.service_charge_minor + added.reduce((a, x) => a + x.tax_minor, 0);
}

function totalBlocks(t: Totals, money: Money, o: { rounding: boolean; share?: boolean } = { rounding: true }): DocBlock[] {
  const { cols, m } = money;
  const added = t.inclusive === null ? t.taxes : taxRows(t.inclusive.service_charge_taxes);
  const suffix = t.inclusive === null ? '' : ' on service charge';
  // ⚠️ 05 v1.0.57 P14 (R6-31): paise only on the tax and rounding lines — the service charge and the discount print in
  // whole units (86.50 → 87, −500.06 → −500); the rounding line takes what they moved, so the paper still adds up
  // (a paper without a rounding line keeps them exact, so it still adds up)
  const whole = (v: number) => (o.rounding ? Math.sign(v) * Math.round(Math.abs(v) / money.unit) * money.unit : v);
  const disc = whole(t.discount_minor);
  const svc = whole(t.service_charge_minor);
  const shownRounding = t.rounding_minor - (svc - t.service_charge_minor) + (disc - t.discount_minor);
  // ⚠️ 05 v1.0.103 D-15 (owner D-15): the delivery charge on its own row under Items ("Free" at 0); Items the rest
  const charge = t.delivery_charge_minor;
  const between: DocBlock[] = [
    ...(charge !== undefined ? kv('Delivery charge', charge === 0 ? 'Free' : m(charge), cols) : []),
    ...(t.discount_minor !== 0 ? kv('Discount', m(-disc), cols) : []),
    ...(t.service_charge_minor !== 0 ? kv(o.share === true ? 'Service charge (share)' : 'Service charge', m(svc), cols) : []), // ⚠️ 05 v1.0.79 QA18-24
    ...added.flatMap((x) => kv(rowLabel(x) + suffix, m(x.tax_minor), cols)),
    ...(o.rounding && shownRounding !== 0 ? kv('Rounding', m(shownRounding, { signed: true }), cols) : []),
  ];
  return between.length === 0 ? [] : [...kv('Items', m(t.subtotal_minor - (charge ?? 0)), cols), ...between];
}

/** G-24, SL-4: the memo of the tax inside inclusive menu prices — "incl. sales tax 16% (cash)  380.69"; none exclusive. */
function memoBlocks(t: Totals, { cols, m }: Money): DocBlock[] {
  return includedRows(t).flatMap((x) => kv(`incl. ${lowerFirst(rowLabel(x))}`, m(x.tax_minor), cols));
}

/**
 * B21, §6.22, row P-3: the QR payload of an answered invoice — none unless the snapshot's receipt fields ask for one
 * (`show_qr`); the answer's own payload, else the snapshot's template with `{fiscal_number}` replaced (Appendix P).
 * A payload outside 03c's 1–400 code points is left out, so the receipt still prints with its number line.
 */
function qrPayload(receipt: FiscalInvoiceFields['fiscal']['receipt'], fiscal_number: string, qr_payload: string | null): string | null {
  if (!receipt.show_qr) return null;
  const payload = qr_payload ?? (receipt.qr_url_template === null ? null : receipt.qr_url_template.split('{fiscal_number}').join(fiscal_number));
  if (payload === null) return null;
  const chars = [...payload].length;
  return chars >= 1 && chars <= QR_MAX_CODE_POINTS ? payload : null;
}

/**
 * B21, R-11 / G-2; ⚠️ 03c v1.0.17 SL-4 (README P8): the fiscal block of a fiscalized invoice. Acked: the number with
 * the snapshot's label bold (`PRA invoice  1A2B…`; on 58 mm the number on its own centred line), the QR (module size
 * the printer's default, 4 / 3) and "Scan to verify on PRA" (left out on a receipt with the token block on top, the
 * golden takeaway receipts). Pending: the inverse `PRA NUMBER PENDING` bar and "ask for a reprint". Rejected: the
 * inverse `PRA NUMBER NOT ISSUED` bar. The authority is the snapshot's adapter key. Nothing when not fiscalized.
 */
function fiscalBlocks(invoice: FiscalInvoiceFields, fiscal: DocFiscalState, cols: number, o: { scan_line: boolean }): DocBlock[] {
  const fiscalized = isFiscalized(invoice.fiscal);
  if (fiscalized === (fiscal.state === 'not_required')) {
    throw new RangeError(`fiscal state ${fiscal.state} does not match the invoice snapshot (fiscalized: ${String(fiscalized)})`);
  }
  const authority = invoice.fiscal.adapter_key.toUpperCase();
  switch (fiscal.state) {
    case 'not_required':
      // ⚠️ Changed by 05 v1.0.101 (row FB-4), 03c v1.0.41 FB-R1: a "Final bill" says so where the fiscal block goes
      return invoice.fiscal.choice === 'system_only' ? [bar(`NOT A ${authority} INVOICE`, 1), center('Tax is recorded in the system.')] : [];
    case 'pending':
      return [
        bar(`${authority} NUMBER PENDING`, 1),
        center(`Sent to ${authority} when the link is back.`),
        center('Ask for a reprint to get the number'),
        center('and QR. This bill is valid.'),
      ];
    case 'rejected':
      return [bar(`${authority} NUMBER NOT ISSUED`, 1)];
    case 'acked': {
      const { receipt } = invoice.fiscal;
      const label = receipt.fiscal_number_label ?? `${authority} invoice`;
      const qr = qrPayload(receipt, fiscal.fiscal_number, fiscal.qr_payload);
      return [
        ...(cols === 48 ? kv(label, fiscal.fiscal_number, cols, { bold: true }) : [{ text: label, bold: true }, center(fiscal.fiscal_number, true)]),
        ...(qr === null ? [] : [{ qr }, ...(o.scan_line ? [center(`Scan to verify on ${authority}`)] : [])]),
      ];
    }
  }
}

/** ⚠️ 05 v1.0.41 DB-16, 03c v1.0.17 SL-5: a reprint — the document's copy number, who reprinted it and when. */
export interface DocDuplicate {
  /** 1 + the document's earlier print jobs */
  n: number;
  by_name: string;
  at: number;
}

/** SL-5 (G-28, O18): the inverse 2×2 `DUPLICATE #n` bar and "Reprinted by {name} - {h:mm AM}" (replaces `** REPRINT **`). */
const duplicateBlocks = (d: DocDuplicate | null, utc_offset_ms: number): DocBlock[] =>
  d === null ? [] : [bar(`DUPLICATE #${d.n}`), center(`Reprinted by ${d.by_name} - ${clockText(d.at, utc_offset_ms)}`, true)];

/** ⚠️ 03c v1.0.17 SL-2 (README P1): no document ends with a feed — the cut `GS V 66 0` feeds to the cutter itself. */
const END: DocBlock[] = [{ cut: true }];

/** SL-4: the restaurant block — the logo (printer-stored, only when the template asks), the name 2×2, owner lines. */
function nameBlocks(ctx: DocContext, vars: Vars, o: { w: 1 | 2; h: 1 | 2 }): DocBlock[] {
  return [
    ...(ctx.template.logo === true ? [{ logo: true } as const] : []),
    ...(ctx.branch_name.trim() === '' ? [] : [{ text: ctx.branch_name.toUpperCase(), w: o.w, h: o.h, bold: true, align: 'center' } as const]),
    ...ownerLines(ctx.template.header_lines, vars),
  ];
}

/**
 * ⚠️ 05 v1.0.56 L2 (lead 2026-12-02, R5-51): a payment method's name as a slip prints it — "·" becomes "-"
 * ("Card · HBL" → "Card - HBL"), never the space of 03c §3.6's table ("Card   HBL"). Screens keep "·". Every slip
 * place that prints a method name goes through this one function (receipt payments, check bill totals by method,
 * the day report's payments by mode and brought / carried forward).
 */
export function slipMethodName(name: string): string {
  return name.replace(/\s*\u00b7\s*/g, ' - ');
}

/**
 * ⚠️ 03c v1.0.42 IM-1, IM-2, IM-5: a customer slip on 80 mm prints as a picture — the brand as written and the logo
 * mark's initials (the first letters of the name's first two words; none when the template's logo is off).
 */
export function picturePart(ctx: Pick<DocContext, 'width_cols' | 'branch_name' | 'template'>): Pick<Doc, 'picture'> {
  if (ctx.width_cols !== 48) return {};
  const initials = ctx.branch_name.trim().split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return { picture: { brand: ctx.branch_name.trim(), initials: ctx.template.logo === true && initials !== '' ? initials : null } };
}

// ---------------------------------------------------------------------------------------------------- check bill

/** ⚠️ 05 v1.0.41 DB-17, 03c v1.0.17 SL-6: a total by payment method (05 DB-2 `totals_by_mode`), the default first. */
export interface DocModeTotal {
  /** the payment mode's name ("Cash", "Card") */
  name: string;
  /** the method's tax rate, printed "(tax 5%)" on the non-default rows; null = not shown */
  rate_bp: number | null;
  total_minor: number;
}

/**
 * B17, §6.3: the live bill at the default payment class (cash) — the hub maps `computeBill`'s totals onto it
 * (task 12). `cash_total_minor` is the rounded cash total (`cash_due` of the unpaid split, H16-4);
 * `digital_total_minor` the total if paid by card / digital (printed when it differs).
 */
export interface CheckBillDocInput {
  /** 03b identifier text, e.g. "T7", "#12"; ⚠️ SL-6: printed as given ("TABLE 7") */
  identifier: string;
  /** ⚠️ SL-6: "Bilal - 4 guests" (the waiter, the guests); null = no line */
  who?: string | null;
  printed_at: number;
  lines: readonly DocLine[];
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  /** The tax rows at the cash class. */
  taxes: readonly DocTaxRow[];
  rounding_minor: number;
  cash_total_minor: number;
  /**
   * ⚠️ 05 v1.0.35 §6.3 (run 3 R3-M-1, D3; owner 2026-11-26): the net payments already on the open splits (the ones
   * the due subtracts). 0 → the paper shows the total only; > 0 → "Already paid" then "Remaining payable".
   */
  paid_minor: number;
  /**
   * ⚠️ 05 v1.0.35 §6.3 (run 3 R3-M-1, D3): the remaining payable — Σ the open splits' `balance_minor` (each split's
   * total less its own net payments; closed splits add 0; negative kept). Printed only when something is paid.
   */
  due_minor: number;
  /** G-25: `computeBill`'s `totals_default_digital.total_minor` (P0.19d). */
  digital_total_minor: number | null;
  /**
   * ⚠️ 05 v1.0.41 DB-17, SL-6: the totals by method, the default (cash) first — 2×2 `CASH  Rs 6,624`, then `By card
   * (tax 5%)  Rs 5,996` bold. Absent → `[cash_total_minor as Cash, digital_total_minor as Card when it differs]`.
   */
  totals_by_mode?: readonly DocModeTotal[];
  /** ⚠️ SL-6: the bill code (05 DB-14 `billCodeOf`), the slip's only QR; null / absent = none (a cart, OR-5) */
  bill_code?: string | null;
  /** ⚠️ SL-6: the currency code for "Rs"; absent = PKR */
  currency_code?: string;
  /** The bill's frozen price mode (G-24). */
  prices_include_tax: boolean;
  /** G-24, inclusive prices: the charge's own tax rows at the cash class (`spreadLineTaxes`, P0.19c); else unused. */
  service_charge_taxes: readonly DocTaxRow[];
  /** ⚠️ 12 v1.7 DB-1: a COD delivery key's customer copy — the delivery block; absent = a plain check bill (DB-17) */
  delivery?: DocDeliveryBlock;
}

/**
 * ⚠️ 12 v1.7 DB-1 (owner 2026-12-22): the delivery bill's own lines — the hub passes each text's printable part (03c
 * PQ2-1) and `urdu_lost` when one lost characters. Null = the line is not printed.
 */
export interface DocDeliveryBlock {
  reprint: boolean;
  /** a reprint before dispatch: NOT SENT YET and no rider line */
  not_sent: boolean;
  customer_name: string | null;
  /** the promised door time, 12-hour ("2:55 PM") */
  by_text: string | null;
  address: string;
  landmark: string | null;
  phone: string | null;
  /** "Rider Asad - bag 1 of 3"; null before dispatch */
  rider_line: string | null;
  note: string | null;
  /** 12 DR-3: "THEY GIVE Rs 2,000 - BRING CHANGE Rs 260"; null when no change */
  tender_line: string | null;
  /** a free text lost characters: NOTE IN URDU - SEE SCREEN, once */
  urdu_lost?: boolean;
}

export const DELIVERY_BILL_BAR = 'DELIVERY BILL - NOT A RECEIPT';
export const DELIVERY_BILL_LAST = 'Pay the rider. Receipt is made when you pay.';

/** SL-6: the inverse bar that names the check bill (03c §3.11). */
export const CHECK_BILL_BAR = 'CHECK BILL - NOT A RECEIPT';

/** SL-6: the totals by method the check bill prints (the input's own, else the two class totals). */
export function checkBillModeTotals(input: Pick<CheckBillDocInput, 'totals_by_mode' | 'cash_total_minor' | 'digital_total_minor'>): DocModeTotal[] {
  if (input.totals_by_mode !== undefined && input.totals_by_mode.length > 0) return [...input.totals_by_mode];
  return [
    { name: 'Cash', rate_bp: null, total_minor: input.cash_total_minor },
    ...(input.digital_total_minor !== null && input.digital_total_minor !== input.cash_total_minor ? [{ name: 'Card', rate_bp: null, total_minor: input.digital_total_minor }] : []),
  ];
}

export function buildCheckBillDoc(input: CheckBillDocInput, ctx: DocContext): Doc {
  const cols = ctx.width_cols;
  const money = moneyOf(ctx, input.currency_code ?? 'PKR');
  const date = dateTime(input.printed_at, ctx.utc_offset_ms);
  // never an invoice or fiscal number on a check bill (B17): {bill_no} and {tax_reg_no} stay empty
  const vars: Vars = {
    branch_name: ctx.branch_name,
    tax_reg_no: '',
    address: ctx.template.address ?? '',
    phone: ctx.template.phone ?? '',
    bill_no: '',
    date,
    cashier: '',
  };
  const totals: Totals = {
    ...input,
    taxes: taxRows(input.taxes),
    inclusive: input.prices_include_tax ? { service_charge_taxes: input.service_charge_taxes } : null,
  };
  const [first, ...others] = checkBillModeTotals(input);
  const big = cols === 48 ? ({ w: 2, h: 2 } as const) : ({ h: 2 } as const);
  const code = input.bill_code ?? null;
  const d = input.delivery;
  const blocks: DocBlock[] = [
    ...(d !== undefined && d.reprint ? [center('** REPRINT **', true)] : []),
    ...nameBlocks(ctx, vars, { w: 2, h: 1 }),
    bar(d === undefined ? CHECK_BILL_BAR : DELIVERY_BILL_BAR, 1),
    ...kv(input.identifier, clockText(input.printed_at, ctx.utc_offset_ms), cols, { bold: true, ...big }),
    ...(d !== undefined && d.not_sent ? [center('NOT SENT YET', true)] : []),
    ...(input.who === undefined || input.who === null || input.who === '' ? [] : [{ text: input.who }]),
    ...(d === undefined ? [] : deliveryBlocks(d, cols)),
    { rule: true },
    ...lineBlocks(input.lines, money),
    { rule: true },
    // ⚠️ 03c v1.0.20 PQ8-2 (05 v1.0.61 QA8-21, R8-21; supersedes SL-6's "no rounding line"): printed as a receipt's —
    // the service charge and discount in whole units and the rounding line that makes the lines add up to the first
    // method's total (T7: "Service charge 276.50" and no rounding line added up to 6,735.54 against CASH 6,736)
    ...totalBlocks(first === undefined ? totals : { ...totals, rounding_minor: first.total_minor - linesSum(totals) }, money),
    ...(first === undefined ? [] : kv(slipMethodName(first.name).toUpperCase(), money.total(first.total_minor), cols, { bold: true, w: 2, h: 2 })),
    // ⚠️ 05 v1.0.54 QA5-51 (R5-51): each method by its real name, as written ("Card · HBL"), with its tax — never lowercased
    ...others.flatMap((x) => kv(`By ${slipMethodName(x.name)}${x.rate_bp === null ? '' : ` (tax ${formatRateBp(x.rate_bp)})`}`, money.total(x.total_minor), cols, { bold: true })),
    // ⚠️ run 3 (R3-M-1, D3; owner 2026-11-26): only once something is paid — what was paid, then what is left to pay
    ...(input.paid_minor > 0 ? [...kv('Already paid', money.m(input.paid_minor), cols), ...kv('Remaining payable', money.total(input.due_minor), cols, { bold: true })] : []),
    ...memoBlocks(totals, money),
    ...(d === undefined || d.tender_line === null ? [] : [{ text: d.tender_line, bold: true } as const]),
    { rule: true },
    // ⚠️ 12 v1.7 DB-1: no bill-code QR on the delivery bill (the code is for the counter); the rider takes the money
    ...(d !== undefined ? [center(DELIVERY_BILL_LAST, true)] : code === null ? [] : [{ qr: code } as const, center('Pay at the counter: show this to scan', true)]),
    ...END,
  ];
  return { width_cols: cols, blocks, ...picturePart(ctx) }; // ⚠️ 03c v1.0.42 IM-2
}

/** ⚠️ 12 v1.7 DB-1: name and by-time, address, landmark, phone, rider and bag, NOTE IN URDU, the order note. */
function deliveryBlocks(d: DocDeliveryBlock, cols: number): DocBlock[] {
  const by = d.by_text === null ? '' : `by ${d.by_text}`;
  const name = d.customer_name ?? '';
  return [
    ...(name === '' && by === '' ? [] : kv(name, by, cols, { bold: true })),
    ...(d.address === '' ? [] : [{ text: d.address, bold: true } as const]),
    ...(d.landmark === null || d.landmark === '' ? [] : [{ text: `Landmark: ${d.landmark}` }]),
    ...(d.phone === null || d.phone === '' ? [] : [{ text: `Phone: ${d.phone}`, bold: true } as const]),
    ...(d.rider_line === null || d.not_sent ? [] : [{ text: d.rider_line, bold: true } as const]),
    ...(d.urdu_lost === true ? [{ text: 'NOTE IN URDU - SEE SCREEN', bold: true } as const] : []),
    ...(d.note === null || d.note === '' ? [] : [{ text: `NOTE: ${d.note}`, bold: true } as const]),
  ];
}

// -------------------------------------------------------------------------------------------------------- receipt

/** ⚠️ 03c v1.0.17 SL-4 (README P7, layout rule 10): the token block on top of a paid-first takeaway receipt. */
export interface DocTokenBlock {
  token: number;
  /** "2:16 PM": the one ready time (no per-item times); null = none */
  ready_text: string | null;
  /** ⚠️ 05 v1.0.81 QA21-11: every line of it is made at a counter station ("ready at once"): "Ready now", as its ticket */
  ready_now?: true;
}

export interface ReceiptDocInput {
  /** The `InvoiceIssued` fields (5a); labels, registrations and fiscal fields from its snapshot (H9-6). */
  invoice: FiscalSaleInvoiceFields;
  /** The split's live payments, in the order taken. */
  payments: readonly DocPayment[];
  change_minor: number;
  cashier_name: string | null;
  /**
   * ⚠️ 03c v1.0.17 SL-4: the order type line, bold — "TABLE 7", "TAKEAWAY #57", "PARKING LEA-4471" — with the date and
   * time beside it (the time alone when both do not fit). Null = the date / time alone.
   */
  type_label: string | null;
  /** ⚠️ SL-4: the dine-in waiter beside the cashier ("Bilal - Sana"); null = the cashier alone */
  waiter_name: string | null;
  /** R-11: the outbox state; the number and QR payload from `FiscalNumberAssigned` once acked. */
  fiscal: DocFiscalState;
  /**
   * B19, row P-5: the invoice's buyer (`invoice_buyers`) as a mask only; printed as the fill block when the snapshot's
   * `buyer_id_on_receipt` is true. Null without a buyer (or a waiver).
   */
  buyer: DocBuyerMask | null;
  /** ⚠️ 05 v1.0.41 DB-16, SL-5: a reprint (the `DUPLICATE #n` bar); null = the first print */
  duplicate: DocDuplicate | null;
  /** ⚠️ SL-4: a takeaway receipt's token block (`TOKEN 57 - PAID`, Ready ~time); null = none */
  token_block?: DocTokenBlock | null;
  /** ⚠️ 05 v1.0.54 QA5-56 (R5-56): a reprint after a return names its credit notes ("Credit note QAC000001  -548") */
  credits?: ReadonlyArray<{ ref: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.69 DQ2-1: each invoice line's plain options by `order_item_id` (read from the order lines; the invoice
   *  event carries none); absent = none */
  /** ⚠️ 05 v1.0.79 QA18-24: the invoice is one part of a split bill — its service charge is its share of the bill's one
   *  charge (the remainder method, so the parts sum to the bill), printed "Service charge (share)"; absent = not split */
  split_part?: boolean;
  line_options?: LineOptions;
  /** ⚠️ 05 v1.0.94 D7G-1: the weighed lines' weights; absent = none */
  line_weights?: LineWeights;
  /** ⚠️ 03c v1.0.35 PQ24-16: the invoice lines that are comped (`order_item_id`s; read from the order lines, the invoice
   *  event carries none) — their 0 prints "Free"; absent = none */
  free_lines?: readonly string[];
  /** ⚠️ 05 v1.0.103 D-15 (12 CH-1): the snapshot's `delivery.charge_item.item_id` — the invoice's lines of it print as
   *  their own "Delivery charge" totals row under Items; absent / null = no row */
  charge_item_id?: string | null;
}

/** ⚠️ 05 v1.0.69 DQ2-1: plain options by `order_item_id`. */
export type LineOptions = Readonly<Record<string, readonly DocLineOption[]>>;
/** ⚠️ 05 v1.0.94 D7G-1: a paper's weighed lines' quantity text ("1.25 kg"; `lineQtyText`) by `order_item_id` */
export type LineWeights = Readonly<Record<string, string>>;

/**
 * SL-4 header: the restaurant (name 2×2, owner lines, address, phone, the registrations on one line — receipt
 * settings, their `show` toggles), [the token block], rule, the type + date / time (bold), `Bill <ref>` and the names.
 */
function headerBlocks(
  invoice: FiscalInvoiceFields,
  ctx: DocContext,
  extra: { cashier_name: string | null; type_label: string | null; waiter_name: string | null; bill_word: string; token_block: DocTokenBlock | null },
): { blocks: DocBlock[]; vars: Vars } {
  const { show, address, phone } = ctx.template;
  const cols = ctx.width_cols;
  const regs = registrationTexts(invoice);
  const date = dateTime(invoice.issued_at, ctx.utc_offset_ms);
  const vars: Vars = {
    branch_name: ctx.branch_name,
    tax_reg_no: regs.join('\n'),
    address: address ?? '',
    phone: phone ?? '',
    bill_no: invoice.invoice_ref,
    date,
    cashier: extra.cashier_name ?? '',
  };
  const tb = extra.token_block;
  const when = dayText(invoice.issued_at, ctx.utc_offset_ms) + '  ' + clockText(invoice.issued_at, ctx.utc_offset_ms);
  const time = clockText(invoice.issued_at, ctx.utc_offset_ms);
  const typeLine =
    extra.type_label === null
      ? [{ text: when, bold: true }]
      : extra.type_label.length + 1 + when.length <= cols
        ? kv(extra.type_label, when, cols, { bold: true })
        : kv(extra.type_label, time, cols, { bold: true });
  const names = [extra.waiter_name, show.cashier ? extra.cashier_name : null].filter((x): x is string => x !== null && x !== '').join(' - ');
  const billLeft = show.bill_no ? `${extra.bill_word} ${invoice.invoice_ref}` : '';
  const blocks: DocBlock[] = [
    ...nameBlocks(ctx, vars, { w: 2, h: 2 }),
    ...(show.address && address !== null && address.trim() !== '' ? [center(address)] : []),
    ...(show.phone && phone !== null && phone.trim() !== '' ? [center(phone)] : []),
    ...(show.tax_reg_no && regs.length > 0 ? [center(regs.join('   '))] : []),
    ...(tb === null
      ? []
      : [
          bar(cols === 48 ? `TOKEN ${tb.token} - PAID` : `#${tb.token} PAID`),
          center(tb.ready_now === true ? 'Ready now - show this at pickup' : tb.ready_text === null ? 'Show this at pickup' : `Ready ~${tb.ready_text} - show this at pickup`, true),
        ]),
    { rule: true },
    ...typeLine,
    ...(billLeft === '' && names === '' ? [] : kv(billLeft, names, cols)),
  ];
  return { blocks, vars };
}

/** G-24: the charge's tax rows (`service_charge.taxes`, from `spreadLineTaxes` at close), labelled from the invoice row. */
function serviceChargeTaxRows(invoice: FiscalInvoiceFields): DocTaxRow[] {
  const sc = invoice.service_charge;
  if (sc === null) return [];
  return sc.taxes.map((x) => {
    const row = invoice.taxes.find(
      (t) => t.tax_profile_id === sc.tax_profile_id && t.tax_code === x.tax_code && t.payment_class === x.payment_class && t.rate_bp === x.rate_bp,
    );
    if (row === undefined) throw new RangeError(`the service charge's ${x.tax_code} tax has no invoice tax row`);
    return { label: row.label, rate_bp: x.rate_bp, payment_class: x.payment_class, tax_minor: x.tax_minor };
  });
}

function invoiceTotals(invoice: FiscalInvoiceFields): Totals {
  return {
    subtotal_minor: invoice.subtotal_minor,
    discount_minor: invoice.discount_minor,
    service_charge_minor: invoice.service_charge?.amount_minor ?? 0,
    taxes: taxRows(invoice.taxes),
    rounding_minor: invoice.rounding_minor,
    inclusive: invoice.prices_include_tax ? { service_charge_taxes: serviceChargeTaxRows(invoice) } : null,
  };
}

/** ⚠️ 05 v1.0.103 D-15: Σ the base of the invoice's charge-item lines (12 CH-1), when it has any */
function withCharge(t: Totals, invoice: FiscalInvoiceFields, charge_item_id: string | null | undefined): Totals {
  const lines = charge_item_id === undefined || charge_item_id === null ? [] : invoice.lines.filter((l) => l.item_id === charge_item_id);
  return lines.length === 0 ? t : { ...t, delivery_charge_minor: lines.reduce((a, l) => a + l.base_minor, 0) };
}

/** B19, row P-5, §6.12 step 7: the buyer block as the fill block — the mask only (last 4), never the full ID. */
function buyerBlocks(invoice: FiscalSaleInvoiceFields, buyer: DocBuyerMask | null): DocBlock[] {
  if (buyer === null || !invoice.fiscal.receipt.buyer_id_on_receipt) return [];
  // The fill block's `last4` holds the whole masked line with its type label ("CNIC: ****1234"): the worker prints it
  // as is when no filler answers (03c §3.7), and only the last 4 of the value ever enter it.
  return [{ fill: BUYER_ID_FILL, ref: invoice.invoice_id, last4: `${buyer.type_label}: ****${buyer.last4.slice(-4)}` }];
}

/**
 * ⚠️ 05 v1.0.54 QA5-52 (R5-52): an equal / amount split invoices the whole line's units with this person's share of the
 * money (H1-27) — the receipt prints the person's REAL quantity: the share in units ("1 Chai" of 2 × 110 = 110), or a
 * fraction when it is not whole ("1/2 Halwa Puri"). A line at its full price prints its units as before.
 */
function shareUnits(l: { units: number; unit_price_minor: number; base_minor: number }): { units: number; units_text?: string } {
  const full = l.units * l.unit_price_minor;
  if (l.unit_price_minor <= 0 || l.base_minor === full || l.base_minor <= 0) return { units: l.units };
  if (l.base_minor % l.unit_price_minor === 0) return { units: l.base_minor / l.unit_price_minor };
  return shareText(l.units, l.unit_price_minor, l.base_minor);
}

/** ⚠️ 05 v1.0.94 D7G-1: a weighed line prints its weight ("1.25 kg Fried Fish"; was "1 Fried Fish"); a share of it
 *  "1/2 of 1.25 kg Fried Fish" */
function weighedUnits(u: { units: number; units_text?: string }, weight: string | undefined): { units: number; units_text?: string } {
  if (weight === undefined) return u;
  return { units: u.units, units_text: u.units_text === undefined ? weight : u.units_text.replace(/of \d+$/, `of ${weight}`) };
}

/** ⚠️ 05 v1.0.76 QA17 NIT 41: the share of the WHOLE line, named with it ("1/2 of 2 Paye"): "1/2 Paye 650" read as half
 *  a Paye for 650; ⚠️ 05 v1.0.79 QA18-25: also a grouped line in parts */
function shareText(units: number, unit_price_minor: number, amount_minor: number): { units: number; units_text?: string } {
  const full = units * unit_price_minor;
  if (unit_price_minor <= 0 || amount_minor <= 0 || amount_minor === full) return { units };
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const g = gcd(amount_minor, full);
  const num = amount_minor / g;
  const den = full / g;
  return den <= 12 ? { units, units_text: `${num}/${den} of ${units}` } : { units };
}

const invoiceLines = (invoice: FiscalInvoiceFields, options: LineOptions = {}, free: readonly string[] = [], weights: LineWeights = {}): DocLine[] =>
  invoice.lines.map((l) => ({
    name: l.name,
    ...weighedUnits(shareUnits(l), weights[l.order_item_id]), // ⚠️ 05 v1.0.94 D7G-1
    unit_price_minor: l.unit_price_minor,
    amount_minor: l.base_minor,
    part_of: l.part_of ?? null,
    options: options[l.order_item_id] ?? [], // ⚠️ 05 v1.0.69 DQ2-1
    ...(free.includes(l.order_item_id) ? { free: true } : {}), // ⚠️ 03c v1.0.35 PQ24-16
  }));

/**
 * ⚠️ 05 v1.0.41 DB-17, 03c v1.0.17 SL-4 (README P6): the payments — a cash `in` with its tendered amount as
 * `Cash given  10,000`, a non-cash `in` as its amount and `Approval code` (its reference), a refund `out` as
 * `<mode> refund`; then `Change` bold.
 */
function paymentBlocks(payments: readonly DocPayment[], change_minor: number, { cols, m }: Money): DocBlock[] {
  // ⚠️ 05 v1.0.61 QA8-22 (R8-22): what an earlier close took is one line; the rest is this close's
  const carried = payments.filter(isCarried).reduce((a, p) => a + (p.direction === 'out' ? -p.amount_minor : p.amount_minor), 0);
  return [
    ...(carried !== 0 ? kv('Already paid', m(carried), cols) : []),
    ...payments.filter((p) => !isCarried(p)).flatMap((p) => {
      // ⚠️ 05 v1.0.56 L2: the method's name as the slip prints it ("Card - HBL")
      const mode = slipMethodName(p.mode_name);
      if (p.direction === 'out') return kv(`${mode} refund`, m(-p.amount_minor), cols);
      if (p.payment_class === 'cash') return kv(`${mode} given`, m(p.tendered_minor ?? p.amount_minor), cols);
      // ⚠️ 05 v1.0.48 QB-19 (R2-38): a wallet / QR reference is a "Reference", only a card's is an "Approval code"
      const label = p.mode_kind === undefined || p.mode_kind === 'card' ? 'Approval code' : 'Reference';
      return [...kv(mode, m(p.amount_minor), cols), ...(p.reference === undefined || p.reference === null || p.reference === '' ? [] : kv(label, p.reference, cols))];
    }),
    ...(change_minor !== 0 ? kv('Change', m(change_minor), cols, { bold: true }) : []),
  ];
}

const isCarried = (p: DocPayment): boolean => p.carried === true;

/**
 * ⚠️ 05 v1.0.67 SM-10 (system map B10.5): a receipt's digital tax row names the methods that paid it — a card is
 * "card", a wallet its own name ("Easypaisa"), both "card/Easypaisa". Only when the invoice has one digital rate (a
 * bill with two digital rates keeps "card": its rows are not told apart by method here). Labels only, never amounts.
 */
function withMethods(t: Totals, payments: readonly DocPayment[]): Totals {
  const digital = t.taxes.filter((x) => x.payment_class === 'digital');
  if (new Set(digital.map((x) => x.rate_bp)).size !== 1) return t;
  const names = [...new Set(payments.filter((p) => p.payment_class === 'digital' && p.direction === 'in').map((p) => (p.mode_kind === undefined || p.mode_kind === 'card' ? 'card' : slipMethodName(p.mode_name))))];
  if (names.length === 0 || (names.length === 1 && names[0] === 'card')) return t;
  const method = names.join('/');
  const tag = (rows: readonly DocTaxRow[]) => rows.map((x) => (x.payment_class === 'digital' ? { ...x, method } : x));
  return { ...t, taxes: tag(t.taxes), inclusive: t.inclusive === null ? null : { service_charge_taxes: tag(t.inclusive.service_charge_taxes) } };
}

export function buildReceiptDoc(input: ReceiptDocInput, ctx: DocContext): Doc {
  const { invoice } = input;
  const cols = ctx.width_cols;
  const money = moneyOf(ctx, invoice.currency_code);
  const token_block = input.token_block ?? null;
  const head = headerBlocks(invoice, ctx, { ...input, bill_word: 'Bill', token_block });
  const cashMoved = input.payments.some((p) => p.payment_class === 'cash' && !isCarried(p)); // ⚠️ QA8-22: this close's cash only
  const totals = withMethods(withCharge(invoiceTotals(invoice), invoice, input.charge_item_id), input.payments); // ⚠️ SM-10, D-15
  const fiscal = fiscalBlocks(invoice, input.fiscal, cols, { scan_line: token_block === null });
  const blocks: DocBlock[] = [
    ...duplicateBlocks(input.duplicate, ctx.utc_offset_ms),
    ...head.blocks,
    ...buyerBlocks(invoice, input.buyer),
    { rule: true },
    ...lineBlocks(invoiceLines(invoice, input.line_options, input.free_lines, input.line_weights), money), // ⚠️ 03c v1.0.35 PQ24-16
    { rule: true },
    ...totalBlocks(totals, money, { rounding: true, share: input.split_part === true }),
    ...kv('TOTAL', money.total(invoice.total_minor), cols, { bold: true, w: 2, h: 2 }),
    ...memoBlocks(totals, money),
    // ⚠️ 05 v1.0.54 QA5-56 (R5-56): the credit notes issued against this invoice (a reprint after a return)
    ...(input.credits ?? []).flatMap((c) => kv(`Credit note ${c.ref}`, money.m(-c.amount_minor), cols)),
    { rule: true },
    ...paymentBlocks(input.payments, input.change_minor, money),
    { rule: true },
    ...fiscal,
    ...ownerLines(ctx.template.footer_lines, head.vars),
    ...END,
    // §3.16: the drawer opens when the split had a cash in or out payment
    ...(cashMoved ? [{ drawer: true } as const] : []),
  ];
  return { width_cols: cols, blocks, ...picturePart(ctx) }; // ⚠️ 03c v1.0.42 IM-2
}

// ---------------------------------------------------------------------------------------------------- credit note

export interface CreditNoteDocInput {
  /** The `InvoiceCredited` fields (5a): the original's amounts and snapshot, copied (H9-6). */
  invoice: FiscalCreditInvoiceFields;
  /** Q-3: the credit note prints the last 4 of a buyer ID only. */
  buyer_id: DocBuyerMask | null;
  /** R-11: as {@link ReceiptDocInput.fiscal} (the credit's own outbox row and number). */
  fiscal: DocFiscalState;
  /** ⚠️ 05 v1.0.41 DB-16, SL-5: a reprint (the `DUPLICATE #n` bar); null = the first print */
  duplicate: DocDuplicate | null;
  cashier_name: string | null;
  /** ⚠️ 05 v1.0.57 P5 (R6-18): `return` — items given back, cash out of the drawer ("Given back in cash"); `reopen` —
   *  the bill was reopened, no money moved ("Bill reopened"). Absent = `return`. */
  cause?: 'return' | 'reopen';
  /** ⚠️ 05 v1.0.69 DQ2-1: as {@link ReceiptDocInput.line_options} */
  /** ⚠️ 05 v1.0.79 QA18-24: the invoice is one part of a split bill — its service charge is its share of the bill's one
   *  charge (the remainder method, so the parts sum to the bill), printed "Service charge (share)"; absent = not split */
  split_part?: boolean;
  line_options?: LineOptions;
  /** ⚠️ 05 v1.0.94 D7G-1: the weighed lines' weights; absent = none */
  line_weights?: LineWeights;
  /** ⚠️ 05 v1.0.71 QA13-20: a return's give-back once paid out — who asked for the return and who paid the cash out
   *  ("Return by Sana, paid out by Ali" — ASCII on paper); absent = not paid out yet (the first print, at the credit) */
  give_back?: { returned_by: string | null; paid_out_by: string | null; mode_name?: string };
}

/** ⚠️ 05 v1.0.71 QA13-20: the give-back's line names both people once the cash was paid out */
function giveBackText(g: CreditNoteDocInput['give_back']): string {
  if (g === undefined || g.paid_out_by === null) return 'Given back in cash';
  return g.returned_by === null ? `Paid out by ${g.paid_out_by}` : `Return by ${g.returned_by}, paid out by ${g.paid_out_by}`;
}

/**
 * ⚠️ 05 v1.0.103 D-10b (owner correction 2026-12-21; QA R3-08): once given back, how — "Refunded - Card  Rs 650" (the
 * mode as a slip prints it, L2; the credit's amount) in place of "Given back in cash". Never the approval code (it stays
 * on staff screens) and never a card number (none is stored).
 */
function giveBackBlocks(g: CreditNoteDocInput['give_back'], total_minor: number, money: Money): DocBlock[] {
  if (g?.mode_name === undefined || g.paid_out_by === null) return [{ text: giveBackText(g) }];
  return [...kv(`Refunded - ${slipMethodName(g.mode_name)}`, money.total(total_minor), money.cols), { text: giveBackText(g) }];
}

/** ⚠️ 05 v1.0.41 DB-17: the credit note in the receipt's layout — the inverse `CREDIT NOTE` bar, the refs, TOTAL CREDIT 2×2. */
export function buildCreditNoteDoc(input: CreditNoteDocInput, ctx: DocContext): Doc {
  const { invoice } = input;
  const cols = ctx.width_cols;
  const money = moneyOf(ctx, invoice.currency_code);
  const head = headerBlocks(invoice, ctx, { cashier_name: input.cashier_name, type_label: null, waiter_name: null, bill_word: 'Credit note', token_block: null });
  const totals = invoiceTotals(invoice);
  const blocks: DocBlock[] = [
    ...duplicateBlocks(input.duplicate, ctx.utc_offset_ms),
    ...head.blocks.slice(0, head.blocks.findIndex((b) => 'rule' in b)),
    bar('CREDIT NOTE'),
    ...head.blocks.slice(head.blocks.findIndex((b) => 'rule' in b)),
    ...kv('Against invoice', invoice.ref_invoice_ref, cols),
    ...(input.buyer_id !== null ? [{ text: `${input.buyer_id.type_label}: ****${input.buyer_id.last4.slice(-4)}` }] : []),
    { rule: true },
    ...lineBlocks(invoiceLines(invoice, input.line_options, [], input.line_weights), money),
    { rule: true },
    ...totalBlocks(totals, money, { rounding: true, share: input.split_part === true }),
    ...kv('TOTAL CREDIT', money.total(invoice.total_minor), cols, { bold: true, w: 2, h: 2 }),
    ...memoBlocks(totals, money),
    // ⚠️ 05 v1.0.54 QA5-56 (R5-56; S8): a return's money goes back as cash from the drawer; ⚠️ 05 v1.0.57 P5 (R6-18): a
    // reopen is not a give-back — no money moved, the paper says so
    ...(input.cause === 'reopen' ? [{ text: 'Bill reopened' }] : giveBackBlocks(input.give_back, invoice.total_minor, money)), // ⚠️ 05 v1.0.103 D-10b
    { rule: true },
    ...fiscalBlocks(invoice, input.fiscal, cols, { scan_line: true }),
    ...ownerLines(ctx.template.footer_lines, head.vars),
    ...END,
  ];
  return { width_cols: cols, blocks };
}

// -------------------------------------------------------------------------------------------------------- X / Z

/**
 * §6.26 report content as `buildReport` (task 26a) gives it: staff by id only (H16-5), every amount given. The
 * X hides a shift's expected cash until it is counted (B23); the builder enforces that too.
 */
/** ⚠️ 05 v1.0.101 FB-3: one line of the by_fiscal split. */
export interface ReportFiscalKind {
  invoice_count: number;
  gross_minor: number;
  tax_minor: number;
}

/** ⚠️ 05 v1.0.102 DZ-2 (12 v1.6 §4.3 BL-4 Z "Riders"): one rider's day; amounts in minor units. */
export interface ReportRider {
  rider_staff_id: string;
  floats_out_minor: number;
  floats_returned_minor: number;
  /** Σ (should − float) of the day's settlements: the cash due the rider brought for his keys */
  cod_collected_minor: number;
  short_loss_minor: number;
  short_owed_minor: number;
  owed_repaid_minor: number;
  owed_written_off_minor: number;
  extra_minor: number;
  trips: number;
  delivered: number;
  came_back: number;
  /** order placed → delivered, whole minutes; null = none delivered */
  avg_delivered_minutes: number | null;
  /** ⚠️ 12r v0.10 (05 v1.0.116 B-1 (h); R29 additive): his ledger's other moves of the day — closed by a return, a charge taken
   *  off him, money he had repaid on one given back; absent = none */
  owed_covered_minor?: number | undefined;
  /** 12r QA R-74: payments that never came, charged to him that day. short_owed + charged − repaid − written_off − covered − lifted = what the day
   *  added to his debt; `returned` is cash handed back to him, no debt */
  owed_charged?: { count: number; amount_minor: number } | undefined;
  owed_lifted_minor?: number | undefined;
  owed_returned_minor?: number | undefined;
}

/** ⚠️ 05 v1.0.102 DZ-2, DZ-3 (12 §3.9 warnings, §4.3 BL-4 Z "Delivery open"). */
export interface ReportDeliveryOpen {
  paid_out: { count: number; amount_minor: number };
  refunds_owed: { count: number; amount_minor: number };
  money_held: { count: number; amount_minor: number };
  floats: ReadonlyArray<{ rider_staff_id: string; amount_minor: number; age_minutes: number }>;
  receivables: ReadonlyArray<{ rider_staff_id: string; amount_minor: number; from_business_date: string }>;
  /** ⚠️ 12r v0.10 DP-11 (R29 additive): payments made at the door that nobody used, or were too much: money to give back; absent = none */
  door_open?: { count: number; amount_minor: number } | undefined;
  /** ⚠️ 12r v0.10 §3.7a row 3: "Not checked at the door": seen by the cashier and not found; absent = none */
  door_not_checked?: { count: number; amount_minor: number } | undefined;
}

/** ⚠️ 05 v1.0.102 DZ-2: the report's delivery part; absent on a report before v1.0.102 and on a day with no delivery (R29). */
export interface ReportDelivery {
  riders: readonly ReportRider[];
  open: ReportDeliveryOpen;
  /** ⚠️ 12r v0.10 §3.7a, §11.1 (R29 additive): the day's cash given back for door payments, and per method what proved to be in
   *  the account after its order was booked as a rider's cash; absent = none */
  door?: { returned: { count: number; amount_minor: number }; proved_later: ReadonlyArray<{ mode_name: string; amount_minor: number }> } | undefined;
}

export interface ReportDocInput {
  kind: 'x' | 'z';
  z_no: number | null;
  business_date: string;
  issued_at: number;
  currency_code: string;
  /** ⚠️ 05 v1.0.102 DZ-2 (12 v1.6 task 10): RIDERS and DELIVERY OPEN; absent = none (R29 additive) */
  delivery?: ReportDelivery | undefined;
  /** ⚠️ 14 v0.3 row M-2 (P-46; R29 additive): absent while nobody has a line */
  suppliers?: SupplierDay | undefined;
  sales: {
    invoice_count: number;
    gross_minor: number;
    discounts: {
      count: number;
      value_minor: number;
      by_reason: ReadonlyArray<{ reason_code: string; count: number; value_minor: number }>;
      /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): + reason, bill and decision time (absent on an older Z) */
      entries: ReadonlyArray<{ requester_staff_id: string; approver_staff_id: string | null; method: string; value_minor: number; reason_code?: string; bill_id?: string; at?: number }>;
    };
    service_charge_minor: number;
    net_minor: number;
    /** ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2): Σ the day's sale invoices' delivery-charge lines (after
     *  discount), out of `gross_minor` / `net_minor`; printed "Delivery charges" under "Net sales (items)". Absent = none
     *  (R29 additive: an older Z has none and its Net held them) */
    delivery_charge_minor?: number | undefined;
    taxes: ReadonlyArray<{ tax_code: string; label: string; tax_profile_id: string; payment_class: PaymentClass; rate_bp: number; tax_minor: number }>;
    rounding_minor: number;
    total_minor: number;
    /**
     * ⚠️ Changed by 05 v1.0.101 (row FB-3): the day split by "Sent to {authority}" (outbox state ≠ not_required) and
     * "System only"; credits net against their own kind; gross = Σ total (tax included). Absent when the branch has
     * no authority and nothing was sent (R29 additive: an older Z has none).
     */
    by_fiscal?: { authority: string; sent: ReportFiscalKind; system_only: ReportFiscalKind; sent_later?: ReportFiscalKind };
  };
  credits: {
    count: number;
    value_minor: number;
    by_reason: ReadonlyArray<{ reason_code: string; count: number; value_minor: number }>;
    /** ⚠️ 12 v1.6 (QA R3-13, owner D-16): the X only — Σ the delivery-charge lines of its counted credit notes (a reopen's,
     *  a refunded return's), so Today so far nets the charges as "Sales after returns"; absent = none / a Z (R29 additive) */
    delivery_charge_minor?: number | undefined;
  };
  /** net = sales − credits, as given. */
  net_after_credits_minor: number;
  payments_by_mode: ReadonlyArray<{ mode_name: string; in_minor: number; out_minor: number; change_minor: number }>;
  comps: { value_minor: number; voided_minor: number; removals: { count: number; value_minor: number } };
  voids: ReadonlyArray<{ disposition: string | null; count: number; value_minor: number }>;
  /** ⚠️ 05 v1.0.73 QA15-17: the day's held rounds removed at pay (HeldLinesRemoved, audit `held_removed`, 05 v1.0.72 QA14-12) under Comps, voids, reopens; absent when none (R29 additive) */
  held_removed?: { count: number; value_minor: number } | undefined;
  /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): entries + `at`, `reason_code`, `value_minor`, `bill_id` (absent on an older Z) */
  reopens: {
    count: number;
    value_minor: number;
    entries: ReadonlyArray<{ requester_staff_id: string; approver_staff_id: string | null; at?: number; reason_code?: string; value_minor?: number; bill_id?: string }>;
  };
  /** ⚠️ 07 v0.9.1 §4.3 row 5 (05 patch, Y-4; R29 additive): the day's return credits (not a reopen's) by reason; absent: none */
  returns_by_reason?: Record<string, { count: number; value_minor: number }>;
  /** ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21; R29 additive): the day's returns — count, Σ their credit notes (the money
   *  refunded), by approving manager; absent: none */
  returns?: { count: number; value_minor: number; approvers: ReadonlyArray<{ approver_staff_id: string; count: number; value_minor: number }> };
  petty_cash: ReadonlyArray<{ category_name: string; kind: string; amount_minor: number }>;
  /** ⚠️ 05 v1.0.41 DB-9: the day's drops to the safe (not an expense); absent on a Z stored before v1.0.41 (R29). */
  cash_to_safe?: { count: number; amount_minor: number } | undefined;
  open_advances: ReadonlyArray<{ staff_id: string; amount_minor: number; age_minutes: number }>;
  shifts: ReadonlyArray<{
    /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): the shift's id (absent on an older Z) */
    shift_id?: string;
    staff_id: string;
    float_minor: number;
    expected_minor: number | null;
    counted_minor: number | null;
    variance_minor: number | null;
    /** ⚠️ 05 v1.0.54 R5-39: the shift's wallet not received, its own line (absent on a report issued before v1.0.54, R29) */
    not_received_minor?: number;
    skipped: boolean;
    signoff_state: string | null;
    /** ⚠️ 05 v1.0.57 P8 (R6-10): Not received after the shift closed (absent = none) */
    /** ⚠️ 05 v1.0.59 QA7-1 (R7-1): + `by_staff_id`, the manager who marked it (absent on a Z issued before v1.0.59) */
    after_close?: ReadonlyArray<{ mode_name: string; amount_minor: number; signoff_state: string | null; by_staff_id?: string }>;
    /** ⚠️ 05 v1.0.62 QA9-20 (R9-20): the shift's open / close times (null = open); absent on a Z issued before v1.0.62 */
    opened_at?: number;
    closed_at?: number | null;
    /** ⚠️ 07 v0.9.1 §4.3 (05 patch, Y-4; R29 additive): the counter's reason code (absent: none, or an older Z) */
    reason_code?: string;
  }>;
  /** ⚠️ 05 v1.0.62 QA9-3 (R9-3): + the counter's reason code (absent on a Z issued before v1.0.62, or none given) */
  variance_signoffs: ReadonlyArray<{ shift_date: string; staff_id: string; amount_minor: number; outcome: string; approver_staff_id: string | null; at: number; reason_code?: string }>;
  pending_signoffs: ReadonlyArray<{ shift_date: string; staff_id: string; amount_minor: number; reason_code?: string }>;
  /** ⚠️ 05 v1.0.71 QA13-20: `out_minor` = the cash this taker paid out (a give-back), printed on its own line */
  takings_by_taker: ReadonlyArray<{ staff_id: string; amount_minor: number; out_minor?: number }>;
  full_refunds: { count: number; value_minor: number };
  fiscal: { pending: number; acked: number; rejected: number; not_required: number };
  bills: { count: number; average_minor: number };
  /** X only. */
  open_bills: ReadonlyArray<{ identifier: string; open_minutes: number; flagged: boolean }>;
  carried_over: ReadonlyArray<{ label: string; carried_in: boolean }>;
  /** ⚠️ 05 v1.0.68 QA11-6 (R11-6): the bills carried in from the previous Z / out by this day (count + money); absent: none */
  brought_bills?: { count: number; amount_minor: number };
  carried_bills?: { count: number; amount_minor: number };
  brought_forward: ReadonlyArray<{ mode_name: string; staff_id: string; amount_minor: number }>;
  carried_forward: ReadonlyArray<{ mode_name: string; staff_id: string; amount_minor: number }>;
  /**
   * ⚠️ 05 v1.0.41 DB-4 (owner 2026-11-29 DESK-BUILD, R2): the day's live `static_qr` payments not verified (unverified +
   * flagged), listed; absent on a Z issued before v1.0.41.
   */
  unverified?: ReportUnverified;
  /**
   * ⚠️ 05 v1.0.41 DB-5 (R3): per card machine, POS vs the typed settlement (frozen at the close); absent before v1.0.41.
   * ⚠️ 05 v1.0.50 S1: no longer written (card machines removed); a Z issued between v1.0.41 and v1.0.50 keeps it.
   */
  card_settlement?: ReadonlyArray<ReportCardSettlement>;
  /** ⚠️ 05 v1.0.50 S1: per card METHOD, POS vs the typed total (frozen at the close); absent before v1.0.50. */
  card_methods?: ReadonlyArray<ReportCardMethod>;
  /**
   * ⚠️ 05 v1.0.50 S5: the day's wallet payments marked "Not received" — shortages on the shifts that took them (the
   * bills stay paid); absent on a report issued before v1.0.50.
   */
  not_received?: ReportNotReceived;
}

/** ⚠️ 05 v1.0.50 S5: the X / Z "Wallet not received" line. */
export interface ReportNotReceived {
  count: number;
  amount_minor: number;
  /** ⚠️ 05 v1.0.68 QA11-5 (R11-5): the managers who marked them (staff ids; absent on an older Z) */
  marked_by?: readonly string[];
  /** ⚠️ 12r v0.10 DP-12 (05 v1.0.116 B-1 (f); R29 additive): the same money by who carries it, only the choices with some; absent = no
   *  payment made at the door among them (every one is its cashier's) */
  by_charge?: ReadonlyArray<{ charge: 'cashier' | 'rider' | 'restaurant'; count: number; amount_minor: number }>;
}

/** ⚠️ 05 v1.0.50 S1: one card method's day (null typed total = "Not entered"). */
export interface ReportCardMethod {
  mode_id: string;
  name: string;
  pos_total_minor: number;
  typed_total_minor: number | null;
  difference_minor: number | null;
  flagged: boolean;
}

/** ⚠️ 05 v1.0.41 DB-4: the X / Z `unverified` block (staff by id, H16-5; the mode name embedded, G-9). */
export interface ReportUnverified {
  count: number;
  amount_minor: number;
  entries: ReadonlyArray<{ payment_id: string; mode_name: string; amount_minor: number; taken_by_staff_id: string; state: 'unverified' | 'flagged'; /** ⚠️ 05 v1.0.65 QA10-6: still to verify from an earlier day */ from_business_date?: string; /** ⚠️ 05 v1.0.68 QA11-8: that day's DR number */ from_z_no?: number }>;
}

/** ⚠️ 05 v1.0.41 DB-5: one card machine's day (null machine total = "Not entered"). */
export interface ReportCardSettlement {
  machine_id: string;
  name: string;
  pos_total_minor: number;
  machine_total_minor: number | null;
  difference_minor: number | null;
  flagged: boolean;
}

/**
 * ⚠️ 05 v1.0.54 R5-17: whole units for the day report (screens, the trail and the day report use whole rupees) —
 * rounded half away from zero, comma-grouped; `signed` prints a `+` on a positive value.
 */
export function formatWhole(amount_minor: number, exponent: number, o: { signed?: boolean } = {}): string {
  if (!Number.isSafeInteger(amount_minor)) throw new RangeError(`not an integer amount: ${amount_minor}`);
  const unit = 10 ** exponent;
  const whole = Math.sign(amount_minor) * Math.round(Math.abs(amount_minor) / unit);
  const text = (whole < 0 ? '-' : '') + String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return o.signed === true && whole > 0 ? `+${text}` : text;
}

/**
 * ⚠️ 05 v1.0.74 QA16-9 (MAJOR): the rounding row a whole-rupee report (DR, Today so far — slip and screen) shows: what
 * the PRINTED lines leave to the printed Total (Total − net − service charge − each tax, each as printed), in minor
 * units (a whole number of rupees). DR-0002 printed taxes 354.56 → 355 and 42.55 → 43 and a rounding of +0.89 → +1, so
 * its lines read 3,466 against 3,465. No stored amount changes; only the row shown.
 */
export function reportRoundingShown(
  s: Pick<ReportDocInput['sales'], 'net_minor' | 'service_charge_minor' | 'taxes' | 'total_minor' | 'delivery_charge_minor'>,
  exponent: number,
): number {
  const unit = 10 ** exponent;
  const w = (v: number) => Math.sign(v) * Math.round(Math.abs(v) / unit) * unit;
  // ⚠️ 05 DZ-7: the "Delivery charges" row is one of the printed lines too
  return w(s.total_minor) - w(s.net_minor) - w(s.delivery_charge_minor ?? 0) - w(s.service_charge_minor) - s.taxes.reduce((a, t) => a + w(t.tax_minor), 0);
}

/** ⚠️ 05 v1.0.76 QA17 NIT 36: the return reasons as the desk's return sheet names them (05 DB-12 codes) */
const RETURN_REASON_TEXT: Readonly<Record<string, string>> = { cold: 'Cold / not fresh', wrong_item: 'Wrong item served', quality: 'Taste / quality', late: 'Took too long' };

/** ⚠️ 05 v1.0.54 R5-53: a reason / disposition code as a label ("regular_customer" → "Regular customer"); never a raw key. */
export function codeLabel(code: string | null, none = 'No disposition'): string {
  if (code === null || code === '') return none;
  const words = code.replace(/[_-]+/g, ' ').trim();
  return words === '' ? none : words.charAt(0).toUpperCase() + words.slice(1);
}

/** ⚠️ 05 v1.0.54 R5-18 guard on the slip: a token is "Token 7", never "#7" (the hub's list identifier). */
function visibleLabel(label: string): string {
  // ⚠️ 05 v1.0.68 QA11 NIT: a parking key reads "Parking · LEB 118" (the hub's "PARKING LEB 118 SEDAN")
  const parking = /^PARKING\s+(.*?)\s+(SEDAN|MINI|LARGE)$/.exec(label.trim());
  if (parking !== null && parking[1] !== '') return `Parking · ${parking[1]}`;
  return label.replace(/^#(\d+)/, 'Token $1');
}

/**
 * ⚠️ 05 v1.0.68 QA11-8 (R11-8): where a payment still to verify comes from — its day, or its DR number when that day
 * shares the report's date (two day sessions on one date)
 */
export function verifyFrom(e: { from_business_date?: string; from_z_no?: number }, reportDate: string): string {
  if (e.from_z_no !== undefined && e.from_business_date === reportDate) return `DR-${String(e.from_z_no).padStart(4, '0')}`;
  return e.from_business_date ?? '';
}

/** ⚠️ 12r v0.10 DP-12: who carries a payment that never came */
const CHARGE_TEXT = { cashier: 'By cashier', rider: 'By rider', restaurant: 'By restaurant' } as const; // 01b #55: no fixed role name in the code

/** ⚠️ 05 v1.0.68 QA11-5 (R11-5): " marked by Imran" ("" when unknown) — never "asked …, approved …" */
function markedBy(ids: readonly string[] | undefined, name: (id: string) => string): string {
  return ids === undefined || ids.length === 0 ? '' : ` marked by ${ids.map(name).join(', ')}`;
}

/** ⚠️ 05 v1.0.68 QA11-6: "1 bill" / "9 bills" */
function forwardBillsText(count: number): string {
  return `${count} ${count === 1 ? 'bill' : 'bills'}`;
}

/** ⚠️ 05 v1.0.102 DZ-4: the Z / X delivery sections; nothing when `delivery` is absent; zero lines left out. */
/** 14 v0.3 P-46: the first two are inside PETTY CASH above, the rest never touched the drawer. */
function supplierRows(s: SupplierDay | undefined, m: (v: number) => string, row: (left: string, right: string | number) => DocBlock[], section: (title: string) => DocBlock[]): DocBlock[] {
  if (s === undefined) return [];
  const some = (label: string, v: number) => (v === 0 ? [] : row(label, m(v)));
  return [
    ...section('SUPPLIERS'),
    ...some('Paid from the counter (in petty cash)', s.counter_minor),
    ...some('Money back to the counter (in petty cash)', s.counter_back_minor),
    ...some('Paid by the owner (not from the drawer)', s.owner_minor),
    ...some('Paid by bank (not from the drawer)', s.bank_minor),
    ...some('Money back to the owner', s.owner_back_minor),
    ...s.put_right.flatMap((p) => row('Put right from an earlier shift', `${m(p.from_minor)} -> ${p.to_minor === null ? '0' : m(p.to_minor)}`)),
    ...row('We owe now', m(s.owed_minor)),
    ...(s.to_follow === 0 ? [] : row('Bills without an amount', s.to_follow)),
    ...some('They have money of ours', s.advance_minor),
  ];
}

function deliveryLines(
  d: ReportDelivery | undefined,
  name: (id: string | null) => string,
  m: (v: number) => string,
  row: (left: string, right: string | number) => DocBlock[],
  section: (title: string) => DocBlock[],
): DocBlock[] {
  if (d === undefined) return [];
  const riders = d.riders.flatMap((r) => [
    { text: name(r.rider_staff_id), bold: true } as DocBlock,
    ...([
      ['Floats out', r.floats_out_minor],
      ['Floats back', r.floats_returned_minor],
      ['COD collected', r.cod_collected_minor],
      ['Short (loss)', r.short_loss_minor],
      ['Short (owed)', r.short_owed_minor],
      ['Owed repaid', r.owed_repaid_minor],
      ['Owed written off', r.owed_written_off_minor],
      ['Extra', r.extra_minor],
      // ⚠️ 12r v0.10 (05 v1.0.116 B-1 (h))
      ['Owed closed by a return', r.owed_covered_minor ?? 0],
      [`Not received, charged (${r.owed_charged?.count ?? 0})`, r.owed_charged?.amount_minor ?? 0], // QA R-74
      ['Charge taken off', r.owed_lifted_minor ?? 0],
      ['Repaid, given back', r.owed_returned_minor ?? 0],
    ] as const).flatMap(([label, v]) => (v === 0 ? [] : row(`  ${label}`, m(v)))),
    { text: `  Trips ${r.trips} - delivered ${r.delivered} - came back ${r.came_back}` } as DocBlock,
    ...(r.avg_delivered_minutes === null ? [] : row('  Avg to door', `${r.avg_delivered_minutes} min`)),
  ]);
  const o = d.open;
  const open = [
    ...(o.paid_out.count === 0 ? [] : row(`Paid on the road (${o.paid_out.count})`, m(o.paid_out.amount_minor))),
    ...(o.refunds_owed.count === 0 ? [] : row(`Refunds owed (${o.refunds_owed.count})`, m(o.refunds_owed.amount_minor))),
    ...(o.money_held.count === 0 ? [] : row(`Money held, cancelled (${o.money_held.count})`, m(o.money_held.amount_minor))),
    ...o.floats.flatMap((f) => row(`Float out ${name(f.rider_staff_id)} ${f.age_minutes} min`, m(f.amount_minor))),
    ...o.receivables.flatMap((x) => row(`Owed ${name(x.rider_staff_id)} from ${x.from_business_date}`, m(x.amount_minor))),
    // ⚠️ 12r v0.10 DP-11, §3.7a row 3
    ...(o.door_open === undefined ? [] : row(`Door payments open (${o.door_open.count})`, m(o.door_open.amount_minor))),
    ...(o.door_not_checked === undefined ? [] : row(`Not checked at the door (${o.door_not_checked.count})`, m(o.door_not_checked.amount_minor))),
  ];
  // ⚠️ 12r v0.10 §11.1: the cash out and the money it was for, so the difference is seen
  const door = d.door === undefined ? [] : [
    ...(d.door.returned.count === 0 ? [] : row(`Door payment returned (${d.door.returned.count})`, m(-d.door.returned.amount_minor))),
    ...d.door.proved_later.flatMap((x) => row(`${slipMethodName(x.mode_name)} proved later`, m(x.amount_minor))),
  ];
  return [...(riders.length === 0 ? [] : [...section('RIDERS'), ...riders]), ...(door.length === 0 ? [] : [...section('DOOR PAYMENTS'), ...door]), ...(open.length === 0 ? [] : [...section('DELIVERY OPEN'), ...open])];
}

/**
 * ⚠️ 05 v1.0.119 CD-1 (QA R-85): the card differences of the close, for the paper and the closed day on the screen: each method whose
 * typed total differs. The slip total is ours + the difference, so a typed refunds line (R3-28a) is in it. None on Today so far.
 */
export function cardSlipDifferences(report: Pick<ReportDocInput, 'kind' | 'card_methods'>): Array<{ mode_id: string; name: string; slip_minor: number; ours_minor: number; difference_minor: number }> {
  if (report.kind !== 'z') return [];
  return (report.card_methods ?? []).flatMap((c) =>
    c.typed_total_minor === null || c.difference_minor === null || c.difference_minor === 0
      ? []
      : [{ mode_id: c.mode_id, name: c.name, slip_minor: c.pos_total_minor + c.difference_minor, ours_minor: c.pos_total_minor, difference_minor: c.difference_minor }],
  );
}

export function buildReportDoc(
  report: ReportDocInput,
  staff_names: Readonly<Record<string, string>>,
  ctx: Pick<DocContext, 'width_cols' | 'currency_exponent' | 'utc_offset_ms'>,
): Doc {
  const cols = ctx.width_cols;
  // ⚠️ 05 v1.0.54 R5-17: whole rupees on the day report, every line (rounding included)
  const m = (v: number) => formatWhole(v, ctx.currency_exponent);
  const ms = (v: number) => formatWhole(v, ctx.currency_exponent, { signed: true });
  const name = (id: string | null) => (id === null ? '-' : Object.hasOwn(staff_names, id) ? staff_names[id]! : id);
  const row = (left: string, right: string | number) => spread(left, String(right), cols);
  const section = (title: string): DocBlock[] => [{ rule: true }, { text: title, bold: true }];
  const s = report.sales;
  const blocks: DocBlock[] = [
    // ⚠️ 05 v1.0.50 R3-Q5 (R3-11, F45): no "Z" / "X" on a slip; ⚠️ 05 v1.0.54 R5-53: the number "DR-0001" in the title
    center(report.kind === 'z' ? `DAY REPORT ${dayReportNo(report.z_no ?? 0)}` : 'TODAY SO FAR (DAY NOT CLOSED)', true),
    center(`${report.business_date} ${report.currency_code}`),
    center(dateTime(report.issued_at, ctx.utc_offset_ms)),
    ...section('SALES'),
    ...row('Invoices (each split part)', s.invoice_count), // ⚠️ 05 v1.0.67 SM-11 (B10.6): what each count counts
    ...row('Gross', m(s.gross_minor)),
    ...row(`Discounts (${s.discounts.count})`, m(-s.discounts.value_minor)),
    // ⚠️ 05 v1.0.54 R5-53: labels, never raw keys
    ...s.discounts.by_reason.flatMap((r) => row(`  ${codeLabel(r.reason_code)} (${r.count})`, m(r.value_minor))),
    // ⚠️ 05 v1.0.76 QA17 NIT 42: a discount nobody had to approve reads "Zain · direct", never "Zain / - Direct"
    ...s.discounts.entries.flatMap((e) =>
      row(e.approver_staff_id === null ? `  ${name(e.requester_staff_id)} · ${codeLabel(e.method).toLowerCase()}` : `  ${name(e.requester_staff_id)} / ${name(e.approver_staff_id)} ${codeLabel(e.method)}`, m(e.value_minor)),
    ),
    // ⚠️ 05 v1.0.70 QA12-10: Net is the items after discount — named so, and before the service charge (labels and
    // order only; every figure as v1.0.69)
    ...row('Net sales (items)', m(s.net_minor)),
    // ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2): delivery charges their own line, never inside item sales
    ...((s.delivery_charge_minor ?? 0) !== 0 ? row('Delivery charges', m(s.delivery_charge_minor!)) : []),
    ...row('Service charge', m(s.service_charge_minor)),
    // ⚠️ 05 v1.0.54 R5-53: "Sales tax 16% cash" — never the tax profile's id
    // ⚠️ 05 v1.0.76 QA17 NIT 29: the non-cash rate covers wallets and card alike: "digital", as the screen says
    ...s.taxes.flatMap((t) => row(`${t.label} ${formatRateBp(t.rate_bp)} ${t.payment_class === 'digital' ? 'digital' : CLASS_LABEL[t.payment_class]}`, m(t.tax_minor))),
    // ⚠️ 05 v1.0.74 QA16-9: the rounding the printed lines leave to the Total (never the paise rounding rounded again)
    ...row('Rounding', m(reportRoundingShown(s, ctx.currency_exponent))),
    ...spread('Total', m(s.total_minor), cols, true),
    // ⚠️ Changed by 05 v1.0.101 (row FB-3): the two kinds, for the year-end totals
    ...(s.by_fiscal === undefined
      ? []
      : [
          ...row(`Sent to ${s.by_fiscal.authority} (${s.by_fiscal.sent.invoice_count})`, m(s.by_fiscal.sent.gross_minor)),
          ...row(`  tax`, m(s.by_fiscal.sent.tax_minor)),
          ...row(`System only (${s.by_fiscal.system_only.invoice_count})`, m(s.by_fiscal.system_only.gross_minor)),
          ...row(`  tax`, m(s.by_fiscal.system_only.tax_minor)),
          ...(s.by_fiscal.sent_later === undefined
            ? []
            : [...row(`Sent later, earlier days (${s.by_fiscal.sent_later.invoice_count})`, m(s.by_fiscal.sent_later.gross_minor)), ...row(`  tax`, m(s.by_fiscal.sent_later.tax_minor))]),
        ]),
    ...section('CREDITS'),
    ...row(`Credits (${report.credits.count})`, m(report.credits.value_minor)),
    // ⚠️ 05 v1.0.76 QA17 NIT 36: a return reason in the words the cashier picked ("Took too long", never "Late")
    ...report.credits.by_reason.flatMap((r) => row(`  ${RETURN_REASON_TEXT[r.reason_code] ?? codeLabel(r.reason_code)} (${r.count})`, m(r.value_minor))),
    ...row(`Full refunds (${report.full_refunds.count})`, m(report.full_refunds.value_minor)),
    // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line, by approving manager (absent: none)
    ...(report.returns === undefined
      ? []
      : [
          ...row(`Returns (${report.returns.count})`, m(report.returns.value_minor)),
          ...report.returns.approvers.flatMap((a) => row(`  approved by ${name(a.approver_staff_id)} (${a.count})`, m(a.value_minor))),
        ]),
    ...spread('Net (sales - credits)', m(report.net_after_credits_minor), cols, true),
    ...section('PAYMENTS BY MODE'),
    ...report.payments_by_mode.flatMap((p) => [
      { text: slipMethodName(p.mode_name) }, // ⚠️ 05 v1.0.56 L2
      ...row('  In', m(p.in_minor)),
      ...row('  Out', m(-p.out_minor)),
      // ⚠️ 05 v1.0.73 QA15-17: "In" is already net of the change — the change is a memo, never a line that adds
      ...row('  Change (in In)', m(p.change_minor)),
    ]),
    // ⚠️ 05 v1.0.68 QA11-6 (R11-6): the carried bills, count + money (never 0 when bills were carried)
    ...(report.brought_bills === undefined ? [] : row(`Brought forward (${forwardBillsText(report.brought_bills.count)})`, m(report.brought_bills.amount_minor))),
    ...report.brought_forward.flatMap((b) => row(`Brought forward ${slipMethodName(b.mode_name)} ${name(b.staff_id)}`, m(b.amount_minor))),
    ...(report.carried_bills === undefined ? [] : row(`Carried forward (${forwardBillsText(report.carried_bills.count)})`, m(report.carried_bills.amount_minor))),
    ...report.carried_forward.flatMap((c) => row(`Carried forward ${slipMethodName(c.mode_name)} ${name(c.staff_id)}`, m(c.amount_minor))),
    // ⚠️ 05 v1.0.41 DB-9: drops to the safe, their own line (not petty cash)
    ...(report.cash_to_safe === undefined ? [] : row(`Cash to safe (${report.cash_to_safe.count})`, m(report.cash_to_safe.amount_minor))),
    // ⚠️ 05 v1.0.119 CD-1 (QA R-85): beside the money, in no sum; no difference = no line
    ...((list) =>
      list.length === 0
        ? []
        : [
            ...section('CARD SLIP'),
            ...list.flatMap((c) => [
              ...(list.length === 1 ? [] : [{ text: slipMethodName(c.name) }]),
              ...row('Slip total', m(c.slip_minor)),
              ...row('Our total', m(c.ours_minor)),
              ...row(c.difference_minor < 0 ? 'Short' : 'Extra', m(Math.abs(c.difference_minor))),
            ]),
          ])(cardSlipDifferences(report)),
    ...section('TAKINGS BY TAKER'),
    // ⚠️ 05 v1.0.71 QA13-20: "Ali" = what he took in, "Ali (cash back)" = what he paid out (his drawer); Σ = the net
    ...report.takings_by_taker.flatMap((t) =>
      (t.out_minor ?? 0) > 0
        ? [...row(name(t.staff_id), m(t.amount_minor + t.out_minor!)), ...row(`${name(t.staff_id)} (cash back)`, m(-t.out_minor!))]
        : row(name(t.staff_id), m(t.amount_minor)),
    ),
    ...section('COMPS, VOIDS, REOPENS'),
    ...row('Comps', m(report.comps.value_minor)),
    ...row('Voided comps', m(report.comps.voided_minor)),
    ...row(`Comp removals (${report.comps.removals.count})`, m(report.comps.removals.value_minor)),
    ...report.voids.flatMap((v) => row(`Voids ${codeLabel(v.disposition).toLowerCase()} (${v.count})`, m(v.value_minor))),
    // ⚠️ 05 v1.0.73 QA15-17: the day's held rounds removed at pay (HeldLinesRemoved, audit `held_removed`, 05 v1.0.72 QA14-12) under Comps, voids, reopens; absent when none (R29 additive)
    ...(report.held_removed === undefined ? [] : row(`Held removed at pay (${report.held_removed.count})`, m(report.held_removed.value_minor))),
    ...row(`Reopens (${report.reopens.count})`, m(report.reopens.value_minor)),
    ...report.reopens.entries.map((e) => ({ text: `  ${name(e.requester_staff_id)} / ${name(e.approver_staff_id)}` })),
    // ⚠️ 05 v1.0.50 S5: the day's wallet money marked Not received (shortages on their shifts; the bills stay paid)
    ...(report.not_received === undefined || report.not_received.count === 0 ? [] : row(`Wallet not received (${report.not_received.count})${markedBy(report.not_received.marked_by, name)}`, m(report.not_received.amount_minor))),
    // ⚠️ 12r v0.10 DP-12: one line per choice
    ...(report.not_received?.by_charge ?? []).flatMap((c) => row(`  ${CHARGE_TEXT[c.charge]} (${c.count})`, m(c.amount_minor))),
    // ⚠️ 05 v1.0.65 QA10-6 (R10-6): a wallet payment still to verify from an earlier day stays on every report until it is
    // verified or marked Not received — "To verify · from <day>"; ⚠️ 05 v1.0.76 QA17-13: under its own heading, with the
    // day's own (today's first), never under COMPS, VOIDS, REOPENS
    ...((list) =>
      list.length === 0
        ? []
        : [
            ...section('WALLETS TO VERIFY'),
            ...list.flatMap((e) => row(`To verify ${slipMethodName(e.mode_name)} ${name(e.taken_by_staff_id)}${e.from_business_date === undefined ? '' : ` from ${verifyFrom(e, report.business_date)}`}`, m(e.amount_minor))),
          ])([...(report.unverified?.entries ?? []).filter((e) => e.from_business_date === undefined), ...(report.unverified?.entries ?? []).filter((e) => e.from_business_date !== undefined)]),
    ...section('PETTY CASH'),
    ...report.petty_cash.flatMap((p) => row(`${p.category_name} ${p.kind}`, m(p.amount_minor))),
    ...report.open_advances.flatMap((a) => row(`Advance ${name(a.staff_id)} ${a.age_minutes} min`, m(a.amount_minor))),
    ...supplierRows(report.suppliers, m, row, section), // ⚠️ 14 v0.3 row M-2
    // ⚠️ 05 v1.0.102 DZ-4 (12 v1.6 §4.3 BL-4): RIDERS and DELIVERY OPEN, their own function (05 v1.0.101 FB-3's lines stay apart)
    ...deliveryLines(report.delivery, name, m, row, section),
    ...section('SHIFTS'),
    ...report.shifts.flatMap((sh) => {
      // B23: on the X, a shift's expected cash is hidden until it is counted
      const hide = report.kind === 'x' && sh.counted_minor === null;
      // ⚠️ 05 v1.0.54 R5-49: the spec's words (Opening cash, Expected cash, Difference); R5-39: the wallet not
      // received is its own line, never in the expected cash or the difference
      return [
        // ⚠️ 05 v1.0.62 QA9-20 (R9-20): the name and the shift's times ("Ali 9:00 AM-1:30 PM") — two shifts of one person
        { text: `${name(sh.staff_id)}${shiftTimes(sh, ctx.utc_offset_ms)}${sh.skipped ? ' - count skipped' : ''}`, bold: true },
        ...row('  Opening cash', m(sh.float_minor)),
        ...row('  Expected cash', hide ? 'hidden' : sh.expected_minor === null ? '-' : m(sh.expected_minor)),
        ...row('  Counted', sh.counted_minor === null ? '-' : m(sh.counted_minor)),
        ...row('  Difference', hide || sh.variance_minor === null ? '-' : ms(sh.variance_minor)),
        ...((sh.not_received_minor ?? 0) > 0 ? row('  Wallet not received', m(-(sh.not_received_minor ?? 0))) : []),
        ...(sh.signoff_state !== null ? [{ text: `  ${sh.signoff_state}` }] : []),
      ];
    }),
    ...section('DIFFERENCE SIGN-OFFS'),
    // ⚠️ 05 v1.0.62 QA9-3 (R9-3): "2026-12-01 Sana Extra  +62", then "  Don't know - approved Imran <when>" (the reason when
    // the Z has it; the note's text is never in the Z, H3-5)
    ...report.variance_signoffs.flatMap((v) => [
      ...row(`${v.shift_date} ${name(v.staff_id)} ${extraShort(v.amount_minor)}`, ms(v.amount_minor)),
      { text: `  ${v.reason_code === undefined ? '' : `${diffReasonText(v.reason_code)} - `}${v.outcome} ${name(v.approver_staff_id)} ${dateTime(v.at, ctx.utc_offset_ms)}` },
    ]),
    // ⚠️ 05 v1.0.57 P8 (R6-10): a closed shift's After close lines, listed separately, each with its own sign-off
    ...report.shifts.flatMap((sh) =>
      // ⚠️ 05 v1.0.59 QA7-1 (R7-1): "marked by <manager>" — the manager who marked it is the sign-off
      // ⚠️ 12r v0.10 DP-12b: a minus amount = taken off the cashier after her shift closed: a plus on the paper
      (sh.after_close ?? []).flatMap((a) =>
        row(`After close ${name(sh.staff_id)} ${slipMethodName(a.mode_name)} ${a.by_staff_id !== undefined ? `${a.amount_minor < 0 ? 'taken off' : 'marked'} by ${name(a.by_staff_id)}` : (a.signoff_state ?? '')}`.trim(), ms(-a.amount_minor)),
      ),
    ),
    ...section('PENDING SIGN-OFFS'),
    ...report.pending_signoffs.flatMap((p) => [
      ...row(`${p.shift_date} ${name(p.staff_id)} ${extraShort(p.amount_minor)}`, ms(p.amount_minor)), // ⚠️ 05 v1.0.62 QA9-3
      ...(p.reason_code === undefined ? [] : [{ text: `  ${diffReasonText(p.reason_code)}` }]),
    ]),
    ...section('FISCAL'),
    ...row('Pending', report.fiscal.pending),
    ...row('Acked', report.fiscal.acked),
    ...row('Rejected', report.fiscal.rejected),
    ...row('Not required', report.fiscal.not_required),
    ...section('BILLS'),
    ...row('Bills (split bill = 1)', report.bills.count), // ⚠️ SM-11
    ...row('Average bill', m(report.bills.average_minor)),
    ...(report.kind === 'x'
      ? report.open_bills.flatMap((b) => row(`${visibleLabel(b.identifier)} open ${b.open_minutes} min`, b.flagged ? 'OPEN TOO LONG' : ''))
      : []),
    ...report.carried_over.map((c) => ({ text: `${visibleLabel(c.label)} ${c.carried_in ? 'carried in' : 'carried over'}` })),
    ...END,
  ];
  return { width_cols: cols, blocks };
}

// ------------------------------------------------------------------------------------------------------ shift report

/**
 * ⚠️ 05 v1.0.67 SM-4 (system map B7.2): the shift report printed at shift close — the hub's shift view of a COUNTED
 * shift (never before the count: blind count, B23). Whole rupees as the day report (R5-17); the same words as its
 * SHIFTS section (Opening cash, Expected cash, Counted, Difference).
 */
export interface ShiftReportDocInput {
  staff_name: string | null;
  /** the drawer device's own name; null = not a drawer shift */
  drawer_name: string | null;
  opened_at: number;
  closed_at: number;
  float_minor: number;
  /** the cash methods' in − out of this shift (the net cash; ⚠️ 05 v1.0.71 QA13-11: `in` is already tendered − change,
   *  never take the change off again — `shiftCashLines`) */
  cash_taken_minor: number;
  /** ⚠️ 05 v1.0.70 QA12-11: the cash given back (the cash methods' out: returns, a reopen's give-back). ⚠️ 05 v1.0.71
   *  QA13-11: the report always shows "Cash taken" (Σ in: tendered − change, once), "Cash back (returns)" and "Net cash"
   *  (= cash_taken_minor); the hub fills both from `shiftCashLines` */
  cash_back_minor?: number;
  /** ⚠️ 05 v1.0.71 QA13-11: an advance's returned cash landed on this drawer (`shiftCashLines`); > 0 → its own line, so
   *  the slip adds up on its own */
  advances_returned_minor?: number;
  /** every other method of this shift (in − out), in the branch's order */
  methods: ReadonlyArray<{ name: string; net_minor: number }>;
  petty_in_minor: number;
  petty_out_minor: number;
  cash_to_safe_minor: number;
  expected_minor: number | null;
  counted_minor: number | null;
  variance_minor: number | null;
  not_received_minor: number;
  /** ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 §4.3 BL-4, H4-m8): the shift's rider money; absent = none */
  rider?: ShiftRiderMoney | undefined;
  /** ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 "also on the shift paper"): the delivery charges of the sale invoices paid
   *  into this shift — a memo on its own line after the count (inside the takings above, never a cash move); absent / 0 = none */
  delivery_charge_minor?: number | undefined;
  /** ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns refunded out of this shift — count, Σ the refund payments,
   *  the approving managers' names; a memo after the count (absent / count 0 = none) */
  returns?: { count: number; amount_minor: number; approvers: readonly string[] } | undefined;
}

export function buildShiftReportDoc(s: ShiftReportDocInput, ctx: Pick<DocContext, 'width_cols' | 'currency_exponent' | 'utc_offset_ms'>): Doc {
  const cols = ctx.width_cols;
  const m = (v: number) => formatWhole(v, ctx.currency_exponent);
  const ms = (v: number) => formatWhole(v, ctx.currency_exponent, { signed: true });
  const row = (left: string, right: string) => spread(left, right, cols);
  const back = s.cash_back_minor ?? 0;
  const blocks: DocBlock[] = [
    center('SHIFT REPORT', true),
    { text: `${s.staff_name ?? '-'}${shiftTimes({ opened_at: s.opened_at, closed_at: s.closed_at }, ctx.utc_offset_ms)}`, bold: true },
    ...(s.drawer_name === null ? [] : [{ text: s.drawer_name }]),
    { text: dayText(s.closed_at, ctx.utc_offset_ms) },
    { rule: true },
    ...row('Opening cash', m(s.float_minor)),
    // ⚠️ 05 v1.0.70 QA12-11: cash in and cash back on their own lines, then the net; ⚠️ 05 v1.0.71 QA13-11: always all
    // three (a shift with no cash back prints "Cash back (returns) 0"), so the paper reads the same on every shift
    ...row('Cash taken', m(s.cash_taken_minor + back)),
    ...row('Cash back (returns)', m(back === 0 ? 0 : -back)),
    ...row('Net cash', m(s.cash_taken_minor)),
    ...s.methods.flatMap((x) => row(slipMethodName(x.name), m(x.net_minor))),
    ...(s.petty_in_minor > 0 ? row('Petty cash in', m(s.petty_in_minor)) : []),
    ...(s.petty_out_minor > 0 ? row('Petty cash out', m(-s.petty_out_minor)) : []),
    ...(s.cash_to_safe_minor > 0 ? row('Cash to safe', m(-s.cash_to_safe_minor)) : []),
    // ⚠️ 05 v1.0.102 DZ-5: the rider money, so the paper adds up (H4-m8); never shown as "Advances returned".
    // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): gross — Change money out / back, Rider short, Rider extra (an older view: DZ-5's
    // net "Rider cash back"); − out + back − short + extra = DZ-5's − floats out + cash back, so Expected is unchanged
    ...((s.rider?.floats_out_minor ?? 0) > 0 ? row('Change money out', m(-s.rider!.floats_out_minor)) : []),
    ...riderSumLines(s.rider).flatMap(([label, v]) => row(label, m(v))),
    ...((s.rider?.short_repaid_minor ?? 0) > 0 ? row('Rider short repaid', m(s.rider!.short_repaid_minor)) : []),
    ...((s.rider?.door_returned_minor ?? 0) > 0 ? row('Door payment returned', m(-s.rider!.door_returned_minor!)) : []), // ⚠️ 12r v0.10 §11.1
    ...((s.advances_returned_minor ?? 0) !== 0 ? row('Advances returned', m(s.advances_returned_minor!)) : []), // ⚠️ QA13-11
    { rule: true },
    ...row('Expected cash', s.expected_minor === null ? '-' : m(s.expected_minor)),
    ...row('Counted', s.counted_minor === null ? '-' : m(s.counted_minor)),
    ...row('Difference', s.variance_minor === null ? '-' : ms(s.variance_minor)),
    ...(s.not_received_minor > 0 ? row('Wallet not received', m(-s.not_received_minor)) : []),
    // ⚠️ 05 DZ-7 (owner D-4 2026-12-21, 12 v1.6 R-2): the shift's delivery charges, their own line behind a rule (a memo:
    // already inside the takings, so the cash sums above never take it)
    // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): the riders' memo lines with it (never in Expected): handed in = for bills + back − short + extra
    // ⚠️ 05 v1.0.103 D-19 (owner D-19): the shift's returns, with who approved them (the cash part is in Cash back above)
    ...memo([
      ...riderMemoLines(s.rider).flatMap(([label, v]) => row(label, m(v))),
      ...((s.returns?.count ?? 0) > 0 ? [...row(`Returns (${s.returns!.count})`, m(s.returns!.amount_minor)), ...(s.returns!.approvers.length === 0 ? [] : [{ text: `  approved by ${s.returns!.approvers.join(', ')}` }])] : []),
      ...((s.delivery_charge_minor ?? 0) !== 0 ? row('Delivery charges', m(s.delivery_charge_minor!)) : []),
    ]),
  ];
  return { width_cols: cols, blocks };
}

const memo = (lines: DocBlock[]): DocBlock[] => (lines.length === 0 ? [] : [{ rule: true }, ...lines]);

/** ⚠️ 05 v1.0.103 DZ-8: the rider lines inside the paper's sum (between Change money out and Rider short repaid). */
function riderSumLines(r: ShiftRiderMoney | undefined): Array<[string, number]> {
  if (r === undefined) return [];
  if (r.floats_back_minor === undefined) return r.cash_back_minor !== 0 ? [['Rider cash back', r.cash_back_minor]] : []; // an older view (DZ-5)
  const lines: Array<[string, number]> = [
    ['Change money back', r.floats_back_minor],
    ['Rider short', -(r.short_minor ?? 0)],
    ['Rider extra', r.extra_minor ?? 0],
    ['Rider extra used', -(r.extra_used_minor ?? 0)], // ⚠️ 12r v0.10 DP-16
  ];
  return lines.filter(([, v]) => v !== 0);
}

/** ⚠️ 05 v1.0.103 DZ-8: the rider memo lines (after the count's lines, never in Expected). */
function riderMemoLines(r: ShiftRiderMoney | undefined): Array<[string, number]> {
  const proved = (r?.proved_later ?? []).map((x): [string, number] => [`${slipMethodName(x.mode_name)} proved later`, x.amount_minor]); // ⚠️ 12r v0.10 §11.1
  if (r?.handed_in_minor === undefined) return proved;
  const lines: Array<[string, number]> = [
    ['Riders handed in', r.handed_in_minor],
    ['  For bills, in Cash taken', r.handed_in_minor - r.cash_back_minor],
    ['Rider short written off', r.written_off_minor ?? 0],
    ...proved,
  ];
  return lines.filter(([, v]) => v !== 0);
}
