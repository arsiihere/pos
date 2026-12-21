// 05 §3.4–§3.8 (B4–B10): pure split arithmetic for bills — tax lists per profile (simple / compound, ≤ 4), the
// inclusive back-calculation, the whole-bill discount spread with the R3 cap, the sticky service charge, the untaxed
// rounding adjustment, the dues and the refund dues, and item / amount / equal splits.
// ⚠️ 05 v1.0.41 DB-2 (TAX RULE, owner): the rate of a payment is its mode's `tax_rate_bp` (seq-1 taxes of taxed
// profiles; an exempt class row stays 0; seq ≥ 2 keep their rows); a split paid at one rate is today's §3.5 at that rate
// (`single(s, r)`); a mixed payment is pro rata — the paid fraction F = Σ net / T(r) (exact BigInt rationals), dues per
// mode, refund dues per mode, and at close the bases apportioned over the (class, rate) groups (replaces `higher_rate`).
// Integer minor units in and out; BigInt inside; half up only at the points §3.5 names. No I/O, no event, no snapshot
// parser: the hub maps the snapshot and the bill's events onto these plain types. Browser-safe.
import { allocateDealMinor, type LineKind } from '../menu-lines.js';
import type {
  DISCOUNT_KINDS,
  MIXED_CLASS_RULES,
  PAYMENT_CLASSES,
  ROUNDING_APPLIES_TO,
  ROUNDING_METHODS,
} from './types.js';

type PaymentClass = (typeof PAYMENT_CLASSES)[number];
type IntegrationStatus = 'integrated' | 'not_integrated';

// ---------------------------------------------------------------------------------------------------------------
// Input types
// ---------------------------------------------------------------------------------------------------------------

/** One live bill line (§3.1, §3.4) in the open part of the bill. */
export interface ComputeLine {
  order_item_id: string;
  /** §3.4: an item, deal and option child are taxed under their own profile; a deal part never (base 0). */
  line_kind: LineKind;
  /** Live units in the open part (units invoiced by a closed split excluded). */
  units: number;
  unit_price_minor: number;
  /** Open base: the §3.1 line base minus Σ its closed-split shares (H2-2), in the bill's price mode. */
  base_minor: number;
  /** The line's tax profile (01a tax class, `ItemAdded.tax_class_id`); null = untaxed. */
  tax_profile_id: string | null;
  /**
   * ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-1 (a), 12 CH-3): false = the line takes no share of the whole-bill discount
   * (the delivery charge line); absent = true.
   */
  discountable?: boolean;
}

/** One rate row of a tax (row A-1 `jurisdiction_tax_rates`, overrides already applied by the snapshot). */
export interface ComputeTaxRate {
  payment_class: PaymentClass;
  integration_status: IntegrationStatus;
  /** `YYYY-MM-DD`; the row is in force on and after this business date. */
  effective_from: string;
  rate_bp: number;
  ref: string | null;
}

export interface ComputeTax {
  seq: number;
  tax_code: string;
  label: string;
  /** Compound = charged on the base plus the taxes before it in the list. */
  compound: boolean;
  rates: readonly ComputeTaxRate[];
}

/** A tax profile resolved for the branch's jurisdiction: its ordered list of 1–4 taxes (§3.4). */
export interface ComputeTaxProfile {
  tax_profile_id: string;
  taxes: readonly ComputeTax[];
}

export interface ComputeRules {
  /** 01a S34: no line or charge is taxed while false. */
  tax_enabled: boolean;
  /** The bill's frozen price mode (`bills.prices_include_tax`, H9-9). */
  prices_include_tax: boolean;
  /** The bill's frozen rounding rule (`bills.rounding_json`, H16-2); step null = no rounding. */
  rounding: {
    step_minor: number | null;
    mode: (typeof ROUNDING_METHODS)[number];
    applies_to: (typeof ROUNDING_APPLIES_TO)[number];
  };
  mixed_class_rule: (typeof MIXED_CLASS_RULES)[number];
  /** The branch's fiscal integration status; picks the rate rows. */
  integration_status: IntegrationStatus;
  /** ISO 4217 minor-unit digits of the bill's currency (row F-6). Nothing here assumes 100 minor units. */
  currency_exponent: number;
}

/**
 * The bill's discount (§3.5 (2), B7). `value`: an amount in minor units, or a percent in basis points.
 * `frozen` is set after the first split close: the frozen amount, Σ the closed splits' D, and `bill_discount_lines`.
 */
export interface ComputeDiscount {
  kind: (typeof DISCOUNT_KINDS)[number];
  value: number;
  frozen: null | { amount_minor: number; closed_discount_minor: number; line_ids: readonly string[] };
}

/** The bill's sticky service charge (B8): its rate, whether it was removed, and the profile that taxes it. */
export interface ComputeServiceCharge {
  rate_bp: number;
  removed: boolean;
  tax_profile_id: string | null;
  source?: 'rule' | 'manual';
}

/** The open splits' plan (§3.8). `none` = the open remainder as one split. */
export type ComputePlan =
  | { mode: 'none'; split_no: number }
  | { mode: 'items'; splits: ReadonlyArray<{ split_no: number; lines: ReadonlyArray<{ order_item_id: string; units: number }> }> }
  | { mode: 'amount'; splits: ReadonlyArray<{ split_no: number; share_minor: number }> }
  | { mode: 'equal'; splits: ReadonlyArray<{ split_no: number }> };

/** One live payment of an open split. `tendered_minor` only on a cash `in` (absent = exact). */
export interface ComputePayment {
  split_no: number;
  /** ⚠️ 05 v1.0.41 DB-2: the payment's mode; its `tax_rate_bp` (from `modes`) is the payment's rate. Absent, or a mode
   *  with no rate: the jurisdiction's rate rows of the payment's class. */
  mode_id?: string;
  /** ⚠️ 05 v1.0.41 DB-27: the mode's `tax_rate_bp` when the payment was taken (`PaymentAdded.tax_rate_bp`); it wins
   *  over the mode's current rate. Absent / null (older payments) = the mode's current rate. */
  tax_rate_bp?: number | null;
  payment_class: PaymentClass;
  direction: 'in' | 'out';
  amount_minor: number;
  tendered_minor?: number | null;
}

/**
 * ⚠️ 05 v1.0.41 DB-2: one payment mode of the billing settings, in `sort_order` (01a v2.13 BD-1). `tax_rate_bp` null =
 * not set (the mode takes no payment, its dues are not computed). The cash dues follow the first active cash-class
 * mode; the card dues the first active `card` mode, else the first active digital mode (DB-2 (4)).
 */
export interface ComputeMode {
  mode_id: string;
  kind: string;
  payment_class: PaymentClass;
  tax_rate_bp: number | null;
  is_active: boolean;
}

export interface ComputeBillInput {
  /** `YYYY-MM-DD`, the issue date the rate rows are read for (B5). */
  business_date: string;
  rules: ComputeRules;
  tax_profiles: readonly ComputeTaxProfile[];
  /** Lines in the order they were added (ties in every allocation go to the earlier line). */
  lines: readonly ComputeLine[];
  discount: ComputeDiscount | null;
  service_charge: ComputeServiceCharge | null;
  plan: ComputePlan;
  payments: readonly ComputePayment[];
  /** ⚠️ 05 v1.0.41 DB-2: the branch's payment modes (all, in sort order). Absent = the class rate rows only. */
  modes?: readonly ComputeMode[];
  /**
   * §3.8 (owner ruling 2026-11-28, QA BUG-1): Σ the closed splits' rounding adjustments `R` (their invoices'
   * `rounding_minor`). The open remainder is rounded as `rnd(G_open − Σ R_closed)`, so the closed and open splits
   * together are the bill rounded once. Absent = 0 (no closed split).
   */
  closed_rounding_minor?: number;
  /**
   * ⚠️ 05 v1.0.63 SC-1 (owner ruling 2026-12-05): the bill's closed splits' service charge — Σ their invoices' charged
   * amounts and Σ their pre-tax nets. The bill's ONE charge is `scAmountOf(closed net + open net)`; the open part
   * carries that charge − the closed amount, so every split of the bill adds up to it. Absent = no closed split.
   */
  closed_service_charge?: { net_minor: number; amount_minor: number };
  /**
   * ⚠️ 05 v1.0.83 QA21-F3 (lead 11 Dec, QA21 follow-up 3): the bill's closed splits as their invoices froze them — each
   * one's lines (units, base share, discount share), charged service charge and realized rounding `R`. With them the
   * open remainder at a rate is rounded with what each closed split's rounding would be AT THAT RATE (the quote it was
   * given there), not the rate it paid at, so the last open split's quote holds when an earlier person paid by card and
   * this one pays cash (T7: Rs 607 stayed 607). Absent = `closed_rounding_minor` alone (as before).
   */
  closed_splits?: readonly ComputeClosedSplit[];
}

/** ⚠️ 05 v1.0.83 QA21-F3: one closed split as compute reads it (see `ComputeBillInput.closed_splits`). */
export interface ComputeClosedSplit {
  /** ⚠️ 05 v1.0.83 QA21-F3 (lead ruling 11 Dec): its number — the absorbing share's tie rule reads it */
  split_no: number;
  lines: readonly ComputeSplitLine[];
  service_charge_minor: number;
  /** the invoice's `rounding_minor` (R) */
  rounding_minor: number;
}

/**
 * One line of one split: its units, base part and discount share. Item split: the assigned units; amount / equal
 * split: the line's live units (the whole line freezes at that close, §5 `closed_split_units`, H1-27).
 */
export interface ComputeSplitLine {
  order_item_id: string;
  line_kind: LineKind;
  units: number;
  unit_price_minor: number;
  base_minor: number;
  discount_minor: number;
  tax_profile_id: string | null;
}

export interface ComputeSplitInput {
  split_no: number;
  business_date: string;
  rules: ComputeRules;
  tax_profiles: readonly ComputeTaxProfile[];
  lines: readonly ComputeSplitLine[];
  service_charge: ComputeServiceCharge | null;
  /** This split's live payments. */
  payments: readonly ComputePayment[];
  /** ⚠️ 05 v1.0.41 DB-2: as `ComputeBillInput.modes`. */
  modes?: readonly ComputeMode[];
  /**
   * §3.8 (owner ruling 2026-11-28): the split's rounded total per class as the bill allocated it (`computeBill`'s
   * `total_targets`); `R = target − G`. Absent = the split rounded alone, `R = rnd(G) − G` (§3.5 (7)).
   * ⚠️ 05 v1.0.41 DB-2: `cash` / `digital` are the totals at the cash / card representative rate; `by_rate` holds
   * every rate the bill allocated, keyed `<class>:<rate_bp>` (`<class>:row` = the class's rate rows).
   */
  total_targets?: { cash: number; digital: number; by_rate?: Readonly<Record<string, number>> } | null;
  /**
   * ⚠️ 05 v1.0.63 SC-1 (owner ruling 2026-12-05): the split's share of the bill's ONE service charge as `computeBill`
   * allocated it (its `service_charge_share`), per rate key as `total_targets.by_rate`. Absent / null = the split is
   * the whole bill: {@link scAmountOf}`(its net)`.
   */
  service_charge_share?: Readonly<Record<string, number>> | null;
}

// ---------------------------------------------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------------------------------------------

/** One tax row per (profile, tax code, payment class) (§3.5 (6), §6.1 `Totals.taxes`). */
export interface ComputeTaxRow {
  tax_profile_id: string;
  tax_code: string;
  label: string;
  seq: number;
  compound: boolean;
  payment_class: PaymentClass;
  rate_bp: number;
  rate_ref: string | null;
  base_minor: number;
  tax_minor: number;
  /** ⚠️ 05 v1.0.41 DB-2 (3): on a mixed (pro rata) invoice, the modes of this row's (class, rate) group. */
  mode_ids?: string[];
}

/** §6.1 `Totals`, plus the pre-tax net `N` and the exact total `G` (§3.5 (3), (6)). */
export interface ComputeTotals {
  subtotal_minor: number;
  discount_minor: number;
  pre_tax_net_minor: number;
  service_charge_minor: number;
  taxes: ComputeTaxRow[];
  exact_total_minor: number;
  rounding_minor: number;
  total_minor: number;
}

export interface ComputeBlock {
  reason: 'tax_unresolved' | 'shares_sum';
  ids: string[];
}

export interface ComputeSplitResult {
  split_no: number;
  /** §3.5 (5): from the live `in` payments only. */
  payment_class: PaymentClass;
  mixed_rule: (typeof MIXED_CLASS_RULES)[number];
  totals: { cash: ComputeTotals; digital: ComputeTotals; as_paid: ComputeTotals };
  lines: ComputeSplitLine[];
  paid_cash_minor: number;
  paid_digital_minor: number;
  balance_minor: number;
  card_due_minor: number;
  cash_due_minor: number;
  card_refund_due_minor: number;
  cash_refund_due_minor: number;
  /** ⚠️ 05 v1.0.41 DB-2 (4): per active mode with a rate, in mode order: its due and its refund due. */
  dues_by_mode: Array<{ mode_id: string; due_minor: number; refund_due_minor: number }>;
  rounding_minor: number;
  change_minor: number;
  blocks: ComputeBlock[];
  /** §3.8: the split's rounded total per class as allocated by the bill (pass back to `computeSplit` at close). */
  total_targets: { cash: number; digital: number; by_rate: Record<string, number> };
  /** ⚠️ 05 v1.0.63 SC-1: the split's share of the bill's one charge per rate key (pass back to `computeSplit` at close). */
  service_charge_share: Record<string, number>;
}

export interface ComputeBillResult {
  splits: ComputeSplitResult[];
  /** The open remainder as one unpaid split at the default class (cash): the check bill and the amount-plan total. */
  totals_default: ComputeTotals;
  /**
   * The same open remainder at the digital class (§3.5 (5), all digital → digital): the check bill's "total if paid
   * by card" line (§6.3, B17; 05-gaps G-25). Rounded by the bill's frozen rule (§3.5 (7)); ⚠️ 05 v1.0.47 R-Q1: under
   * `applies_to: 'cash'` too (every method's total is whole steps).
   */
  totals_default_digital: ComputeTotals;
  /**
   * ⚠️ 05 v1.0.41 DB-2 (4): per active mode (mode order) the open part's due at that mode (Σ the open splits' dues);
   * `tax_rate_bp` / `total_minor` null while the mode's rate is not set.
   */
  totals_by_mode: Array<{ mode_id: string; class: PaymentClass; tax_rate_bp: number | null; total_minor: number | null }>;
  /** Σ the open lines' discount shares. */
  discount_minor: number;
  lines: Array<{ order_item_id: string; discount_minor: number; tags: Array<'tax_unresolved'> }>;
  blocks: ComputeBlock[];
}

// ---------------------------------------------------------------------------------------------------------------
// Integer helpers
// ---------------------------------------------------------------------------------------------------------------

const BP = 10_000n;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function fail(msg: string): never {
  throw new Error(`compute: ${msg}`);
}

function nonNeg(name: string, n: number): bigint {
  if (!Number.isSafeInteger(n) || n < 0) fail(`${name} must be a non-negative safe integer`);
  return BigInt(n);
}

function toSafe(name: string, n: bigint): number {
  const out = Number(n);
  if (!Number.isSafeInteger(out)) fail(`${name} is not a safe integer`);
  return out;
}

/** round_half_up(num / den) for num ≥ 0, den > 0. */
function halfUp(num: bigint, den: bigint): bigint {
  if (num < 0n || den <= 0n) fail('halfUp needs num ≥ 0 and den > 0');
  return (2n * num + den) / (2n * den);
}

function apportionBig(total: bigint, weights: readonly bigint[]): bigint[] {
  if (total === 0n) return weights.map(() => 0n);
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n) fail('apportion: a non-zero total over zero weights');
  const shares = weights.map((w) => (total * w) / sum);
  const rems = weights.map((w) => (total * w) % sum);
  let left = total - shares.reduce((a, b) => a + b, 0n);
  const order = weights.map((_, i) => i).sort((a, b) => {
    const ra = rems[a] as bigint;
    const rb = rems[b] as bigint;
    return ra === rb ? a - b : ra > rb ? -1 : 1;
  });
  for (const i of order) {
    if (left === 0n) break;
    shares[i] = (shares[i] as bigint) + 1n;
    left -= 1n;
  }
  return shares;
}

/**
 * §3.5 (6) H16-12: `floor(total × w_k / Σ w)` each, the left-over minor units one each to the largest fractional
 * parts, ties to the earlier entry; Σ = total, never negative. Weights are any non-negative integers in a common unit.
 */
export function apportionMinor(totalMinor: number, weights: readonly number[]): number[] {
  const total = nonNeg('apportionMinor total', totalMinor);
  const ws = weights.map((w) => nonNeg('apportionMinor weight', w));
  return apportionBig(total, ws).map((s) => toSafe('apportionMinor share', s));
}

function cappedBig(total: bigint, caps: readonly bigint[]): bigint[] {
  const sum = caps.reduce((a, b) => a + b, 0n);
  if (total > sum) fail('allocateCappedMinor: total exceeds Σ caps');
  const shares = apportionBig(total, caps);
  shares.forEach((s, i) => {
    if (s > (caps[i] as bigint)) fail('allocateCappedMinor: share above its cap');
  });
  return shares;
}

/**
 * §3.5 (2) H1-4: largest-remainder allocation of `totalMinor` by the caps as weights; `0 ≤ share ≤ cap` always
 * (property #10d); a total above Σ caps is refused.
 */
export function allocateCappedMinor(totalMinor: number, capsMinor: readonly number[]): number[] {
  const total = nonNeg('allocateCappedMinor total', totalMinor);
  const caps = capsMinor.map((c) => nonNeg('allocateCappedMinor cap', c));
  return cappedBig(total, caps).map((s) => toSafe('allocateCappedMinor share', s));
}

// ---------------------------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------------------------

function checkRules(rules: ComputeRules, business_date: string): void {
  if (!DATE_RE.test(business_date)) fail('business_date must be YYYY-MM-DD');
  if (rules.mixed_class_rule !== 'higher_rate') fail('mixed_class_rule must be higher_rate (v1.0, §3.6)');
  const { step_minor, mode, applies_to } = rules.rounding;
  if (step_minor !== null && (!Number.isSafeInteger(step_minor) || step_minor < 1)) fail('rounding step must be null or ≥ 1');
  if (mode !== 'nearest' && mode !== 'down' && mode !== 'up') fail('rounding mode');
  if (applies_to !== 'all' && applies_to !== 'cash') fail('rounding applies_to');
  if (!Number.isInteger(rules.currency_exponent) || rules.currency_exponent < 0 || rules.currency_exponent > 4) {
    fail('currency_exponent must be an integer 0–4');
  }
}

function checkServiceCharge(sc: ComputeServiceCharge | null): void {
  if (sc === null) return;
  nonNeg('service charge rate_bp', sc.rate_bp);
}

function checkPayments(payments: readonly ComputePayment[]): void {
  for (const p of payments) {
    nonNeg('payment amount_minor', p.amount_minor);
    if (p.payment_class !== 'cash' && p.payment_class !== 'digital') fail('payment class');
    if (p.direction !== 'in' && p.direction !== 'out') fail('payment direction');
    if (p.tendered_minor !== undefined && p.tendered_minor !== null) {
      if (p.payment_class !== 'cash' || p.direction !== 'in') fail('tendered_minor only on a cash in');
      if (nonNeg('tendered_minor', p.tendered_minor) < BigInt(p.amount_minor)) fail('tendered_minor below amount_minor');
    }
    // DB-27: the payment's stored rate, 0 … 10 000
    if (p.tax_rate_bp !== undefined && p.tax_rate_bp !== null && nonNeg('payment tax_rate_bp', p.tax_rate_bp) > BP) fail('payment tax_rate_bp above 10 000');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Tax resolution (§3.4, B5)
// ---------------------------------------------------------------------------------------------------------------

interface ResolvedTax {
  seq: number;
  tax_code: string;
  label: string;
  compound: boolean;
  rate: Record<PaymentClass, { rate_bp: bigint; ref: string | null }>;
}

/** The profile's taxes in list order with the rate row in force per class, or null when unresolved (§3.4). */
type Resolution = Map<string, ResolvedTax[] | null>;

function rateInForce(
  tax: ComputeTax,
  k: PaymentClass,
  status: IntegrationStatus,
  date: string,
): { rate_bp: bigint; ref: string | null } | null {
  let best: ComputeTaxRate | null = null;
  const keys = new Set<string>();
  for (const r of tax.rates) {
    if (!DATE_RE.test(r.effective_from)) fail(`rate effective_from of ${tax.tax_code}`);
    nonNeg('rate_bp', r.rate_bp);
    if (r.rate_bp > 10_000) fail('rate_bp above 10 000');
    const key = `${r.payment_class}|${r.integration_status}|${r.effective_from}`;
    if (keys.has(key)) fail(`two rate rows for ${tax.tax_code} with one key`);
    keys.add(key);
    if (r.payment_class !== k || r.integration_status !== status || r.effective_from > date) continue;
    if (best === null || r.effective_from > best.effective_from) best = r;
  }
  return best === null ? null : { rate_bp: BigInt(best.rate_bp), ref: best.ref };
}

function resolveProfiles(profiles: readonly ComputeTaxProfile[], rules: ComputeRules, date: string): Resolution {
  const out: Resolution = new Map();
  for (const p of profiles) {
    if (out.has(p.tax_profile_id)) fail(`duplicate tax profile ${p.tax_profile_id}`);
    if (p.taxes.length > 4) fail(`profile ${p.tax_profile_id} has more than 4 taxes`);
    const taxes = [...p.taxes].sort((a, b) => a.seq - b.seq);
    const codes = new Set<string>();
    let resolved: ResolvedTax[] | null = taxes.length === 0 ? null : [];
    for (let i = 0; i < taxes.length; i++) {
      const t = taxes[i] as ComputeTax;
      if (i > 0 && t.seq === (taxes[i - 1] as ComputeTax).seq) fail(`duplicate seq in profile ${p.tax_profile_id}`);
      if (codes.has(t.tax_code)) fail(`duplicate tax_code in profile ${p.tax_profile_id}`);
      codes.add(t.tax_code);
      const cash = rateInForce(t, 'cash', rules.integration_status, date);
      const digital = rateInForce(t, 'digital', rules.integration_status, date);
      if (cash === null || digital === null) resolved = null;
      else if (resolved !== null) resolved.push({ seq: t.seq, tax_code: t.tax_code, label: t.label, compound: t.compound, rate: { cash, digital } });
    }
    out.set(p.tax_profile_id, resolved);
  }
  return out;
}

/** The profile a line is taxed under (§3.4), or null when the line is untaxed. */
function lineProfile(line: { line_kind: LineKind; tax_profile_id: string | null }, rules: ComputeRules): string | null {
  if (!rules.tax_enabled || line.line_kind === 'deal_part') return null;
  return line.tax_profile_id;
}

function isUnresolved(profile: string | null, res: Resolution): boolean {
  return profile !== null && (res.get(profile) ?? null) === null;
}

/** The id a `tax_unresolved` block names for an applied service charge whose profile does not resolve. */
export const SERVICE_CHARGE_ID = 'service_charge';

function serviceChargeUnresolved(sc: ComputeServiceCharge | null, rules: ComputeRules, res: Resolution): boolean {
  if (sc === null || sc.removed) return false;
  return isUnresolved(lineProfile({ line_kind: 'item', tax_profile_id: sc.tax_profile_id }, rules), res);
}

// ---------------------------------------------------------------------------------------------------------------
// The service charge (⚠️ 05 v1.0.63 SC-1)
// ---------------------------------------------------------------------------------------------------------------

/** SC-1: the bigint form of {@link scAmountOf}. */
function scBig(net: bigint, rate_bp: number, currency_exponent: number): bigint {
  if (net <= 0n || rate_bp === 0) return 0n;
  const unit = 10n ** BigInt(currency_exponent);
  return halfUp(net * BigInt(rate_bp), BP * unit) * unit;
}

/**
 * ⚠️ 05 v1.0.63 SC-1 (owner ruling 2026-12-05, R9-18): THE service charge rule — the one place it lives. The charge
 * is taken ONCE per bill on its pre-tax net and rounded half up to WHOLE currency units (Rs 1,730 × 5 % = 86.50 →
 * Rs 87); the tax is charged on this amount, so every printed line recomputes. A split takes its share of the bill's
 * one charge ({@link computeBill}), a return's credit the difference of two charges (`returns.ts`), and the day report,
 * X report and Today so far sum the stored charged figures. A net ≤ 0 or a rate of 0 charges nothing.
 */
export function scAmountOf(net_minor: number, rate_bp: number, currency_exponent: number): number {
  if (!Number.isSafeInteger(net_minor)) fail('scAmountOf: net must be a safe integer');
  nonNeg('scAmountOf rate_bp', rate_bp);
  if (!Number.isInteger(currency_exponent) || currency_exponent < 0 || currency_exponent > 4) fail('scAmountOf: currency_exponent must be an integer 0–4');
  return toSafe('service charge', scBig(BigInt(net_minor), rate_bp, currency_exponent));
}

// ---------------------------------------------------------------------------------------------------------------
// One split at one rate (§3.5 (1)–(6); ⚠️ 05 v1.0.41 DB-2 (1), (2): `single(s, r)`)
// ---------------------------------------------------------------------------------------------------------------

/**
 * ⚠️ 05 v1.0.41 DB-2 (1): a rate a split is priced at — a payment class and the mode's `tax_rate_bp` (`r`), or the
 * class's jurisdiction rate rows (`r` null: no mode, or a mode whose rate is not set). `key` names it: `<class>:<bp>`
 * or `<class>:row`. One (class, rate) is one group of DB-2 (3).
 */
interface RateKey {
  key: string;
  k: PaymentClass;
  r: bigint | null;
}

const rowKey = (k: PaymentClass): RateKey => ({ key: `${k}:row`, k, r: null });
const modeKey = (k: PaymentClass, bp: number): RateKey => ({ key: `${k}:${bp}`, k, r: BigInt(bp) });

/**
 * DB-2 (1): the first tax (seq 1) of a taxed profile is charged at the mode's rate, except a profile whose seq-1 row
 * for the class is 0 (exempt stays 0); seq ≥ 2 keep their rows. The row's `ref` stays only when the rate is the row's.
 */
function rateOf(t: ResolvedTax, rk: RateKey): { rate_bp: bigint; ref: string | null } {
  const row = t.rate[rk.k];
  if (rk.r === null || t.seq !== 1 || row.rate_bp === 0n) return row;
  return { rate_bp: rk.r, ref: rk.r === row.rate_bp ? row.ref : null };
}

interface Group {
  profile: string;
  a: bigint; // A_p: Σ (base − discount) of the profile's lines, in the bill's price mode
}

interface ExactTotals {
  subtotal: bigint;
  discount: bigint;
  net: bigint;
  sc: bigint;
  /** The profile the charge is taxed under; null = untaxed (none, tax disabled or unresolved). */
  scProfile: string | null;
  taxes: Array<Omit<ComputeTaxRow, 'base_minor' | 'tax_minor'> & { base: bigint; tax: bigint }>;
  exact: bigint;
}

/**
 * §3.5 (1)–(6) at one rate. `scOverride` (DB-2 (3), a group of a mixed invoice; ⚠️ 05 v1.0.63 SC-1, a split's share
 * of the bill's one charge): the charge amount of this part, instead of {@link scAmountOf}`(N)`.
 */
function exactAt(
  rk: RateKey,
  lines: readonly ComputeSplitLine[],
  sc: ComputeServiceCharge | null,
  rules: ComputeRules,
  res: Resolution,
  scOverride: bigint | null = null,
): ExactTotals {
  let subtotal = 0n;
  let discount = 0n;
  let untaxed = 0n;
  const groups: Group[] = [];
  const byProfile = new Map<string, Group>();
  for (const l of lines) {
    const base = BigInt(l.base_minor);
    const d = BigInt(l.discount_minor);
    subtotal += base;
    discount += d;
    const p = lineProfile(l, rules);
    if (p === null || isUnresolved(p, res)) {
      untaxed += base - d;
      continue;
    }
    let g = byProfile.get(p);
    if (g === undefined) {
      g = { profile: p, a: 0n };
      byProfile.set(p, g);
      groups.push(g);
    }
    g.a += base - d;
  }

  // (3) pre-tax net per profile; inclusive: one rounding per profile on the exact rational back-calculation.
  const perProfile = groups.map((g) => {
    const taxes = res.get(g.profile) as ResolvedTax[];
    const n = taxes.length;
    const den = BP ** BigInt(n);
    const aNum: bigint[] = [];
    let earlier = 0n; // Σ_{j<k} a_j, numerators over den
    for (const t of taxes) {
      const r = rateOf(t, rk).rate_bp;
      const a = t.compound ? (r * (den + earlier)) / BP : r * BP ** BigInt(n - 1);
      aNum.push(a);
      earlier += a;
    }
    let included = 0n;
    if (rules.prices_include_tax && earlier > 0n) included = halfUp(g.a * earlier, den + earlier);
    return { g, taxes, aNum, included, net: g.a - included };
  });
  const net = untaxed + perProfile.reduce((s, x) => s + x.net, 0n);

  // (4) service charge on the pre-tax net, never tax-inclusive, taxed under its profile.
  const applied = sc !== null && !sc.removed;
  const scAmount = !applied ? 0n : scOverride !== null ? scOverride : scBig(net, sc.rate_bp, rules.currency_exponent);
  const scProfileRaw = !applied ? null : lineProfile({ line_kind: 'item', tax_profile_id: sc.tax_profile_id }, rules);
  const scProfile = scProfileRaw !== null && !isUnresolved(scProfileRaw, res) ? scProfileRaw : null;
  if (scProfile !== null && scAmount > 0n && !byProfile.has(scProfile)) {
    const taxes = res.get(scProfile) as ResolvedTax[];
    const g = { profile: scProfile, a: 0n };
    byProfile.set(scProfile, g);
    perProfile.push({ g, taxes, aNum: taxes.map(() => 0n), included: 0n, net: 0n });
  }

  // (6) taxes per profile in list order: the exclusive part rounded at each tax, the included part apportioned.
  const rows: ExactTotals['taxes'] = [];
  for (const pp of perProfile) {
    const scPart = pp.g.profile === scProfile ? scAmount : 0n;
    const exclusivePart = (rules.prices_include_tax ? 0n : pp.net) + scPart;
    const includedShares = apportionBig(pp.included, pp.aNum);
    let earlierExclusive = 0n;
    let earlierRows = 0n;
    pp.taxes.forEach((t, i) => {
      const r = rateOf(t, rk);
      const exBase = exclusivePart + (t.compound ? earlierExclusive : 0n);
      const exTax = halfUp(exBase * r.rate_bp, BP);
      const tax = exTax + (includedShares[i] as bigint);
      const base = pp.net + scPart + (t.compound ? earlierRows : 0n);
      earlierExclusive += exTax;
      earlierRows += tax;
      rows.push({
        tax_profile_id: pp.g.profile,
        tax_code: t.tax_code,
        label: t.label,
        seq: t.seq,
        compound: t.compound,
        payment_class: rk.k,
        rate_bp: Number(r.rate_bp),
        rate_ref: r.ref,
        base,
        tax,
      });
    });
  }
  const exact = net + scAmount + rows.reduce((s, x) => s + x.tax, 0n);
  return { subtotal, discount, net, sc: scAmount, scProfile, taxes: rows, exact };
}

// ---------------------------------------------------------------------------------------------------------------
// Rounding (§3.5 (7), B9)
// ---------------------------------------------------------------------------------------------------------------

function rnd(x: bigint, rules: ComputeRules): bigint {
  const step = rules.rounding.step_minor;
  if (step === null) return x;
  const s = BigInt(step);
  const q = x / s;
  const rem = x % s;
  if (rem === 0n) return x;
  const down = q * s;
  switch (rules.rounding.mode) {
    case 'down':
      return down;
    case 'up':
      return down + s;
    case 'nearest':
      return 2n * rem >= s ? down + s : down;
  }
}

function floorStep(x: bigint, rules: ComputeRules): bigint {
  const step = rules.rounding.step_minor;
  if (step === null || x <= 0n) return x;
  const s = BigInt(step);
  return x - (x % s);
}

/**
 * R for a split of class `k` (§3.5 (7)). ⚠️ 05 v1.0.47 R-Q1 (F2, F53, F11): every payment method's total is whole
 * steps, exactly as cash is — under `applies_to: 'cash'` too (that value now only keeps the cash-only due floor and
 * PAYMENT_CASH_STEP); R stays the untaxed rounding line outside every tax row (§25).
 */
function roundingFor(exact: bigint, k: PaymentClass, rules: ComputeRules): bigint {
  if (!roundsAt(k, rules)) return 0n;
  return rnd(exact, rules) - exact;
}

/**
 * ⚠️ 05 v1.0.41 DB-2 (3) `rnd_k`: the exact rational `num / den ≥ 0` rounded by the bill's rule for class `k` — to
 * the step by the rule's mode where `k` is rounded, else half up to the minor unit.
 */
function rndRational(num: bigint, den: bigint, k: PaymentClass, rules: ComputeRules): bigint {
  if (!roundsAt(k, rules)) return halfUp(num, den);
  const s = BigInt(rules.rounding.step_minor as number);
  const q = num / (den * s);
  const rem = num - q * den * s;
  if (rem === 0n) return q * s;
  switch (rules.rounding.mode) {
    case 'down':
      return q * s;
    case 'up':
      return (q + 1n) * s;
    case 'nearest':
      return 2n * rem >= den * s ? (q + 1n) * s : q * s;
  }
}

function toTotalsOut(e: ExactTotals, r: bigint, modeIds: string[] | null = null): ComputeTotals {
  const total = e.exact + r;
  return {
    subtotal_minor: toSafe('subtotal', e.subtotal),
    discount_minor: toSafe('discount', e.discount),
    pre_tax_net_minor: toSafe('net', e.net),
    service_charge_minor: toSafe('service charge', e.sc),
    taxes: e.taxes.map(({ base, tax, ...row }) => ({
      ...row,
      base_minor: toSafe('tax base', base),
      tax_minor: toSafe('tax', tax),
      ...(modeIds === null ? {} : { mode_ids: [...modeIds] }),
    })),
    exact_total_minor: toSafe('exact total', e.exact),
    rounding_minor: toSafe('rounding', r),
    total_minor: toSafe('total', total),
  };
}

function totalsAt(
  rk: RateKey,
  lines: readonly ComputeSplitLine[],
  sc: ComputeServiceCharge | null,
  rules: ComputeRules,
  res: Resolution,
  target: bigint | null,
  scShare: bigint | null = null,
): { totals: ComputeTotals; total: bigint; e: ExactTotals } {
  const e = exactAt(rk, lines, sc, rules, res, scShare);
  const r = target === null ? roundingFor(e.exact, rk.k, rules) : target - e.exact;
  return { total: e.exact + r, totals: toTotalsOut(e, r), e };
}

/** §3.5 (5): from the live `in` payments only; both classes → cash (the split's class on the invoice, G-27). */
function classOf(hasCash: boolean, hasDigital: boolean): PaymentClass {
  if (hasDigital && !hasCash) return 'digital';
  return 'cash';
}

function checkSplitLines(lines: readonly ComputeSplitLine[]): void {
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.order_item_id)) fail(`duplicate line ${l.order_item_id} in a split`);
    seen.add(l.order_item_id);
    const base = nonNeg('base_minor', l.base_minor);
    if (nonNeg('discount_minor', l.discount_minor) > base) fail(`discount above base on ${l.order_item_id}`);
    nonNeg('unit_price_minor', l.unit_price_minor);
    nonNeg('units', l.units);
    if (l.line_kind === 'deal_part' && l.base_minor !== 0) fail(`deal part ${l.order_item_id} must have base 0 (§3.4)`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Modes and rates (⚠️ 05 v1.0.41 DB-2)
// ---------------------------------------------------------------------------------------------------------------

interface ModeCtx {
  /** The cash dues' rate (DB-2 (4)): the first active cash-class mode's, its rows while it has no rate. */
  cashKey: RateKey;
  /** The card dues' rate: the first active `card` mode's, else the first active digital mode's. */
  digitalKey: RateKey;
  /** Active modes with a rate (mode order), each with its rate. */
  rated: Array<{ mode: ComputeMode; rk: RateKey }>;
  /** Every rate the split's dues are decided on: the two representatives and the rated modes, once each. */
  considered: RateKey[];
  keyOfPayment(p: ComputePayment): RateKey;
}

function checkModes(modes: readonly ComputeMode[] | undefined): void {
  if (modes === undefined) return;
  const ids = new Set<string>();
  for (const m of modes) {
    if (ids.has(m.mode_id)) fail(`duplicate mode ${m.mode_id}`);
    ids.add(m.mode_id);
    if (m.payment_class !== 'cash' && m.payment_class !== 'digital') fail('mode payment class');
    if (m.tax_rate_bp !== null && (nonNeg('mode tax_rate_bp', m.tax_rate_bp) > BP)) fail('mode tax_rate_bp above 10 000');
  }
}

function modeCtxOf(modes: readonly ComputeMode[] | undefined): ModeCtx {
  const list = modes ?? [];
  const byId = new Map(list.map((m) => [m.mode_id, m]));
  const keyOfMode = (m: ComputeMode | undefined, k: PaymentClass): RateKey =>
    m === undefined || m.tax_rate_bp === null || m.payment_class !== k ? rowKey(k) : modeKey(k, m.tax_rate_bp);
  const active = list.filter((m) => m.is_active);
  const cashRep = active.find((m) => m.payment_class === 'cash');
  const digitalRep = active.find((m) => m.payment_class === 'digital' && m.kind === 'card') ?? active.find((m) => m.payment_class === 'digital');
  const cashKey = keyOfMode(cashRep, 'cash');
  const digitalKey = keyOfMode(digitalRep, 'digital');
  const rated = active.filter((m) => m.tax_rate_bp !== null).map((m) => ({ mode: m, rk: modeKey(m.payment_class, m.tax_rate_bp as number) }));
  const considered: RateKey[] = [];
  for (const rk of [cashKey, digitalKey, ...rated.map((x) => x.rk)]) if (!considered.some((c) => c.key === rk.key)) considered.push(rk);
  return {
    cashKey,
    digitalKey,
    rated,
    considered,
    keyOfPayment: (p) => {
      const m = p.mode_id === undefined ? undefined : byId.get(p.mode_id);
      // DB-27: the payment's stored rate (its mode's rate when it was taken); absent = the mode's current rate
      if (p.tax_rate_bp !== undefined && p.tax_rate_bp !== null && (m === undefined || m.payment_class === p.payment_class)) {
        return modeKey(p.payment_class, p.tax_rate_bp);
      }
      return keyOfMode(m, p.payment_class);
    },
  };
}

/** A (class, rate) group of the split's live payments (DB-2 (3)). */
interface PayGroup {
  rk: RateKey;
  net: bigint;
  modeIds: string[];
}

/**
 * ⚠️ 05 v1.0.41 DB-2 (3) invoice at close: the split's bases apportioned over the groups by `w_g = (net_g / T_g) / F`
 * (integer weights `net_g × Π_{h≠g} T_h`, ties to the earlier group). Each profile's discounted amount (and the
 * untaxed amount) is apportioned with `apportionMinor`, then spread back over its lines (capped by each line's net), so
 * each group is an ordinary split of "virtual lines" priced at its own rate (§3.5 (3), (6): one rounding per profile,
 * tax and group). The service charge is taken once on the pre-tax net `Σ N_g` and apportioned by the same weights.
 */
function mixedParts(
  lines: readonly ComputeSplitLine[],
  sc: ComputeServiceCharge | null,
  rules: ComputeRules,
  res: Resolution,
  groups: ReadonlyArray<{ rk: RateKey; weight: bigint }>,
  scShare: bigint | null = null,
): { parts: Array<{ rk: RateKey; lines: ComputeSplitLine[]; e: ExactTotals }>; net: bigint; sc: bigint } {
  const weights = groups.map((g) => g.weight);
  const bucketOf = (l: ComputeSplitLine): string => {
    const p = lineProfile(l, rules);
    return p === null || isUnresolved(p, res) ? '\u0000untaxed' : p;
  };
  const buckets = new Map<string, number[]>();
  lines.forEach((l, i) => {
    const b = bucketOf(l);
    const list = buckets.get(b) ?? [];
    list.push(i);
    buckets.set(b, list);
  });
  const vnets: bigint[][] = groups.map(() => lines.map(() => 0n));
  for (const idx of buckets.values()) {
    const nets = idx.map((i) => BigInt((lines[i] as ComputeSplitLine).base_minor) - BigInt((lines[i] as ComputeSplitLine).discount_minor));
    const shares = apportionBig(nets.reduce((a, b) => a + b, 0n), weights);
    shares.forEach((share, g) => {
      cappedBig(share, nets).forEach((v, j) => ((vnets[g] as bigint[])[idx[j] as number] = v));
    });
  }
  const vlines = groups.map((_, g) => lines.map((l, i) => ({ ...l, base_minor: toSafe('part base', (vnets[g] as bigint[])[i] as bigint), discount_minor: 0 })));
  const net = groups.reduce((a, g, i) => a + exactAt(g.rk, vlines[i] as ComputeSplitLine[], null, rules, res).net, 0n);
  // ⚠️ 05 v1.0.63 SC-1: the split's one charge (its share of the bill's), apportioned over the groups
  const scTotal = sc === null || sc.removed ? 0n : scShare !== null ? scShare : scBig(net, sc.rate_bp, rules.currency_exponent);
  const scShares = apportionBig(scTotal, weights);
  const parts = groups.map((g, i) => ({
    rk: g.rk,
    lines: vlines[i] as ComputeSplitLine[],
    e: exactAt(g.rk, vlines[i] as ComputeSplitLine[], sc, rules, res, scShares[i] as bigint),
  }));
  return { parts, net, sc: scTotal };
}

/** The split's pricing state under DB-2: per-rate totals, the paid fraction, dues, refund dues and the groups. */
interface SplitState {
  ctx: ModeCtx;
  at: (rk: RateKey) => { totals: ComputeTotals; total: bigint; e: ExactTotals };
  /** ⚠️ 05 v1.0.63 SC-1: the split's share of the bill's one charge at a rate (null = the split alone, `scAmountOf`). */
  scOf: (rk: RateKey) => bigint | null;
  groups: PayGroup[];
  netByMode: Map<string, bigint>;
  settled: boolean;
  /** The due at a rate (0 while settled or overpaid). */
  due: (rk: RateKey) => bigint;
  /** The most a mode at this rate may give back, before its own net cap (0 unless overpaid and not settled). */
  refundCap: (rk: RateKey) => bigint;
  /**
   * ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21): the over-paid money a mode at this rate gives back when it is the
   * mode the cashier picked — the split's whole refund, whatever that mode paid (0 unless overpaid and not settled).
   */
  refundBy: (rk: RateKey) => bigint;
  balance: bigint;
  paid: bigint;
  /** Integer weights of the groups for the invoice (DB-2 (3)). */
  weights: bigint[];
  /** One rate (or none): the rate the split is priced at as paid. */
  own?: RateKey;
}

function splitState(input: ComputeSplitInput, res: Resolution): SplitState {
  const { lines, service_charge: sc, rules, payments } = input;
  const ctx = modeCtxOf(input.modes);
  const tt = input.total_targets ?? null;
  const memo = new Map<string, { totals: ComputeTotals; total: bigint; e: ExactTotals }>();
  const targetOf = (rk: RateKey): bigint | null => {
    if (tt === null) return null;
    const v = tt.by_rate?.[rk.key];
    if (v !== undefined) return BigInt(nonNegSafe('total_targets.by_rate', v));
    if (rk.key === ctx.cashKey.key) return BigInt(tt.cash);
    if (rk.key === ctx.digitalKey.key) return BigInt(tt.digital);
    return null;
  };
  const scTargets = input.service_charge_share ?? null;
  const scOf = (rk: RateKey): bigint | null => {
    if (scTargets === null) return null;
    const v = scTargets[rk.key] ?? scTargets[ctx.cashKey.key] ?? Object.values(scTargets)[0];
    return v === undefined ? null : BigInt(nonNegSafe('total_targets.service_charge', v));
  };
  const at = (rk: RateKey) => {
    let v = memo.get(rk.key);
    if (v === undefined) {
      v = totalsAt(rk, lines, sc, rules, res, targetOf(rk), scOf(rk));
      memo.set(rk.key, v);
    }
    return v;
  };

  const groupMap = new Map<string, PayGroup>();
  const netByMode = new Map<string, bigint>();
  let paid = 0n;
  for (const p of payments) {
    const rk = ctx.keyOfPayment(p);
    const signed = p.direction === 'in' ? BigInt(p.amount_minor) : -BigInt(p.amount_minor);
    paid += signed;
    let g = groupMap.get(rk.key);
    if (g === undefined) {
      g = { rk, net: 0n, modeIds: [] };
      groupMap.set(rk.key, g);
    }
    g.net += signed;
    if (p.mode_id !== undefined) {
      if (!g.modeIds.includes(p.mode_id)) g.modeIds.push(p.mode_id);
      netByMode.set(p.mode_id, (netByMode.get(p.mode_id) ?? 0n) + signed);
    }
  }
  // the groups in one fixed order (cash before digital, the rate rows first, then by rate), so the apportionment's
  // "ties to the earlier group" never depends on the order the payments were taken in
  const rank = (rk: RateKey) => [rk.k === 'cash' ? 0 : 1, rk.r === null ? -1n : rk.r] as const;
  const byRank = (a: PayGroup, b: PayGroup) => {
    const [ka, ra] = rank(a.rk);
    const [kb, rb] = rank(b.rk);
    return ka !== kb ? ka - kb : ra < rb ? -1 : ra > rb ? 1 : 0;
  };
  // ⚠️ 05 v1.0.61 QA8-1 (R8-1 BLOCKER): money given back (an `out`) reverses money taken — a return's refund always
  // leaves as cash (S8), on a card bill too. A group whose net is below 0 (cash out of a card-paid split) is no rate the
  // split was paid at: its deficit comes off the other groups, in rank order, and the group drops out. Never a negative
  // weight (that threw `compute: …` → 500 on Token 7's reopen). A group with its own `in` nets as before.
  const ranked = [...groupMap.values()].sort(byRank);
  for (const neg of ranked.filter((g) => g.net < 0n)) {
    let owed = -neg.net;
    neg.net = 0n;
    for (const g of ranked) {
      if (owed === 0n) break;
      if (g.net <= 0n) continue;
      const take = g.net < owed ? g.net : owed;
      g.net -= take;
      owed -= take;
    }
    // more out than in (a paid-back bill): the deficit stays on the group it left from, as before
    if (owed > 0n) neg.net = -owed;
  }
  const groups = ranked.filter((g) => g.net !== 0n);
  for (const g of groups) g.modeIds.sort();
  // the rates a split is decided paid on: the representatives, the rated modes and the rates already paid at
  const cands = [...ctx.considered, ...groups.map((g) => g.rk).filter((rk) => !ctx.considered.some((c) => c.key === rk.key))];
  const floorCash = (rk: RateKey, x: bigint) => (rk.k === 'cash' && rules.rounding.applies_to === 'cash' ? floorStep(x, rules) : x);
  const unit = (rk: RateKey) => (roundsAt(rk.k, rules) ? BigInt(rules.rounding.step_minor as number) : 1n);

  // One group (or none): today's §3.5 (7) at that rate — B = T(g) − P exactly. Another rate's due is the unpaid
  // fraction (1 − F) of its own total, F = P / T(g) (DB-2 (3)).
  if (groups.length <= 1) {
    const g = groups[0] ?? null;
    // nothing held (every payment given back): still priced at the rate the `in` payments were at (§3.5 (5): an
    // `out` never changes the split's class)
    const inKeys = [...new Set(payments.filter((p) => p.direction === 'in').map((p) => ctx.keyOfPayment(p).key))];
    const own = g !== null ? g.rk : inKeys.length === 1 ? (groupMap.get(inKeys[0] as string) as PayGroup).rk : ctx.cashKey;
    const T = at(own).total;
    const B = T - paid;
    const due = (rk: RateKey): bigint => {
      if (B <= 0n) return 0n;
      if (g === null || rk.key === g.rk.key) return floorCash(rk, rk.key === own.key ? B : at(rk).total);
      return rndRational(B * at(rk).total, T, rk.k, rules);
    };
    const settled = B === 0n || (B > 0n && cands.some((rk) => due(rk) === 0n));
    const refundCap = (): bigint => (settled || B >= 0n ? 0n : -B);
    const balance = settled ? 0n : g === null ? T : B;
    // D-14: one rate — an `out` at any rate nets off this group (above), so the whole −B goes back by any mode
    return { ctx, at, scOf, groups, netByMode, settled, due: (rk) => (settled ? 0n : due(rk)), refundCap, refundBy: refundCap, balance, paid, weights: g === null ? [] : [1n], own };
  }

  // Mixed: F = Σ net_g / T_g (exact rational num / den). A group whose total is 0 holding money → all of it back.
  const Ts = groups.map((g) => at(g.rk).total);
  const zero = Ts.some((t) => t === 0n);
  const weights = zero
    ? groups.map((g, i) => (Ts[i] === 0n ? g.net : 0n))
    : groups.map((g, i) => Ts.reduce((a, t, j) => (j === i ? a : a * t), g.net));
  if (zero) {
    const settled = paid === 0n;
    const all = (): bigint => (settled ? 0n : paid);
    return { ctx, at, scOf, groups, netByMode, settled, due: () => 0n, refundCap: all, refundBy: all, balance: -paid, paid, weights };
  }
  const den = Ts.reduce((a, t) => a * t, 1n);
  const num = weights.reduce((a, w) => a + w, 0n);
  // the balance of a part-paid mixed split is shown at the split's class (§3.5 (5): a cash `in` → the cash rate)
  const ins = payments.filter((p) => p.direction === 'in');
  const asKey = ins.some((p) => p.payment_class === 'cash') ? ctx.cashKey : ins.some((p) => p.payment_class === 'digital') ? ctx.digitalKey : ctx.cashKey;
  if (num < den) {
    const due = (rk: RateKey): bigint => rndRational((den - num) * at(rk).total, den, rk.k, rules);
    const settled = cands.some((rk) => due(rk) === 0n);
    const balance = settled ? 0n : due(asKey);
    return { ctx, at, scOf, groups, netByMode, settled, due: (rk) => (settled ? 0n : due(rk)), refundCap: () => 0n, refundBy: () => 0n, balance, paid, weights };
  }
  // F ≥ 1: overpaid by (F − 1) × T(r) at each rate; less than one rounding unit at some rate is rounding, not money.
  const over = (rk: RateKey): { num: bigint; den: bigint } => ({ num: (num - den) * at(rk).total, den });
  const settled = num === den || cands.some((rk) => {
    const x = over(rk);
    return x.num < unit(rk) * x.den;
  });
  const refundCap = (rk: RateKey): bigint => {
    if (settled) return 0n;
    const x = over(rk);
    return halfUp(x.num, x.den);
  };
  // ⚠️ 05 v1.0.103 D-14: the refund by a mode at rate rk brings F back to 1 the way its `out` nets (above): off its own
  // rate's group first, then the other groups in rank order. D = F − 1 left (dn / dd); x = the money (xn / xd).
  const refundBy = (rk: RateKey): bigint => {
    if (settled) return 0n;
    let dn = num - den;
    let dd = den;
    let xn = 0n;
    let xd = 1n;
    for (const g of [...groups.filter((x) => x.rk.key === rk.key), ...groups.filter((x) => x.rk.key !== rk.key)]) {
      if (dn <= 0n) break;
      if (g.net <= 0n) continue;
      const T = at(g.rk).total;
      if (dn * T <= g.net * dd) {
        // the rest fits in this group: D × T(g)
        xn = xn * dd + dn * T * xd;
        xd *= dd;
        break;
      }
      // the whole group goes back: x += net(g), D −= net(g) / T(g)
      xn += g.net * xd;
      dn = dn * T - g.net * dd;
      dd *= T;
    }
    return halfUp(xn, xd);
  };
  const back = refundCap(asKey);
  const balance = settled ? 0n : -(back < paid ? back : paid);
  return { ctx, at, scOf, groups, netByMode, settled, due: () => 0n, refundCap, refundBy, balance, paid, weights };
}

/** DB-2 (3): the as-paid totals of a split paid at two or more rates — one tax row per (profile, tax, group). */
function mixedTotals(input: ComputeSplitInput, res: Resolution, st: SplitState): ComputeTotals {
  const { lines, service_charge: sc, rules } = input;
  const m = mixedParts(lines, sc, rules, res, st.groups.map((g, i) => ({ rk: g.rk, weight: st.weights[i] as bigint })), st.scOf((st.groups[0] as PayGroup).rk));
  let subtotal = 0n;
  let discount = 0n;
  for (const l of lines) {
    subtotal += BigInt(l.base_minor);
    discount += BigInt(l.discount_minor);
  }
  const taxes: ComputeTaxRow[] = m.parts.flatMap((p, i) => toTotalsOut(p.e, 0n, (st.groups[i] as PayGroup).modeIds).taxes);
  const exact = m.net + m.sc + taxes.reduce((a, t) => a + BigInt(t.tax_minor), 0n);
  const total = st.paid + st.balance;
  return {
    subtotal_minor: toSafe('subtotal', subtotal),
    discount_minor: toSafe('discount', discount),
    pre_tax_net_minor: toSafe('net', m.net),
    service_charge_minor: toSafe('service charge', m.sc),
    taxes,
    exact_total_minor: toSafe('exact total', exact),
    rounding_minor: toSafe('rounding', total - exact),
    total_minor: toSafe('total', total),
  };
}

function nonNegSafe(name: string, n: number): number {
  nonNeg(name, n);
  return n;
}

function splitResult(input: ComputeSplitInput, res: Resolution): ComputeSplitResult {
  const { lines, service_charge: sc, rules, payments } = input;
  checkSplitLines(lines);
  const tt = input.total_targets ?? null;
  if (tt !== null) {
    nonNeg('total_targets.cash', tt.cash);
    nonNeg('total_targets.digital', tt.digital);
  }
  let hasCash = false;
  let hasDigital = false;
  let paidCash = 0n;
  let paidDigital = 0n;
  let change = 0n;
  for (const p of payments) {
    if (p.split_no !== input.split_no) fail('a payment of another split');
    const amt = BigInt(p.amount_minor);
    const signed = p.direction === 'in' ? amt : -amt;
    if (p.payment_class === 'cash') {
      paidCash += signed;
      if (p.direction === 'in') {
        hasCash = true;
        change += BigInt(p.tendered_minor ?? p.amount_minor) - amt;
      }
    } else {
      paidDigital += signed;
      if (p.direction === 'in') hasDigital = true;
    }
  }
  const cls = classOf(hasCash, hasDigital);
  const st = splitState(input, res);
  const { ctx } = st;
  const cash = st.at(ctx.cashKey);
  const digital = st.at(ctx.digitalKey);

  // as paid: one rate → today's totals at it (closing at the payments when a due rounding to 0 settled it, DB-2 (3));
  // no payment → the cash rate; two or more rates → the pro rata invoice.
  let asPaid: ComputeTotals;
  if (st.groups.length >= 2) asPaid = mixedTotals(input, res, st);
  else {
    const own = st.at(st.own ?? ctx.cashKey);
    asPaid = st.settled && own.total !== st.paid ? toTotalsOut(own.e, st.paid - own.e.exact) : own.totals;
  }

  // dues (§3.5 (7) per mode, DB-2 (3), (4)): the in-dues while not paid; the refund dues while overpaid
  const floorCash = (k: PaymentClass, x: bigint) => (k === 'cash' && rules.rounding.applies_to === 'cash' ? floorStep(x, rules) : x);
  const min = (a: bigint, b: bigint) => (a < b ? a : b);
  const pos = (x: bigint) => (x > 0n ? x : 0n);
  const dues_by_mode = ctx.rated.map(({ mode, rk }) => ({
    mode_id: mode.mode_id,
    due_minor: toSafe('mode due', st.due(rk)),
    // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21; was min(the mode's own net, the cap)): any rated mode gives the
    // split's whole over-paid money back — the cashier picks the mode; the per-class refund dues below are unchanged
    refund_due_minor: toSafe('mode refund due', floorCash(rk.k, st.refundBy(rk))),
  }));
  const cardDue = st.due(ctx.digitalKey);
  const cashDue = st.due(ctx.cashKey);
  const cardRefundDue = min(pos(paidDigital), st.refundCap(ctx.digitalKey));
  const cashRefundDue = floorCash('cash', min(pos(paidCash), st.refundCap(ctx.cashKey)));

  const unresolved = lines.filter((l) => isUnresolved(lineProfile(l, rules), res)).map((l) => l.order_item_id);
  const scCharged = cash.totals.service_charge_minor > 0 || digital.totals.service_charge_minor > 0;
  if (scCharged && serviceChargeUnresolved(sc, rules, res)) unresolved.push(SERVICE_CHARGE_ID);
  const blocks: ComputeBlock[] = unresolved.length > 0 ? [{ reason: 'tax_unresolved', ids: unresolved }] : [];

  const by_rate: Record<string, number> = {};
  const scByRate: Record<string, number> = {};
  for (const rk of [ctx.cashKey, ctx.digitalKey, ...ctx.considered, ...st.groups.map((g) => g.rk)]) {
    by_rate[rk.key] = st.at(rk).totals.total_minor;
    scByRate[rk.key] = st.at(rk).totals.service_charge_minor;
  }

  return {
    split_no: input.split_no,
    payment_class: cls,
    mixed_rule: rules.mixed_class_rule,
    totals: { cash: cash.totals, digital: digital.totals, as_paid: asPaid },
    lines: lines.map((l) => ({ ...l })),
    paid_cash_minor: toSafe('paid cash', paidCash),
    paid_digital_minor: toSafe('paid digital', paidDigital),
    balance_minor: toSafe('balance', st.balance),
    card_due_minor: toSafe('card due', cardDue),
    cash_due_minor: toSafe('cash due', cashDue),
    card_refund_due_minor: toSafe('card refund due', cardRefundDue),
    cash_refund_due_minor: toSafe('cash refund due', cashRefundDue),
    dues_by_mode,
    rounding_minor: asPaid.rounding_minor,
    change_minor: toSafe('change', change),
    blocks,
    total_targets: { cash: cash.totals.total_minor, digital: digital.totals.total_minor, by_rate },
    service_charge_share: scByRate, // ⚠️ 05 v1.0.63 SC-1: passed back at close
  };
}

/** One split's totals, tax rows, rounding, balance and dues (§3.5, §3.6, §3.7; DB-2). Pure. */
export function computeSplit(input: ComputeSplitInput): ComputeSplitResult {
  checkRules(input.rules, input.business_date);
  checkServiceCharge(input.service_charge);
  checkPayments(input.payments);
  checkModes(input.modes);
  const res = resolveProfiles(input.tax_profiles, input.rules, input.business_date);
  return splitResult(input, res);
}

// ---------------------------------------------------------------------------------------------------------------
// Per-line tax spread (§6.12 step 6, J-2; 05-gaps G-8)
// ---------------------------------------------------------------------------------------------------------------

/** One tax of a line or of the service charge (§6.12 `InvoiceIssued.lines[].taxes[]`, `service_charge.taxes[]`). */
export interface ComputeSpreadTax {
  tax_code: string;
  payment_class: PaymentClass;
  rate_bp: number;
  /** R-19: the line's (or the charge's) taxable base for this tax. */
  base_minor: number;
  tax_minor: number;
}

export interface ComputeLineTaxes {
  /** The split's class (§3.5 (5)); every tax below is at its rates. */
  payment_class: PaymentClass;
  /** One entry per input line, in input order; an untaxed, unresolved or deal-part line has no taxes. */
  lines: Array<{ order_item_id: string; taxes: ComputeSpreadTax[] }>;
  /**
   * Null when there is no applied charge or its amount is 0 (R-21). `tax_profile_id` is the profile the charge is taxed under: null (no taxes)
   * when it is untaxed, tax is disabled, or its profile is unresolved (then the close is blocked, #13b).
   */
  service_charge: null | { amount_minor: number; tax_profile_id: string | null; taxes: ComputeSpreadTax[] };
}

/** The spread of one priced part (`e` = its exact totals over `lines`) — the body of `spreadLineTaxes`. */
function spreadPart(e: ExactTotals, lines: readonly ComputeSplitLine[], rules: ComputeRules): { lines: ComputeSpreadTax[][]; sc: ComputeSpreadTax[] } {
  const out: ComputeSpreadTax[][] = lines.map(() => []);
  const scTaxes: ComputeSpreadTax[] = [];
  const profiles: string[] = [];
  for (const row of e.taxes) if (!profiles.includes(row.tax_profile_id)) profiles.push(row.tax_profile_id);
  for (const profile of profiles) {
    const rows = e.taxes.filter((row) => row.tax_profile_id === profile);
    const idx: number[] = [];
    lines.forEach((l, i) => {
      if (lineProfile(l, rules) === profile) idx.push(i);
    });
    const nets = idx.map((i) => BigInt((lines[i] as ComputeSplitLine).base_minor) - BigInt((lines[i] as ComputeSplitLine).discount_minor));
    const charged = e.sc > 0n && profile === e.scProfile;

    // R-18: the charge's part per row, rounded on its own; the lines' taxes = the rest, spread by line net.
    // R-20: in inclusive mode a line's taxes of the profile never exceed its net — each row (seq order) is spread
    // with the capped allocator over each line's headroom (net − its taxes of the profile so far).
    let chargeEarlier = 0n;
    const chargeParts: bigint[] = [];
    const lineTaxes: bigint[][] = []; // [row][line]
    const headroom = [...nets];
    for (const row of rows) {
      const r = BigInt(row.rate_bp);
      const part = charged ? halfUp((e.sc + (row.compound ? chargeEarlier : 0n)) * r, BP) : 0n;
      // Dead invariant: the charge's own rounding on a part of the row's base never exceeds the row (part ≤ row).
      if (part > row.tax) fail(`spreadLineTaxes: the charge part exceeds the ${profile}/${row.tax_code} row`);
      chargeParts.push(part);
      chargeEarlier += part;
      if (idx.length === 0) {
        lineTaxes.push([]);
        continue;
      }
      if (!rules.prices_include_tax) {
        lineTaxes.push(apportionBig(row.tax - part, nets));
        continue;
      }
      // Invariant: Σ headroom ≥ the lines' part, because Σ the lines' parts over the rows = TI_p ≤ A_p (§3.5 (3)).
      const room = headroom.reduce((a, b) => a + b, 0n);
      if (row.tax - part > room) fail(`spreadLineTaxes: invariant — the ${profile}/${row.tax_code} lines' tax exceeds their headroom`);
      const shares = cappedBig(row.tax - part, headroom);
      shares.forEach((x, j) => (headroom[j] = (headroom[j] as bigint) - x));
      lineTaxes.push(shares);
    }

    // R-19: bases.
    const spread = (base: bigint, tax: bigint, row: (typeof rows)[number]): ComputeSpreadTax => {
      // Dead invariant: R-20 keeps a line's inclusive taxes ≤ its net, so no base is negative.
      if (base < 0n) fail(`spreadLineTaxes: a negative base on ${profile}/${row.tax_code}`);
      return {
        tax_code: row.tax_code,
        payment_class: row.payment_class,
        rate_bp: row.rate_bp,
        base_minor: toSafe('spread base', base),
        tax_minor: toSafe('spread tax', tax),
      };
    };
    idx.forEach((i, j) => {
      const own = lineTaxes.map((t) => t[j] as bigint);
      const net = (nets[j] as bigint) - (rules.prices_include_tax ? own.reduce((a, b) => a + b, 0n) : 0n);
      let earlier = 0n;
      rows.forEach((row, q) => {
        const tax = own[q] as bigint;
        (out[i] as ComputeSpreadTax[]).push(spread(net + (row.compound ? earlier : 0n), tax, row));
        earlier += tax;
      });
    });
    if (charged) {
      let earlier = 0n;
      rows.forEach((row, q) => {
        const tax = chargeParts[q] as bigint;
        scTaxes.push(spread(e.sc + (row.compound ? earlier : 0n), tax, row));
        earlier += tax;
      });
    }
  }
  return { lines: out, sc: scTaxes };
}

/**
 * §6.12 step 6 (J-2), owner rulings R-18 / R-19 (2026-11-19, 05-gaps G-8). Per (profile, tax) row of the split's
 * as-paid totals:
 * - the service charge's part (R-18) is rounded on its own: `round_half_up(B × r / 10000)`, B = the charge amount
 *   for a simple tax, plus the charge's earlier parts of the profile for a compound one; it is `service_charge.taxes`,
 *   never in the lines;
 * - the lines get the row − the charge's part, spread over the profile's lines by line net (base − discount share)
 *   with `apportionMinor`; Σ lines + the charge = the row exactly;
 * - R-20, inclusive mode: the rows are spread in seq order with `allocateCappedMinor` over each line's headroom
 *   (line net − its taxes of the profile so far), so a line's taxes never exceed its net.
 * Bases (R-19): exclusive → line net; inclusive → line net − Σ the line's taxes of the profile; compound → plus the
 * line's earlier taxes of the profile (seq order). The charge is never tax-inclusive (§3.5 (4)): its base is its
 * amount, plus its earlier parts for a compound tax. Σ bases + the charge's = the row's base. Pure.
 * ⚠️ 05 v1.0.41 DB-2 (3): a split paid at two or more rates is spread per group (each group's share of the lines,
 * priced at its rate), a line carrying one entry per (tax, group); Σ per (tax, class, rate) = the invoice row.
 */
export function spreadLineTaxes(input: ComputeSplitInput): ComputeLineTaxes {
  checkRules(input.rules, input.business_date);
  checkServiceCharge(input.service_charge);
  checkPayments(input.payments);
  checkModes(input.modes);
  const res = resolveProfiles(input.tax_profiles, input.rules, input.business_date);
  const split = splitResult(input, res);
  const { rules, lines, service_charge: sc } = input;
  const st = splitState(input, res);
  const parts =
    st.groups.length >= 2
      ? mixedParts(lines, sc, rules, res, st.groups.map((g, i) => ({ rk: g.rk, weight: st.weights[i] as bigint })), st.scOf((st.groups[0] as PayGroup).rk)).parts
      : [{ lines: [...lines], e: exactAt(st.own ?? st.ctx.cashKey, lines, sc, rules, res, st.scOf(st.own ?? st.ctx.cashKey)) }];
  const out: ComputeLineTaxes['lines'] = lines.map((l) => ({ order_item_id: l.order_item_id, taxes: [] }));
  const scTaxes: ComputeSpreadTax[] = [];
  let scAmount = 0n;
  let scProfile: string | null = null;
  for (const part of parts) {
    const s = spreadPart(part.e, part.lines, rules);
    s.lines.forEach((t, i) => (out[i] as ComputeLineTaxes['lines'][number]).taxes.push(...t));
    scTaxes.push(...s.sc);
    scAmount += part.e.sc;
    scProfile = part.e.scProfile;
  }
  return {
    payment_class: split.payment_class,
    lines: out,
    // R-21: an applied charge of 0 (rate 0 or net 0) is no charge, as removed / absent.
    service_charge: scAmount > 0n ? { amount_minor: toSafe('service charge', scAmount), tax_profile_id: scProfile, taxes: scTaxes } : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The bill: discount spread, split allocation (§3.5 (2), §3.8)
// ---------------------------------------------------------------------------------------------------------------

/** Each open line's discount share (§3.5 (2), B7, R3). */
function discountShares(lines: readonly ComputeLine[], discount: ComputeDiscount | null): bigint[] {
  // ⚠️ 05 v1.0.99 BL-1 (a): a non-discountable line counts as base 0 in the percent base and every cap
  const bases = lines.map((l) => (l.discountable === false ? 0n : BigInt(l.base_minor)));
  if (discount === null) return bases.map(() => 0n);
  if (discount.frozen === null) {
    const sum = bases.reduce((a, b) => a + b, 0n);
    const value = nonNeg('discount value', discount.value);
    if (discount.kind === 'percent' && value > BP) fail('discount percent above 10 000 bp');
    const d = discount.kind === 'amount' ? value : (sum * value) / BP;
    return cappedBig(d < sum ? d : sum, bases);
  }
  // Frozen at the first close (R3, Q-1): min(frozen − Σ closed D, the eligible open lines' current total).
  const f = discount.frozen;
  const eligible = new Set(f.line_ids);
  const caps = lines.map((l, i) => (eligible.has(l.order_item_id) ? (bases[i] as bigint) : 0n));
  const cap = caps.reduce((a, b) => a + b, 0n);
  const remaining = nonNeg('frozen amount', f.amount_minor) - nonNeg('closed discount', f.closed_discount_minor);
  const d = remaining < 0n ? 0n : remaining < cap ? remaining : cap;
  return cappedBig(d, caps);
}

interface Part {
  split_no: number;
  units: number;
  base: bigint;
}

function splitNos(plan: ComputePlan): number[] {
  const nos = plan.mode === 'none' ? [plan.split_no] : plan.splits.map((s) => s.split_no);
  if (nos.length === 0) fail('a plan needs at least one split');
  for (const n of nos) if (!Number.isSafeInteger(n) || n < 1) fail('split_no must be ≥ 1');
  if (new Set(nos).size !== nos.length) fail('duplicate split_no');
  return [...nos].sort((a, b) => a - b);
}

/** Item plan (§3.8): uncovered live units join the highest-numbered split; excess units leave the highest first. */
function itemParts(
  l: ComputeLine,
  plan: Extract<ComputePlan, { mode: 'items' }>,
  nos: readonly number[],
): Part[] {
  const units = new Map<number, number>(nos.map((n) => [n, 0]));
  for (const s of plan.splits) {
    for (const e of s.lines) {
      if (e.order_item_id !== l.order_item_id) continue;
      if (!Number.isSafeInteger(e.units) || e.units < 0) fail('plan units must be a non-negative integer');
      units.set(s.split_no, (units.get(s.split_no) as number) + e.units);
    }
  }
  const planned = [...units.values()].reduce((a, b) => a + b, 0);
  const highest = nos[nos.length - 1] as number;
  if (planned < l.units) units.set(highest, (units.get(highest) as number) + (l.units - planned));
  let excess = planned - l.units;
  for (let i = nos.length - 1; i >= 0 && excess > 0; i--) {
    const n = nos[i] as number;
    const take = Math.min(excess, units.get(n) as number);
    units.set(n, (units.get(n) as number) - take);
    excess -= take;
  }
  const holding = nos.filter((n) => (units.get(n) as number) > 0);
  if (holding.length === 0) return [{ split_no: highest, units: 0, base: BigInt(l.base_minor) }];
  const baseParts = allocateDealMinor(l.base_minor, holding.map((n) => units.get(n) as number));
  return holding.map((n, i) => ({ split_no: n, units: units.get(n) as number, base: BigInt(baseParts[i] as number) }));
}

function weightedParts(l: ComputeLine, nos: readonly number[], weights: readonly number[]): Part[] {
  const baseParts = allocateDealMinor(l.base_minor, weights);
  return nos.map((n, i) => ({ split_no: n, units: l.units, base: BigInt(baseParts[i] as number) }));
}

/**
 * ⚠️ 05 v1.0.83 QA21-F3: an equal split's base parts — `floor(base / n)` each and the left-over minor units one each to
 * the LAST splits (Rs 1.01 / 3 → 0.33 + 0.34 + 0.34). Closing any split and sharing the rest among the others gives each
 * of them the part it had, so a quote never moves by a paisa that crosses a rounding half (was: the last split took the
 * whole left-over, 0.33 + 0.33 + 0.35, and 0.68 / 2 = 0.34 moved person 2's part once person 1 paid).
 */
function equalParts(l: ComputeLine, nos: readonly number[]): Part[] {
  const n = BigInt(nos.length);
  const base = BigInt(l.base_minor);
  const q = base / n;
  const r = base % n;
  return nos.map((no, i) => ({ split_no: no, units: l.units, base: q + (BigInt(i) >= n - r ? 1n : 0n) }));
}

function checkLines(lines: readonly ComputeLine[]): void {
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.order_item_id)) fail(`duplicate line ${l.order_item_id}`);
    seen.add(l.order_item_id);
    nonNeg('base_minor', l.base_minor);
    nonNeg('units', l.units);
    nonNeg('unit_price_minor', l.unit_price_minor);
    if (l.line_kind === 'deal_part' && l.base_minor !== 0) fail(`deal part ${l.order_item_id} must have base 0 (§3.4)`);
  }
}

/**
 * ⚠️ 05 v1.0.61 QA8-2 (R8-2 BLOCKER, "root rule"): THE money step — every amount that leaves the hub (a sale, a
 * return's credit, the pro-rata remainder) rounds to it, for every payment class (R-Q1): the bill's frozen
 * `step_minor`; null = the minor unit (no rounding). `applies_to` never narrows it.
 */
export function moneyStep(rounding: { step_minor: number | null }): number {
  return rounding.step_minor ?? 1;
}

/** ⚠️ 05 v1.0.47 R-Q1: every class rounds by the bill's frozen step (step NULL = none); `k` kept for the call sites. */
function roundsAt(k: PaymentClass, rules: ComputeRules): boolean {
  void k;
  return rules.rounding.step_minor !== null;
}

/**
 * §3.8 (owner ruling 2026-11-28, QA BUG-1): the open remainder's rounded total at class `k` and each open split's
 * share of it. The remainder is rounded once, `W = rnd(G_whole − Σ R_closed)` (a class the rule does not round: `W =
 * G_whole`). ⚠️ 05 v1.0.83 QA21-F3 (lead ruling 11 Dec): every open split but the ABSORBING one (`absorber`, the
 * largest share — `absorberOf`) takes its own exact total `G_s` rounded by the bill's rounding mode (`ownStep`; no step:
 * `G_s` itself), the absorbing split `W − Σ the others`. The absorbing split closed (`absorber` −1) → every open split
 * keeps its own quote. Σ shares = `W` while the absorbing split is open; a share is never negative.
 */
function allocateTargets(k: PaymentClass, rules: ComputeRules, whole: bigint, closedR: bigint, exacts: readonly bigint[], absorber: number): { whole: bigint; shares: bigint[] } {
  const rounds = roundsAt(k, rules);
  let w = whole;
  if (rounds) {
    const g = whole - closedR;
    w = g <= 0n ? 0n : rnd(g, rules);
  }
  const shares = exacts.map((g) => ownStep(g, rules));
  // ⚠️ 05 v1.0.83 QA21-F3: no rounding step — each share is its own exact total (R = 0 on every share, the absorbing one
  // included) and the split bill's total is Σ them: each split is its own invoice, its tax rows rounded on its own
  // lines, so Σ G_s can sit a few minor units off the one-invoice G of the whole remainder
  if (!rounds && exacts.length > 1) return { whole: shares.reduce((a, b) => a + b, 0n), shares };
  if (absorber < 0) return { whole: w, shares };
  let rest = w - shares.reduce((a, b, i) => (i === absorber ? a : a + b), 0n);
  // a rest below 0 (a bill whose rounding went down past the absorbing share) takes back from the others, latest first
  for (let i = exacts.length - 1; i >= 0 && rest < 0n; i--) {
    if (i === absorber) continue;
    const take = (shares[i] as bigint) < -rest ? (shares[i] as bigint) : -rest;
    shares[i] = (shares[i] as bigint) - take;
    rest += take;
  }
  shares[absorber] = rest;
  return { whole: w, shares };
}

/**
 * ⚠️ 05 v1.0.83 QA21-F3 (lead ruling 11 Dec): THE absorbing share of a split bill at a rate — the largest share (`goods`:
 * its own exact total there, the charge on its own net), ties the highest split number — over the bill's open AND
 * closed splits, so it is the same split at every quote. Returns its split_no.
 */
export function absorberOf(splits: ReadonlyArray<{ split_no: number; goods: bigint | number }>): number {
  let best: { split_no: number; goods: bigint } | null = null;
  for (const x of splits) {
    const g = BigInt(x.goods);
    if (best === null || g > best.goods || (g === best.goods && x.split_no > best.split_no)) best = { split_no: x.split_no, goods: g };
  }
  return best === null ? -1 : best.split_no;
}

/**
 * ⚠️ 05 v1.0.81 QA21-20 / v1.0.83 QA21-F3: a split's own quote at a rounding step — its exact total `g` in whole steps
 * by the bill's rounding mode (nearest: a half rounds down, so the absorbing split takes it); ≤ 0 → 0. No step: `g`.
 */
function ownStep(g: bigint, rules: ComputeRules): bigint {
  if (g <= 0n) return 0n;
  if (rules.rounding.step_minor === null) return g;
  const unit = BigInt(rules.rounding.step_minor);
  const rem = g % unit;
  const down = g - rem;
  if (rem === 0n) return g;
  const mode = rules.rounding.mode;
  return mode === 'up' || (mode === 'nearest' && 2n * rem > unit) ? down + unit : down;
}

/**
 * ⚠️ 05 v1.0.63 SC-1: the open splits' shares of the open part's charge `total`. ⚠️ 05 v1.0.83 QA21-F3 (lead ruling
 * 11 Dec): every open split but the absorbing one (`absorber`, the largest share) takes the charge on its OWN pre-tax
 * net (`scBig`: whole currency units, half up — a split with no goods takes 0), the absorbing split the rest, so a
 * split's charge, and with it its quote, never moves when another person pays. The absorbing split closed (−1) → each
 * open split its own. Σ shares = `total` while the absorbing split is open; a share is never negative.
 */
function scShares(total: bigint, nets: readonly bigint[], rate_bp: number, currency_exponent: number, absorber: number): bigint[] {
  const shares = nets.map((x) => scBig(x, rate_bp, currency_exponent));
  if (absorber < 0) return shares;
  let rest = total - shares.reduce((x, y, i) => (i === absorber ? x : x + y), 0n);
  for (let i = nets.length - 1; i >= 0 && rest < 0n; i--) {
    if (i === absorber) continue;
    const take = (shares[i] as bigint) < -rest ? (shares[i] as bigint) : -rest;
    shares[i] = (shares[i] as bigint) - take;
    rest += take;
  }
  shares[absorber] = rest;
  return shares;
}

/**
 * The open part of a bill: discount spread, the open splits per plan, each split's totals and dues, the default-class
 * totals of the open remainder, and the `blocks` compute can decide (`tax_unresolved`, `shares_sum`). Pure.
 */
export function computeBill(input: ComputeBillInput): ComputeBillResult {
  const { rules, business_date, lines, plan } = input;
  checkRules(rules, business_date);
  checkServiceCharge(input.service_charge);
  checkPayments(input.payments);
  checkLines(lines);
  checkModes(input.modes);
  const res = resolveProfiles(input.tax_profiles, rules, business_date);
  const nos = splitNos(plan);
  const ctx = modeCtxOf(input.modes);
  // ⚠️ 05 v1.0.41 DB-2: every rate the bill is priced at — the representatives, the rated modes, the rates paid at
  const keys: RateKey[] = [];
  for (const rk of [ctx.cashKey, ctx.digitalKey, ...ctx.considered, ...input.payments.map((p) => ctx.keyOfPayment(p))]) {
    if (!keys.some((x) => x.key === rk.key)) keys.push(rk);
  }
  for (const p of input.payments) if (!nos.includes(p.split_no)) fail(`payment on split ${p.split_no}, not in the plan`);

  const shares = discountShares(lines, input.discount);
  const lineRows = lines.map((l, i) => ({
    order_item_id: l.order_item_id,
    line_kind: l.line_kind,
    units: l.units,
    unit_price_minor: l.unit_price_minor,
    base_minor: l.base_minor,
    discount_minor: toSafe('discount share', shares[i] as bigint),
    tax_profile_id: l.tax_profile_id,
  }));

  const splitInput = (split_no: number, splitLines: ComputeSplitLine[]): ComputeSplitInput => ({
    split_no,
    business_date,
    rules,
    tax_profiles: input.tax_profiles,
    lines: splitLines,
    service_charge: input.service_charge,
    payments: input.payments.filter((p) => p.split_no === split_no),
    ...(input.modes === undefined ? {} : { modes: input.modes }),
  });

  // The open remainder as one unpaid split; its cash totals are the default-class totals (check bill, amount plan),
  // its digital totals the check bill's "total if paid by card" (§6.3, G-25).
  if (!Number.isSafeInteger(input.closed_rounding_minor ?? 0)) fail('closed_rounding_minor must be a safe integer');
  const closedR = BigInt(input.closed_rounding_minor ?? 0);
  // ⚠️ 05 v1.0.63 SC-1 (owner ruling 2026-12-05): the bill's ONE charge, `scAmountOf(closed net + open net)`; the open
  // part carries it less what the closed splits already charged (never below 0)
  const csc = input.closed_service_charge ?? { net_minor: 0, amount_minor: 0 };
  if (!Number.isSafeInteger(csc.net_minor)) fail('closed_service_charge.net_minor must be a safe integer');
  const closedScNet = BigInt(csc.net_minor);
  const closedSc = nonNeg('closed_service_charge.amount_minor', csc.amount_minor);
  const sc = input.service_charge;
  const openSc = new Map(
    keys.map((rk): [string, bigint] => {
      if (sc === null || sc.removed) return [rk.key, 0n];
      const v = scBig(closedScNet + exactAt(rk, lineRows, null, rules, res).net, sc.rate_bp, rules.currency_exponent) - closedSc;
      return [rk.key, v < 0n ? 0n : v];
    }),
  );
  const wholeExact = new Map(keys.map((rk) => [rk.key, exactAt(rk, lineRows, sc, rules, res, openSc.get(rk.key) as bigint).exact]));
  // ⚠️ 05 v1.0.83 QA21-F3: with the closed splits, the open remainder at a rate is the WHOLE bill's exact total there
  // (open and closed lines, the bill's one charge) rounded once, less each closed split's own quote at that rate (its
  // exact total there in whole steps) — what the last open split was quoted, whatever rate an earlier person paid at;
  // a reopened bill's return carry (`Σ R − closed_rounding_minor`) is added back as before. Without the closed splits,
  // or with no rounding step: the open exact total and `closed_rounding_minor`, as before.
  const closedSplits = input.closed_splits ?? [];
  for (const c of closedSplits) {
    checkLines(c.lines);
    if (!Number.isSafeInteger(c.rounding_minor)) fail('closed_splits rounding_minor must be a safe integer');
    nonNeg('closed_splits service_charge_minor', c.service_charge_minor);
  }
  const quoted = closedSplits.length > 0 && rules.rounding.step_minor !== null;
  const carry = closedSplits.reduce((a, c) => a + BigInt(c.rounding_minor), 0n) - closedR;
  const closedLines = closedSplits.flatMap((c) => c.lines);
  const closedScSum = closedSplits.reduce((a, c) => a + BigInt(c.service_charge_minor), 0n);
  const remainderOf = new Map(
    keys.map((rk): [string, { whole: bigint; closedR: bigint }] => {
      if (!quoted) return [rk.key, { whole: wholeExact.get(rk.key) as bigint, closedR }];
      const all = exactAt(rk, [...lineRows, ...closedLines], sc, rules, res, (openSc.get(rk.key) as bigint) + closedScSum).exact;
      const own = closedSplits.reduce((a, c) => a + ownStep(exactAt(rk, c.lines, sc, rules, res, BigInt(c.service_charge_minor)).exact, rules), 0n);
      return [rk.key, { whole: all - own, closedR: -carry }];
    }),
  );
  const targetsOf = (pick: (rk: RateKey) => bigint) => {
    const by_rate: Record<string, number> = {};
    for (const rk of keys) by_rate[rk.key] = toSafe('total', pick(rk));
    return { cash: by_rate[ctx.cashKey.key] as number, digital: by_rate[ctx.digitalKey.key] as number, by_rate };
  };
  const scShareOf = (pick: (rk: RateKey) => bigint): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const rk of keys) out[rk.key] = toSafe('service charge', pick(rk));
    return out;
  };
  const wholeTargets = targetsOf((rk) => {
    const g = wholeExact.get(rk.key) as bigint;
    const m = remainderOf.get(rk.key)!;
    return allocateTargets(rk.k, rules, m.whole, m.closedR, [g], 0).whole;
  });
  let whole = splitResult({ ...splitInput(nos[0] as number, lineRows), payments: [], total_targets: wholeTargets, service_charge_share: scShareOf((rk) => openSc.get(rk.key) as bigint) }, res);
  let totalsDefault = whole.totals.cash;
  let totalsDefaultDigital = whole.totals.digital;
  const blocks: ComputeBlock[] = [...whole.blocks];

  const perSplit = new Map<number, ComputeSplitLine[]>(nos.map((n) => [n, []]));
  if (plan.mode === 'none') {
    perSplit.set(plan.split_no, lineRows);
  } else {
    let weights: number[] | null = null;
    if (plan.mode === 'equal') weights = nos.map(() => 1);
    if (plan.mode === 'amount') {
      const byNo = new Map(plan.splits.map((s) => [s.split_no, s.share_minor]));
      const head = nos.slice(0, -1).map((n) => {
        const v = byNo.get(n);
        if (v === undefined) fail(`amount plan split ${n} has no share`);
        nonNeg('share_minor', v);
        return v;
      });
      const last = BigInt(totalsDefault.total_minor) - head.reduce((a, b) => a + BigInt(b), 0n);
      if (last < 1n) blocks.push({ reason: 'shares_sum', ids: [String(nos[nos.length - 1])] });
      weights = [...head, last > 0n ? toSafe('last share', last) : 0];
    }
    lines.forEach((l, i) => {
      const parts = plan.mode === 'items' ? itemParts(l, plan, nos) : plan.mode === 'equal' ? equalParts(l, nos) : weightedParts(l, nos, weights as number[]);
      const dParts = cappedBig(shares[i] as bigint, parts.map((p) => p.base));
      parts.forEach((p, j) => {
        (perSplit.get(p.split_no) as ComputeSplitLine[]).push({
          order_item_id: l.order_item_id,
          line_kind: l.line_kind,
          units: p.units,
          unit_price_minor: l.unit_price_minor,
          base_minor: toSafe('base part', p.base),
          discount_minor: toSafe('discount part', dParts[j] as bigint),
          tax_profile_id: l.tax_profile_id,
        });
      });
    });
  }

  // ⚠️ 05 v1.0.83 QA21-F3 (lead ruling 11 Dec): at each rate the absorbing share is the LARGEST of the open and closed
  // splits — its own exact total there (its lines, the charge on its own net) — ties the highest split number; its
  // index among the open splits, −1 when it is closed
  const rate = sc === null || sc.removed ? 0 : sc.rate_bp;
  const ownExact = (rk: RateKey, ls: readonly ComputeSplitLine[]): bigint =>
    exactAt(rk, ls, sc, rules, res, scBig(exactAt(rk, ls, null, rules, res).net, rate, rules.currency_exponent)).exact;
  const absorberAt = new Map(
    keys.map((rk) => [
      rk.key,
      nos.indexOf(absorberOf([...nos.map((n) => ({ split_no: n, goods: ownExact(rk, perSplit.get(n) as ComputeSplitLine[]) })), ...closedSplits.map((c) => ({ split_no: c.split_no, goods: ownExact(rk, c.lines) }))])),
    ]),
  );
  // §3.8 (owner ruling 2026-11-28): the open splits share the remainder's one rounded total per class
  // (⚠️ 05 v1.0.41 DB-2: per rate)
  // ⚠️ 05 v1.0.63 SC-1: and the open part's one service charge
  const scOfSplit = new Map(
    keys.map((rk) => {
      const nets = nos.map((n) => exactAt(rk, perSplit.get(n) as ComputeSplitLine[], null, rules, res).net);
      return [rk.key, scShares(openSc.get(rk.key) as bigint, nets, sc === null || sc.removed ? 0 : sc.rate_bp, rules.currency_exponent, absorberAt.get(rk.key) as number)];
    }),
  );
  const shareOf = new Map(
    keys.map((rk) => {
      const scs = scOfSplit.get(rk.key) as bigint[];
      const exacts = nos.map((n, i) => exactAt(rk, perSplit.get(n) as ComputeSplitLine[], sc, rules, res, scs[i] as bigint).exact);
      const m = remainderOf.get(rk.key)!;
      return [rk.key, allocateTargets(rk.k, rules, m.whole, m.closedR, exacts, absorberAt.get(rk.key) as number)];
    }),
  );
  // ⚠️ 05 v1.0.83 QA21-F3: no rounding step and two or more open splits → the open part's total is Σ its shares (each
  // split's own invoice), so Σ shares = the bill's total exactly and no share carries an R
  if (rules.rounding.step_minor === null && nos.length > 1) {
    whole = splitResult({ ...splitInput(nos[0] as number, lineRows), payments: [], total_targets: targetsOf((rk) => shareOf.get(rk.key)!.whole), service_charge_share: scShareOf((rk) => openSc.get(rk.key) as bigint) }, res);
    totalsDefault = whole.totals.cash;
    totalsDefaultDigital = whole.totals.digital;
  }
  const splits = nos.map((n, i) =>
    splitResult(
      {
        ...splitInput(n, perSplit.get(n) as ComputeSplitLine[]),
        total_targets: targetsOf((rk) => shareOf.get(rk.key)!.shares[i] as bigint),
        service_charge_share: scShareOf((rk) => (scOfSplit.get(rk.key) as bigint[])[i] as bigint),
      },
      res,
    ),
  );

  // DB-2 (4): per active mode, the open part's due at it (Σ the open splits' dues); null while its rate is not set
  const totals_by_mode = (input.modes ?? [])
    .filter((m) => m.is_active)
    .map((m) => ({
      mode_id: m.mode_id,
      class: m.payment_class,
      tax_rate_bp: m.tax_rate_bp,
      total_minor:
        m.tax_rate_bp === null ? null : splits.reduce((a, s) => a + (s.dues_by_mode.find((d) => d.mode_id === m.mode_id)?.due_minor ?? 0), 0),
    }));

  return {
    splits,
    totals_default: totalsDefault,
    totals_default_digital: totalsDefaultDigital,
    totals_by_mode,
    discount_minor: lineRows.reduce((a, l) => a + l.discount_minor, 0),
    lines: lineRows.map((l) => ({
      order_item_id: l.order_item_id,
      discount_minor: l.discount_minor,
      tags: isUnresolved(lineProfile(l, rules), res) ? ['tax_unresolved' as const] : [],
    })),
    blocks,
  };
}
