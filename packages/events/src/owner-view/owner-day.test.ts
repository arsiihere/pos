import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import type { OwnerDay } from '@pos/domain';
import { OwnerDaySchemaV1 } from './owner-day.js';
import { ownerDayFixture } from './owner-day.fixture.js';

// 07 v0.9.2 §5.3 (OwnerDaySchemaV1, .strict()), §3.6 (IdKey; names never keys, C-2), T4 (schema half).
const parse = (doc: unknown) => OwnerDaySchemaV1.safeParse(doc);
/** Through JSON, as the ingest sees it: `__proto__` becomes an own key. */
const viaJson = (doc: unknown, edit: (text: string) => string) => JSON.parse(edit(JSON.stringify(doc))) as unknown;

describe('[07 §5.3] OwnerDaySchemaV1', () => {
  it('the domain type and the schema are the same type', () => {
    expectTypeOf<z.infer<typeof OwnerDaySchemaV1>>().toEqualTypeOf<OwnerDay>();
  });

  it('a full closed-session doc passes as is, and an open one with live', () => {
    const doc = ownerDayFixture();
    expect(parse(doc).data).toEqual(doc);
    const open = { ...doc, meta: { ...doc.meta, closed: false, closed_at: null, z_no: null }, live: { open_bills: [{ kind: 'no_bill', ref: 'seating:SE1', label: 'Table T4', opened_at: 1, due_minor: 0 }, { kind: 'bill', ref: 'bill:B9', label: '#12', opened_at: 2, due_minor: 4_500 }], flag_minutes: 90, to_verify: { count: 1, value_minor: 3_000, oldest_at: null }, fiscal: { pending: 2, acked: 5, rejected: 0 } } };
    expect(parse(open).success).toBe(true);
  });

  it('⚠️ [15 v0.4 T-26] with, without and with one of `buying` and `stock`; a name, a note or a phone has no place in them', () => {
    const from = { supplier_id: 'V1', deliveries: 1, unpriced: 0, amount_minor: 680_000, came_qty: 4000, good_qty: 3000, bad_charged_qty: 1000, back_minor: 0, let_off_minor: 0, bad_not_charged_qty: 0, last: { business_date: '2026-12-24', amount_minor: 680_000, qty: 4000 }, orders: 3, short: 1, late: 1, no_answer: 0 };
    const buying = { to: '2026-12-29', items: [{ stock_item_id: 'S1', stock_unit: 'g', no_supplier: 1, suppliers: [from] }] };
    const item = { stock_item_id: 'S1', stock_unit: 'g', there: 60_000, counted: '2026-12-28', used: 84_000, sale_days: 14 };
    const stock = { at: 1, dishes_left_out: 1, items: [item, { ...item, there: null, why: 'old', used: null, more_used: true }] };
    const day = ownerDayFixture();
    for (const keys of [{}, { buying }, { stock }, { buying, stock }]) expect(parse({ ...day, ...keys }).success).toBe(true);
    for (const more of [{ name: 'x' }, { note: 'x' }, { phone: 'x' }]) {
      expect(parse({ ...day, buying: { ...buying, items: [{ ...buying.items[0], suppliers: [{ ...from, ...more }] }] } }).success).toBe(false);
      expect(parse({ ...day, stock: { ...stock, items: [{ ...item, ...more }] } }).success).toBe(false);
    }
    expect(parse({ ...day, stock: { ...stock, items: [{ ...item, there: -1 }] } }).success).toBe(false);
  });

  it('⚠️ [08 v1.4.9 E6-2, test 85] with and without the deliveries (a hub on v1.4.8), strict at every level', () => {
    const line = { receipt_event_id: 'E1', line_no: 1, business_date: '2026-12-28', amount_minor: 80_000, qty_stock_units: 1_000, supplier: 'Ali' };
    const doc = { ...ownerDayFixture(), deliveries: { unpriced_receipts: 2, items: [{ stock_item_id: 'S1', stock_unit: 'g', newest: line, before: { ...line, receipt_event_id: 'E0', supplier: null }, before_same_supplier: false }, { stock_item_id: 'S2', stock_unit: 'piece', newest: line, before: null, before_same_supplier: false }] } };
    expect(parse(doc).data).toEqual(doc);
    expect(parse({ ...doc, deliveries: { unpriced_receipts: 0, items: [] } }).success).toBe(true);
    const [first] = doc.deliveries.items;
    for (const bad of [{ ...first, phone: '1' }, { ...first, newest: { ...line, note: 'x' } }, { ...first, newest: { ...line, supplier: '' } }, { ...first, newest: { ...line, qty_stock_units: 0 } }])
      expect(parse({ ...doc, deliveries: { unpriced_receipts: 0, items: [bad] } }).success).toBe(false);
  });

  it('⚠️ [16 K-T5] with the shortage, with null and without the key (an older hub); strict, at most five, whole rupees and paisa', () => {
    const top = { stock_item_id: 'S1', qty: 2_400, stock_unit: 'g', value_minor: 336_000 };
    const shortage = { closed_at: 9, items: 9, limits: { pct_bp: 300, value_minor: 50_000 }, value_minor: 336_000, count: 1, at_least: true, top: [{ ...top, at_least: true, unpriced: true, maybe_left_out: true }], unreliable: [{ stock_item_id: 'S2', reason: 'opening_used_after' }], under: 1 };
    const doc = { ...ownerDayFixture(), shortage };
    expect(parse(doc).data).toEqual(doc);
    expect(parse({ ...doc, shortage: null }).success).toBe(true);
    expect(parse(ownerDayFixture()).success).toBe(true);
    for (const bad of [{ note: 'x' }, { top: [{ ...top, name: 'x' }] }, { top: Array.from({ length: 6 }, () => top) }, { value_minor: 1.5 }, { value_minor: '336000' }, { at_least: false }, { unreliable: [{ stock_item_id: 'S2', reason: 'other' }] }, { unreliable: [{ stock_item_id: 'S2', reason: 'baseline', value_minor: 1 }] }])
      expect(parse({ ...doc, shortage: { ...shortage, ...bad } }).success, JSON.stringify(bad)).toBe(false);
  });

  it('[T4] a discount code "Eid-Offer" passes as a key; a payment mode "Card · HBL" passes as a value (C-2)', () => {
    const doc = ownerDayFixture();
    expect(doc.sums.leaks.discount.by_reason).toHaveProperty('Eid-Offer');
    expect(doc.sums.money.by_mode.map((m) => m.mode_name)).toContain('Card · HBL');
    expect(parse(doc).success).toBe(true);
  });

  it('[T4] a note fails: a free-text reason code, as a key and as an evidence value', () => {
    const doc = ownerDayFixture();
    const asKey = { ...doc, sums: { ...doc.sums, leaks: { ...doc.sums.leaks, return: { ...doc.sums.leaks.return, by_reason: { 'Customer said it was cold': 5_000 } } } } };
    expect(parse(asKey).success).toBe(false);
    const ev = { ...doc.sums.evidence.void[0], at: 1, ref: 'line:L1', label: 'Biryani × 1', value_minor: 1, requester_id: null, approver_id: null, reason_code: 'wrong order, guest upset' };
    expect(parse({ ...doc, sums: { ...doc.sums, evidence: { ...doc.sums.evidence, void: [ev] } } }).success).toBe(false);
    const discountNote = { ...doc, sums: { ...doc.sums, leaks: { ...doc.sums.leaks, discount: { ...doc.sums.leaks.discount, by_reason: { 'line\nbreak': 1 } } } } };
    expect(parse(discountNote).success).toBe(false); // the discount rule refuses control characters
  });

  it('[T4] __proto__ fails as any record key: staff, reason (discount or other), names', () => {
    const doc = ownerDayFixture();
    for (const [from, to] of [
      ['"ST_CASH":20000', '"__proto__":20000'],
      ['"Eid-Offer":20000', '"__proto__":20000'],
      ['"cold":5000', '"__proto__":5000'],
      ['"SI_RICE":"Rice"', '"__proto__":"Rice"'],
    ] as const) {
      const bad = viaJson(doc, (t) => t.replace(from, to));
      expect(JSON.stringify(bad), from).toContain('__proto__');
      expect(parse(bad).success, from).toBe(false);
    }
  });

  it('a name is never a key: a staff key with a space or a dot fails; an IdKey over 64 fails', () => {
    const doc = ownerDayFixture();
    expect(parse(viaJson(doc, (t) => t.replace('"ST_CASH":20000', '"Asma K":20000'))).success).toBe(false);
    expect(parse(viaJson(doc, (t) => t.replace('"SI_RICE":1500', '"a.b":1500'))).success).toBe(false);
    expect(parse(viaJson(doc, (t) => t.replace('"SI_RICE":1500', `"${'x'.repeat(65)}":1500`))).success).toBe(false);
  });

  it('strict: an unknown key fails at every level; generation / built_seq / as_of are not in the doc', () => {
    const doc = ownerDayFixture();
    for (const extra of [{ generation: 1 }, { built_seq: 9 }, { as_of: 1 }]) expect(parse({ ...doc, ...extra }).success).toBe(false);
    expect(parse({ ...doc, meta: { ...doc.meta, note: 'x' } }).success).toBe(false);
    expect(parse({ ...doc, sums: { ...doc.sums, money: { ...doc.sums.money, change_minor: 1 } } }).success).toBe(false); // N-8: no change memo
    const shift = { ...doc.sums.cash.shifts[0]!, note: 'short' };
    expect(parse({ ...doc, sums: { ...doc.sums, cash: { shifts: [shift] } } }).success).toBe(false);
  });

  it('formats: ref, a missing leak kind, 36 hours and 50 evidence rows at most, schema_version 1 only, money ints', () => {
    const doc = ownerDayFixture();
    const ev = doc.sums.evidence.discount[0]!;
    const withEv = (rows: unknown[]) => ({ ...doc, sums: { ...doc.sums, evidence: { ...doc.sums.evidence, discount: rows } } });
    expect(parse(withEv([{ ...ev, ref: 'invoice:X1' }])).success).toBe(false);
    expect(parse(withEv([{ ...ev, ref: 'bill:has space' }])).success).toBe(false);
    for (const k of ['line:L1', 'shift:SH1', 'audit:12', 'order:O1', 'bill:B1', 'seating:SE1']) expect(parse(withEv([{ ...ev, ref: k }])).success, k).toBe(true);
    expect(parse(withEv(Array.from({ length: 50 }, () => ev))).success).toBe(true);
    expect(parse(withEv(Array.from({ length: 51 }, () => ev))).success).toBe(false);
    const noWaste: Record<string, unknown> = { ...doc.sums.leaks };
    delete noWaste.waste;
    expect(parse({ ...doc, sums: { ...doc.sums, leaks: noWaste } }).success).toBe(false);
    const hours = (n: number) => ({ ...doc, sums: { ...doc.sums, money: { ...doc.sums.money, hours: Array.from({ length: n }, () => ({ sales_minor: 0, bills: 0 })) } } });
    expect(parse(hours(36)).success).toBe(true);
    expect(parse(hours(37)).success).toBe(false);
    expect(parse({ ...doc, schema_version: 2 }).success).toBe(false);
    expect(parse({ ...doc, sums: { ...doc.sums, money: { ...doc.sums.money, sales_minor: 1.5 } } }).success).toBe(false);
    expect(parse({ ...doc, meta: { ...doc.meta, business_date: '11-12-2026' } }).success).toBe(false);
  });

  it('[v0.9.3 G-7] waste.unvalued_count is optional, a count (whole, not negative)', () => {
    const doc = ownerDayFixture();
    const w = (u: unknown) => ({ ...doc, sums: { ...doc.sums, waste: { ...doc.sums.waste, unvalued_count: u } } });
    expect(parse(doc).success).toBe(true);
    expect(parse(w(3)).success).toBe(true);
    for (const bad of [-1, 1.5, '2']) expect(parse(w(bad)).success, String(bad)).toBe(false);
  });

  it('[Q07-40] money.taxes rows are the report lines: payment_class, tax_code, tax_profile_id, rate_bp, label, tax_minor', () => {
    const doc = ownerDayFixture();
    const t = (rows: unknown) => ({ ...doc, sums: { ...doc.sums, money: { ...doc.sums.money, taxes: rows } } });
    const line = { payment_class: 'digital', tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 500, label: 'GST 16%', tax_minor: 16_150 };
    expect(parse(t([line])).success).toBe(true);
    expect(parse(t([{ class: 'TC_FOOD', label: 'GST 16%', tax_minor: 1 }])).success).toBe(false); // the v0.9.3 row
    expect(parse(t([{ ...line, payment_class: 'card' }])).success).toBe(false);
    expect(parse(t([{ ...line, rate_bp: 5.5 }])).success).toBe(false);
  });

  it('[Q07-1, Q07-9] sums.items_meta is optional: coverage_bp 0..10 000, revenue and open units whole and not negative', () => {
    const doc = ownerDayFixture();
    const m = (v: unknown) => ({ ...doc, sums: { ...doc.sums, items_meta: v } });
    expect(parse(m({ coverage_bp: 9_250, revenue_minor: 40_000, open_units: 3 })).success).toBe(true);
    expect(parse(m({ coverage_bp: 0, revenue_minor: 0, open_units: 0 })).success).toBe(true);
    for (const bad of [
      { coverage_bp: 10_001, revenue_minor: 1, open_units: 0 },
      { coverage_bp: -1, revenue_minor: 1, open_units: 0 },
      { coverage_bp: 9_000.5, revenue_minor: 1, open_units: 0 },
      { coverage_bp: 9_000, revenue_minor: -1, open_units: 0 },
      { coverage_bp: 9_000, revenue_minor: 1, open_units: -1 },
      { coverage_bp: 9_000, revenue_minor: 1 },
      { coverage_bp: 9_000, revenue_minor: 1, open_units: 0, note: 'x' },
    ]) expect(parse(m(bad)).success, JSON.stringify(bad)).toBe(false);
  });

  it('[v0.9.2 A2, A3, A6, G-11; T30 schema part] utc_offset_ms; after_print on void only; open-bill ref + due_minor; fiscal.acked', () => {
    const doc = ownerDayFixture();
    const meta: Record<string, unknown> = { ...doc.meta };
    delete meta.utc_offset_ms;
    expect(parse({ ...doc, meta }).success).toBe(false);
    expect(parse({ ...doc, meta: { ...doc.meta, utc_offset_ms: -3.5 * 3_600_000 } }).success).toBe(true);
    // A2: optional on void; refused on any other kind
    const v = doc.sums.leaks.void;
    const { after_print_count: c, after_print_minor: m, ...plainVoid } = v;
    expect([c, m]).toEqual([1, 1_200]);
    expect(parse({ ...doc, sums: { ...doc.sums, leaks: { ...doc.sums.leaks, void: plainVoid } } }).success).toBe(true);
    expect(parse({ ...doc, sums: { ...doc.sums, leaks: { ...doc.sums.leaks, comp: { ...doc.sums.leaks.comp, after_print_count: 1 } } } }).success).toBe(false);
    const row = doc.sums.evidence.discount[0]!;
    expect(parse({ ...doc, sums: { ...doc.sums, evidence: { ...doc.sums.evidence, discount: [{ ...row, after_print: true }] } } }).success).toBe(false);
    expect(parse({ ...doc, sums: { ...doc.sums, evidence: { ...doc.sums.evidence, void: [{ ...doc.sums.evidence.void[0]!, after_print: 'yes' }] } } }).success).toBe(false);
    // A6, G-11
    const live = { open_bills: [{ kind: 'bill', ref: 'bill:B9', label: '#12', opened_at: 2, due_minor: 4_500 }], flag_minutes: 90, to_verify: { count: 0, value_minor: 0, oldest_at: null }, fiscal: { pending: 0, acked: 3, rejected: 0 } };
    expect(parse({ ...doc, live }).success).toBe(true);
    const bill = live.open_bills[0]!;
    for (const bad of [{ ...bill, ref: 'table:T4' }, { kind: bill.kind, ref: bill.ref, label: bill.label, opened_at: bill.opened_at }, { ...bill, due_minor: 1.5 }]) {
      expect(parse({ ...doc, live: { ...live, open_bills: [bad] } }).success, JSON.stringify(bad)).toBe(false);
    }
    expect(parse({ ...doc, live: { ...live, fiscal: { pending: 0, rejected: 0 } } }).success).toBe(false);
  });

  it('[G-5] items: an item row (item_id, its category) or a deal row (deal_id, category null), never both, never neither', () => {
    const doc = ownerDayFixture();
    expect(parse(doc).success).toBe(true);
    const [item, deal] = doc.sums.items as unknown as [Record<string, unknown>, Record<string, unknown>];
    const withItems = (rows: unknown[]) => ({ ...doc, sums: { ...doc.sums, items: rows } });
    expect(parse(withItems([{ ...item, line_kind: 'option_child' }])).success).toBe(true);
    expect(parse(withItems([{ ...item, deal_id: 'DL_FAMILY' }])).success).toBe(false);
    expect(parse(withItems([{ ...deal, category_id: 'CAT_MAIN' }])).success).toBe(false);
    expect(parse(withItems([{ ...deal, line_kind: 'item' }])).success).toBe(false);
    const neither: Record<string, unknown> = { ...item };
    delete neither.item_id;
    expect(parse(withItems([neither])).success).toBe(false);
  });

  it('[07 v0.9.5 §19, Q07-23] an item row may say weighed: true (shown as orders); only true, never on a deal', () => {
    const doc = ownerDayFixture();
    const [item, deal] = doc.sums.items as unknown as [Record<string, unknown>, Record<string, unknown>];
    const withItems = (rows: unknown[]) => ({ ...doc, sums: { ...doc.sums, items: rows } });
    expect(parse(withItems([{ ...item, weighed: true }])).success).toBe(true);
    expect(parse(withItems([{ ...item, weighed: false }])).success).toBe(false);
    expect(parse(withItems([{ ...deal, weighed: true }])).success).toBe(false);
  });
});
