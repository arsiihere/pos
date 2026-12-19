// ⚠️ Changed by 12 v1.3 (05 v1.0.98 row BL-0 (b) – (e); 12 §11 task 7a, D3-M8): the pre-gate reads 12 takes from 05 —
// no money moves, no event, no error of their own. `close-split.ts` is a `lane-10` file and is not edited:
// `closeBlockers` mirrors its refusals here and a parity test pins each code against `CloseSplit` itself.
//   keyCashDue(db, bill_keys)          per key { bill_id | null, cash_due_minor, dues_by_mode }        1 statement (0 for [])
//   deliveryChargeLocked(db, bill_key)  an order of the key billed, or a live payment on its live bill   1 statement
//   closeBlockers(db, bill_keys, o)     per key the first CloseSplit refusal, if the split were paid      1 statement (0 for [])
//   branchCanCredit(db)                 an invoice issued now can be credited                            1 statement
// The key money is computed as §6.2a `keyBalances` computes it (the same open part, before pending voids). Config and
// the staff directory are in memory.
import { DomainError, type ComputeBillResult } from '@pos/domain';
import type Database from 'better-sqlite3';
import { branchConfig } from '../sync/branch-config-holder.js';
import { VOID_KIND } from '../voids/contracts.js';
import { billingAt, type BillOrderType } from './commands/ensure-bill.js';
import { ruleInForce, type HubBilling } from './defaults.js';
import { NONE_ADAPTER_KEY } from './fiscal/none.js';
import { canCredit } from './fiscal/outbox.js';
import { fiscalAdapterFor } from './fiscal/port.js';
import { BILL_HOLD_JSON, liveHold, parseHold } from './hold.js';
import { PRICING_HASH_SQL, pricedBilling, pricingOf } from './pricing.js';
import { lineRows, NOT_IN_CORRECTIONS, OPEN_SPLIT_COLUMNS, openPart, type OpenPartBill, type Sum } from './queries/open-bills.js';

export interface KeyCashDue {
  bill_id: string | null;
  /** Σ over the key's open splits of `cash_due_minor` (what a cash payer owes now) */
  cash_due_minor: number;
  /** per active mode with a rate, in mode order: Σ over the open splits of its due and refund due */
  dues_by_mode: Array<{ mode_id: string; due_minor: number; refund_due_minor: number }>;
}

/** The first `CloseSplit` refusal (§6.12, §3.3) a key's open split would raise if paid in full; 12 S-5's `blocker`. */
export type CloseBlocker =
  | 'BILL_NOT_OPEN'
  | 'void_pending'
  | 'weight_pending'
  | 'tax_unresolved'
  | 'DISCOUNT_PENDING'
  | 'BUYER_ID_REQUIRED'
  | 'BILL_SPLIT_INVALID'
  | 'PAYMENT_MODE_NOT_FISCAL'
  | 'held_elsewhere';

// 1: per asked key, KEY_BALANCES' columns (queries/key-balances.ts) plus what the close rules read: the lines' weight
// flags, an open void on an order of the key, an open discount request on the bill, the buyer waiver, the hold row, the
// first order's placed time (the fiscal switch) and the closed splits' net (B19). Each in its own subquery.
const KEY_READ = `
WITH wanted AS (SELECT DISTINCT value AS bill_key FROM json_each(@keys)),
ko AS (
  SELECT o.order_id, o.bill_key, o.order_type, o.placed_at FROM orders o
  WHERE o.bill_key IN (SELECT bill_key FROM wanted) AND o.order_type <> 'dine_in' AND o.cancelled_at IS NULL
    AND o.billed_at IS NULL AND ${NOT_IN_CORRECTIONS})
SELECT w.bill_key,
  (SELECT business_date FROM billing_day WHERE k = 1) AS billing_date,
  (SELECT r.order_type FROM ko r WHERE r.bill_key = w.bill_key ORDER BY r.placed_at, r.order_id LIMIT 1) AS order_type,
  ${lineRows(`ko o JOIN order_lines l ON l.order_id = o.order_id WHERE o.bill_key = w.bill_key`, true)} AS sums,
  EXISTS (SELECT 1 FROM alerts va WHERE va.kind = '${VOID_KIND}' AND va.state = 'open' AND va.subject_stream_type = 'order'
            AND va.subject_stream_id IN (SELECT r.order_id FROM ko r WHERE r.bill_key = w.bill_key)) AS void_open,
  b.bill_id, b.state, b.sc_bp, b.sc_removed, b.discount_json, b.prices_include_tax, b.rounding_json, b.split_mode, b.buyer_waived,
  COALESCE((SELECT SUM(i.discount_minor) FROM bill_splits bs JOIN invoices i ON i.invoice_id = bs.invoice_id
            WHERE bs.bill_id = b.bill_id AND bs.state = 'closed'), 0) AS closed_discount,
  COALESCE((SELECT SUM(i.subtotal_minor - i.discount_minor) FROM bill_splits bs JOIN invoices i ON i.invoice_id = bs.invoice_id
            WHERE bs.bill_id = b.bill_id AND bs.state = 'closed'), 0) AS closed_net,
  (SELECT json_group_array(d.order_item_id) FROM bill_discount_lines d WHERE d.bill_id = b.bill_id) AS discount_line_ids,
  (SELECT json_group_array(json_object('id', c.order_item_id, 'units', c.units, 'share', c.share_minor, 's', c.split_no))
     FROM closed_split_units c WHERE c.bill_id = b.bill_id) AS closed,
  EXISTS (SELECT 1 FROM alerts a WHERE a.kind = 'discount' AND a.state = 'open' AND a.subject_stream_type = 'bill'
            AND a.subject_stream_id = b.bill_id) AS discount_open,
  CASE WHEN b.bill_id IS NULL THEN NULL ELSE ${BILL_HOLD_JSON('b.bill_id')} END AS hold_json,
  ${OPEN_SPLIT_COLUMNS},
  ${PRICING_HASH_SQL('b.bill_id', 'NULL', 'w.bill_key')} AS pricing_hash
FROM wanted w
LEFT JOIN bills b ON b.bill_id = (
  SELECT x.bill_id FROM bills x
  WHERE x.scope = 'key' AND x.table_key = w.bill_key AND x.state <> 'closed' AND x.absorbed_into IS NULL
    AND x.reopen_mode IS NOT 'corrections'
  LIMIT 1)`;

type KeyRow = Omit<OpenPartBill, 'sc_bp' | 'sc_removed' | 'prices_include_tax' | 'rounding_json'> & {
  bill_key: string;
  billing_date: string | null;
  order_type: BillOrderType | null;
  sums: string;
  void_open: number;
  bill_id: string | null;
  state: 'open' | 'partly_paid' | null;
  sc_bp: number | null;
  sc_removed: number | null;
  prices_include_tax: number | null;
  rounding_json: string | null;
  buyer_waived: number | null;
  closed_net: number;
  closed: string;
  discount_open: number;
  hold_json: string | null;
  pricing_hash: string | null;
};

type LineSum = Sum & { w?: number };

interface KeyPart {
  row: KeyRow;
  billing: HubBilling;
  compute: ComputeBillResult | null;
}

/** KEY_READ for `bill_keys` and each key's open part (null for a key with nothing unbilled). 1 statement. */
function keyParts(db: Database.Database, bill_keys: readonly string[]): Array<KeyPart | { row: KeyRow; billing: null; compute: null }> {
  const rows = db.prepare(KEY_READ).all({ keys: JSON.stringify(bill_keys) }) as KeyRow[]; // 1
  const config = branchConfig();
  const pricings = pricingOf(db, rows.map((r) => r.pricing_hash)); // ≤ 1, cached after (as keyBalances)
  return rows.map((r) => {
    if (r.order_type === null) return { row: r, billing: null, compute: null };
    if (config === null || r.billing_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const { billing: live, rules } = billingAt(config, r.billing_date);
    const billing = pricedBilling(live, r.pricing_hash === null ? null : (pricings.get(r.pricing_hash) ?? null));
    const { compute } = openPart(billing, rules, r.billing_date, {
      order_type: r.order_type,
      sums: JSON.parse(r.sums) as Sum[],
      closed: JSON.parse(r.closed) as Array<{ id: string; units: number; share: number }>,
      bill: r.bill_id === null ? null : (r as unknown as OpenPartBill),
    });
    return { row: r, billing, compute };
  });
}

/** BL-0 (b): per asked key its cash due and per-mode dues over its open splits; 1 statement, 0 for []. */
export function keyCashDue(db: Database.Database, bill_keys: readonly string[]): Map<string, KeyCashDue> {
  const out = new Map<string, KeyCashDue>();
  if (bill_keys.length === 0) return out;
  for (const { row, compute } of keyParts(db, bill_keys)) {
    if (compute === null) {
      out.set(row.bill_key, { bill_id: row.bill_id, cash_due_minor: 0, dues_by_mode: [] });
      continue;
    }
    const byMode = new Map<string, { mode_id: string; due_minor: number; refund_due_minor: number }>();
    let cash = 0;
    for (const s of compute.splits) {
      cash += s.cash_due_minor;
      for (const d of s.dues_by_mode) {
        const cur = byMode.get(d.mode_id) ?? { mode_id: d.mode_id, due_minor: 0, refund_due_minor: 0 };
        byMode.set(d.mode_id, { mode_id: d.mode_id, due_minor: cur.due_minor + d.due_minor, refund_due_minor: cur.refund_due_minor + d.refund_due_minor });
      }
    }
    out.set(row.bill_key, { bill_id: row.bill_id, cash_due_minor: cash, dues_by_mode: [...byMode.values()] });
  }
  return out;
}

// 1: an order of the key billed, or a live payment on the key's live bill (non-closed, non-absorbed)
const CHARGE_LOCKED = `SELECT
  EXISTS (SELECT 1 FROM orders o WHERE o.bill_key = @bill_key AND o.billed_at IS NOT NULL)
  OR EXISTS (SELECT 1 FROM bill_payments p JOIN bills b ON b.bill_id = p.bill_id
             WHERE b.scope = 'key' AND b.table_key = @bill_key AND b.state <> 'closed' AND b.absorbed_into IS NULL
               AND p.removed_at IS NULL)`;

/** BL-0 (c) (12 CH-2): the key's delivery charge can no longer be re-priced; 1 statement. */
export function deliveryChargeLocked(db: Database.Database, bill_key: string): boolean {
  return (db.prepare(CHARGE_LOCKED).pluck().get({ bill_key }) as number) === 1;
}

/** R-46 / G-42, as `CloseSplit`'s fiscal snapshot: fiscalize for the order type ∧ after `switched_at` ∧ adapter ≠ none. */
function fiscalRequired(billing: HubBilling, order_type: BillOrderType, now: number): boolean {
  const f = billing.settings.fiscal;
  const afterSwitch = f.switched_at === null || now >= Date.parse(f.switched_at);
  return f.fiscalize_by_order_type[order_type] && afterSwitch && billing.jurisdiction.adapter_key !== NONE_ADAPTER_KEY;
}

/**
 * BL-0 (d) (12 S-5): per asked key the first refusal `CloseSplit` would raise on one of its open splits (split order) if
 * that split were paid in full — in `CloseSplit`'s rule order; `null` = it closes. `BILL_TOTAL_CHANGED` and
 * `BILL_BALANCE_DUE` are not blockers (the settle quotes and pays the total); a key in `buyer_keys` brings its buyer, so
 * it is never `BUYER_ID_REQUIRED`. 12's own `comp_pending` / `door_payment_invalid` are not computed here. 1 statement.
 */
export function closeBlockers(
  db: Database.Database,
  bill_keys: readonly string[],
  o: { device_id: string; now: number; buyer_keys: readonly string[] },
): Map<string, CloseBlocker | null> {
  const out = new Map<string, CloseBlocker | null>();
  if (bill_keys.length === 0) return out;
  const buyers = new Set(o.buyer_keys);
  for (const { row: r, billing, compute } of keyParts(db, bill_keys)) {
    out.set(r.bill_key, billing === null || compute === null ? 'BILL_NOT_OPEN' : blockerOf(r, billing, compute, o, buyers.has(r.bill_key)));
  }
  return out;
}

function blockerOf(r: KeyRow, billing: HubBilling, compute: ComputeBillResult, o: { device_id: string; now: number }, hasBuyer: boolean): CloseBlocker | null {
  if (compute.splits.length === 0) return 'BILL_NOT_OPEN';
  // rule 2: a pending void on an order of the key
  if (r.void_open === 1) return 'void_pending';
  const weightPending = new Set((JSON.parse(r.sums) as LineSum[]).filter((l) => l.w === 1).map((l) => l.id));
  for (const s of compute.splits) {
    // rule 3: a pending weight on a line of the split; 3a: a profile that does not resolve
    if (s.lines.some((l) => l.units > 0 && weightPending.has(l.order_item_id))) return 'weight_pending';
    if (s.blocks.some((b) => b.reason === 'tax_unresolved')) return 'tax_unresolved';
  }
  // rule 4: an open discount request on the bill
  if (r.discount_open === 1) return 'DISCOUNT_PENDING';
  // rule 6 (B19): the whole bill's net (closed invoices + the open remainder at the default class) above the threshold
  const rule = ruleInForce(billing, r.billing_date as string);
  const threshold = rule?.buyer_id.threshold_minor ?? null;
  const net = r.closed_net + compute.totals_default.subtotal_minor - compute.totals_default.discount_minor;
  if (threshold !== null && net > threshold && r.buyer_waived !== 1 && !hasBuyer) return 'BUYER_ID_REQUIRED';
  // rule 8a: an amount plan's re-based last share below 1 minor unit
  if (compute.blocks.some((b) => b.reason === 'shares_sum')) return 'BILL_SPLIT_INVALID';
  // H8-3 / R-46: on a fiscalized split every live payment's mode has a code for the branch's adapter
  if (fiscalRequired(billing, r.order_type as BillOrderType, o.now)) {
    const adapter_key = billing.jurisdiction.adapter_key;
    const modes = new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m]));
    const open = r.bill_id === null || r.split_count === 0 ? [] : (JSON.parse(r.open_splits) as Array<{ payments: Array<{ m: string }> }>);
    const missing = open.some((s) => s.payments.some((p) => modes.get(p.m)?.authority_codes.find((c) => c.adapter_key === adapter_key)?.code == null));
    if (missing) return 'PAYMENT_MODE_NOT_FISCAL';
  }
  // S2 (5): another device's live hold, after every other rule
  const live = liveHold(parseHold(r.hold_json), o.now);
  if (live !== null && live.device_id !== o.device_id) return 'held_elsewhere';
  return null;
}

/**
 * BL-0 (e) (12 CH-5, D4-m8): can an invoice the branch issues now be credited — the snapshot `CloseSplit` freezes
 * today (the adapter's `capabilities.credit`, the rule in force's `credit_support`) through `canCredit`; a branch on the
 * `none` adapter credits locally → true. 1 statement (the billing day).
 */
export function branchCanCredit(db: Database.Database): boolean {
  const config = branchConfig();
  const day = db.prepare('SELECT business_date FROM billing_day WHERE k = 1').pluck().get() as string | undefined; // 1
  if (config === null || day === undefined || day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { billing } = billingAt(config, day);
  const adapter_key = billing.jurisdiction.adapter_key;
  if (adapter_key === NONE_ADAPTER_KEY) return true;
  const adapter = fiscalAdapterFor(adapter_key);
  const rule = ruleInForce(billing, day);
  if (adapter === null || rule === null) return false;
  return canCredit({ capabilities: { ordering: adapter.capabilities.ordering, credit: adapter.capabilities.credit }, credit_support: rule.credit_support });
}
