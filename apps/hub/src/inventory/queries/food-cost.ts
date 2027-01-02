// 08 v1.4 Part C §6.5, §6.6, C17 (Q-4), C18; 00 v1.17 row H-1 (C§11 task 9; 08c plan q2): the hub admin Food cost reads.
//
// `GET /admin/queries/food-cost-days` — 1 statement: the newest 62 `BusinessDayOpened` (hub stream), each with
//   `closed` = an EXISTS `BusinessDayClosed` before the next open.
// `GET /admin/queries/food-cost-day?business_day_id=…` — 5 statements, fixed (§6.6, run 4 m-6):
//   1. §6.4 read 1 (`readDayLines`: the day's lines + cost rows);
//   2. §6.4 read 2 (`readDayInvoiceLines`: the invoice lines of the day's distinct bills);
//   3. §6.4 read 3 widened to `ItemVoided` + `LineComped` (`readDayOrderEvents`: one event-store pass);
//   4. the returns of read 2's bills (`bill_returns_bill`) joined to `bill_return_lines`, LEFT-joined onto the day row
//      (its `business_date` and `closed`; no row → 404 BUSINESS_DAY_NOT_FOUND) — §6.6 names no separate day read;
//   5. `staff_names` for the staff eaters (`staffNamesOf`). Meal people's names come from the applied snapshot (0).
// Both resources: admin session, `view-reports` allowed or requires_approval (`requireViewReports`, H-1) in `handle`.
//
// In memory (never throws on odd data): cost cells = Σ line_cost_minor × figure / units over non-deal lines, rounded
// once per cell (`costCell`); revenue per line (C18, `lineRevenue`); coverage and revenue total from q1's `usageOf`;
// per-line coverage (strict, AD-36) by q1's `usageOf` on that one line, reasons by `lineCoverage`.
// Log (owner 2026-12-08 (b)): `sale_cost.recipe_not_in_config` once per day request that finds such lines (ids only).
import {
  COMP_CATEGORIES,
  compCategoriesOf,
  costCell,
  divRound,
  DomainError,
  isUncosted,
  UNRELIABLE_BELOW_BP,
  usageShares,
  type CompCategory,
  type CostInputs,
} from '@pos/domain';
import { hasTypePrices, ORDER_TYPES_PRICED, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireViewReports, staffNamesOf } from '../../billing/queries/reports.js';
import { defineQuery, queryRegistry } from '../../queries/registry.js';
import { costInputsFor } from '../inputs.js';
import {
  chargeItemOf,
  isFixLine,
  lineCoverage,
  lineRevenue,
  readDayInvoiceLines,
  readDayLines,
  readDayOrderEvents,
  usageOf,
  versionsNotInConfig,
  type DayInvoiceLine,
  type DayLine,
  type DayOrderEvent,
  type LineCoverage,
  type UncoveredReason,
} from '../usage.js';

/** §6.5: at most 62 days (two per date on close → reopen → close days, 05 R-85). */
export const FOOD_COST_DAYS_LIMIT = 62;
const MAX_SEQ = '9223372036854775807';

/** §6.5, 1 statement: newest first. */
export const FOOD_COST_DAYS_SQL = `
WITH o AS MATERIALIZED (
  SELECT seq, event_id, stream_id, json_extract(payload, '$.business_date') AS business_date
    FROM events
   WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened'
   ORDER BY seq DESC LIMIT ${FOOD_COST_DAYS_LIMIT}),
  w AS (SELECT o.*, LAG(o.seq) OVER (ORDER BY o.seq DESC) AS next_seq FROM o)
SELECT w.event_id AS business_day_id, w.business_date,
       EXISTS (SELECT 1 FROM events c
                WHERE c.stream_type = 'hub' AND c.stream_id = w.stream_id AND c.seq > w.seq
                  AND c.seq < COALESCE(w.next_seq, ${MAX_SEQ}) AND c.event_type = 'BusinessDayClosed') AS closed
  FROM w
 ORDER BY w.seq DESC`;

/** §6.6 statement 4: the day row (0 rows = unknown day) LEFT JOIN the returns of `:bill_ids` (`bill_returns_bill`). */
const dayReturnsSql = (more: string) => `
WITH day AS (
  SELECT o.event_id AS business_day_id, json_extract(o.payload, '$.business_date') AS business_date,
         EXISTS (SELECT 1 FROM events c
                  WHERE c.stream_type = 'hub' AND c.stream_id = o.stream_id AND c.seq > o.seq AND c.event_type = 'BusinessDayClosed'
                    AND c.seq < COALESCE((SELECT n.seq FROM events n
                                           WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.seq > o.seq
                                             AND n.event_type = 'BusinessDayOpened'
                                           ORDER BY n.seq LIMIT 1), ${MAX_SEQ})) AS closed
    FROM events o
   WHERE o.event_id = :business_day_id AND o.event_type = 'BusinessDayOpened' AND o.stream_type = 'hub'),
  ret AS (
  SELECT r.return_id, r.reason_code, r.returned_at, rl.order_item_id, rl.units
    FROM bill_returns r JOIN bill_return_lines rl ON rl.return_id = r.return_id
   WHERE r.bill_id IN (SELECT value FROM json_each(:bill_ids)))
SELECT day.business_day_id, day.business_date, day.closed,
       ret.return_id, ret.reason_code, ret.returned_at, ret.order_item_id, ret.units${more}
  FROM day LEFT JOIN ret ON 1 = 1
 ORDER BY ret.returned_at, ret.return_id, ret.order_item_id`;
export const FOOD_COST_DAY_RETURNS_SQL = dayReturnsSql('');
/** 20 P-16: the same statement with the order type of each of `:order_ids` */
const DAY_RETURNS_TYPES_SQL = dayReturnsSql(`,
       (SELECT json_group_object(o.order_id, o.order_type) FROM orders o WHERE o.order_id IN (SELECT value FROM json_each(:order_ids))) AS order_types`);

// ------------------------------------------------------------------------------------------------ wire shapes

export interface FoodCostDayRef {
  business_day_id: string;
  business_date: string;
  closed: boolean;
}

export interface FoodCostDays {
  days: FoodCostDayRef[];
}

export type ItemStatus = 'costed' | 'partial' | 'no_recipe';
export type VoidDisposition = 'wastage' | 'staff_meal' | 'moved' | 'other';

/** 20 P-16: what of a dish's row was sold in one order type; the parts add up to the row */
export interface TypeShare {
  order_type: string;
  sold: number;
  /** a decimal string, as the row's `revenue_minor` */
  sales_minor: string;
  cost_minor: number | null;
}

export interface FoodCostDay {
  business_day_id: string;
  business_date: string;
  closed: boolean;
  cost_label: 'menu';
  totals: {
    /** C18, a decimal string (§6.4's form) */
    revenue_minor: string;
    sold_cost_minor: number;
    comp_cost_minor: number;
    comp_by_category: Record<CompCategory, number>;
    void_waste_cost_minor: number;
    staff_meal_voided_cost_minor: number;
    fc_bp: number | null;
    fc_all_bp: number | null;
    coverage_bp: number;
    unreliable: boolean;
    uncosted_lines: number;
  };
  uncovered_top: Array<{ name: string; reason: UncoveredReason; revenue_minor: number }>;
  items: Array<({ item_id: string } | { deal_id: string }) & { name: string; line_kind: string; units_sold: number; revenue_minor: string; cost_minor: number | null; fc_bp: number | null; status: ItemStatus; by_type?: TypeShare[] }>;
  comps: Array<{ order_item_id: string; name: string; units: number; comp_category: CompCategory; reason_code: string; consumed_by_name: string | null; consumed_by_kind: 'staff' | 'meal_person' | null; cost_minor: number | null }>;
  voids: Array<{ name: string; units: number; disposition: VoidDisposition | null; cost_minor: number | null }>;
  returned: Array<{ name: string; units: number; reason_code: string; cost_minor: number | null }>;
}

/** One row of statement 4. */
export interface DayReturnRow {
  business_day_id: string;
  business_date: string;
  closed: number;
  return_id: string | null;
  reason_code: string | null;
  returned_at: number | null;
  order_item_id: string | null;
  units: number | null;
}

// ------------------------------------------------------------------------------------------------ reads

/** §6.5. One statement. */
export function foodCostDays(db: Database.Database): FoodCostDays {
  const rows = db.prepare(FOOD_COST_DAYS_SQL).all() as Array<{ business_day_id: string; business_date: string; closed: number }>;
  return { days: rows.map((r) => ({ business_day_id: r.business_day_id, business_date: String(r.business_date), closed: r.closed === 1 })) };
}

const EMPTY_INPUTS: CostInputs = { items: new Map(), units: new Map(), prices: new Map(), yields: new Map(), versions: new Map(), publishedByOwner: new Map(), dropped: 0 };

type Warn = (fields: Record<string, unknown>, msg: string) => void;

/** Log ids capped (as b1 / b2): the first 20. */
const LOGGED_IDS = 20;

/**
 * Owner 2026-12-08 (b), 08 §7: once per request, when the day has non-fix lines UNCOVERED with reason
 * `recipe_not_in_config` (their `costed` row names a recipe version not in the applied config and their explosion is
 * partial; a covered line is never counted): `sale_cost.recipe_not_in_config` with the day id, the count of those lines
 * and their missing version ids (distinct, sorted, the first 20). Ids only, never a name (C11a). In memory, 0
 * statements; never throws (a logger failure included).
 */
function logVersionsNotInConfig(warn: Warn | undefined, business_day_id: string, lines: readonly DayLine[], inputs: CostInputs): void {
  try {
    if (warn === undefined) return;
    let count = 0;
    const ids = new Set<string>();
    for (const l of lines) {
      if (isFixLine(l)) continue;
      const missing = versionsNotInConfig(l, inputs.versions);
      if (missing.length === 0 || nonDealCoverage(inputs, l).reason !== 'recipe_not_in_config') continue;
      count += 1;
      for (const v of missing) ids.add(v);
    }
    if (count > 0) warn({ business_day_id, count, recipe_version_ids: [...ids].sort().slice(0, LOGGED_IDS) }, 'sale_cost.recipe_not_in_config');
  } catch {
    // logging only
  }
}

/** §6.6. Five statements; an unknown day → 404 after statement 4 (statement 5 not run). */
export function foodCostDay(db: Database.Database, config: BranchConfig | null, business_day_id: string, warn?: Warn): FoodCostDay {
  const lines = readDayLines(db, business_day_id); // 1
  const orderIds = [...new Set(lines.map((l) => l.order_id))];
  const invoiceLines = readDayInvoiceLines(db, orderIds); // 2
  const events = readDayOrderEvents(db, orderIds, ['ItemVoided', 'LineComped']); // 3
  const billIds = [...new Set(invoiceLines.map((i) => i.bill_id))];
  // 20 P-16: by order type only where the branch has prices by order type
  const byType = config !== null && ORDER_TYPES_PRICED.some((type) => hasTypePrices(config, type));
  const ids = { business_day_id, bill_ids: JSON.stringify(billIds) };
  const dayRows = (byType ? db.prepare(DAY_RETURNS_TYPES_SQL).all({ ...ids, order_ids: JSON.stringify(orderIds) }) : db.prepare(FOOD_COST_DAY_RETURNS_SQL).all(ids)) as Array<DayReturnRow & { order_types?: string }>; // 4
  if (dayRows.length === 0) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id });
  const staff = staffNamesOf(db, staffEaters(lines, events)); // 5
  const orderTypes = byType ? new Map(Object.entries(JSON.parse(dayRows[0]!.order_types ?? '{}') as Record<string, string>)) : undefined;
  return foodCostDayFrom(config, { lines, invoiceLines, events, dayRows, orderTypes }, staff, warn);
}

/** Statements 1–4 of §6.6, as read (07 runs them itself on its own snapshot). */
export interface FoodCostReads {
  lines: readonly DayLine[];
  invoiceLines: readonly DayInvoiceLine[];
  events: readonly DayOrderEvent[];
  dayRows: readonly DayReturnRow[];
  /** 20 P-16: order id → its type; absent = no `by_type` */
  orderTypes?: ReadonlyMap<string, string> | undefined;
}

/**
 * ⚠️ 07 v0.9.1 §3.3 (C-16, N-6): §6.6's day from statements 1–4 already read and the eaters' names (a superset is fine:
 * the lookup is by id). In memory, 0 statements; never throws for an unknown day (an empty `dayRows` gives an empty
 * day: `foodCostDay` keeps its 404). The Food cost page and 07's owner build both call it, so Item sales never drift.
 */
export function foodCostDayFrom(config: BranchConfig | null, reads: FoodCostReads, staffNames: Record<string, string>, warn?: Warn): FoodCostDay {
  const { lines, invoiceLines, events, dayRows } = reads;
  let inputs: CostInputs;
  try {
    inputs = costInputsFor(config);
  } catch {
    inputs = EMPTY_INPUTS;
  }
  if (dayRows.length > 0) logVersionsNotInConfig(warn, dayRows[0]!.business_day_id, lines, inputs);
  return foodCostOf({ inputs, lines, invoiceLines, events, dayRows, staffNames, mealPeople: mealPeopleOf(config), chargeItemId: chargeItemOf(config), orderTypes: reads.orderTypes });
}

// ------------------------------------------------------------------------------------------------ in memory

const isStr = (v: unknown): v is string => typeof v === 'string';
const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const CATEGORIES = new Set<string>(COMP_CATEGORIES);
const DISPOSITIONS = new Set<string>(['wastage', 'staff_meal', 'moved', 'other']);
/** §6.6's order; `recipe_not_in_config` right before `partial_cost` (owner 2026-12-08). */
const REASON_ORDER: readonly UncoveredReason[] = ['no_cost_row', 'item_no_recipe', 'option_no_recipe', 'recipe_not_in_config', 'partial_cost'];

interface Comp {
  seq: number;
  order_item_id: string;
  units: number;
  reason_code: string;
  comp_category: CompCategory;
  consumed_by: string | null;
  consumed_by_kind: 'staff' | 'meal_person' | null;
}
interface Void {
  order_item_id: string;
  units: number;
  disposition: VoidDisposition | null;
}

function parseEvent(e: DayOrderEvent): Comp | Void | null {
  try {
    const p = JSON.parse(e.payload) as Record<string, unknown>;
    if (!isStr(p.order_item_id) || !isPosInt(p.units)) return null;
    if (e.event_type === 'LineComped') {
      const kind = p.consumed_by_kind === 'staff' || p.consumed_by_kind === 'meal_person' ? p.consumed_by_kind : null;
      return {
        seq: e.seq,
        order_item_id: p.order_item_id,
        units: p.units,
        reason_code: isStr(p.reason_code) ? p.reason_code : '',
        comp_category: isStr(p.comp_category) && CATEGORIES.has(p.comp_category) ? (p.comp_category as CompCategory) : 'other', // C9 / test 27
        consumed_by: isStr(p.consumed_by) && kind !== null ? p.consumed_by : null,
        consumed_by_kind: isStr(p.consumed_by) ? kind : null,
      };
    }
    if (e.event_type === 'ItemVoided') {
      const d = p.disposition;
      return { order_item_id: p.order_item_id, units: p.units, disposition: isStr(d) && DISPOSITIONS.has(d) ? (d as VoidDisposition) : null };
    }
    return null;
  } catch {
    return null;
  }
}

/** 21 §4: a part of a line has its comped pieces from the line it was ordered as: their reason and person go with them. */
function compsOfParts(comps: readonly Comp[], lines: readonly DayLine[]): Comp[] {
  const parts = lines.filter((l) => l.added_order_item_id !== undefined && l.added_order_item_id !== l.order_item_id && l.comped_units > 0);
  if (parts.length === 0) return [...comps];
  const out = comps.map((c) => ({ ...c }));
  const named = (id: string) => out.reduce((n, c) => n + (c.order_item_id === id ? c.units : 0), 0);
  for (const part of parts) {
    const whole = lines.find((l) => l.order_item_id === part.added_order_item_id);
    if (whole === undefined) continue;
    let n = Math.min(part.comped_units - named(part.order_item_id), named(whole.order_item_id) - whole.comped_units);
    for (const c of out.filter((x) => x.order_item_id === whole.order_item_id).reverse()) {
      const units = Math.min(n, c.units);
      if (units <= 0) break;
      c.units -= units;
      n -= units;
      out.push({ ...c, order_item_id: part.order_item_id, units });
    }
  }
  return out.filter((c) => c.units > 0);
}

/** The staff ids that ate a comped line of the day (statement 5's binding). Never throws. */
function staffEaters(lines: readonly DayLine[], events: readonly DayOrderEvent[]): string[] {
  const ids = new Set(lines.map((l) => l.order_item_id));
  const out = new Set<string>();
  for (const e of events) {
    if (e.event_type !== 'LineComped') continue;
    const c = parseEvent(e) as Comp | null;
    if (c !== null && ids.has(c.order_item_id) && c.consumed_by_kind === 'staff' && c.consumed_by !== null) out.add(c.consumed_by);
  }
  return [...out].sort();
}

/** C11a: meal person id → name from the applied snapshot, archived ones included (names only; never a phone). */
function mealPeopleOf(config: BranchConfig | null): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (const m of config?.meal_people ?? []) if (isStr(m.meal_person_id) && isStr(m.name)) out.set(m.meal_person_id, m.name);
  } catch {
    // a malformed key names nobody
  }
  return out;
}

const PROBE: Omit<DayInvoiceLine, 'order_item_id'> = { invoice_id: '', bill_id: '', series: 'sale', prices_include_tax: 0, base_minor: 1, discount_minor: 0, tax_minor: 0 };
const NO_COUNTS: ReadonlyMap<string, number> = new Map();

/**
 * C17 strict coverage of one non-deal line (AD-36): its cost row `costed` and its explosion under the applied config
 * not partial with a known quantity. Decided by q1's `usageOf` on that line alone with a probe revenue of 1, so the
 * rule is q1's own; the reason (when uncovered) by `lineCoverage`. The probe is not told the charge item (D-8): the
 * delivery charge's own row keeps its status.
 */
function nonDealCoverage(inputs: CostInputs, l: DayLine): LineCoverage {
  if (l.cost_status === 'costed') {
    const probe = usageOf(inputs, [l], [{ ...PROBE, order_item_id: l.order_item_id }], [], NO_COUNTS);
    if (probe.coverage_bp === 10_000) return { covered: true, reason: null };
  }
  return lineCoverage(l, { partial: true, quantityKnown: true }, undefined, inputs.versions);
}

export interface FoodCostInput {
  inputs: CostInputs;
  lines: readonly DayLine[];
  invoiceLines: readonly DayInvoiceLine[];
  events: readonly DayOrderEvent[];
  dayRows: readonly DayReturnRow[];
  staffNames: Record<string, string>;
  mealPeople: ReadonlyMap<string, string>;
  /** C17 (owner D-8): the delivery charge's item, out of the coverage and of `uncovered_top`; null = none */
  chargeItemId: string | null;
  orderTypes?: ReadonlyMap<string, string> | undefined;
}

const zeroCategories = (): Record<CompCategory, number> => Object.fromEntries(COMP_CATEGORIES.map((c) => [c, 0])) as Record<CompCategory, number>;
type CellLine = { line_cost_minor: number | null; figure: number; units: number };
const bpOf = (cost: number, revenue: bigint): number | null => (revenue > 0n ? Number(divRound(BigInt(cost) * 10_000n, revenue)) : null);

/** §6.6's in-memory step. Never throws: a line that cannot be read adds nothing. */
export function foodCostOf(x: FoodCostInput): FoodCostDay {
  const head = x.dayRows[0];
  const base: FoodCostDay = {
    business_day_id: head?.business_day_id ?? '',
    business_date: String(head?.business_date ?? ''),
    closed: head?.closed === 1,
    cost_label: 'menu',
    totals: {
      revenue_minor: '0',
      sold_cost_minor: 0,
      comp_cost_minor: 0,
      comp_by_category: zeroCategories(),
      void_waste_cost_minor: 0,
      staff_meal_voided_cost_minor: 0,
      fc_bp: null,
      fc_all_bp: null,
      coverage_bp: 10_000,
      unreliable: false,
      uncosted_lines: 0,
    },
    uncovered_top: [],
    items: [],
    comps: [],
    voids: [],
    returned: [],
  };
  try {
    const lines = x.lines.filter((l) => !isFixLine(l)); // C14: a fix line is nowhere
    const byId = new Map(lines.map((l) => [l.order_item_id, l]));
    const revenue = lineRevenue(x.invoiceLines, new Set(byId.keys())); // C18
    const usage = usageOf(x.inputs, x.lines, x.invoiceLines, x.events, NO_COUNTS, undefined, x.chargeItemId); // coverage + revenue (§6.4 steps)
    const totalRevenue = BigInt(usage.revenue_minor);

    // the day's comp and void events, per line
    let comps: Comp[] = [];
    const voids: Void[] = [];
    for (const e of x.events) {
      const v = parseEvent(e);
      if (v === null || !byId.has(v.order_item_id)) continue;
      if (e.event_type === 'LineComped') comps.push(v as Comp);
      else voids.push(v as Void);
    }
    comps = compsOfParts(comps, lines);
    const compsOf = new Map<string, Comp[]>();
    for (const c of comps) compsOf.set(c.order_item_id, [...(compsOf.get(c.order_item_id) ?? []), c]);
    const voidsOf = new Map<string, { wastage: number; staff_meal: number; other: number }>();
    for (const v of voids) {
      if (v.disposition !== 'wastage' && v.disposition !== 'staff_meal' && v.disposition !== 'other') continue;
      const acc = voidsOf.get(v.order_item_id) ?? { wastage: 0, staff_meal: 0, other: 0 };
      acc[v.disposition] += v.units;
      voidsOf.set(v.order_item_id, acc);
    }
    const partsOf = new Map<string, DayLine[]>();
    for (const l of lines) {
      if (l.line_kind !== 'deal_part' || l.parent_order_item_id === null) continue;
      const k = `${l.order_id}\u0000${l.parent_order_item_id}`;
      partsOf.set(k, [...(partsOf.get(k) ?? []), l]);
    }
    const parts = (deal: DayLine): DayLine[] => partsOf.get(`${deal.order_id}\u0000${deal.order_item_id}`) ?? [];

    // per non-deal line: unit shares and the cells (C12 – C14; C1: deal headers never summed)
    const sold: CellLine[] = [];
    const comp: CellLine[] = [];
    const voidWaste: CellLine[] = [];
    const staffMeal: CellLine[] = [];
    const byCategory = new Map<CompCategory, CellLine[]>();
    const soldUnits = new Map<string, number>();
    const compUnits = new Map<string, number>();
    for (const l of lines) {
      try {
        const remake = l.return_of !== null;
        const s = usageShares({ units: l.units, removed_units: l.removed_units, voided_units: l.voided_units, comped_units: l.comped_units, is_remake: remake, voids: voidsOf.get(l.order_item_id) ?? { wastage: 0, staff_meal: 0, other: 0 } });
        soldUnits.set(l.order_item_id, s.sold);
        compUnits.set(l.order_item_id, s.comp);
        if (l.line_kind === 'deal') continue;
        const cost = l.cost_status === null ? null : l.line_cost_minor;
        sold.push({ line_cost_minor: cost, figure: s.sold, units: s.units });
        comp.push({ line_cost_minor: cost, figure: s.comp, units: s.units });
        voidWaste.push({ line_cost_minor: cost, figure: s.void_waste, units: s.units });
        staffMeal.push({ line_cost_minor: cost, figure: s.staff_meal, units: s.units });
        // C9 / C18: comps by category, earliest first, trimmed to the comped units; a remake's units (no LineComped) and
        // any comped unit no event names fall to remake_quality / other
        const shares = compCategoriesOf((compsOf.get(l.order_item_id) ?? []).map((c) => ({ seq: c.seq, comp_category: c.comp_category, consumed_by: c.consumed_by, consumed_by_kind: c.consumed_by_kind, units: c.units })), s.comp);
        let left = s.comp;
        for (const sh of shares) {
          left -= sh.units;
          byCategory.set(sh.comp_category, [...(byCategory.get(sh.comp_category) ?? []), { line_cost_minor: cost, figure: sh.units, units: s.units }]);
        }
        if (left > 0) {
          const cat: CompCategory = remake ? 'remake_quality' : 'other';
          byCategory.set(cat, [...(byCategory.get(cat) ?? []), { line_cost_minor: cost, figure: left, units: s.units }]);
        }
      } catch {
        // a line that cannot be read adds nothing
      }
    }
    const t = base.totals;
    t.revenue_minor = totalRevenue.toString();
    t.sold_cost_minor = costCell(sold);
    t.comp_cost_minor = costCell(comp);
    for (const c of COMP_CATEGORIES) t.comp_by_category[c] = costCell(byCategory.get(c) ?? []);
    t.void_waste_cost_minor = costCell(voidWaste);
    t.staff_meal_voided_cost_minor = costCell(staffMeal);
    t.fc_bp = bpOf(t.sold_cost_minor, totalRevenue);
    t.fc_all_bp = bpOf(t.sold_cost_minor + t.comp_cost_minor + t.void_waste_cost_minor + t.staff_meal_voided_cost_minor, totalRevenue);
    t.coverage_bp = usage.coverage_bp;
    t.unreliable = usage.coverage_bp < UNRELIABLE_BELOW_BP;
    t.uncosted_lines = lines.filter((l) => l.cost_status === null || l.line_cost_minor === null).length; // run 1 m-11, n-6

    // per-line coverage (C17, AD-36) and status
    const coverage = new Map<string, LineCoverage>();
    const coverageOf = (l: DayLine): LineCoverage => {
      const hit = coverage.get(l.order_item_id);
      if (hit !== undefined) return hit;
      let c: LineCoverage;
      try {
        c = l.line_kind === 'deal' ? lineCoverage(l, null, parts(l).map(coverageOf)) : nonDealCoverage(x.inputs, l);
      } catch {
        c = { covered: false, reason: 'partial_cost' };
      }
      coverage.set(l.order_item_id, c);
      return c;
    };
    const statusOf = (l: DayLine): ItemStatus => {
      if (coverageOf(l).covered) return 'costed';
      if (l.line_kind === 'deal') {
        const ps = parts(l);
        return ps.length > 0 && ps.every((p) => p.cost_status === 'no_recipe') ? 'no_recipe' : 'partial';
      }
      return l.cost_status === 'no_recipe' ? 'no_recipe' : 'partial';
    };
    /** the cost of `figure` of a line's units: a deal header's from its parts (M-7); null when any line is uncosted */
    const costShare = (l: DayLine, figure: number): CellLine | null => {
      if (l.line_kind !== 'deal') {
        const cell = { line_cost_minor: l.cost_status === null ? null : l.line_cost_minor, figure, units: l.units };
        return isUncosted(cell) ? null : cell;
      }
      const ps = parts(l);
      if (ps.length === 0) return null;
      let sum = 0;
      for (const p of ps) {
        if (p.cost_status === null || !Number.isSafeInteger(p.line_cost_minor)) return null;
        sum += p.line_cost_minor!;
      }
      const cell = { line_cost_minor: sum, figure, units: l.units };
      return isUncosted(cell) ? null : cell;
    };
    const costOf = (l: DayLine, figure: number): number | null => {
      const c = costShare(l, figure);
      return c === null ? null : costCell([c]);
    };

    // items[]: by item (item / option_child) or by deal; a deal_part never makes a row (M-7)
    interface Sums {
      units_sold: number;
      revenue: bigint;
      cells: CellLine[];
      uncosted: boolean;
    }
    const nothing = (): Sums => ({ units_sold: 0, revenue: 0n, cells: [], uncosted: false });
    const costIn = (r: Sums): number | null => (r.uncosted ? null : costCell(r.cells));
    interface Row extends Sums {
      key: { item_id: string } | { deal_id: string };
      name: string;
      line_kind: string;
      types: Map<string, Sums>;
      statuses: ItemStatus[];
      first: number;
    }
    const rows = new Map<string, Row>();
    const uncovered = new Map<string, { name: string; revenue: bigint; reasons: Set<UncoveredReason> }>();
    let order = 0;
    for (const l of lines) {
      try {
        if (l.line_kind === 'deal_part') continue;
        const deal = l.line_kind === 'deal';
        const id = deal ? l.deal_id : l.item_id;
        if (!isStr(id)) continue;
        const k = deal ? `deal\u0000${id}` : `${l.line_kind}\u0000${id}`;
        const r = revenue.get(l.order_item_id) ?? 0n;
        const units = soldUnits.get(l.order_item_id) ?? 0;
        let row = rows.get(k);
        if (row === undefined) {
          row = { key: deal ? { deal_id: id } : { item_id: id }, name: l.name, line_kind: l.line_kind, ...nothing(), types: new Map(), statuses: [], first: order++ };
          rows.set(k, row);
        }
        const into: Sums[] = [row];
        const type = x.orderTypes?.get(l.order_id);
        if (type !== undefined) {
          const own = row.types.get(type) ?? nothing();
          row.types.set(type, own);
          into.push(own);
        }
        const cell = units > 0 ? costShare(l, units) : null;
        // a deal: its parts' sold cost, each at its own sold units (a deal void / comp cascades to its parts)
        const cells = cell === null ? [] : !deal ? [cell] : parts(l).map((p) => ({ line_cost_minor: p.line_cost_minor, figure: soldUnits.get(p.order_item_id) ?? 0, units: p.units }));
        for (const sums of into) {
          sums.units_sold += units;
          sums.revenue += r;
          if (units > 0 && cell === null) sums.uncosted = true;
          sums.cells.push(...cells);
        }
        if (units > 0 || r !== 0n) row.statuses.push(statusOf(l));
        // uncovered_top (C17, Q-4): uncovered revenue, grouped by item, with the first reason that applies
        if (r > 0n && (x.chargeItemId === null || l.item_id !== x.chargeItemId)) {
          const c = coverageOf(l);
          if (!c.covered) {
            const u = uncovered.get(k) ?? { name: l.name, revenue: 0n, reasons: new Set<UncoveredReason>() };
            u.revenue += r;
            u.reasons.add(c.reason ?? 'partial_cost');
            uncovered.set(k, u);
          }
        }
      } catch {
        // a line that cannot be read adds nothing
      }
    }
    const status = (s: ItemStatus[]): ItemStatus => (s.length > 0 && s.every((v) => v === 'costed') ? 'costed' : s.length > 0 && s.every((v) => v === 'no_recipe') ? 'no_recipe' : 'partial');
    base.items = [...rows.values()]
      .filter((r) => r.units_sold > 0 || r.revenue !== 0n)
      .sort((a, b) => (a.revenue === b.revenue ? a.first - b.first : a.revenue > b.revenue ? -1 : 1))
      .map((r) => {
        const cost_minor = costIn(r);
        const by_type = ORDER_TYPES_PRICED.flatMap((order_type): TypeShare[] => {
          const own = r.types.get(order_type);
          return own === undefined || (own.units_sold === 0 && own.revenue === 0n) ? [] : [{ order_type, sold: own.units_sold, sales_minor: own.revenue.toString(), cost_minor: costIn(own) }];
        });
        return { ...r.key, name: r.name, line_kind: r.line_kind, units_sold: r.units_sold, revenue_minor: r.revenue.toString(), cost_minor, fc_bp: cost_minor === null ? null : bpOf(cost_minor, r.revenue), status: status(r.statuses), ...(by_type.length === 0 ? {} : { by_type }) };
      });
    base.uncovered_top = [...uncovered.values()]
      .sort((a, b) => (a.revenue === b.revenue ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.revenue > b.revenue ? -1 : 1))
      .slice(0, 10)
      .map((u) => ({ name: u.name, reason: REASON_ORDER.find((r) => u.reasons.has(r)) ?? 'partial_cost', revenue_minor: Number(u.revenue) }));

    // comps[]: one row per LineComped on a non-deal-part line; a deal header's cost = its parts' comp cost (M-7). Each
    // row's units are trimmed latest-first down to the line's comped units (compCategoriesOf's rule; 02b §3.4: a void
    // takes the comped units last), so Σ comps[] = the comp cells; a row trimmed to 0 is kept
    const left = new Map(compUnits);
    for (const c of [...comps].sort((a, b) => a.seq - b.seq)) {
      try {
        const l = byId.get(c.order_item_id)!;
        if (l.line_kind === 'deal_part') continue;
        const units = Math.min(c.units, left.get(l.order_item_id) ?? 0);
        left.set(l.order_item_id, (left.get(l.order_item_id) ?? 0) - units);
        const name = c.consumed_by === null ? null : c.consumed_by_kind === 'staff' ? (x.staffNames[c.consumed_by] ?? null) : (x.mealPeople.get(c.consumed_by) ?? null);
        base.comps.push({ order_item_id: c.order_item_id, name: l.name, units, comp_category: c.comp_category, reason_code: c.reason_code, consumed_by_name: name, consumed_by_kind: c.consumed_by_kind, cost_minor: costOf(l, units) });
      } catch {
        // skipped
      }
    }
    // voids[]: one row per ItemVoided on a non-deal line (a deal's parts carry its cost and per-line dispositions, 04 V3)
    for (const v of voids) {
      try {
        const l = byId.get(v.order_item_id)!;
        if (l.line_kind === 'deal') continue;
        base.voids.push({ name: l.name, units: v.units, disposition: v.disposition, cost_minor: costOf(l, v.units) });
      } catch {
        // skipped
      }
    }
    // returned[] (C15): the day's lines returned after the bill
    for (const r of x.dayRows) {
      try {
        if (r.order_item_id === null || !isPosInt(r.units)) continue;
        const l = byId.get(r.order_item_id);
        if (l === undefined) continue;
        base.returned.push({ name: l.name, units: r.units, reason_code: r.reason_code ?? '', cost_minor: costOf(l, r.units) });
      } catch {
        // skipped
      }
    }
    return base;
  } catch {
    return base;
  }
}

// ------------------------------------------------------------------------------------------------ routes

export function registerFoodCostQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  const warn: Warn = (fields, msg) => app.log.warn(fields, msg); // 08 §7: ids only
  registry.register(
    defineQuery({
      resource: 'food-cost-days',
      sessionKind: 'admin',
      session: 'none',
      countsAsActivity: false,
      querySchema: z.object({}),
      handle(ctx) {
        requireViewReports(ctx.directory, ctx.session?.staff_id ?? null); // 00 H-1
        return { data: foodCostDays(ctx.db) };
      },
    }),
  );
  registry.register(
    defineQuery({
      resource: 'food-cost-day',
      sessionKind: 'admin',
      session: 'none',
      countsAsActivity: false,
      querySchema: z.object({ business_day_id: z.string().min(1) }),
      handle(ctx, q) {
        requireViewReports(ctx.directory, ctx.session?.staff_id ?? null); // 00 H-1
        return { data: foodCostDay(ctx.db, ctx.branchConfig, q.business_day_id, warn) };
      },
    }),
  );
}
