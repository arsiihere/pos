// ⚠️ 05 v1.0.103 row FB-13 (F D46): AlertRaised v12 widens the frozen permission list with close-bill-system-only and
// fiscalize-invoice-later (the approval rights of close_system_only / fiscalize_later); v10 / v11 keep theirs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';
import { ALERT_RAISED_PERMISSIONS_V10, ALERT_RAISED_PERMISSIONS_V12 } from './permission-lists.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;

const withTarget = (permission: string) => ({ ...(fixture('AlertRaised.v11.json').payload as Record<string, unknown>), target: { kind: 'permission', permission } });

describe('[05 v1.0.103 FB-13] AlertRaised v12', () => {
  it('a stored v11 upcasts to the latest (⚠️ 03b v1.0.55 KR4-5: v13) unchanged', () => {
    expect(latestVersion('AlertRaised')).toBe(13);
    const stored = fixture('AlertRaised.v11.json');
    const up = parseEvent(stored);
    expect(up.schema_version).toBe(13);
    expect(up.payload).toEqual(stored.payload);
  });

  it('the v12 list = v10 + close-bill-system-only, fiscalize-invoice-later', () => {
    expect([...ALERT_RAISED_PERMISSIONS_V12]).toEqual([...ALERT_RAISED_PERMISSIONS_V10, 'close-bill-system-only', 'fiscalize-invoice-later']);
  });

  it('only v12 accepts the two keys (the permission target arm; the request rights read the same list)', () => {
    for (const key of ['close-bill-system-only', 'fiscalize-invoice-later']) {
      expect(payloadSchema('AlertRaised', 12).safeParse(withTarget(key)).success, key).toBe(true);
      expect(payloadSchema('AlertRaised', 11).safeParse(withTarget(key)).success, key).toBe(false);
    }
    expect(payloadSchema('AlertRaised', 12).safeParse(withTarget('take-payment')).success).toBe(true);
  });
});
