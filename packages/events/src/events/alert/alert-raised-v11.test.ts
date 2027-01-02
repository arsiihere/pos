// ⚠️ 12 v1.5 row DR-13 (01d v1.3.45; F D46): AlertRaised v11 adds `details.entries` (≤ 2 `{ reason, at }`) for 12's
// blacklisted_cod card; v8 – v10 keep the details shape they were stored with (AlertDetailsBaseV6).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;

const withEntries = (entries: unknown) => ({ ...(fixture('AlertRaised.v10.json').payload as Record<string, unknown>), details: { reason: 'refused', entries } });

describe('[12 v1.5 DR-13, 01d v1.3.45] AlertRaised v11', () => {
  it('a stored v10 upcasts to the latest (v12, FB-13) unchanged', () => {
    expect(latestVersion('AlertRaised')).toBe(13); // ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    const stored = fixture('AlertRaised.v10.json');
    const up = parseEvent(stored);
    expect(up.schema_version).toBe(13); // ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(up.payload).toEqual(stored.payload);
  });

  it('only v11 accepts details.entries; at most 2; v8 – v10 refuse the key', () => {
    const two = [{ reason: 'refused', at: 1 }, { reason: 'not_found', at: 2 }];
    expect(payloadSchema('AlertRaised', 11).safeParse(withEntries(two)).success).toBe(true);
    expect(payloadSchema('AlertRaised', 11).safeParse(withEntries([...two, { reason: 'other', at: 3 }])).success).toBe(false);
    for (const v of [8, 9, 10]) {
      const parsed = payloadSchema('AlertRaised', v).safeParse(withEntries(two));
      // a frozen version either refuses the key or strips it: it never stores `entries`
      expect(parsed.success && (parsed.data as { details: { entries?: unknown } }).details.entries !== undefined, `v${v}`).toBe(false);
    }
  });
});
