// ⚠️ 13 v1.0 row D-1 (01d v1.3.43 §5.4; F D46): the frozen permission lists of AlertRaised v6–v9 and v10, kept in a
// file with no imports so alerts.ts (the live target schema) and the event versions can both read them without a cycle.

// ⚠️ Changed by 13 v1.0 (row D-1, 01d v1.3.43 §5.4): the list v6–v9 were stored with, frozen on 2026-12-18 (D46).
// A permission added later widens AlertRaised v10, never v6–v9.
export const ALERT_RAISED_PERMISSIONS_V6_V9 = [
  'void-item',
  'move-item-to-stock',
  'mark-item-returned',
  'apply-discount',
  'apply-refund',
  'apply-comp',
  'reopen-bill',
  'edit-menu',
  'view-reports',
  'take-order-anywhere',
  'boost-order',
  'approve-void',
  'force-release-table-lock',
  'reprint-ticket',
  'view-audit-log',
  'manage-roles',
  'manage-staff',
  'manage-devices',
  'access-hub-admin',
  'manage-stock',
  'manage-stations',
  'mark-served',
  'take-order',
  'clean-table',
  'set-line-weight',
  'manage-zone-stock',
  'view-customer-contact',
  'run-pass',
  'take-payment',
  'manage-own-shift',
  'close-shift-for-others',
  'skip-blind-count',
  'record-petty-cash',
  'remove-service-charge',
  'close-business-day',
  'open-cash-drawer',
  'remove-comp',
  'close-without-buyer-id',
  'manage-fiscal-settings',
  'hand-over-unpaid',
  'receive-stock',
  'record-waste',
  'count-inventory',
  'close-daily-sheet',
  'reverse-inventory-entry',
] as const;

// The v10 list: v6–v9's plus 13's two and 12's three keys. A permission added later widens v11, never v10.
export const ALERT_RAISED_PERMISSIONS_V10 = [
  ...ALERT_RAISED_PERMISSIONS_V6_V9,
  'edit-customer',
  'blacklist-customer',
  'dispatch-delivery',
  'deliver-orders',
  'settle-rider-cash',
] as const;

// ⚠️ Changed by 05 v1.0.103 (row FB-13, owner 2026-12-20): the v12 list — v10's plus 05's two Final bill keys, the
// approval permissions of the `close_system_only` and `fiscalize_later` request kinds. A later key widens v13.
export const ALERT_RAISED_PERMISSIONS_V12 = [...ALERT_RAISED_PERMISSIONS_V10, 'close-bill-system-only', 'fiscalize-invoice-later'] as const;
