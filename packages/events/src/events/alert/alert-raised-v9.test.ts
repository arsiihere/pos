// ⚠️ 01d v1.3.15 DN-8 (05 v1.0.47 R-Q5, QA-7, F30): a request may name a beneficiary, stored with the request part;
// AlertRaised v9 carries `request.beneficiary_staff_id` (optional); v8 → v9 is the identity.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;

const REQUEST = {
  answers: ['approve', 'reject'],
  right_mode: 'holders',
  base_permission: 'close-shift-for-others',
  range_permission: null,
  approver_role_ids: [],
  receiver_staff_id: null,
  needs_pin: 'always',
};

describe('[01d v1.3.15 DN-8, 05 v1.0.47 QA-7, F30] AlertRaised v9: the request names its beneficiary', () => {
  it('[DN-8] the latest is v9; a stored v8 request upcasts unchanged (no beneficiary)', () => {
    expect(latestVersion('AlertRaised')).toBe(13); // ⚠️ 13 v1.0 row D-1: v10;; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    const v8 = fixture('AlertRaised.v8.json');
    const old = { ...v8, payload: { ...(v8.payload as Record<string, unknown>), request: REQUEST } };
    const up = parseEvent(old);
    expect(up.schema_version).toBe(13); // ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(up.payload).toEqual(old.payload);
  });

  it('[DN-8] v9 keeps beneficiary_staff_id; v8 strips it; an empty id is refused', () => {
    const v9 = fixture('AlertRaised.v9.json');
    const request = { ...REQUEST, beneficiary_staff_id: '01J000000000000000000IMRAN' };
    const parsed = parseEvent({ ...v9, payload: { ...(v9.payload as Record<string, unknown>), request } });
    expect((parsed.payload as { request: unknown }).request).toEqual(request);
    const base = v9.payload as Record<string, unknown>;
    expect((payloadSchema('AlertRaised', 8).parse({ ...base, request }) as { request: unknown }).request).toEqual(REQUEST);
    expect(payloadSchema('AlertRaised', 9).safeParse({ ...base, request: { ...REQUEST, beneficiary_staff_id: '' } }).success).toBe(false);
  });
});
