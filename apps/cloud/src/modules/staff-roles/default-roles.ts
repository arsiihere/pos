import { PERMISSIONS, SCREEN_ONLY_PERMISSIONS, type DefaultKey, type Permission, type Scope } from '@pos/domain';

// 01b §6.15 (v1.7), B17: the default roles and their stable default_key. The only source file allowed to hold
// default role names (§3.8); everything else finds a default role by default_key.

export interface DefaultGrant {
  permission: Permission;
  grant_type: 'allowed' | 'requires_approval';
  approver_key?: DefaultKey;
  // Absent = `branch` (the column default).
  scope?: Scope;
}

export interface DefaultRole {
  default_key: DefaultKey;
  name: 'Owner' | 'Manager' | 'Cashier' | 'Order taker' | 'Waiter' | 'Cook' | 'Pass' | 'Rider';
  session_idle_ttl_ms: number;
  grants: readonly DefaultGrant[];
}

function allowed(permission: Permission, scope?: Scope): DefaultGrant {
  return scope === undefined ? { permission, grant_type: 'allowed' } : { permission, grant_type: 'allowed', scope };
}

function approvedByManager(permission: Permission): DefaultGrant {
  return { permission, grant_type: 'requires_approval', approver_key: 'manager' };
}

// ⚠️ Changed by 05 (row B-2), 01b v1.10 §6.15 (H6-13): Manager is "every permission but manage-roles" and that filter now
// also excludes the two Owner-only billing permissions.
// ⚠️ Changed by 13 v1.0 (row B-1; 12 v1.3 B-1, owner 12-Q26): + deliver-orders, so a Manager is never offered as a rider.
const MANAGER_EXCLUDED: readonly Permission[] = ['manage-roles', 'skip-blind-count', 'manage-fiscal-settings', 'deliver-orders'];

/** ⚠️ 21 v0.6 R-23 (01b v1.28 CO-1): what only a device's screen gives is in no role */
const GRANTABLE: readonly Permission[] = PERMISSIONS.filter((permission) => !SCREEN_ONLY_PERMISSIONS.includes(permission));

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  {
    default_key: 'owner',
    name: 'Owner',
    session_idle_ttl_ms: 3_600_000,
    grants: GRANTABLE.map((permission) => allowed(permission)),
  },
  {
    default_key: 'manager',
    name: 'Manager',
    session_idle_ttl_ms: 3_600_000,
    grants: GRANTABLE.filter((permission) => !MANAGER_EXCLUDED.includes(permission)).map((permission) => allowed(permission)),
  },
  {
    default_key: 'cashier',
    name: 'Cashier',
    session_idle_ttl_ms: 900_000,
    grants: [
      approvedByManager('apply-discount'),
      allowed('reprint-ticket'),
      // 02a v1.0 B-1 (01b v1.6): the counter takes orders and clears tables.
      allowed('take-order'),
      allowed('clean-table'),
      // 02b v1.0 B-1, B-5 (01b v1.7)
      allowed('set-line-weight'),
      approvedByManager('apply-comp'),
      allowed('view-customer-contact'),
      // ⚠️ Changed by 04 (row B-1), 01b v1.9: void with the Manager's approval; move-item-to-stock is allowed-only (B-2).
      approvedByManager('void-item'),
      allowed('move-item-to-stock'),
      // ⚠️ Changed by 05 (row B-2), 01b v1.10 §6.15: take-payment (branch), shift, drawer and petty cash allowed (the petty
      // limit still applies); discount, service-charge removal, reopen, comp removal need the Manager.
      allowed('take-payment'),
      allowed('manage-own-shift'),
      allowed('open-cash-drawer'),
      allowed('record-petty-cash'),
      approvedByManager('remove-service-charge'),
      approvedByManager('reopen-bill'),
      approvedByManager('remove-comp'),
      // ⚠️ 05 v1.0.114 BD-3 (owner 2026-12-31): skipping the buyer's details needs no approval by default.
      // Existing tenants get it from 0048_buyer_skip.sql.
      allowed('close-without-buyer-id'),
      // ⚠️ Changed by 01b v1.8.1 (owner ruling 2026-11-12, Q-23): the kiosk serves its counter takeaways.
      // Existing tenants get it from 0020_cashier_mark_served.sql (Q-34).
      allowed('mark-served'),
      // ⚠️ Changed by 01b v1.13 (owner 2026-11-28 Q7): "Customer is here — cook now" at the counter (was: not boost-order).
      // Existing tenants get it from 0024_cashier_boost_order.sql.
      allowed('boost-order'),
      // ⚠️ Changed by 13 v1.0 (row B-1, 01b v1.20): the counter keeps customer records up to date.
      // Existing tenants get it from 0034_customer_delivery_grants.sql.
      allowed('edit-customer'),
      // ⚠️ Changed by 12 v1.3 (row B-1, owner 12-Q26): the counter dispatches riders and settles their cash.
      // Existing tenants get them from 0035_rider_role.sql.
      allowed('dispatch-delivery'),
      allowed('settle-rider-cash'),
    ],
  },
  {
    default_key: 'order_taker',
    name: 'Order taker',
    session_idle_ttl_ms: 900_000,
    grants: [
      allowed('mark-served'),
      allowed('mark-item-returned'),
      allowed('take-order'),
      allowed('clean-table'),
      allowed('boost-order'),
      allowed('view-customer-contact', 'own_tables'),
      approvedByManager('apply-comp'),
      // ⚠️ Changed by 04 (row B-1), 01b v1.9: as Cashier.
      approvedByManager('void-item'),
      allowed('move-item-to-stock'),
      // ⚠️ Changed by 05 (row B-2), 01b v1.10 §6.15
      allowed('take-payment', 'own_tables'),
      allowed('manage-own-shift'),
      // ⚠️ 05 v1.0.114 BD-3: whoever takes a payment can skip the buyer's details (0048_buyer_skip.sql)
      allowed('close-without-buyer-id'),
    ],
  },
  // 02a v1.0 B-1: clean-table, not take-order (D-12).
  { default_key: 'waiter', name: 'Waiter', session_idle_ttl_ms: 300_000, grants: [allowed('mark-served'), allowed('clean-table')] },
  // ⚠️ Changed by 03b v1.0.1 B-1 (01b v1.8): run-pass, and reprint-ticket for the Pass card reprint (03c R-6);
  // overrides M29 / B17 "Cook has no permissions". Existing tenants are re-seeded (R29, G-5: no migration).
  { default_key: 'cook', name: 'Cook', session_idle_ttl_ms: 300_000, grants: [allowed('run-pass'), allowed('reprint-ticket')] },
  // ⚠️ Changed by 01b v1.12 B-4 (OR-2; owner correction 2026-11-24; 03b v1.0.16 §3.4 "Handed to customer"): the dedicated
  // person who runs the Pass point (a sign-in role); Cook is unchanged (no mark-served). Existing tenants get it from
  // 0022_takeaway_role_grants.sql (§5.1c).
  {
    default_key: 'pass',
    name: 'Pass',
    // ⚠️ Changed by 01b v1.15 (owner 2026-11-29 QA-R4, R4-1): 30 min (was 5); never idle while the Pass has an open bag
    // (the hub's hold, 03b v1.0.22 §3.4a). Existing tenants: 0025_pass_role_idle.sql.
    session_idle_ttl_ms: 1_800_000,
    grants: [allowed('run-pass'), allowed('mark-served'), allowed('reprint-ticket')],
  },
  // ⚠️ Changed by 12 v1.3 (row B-1, R-1; owner 12-Q23, 12-Q26): the rider — deliver-orders only, so the dispatch picker
  // offers them (holds deliver-orders, not dispatch-delivery). Idle 4 h, the roles_idle cap. Existing tenants: 0035_rider_role.sql.
  { default_key: 'rider', name: 'Rider', session_idle_ttl_ms: 14_400_000, grants: [allowed('deliver-orders')] },
];
