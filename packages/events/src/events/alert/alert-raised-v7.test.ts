// ⚠️ 01d v1.3.13 DN-4 (05 v1.0.41 DB-7, owner R5; Foundation D46): AlertDetailsBase + total, percent_bp; AlertRaised
// v7 carries them; v4 – v6 stay over the frozen AlertDetailsBaseV4; v6 → v7 is the identity on `details`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AlertDetailsBaseV4, AlertDetailsBaseV5 as AlertDetailsBase } from '../../alerts.js'; // ⚠️ 01d v1.3.14 DN-7: v7 = the frozen V5
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;

/** The keys a version's `details` schema knows. */
function detailKeys(version: number): string[] {
  const shape = (payloadSchema('AlertRaised', version) as z.ZodObject<Record<string, z.ZodType>>).shape;
  const details = (shape['details'] as z.ZodNullable<z.ZodObject<Record<string, z.ZodType>>>).unwrap();
  return Object.keys(details.shape).sort();
}

describe('[01d v1.3.13 DN-4, 05 DB-7] AlertRaised v7: details + total, percent_bp', () => {
  it('[DN-4] the latest is v7; AlertDetailsBase = the frozen V4 + total + percent_bp', () => {
    expect(latestVersion('AlertRaised')).toBeGreaterThanOrEqual(7); // ⚠️ 01d v1.3.14 DN-7: v8 is the latest (alert-raised-v8.test.ts)
    expect(Object.keys(AlertDetailsBase.shape).sort()).toEqual([...Object.keys(AlertDetailsBaseV4.shape), 'total', 'percent_bp'].sort());
    expect(detailKeys(7)).toEqual(Object.keys(AlertDetailsBase.shape).sort()); // v7 over the frozen V5
    for (const v of [4, 5, 6]) expect(detailKeys(v), `v${v}`).toEqual(Object.keys(AlertDetailsBaseV4.shape).sort());
    expect(detailKeys(4)).not.toContain('total');
  });

  it('[DN-4] a stored v6 (with v4 details) upcasts unchanged to v7; a v7 discount card keeps total and percent_bp', () => {
    const v6 = fixture('AlertRaised.v6.json');
    const withDetails = { ...v6, payload: { ...(v6.payload as Record<string, unknown>), details: { amount: 28_600, reason: 'regular_customer', disposition: 'void.disposition.moved' } } };
    const up = parseEvent(withDetails);
    expect(up.schema_version).toBe(13); // ⚠️ 01d v1.3.14 DN-7: a stored v6 upcasts through v7 to the latest, v8; 01d v1.3.15 DN-8: then v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(up.payload).toEqual(withDetails.payload);
    const v7 = fixture('AlertRaised.v7.json');
    const details = { amount: 28_600, total: 662_400, percent_bp: 432, reason: 'regular_customer', identifier: 'T4' };
    expect(parseEvent({ ...v7, payload: { ...(v7.payload as Record<string, unknown>), details } }).payload.details).toEqual(details);
    // the frozen v6 shape strips the new keys (F D46: a v6 never carried them)
    expect((payloadSchema('AlertRaised', 6).parse({ ...(v6.payload as Record<string, unknown>), details }) as { details: unknown }).details).toEqual({ amount: 28_600, reason: 'regular_customer', identifier: 'T4' });
  });

  it('[DN-4] total ≥ 0 and percent_bp 0 … 10 000, integers', () => {
    const base = fixture('AlertRaised.v7.json').payload as Record<string, unknown>;
    const ok = (details: Record<string, unknown>) => payloadSchema('AlertRaised', 7).safeParse({ ...base, details }).success;
    expect(ok({ total: 0, percent_bp: 0 })).toBe(true);
    expect(ok({ total: 1, percent_bp: 10_000 })).toBe(true);
    expect(ok({ total: -1 })).toBe(false);
    expect(ok({ percent_bp: 10_001 })).toBe(false);
    expect(ok({ percent_bp: 4.3 })).toBe(false);
  });
});
