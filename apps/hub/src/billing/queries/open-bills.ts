// 05 §6.2 `GET /queries/open-bills?floor_id?` (task 10; H1-21, H2-10, H2-25, H6-9, H6-18, J-2). Every non-closed,
// non-absorbed `bills` row whatever its seating's state, plus every open seating with an order that is neither billed nor
// cancelled and every `bill_key` (takeaway / parking) with such an order, one row per key, projected rows with
// `bill_id: null`. 3 statements whatever the counts (#91): open seatings with their lines; unbilled non-table orders by
// bill_key with their lines; bills ⋈ payment sums (+ closed units, discount lines, own lines of a corrections reopen,
// open requests), lines as JSON rows (the spec's per-profile sums are taken in memory by compute). Totals: the pure
// `computeBill` (half up per tax of each profile's list,
// capped discount spread), fed the same per-line rows in the same order through the bill view's `openComputeLines`, so
// the total equals the bill view's — ⚠️ 05 v1.0.44 DB-41: both "before pending voids" (a waiting void is not applied).
import { carriedSql, labelDate } from '../../kds/token-date.js';
import { billCodeOf, computeBill, coversOwnTable, dayReportNo, DomainError, phoneNationalDigits, type ComputeBillInput, type ComputeBillResult, type ComputeDiscount, type ComputeLine, type ComputePayment, type ComputeRules, type Scope } from '@pos/domain';
import { RETURN_CARRY_SQL, returnCarry } from '../return-carry.js';
import { CHECK_OLD_AMOUNT, CHECK_PRINTED_AS_OF, CHECK_PRINTED_AT, ON_BILL_SINCE } from '../check-printed.js';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { seatingTableIds, SEATING_TABLES_JSON, tablesIdentifier } from '../identifier.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { BILL_HOLD_JSON, holdView, parseHold, type BillHoldView } from '../hold.js';
import { billingAt, openingScBp, type BillDiscountState, type BillOrderType, type BillRounding } from '../commands/ensure-bill.js';
import { hubBilling, type HubBilling } from '../defaults.js';
import { PRICING_HASH_SQL, pricedBilling, pricingOf } from '../pricing.js';
import { DESK_QUERY_MAX, deskQueryMatches, type DeskSearchFields } from './desk-search.js';
import { giveBacks } from './give-backs.js';
import { NONE_ADAPTER_KEY } from '../fiscal/none.js';
import { fiscalAdapterFor } from '../fiscal/port.js';
import { VOID_KIND } from '../../voids/contracts.js';
import { counterOnlyLines } from '../../print/render/ready-at.js';
import type { EngineState } from '@pos/engine';
import { BILL_REQUEST_KINDS, closedComputeSplits, closedServiceCharge, computeModes, openComputeLines, planOf, precheckBlocks, RETURNED_JSON, returnedUnitsOf, type ClosedScInvoice } from './bill.js';
import { deliveryChargeItemId, deliveryLabel } from '../delivery-locks.js';

// 02b §3.4 billed_minor per line (the same expression as orders/exports.ts BILLED, which 02b does not export), with the
// §3.1 base rules on top: a deal part and a return line 0, never below 0. Pinned against the bill view by the tests.
export const LINE_BASE = `CASE WHEN l.line_kind = 'deal_part' OR l.return_of IS NOT NULL THEN 0 ELSE MAX(0, CASE l.line_kind
    WHEN 'deal' THEN COALESCE(l.line_total_minor, 0) - COALESCE(
      (SELECT SUM(p.comp_minor + p.comp_voided_minor + p.removed_minor + p.refund_minor)
         FROM order_lines p WHERE p.order_id = l.order_id AND p.parent_order_item_id = l.order_item_id AND p.line_kind = 'deal_part'), 0)
    ELSE l.refundable_minor - l.comp_minor - l.comp_voided_minor - l.removed_minor - l.refund_minor
  END) END`;

/** Orders kept by a corrections reopen (§3.10) belong to that bill only (its bill_orders), never to the seating / key's. */
export const NOT_IN_CORRECTIONS = `NOT EXISTS (SELECT 1 FROM bill_orders bo JOIN bills x ON x.bill_id = bo.bill_id
  WHERE bo.order_id = o.order_id AND x.reopen_mode = 'corrections' AND x.state <> 'closed')`;

/**
 * The lines of `orders` (a FROM clause naming `o` and the joined `l`) as JSON rows, in the bill view's order (orders by
 * placed_at, order_id; lines by added_at, insertion): id, kind, profile, §3.1 base, live units, unit price (H6-18).
 */
export const lineRows = (from: string, precheck = false): string => `(SELECT json_group_array(json_object('id', z.id, 'k', z.k, 'p', z.p, 'b', z.b, 'u', z.u, 'up', z.up, 'i', z.i${precheck ? ", 'w', z.w, 'v', z.v" : ''})) FROM (
  SELECT l.order_item_id AS id, l.line_kind AS k, l.tax_profile_id AS p, ${LINE_BASE} AS b,
         l.units - l.removed_units - l.voided_units AS u, l.unit_price_minor AS up, l.item_id AS i${precheck ? `, ${PRECHECK_FLAGS}` : ''}
  FROM ${from} ORDER BY o.placed_at, o.order_id, l.added_at, l.rowid) z)`;

/**
 * ⚠️ 05 v1.0.41 DB-13: the bill view's pre-check inputs per line (`precheckBlocks`): `w` its weight is pending
 * (line_total_minor NULL), `v` an open 04 void request touches it (its line or one of its touched ids, as the bill view's
 * pendingVoids). Read inside the line subquery, so no statement is added.
 */
const PRECHECK_FLAGS = `CASE WHEN l.line_total_minor IS NULL THEN 1 ELSE 0 END AS w,
         EXISTS (SELECT 1 FROM alerts va WHERE va.kind = '${VOID_KIND}' AND va.state = 'open' AND va.subject_stream_type = 'order'
                   AND va.subject_stream_id = l.order_id
                   AND (json_extract(va.values_json, '$.order_item_id') = l.order_item_id
                        OR EXISTS (SELECT 1 FROM json_each(va.values_json, '$.touched_ids') t WHERE t.value = l.order_item_id))) AS v`;

/**
 * ⚠️ 05 v1.0.35 §6.2, §6.2a (run 3 R3-B-1): the columns of bill `b`'s split plan — the number of its split rows, its
 * closed splits' Σ rounding (⚠️ v1.0.36 §3.8, QA BUG-1: the open remainder is rounded with it) and its
 * OPEN splits in split order, each with its plan, item-plan rows and live payments (class, direction, amount, tendered),
 * each collection aggregated in its own subquery (no join multiplies lines by payments). Read by `openPart`.
 * ⚠️ 05 v1.0.41 DB-25: + the bill's returned units (`returned_json`), which stay out of a reopened bill's open part.
 */
export const OPEN_SPLIT_COLUMNS = `(SELECT COUNT(*) FROM bill_splits s WHERE s.bill_id = b.bill_id) AS split_count,
  COALESCE((SELECT SUM(i.rounding_minor) FROM bill_splits bs JOIN invoices i ON i.invoice_id = bs.invoice_id
            WHERE bs.bill_id = b.bill_id AND bs.state = 'closed'), 0) AS closed_rounding,
  (SELECT json_group_array(json_object('subtotal_minor', i.subtotal_minor, 'discount_minor', i.discount_minor,
            'service_charge_minor', i.service_charge_minor, 'tax_minor', i.tax_minor,
            'split_no', bs.split_no, 'rounding_minor', i.rounding_minor,
            'sc_tax_minor', COALESCE((SELECT SUM(json_extract(t.value, '$.tax_minor')) FROM json_each(i.doc_json, '$.service_charge.taxes') t), 0)))
     FROM bill_splits bs JOIN invoices i ON i.invoice_id = bs.invoice_id
    WHERE bs.bill_id = b.bill_id AND bs.state = 'closed') AS closed_sc,
  CASE WHEN b.reopen_count = 0 THEN 0 ELSE ${RETURN_CARRY_SQL('b.bill_id')} END AS return_carry,
  (SELECT json_group_array(json_object('split_no', s.split_no, 'plan_json', s.plan_json,
            'plan_lines_json', json((SELECT json_group_array(json_object('order_item_id', pl.order_item_id, 'units', pl.units))
                                  FROM (SELECT order_item_id, units FROM bill_split_lines
                                        WHERE bill_id = s.bill_id AND split_no = s.split_no ORDER BY order_item_id) pl)),
            'payments', json((SELECT json_group_array(json_object('m', p.mode_id, 'c', p.payment_class, 'd', p.direction, 'a', p.amount_minor, 't', p.tendered_minor, 'r', p.tax_rate_bp))
                                FROM bill_payments p WHERE p.bill_id = s.bill_id AND p.split_no = s.split_no AND p.removed_at IS NULL))))
     FROM (SELECT * FROM bill_splits WHERE bill_id = b.bill_id AND state = 'open' ORDER BY split_no) s) AS open_splits,
  ${RETURNED_JSON('b.bill_id')} AS returned_json`;

/** 02q X-9: the payment mode the guests at the table chose with "Bill please" (the visit's index by seating). */
const ASKED_MODE = (seating: string) => `(SELECT v.bill_mode_id FROM qr_visits v WHERE v.seating_id = ${seating} AND v.state = 'SEATED')`;

// 1: one row always (the business date of billing_day), then one per open seating with its unbilled orders' sums.
const SEATINGS = `
WITH so AS (
  SELECT so.seating_id, o.order_id FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
  WHERE o.cancelled_at IS NULL AND o.billed_at IS NULL AND ${NOT_IN_CORRECTIONS})
SELECT (SELECT business_date FROM billing_day WHERE k = 1) AS billing_date, (SELECT COALESCE(MAX(seq), 0) FROM events) AS as_of_seq,
       (SELECT json_group_array(json_object('pos_id', c.pos_id, 'name', c.name)) FROM fiscal_credentials c) AS fiscal_credentials,
       s.seating_id, s.primary_table_id, s.holder_staff_id, s.bill_requested_at, ${ASKED_MODE('s.seating_id')} AS asked_mode_id,
       -- ⚠️ 05 v1.0.60 QA7-26 (R7-26): the table's CURRENT bill is open since the seating opened, or — once a bill of
       -- the seating was paid — since the first order of the new bill (never the paid bill's age)
       COALESCE(CASE WHEN EXISTS (SELECT 1 FROM seating_orders y JOIN orders yo ON yo.order_id = y.order_id
                                  WHERE y.seating_id = s.seating_id AND yo.billed_at IS NOT NULL)
                     THEN (SELECT MIN(o.placed_at) FROM so x JOIN orders o ON o.order_id = x.order_id WHERE x.seating_id = s.seating_id) END,
                s.opened_at) AS opened_at,
       ${SEATING_TABLES_JSON('s.seating_id')} AS table_ids,
       (SELECT COUNT(*) FROM so x WHERE x.seating_id = s.seating_id) AS order_count,
       -- ⚠️ 05 v1.0.64 D2: when the seating's newest live line was added (its open, unbilled orders; +0 statements)
       (SELECT MAX(${ON_BILL_SINCE('lo', 'l.added_at')}) FROM so x JOIN orders lo ON lo.order_id = x.order_id JOIN order_lines l ON l.order_id = x.order_id
         WHERE x.seating_id = s.seating_id AND l.units - l.removed_units - l.voided_units > 0) AS last_added_at,
       ${PRICING_HASH_SQL('NULL', 's.seating_id', 'NULL')} AS pricing_hash,
       ${lineRows(`so x JOIN orders o ON o.order_id = x.order_id JOIN order_lines l ON l.order_id = o.order_id WHERE x.seating_id = s.seating_id`, true)} AS sums
FROM (SELECT 1) one LEFT JOIN seatings s ON s.state <> 'CLOSED'`;

// 2: unbilled, uncancelled takeaway / parking orders by bill_key (02b row Q-6), root order first.
const KEYS = `
WITH ko AS (
  SELECT o.* FROM orders o
  WHERE o.order_type <> 'dine_in' AND o.bill_key IS NOT NULL AND o.cancelled_at IS NULL AND o.billed_at IS NULL AND ${NOT_IN_CORRECTIONS})
SELECT k.bill_key,
  (SELECT json_object('order_id', r.order_id, 'order_type', r.order_type, 'token', r.token, 'car_number', r.car_number,
          'car_type', r.car_type, 'business_date', r.business_date, 'carried', ${carriedSql('r')}, 'placed_at', r.placed_at,
          'customer_name', r.customer_name, 'phone', r.phone)
     FROM ko r WHERE r.bill_key = k.bill_key ORDER BY r.placed_at, r.order_id LIMIT 1) AS root,
  (SELECT json_group_array(DISTINCT r.placed_by) FROM ko r WHERE r.bill_key = k.bill_key) AS placed_by,
  (SELECT CASE WHEN COUNT(*) = COUNT(pb.order_id) THEN MAX(pb.bag_ready_since) END
     FROM ko r LEFT JOIN pass_bag_ready pb ON pb.order_id = r.order_id WHERE r.bill_key = k.bill_key) AS ready_at,
  -- ⚠️ 05 v1.0.81 QA21-3: the key's approved unpaid hand-over (the food left; the money is owed)
  (SELECT MAX(r.unpaid_handover_approved_at) FROM ko r WHERE r.bill_key = k.bill_key) AS handover_at,
  -- ⚠️ 12 v1.6 (QA, owner D-9 2026-12-21; ruling R-4): where a delivery's money is taken now (0 extra statements)
  (SELECT CASE WHEN dk.pay_plan = 'cod' AND dk.state IN ('waiting', 'out') THEN 'door' ELSE 'desk' END
     FROM delivery_keys dk WHERE dk.bill_key = k.bill_key) AS delivery_pay,
  ${lineRows(`ko o JOIN order_lines l ON l.order_id = o.order_id WHERE o.bill_key = k.bill_key`, true)} AS sums,
  ${PRICING_HASH_SQL('NULL', 'NULL', 'k.bill_key')} AS pricing_hash
FROM (SELECT DISTINCT bill_key FROM ko) k`;

// 3: the non-closed, non-absorbed bills with their seating, payment sums, closed shares and open requests; a
// corrections reopen's own orders (its bill_orders) with their sums.
const BILLS = `
SELECT b.bill_id, b.scope, b.seating_id, b.table_key, b.order_type, b.state, b.opened_at, b.check_printed_at, ${CHECK_PRINTED_AT('b')} AS check_acked_at, ${CHECK_PRINTED_AS_OF('b')} AS check_as_of, ${CHECK_OLD_AMOUNT('b', 'b.seating_id')} AS check_old, b.sc_bp, b.reopen_count,
       b.sc_removed, b.discount_json, b.reopen_mode, b.prices_include_tax, b.rounding_json,
       ${PRICING_HASH_SQL('b.bill_id', 'b.seating_id', 'b.table_key')} AS pricing_hash,
       s.primary_table_id, s.holder_staff_id, s.bill_requested_at, ${ASKED_MODE('b.seating_id')} AS asked_mode_id, ${SEATING_TABLES_JSON('b.seating_id')} AS table_ids,
       COALESCE((SELECT SUM(CASE p.direction WHEN 'in' THEN p.amount_minor ELSE -p.amount_minor END) FROM bill_payments p
                 WHERE p.bill_id = b.bill_id AND p.removed_at IS NULL), 0) AS paid_minor,
       COALESCE((SELECT SUM(i.discount_minor) FROM bill_splits bs JOIN invoices i ON i.invoice_id = bs.invoice_id
                 WHERE bs.bill_id = b.bill_id AND bs.state = 'closed'), 0) AS closed_discount,
       (SELECT json_group_array(json_object('id', c.order_item_id, 'units', c.units, 'share', c.share_minor, 's', c.split_no))
          FROM closed_split_units c WHERE c.bill_id = b.bill_id) AS closed,
       (SELECT json_group_array(d.order_item_id) FROM bill_discount_lines d WHERE d.bill_id = b.bill_id) AS discount_line_ids,
       b.split_mode, ${OPEN_SPLIT_COLUMNS},
       CASE WHEN b.reopen_mode = 'corrections' THEN ${lineRows(
         `orders o JOIN order_lines l ON l.order_id = o.order_id
            WHERE o.cancelled_at IS NULL AND o.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id)`,
         true,
       )} END AS own_sums,
       CASE WHEN b.reopen_mode = 'corrections' THEN (
         SELECT json_object('order_id', r.order_id, 'order_type', r.order_type, 'token', r.token, 'car_number', r.car_number,
                'car_type', r.car_type, 'business_date', r.business_date, 'carried', ${carriedSql('r')}, 'placed_at', r.placed_at,
                'customer_name', r.customer_name, 'phone', r.phone, 'placed_by',
                (SELECT json_group_array(DISTINCT q.placed_by) FROM orders q WHERE q.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id)))
         FROM orders r WHERE r.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id) ORDER BY r.placed_at, r.order_id LIMIT 1) END AS own_root,
       -- ⚠️ 05 v1.0.93 D7F-5: a key bill's root order, cancelled or not — its identifier when no live order is left
       CASE WHEN b.table_key IS NOT NULL THEN (
         SELECT json_object('order_id', r.order_id, 'order_type', r.order_type, 'token', r.token, 'car_number', r.car_number,
                'car_type', r.car_type, 'business_date', r.business_date, 'carried', ${carriedSql('r')}, 'placed_at', r.placed_at,
                'customer_name', r.customer_name, 'phone', r.phone)
         FROM orders r WHERE r.bill_key = b.table_key ORDER BY r.placed_at, r.order_id LIMIT 1) END AS key_root,
       EXISTS (SELECT 1 FROM alerts a WHERE a.state = 'open' AND a.subject_stream_type = 'bill' AND a.subject_stream_id = b.bill_id
                 AND a.kind IN (SELECT value FROM json_each(@kinds))) AS has_open_request,
       ${BILL_HOLD_JSON('b.bill_id')} AS hold_json
FROM bills b LEFT JOIN seatings s ON s.seating_id = b.seating_id
WHERE b.state <> 'closed' AND b.absorbed_into IS NULL`;

/** One line row of `lineRows`. */
export interface Sum {
  id: string;
  k: ComputeLine['line_kind'];
  p: string | null;
  b: number;
  u: number;
  up: number | null;
  /** ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-1 (a)): the line's item (the delivery charge line is not discountable) */
  i?: string | null;
  /** ⚠️ 05 v1.0.41 DB-13 (PRECHECK_FLAGS): weight pending, pending void; open-bills only */
  w?: number;
  v?: number;
}
interface Root {
  order_id: string;
  order_type: BillOrderType;
  token: number | null;
  car_number: string | null;
  car_type: string | null;
  business_date: string;
  /** ⚠️ 05 v1.0.114 TR-1: 1 = carried over a close onto the same date (`carriedSql`) */
  carried?: number;
  placed_at: number;
  /** ⚠️ 05 v1.0.41 DB-11: the root order's contact; hub memory only — a desk reader gets the phone's last 4 */
  customer_name?: string | null;
  phone?: string | null;
  placed_by?: string[];
}
interface SeatingRow {
  /** ⚠️ 05 v1.0.57 P1 (R6-1): the config snapshot it is priced by (null = the config now) */
  pricing_hash: string | null;
  billing_date: string | null;
  as_of_seq: number;
  fiscal_credentials: string;
  seating_id: string | null;
  primary_table_id: string;
  holder_staff_id: string;
  /** ⚠️ 05 v1.0.60 QA7-26: the current bill's start (the seating's opened_at, or the new bill's first order) */
  opened_at: number;
  bill_requested_at: number | null;
  asked_mode_id: string | null;
  /** ⚠️ 05 v1.0.44 DB-40: SEATING_TABLES_JSON */
  table_ids: string | null;
  order_count: number;
  /** ⚠️ 05 v1.0.64 D2: MAX(added_at) of the seating's live lines (open, unbilled orders); null with none */
  last_added_at: number | null;
  sums: string;
}
interface KeyRow {
  /** ⚠️ 05 v1.0.57 P1 (R6-1): the config snapshot it is priced by (null = the config now) */
  pricing_hash: string | null;
  bill_key: string;
  root: string;
  placed_by: string;
  ready_at: number | null;
  /** ⚠️ 05 v1.0.81 QA21-3 */
  handover_at: number | null;
  /** ⚠️ 12 v1.6 (owner D-9): null = not a delivery key */
  delivery_pay: 'desk' | 'door' | null;
  sums: string;
}
interface BillRow {
  /** ⚠️ 05 v1.0.57 P1 (R6-1): the config snapshot it is priced by (null = the config now) */
  pricing_hash: string | null;
  bill_id: string;
  scope: 'seating' | 'key';
  seating_id: string | null;
  table_key: string | null;
  order_type: BillOrderType;
  state: 'open' | 'partly_paid';
  opened_at: number;
  /** the check bill TAP (CheckBillPrinted): a key bill's "asked" time only */
  check_printed_at: number | null;
  /** ⚠️ 05 v1.0.65 QA10-1: the printer's ack of its check bill (check-printed.ts) — "Check bill printed" */
  check_acked_at: number | null;
  /** ⚠️ 05 v1.0.68 QA11-9: when the printed check bill's paper was made (the tap of the acked job) */
  check_as_of: number | null;
  /** ⚠️ 05 v1.0.68 QA11-9: "Old amount — print again" (check-printed.ts), 0 / 1 */
  check_old: number;
  sc_bp: number;
  sc_removed: number;
  discount_json: string | null;
  reopen_mode: 'full' | 'corrections' | null;
  /** ⚠️ 05 v1.0.48 QB-6 */
  reopen_count: number;
  prices_include_tax: number;
  rounding_json: string;
  primary_table_id: string | null;
  holder_staff_id: string | null;
  bill_requested_at: number | null;
  asked_mode_id: string | null;
  /** ⚠️ 05 v1.0.44 DB-40: SEATING_TABLES_JSON */
  table_ids: string | null;
  paid_minor: number;
  closed_discount: number;
  closed: string;
  discount_line_ids: string;
  split_mode: 'items' | 'amount' | 'equal' | null;
  split_count: number;
  closed_rounding: number;
  return_carry: number; // ⚠️ 05 v1.0.56 L5
  open_splits: string;
  returned_json: string; // ⚠️ 05 v1.0.41 DB-25
  own_sums: string | null;
  own_root: string | null;
  /** ⚠️ 05 v1.0.93 D7F-5 */
  key_root: string | null;
  has_open_request: number;
  /** ⚠️ 05 v1.0.50 S2: BILL_HOLD_JSON of the bill (the bill view's own read) */
  hold_json: string | null;
}

export interface OpenBillRow {
  bill_id: string | null;
  seating_id: string | null;
  order_id: string | null;
  identifier: string;
  order_type: BillOrderType;
  state: 'projected' | 'open' | 'partly_paid';
  total_default_minor: number;
  paid_minor: number;
  /** ⚠️ 05 v1.0.35 §6.2 (run 3 R3-B-1, D3): Σ the open splits' balance_minor; closed splits add 0 */
  due_minor: number;
  /** ⚠️ 05 v1.0.36 §6.2 (QA BUG-16): Σ the open splits' as-paid totals, as the bill page shows them */
  open_total_minor: number;
  /** ⚠️ 05 v1.0.36 §6.2 (QA BUG-16): Σ the open splits' net live payments; open_total − open_paid = due */
  open_paid_minor: number;
  check_printed_at: number | null;
  opened_at: number;
  open_minutes: number;
  flagged: boolean;
  partly_paid: boolean;
  has_open_request: boolean;
  /** ⚠️ 05 v1.0.41 DB-11 (G-33, R2-5): the takeaway / parking key's phone, last 4 digits only; dine-in null */
  phone_last4: string | null;
  /** ⚠️ 05 v1.0.65 QA10-12 (R10-12; additive): the key bill's typed customer name, full (dine-in null) */
  customer_name: string | null;
  /**
   * ⚠️ 05 v1.0.41 DB-13: when the bill was asked for — dine-in the seating's bill_requested_at (02a BR-1), else the
   * check bill; takeaway / parking the check bill, else the key's ready time when every order of it is ready; else null
   */
  asked_at: number | null;
  /** 02q X-9 (additive, R29): how the guests want to pay, chosen on their phone while the bill is asked for; absent otherwise */
  asked_mode?: string;
  /** ⚠️ 05 v1.0.41 DB-13: the pre-check — the bill view's pre-check blocks (`precheckBlocks`) + `deskReadiness` */
  block_reasons: string[];
  /** ⚠️ 05 v1.0.50 S2 (5): the device taking payment for this bill (live), as the bill view gives it; null for none */
  hold: BillHoldView | null;
  /** ⚠️ 05 v1.0.65 QA10-6 (R10-6; additive, R29): opened before the open business day began (an earlier day's unpaid
   *  bill, carried): the desk lists it in its own "From yesterday" group */
  from_earlier_day: boolean;
  /** ⚠️ 05 v1.0.72 QA14-21 (additive, R29): a carried bill from an earlier day of the SAME date — that day's report
   *  ("DR-0001"), so the desk never says "From yesterday" on the same date; absent otherwise */
  from_dr?: string;
  /**
   * ⚠️ 05 v1.0.64 D2: "+ new items" — a dine-in seating that asked (bill_requested_at) holds a live line added after
   * max(the ask, the bill's own check bill); false for every other row
   */
  new_items: boolean;
  /** ⚠️ 05 v1.0.68 QA11-9 (R11-9, additive): the printed check bill shows an old amount — "Old amount — print again"
   *  (check-printed.ts CHECK_OLD_AMOUNT); false with no printed check bill */
  check_old: boolean;
  /** ⚠️ 05 v1.0.81 QA21-3 (additive, R29): handed over unpaid with a manager's approval — the food left and the money
   *  is owed: asked (`asked_at` = the approval, when no bag is ready) and listed first; absent otherwise */
  unpaid_handover?: true;
  /** ⚠️ 05 v1.0.91 QA26-11 (additive, R29): a takeaway / parking row whose every live line is at a counter station in
   *  the engine — its food is ready now (THE rule of its slip, receipt and the Pass: `counterOnlyLines`); absent otherwise */
  ready_now?: true;
  /** ⚠️ 12 v1.6 (QA, owner D-9 2026-12-21; R-4): a delivery's money — 'desk' (pay first, or the rider is back) or 'door' (cash at the door, with the kitchen or the rider); absent = not a delivery */
  delivery_pay?: 'desk' | 'door';
}

/** ⚠️ 05 v1.0.41 DB-11: what a desk search matches on besides the row; hub memory only (the full phone never leaves). */
export interface OpenBillContact {
  table_id: string | null;
  token: number | null;
  car_number: string | null;
  customer_name: string | null;
  phone: string | null;
  holder_staff_id: string | null;
  placed_by: string[];
}

interface Candidate {
  /** ⚠️ 05 v1.0.57 P1 (R6-1): the config snapshot it is priced by (null = the config now) */
  pricing_hash: string | null;
  row: Omit<OpenBillRow, 'identifier' | 'total_default_minor' | 'due_minor' | 'open_total_minor' | 'open_paid_minor' | 'open_minutes' | 'flagged' | 'phone_last4' | 'customer_name' | 'asked_at' | 'block_reasons' | 'hold' | 'from_earlier_day' | 'new_items'>;
  asked: number | null;
  /** ⚠️ 05 v1.0.81 QA21-3: the approved unpaid hand-over time (null: none) */
  handover?: number | null;
  /** ⚠️ 12 v1.6 (owner D-9) */
  delivery_pay?: 'desk' | 'door' | null;
  /** ⚠️ 05 v1.0.64 D2 */
  new_items: boolean;
  sums: Sum[];
  closed: Array<{ id: string; units: number; share: number; s?: number }>;
  /** dine-in: the seating for scope and the identifier; key: who placed its orders, its root */
  seating: { primary_table_id: string; holder_staff_id: string; table_ids: string[] } | null;
  root: Root | null;
  placed_by: string[];
  bill: BillRow | null;
}

export interface OpenBillsCtx {
  db: Database.Database;
  config: BranchConfig;
  /** ⚠️ 05 v1.0.40 DG-12 (B10): `null` = the whole branch, no caller (the X report's open bills, §6.26) */
  directory: StaffDirectory | null;
  staffId: string | null;
  openDay: string | null;
  /** ⚠️ 05 v1.0.65 QA10-6: when the open business day began (null / absent = no "earlier day" mark) */
  dayOpenedAt?: number | null;
  now: number;
  floorId: string | undefined;
  /** ⚠️ 05 v1.0.41 DB-13: the reading device, for its fiscal pos_id (`fiscal_not_ready`); null = the default pos_id */
  deviceId?: string | null;
  /** ⚠️ 05 v1.0.91 QA26-11: the engine state (memory) for a row's `ready_now`; absent = never ready_now */
  engine?: Pick<EngineState, 'lines'>;
}

/**
 * ⚠️ 05 v1.0.64 D2: a seating that asked holds a live line added after max(the ask, the bill's own check bill) — a
 * round sent after the ask shows as new until a check bill prints it (or the bill closes). ⚠️ 05 v1.0.65 QA10-1: "the
 * bill's own check bill" is its PRINTED one (the printer's ack, `check_acked_at`), never the tap.
 */
function newItems(askedAt: number | null, checkPrintedAt: number | null, lastAddedAt: number | null): boolean {
  if (askedAt === null || lastAddedAt === null) return false;
  return lastAddedAt > Math.max(askedAt, checkPrintedAt ?? 0);
}

/** §6.2: the open-bills list, 3 statements. */
export function openBills(c: OpenBillsCtx): { bills: OpenBillRow[]; as_of_seq: number } {
  const r = openBillsDetail(c);
  return { bills: r.bills.map((b) => b.row), as_of_seq: r.as_of_seq };
}

/**
 * ⚠️ 05 v1.0.41 DB-11: §6.2's one list (DG-12) with each row's search contact, for open-bills' and bills-today's `q`.
 * The same 3 statements.
 */
export function openBillsDetail(c: OpenBillsCtx): { bills: Array<{ row: OpenBillRow; contact: OpenBillContact }>; as_of_seq: number } {
  const { db, config } = c;
  const staffId = c.staffId;
  const directory = c.directory;
  const scope = deskScope(directory, staffId);

  const seatingRows = db.prepare(SEATINGS).all() as SeatingRow[]; // 1
  const keyRows = db.prepare(KEYS).all() as KeyRow[]; // 2
  const billRows = db.prepare(BILLS).all({ kinds: JSON.stringify(BILL_REQUEST_KINDS) }) as BillRow[]; // 3
  const business_date = c.openDay ?? seatingRows[0]?.billing_date ?? null;

  const seatings = new Map(seatingRows.filter((s) => s.seating_id !== null).map((s) => [s.seating_id as string, s]));
  const keys = new Map(keyRows.map((k) => [k.bill_key, k]));
  const out: Candidate[] = [];
  // 02q X-9: only while the bill is asked for (the staff may have taken the ask back, or it is paid)
  const askedMode = (r: { bill_requested_at: number | null; asked_mode_id: string | null }): { asked_mode?: string } => {
    if (r.bill_requested_at === null || r.asked_mode_id === null) return {};
    const name = hubBilling(config).settings.payment_modes.find((m) => m.mode_id === r.asked_mode_id)?.name;
    return name === undefined ? {} : { asked_mode: name };
  };
  const usedSeatings = new Set<string>();
  const usedKeys = new Set<string>();
  for (const b of billRows) {
    const corrections = b.reopen_mode === 'corrections';
    const ownRoot = b.own_root === null ? null : (JSON.parse(b.own_root) as Root);
    let s: Sum[] = [];
    let new_items = false;
    let root: Root | null = null;
    let placed_by: string[] = [];
    // ⚠️ 05 v1.0.38 §6.2 QB-1 (BUG-23): a bill row is open since the earliest of its own opened_at and what its projected
    // row showed (the seating's opened_at, the key's root placed_at) — a check bill that makes the row keeps the clock
    let since = b.opened_at;
    // ⚠️ 05 v1.0.41 DB-13: asked-at — dine-in the seating's request, else the check bill; a key the check bill, else ready
    let asked = b.scope === 'seating' ? (b.bill_requested_at ?? b.check_printed_at) : b.check_printed_at;
    let handover: number | null = null; // ⚠️ 05 v1.0.81 QA21-3
    let delivery_pay: 'desk' | 'door' | null = null; // ⚠️ 12 v1.6 (owner D-9)
    // ⚠️ 05 v1.0.48 QB-6 (R2-14): a reopened bill (a corrections reopen; ⚠️ 05 v1.0.50 S5: never a "Not received") was asked for and paid once —
    // it keeps its asked state (Waiting to pay, counted in To pay), from when the bill opened, when nothing newer says so
    if (b.reopen_count > 0) asked ??= b.opened_at;
    if (corrections) {
      s = JSON.parse(b.own_sums ?? '[]') as Sum[];
      root = ownRoot;
      placed_by = ownRoot?.placed_by ?? [];
    } else if (b.scope === 'seating' && b.seating_id !== null) {
      const row = seatings.get(b.seating_id);
      if (row !== undefined) {
        s = JSON.parse(row.sums) as Sum[];
        usedSeatings.add(b.seating_id);
        since = Math.min(since, row.opened_at);
        // ⚠️ 05 v1.0.65 QA10-1 (with 05 v1.0.64 D2): "until a check bill prints it" = the printer's ack (check-printed.ts),
        // never the tap — a check bill that did not print leaves the new round "+ new items"
        // ⚠️ 05 v1.0.68 QA11-9 (R11-9): a check bill printed LATE prints the bill as it was at its tap — the round added
        // after the tap stays new (the paper's own time, CHECK_PRINTED_AS_OF; never the ack time)
        new_items = newItems(row.bill_requested_at, b.check_as_of, row.last_added_at);
      }
    } else if (b.table_key !== null) {
      const row = keys.get(b.table_key);
      if (row !== undefined) {
        s = JSON.parse(row.sums) as Sum[];
        root = JSON.parse(row.root) as Root;
        placed_by = JSON.parse(row.placed_by) as string[];
        usedKeys.add(b.table_key);
        if (root !== null) since = Math.min(since, root.placed_at);
        asked ??= row.ready_at ?? row.handover_at; // ⚠️ 05 v1.0.81 QA21-3
        handover = row.handover_at;
        delivery_pay = row.delivery_pay;
      }
    }
    // ⚠️ 05 v1.0.93 D7F-5: no live order left on a key bill (every order cancelled) → the key's root names it, never ''
    if (root === null && b.key_root !== null) root = JSON.parse(b.key_root) as Root;
    out.push({
      row: {
        bill_id: b.bill_id,
        seating_id: b.seating_id,
        order_id: b.scope === 'key' ? (root?.order_id ?? null) : null,
        order_type: b.order_type,
        state: b.state,
        paid_minor: b.paid_minor,
        // ⚠️ 05 v1.0.65 QA10-1 (R10-1; H6-9 removed): "Check bill printed" only from the printer's ack (check-printed.ts)
        check_printed_at: b.check_acked_at,
        check_old: b.check_acked_at !== null && b.check_old === 1,
        opened_at: since,
        partly_paid: b.state === 'partly_paid',
        has_open_request: b.has_open_request === 1,
        ...askedMode(b),
      },
      asked,
      handover,
      delivery_pay,
      new_items,
      sums: s,
      closed: JSON.parse(b.closed) as Candidate['closed'],
      seating: b.primary_table_id === null ? null : { primary_table_id: b.primary_table_id, holder_staff_id: b.holder_staff_id as string, table_ids: seatingTableIds(b.table_ids, b.primary_table_id) },
      root,
      placed_by,
      bill: b,
      pricing_hash: b.pricing_hash,
    });
  }
  for (const [seating_id, s] of seatings) {
    if (usedSeatings.has(seating_id) || s.order_count === 0) continue;
    out.push({
      row: { bill_id: null, seating_id, order_id: null, order_type: 'dine_in', state: 'projected', paid_minor: 0, check_printed_at: null, check_old: false, opened_at: s.opened_at, partly_paid: false, has_open_request: false, ...askedMode(s) },
      asked: s.bill_requested_at,
      new_items: newItems(s.bill_requested_at, null, s.last_added_at),
      sums: JSON.parse(s.sums) as Sum[],
      closed: [],
      seating: { primary_table_id: s.primary_table_id, holder_staff_id: s.holder_staff_id, table_ids: seatingTableIds(s.table_ids, s.primary_table_id) },
      root: null,
      placed_by: [],
      bill: null,
      pricing_hash: s.pricing_hash,
    });
  }
  for (const [bill_key, k] of keys) {
    if (usedKeys.has(bill_key)) continue;
    const root = JSON.parse(k.root) as Root;
    out.push({
      row: { bill_id: null, seating_id: null, order_id: root.order_id, order_type: root.order_type, state: 'projected', paid_minor: 0, check_printed_at: null, check_old: false, opened_at: root.placed_at, partly_paid: false, has_open_request: false },
      asked: k.ready_at ?? k.handover_at, // ⚠️ 05 v1.0.81 QA21-3: handed over unpaid = asked
      handover: k.handover_at,
      delivery_pay: k.delivery_pay,
      new_items: false,
      sums: JSON.parse(k.sums) as Sum[],
      closed: [],
      seating: null,
      root,
      placed_by: JSON.parse(k.placed_by) as string[],
      bill: null,
      pricing_hash: k.pricing_hash,
    });
  }

  const floorOf = new Map(config.floors.flatMap((f) => f.tables.map((t) => [t.table_id, f.floor_id] as const)));
  const nameOf = new Map(config.floors.flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const myFloors = staffId === null || directory === null ? [] : directory.floorsOf(staffId);
  const visible = out.filter((x) => {
    if (c.floorId !== undefined && (x.row.order_type !== 'dine_in' || x.seating === null || floorOf.get(x.seating.primary_table_id) !== c.floorId)) return false;
    return deskVisible({ scope, staffId, myFloors, floorOf }, { order_type: x.row.order_type, seating: x.seating, placed_by: x.placed_by });
  });

  if (visible.length > 0 && business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const at = business_date === null ? null : billingAt(config, business_date);
  const credentials = JSON.parse(seatingRows[0]?.fiscal_credentials ?? '[]') as Array<{ pos_id: string; name: string }>;
  // ⚠️ 05 v1.0.57 P1 (R6-1): each bill priced as it was opened — its snapshots read once (≤ 1 statement, cached after)
  const pricings = pricingOf(db, visible.map((x) => x.pricing_hash));
  const rows = visible.map((x) => {
    const billing = pricedBilling(at!.billing, x.pricing_hash === null ? null : (pricings.get(x.pricing_hash) ?? null));
    const { rules } = at!;
    const { total_default_minor, due_minor, open_total_minor, open_paid_minor, compute } = openPart(billing, rules, business_date!, { order_type: x.row.order_type, sums: x.sums, closed: x.closed, bill: x.bill });
    const open_minutes = Math.max(0, Math.floor((c.now - x.row.opened_at) / 60_000));
    // ⚠️ 05 v1.0.41 DB-13: the pre-check, by the bill view's own rule function, at read (no stored copy)
    const blocks = precheckBlocks({ voidIds: x.sums.filter((l) => l.v === 1).map((l) => l.id), weightIds: new Set(x.sums.filter((l) => l.w === 1).map((l) => l.id)), result: compute });
    const block_reasons = [...new Set(blocks.map((b) => b.reason as string)), ...deskReadiness(billing, { order_type: x.row.order_type, device_id: c.deviceId ?? null, now: c.now, credentials })];
    const phone = x.root?.phone ?? null;
    const row: OpenBillRow = {
      ...x.row,
      identifier: identifierOf(x, nameOf, c.openDay),
      total_default_minor,
      due_minor,
      open_total_minor,
      open_paid_minor,
      open_minutes,
      flagged: open_minutes > billing.settings.open_bill_flag_minutes,
      phone_last4: phoneLast4(phone),
      // ⚠️ 05 v1.0.65 QA10-12 (R10-12): the typed customer name, in full, on the staff screens' row (slips: first name only)
      customer_name: x.root?.customer_name ?? null,
      asked_at: x.asked,
      block_reasons,
      // ⚠️ 05 v1.0.50 S2: the hold read in BILLS (0 statements); a name needs the directory (the X report has none)
      hold: holdView(parseHold(x.bill?.hold_json ?? null), c.now, directory ?? { get: () => undefined }),
      from_earlier_day: c.dayOpenedAt != null && x.row.opened_at < c.dayOpenedAt,
      new_items: x.new_items,
      ...(x.handover != null ? { unpaid_handover: true as const } : {}), // ⚠️ 05 v1.0.81 QA21-3
      // ⚠️ 12 v1.6 (QA, owner D-9; R-4): 'door' = cash at the door, still with the kitchen or the rider (no desk money now)
      ...(x.delivery_pay != null ? { delivery_pay: x.delivery_pay } : {}),
      // ⚠️ 05 v1.0.91 QA26-11: a counter-only token is ready now (0 statements: engine memory)
      ...(x.row.order_type !== 'dine_in' && c.engine !== undefined && counterOnlyLines(c.engine, config, x.sums.map((l) => l.id)) ? { ready_now: true as const } : {}),
    };
    const contact: OpenBillContact = {
      table_id: x.seating?.primary_table_id ?? null,
      token: x.root?.token ?? null,
      car_number: x.root?.car_number ?? null,
      customer_name: x.root?.customer_name ?? null,
      phone,
      holder_staff_id: x.seating?.holder_staff_id ?? null,
      placed_by: x.placed_by,
    };
    return { row, contact };
  });
  // ⚠️ 05 v1.0.41 DB-13 (replaces "newest check bill first"): rows asked for first, oldest asked first; then the others
  // by opened_at, oldest first
  // ⚠️ 05 v1.0.81 QA21-3: an approved unpaid hand-over first (the customer has the food and owes the money)
  rows.sort(({ row: a }, { row: b }) => {
    if ((a.unpaid_handover === true) !== (b.unpaid_handover === true)) return a.unpaid_handover === true ? -1 : 1;
    if (a.asked_at !== b.asked_at) {
      if (a.asked_at === null) return 1;
      if (b.asked_at === null) return -1;
      return a.asked_at - b.asked_at;
    }
    return a.opened_at - b.opened_at;
  });
  return { bills: rows, as_of_seq: seatingRows[0]?.as_of_seq ?? 0 };
}


/** ⚠️ 05 v1.0.41 DB-11 (R2-5): a stored phone → its last 4 national digits (the only part a desk reader gets). */
export function phoneLast4(phone: string | null): string | null {
  if (phone === null) return null;
  const national = phoneNationalDigits(phone);
  return national.length < 4 ? null : national.slice(-4);
}

/** §6.2: the caller's `take-payment` scope; `directory: null` = the whole branch (the X report, DG-12). */
export function deskScope(directory: StaffDirectory | null, staffId: string | null): Scope {
  const grant = directory === null ? { grant: 'allowed' as const, scope: 'branch' as const } : staffId === null ? { grant: 'not_granted' as const } : directory.resolve(staffId, 'take-payment');
  if (grant.grant !== 'allowed' && grant.grant !== 'requires_approval') throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: grant.grant });
  return grant.scope;
}

/** §6.2 scope (C8): a dine-in bill by its seating's holder / floor; a key bill by who placed its orders. */
export function deskVisible(
  s: { scope: Scope; staffId: string | null; myFloors: readonly string[]; floorOf: ReadonlyMap<string, string> },
  x: { order_type: BillOrderType; seating: { primary_table_id: string; holder_staff_id: string } | null; placed_by: readonly string[] },
): boolean {
  if (s.scope === 'branch') return true;
  if (x.order_type !== 'dine_in') return x.placed_by.includes(s.staffId as string);
  if (x.seating === null) return false;
  if (s.scope === 'own_tables') return coversOwnTable(x.seating.holder_staff_id, s.staffId ?? ''); // 02q H-3: and nobody's
  if (s.scope === 'my_floors') return s.myFloors.includes(s.floorOf.get(x.seating.primary_table_id) ?? '');
  return false;
}

/**
 * ⚠️ 05 v1.0.41 DB-13: the branch-level part of the desk pre-check. `mode_tax_not_set`: no active cash mode carries a
 * tax rate (DB-2 `tax_rate_bp`); `fiscal_not_ready`: the bill's order type is fiscalized (after the switch, adapter ≠
 * none) and the reading device's pos_id (else the default) lacks one of the adapter's credential names. In memory.
 */
export function deskReadiness(
  billing: HubBilling,
  o: { order_type: BillOrderType; device_id: string | null; now: number; credentials: ReadonlyArray<{ pos_id: string; name: string }> },
): Array<'mode_tax_not_set' | 'fiscal_not_ready'> {
  const out: Array<'mode_tax_not_set' | 'fiscal_not_ready'> = [];
  const rated = (m: (typeof billing.settings.payment_modes)[number]) => typeof (m as { tax_rate_bp?: unknown }).tax_rate_bp === 'number';
  if (!billing.settings.payment_modes.some((m) => m.is_active && m.payment_class === 'cash' && rated(m))) out.push('mode_tax_not_set');
  const f = billing.settings.fiscal;
  const key = billing.jurisdiction.adapter_key;
  const afterSwitch = f.switched_at === null || o.now >= Date.parse(f.switched_at);
  if (f.fiscalize_by_order_type[o.order_type] && afterSwitch && key !== NONE_ADAPTER_KEY) {
    const names = fiscalAdapterFor(key)?.credentialNames ?? null;
    const pos_id = f.device_pos_ids.find((d) => d.device_id === o.device_id)?.pos_id ?? f.default_pos_id;
    const ready = names !== null && pos_id !== null && names.every((n) => o.credentials.some((c) => c.pos_id === pos_id && c.name === n));
    if (!ready) out.push('fiscal_not_ready');
  }
  return out;
}


/** The bill-row fields `openPart` reads (BILLS and keyBalances' statement both return them). */
export interface OpenPartBill {
  sc_bp: number;
  sc_removed: number;
  discount_json: string | null;
  prices_include_tax: number;
  rounding_json: string;
  closed_discount: number;
  discount_line_ids: string;
  split_mode: 'items' | 'amount' | 'equal' | null;
  split_count: number;
  closed_rounding: number;
  /** ⚠️ 05 v1.0.63 SC-1: the closed splits' invoices as the service charge rule reads them (OPEN_SPLIT_COLUMNS) */
  closed_sc?: string;
  /** ⚠️ 05 v1.0.56 L5: RETURN_CARRY_SQL of a reopened bill (0 otherwise) */
  return_carry: number;
  open_splits: string;
  /** ⚠️ 05 v1.0.41 DB-25: RETURNED_JSON of the bill */
  returned_json: string;
}

interface OpenSplit {
  split_no: number;
  plan_json: string | null;
  plan_lines_json: Array<{ order_item_id: string; units: number }>;
  payments: Array<{ m: string; c: 'cash' | 'digital'; d: 'in' | 'out'; a: number; t: number | null; r?: number | null }>; // ⚠️ 05 v1.0.41 DB-27: r = the payment's rate
}

/**
 * The open remainder of a bill (§6.2, §6.2a), before pending voids, as the bill view computes it (H6-18): one
 * `computeBill` over one compute line per bill line (shared openComputeLines), the bill's frozen rules, discount and
 * sticky service charge, its open splits' plan and their live payments. `total_default_minor` = the open remainder's
 * total at the default class; ⚠️ run 3 (R3-B-1, D3) `due_minor` = Σ the open splits' `balance_minor` (each split's total
 * less its own net payments; closed splits add 0; negative kept). A projected bill (or a bill with no split row yet):
 * one open split, no payments. Pure.
 */
export function openPart(
  billing: HubBilling,
  atDay: ComputeRules,
  business_date: string,
  x: { order_type: BillOrderType; sums: readonly Sum[]; closed: ReadonlyArray<{ id: string; units: number; share: number; s?: number }>; bill: OpenPartBill | null },
): { total_default_minor: number; due_minor: number; open_total_minor: number; open_paid_minor: number; compute: ComputeBillResult | null } {
  const b = x.bill;
  const rules = b === null ? atDay : { ...atDay, prices_include_tax: b.prices_include_tax === 1, rounding: { ...(JSON.parse(b.rounding_json) as BillRounding) } };
  // ⚠️ 05 v1.0.39 §6.2a (owner 2026-11-28 QA-R3, BUG-2): Σ per line over every closed split, as the bill page's
  // closedUnitsOf — one row per (split, line), so a line two closed splits shared (an equal / amount split) counts both
  const closed = new Map<string, { units: number; share: number }>();
  for (const c of x.closed) {
    const cur = closed.get(c.id) ?? { units: 0, share: 0 };
    closed.set(c.id, { units: cur.units + c.units, share: cur.share + c.share });
  }
  const lines = openComputeLines(
    x.sums.map((l) => ({ order_item_id: l.id, line_kind: l.k, live_units: l.u, base_minor: l.b, tax_profile_id: l.p, unit_price_minor: l.up, discountable: l.i == null || l.i !== deliveryChargeItemId() })),
    closed,
    returnedUnitsOf(b?.returned_json), // ⚠️ 05 v1.0.41 DB-25
  );
  const d = b?.discount_json == null ? null : (JSON.parse(b.discount_json) as BillDiscountState);
  const discount: ComputeDiscount | null =
    d === null
      ? null
      : {
          kind: d.kind,
          value: d.value,
          frozen: d.frozen_minor === null ? null : { amount_minor: d.frozen_minor, closed_discount_minor: b!.closed_discount, line_ids: JSON.parse(b!.discount_line_ids) as string[] },
        };
  const sc = b === null ? { rate_bp: openingScBp(billing, x.order_type), removed: false } // ⚠️ 05 v1.0.41 DB-6, ⚠️ 05 v1.0.67 SM-1
    : { rate_bp: b.sc_bp, removed: b.sc_removed === 1 };
  const open: OpenSplit[] = b === null || b.split_count === 0 ? [{ split_no: 1, plan_json: null, plan_lines_json: [], payments: [] }] : (JSON.parse(b.open_splits) as OpenSplit[]);
  if (open.length === 0) return { total_default_minor: 0, due_minor: 0, open_total_minor: 0, open_paid_minor: 0, compute: null };
  const payments: ComputePayment[] = open.flatMap((s) => s.payments.map((p) => ({ split_no: s.split_no, mode_id: p.m, payment_class: p.c, direction: p.d, amount_minor: p.a, tendered_minor: p.t, tax_rate_bp: p.r ?? null })));
  const result = computeBill({
    business_date,
    rules,
    tax_profiles: billing.tax_profiles,
    lines,
    discount,
    service_charge: { ...sc, tax_profile_id: billing.settings.service_charge_tax_profile_id },
    plan: planOf(
      { split_mode: b === null ? null : b.split_mode },
      open.map((s) => ({ split_no: s.split_no, plan_json: s.plan_json, plan_lines_json: JSON.stringify(s.plan_lines_json) })),
    ),
    payments,
    modes: computeModes(billing), // ⚠️ 05 v1.0.41 DB-2: the modes' rates
    // ⚠️ 05 v1.0.63 SC-1: the bill's one service charge less what its closed splits charged, as billComputeBase
    closed_service_charge: closedServiceCharge(b === null || b.closed_sc === undefined ? [] : (JSON.parse(b.closed_sc) as ClosedScInvoice[]), rules.prices_include_tax),
    // ⚠️ 05 v1.0.56 L5: the reopened bill's per-credit rounding carry (≤ Rs 1), as billComputeBase
    closed_rounding_minor: b === null ? 0 : b.closed_rounding - returnCarry(b.return_carry, billing.jurisdiction.currency_exponent),
    // ⚠️ 05 v1.0.83 QA21-F3: the closed splits' own quotes at every rate, as billComputeBase
    ...closedSplitsOfPart(x, b),
  });
  const sum = (f: (s: (typeof result.splits)[number]) => number) => result.splits.reduce((a, s) => a + f(s), 0);
  return {
    total_default_minor: result.totals_default.total_minor,
    due_minor: sum((s) => s.balance_minor),
    // QA BUG-16: the bill page's own numbers, from the same result (open_total − open_paid = due)
    open_total_minor: sum((s) => s.totals.as_paid.total_minor),
    open_paid_minor: sum((s) => s.paid_cash_minor + s.paid_digital_minor),
    // ⚠️ 05 v1.0.41 DB-13: the result itself, for the pre-check (precheckBlocks)
    compute: result,
  };
}

/**
 * ⚠️ 05 v1.0.83 QA21-F3: compute's `closed_splits` (with their numbers: compute picks the absorbing share) from this read's columns (closed rows with
 * their split, OPEN_SPLIT_COLUMNS' `closed_sc` with split and rounding) — the same as billComputeBase's. An older row
 * without the split numbers gives none (the closed rounding alone, as before).
 */
function closedSplitsOfPart(
  x: { sums: readonly Sum[]; closed: ReadonlyArray<{ id: string; units: number; share: number; s?: number }> },
  b: OpenPartBill | null,
): Pick<ComputeBillInput, 'closed_splits'> {
  if (b === null || b.closed_sc === undefined) return {};
  const inv = JSON.parse(b.closed_sc) as Array<ClosedScInvoice & { split_no?: number; rounding_minor?: number }>;
  if (inv.length === 0 || inv.some((i) => i.split_no === undefined || i.rounding_minor === undefined) || x.closed.some((c) => c.s === undefined)) return {};
  const byId = new Map(x.sums.map((l) => [l.id, l]));
  return {
    closed_splits: closedComputeSplits(
      x.closed.map((c) => ({ split_no: c.s!, order_item_id: c.id, units: c.units, share_minor: c.share })),
      inv.map((i) => ({ split_no: i.split_no!, discount_minor: i.discount_minor, service_charge_minor: i.service_charge_minor, rounding_minor: i.rounding_minor! })),
      (id) => {
        const l = byId.get(id);
        return l === undefined ? undefined : { line_kind: l.k, tax_profile_id: l.p, unit_price_minor: l.up };
      },
    ),
  };
}

function identifierOf(x: Candidate, nameOf: ReadonlyMap<string, string>, today: string | null): string {
  return deskIdentifier({ order_type: x.row.order_type, table_ids: x.seating?.table_ids ?? [], root: x.root }, nameOf, today);
}

/**
 * §6.2 identifier: the table label (dine-in; ⚠️ 05 v1.0.44 DB-40: every table of a merged seating, "T4 + T5", by the one
 * function `tablesIdentifier`), `PARKING <plate> <TYPE>`, `#<token>` (+ its date when not today).
 */
export function deskIdentifier(
  x: { order_type: BillOrderType; table_ids: readonly string[]; root: Pick<Root, 'order_type' | 'token' | 'car_number' | 'car_type' | 'business_date' | 'carried'> | null },
  nameOf: ReadonlyMap<string, string>,
  today: string | null,
): string {
  if (x.order_type === 'dine_in') return tablesIdentifier(x.table_ids.length === 0 ? [''] : x.table_ids, (t) => nameOf.get(t)).slice(0, 40);
  const r = x.root;
  if (r === null) return '';
  if (r.order_type === 'parking') return `PARKING ${r.car_number ?? ''} ${(r.car_type ?? 'sedan').toUpperCase()}`.slice(0, 40);
  // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6): a delivery key reads "DELIVERY D12"
  const date = labelDate(r, today); // ⚠️ 05 v1.0.114 TR-1
  if (r.order_type === 'delivery') return deliveryLabel(r.token, date);
  return (date === null ? `#${r.token ?? 0}` : `#${r.token ?? 0} ${date}`).slice(0, 40);
}

export function registerOpenBillsQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'open-bills',
      sessionKind: 'device',
      session: 'required',
      // ⚠️ 05 v1.0.41 DB-11: `q` — the desk search (desk-search.ts), the phone by DO-4's shared key
      querySchema: z.object({ floor_id: z.string().min(1).optional(), q: z.string().trim().max(DESK_QUERY_MAX).optional() }).strict(),
      handle(ctx: QueryCtx, q) {
        if (ctx.branchConfig === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
        const config = ctx.branchConfig;
        const r = openBillsDetail({
          db: ctx.db,
          config,
          directory: ctx.directory,
          staffId: ctx.session?.staff_id ?? null,
          openDay: ctx.state.business_day?.business_date ?? null,
          dayOpenedAt: ctx.state.business_day?.opened_at ?? null,
          now: ctx.now,
          floorId: q.floor_id,
          deviceId: ctx.device?.device_id ?? null,
          engine: ctx.state, // ⚠️ 05 v1.0.91 QA26-11
        });
        const query = q.q ?? '';
        const exponent = hubBilling(config).jurisdiction.currency_exponent;
        const bills = query === '' ? r.bills : r.bills.filter((b) => deskQueryMatches(query, deskFieldsOf(config, b), exponent));
        sameDateDr(ctx.db, ctx.state.business_day?.business_date ?? null, bills); // ⚠️ 05 v1.0.72 QA14-21: +1 only with a carried bill
        // ⚠️ 05 v1.0.70 QA12-3: + the approved returns still to give back (1 statement; additive)
        const give_backs = giveBacks({ db: ctx.db, config, directory: ctx.directory, openDay: ctx.state.business_day?.business_date ?? null, q: query, exponent });
        // ⚠️ 05 v1.0.76 QA17-8: the open day and its day report (the next Z), for the counter header (1 statement; additive)
        const open = ctx.state.business_day;
        const day = open === null || open === undefined || open.closed_at != null ? null : { business_date: open.business_date, dr: dayReportNo((ctx.db.prepare('SELECT COALESCE(MAX(z_no), 0) + 1 FROM z_reports').pluck().get() as number)) };
        return { data: { bills: bills.map((b) => b.row), as_of_seq: r.as_of_seq, give_backs, day } };
      },
    }),
  );
}

/**
 * ⚠️ 05 v1.0.72 QA14-21 (MINOR): a carried row (`from_earlier_day`) whose day had today's date names that day's report:
 * the first same-date Z issued after the bill opened. 1 statement, only when a carried row is listed.
 */
function sameDateDr(db: Database.Database, today: string | null, bills: ReadonlyArray<{ row: OpenBillRow }>): void {
  const carried = bills.filter((b) => b.row.from_earlier_day);
  if (today === null || carried.length === 0) return;
  const zs = db.prepare('SELECT z_no, issued_at FROM z_reports WHERE business_date = ? ORDER BY issued_at').all(today) as Array<{ z_no: number; issued_at: number }>;
  for (const b of carried) {
    const z = zs.find((x) => x.issued_at >= b.row.opened_at);
    if (z !== undefined) b.row.from_dr = dayReportNo(z.z_no);
  }
}

/** ⚠️ 05 v1.0.41 DB-11: an open row's search fields (its total = the open remainder at the default class). */
export function deskFieldsOf(config: BranchConfig, b: { row: OpenBillRow; contact: OpenBillContact }, o: { refs?: readonly string[]; total_minor?: number } = {}): DeskSearchFields {
  const table = b.contact.table_id === null ? null : (config.floors.flatMap((f) => f.tables).find((t) => t.table_id === b.contact.table_id)?.name ?? null);
  const code = b.row.seating_id !== null ? billCodeOf({ seating_id: b.row.seating_id }) : b.row.order_id !== null ? billCodeOf({ order_id: b.row.order_id }) : null;
  return {
    refs: [...(code === null ? [] : [code]), ...(o.refs ?? [])],
    table_name: table,
    token: b.contact.token,
    plate: b.contact.car_number,
    customer_name: b.contact.customer_name,
    phone: b.contact.phone,
    total_minor: o.total_minor ?? b.row.total_default_minor,
  };
}
