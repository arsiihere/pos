// ⚠️ 13 v1.0 row D-1 (01d v1.3.43 §5.4): v6–v9 keep the permission list they were stored with (frozen here, the
// D46 rule); AlertRaised v10 carries its own frozen list, which adds 13's and 12's keys.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { latestVersion, parseEvent } from '../../index.js';
import { payloadSchema } from '../../registry.js';
import { ALERT_RAISED_PERMISSIONS_V6_V9 } from './AlertRaised.v6.js';
import { ALERT_RAISED_PERMISSIONS_V10 } from './AlertRaised.v10.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url)), 'utf8')) as Record<string, unknown>;

const NEW_KEYS = ['edit-customer', 'blacklist-customer', 'dispatch-delivery', 'deliver-orders', 'settle-rider-cash'];

function accepts(version: number, permission: string): boolean {
  const base = fixture('AlertRaised.v9.json').payload as Record<string, unknown>;
  const request = {
    answers: ['approve', 'reject'], right_mode: 'holders', base_permission: permission, range_permission: permission,
    approver_role_ids: [], receiver_staff_id: null, needs_pin: 'always',
  };
  const results = [
    { ...base, target: { kind: 'permission', permission } },
    { ...base, family: 'urgent', request },
  ].map((p) => payloadSchema('AlertRaised', version).safeParse(p).success);
  if (new Set(results).size !== 1) throw new Error(`v${version} '${permission}': fields disagree ${JSON.stringify(results)}`);
  return results[0]!;
}

const V6_V9 = [
  'void-item', 'move-item-to-stock', 'mark-item-returned', 'apply-discount', 'apply-refund', 'apply-comp', 'reopen-bill',
  'edit-menu', 'view-reports', 'take-order-anywhere', 'boost-order', 'approve-void', 'force-release-table-lock',
  'reprint-ticket', 'view-audit-log', 'manage-roles', 'manage-staff', 'manage-devices', 'access-hub-admin', 'manage-stock',
  'manage-stations', 'mark-served', 'take-order', 'clean-table', 'set-line-weight', 'manage-zone-stock',
  'view-customer-contact', 'run-pass', 'take-payment', 'manage-own-shift', 'close-shift-for-others', 'skip-blind-count',
  'record-petty-cash', 'remove-service-charge', 'close-business-day', 'open-cash-drawer', 'remove-comp',
  'close-without-buyer-id', 'manage-fiscal-settings', 'hand-over-unpaid', 'receive-stock', 'record-waste',
  'count-inventory', 'close-daily-sheet', 'reverse-inventory-entry',
];

describe('[13 v1.0 row D-1, #26] AlertRaised permission lists', () => {
  it('v6–v9 store the frozen list (the 45 permissions of 2026-12-18)', () => {
    expect([...ALERT_RAISED_PERMISSIONS_V6_V9]).toEqual(V6_V9);
  });

  it("v10's frozen list is v6–v9 plus 13's and 12's five keys", () => {
    expect(latestVersion('AlertRaised')).toBe(13); // ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect([...ALERT_RAISED_PERMISSIONS_V10]).toEqual([...V6_V9, ...NEW_KEYS]);
  });

  it('a stored v9 upcasts to v10 unchanged (identity)', () => {
    const stored = fixture('AlertRaised.v9.json');
    const up = parseEvent(stored);
    expect(up.schema_version).toBe(13); // ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(up.payload).toEqual(stored.payload);
  });

  it('only v10 accepts the new keys in target, base_permission and range_permission; v6–v9 refuse them', () => {
    for (const key of NEW_KEYS) {
      expect(accepts(10, key), key).toBe(true);
      for (const v of [6, 7, 8, 9]) expect(accepts(v, key), `v${v} ${key}`).toBe(false);
    }
    expect(accepts(10, 'take-payment')).toBe(true);
  });
});
