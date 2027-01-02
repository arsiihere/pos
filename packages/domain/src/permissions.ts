import type { ScreenKey } from './screens.js';

export const PERMISSIONS = [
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
  // ⚠️ Changed by 03b v1.0.1 B-1 (01b v1.8): run the Pass (kitchen group, scope branch; defaults Owner, Manager, Cook).
  'run-pass',
  // ⚠️ Changed by 05 (row B-1), 01b v1.10 §3.3, §4.2: eleven permissions in group `bills` (05 Billing).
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
  // ⚠️ Changed by 01b v1.12 B-5 (OR-7; 02b v1.0.25 §3.7a): approve handing over an unpaid takeaway / parking order
  // (02b's `hand_over_unpaid` holders right; group orders, scope branch, allowed-only, listed-only). Persisted alert
  // permission enums carry it from AlertRaised v6 on (01d v1.3.7 §5.4; v1–v5 are frozen without it).
  'hand-over-unpaid',
  // ⚠️ Changed by 08d v1.0 (row B-1; 01b §3.3, §4.2): the A-item daily sheet (08 Part D S15). Group menu_stock, scope
  // branch, allowed-only; defaults Owner + Manager (Manager = all but MANAGER_EXCLUDED). `reverse-inventory-entry` is
  // "Undo own entries" (the handler narrows it, S19); `close-daily-sheet` is listed-only (05a row D-1).
  'receive-stock',
  'record-waste',
  'count-inventory',
  'close-daily-sheet',
  'reverse-inventory-entry',
  // ⚠️ Changed by 13 v1.0 (row B-1, 01b v1.20): customers (group orders, scope branch, allowed-only; blacklist-customer
  // listed-only) and 12 Delivery's three keys (12 v1.3 row B-1), so AlertRaised v10's frozen list is real (C3-8).
  'edit-customer',
  'blacklist-customer',
  'dispatch-delivery',
  'deliver-orders',
  'settle-rider-cash',
  // ⚠️ Changed by 12 v1.5 (row DR-5, 01b v1.21): pause a delivery area (group orders, scope branch, allowed-only;
  // defaults Owner + Manager). Allowed-only, so never in an approval alert (AlertRaised v10's frozen list is unchanged).
  'pause-delivery-area',
  // ⚠️ Changed by 05 v1.0.101 (rows FB-5, FB-10; 01b v1.22 FB-P1, FB-P2): "Final bill" over a Final-with-authority
  // default, and sending a Final bill to the authority later. Group bills, scope branch, **approvable** (05-Q2); defaults
  // Owner + Manager. No command asks for either yet (FB-1 / FB-10 land with the close change): when one does, the
  // approval alert needs a new AlertRaised permission list (v11 keeps v10's frozen list).
  'close-bill-system-only',
  'fiscalize-invoice-later',
  // ⚠️ Changed by 14 v0.3 (row R-1, 01b v1.23): suppliers and khata, given by the `suppliers` screen (P-43). Group bills,
  // scope branch, allowed-only; defaults Owner + Manager. Never in an approval alert (its frozen lists are unchanged).
  'manage-suppliers',
  // ⚠️ Changed by 15 v0.3 (row R-1, O-36): order goods, given by the `inventory` screen beside its five. Group menu_stock,
  // scope branch, allowed-only; defaults Owner + Manager. It sees rates, never what is owed.
  'order-stock',
  // ⚠️ Changed by 21 v0.6 (R-23, 01b v1.28 CO-1): change the type of an order or move dishes; given by five screens only,
  // never by a role (SCREEN_ONLY_PERMISSIONS). Group orders, scope branch.
  'change-order',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(x: string): x is Permission {
  return (PERMISSIONS as readonly string[]).includes(x);
}

export function assertKnownPermissions(declared: Iterable<string>): void {
  for (const name of declared) {
    if (!isPermission(name)) throw new Error(`Unknown permission: ${name}`);
  }
}

// 01b §3.3 (B2): scopes a grant may carry, and which scopes each permission accepts.
export type Scope = 'branch' | 'own_tables' | 'my_floors' | 'my_team' | 'my_stations' | 'my_zones';

export const SCOPES: readonly Scope[] = ['branch', 'own_tables', 'my_floors', 'my_team', 'my_stations', 'my_zones'];

const WIDER_SCOPES: Partial<Record<Permission, readonly Scope[]>> = {
  'take-order-anywhere': ['branch', 'my_floors'],
  'force-release-table-lock': ['branch', 'my_floors'],
  'approve-void': ['branch', 'my_team'],
  'manage-stock': ['branch', 'my_stations'],
  'manage-stations': ['branch', 'my_stations'],
  'mark-served': ['branch', 'own_tables', 'my_floors'],
  // 01b v1.7 §3.3 (B-1..B-5; 02a v1.0 B-1; 02b v1.0 B-1..B-5)
  'take-order': ['branch', 'my_floors', 'own_tables'],
  'boost-order': ['branch', 'own_tables', 'my_floors'],
  'mark-item-returned': ['branch', 'own_tables', 'my_floors'],
  'manage-zone-stock': ['branch', 'my_zones'],
  'view-customer-contact': ['branch', 'my_floors', 'own_tables'],
  // ⚠️ Changed by 05 (row B-1), 01b v1.10 §3.3: the other ten bills permissions take `branch` only.
  'take-payment': ['branch', 'my_floors', 'own_tables'],
};

export const PERMISSION_SCOPES: Record<Permission, readonly Scope[]> = Object.fromEntries(
  PERMISSIONS.map((permission) => [permission, WIDER_SCOPES[permission] ?? ['branch']]),
) as Record<Permission, readonly Scope[]>;

// 01b §4.2: browser-safe catalogue for the roles editor; labels are client strings `perm.<key>`.
export type PermissionGroup = 'orders' | 'kitchen' | 'bills' | 'menu_stock' | 'people' | 'reports';

const GROUPS: Record<Permission, PermissionGroup> = {
  'void-item': 'orders',
  'move-item-to-stock': 'kitchen',
  'mark-item-returned': 'kitchen',
  'apply-discount': 'bills',
  'apply-refund': 'bills',
  'apply-comp': 'bills',
  'reopen-bill': 'bills',
  'edit-menu': 'menu_stock',
  'view-reports': 'reports',
  'take-order-anywhere': 'orders',
  'boost-order': 'orders',
  'approve-void': 'orders',
  'force-release-table-lock': 'orders',
  'reprint-ticket': 'kitchen',
  'view-audit-log': 'reports',
  'manage-roles': 'people',
  'manage-staff': 'people',
  'manage-devices': 'people',
  'access-hub-admin': 'people',
  'manage-stock': 'menu_stock',
  'manage-stations': 'kitchen',
  'mark-served': 'orders',
  'take-order': 'orders',
  'clean-table': 'orders',
  'set-line-weight': 'orders',
  'manage-zone-stock': 'orders',
  'view-customer-contact': 'orders',
  'run-pass': 'kitchen',
  // ⚠️ Changed by 05 (row B-1), 01b v1.10 §4.2
  'take-payment': 'bills',
  'manage-own-shift': 'bills',
  'close-shift-for-others': 'bills',
  'skip-blind-count': 'bills',
  'record-petty-cash': 'bills',
  'remove-service-charge': 'bills',
  'close-business-day': 'bills',
  'open-cash-drawer': 'bills',
  'remove-comp': 'bills',
  'close-without-buyer-id': 'bills',
  'manage-fiscal-settings': 'bills',
  // ⚠️ Changed by 01b v1.12 B-5 (§4.2): scope `branch` only (the default)
  'hand-over-unpaid': 'orders',
  // ⚠️ Changed by 08d v1.0 (row B-1): scope `branch` only (the default)
  'receive-stock': 'menu_stock',
  'record-waste': 'menu_stock',
  'count-inventory': 'menu_stock',
  'close-daily-sheet': 'menu_stock',
  'reverse-inventory-entry': 'menu_stock',
  // ⚠️ Changed by 13 v1.0 (row B-1) / 12 v1.3 (row B-1): scope `branch` only (the default)
  'edit-customer': 'orders',
  'blacklist-customer': 'orders',
  'dispatch-delivery': 'orders',
  'deliver-orders': 'orders',
  'settle-rider-cash': 'bills',
  // ⚠️ Changed by 12 v1.5 (row DR-5): scope `branch` only (the default)
  'pause-delivery-area': 'orders',
  // ⚠️ Changed by 05 v1.0.101 (rows FB-5, FB-10): scope `branch` only (the default)
  'close-bill-system-only': 'bills',
  'fiscalize-invoice-later': 'bills',
  // ⚠️ Changed by 14 v0.3 (row R-1): scope `branch` only (the default)
  'manage-suppliers': 'bills',
  // ⚠️ Changed by 15 v0.3 (row R-1): scope `branch` only (the default)
  'order-stock': 'menu_stock',
  // ⚠️ Changed by 21 v0.6 (R-23): scope `branch` only (the default)
  'change-order': 'orders',
};

export const PERMISSION_CATALOGUE: readonly { key: Permission; group: PermissionGroup; scopes: readonly Scope[] }[] =
  PERMISSIONS.map((key) => ({ key, group: GROUPS[key], scopes: PERMISSION_SCOPES[key] }));

// ⚠️ Changed by 04 (row B-2), 01b v1.9 §3.3: permissions that can only be `allowed`, never `requires_approval`
// (owner OQ-A). The roles API refuses the grant (422) and the roles editor does not offer it.
// ⚠️ Changed by 05 (row B-1), 01b v1.10 §3.3: + seven bills permissions. The approvable bills permissions are
// apply-discount, remove-service-charge, reopen-bill, remove-comp, close-without-buyer-id, record-petty-cash
// (apply-refund stays, unused in the pilot): every permission not listed here may be `requires_approval`.
export const ALLOWED_ONLY_PERMISSIONS = [
  'move-item-to-stock',
  'take-payment',
  'manage-own-shift',
  'close-shift-for-others',
  'skip-blind-count',
  'close-business-day',
  'open-cash-drawer',
  'manage-fiscal-settings',
  // ⚠️ Changed by 01b v1.12 B-5 (§3.3, R2-M-3): an answer right; `requires_approval` makes no sense
  'hand-over-unpaid',
  // ⚠️ Changed by 08d v1.0 (row B-1; 08 Part D S15): no approval flow exists for the five inventory permissions
  'receive-stock',
  'record-waste',
  'count-inventory',
  'close-daily-sheet',
  'reverse-inventory-entry',
  // ⚠️ Changed by 13 v1.0 (row B-1) / 12 v1.3 (row B-1): no approval flow exists for these five
  'edit-customer',
  'blacklist-customer',
  'dispatch-delivery',
  'deliver-orders',
  'settle-rider-cash',
  // ⚠️ Changed by 12 v1.5 (row DR-5, 01b v1.21): allowed-only
  'pause-delivery-area',
  // ⚠️ Changed by 14 v0.3 (row R-1): allowed-only
  'manage-suppliers',
  // ⚠️ Changed by 15 v0.3 (row R-1): allowed-only
  'order-stock',
  // ⚠️ Changed by 21 v0.6 (R-23): allowed-only
  'change-order',
] as const satisfies readonly Permission[];

// 01b B17: stable handles of the default roles (roles.default_key).
// ⚠️ Changed by 01b v1.12 B-4 (OR-2; owner correction 2026-11-24): + pass, the dedicated person at the Pass point.
// ⚠️ Changed by 12 v1.3 (row B-1, 01b v1.20): + rider (holds deliver-orders, not dispatch-delivery; R-1)
export const DEFAULT_KEYS = ['owner', 'manager', 'cashier', 'order_taker', 'waiter', 'cook', 'pass', 'rider'] as const;
export type DefaultKey = (typeof DEFAULT_KEYS)[number];

// 05a §3.3: permissions usable only on a device whose access is `listed`, and money permissions an `everyone` device downgrades.
export const LISTED_ONLY_PERMISSIONS: readonly Permission[] = [
  'access-hub-admin',
  'manage-devices',
  'manage-staff',
  'manage-roles',
  'manage-fiscal-settings',
  'approve-void',
  'view-audit-log',
  // ⚠️ Changed by 05a v1.0.7 L-1 (OR-7; 02b TK-13): approving an unpaid hand-over is done on the manager's own listed device
  'hand-over-unpaid',
  // ⚠️ Changed by 05a v1.0.15 L-1 (13 v1.0 row L-1, owner 13-Q1): blacklisting is a manager act on their own listed device
  'blacklist-customer',
];

// ⚠️ Changed by 05a v1.0.6 §3.6 (08d row D-1): the `inventory` screen is hidden when the person holds none of these
// (after the mask), the five 08 Part D S15 permissions. ⚠️ 05a v1.0.16 (08 v1.4.5 S1b-1): on a device the screen gives them.
export const INVENTORY_PERMISSIONS = [
  'receive-stock',
  'record-waste',
  'count-inventory',
  'close-daily-sheet',
  'reverse-inventory-entry',
  'order-stock', // ⚠️ 15 v0.3 O-36
] as const satisfies readonly Permission[];

/** 05b: who sees Manager tools; one list for the shell and for the hub's check of the forms (17 v0.4 C-28). */
export const MANAGER_PERMISSIONS = ['view-reports', 'close-business-day', 'view-audit-log', 'manage-devices'] as const satisfies readonly Permission[];

/** ⚠️ 08 v1.4.5 S1b-1 (05a v1.0.16): what a device's screen gives everyone who signs in there; read by `SessionDirectory` only. */
export const SCREEN_PERMISSIONS: Partial<Record<ScreenKey, readonly Permission[]>> = {
  inventory: INVENTORY_PERMISSIONS,
  suppliers: ['manage-suppliers'], // ⚠️ 14 v0.3 P-43
  // ⚠️ 21 v0.6 R-23 (05a v1.0.22 CO-1): any one of the five gives it
  dine_in: ['change-order'],
  takeaway: ['change-order'],
  parking: ['change-order'],
  delivery: ['change-order'],
  cashier: ['change-order'],
};

/** ⚠️ 21 v0.6 R-23 (01b v1.28 CO-1): no role gives these (the roles API refuses the grant, no role page shows it); a person's "Never allow" still takes them away. */
export const SCREEN_ONLY_PERMISSIONS: readonly Permission[] = ['change-order'];

export const MONEY_PERMISSIONS: readonly Permission[] = [
  'void-item',
  'apply-discount',
  'apply-comp',
  'apply-refund',
  'reopen-bill',
];
