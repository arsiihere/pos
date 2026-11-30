// 05 v1.0.41 DB-12 (R10, R2-3, REFUND RULE): the return / refund arithmetic from a closed bill's sale invoice. Pure.
// ONE function recomputes an invoice with returned units removed — `invoiceAfterReturn` — from THAT invoice's frozen
// inputs only (its recorded tax rows give the profiles, rates and class; its lines their base and discount share; its
// fiscal snapshot the rounding rule; the bill's service-charge rate), never today's settings (B5, H9-6). Everything
// else here (the credit part of one return, the remaining live part a reopen credits) is a difference of two results
// of that one function, so the parts telescope: Σ credits + what is left = the original total.
// Lane note (DB-2, per-mode rate / pro rata): the rate and class are read in `profilesOf` / `classOf` only.
import { apportionMinor, computeSplit, spreadLineTaxes, type ComputeSplitLine, type ComputeTaxProfile } from './compute.js';
import type { PAYMENT_CLASSES, ROUNDING_APPLIES_TO, ROUNDING_METHODS } from './types.js';

type PaymentClass = (typeof PAYMENT_CLASSES)[number];

/** 05 v1.0.41 DB-12: why a return is made (`other` needs a note). */
export const RETURN_REASONS = ['cold', 'wrong_item', 'quality', 'late', 'other'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

/** One tax of one line or of the service charge, as the invoice records it (`InvoiceIssued.lines[].taxes`). */
export interface InvoicePartLineTax {
  tax_code: string;
  payment_class: PaymentClass;
  rate_bp: number;
  base_minor: number;
  tax_minor: number;
}

/** One invoice line (`InvoiceIssued.lines[]`). */
export interface InvoicePartLine {
  order_item_id: string;
  item_id: string | null;
  name: string;
  units: number;
  unit_price_minor: number;
  base_minor: number;
  discount_minor: number;
  tax_profile_id: string | null;
  fiscal_category: string | null;
  taxes: InvoicePartLineTax[];
  part_of?: string;
}

/** One invoice tax row (`InvoiceIssued.taxes[]`). */
export interface InvoicePartTax {
  tax_profile_id: string;
  tax_code: string;
  label: string;
  seq: number;
  compound: boolean;
  payment_class: PaymentClass;
  rate_bp: number;
  base_minor: number;
  tax_minor: number;
  rate_ref: string | null;
}

/** The money part of an invoice: the whole invoice, what is left of it, or one return's credit. */
export interface InvoicePart {
  lines: InvoicePartLine[];
  service_charge: { amount_minor: number; tax_profile_id: string | null; taxes: InvoicePartLineTax[] } | null;
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  taxes: InvoicePartTax[];
  rounding_minor: number;
  total_minor: number;
}

/** A sale invoice's frozen inputs (its event / `doc_json`, its fiscal snapshot's rounding, the bill's charge rate). */
export interface ReturnInvoiceInput extends InvoicePart {
  business_date: string;
  prices_include_tax: boolean;
  /** the invoice's class (`invoices.payment_class`) */
  payment_class: PaymentClass | 'mixed';
  rounding: { step_minor: number | null; mode: (typeof ROUNDING_METHODS)[number]; applies_to: (typeof ROUNDING_APPLIES_TO)[number] };
  currency_exponent: number;
  /** the bill's service-charge rate (`bills.sc_bp`) — read only when the invoice carries a charge */
  service_charge_bp: number;
}

/** Units returned per `order_item_id`. */
export type ReturnedUnits = ReadonlyMap<string, number>;

const DATE_FLOOR = '0001-01-01';

/** The class the invoice was taxed at: its own, a mixed one at `higher_rate` (cash, §3.6 v1.0). DB-2 adapts here. */
function classOf(inv: ReturnInvoiceInput): PaymentClass {
  return inv.payment_class === 'digital' ? 'digital' : 'cash';
}

/** The tax profiles the invoice was taxed under, rebuilt from its recorded rows (rate per class = the row's rate). */
function profilesOf(inv: ReturnInvoiceInput, k: PaymentClass): ComputeTaxProfile[] {
  const byProfile = new Map<string, Map<string, InvoicePartTax>>();
  for (const row of inv.taxes) {
    const taxes = byProfile.get(row.tax_profile_id) ?? new Map<string, InvoicePartTax>();
    const had = taxes.get(row.tax_code);
    if (had === undefined || (had.payment_class !== k && row.payment_class === k)) taxes.set(row.tax_code, row);
    byProfile.set(row.tax_profile_id, taxes);
  }
  return [...byProfile.entries()].map(([tax_profile_id, taxes]) => ({
    tax_profile_id,
    taxes: [...taxes.values()].map((t) => ({
      seq: t.seq,
      tax_code: t.tax_code,
      label: t.label,
      compound: t.compound,
      rates: (['cash', 'digital'] as const).map((payment_class) => ({ payment_class, integration_status: 'integrated' as const, effective_from: DATE_FLOOR, rate_bp: t.rate_bp, ref: t.rate_ref })),
    })),
  }));
}

/** §3.5 (7) `rnd` for a non-negative exact amount num / den: to `step` by `mode` (nearest = half up). */
function roundToStep(num: bigint, den: bigint, step: number, mode: 'nearest' | 'down' | 'up'): number {
  const S = BigInt(step);
  const q = num / (den * S);
  const rem = num - q * den * S;
  if (rem === 0n) return Number(q * S);
  if (mode === 'down') return Number(q * S);
  if (mode === 'up') return Number((q + 1n) * S);
  return Number((2n * rem >= den * S ? q + 1n : q) * S);
}

function halfUp(num: bigint, den: bigint): bigint {
  return (2n * num + den) / (2n * den);
}

/** `x × left / units`, half up (a line's base or discount share for the units left). */
function shareOf(x: number, left: number, units: number): number {
  if (left === units) return x;
  if (left === 0) return 0;
  return Number(halfUp(BigInt(x) * BigInt(left), BigInt(units)));
}

function checkReturned(inv: Pick<ReturnInvoiceInput, 'lines'>, returned: ReturnedUnits): void {
  for (const [id, r] of returned) {
    const line = inv.lines.find((l) => l.order_item_id === id);
    if (line === undefined) throw new Error(`invoiceAfterReturn: ${id} is not on the invoice`);
    if (!Number.isSafeInteger(r) || r < 0 || r > line.units) throw new Error(`invoiceAfterReturn: ${r} units of ${id} (of ${line.units})`);
  }
}

/**
 * DB-12: the invoice with `returned` units removed, recomputed from its frozen inputs — each line's base and discount
 * share kept for the units left (half up), the same profiles, rates, class, price mode, service-charge rate and
 * rounding rule (the split rounded alone, §3.5 (7)). No unit returned → the invoice as recorded (nothing recomputed).
 * Throws on a line not on the invoice or more units than it has.
 */
export function invoiceAfterReturn(inv: ReturnInvoiceInput, returned: ReturnedUnits): InvoicePart {
  checkReturned(inv, returned);
  if ([...returned.values()].every((r) => r === 0)) {
    const { lines, service_charge, subtotal_minor, discount_minor, service_charge_minor, taxes, rounding_minor, total_minor } = inv;
    return { lines, service_charge, subtotal_minor, discount_minor, service_charge_minor, taxes, rounding_minor, total_minor };
  }
  const groups = rateGroupsOf(inv);
  if (groups.length <= 1) return singleAfterReturn(inv, returned, classOf(inv));
  return proRataAfterReturn(inv, returned, groups);
}

// ⚠️ 05 v1.0.41 DB-2 (3) × DB-12 (lead, at merge): a mixed invoice is taxed pro rata — one tax row per (profile, tax,
// rate group), its bases apportioned over the groups by the paid fraction. What is left after a return keeps those
// weights: each group is recomputed alone at its own rate (the single-rate path below), and the parts are summed by
// the invoice's own weights w_g = the group's base share of the invoice's first tax row (exact rationals, half up once
// per amount). An invoice of one group is the single-rate path exactly.

interface RateGroup {
  payment_class: PaymentClass;
  rate_bp: number;
  /** the group's base of the reference tax (its weight's numerator) */
  weight: bigint;
}

const groupKey = (t: { payment_class: PaymentClass; rate_bp: number }) => `${t.payment_class}|${t.rate_bp}`;

function rateGroupsOf(inv: ReturnInvoiceInput): RateGroup[] {
  const ref = inv.taxes[0];
  if (ref === undefined) return [];
  const groups = new Map<string, RateGroup>();
  for (const t of inv.taxes) {
    if (t.tax_profile_id !== ref.tax_profile_id || t.tax_code !== ref.tax_code) continue;
    const g = groups.get(groupKey(t)) ?? { payment_class: t.payment_class, rate_bp: t.rate_bp, weight: 0n };
    g.weight += BigInt(t.base_minor);
    groups.set(groupKey(t), g);
  }
  return [...groups.values()];
}

function proRataAfterReturn(inv: ReturnInvoiceInput, returned: ReturnedUnits, groups: readonly RateGroup[]): InvoicePart {
  const W = groups.reduce((a, g) => a + g.weight, 0n);
  const parts = groups.map((g) => {
    const taxes = inv.taxes.filter((t) => groupKey(t) === groupKey(g));
    return { g, part: singleAfterReturn({ ...inv, payment_class: g.payment_class, taxes }, returned, g.payment_class) };
  });
  const scaled = (pick: (part: InvoicePart) => number): number =>
    W === 0n ? 0 : Number(halfUp(parts.reduce((a, { g, part }) => a + g.weight * BigInt(pick(part)), 0n), W));
  const scaleTax = <T extends { base_minor: number; tax_minor: number }>(g: RateGroup, t: T): T =>
    W === 0n ? t : { ...t, base_minor: Number(halfUp(g.weight * BigInt(t.base_minor), W)), tax_minor: Number(halfUp(g.weight * BigInt(t.tax_minor), W)) };
  const first = (parts[0] as { part: InvoicePart }).part;
  const lines = first.lines.map((l, i) => ({ ...l, taxes: parts.flatMap(({ g, part }) => (part.lines[i]?.taxes ?? []).map((t) => scaleTax(g, t))) }));
  const service_charge =
    first.service_charge === null
      ? null
      : { ...first.service_charge, taxes: parts.flatMap(({ g, part }) => (part.service_charge?.taxes ?? []).map((t) => scaleTax(g, t))) };
  const taxes = parts.flatMap(({ g, part }) => part.taxes.map((t) => scaleTax(g, t)));
  // ⚠️ 05 v1.0.42 DB-37: the remainder Σ w_g × T_g(after) (an exact rational) is rounded with the invoice's own frozen
  // rule, as a one-group invoice's is; step NULL = half up to the minor unit (⚠️ 05 v1.0.47 R-Q1: every class rounds,
  // 'cash' with no cash group too). The
  // rounding (against Σ w_g × (T_g − R_g), the amount before any rounding) is in rounding_minor.
  const exact = { num: parts.reduce((a, { g, part }) => a + g.weight * BigInt(part.total_minor), 0n), den: W === 0n ? 1n : W };
  const beforeRounding = scaled((p) => p.total_minor - p.rounding_minor);
  const r = inv.rounding;
  const rounds = r.step_minor !== null;
  const total_minor = W === 0n ? 0 : rounds ? roundToStep(exact.num, exact.den, r.step_minor as number, r.mode) : Number(halfUp(exact.num, exact.den));
  return {
    lines,
    service_charge,
    subtotal_minor: first.subtotal_minor,
    discount_minor: first.discount_minor,
    service_charge_minor: first.service_charge_minor,
    taxes,
    rounding_minor: total_minor - beforeRounding,
    total_minor,
  };
}

/** One rate group's (or a one-class invoice's) remainder after a return: §3.5 at the invoice's recorded rates. */
function singleAfterReturn(inv: ReturnInvoiceInput, returned: ReturnedUnits, k: PaymentClass): InvoicePart {
  const left: InvoicePartLine[] = [];
  for (const l of inv.lines) {
    const units = l.units - (returned.get(l.order_item_id) ?? 0);
    if (units <= 0) continue;
    const base_minor = shareOf(l.base_minor, units, l.units);
    const discount_minor = Math.min(base_minor, shareOf(l.discount_minor, units, l.units));
    left.push({ ...l, units, base_minor, discount_minor, taxes: [] });
  }
  const computeLines: ComputeSplitLine[] = left.map((l) => ({
    order_item_id: l.order_item_id,
    line_kind: 'item',
    units: l.units,
    unit_price_minor: l.unit_price_minor,
    base_minor: l.base_minor,
    discount_minor: l.discount_minor,
    tax_profile_id: l.tax_profile_id,
  }));
  const sc = inv.service_charge === null ? null : { rate_bp: inv.service_charge_bp, removed: false, tax_profile_id: inv.service_charge.tax_profile_id };
  const input = {
    split_no: 1,
    business_date: inv.business_date,
    rules: {
      tax_enabled: inv.taxes.length > 0,
      prices_include_tax: inv.prices_include_tax,
      rounding: { ...inv.rounding },
      mixed_class_rule: 'higher_rate' as const,
      integration_status: 'integrated' as const,
      currency_exponent: inv.currency_exponent,
    },
    tax_profiles: profilesOf(inv, k),
    lines: computeLines,
    service_charge: sc,
    payments: [{ split_no: 1, payment_class: k, direction: 'in' as const, amount_minor: 1 }],
  };
  const totals = computeSplit(input).totals[k];
  const spread = spreadLineTaxes(input);
  spread.lines.forEach((s, i) => {
    (left[i] as InvoicePartLine).taxes = s.taxes;
  });
  return {
    lines: left,
    service_charge: spread.service_charge,
    subtotal_minor: totals.subtotal_minor,
    discount_minor: totals.discount_minor,
    service_charge_minor: totals.service_charge_minor,
    taxes: totals.taxes.map((t) => ({
      tax_profile_id: t.tax_profile_id,
      tax_code: t.tax_code,
      label: t.label,
      seq: t.seq,
      compound: t.compound,
      payment_class: t.payment_class,
      rate_bp: t.rate_bp,
      base_minor: t.base_minor,
      tax_minor: t.tax_minor,
      rate_ref: t.rate_ref,
    })),
    rounding_minor: totals.rounding_minor,
    total_minor: totals.total_minor,
  };
}

const minus0 = (a: number, b: number): number => Math.max(0, a - b);

function taxDiff(before: readonly InvoicePartLineTax[], after: readonly InvoicePartLineTax[]): InvoicePartLineTax[] {
  return before.map((t) => {
    const a = after.find((x) => x.tax_code === t.tax_code && x.payment_class === t.payment_class && x.rate_bp === t.rate_bp); // DB-2 (3): one row per rate group
    return { ...t, base_minor: t.base_minor - (a?.base_minor ?? 0), tax_minor: minus0(t.tax_minor, a?.tax_minor ?? 0) };
  });
}

/**
 * DB-12: one return's credit part — what is left after the `prior` returns minus what is left after `prior` + `now`:
 * the returned lines (their `now` units; base, discount share and taxes as differences), the charge's part, the tax
 * rows' parts and `total_minor` = T(before) − T(after) (the credit). Pure.
 */
export function returnedPart(inv: ReturnInvoiceInput, prior: ReturnedUnits, now: ReturnedUnits): InvoicePart {
  const both = new Map(prior);
  for (const [id, r] of now) both.set(id, (both.get(id) ?? 0) + r);
  const before = invoiceAfterReturn(inv, prior);
  const after = invoiceAfterReturn(inv, both);
  const lines: InvoicePartLine[] = [];
  for (const b of before.lines) {
    const r = now.get(b.order_item_id) ?? 0;
    if (r === 0) continue;
    const a = after.lines.find((l) => l.order_item_id === b.order_item_id);
    lines.push({
      ...b,
      units: r,
      base_minor: b.base_minor - (a?.base_minor ?? 0),
      discount_minor: minus0(b.discount_minor, a?.discount_minor ?? 0),
      taxes: taxDiff(b.taxes, a?.taxes ?? []),
    });
  }
  const scAmount = (before.service_charge?.amount_minor ?? 0) - (after.service_charge?.amount_minor ?? 0);
  const service_charge =
    before.service_charge === null || scAmount <= 0
      ? null
      : { amount_minor: scAmount, tax_profile_id: before.service_charge.tax_profile_id, taxes: taxDiff(before.service_charge.taxes, after.service_charge?.taxes ?? []) };
  const taxes = before.taxes.map((t) => {
    const a = after.taxes.find((x) => x.tax_profile_id === t.tax_profile_id && x.tax_code === t.tax_code && x.payment_class === t.payment_class && x.rate_bp === t.rate_bp);
    return { ...t, base_minor: t.base_minor - (a?.base_minor ?? 0), tax_minor: minus0(t.tax_minor, a?.tax_minor ?? 0) };
  });
  const subtotal_minor = minus0(before.subtotal_minor, after.subtotal_minor);
  const discount_minor = minus0(before.discount_minor, after.discount_minor);
  const service_charge_minor = minus0(before.service_charge_minor, after.service_charge_minor);
  const total_minor = minus0(before.total_minor, after.total_minor);
  // ⚠️ 05 v1.0.48 QB-18 (R2-37): the credit note's lines sum exactly to its total — the rounding line absorbs what the
  // remainder's own rounding leaves (a mixed invoice's groups are rounded by weight, DB-37: QAC000003 printed +0.07 for
  // +0.08). Inclusive prices carry their taxes inside the subtotal.
  const taxSum = inv.prices_include_tax ? 0 : taxes.reduce((a, t) => a + t.tax_minor, 0);
  return {
    lines,
    service_charge,
    subtotal_minor,
    discount_minor,
    service_charge_minor,
    taxes,
    rounding_minor: total_minor - (subtotal_minor - discount_minor + service_charge_minor + taxSum),
    total_minor,
  };
}

/**
 * DB-12 REFUND RULE: the credit apportioned over the invoice's net payments by mode (`apportionMinor`, ties to the
 * earlier mode); a mode whose net is ≤ 0 takes nothing; parts of 0 are left out. A cash bill → all cash; card /
 * wallet → the same mode. ⚠️ 05 v1.0.42 DB-37: with `cash_step_minor`, the cash share is rounded to that step half up
 * and the difference goes to the largest non-cash share (ties: the earlier mode); if that would take it below 0, the
 * cash share is rounded down instead. No non-cash share → the cash part is the credit itself. Σ parts = the credit.
 */
export function refundsByMode(
  credit_minor: number,
  payments: ReadonlyArray<{ mode_id: string; payment_class?: PaymentClass; direction: 'in' | 'out'; amount_minor: number }>,
  cash_step_minor: number | null = null,
): Array<{ mode_id: string; amount_minor: number }> {
  const net = new Map<string, number>();
  const cashModes = new Set<string>();
  for (const p of payments) {
    net.set(p.mode_id, (net.get(p.mode_id) ?? 0) + (p.direction === 'in' ? p.amount_minor : -p.amount_minor));
    if (p.payment_class === 'cash') cashModes.add(p.mode_id);
  }
  const modes = [...net.entries()].filter(([, n]) => n > 0);
  if (modes.length === 0 || credit_minor <= 0) return [];
  const shares = apportionMinor(credit_minor, modes.map(([, n]) => n)).map((x) => x as number);
  const step = cash_step_minor;
  const cashAt = modes.findIndex(([id]) => cashModes.has(id));
  if (step !== null && step > 1 && cashAt !== -1) {
    let big = -1;
    modes.forEach(([id], i) => {
      if (!cashModes.has(id) && (big === -1 || (shares[i] as number) > (shares[big] as number))) big = i;
    });
    if (big !== -1) {
      const cash = shares[cashAt] as number;
      const up = Math.floor((cash + Math.floor(step / 2)) / step) * step; // half up
      const rounded = (shares[big] as number) - (up - cash) >= 0 ? up : Math.floor(cash / step) * step;
      shares[big] = (shares[big] as number) - (rounded - cash);
      shares[cashAt] = rounded;
    }
  }
  return modes.map(([mode_id], i) => ({ mode_id, amount_minor: shares[i] as number })).filter((r) => r.amount_minor > 0);
}
