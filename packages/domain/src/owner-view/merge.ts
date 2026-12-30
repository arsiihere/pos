import { coverageBp } from '../inventory/sale-cost.js';
import {
  OWNER_LEAK_KINDS,
  OWNER_VIEW_ROWS_MAX,
  type MergedOwnerDays,
  type OwnerDay,
  type OwnerDayAnyVersion,
  type OwnerEvidence,
  type OwnerFiscalSplit,
  type OwnerItemsMeta,
  type OwnerQr,
  type OwnerSuggestion,
  type OwnerItemStatus,
  type OwnerLeakKind,
  type OwnerNames,
  type OwnerSalesBills,
  type OwnerTaxLine,
  type OwnerVoidLeak,
} from './types.js';

// 07 v0.9.2 §3.6 merge table. Pure; records via Object.create(null). Input order does not matter.

type Sums = OwnerDay['sums'];
type Rec = Record<string, number>;

const rec = (): Rec => Object.create(null) as Rec;

function addRec(into: Rec, from: Readonly<Rec>): void {
  for (const k of Object.keys(from)) into[k] = (into[k] ?? 0) + from[k]!;
}

const sbAdd = (a: OwnerSalesBills, b: OwnerSalesBills): OwnerSalesBills => ({ sales_minor: a.sales_minor + b.sales_minor, bills: a.bills + b.bills });

/** Rounded half up (05 R-83 (6): the report's average). */
export const averageMinor = (sales: number, bills: number): number => (bills === 0 ? 0 : Math.floor(sales / bills + 0.5));

/** A section of every doc, or null when some doc lacks it ("—"). */
function section<K extends keyof Sums>(docs: readonly OwnerDayAnyVersion[], k: K): Sums[K][] | null {
  const out: Sums[K][] = [];
  for (const d of docs) {
    const s = d.sums[k];
    if (s === undefined || s === null) return null;
    out.push(s as Sums[K]);
  }
  return out;
}

/** Sum array entries by a key, keeping the first-seen order (docs newest first). */
function sumBy<T extends Record<string, unknown>>(lists: readonly (readonly T[])[], key: keyof T & string, value: keyof T & string): T[] {
  const byKey = new Map<string, T>();
  for (const list of lists) {
    for (const e of list) {
      const k = e[key] as string;
      const cur = byKey.get(k);
      if (cur === undefined) byKey.set(k, { ...e });
      else (cur as Record<string, unknown>)[value] = (cur[value] as number) + (e[value] as number);
    }
  }
  return [...byKey.values()];
}

/** Q07-40: lines with the same (payment class, tax code, profile, rate) sum, first-seen order and label; never by label. */
function mergeTaxes(lists: ReadonlyArray<readonly OwnerTaxLine[]>): OwnerTaxLine[] {
  const by = new Map<string, OwnerTaxLine>();
  for (const list of lists) {
    for (const t of list) {
      const k = `${t.payment_class}\u0000${t.tax_code}\u0000${t.tax_profile_id}\u0000${t.rate_bp}`;
      const cur = by.get(k);
      if (cur === undefined) by.set(k, { ...t });
      else cur.tax_minor += t.tax_minor;
    }
  }
  return [...by.values()];
}

function mergeMoney(docs: readonly OwnerDayAnyVersion[], dates: readonly string[]): MergedOwnerDays['money'] {
  const ms = section(docs, 'money');
  if (ms === null) return null;
  const n = (f: (m: Sums['money']) => number) => ms.reduce((a, m) => a + f(m), 0);
  const sales = n((m) => m.sales_minor);
  const bills = n((m) => m.bills);

  let hours: OwnerSalesBills[] | null = null;
  if (dates.length === 1) {
    hours = [];
    for (const m of ms) m.hours.forEach((h, i) => (hours![i] = hours![i] === undefined ? { ...h } : sbAdd(hours![i]!, h)));
  }
  const byDate = new Map<string, { business_date: string; sales_minor: number; bills: number }>();
  for (const date of dates) byDate.set(date, { business_date: date, sales_minor: 0, bills: 0 });
  docs.forEach((d, i) => {
    const row = byDate.get(d.meta.business_date)!;
    row.sales_minor += ms[i]!.sales_minor;
    row.bills += ms[i]!.bills;
  });
  const ot = (k: keyof Sums['money']['order_type']) => ms.reduce((a, m) => sbAdd(a, m.order_type[k] ?? { sales_minor: 0, bills: 0 }), { sales_minor: 0, bills: 0 });

  return {
    sales_minor: sales,
    sale_tax_minor: n((m) => m.sale_tax_minor),
    sale_service_charge_minor: n((m) => m.sale_service_charge_minor),
    credits_minor: n((m) => m.credits_minor),
    unrefunded_credits_minor: n((m) => m.unrefunded_credits_minor),
    bills,
    bills_average_minor: ms.length === 1 ? ms[0]!.bills_average_minor : averageMinor(sales, bills),
    average_across_days: dates.length > 1,
    taxes: mergeTaxes(ms.map((m) => m.taxes)),
    hours,
    h_over: ms.reduce((a, m) => sbAdd(a, m.h_over), { sales_minor: 0, bills: 0 }),
    order_type: { dine_in: ot('dine_in'), takeaway: ot('takeaway'), parking: ot('parking'), delivery: ot('delivery') }, // ⚠️ D-2
    by_mode: sumBy(ms.map((m) => m.by_mode), 'mode_name', 'net_minor'),
    takings: sumBy(ms.map((m) => m.takings), 'staff_id', 'net_minor'),
    by_date: [...byDate.values()],
    fiscal: mergeFiscal(ms),
  };
}

/** ⚠️ 07 v0.9.13 FB-O1: Σ per kind when every day carries the split (one authority); a day without it → null ("—"). */
export function mergeFiscal(ms: ReadonlyArray<Sums['money']>): OwnerFiscalSplit | null {
  if (ms.length === 0 || ms.some((m) => m.fiscal === undefined)) return null;
  const fs = ms.map((m) => m.fiscal!);
  const f = (k: Exclude<keyof (typeof fs)[number], 'authority'>) => fs.reduce((a, x) => a + x[k], 0);
  return {
    authority: fs[0]!.authority,
    sent_gross_minor: f('sent_gross_minor'),
    sent_tax_minor: f('sent_tax_minor'),
    system_only_gross_minor: f('system_only_gross_minor'),
    system_only_tax_minor: f('system_only_tax_minor'),
    sent_later_gross_minor: f('sent_later_gross_minor'),
    sent_later_tax_minor: f('sent_later_tax_minor'),
  };
}

/** v0.9.6 Q07-1 (08 Food cost's rule): 'costed' only when both are, 'no_recipe' only when both are, else 'partial'. */
export function combineItemStatus(a: OwnerItemStatus, b: OwnerItemStatus): OwnerItemStatus {
  return a === b ? a : 'partial';
}

function mergeItems(docs: readonly OwnerDayAnyVersion[]): MergedOwnerDays['items'] {
  const lists = section(docs, 'items');
  if (lists === null) return null;
  // G-5: Food cost's row key, `line_kind` + the item or deal id (an item and an option child may share an id)
  const byId = new Map<string, Sums['items'][number]>();
  for (const list of lists) {
    for (const it of list) {
      const key = `${it.line_kind}\u0000${'deal_id' in it ? it.deal_id : it.item_id}`;
      const cur = byId.get(key);
      if (cur === undefined) byId.set(key, { ...it });
      else {
        cur.units += it.units;
        cur.sales_minor += it.sales_minor;
        cur.cost_minor += it.cost_minor;
        cur.uncosted_units += it.uncosted_units;
        if ('weighed' in it && it.weighed === true && 'item_id' in cur) cur.weighed = true; // v0.9.5 (Q07-23): any doc says so
        cur.status = combineItemStatus(cur.status, it.status); // v0.9.6 Q07-1: Food cost's rule
      }
    }
  }
  return [...byId.values()];
}

/** Q07-1, Q07-9: coverage weighted by each doc's revenue, with Food cost's rounding (one doc → its own figure). */
function mergeItemsMeta(docs: readonly OwnerDayAnyVersion[]): OwnerItemsMeta | null {
  const all = section(docs, 'items_meta') as OwnerItemsMeta[] | null; // section() returns null when any doc lacks it
  if (all === null) return null;
  let weighted = 0n;
  let revenue = 0n;
  let open_units = 0;
  for (const m of all) {
    weighted += BigInt(m.coverage_bp) * BigInt(m.revenue_minor);
    revenue += BigInt(m.revenue_minor);
    open_units += m.open_units;
  }
  return { coverage_bp: coverageBp(weighted, revenue * 10_000n), revenue_minor: Number(revenue), open_units };
}

/** 02q X-10a: a day without phones has none, and that is no gap. */
function mergeQr(docs: readonly OwnerDayAnyVersion[]): OwnerQr | null {
  const all = docs.flatMap((d) => (d.sums.qr == null ? [] : [d.sums.qr]));
  if (all.length === 0) return null;
  const pairs = new Map<string, OwnerSuggestion>();
  for (const s of all.flatMap((q) => q.suggestions ?? [])) {
    const key = JSON.stringify([s.from_item_id, s.item_id]);
    const p = pairs.get(key);
    pairs.set(key, p === undefined ? { ...s } : { ...p, shown: p.shown + s.shown, units: p.units + s.units, sales_minor: p.sales_minor + s.sales_minor });
  }
  const suggestions = [...pairs.values()].sort((a, b) => b.sales_minor - a.sales_minor || b.shown - a.shown);
  return { rounds: all.reduce((n, q) => n + q.rounds, 0), sales_minor: all.reduce((n, q) => n + q.sales_minor, 0), ...(suggestions.length === 0 ? {} : { suggestions }) };
}

function mergeLeaks(docs: readonly OwnerDayAnyVersion[]): MergedOwnerDays['leaks'] {
  const all = section(docs, 'leaks');
  if (all === null) return null;
  const out = Object.create(null) as Record<OwnerLeakKind, OwnerVoidLeak>;
  for (const kind of OWNER_LEAK_KINDS) {
    const m: OwnerVoidLeak = { value_minor: 0, count: 0, by_requester: rec(), by_approver: rec(), by_reason: rec(), unattributed_minor: 0 };
    for (const leaks of all) {
      const l = leaks[kind] as OwnerVoidLeak;
      m.value_minor += l.value_minor;
      m.count += l.count;
      addRec(m.by_requester, l.by_requester);
      addRec(m.by_approver, l.by_approver);
      addRec(m.by_reason, l.by_reason);
      m.unattributed_minor += l.unattributed_minor;
      if (l.after_print_count !== undefined) m.after_print_count = (m.after_print_count ?? 0) + l.after_print_count;
      if (l.after_print_minor !== undefined) m.after_print_minor = (m.after_print_minor ?? 0) + l.after_print_minor;
    }
    out[kind] = m;
  }
  return out as Sums['leaks'];
}

function mergeEvidence(docs: readonly OwnerDayAnyVersion[]): MergedOwnerDays['evidence'] {
  const all = section(docs, 'evidence');
  if (all === null) return null;
  const out = Object.create(null) as Record<OwnerLeakKind, OwnerEvidence[]>;
  for (const kind of OWNER_LEAK_KINDS) {
    const rows = all.flatMap((e) => e[kind] as OwnerEvidence[]);
    rows.sort((a, b) => b.at - a.at || (a.ref < b.ref ? 1 : a.ref > b.ref ? -1 : 0));
    out[kind] = rows.slice(0, OWNER_VIEW_ROWS_MAX);
  }
  return out as Sums['evidence'];
}

function mergeCash(docs: readonly OwnerDayAnyVersion[]): MergedOwnerDays['cash'] {
  const all = section(docs, 'cash');
  if (all === null) return null;
  const shifts = all.flatMap((c) => c.shifts);
  shifts.sort((a, b) => (b.opened_at ?? -Infinity) - (a.opened_at ?? -Infinity) || (a.shift_id < b.shift_id ? 1 : -1));
  return { shifts: shifts.slice(0, OWNER_VIEW_ROWS_MAX) };
}

function mergeWaste(docs: readonly OwnerDayAnyVersion[]): MergedOwnerDays['waste'] {
  const all = section(docs, 'waste');
  if (all === null) return null;
  const by_reason = rec();
  const by_item = rec();
  let unvalued = 0;
  for (const w of all) {
    addRec(by_reason, w.by_reason);
    addRec(by_item, w.by_item);
    unvalued += w.unvalued_count ?? 0;
  }
  return unvalued > 0 ? { by_reason, by_item, unvalued_count: unvalued } : { by_reason, by_item }; // G-7
}

const NAME_GROUPS = ['staff', 'items', 'stock_items', 'categories', 'tables', 'discount_reasons'] as const;

/** Union of name maps; a later map wins (callers pass oldest first). */
export function unionNames(maps: readonly OwnerNames[]): OwnerNames {
  const out = Object.create(null) as Record<keyof OwnerNames, Record<string, string>>;
  for (const g of NAME_GROUPS) {
    const r = Object.create(null) as Record<string, string>;
    for (const m of maps) for (const k of Object.keys(m[g])) r[k] = m[g][k]!;
    out[g] = r;
  }
  return out as OwnerNames;
}

/** §3.6: merge any set of session docs (one date or a range) of one branch. */
export function mergeOwnerDays(input: readonly OwnerDayAnyVersion[]): MergedOwnerDays {
  if (input.length === 0) throw new Error('mergeOwnerDays: no docs');
  const docs = [...input].sort((a, b) => b.meta.open_seq - a.meta.open_seq); // newest first
  const newest = docs[0]!;
  const dates = [...new Set(docs.map((d) => d.meta.business_date))].sort();
  const open = docs.find((d) => !d.meta.closed && d.live != null) ?? null;
  return {
    dates,
    sessions: docs.map((d) => ({
      business_day_id: d.meta.business_day_id,
      business_date: d.meta.business_date,
      weekday: d.meta.weekday,
      open_seq: d.meta.open_seq,
      opened_at: d.meta.opened_at,
      closed_at: d.meta.closed_at,
      closed: d.meta.closed,
      z_no: d.meta.z_no,
      schema_version: d.schema_version,
    })),
    branch_id: newest.meta.branch_id,
    weekday: newest.meta.weekday,
    utc_offset_ms: newest.meta.utc_offset_ms,
    money: mergeMoney(docs, dates),
    items: mergeItems(docs),
    items_meta: mergeItemsMeta(docs),
    qr: mergeQr(docs),
    leaks: mergeLeaks(docs),
    evidence: mergeEvidence(docs),
    cash: mergeCash(docs),
    waste: mergeWaste(docs),
    names: unionNames([...docs].reverse().map((d) => d.meta.names)),
    live: open?.live ?? null,
    open_business_day_id: open?.meta.business_day_id ?? null,
  };
}
