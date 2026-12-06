// ⚠️ 05 v1.0.57 P1 (lead 2026-12-02, DESK QA6 R6-1 BLOCKER, R3-34 restated): a bill keeps the service charge and the tax
// rates it was OPENED with. A bill opens, for the customer, with its first order: its pricing is the branch config the
// hub had applied last before that order's OrderPlaced (`config_applied`, 0040, the BranchConfigApplied history). A
// settings change touches only bills whose first order comes after it, in both directions. Every money read and write
// prices a bill through here: the bill view and its summaries, open bills, key balances, the check bill, payments (each
// payment's own tax rate), the close and its receipt, the customer display. No config history yet (a hub whose config
// came before 0040, or a test hub that swaps its config in memory) → the config in force now, as before.
import { serviceChargeSetting, type BranchConfig, type ServiceChargeScope } from '@pos/events';
import type Database from 'better-sqlite3';
import { hubBilling, type HubBilling } from './defaults.js';

/** What a bill was opened with: the service charge (on + rate) and each payment mode's tax rate. */
export interface BillPricing {
  snapshot_hash: string;
  sc_bp: number;
  /** ⚠️ 05 v1.0.67 SM-1: which bills the charge goes on, as the snapshot had it */
  sc_scope: ServiceChargeScope;
  /** mode_id → tax_rate_bp, for the modes the snapshot had (a mode added later keeps its own rate) */
  rates: ReadonlyMap<string, number>;
}

/**
 * The snapshot hash a bill is priced by, as one SQL expression (used inside the caller's one statement, 0 statements
 * added): the config applied last before the first event of the bill's orders — its billed orders (`bill_orders`) and
 * the live unbilled orders of its seating or key — else before the bill's own first event. NULL = no history.
 * `bill`, `seating` and `key` are SQL expressions (columns or parameters; NULL when not known).
 */
export function PRICING_HASH_SQL(bill: string, seating: string, key: string): string {
  return `(SELECT c.snapshot_hash FROM config_applied c WHERE c.seq < COALESCE(
    (SELECT MIN(pe.seq) FROM events pe WHERE pe.stream_type = 'order' AND pe.stream_id IN (
        SELECT pbo.order_id FROM bill_orders pbo WHERE pbo.bill_id = ${bill}
        UNION SELECT pso.order_id FROM seating_orders pso JOIN orders pso_o ON pso_o.order_id = pso.order_id
              WHERE pso.seating_id = ${seating} AND pso_o.billed_at IS NULL AND pso_o.cancelled_at IS NULL
        UNION SELECT pko.order_id FROM orders pko WHERE pko.bill_key = ${key} AND pko.billed_at IS NULL AND pko.cancelled_at IS NULL)),
    (SELECT MIN(pb.seq) FROM events pb WHERE pb.stream_type = 'bill' AND pb.stream_id = ${bill}))
  ORDER BY c.seq DESC LIMIT 1)`;
}

// a snapshot is immutable (content-addressed, insert-only): its pricing is cached by hash for the hub's life
const cache = new Map<string, BillPricing | null>();

function pricingOfConfig(hash: string, config: Pick<BranchConfig, 'currency_code' | 'tax_classes' | 'billing'>): BillPricing {
  const billing = hubBilling(config);
  const sc = serviceChargeSetting(billing.settings);
  const rates = new Map<string, number>();
  for (const m of billing.settings.payment_modes) if (typeof m.tax_rate_bp === 'number') rates.set(m.mode_id, m.tax_rate_bp);
  return { snapshot_hash: hash, sc_bp: sc.on ? sc.rate_bp : 0, sc_scope: sc.scope, rates };
}

/** The pricing of each hash (null = none known): cached; the hashes not cached yet are read in ONE statement. */
export function pricingOf(db: Database.Database, hashes: ReadonlyArray<string | null>): Map<string, BillPricing | null> {
  const want = [...new Set(hashes.filter((h): h is string => h !== null))];
  const missing = want.filter((h) => !cache.has(h));
  if (missing.length > 0) {
    const rows = db.prepare(`SELECT snapshot_hash, body FROM config_snapshots WHERE snapshot_hash IN (SELECT value FROM json_each(?))`).all(JSON.stringify(missing)) as Array<{ snapshot_hash: string; body: string }>;
    for (const r of rows) {
      try {
        cache.set(r.snapshot_hash, pricingOfConfig(r.snapshot_hash, JSON.parse(r.body) as BranchConfig));
      } catch {
        cache.set(r.snapshot_hash, null);
      }
    }
    for (const h of missing) if (!cache.has(h)) cache.set(h, null);
  }
  return new Map(want.map((h) => [h, cache.get(h) ?? null]));
}

/** A hash's pricing when it is already cached (a caller whose head read priced the bill first); else null. 0 statements. */
export function cachedPricing(hash: string | null): BillPricing | null {
  return hash === null ? null : (cache.get(hash) ?? null);
}

/** One bill's pricing from its hash (≤ 1 statement, 0 when cached). */
export function pricingOfHash(db: Database.Database, hash: string | null): BillPricing | null {
  return hash === null ? null : (pricingOf(db, [hash]).get(hash) ?? null);
}

/**
 * The branch billing as the bill was opened: the service charge (on + rate) and each mode's tax rate from its pricing
 * (a mode it did not have keeps its own). Everything else (modes, receipt, limits) is the branch's now.
 */
export function pricedBilling(billing: HubBilling, pricing: BillPricing | null): HubBilling {
  if (pricing === null) return billing;
  return {
    ...billing,
    settings: {
      ...billing.settings,
      service_charge_on: pricing.sc_bp > 0,
      service_charge_bp: pricing.sc_bp,
      service_charge_scope: pricing.sc_scope,
      payment_modes: billing.settings.payment_modes.map((m) => (pricing.rates.has(m.mode_id) ? { ...m, tax_rate_bp: pricing.rates.get(m.mode_id)! } : m)),
    },
  };
}

/** Tests only: forget the cached snapshots (a test hub reuses hashes across hubs). */
export function resetPricingCache(): void {
  cache.clear();
}
