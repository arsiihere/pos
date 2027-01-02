// ⚠️ 03b v1.0.55 rows KR4-3, KR4-5 (F D46): AlertRaised v13 adds `details.late_since_ms`, `late_more` and `late_why` for the
// late dish on a notice; v11 and v12 keep the details shape they were stored with (AlertDetailsBaseV7).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;
const withLate = (late: object) => ({ ...(fixture('AlertRaised.v12.json').payload as Record<string, unknown>), details: { item: 'Karahi', minutes_late: 8, ...late } });

describe('[03b v1.0.55 KR4-5] AlertRaised v13', () => {
  it('is the latest; a stored v12 upcasts to v13 unchanged', () => {
    expect(latestVersion('AlertRaised')).toBe(13);
    const stored = fixture('AlertRaised.v12.json');
    const up = parseEvent(stored);
    expect(up.schema_version).toBe(13);
    expect(up.payload).toEqual(stored.payload);
  });

  it('only v13 keeps the late dish fields; v11 and v12 never store them', () => {
    const late = { late_since_ms: 1, late_more: 2, late_why: 'not_served' };
    const at13 = payloadSchema('AlertRaised', 13).safeParse(withLate(late));
    expect(at13.success && (at13.data as { details: object }).details).toMatchObject(late);
    for (const bad of [{ late_more: 0 }, { late_why: 'press_start' }, { late_since_ms: 1.5 }]) expect(payloadSchema('AlertRaised', 13).safeParse(withLate(bad)).success).toBe(false);
    for (const v of [11, 12]) {
      const parsed = payloadSchema('AlertRaised', v).safeParse(withLate(late));
      for (const key of Object.keys(late)) expect(parsed.success && key in (parsed.data as { details: object }).details, `v${v} ${key}`).toBe(false);
    }
  });
});
