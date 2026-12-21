import type { BillView, BillViewLine, BillViewSplit } from './contracts';

// ⚠️ 12 v1.6 note D-15 (owner D-15 2026-12-21, CH-1; QA R3-07 (5)): the delivery charge's own row under Items on the
// desk bill column and the staff bill screen — built here from the bill's charge line; the hub summary is unchanged.
// A bill view line carries no `item_id`: the charge line is the `delivery` bill's line named as the snapshot's
// `delivery.charge_item.name` (the name it was built with, CH-1), with no parent line. Pure.

type ChargeBill = Pick<BillView, 'order_type' | 'lines'>;

/** the snapshot's charge item name (`delivery.charge_item.name`); null = none */
export function chargeItemName(snapshot: unknown): string | null {
  const name = (snapshot as { delivery?: { charge_item?: { name?: unknown } | null } | null } | null)?.delivery?.charge_item?.name;
  return typeof name === 'string' && name !== '' ? name : null;
}

/** the bill's charge line(s) (a split line's parts are lines of their own) */
export function chargeLinesOf(bill: ChargeBill, name: string | null | undefined): BillViewLine[] {
  if (bill.order_type !== 'delivery' || name === null || name === undefined || name === '') return [];
  return bill.lines.filter((l) => l.name === name && (l.parent_order_item_id ?? null) === null);
}

/** Σ the charge line's base on the bill (the invoiced base on a closed bill); null = no charge line */
export function billChargeMinor(bill: ChargeBill, name: string | null | undefined): number | null {
  const lines = chargeLinesOf(bill, name);
  return lines.length === 0 ? null : lines.reduce((a, l) => a + l.base_minor, 0);
}

const planCharge = (lines: readonly BillViewLine[], plan: { lines: ReadonlyArray<{ order_item_id: string; units: number }> }): number =>
  plan.lines.reduce((a, p) => {
    const l = lines.find((x) => x.order_item_id === p.order_item_id);
    return l === undefined || l.units <= 0 ? a : a + Math.round((l.base_minor * p.units) / l.units);
  }, 0);

/**
 * The split's share of the charge, when known exactly: the bill's only split; an item split (its plan's units of the
 * charge line); the remainder beside item splits only. An amount / equal split → null (the hub's pro-rata share).
 */
export function splitChargeMinor(bill: ChargeBill & { splits: readonly BillViewSplit[] }, split: BillViewSplit, name: string | null | undefined): number | null {
  const lines = chargeLinesOf(bill, name);
  if (lines.length === 0) return null;
  const whole = lines.reduce((a, l) => a + l.base_minor, 0);
  if (bill.splits.length === 1) return whole;
  const isItems = (p: BillViewSplit['plan']): p is { lines: Array<{ order_item_id: string; units: number }> } => p !== null && 'lines' in p;
  if (isItems(split.plan)) return planCharge(lines, split.plan);
  const others = bill.splits.filter((s) => s !== split);
  if (split.plan === null && others.every((s) => isItems(s.plan))) return whole - others.reduce((a, s) => a + planCharge(lines, s.plan as { lines: Array<{ order_item_id: string; units: number }> }), 0);
  return null;
}
