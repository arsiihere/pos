import { computeBill, type ComputeLine } from '@pos/domain';
import type { BranchConfig, ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import { billingAt, billingForBill, openBillOf, openingScBp } from '../commands/ensure-bill.js';
import { computeModes } from '../defaults.js';
import { billRules, scOf } from './bill.js';

// 02q §3.7 M-1, M-2: what a round that is not sent yet will add, per payment mode: `computeBill` over its lines alone. A
// seating with rounds: as its bill is priced (05 R6-1: tax rates and service charge of its first order; a bill opened: its
// price mode and rounding too, a removed charge stays removed); else as of now. A discount on the bill is not known here,
// and the bill rounds its charge and its total once: so it grows by this figure ± one step of each (T-9).

export interface RoundTotal {
  mode_id: string;
  name: string;
  /** null = the mode's tax rate is not set */
  total_minor: number | null;
}

/** ≤ 2 statements (the bill, its pricing snapshot once); 0 for a table that is not open. */
export function newRoundTotals(db: Database.Database, config: BranchConfig, business_date: string, seating_id: string | null, items: readonly ItemAddedPayload[]): RoundTotal[] {
  const head = seating_id === null ? null : openBillOf(db, { seating_id }, business_date).head;
  const now = billingAt(config, business_date);
  // a closed bill, or one open for corrections only, takes no new round: the next one opens its own bill, priced as of now
  const own = head !== null && head.state !== 'closed' && head.reopen_mode !== 'corrections' ? head : null;
  const { billing, rules } = own === null ? now : billingForBill(db, config, own, business_date);
  const sc = own === null ? { rate_bp: openingScBp(billing, 'dine_in'), removed: false } : scOf(own, billing);
  const result = computeBill({
    business_date,
    rules: own === null ? rules : billRules(rules, own),
    tax_profiles: billing.tax_profiles,
    lines: items.flatMap((a): ComputeLine[] =>
      // a deal's parts are in the deal's price; a weighed dish is priced after weighing (M-3)
      a.line_kind === 'deal_part' || a.line_total_minor === null ? [] : [{ order_item_id: a.order_item_id, line_kind: a.line_kind, units: 1, unit_price_minor: a.line_total_minor, base_minor: a.line_total_minor, tax_profile_id: a.tax_class_id ?? null }],
    ),
    discount: null,
    service_charge: { ...sc, tax_profile_id: billing.settings.service_charge_tax_profile_id },
    plan: { mode: 'none', split_no: 1 },
    payments: [],
    modes: computeModes(billing),
  });
  const total = new Map(result.totals_by_mode.map((t) => [t.mode_id, t.total_minor]));
  return billing.settings.payment_modes.filter((m) => m.is_active && total.has(m.mode_id)).map((m) => ({ mode_id: m.mode_id, name: m.name, total_minor: total.get(m.mode_id)! }));
}
