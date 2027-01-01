// ⚠️ 01d v1.3.14 DN-7 (05 v1.0.46 DB-43, DB-44; lead 2026-11-29 DESK fix 3; Foundation D46): AlertDetailsBase +
// requester_discounts_today_minor / _count (the discount card) and counted_minor, expected_minor (the cash difference
// card; its reason and note are not alert details — 05 DB-44 ExplainDifference, H3-5); AlertRaised v8 carries them; v7 stays over the frozen
// AlertDetailsBaseV5; v7 → v8 is the identity on `details`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AlertDetailsBase, AlertDetailsBaseV5, AlertDetailsBaseV6, AlertDetailsBaseV7 } from '../../alerts.js';
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;

function detailKeys(version: number): string[] {
  const shape = (payloadSchema('AlertRaised', version) as z.ZodObject<Record<string, z.ZodType>>).shape;
  const details = (shape['details'] as z.ZodNullable<z.ZodObject<Record<string, z.ZodType>>>).unwrap();
  return Object.keys(details.shape).sort();
}

const NEW = ['requester_discounts_today_minor', 'requester_discounts_today_count', 'counted_minor', 'expected_minor'];

describe('[01d v1.3.14 DN-7, 05 DB-43, DB-44] AlertRaised v8: discount history and the counted cash on the card', () => {
  it('[DN-7] the latest is v8; AlertDetailsBase = the frozen V5 + the four keys; v7 keeps V5', () => {
    expect(latestVersion('AlertRaised')).toBe(13); // ⚠️ 13 v1.0 row D-1: v10; // ⚠️ 01d v1.3.15 DN-8: v9 is the latest now; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    // ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v8's details are the frozen V6 (today's AlertDetailsBase is V6 + entries, v11)
    expect(Object.keys(AlertDetailsBaseV6.shape).sort()).toEqual([...Object.keys(AlertDetailsBaseV5.shape), ...NEW].sort());
    expect(Object.keys(AlertDetailsBaseV7.shape).sort()).toEqual([...Object.keys(AlertDetailsBaseV6.shape), 'entries'].sort());
    // ⚠️ 03b v1.0.55 KR4-5: + the late dish (v13)
    expect(Object.keys(AlertDetailsBase.shape).sort()).toEqual([...Object.keys(AlertDetailsBaseV7.shape), 'late_since_ms', 'late_more', 'late_why'].sort());
    expect(detailKeys(8)).toEqual(Object.keys(AlertDetailsBaseV6.shape).sort());
    expect(detailKeys(7)).toEqual(Object.keys(AlertDetailsBaseV5.shape).sort());
    for (const k of NEW) expect(detailKeys(7)).not.toContain(k);
  });

  it('[DN-7] a stored v7 upcasts unchanged to v8; a v8 card keeps the new keys; the v7 shape strips them', () => {
    const v7 = fixture('AlertRaised.v7.json');
    const old = { ...v7, payload: { ...(v7.payload as Record<string, unknown>), details: { amount: 28_600, total: 662_400, percent_bp: 432, reason: 'regular_customer' } } };
    const up = parseEvent(old);
    expect(up.schema_version).toBe(13); // 01d v1.3.15 DN-8: through v8 to v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(up.payload).toEqual(old.payload);
    const v8 = fixture('AlertRaised.v8.json');
    const discount = { amount: 28_600, total: 662_400, percent_bp: 432, reason: 'regular_customer', identifier: 'T7', requester_discounts_today_minor: 57_100, requester_discounts_today_count: 2 };
    const variance = { amount: -55_000, counted_minor: 1_245_000, expected_minor: 1_300_000 };
    for (const details of [discount, variance]) expect(parseEvent({ ...v8, payload: { ...(v8.payload as Record<string, unknown>), details } }).payload.details).toEqual(details);
    expect((payloadSchema('AlertRaised', 7).parse({ ...(v7.payload as Record<string, unknown>), details: variance }) as { details: unknown }).details).toEqual({ amount: -55_000 });
  });

  it('[DN-7] integers; today’s amount, the count and counted ≥ 0, expected any sign; no note key (free text stays out of events, H3-5)', () => {
    const base = fixture('AlertRaised.v8.json').payload as Record<string, unknown>;
    const ok = (details: Record<string, unknown>) => payloadSchema('AlertRaised', 8).safeParse({ ...base, details }).success;
    expect(ok({ requester_discounts_today_minor: 0, requester_discounts_today_count: 0, counted_minor: 0, expected_minor: 0 })).toBe(true);
    expect(ok({ expected_minor: -5_000 })).toBe(true);
    expect(ok({ expected_minor: 1.5 })).toBe(false);
    for (const k of ['requester_discounts_today_minor', 'requester_discounts_today_count', 'counted_minor']) {
      expect(ok({ [k]: -1 }), k).toBe(false);
      expect(ok({ [k]: 1.5 }), k).toBe(false);
    }
    expect(Object.keys(AlertDetailsBase.shape)).not.toContain('note');
  });
});
