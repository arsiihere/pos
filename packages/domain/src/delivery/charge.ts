// ⚠️ 12 v1.3 §3.4 CR-1 – CR-6, §11 task 3: the delivery charge, pure (browser-safe; no node imports).

/** CR-1: one rule of a branch's ordered list. `area_id` null = any area; `min` inclusive, `max` exclusive, null = open. */
export interface DeliveryChargeRule {
  area_id: string | null;
  min_amount_minor: number | null;
  max_amount_minor: number | null;
  charge_minor: number;
}

/**
 * CR-2: the first rule (in list order) whose area and amount match; none → `default_minor` (the branch's
 * `delivery.default_charge_minor`, 0 when unset). `amount_minor` is CR-3's: the root's live lines, after comps, before
 * discount, service charge and tax, the charge line excluded — the caller sums it.
 */
export function deliveryCharge(rules: readonly DeliveryChargeRule[], default_minor: number, area_id: string | null, amount_minor: number): number {
  for (const r of rules) {
    if (r.area_id !== null && r.area_id !== area_id) continue;
    if (r.min_amount_minor !== null && amount_minor < r.min_amount_minor) continue;
    if (r.max_amount_minor !== null && amount_minor >= r.max_amount_minor) continue;
    return r.charge_minor;
  }
  return default_minor;
}
