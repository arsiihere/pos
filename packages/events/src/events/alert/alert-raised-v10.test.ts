// ⚠️ 13 v1.0 row D-1 (01d v1.3.43 §5.4): v6–v9 keep the permission list they were stored with (frozen here, the
// D46 rule); AlertRaised v10 carries its own frozen list, which adds 13's and 12's keys.
import { describe, expect, it } from 'vitest';
import { ALERT_RAISED_PERMISSIONS_V6_V9 } from './AlertRaised.v6.js';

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
});
