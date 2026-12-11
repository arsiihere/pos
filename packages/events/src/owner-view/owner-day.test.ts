import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import type { OwnerDay } from '@pos/domain';
import { OwnerDaySchemaV1 } from './owner-day.js';
import { ownerDayFixture } from './owner-day.fixture.js';

// 07 v0.9.1 §5.3 (OwnerDaySchemaV1, .strict()), §3.6 (IdKey; names never keys, C-2), T4 (schema half).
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
    const open = { ...doc, meta: { ...doc.meta, closed: false, closed_at: null, z_no: null }, live: { open_bills: [{ kind: 'no_bill', label: 'Table T4', opened_at: 1 }], flag_minutes: 90, to_verify: { count: 1, value_minor: 3_000, oldest_at: null }, fiscal: { pending: 2, rejected: 0 } } };
    expect(parse(open).success).toBe(true);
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
    for (const k of ['line:L1', 'shift:SH1', 'audit:12', 'order:O1', 'bill:B1']) expect(parse(withEv([{ ...ev, ref: k }])).success, k).toBe(true);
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
});
