import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { defaultBillingSettings } from '@pos/events';
import { body, ownerDoc, OWNER_DAYS_TYPE, pushDoc } from '../owner-view/helpers';

// Tenant B's ids that a ROUTE_CASES entry may name in its path or payload.
export interface BIds {
  tenantId: string;
  userId: string;
  branchId: string;
  auditId: string;
  floorId: string;
  zoneId: string;
  tableId: string;
  stationId: string;
  pointId: string;
  programId: string;
  taxClassId: string;
  categoryId: string;
  itemId: string;
  variantGroupId: string;
  stockItemId: string;
  modifierGroupId: string;
  dealId: string;
  recipeId: string; // 08b AD-2
  mealPersonId: string; // 08c §6.8
  roleId: string;
  staffId: string;
  refreshToken: string;
}

// Every jwt / branch-key route, keyed "METHOD /url" (D54, M25). A body that is otherwise valid.
// `headers` (07 §7.3): a route whose body is not JSON names its content type.
export const ROUTE_CASES: Record<string, (ids: BIds) => { url: string; payload?: unknown; headers?: Record<string, string> }> = {
  'POST /v1/auth/logout': (ids) => ({ url: '/v1/auth/logout', payload: { refresh_token: ids.refreshToken } }),
  // a wrong current password: answered 401 without changing tenant A's credentials mid-sweep
  'POST /v1/auth/change-password': () => ({
    url: '/v1/auth/change-password',
    payload: { current_password: 'not-the-password', new_password: 'a-new-password-1' },
  }),
  'POST /v1/hubs/confirm': () => ({ url: '/v1/hubs/confirm', payload: { hub_version: '1.0.0' } }),
  'GET /v1/sync/config': () => ({ url: '/v1/sync/config?config_version=0&directory_version=0' }),
  // 07 T17: a real gzip body; a doc claiming tenant B's branch is rejected DOC_BRANCH_MISMATCH and echoes no B id
  'POST /v1/sync/owner-days': (ids) => ({
    url: '/v1/sync/owner-days',
    headers: { 'content-type': OWNER_DAYS_TYPE },
    payload: gzipSync(JSON.stringify(body(1, [pushDoc(ownerDoc(ids.branchId, 'DAY_CROSS_TENANT'))]))),
  }),
  'POST /v1/sync/owner-days/reset': () => ({ url: '/v1/sync/owner-days/reset' }), // 07 §6.2: no body, no content type
  'POST /v1/rider-relay/hub': () => ({ url: '/v1/rider-relay/hub', payload: { ack: [], down: [], devices: [] } }), // 12r §6.12: the branch is the key's
  // 07 §6.3: tenant B's branch → 404 BRANCH_NOT_FOUND before any statement
  'GET /v1/admin/owner-view/branches': () => ({ url: '/v1/admin/owner-view/branches' }), // the token's own branches only
  'GET /v1/admin/owner-view/days': (ids) => ({ url: `/v1/admin/owner-view/days?branch_id=${ids.branchId}` }),
  'GET /v1/admin/owner-view/home': (ids) => ({ url: `/v1/admin/owner-view/home?branch_id=${ids.branchId}` }),
  'GET /v1/admin/owner-view/sales': (ids) => ({ url: `/v1/admin/owner-view/sales?branch_id=${ids.branchId}&from=2026-12-01&to=2026-12-02` }),
  'GET /v1/admin/owner-view/leaks': (ids) => ({ url: `/v1/admin/owner-view/leaks?branch_id=${ids.branchId}&from=2026-12-01&to=2026-12-02` }),
  'GET /v1/admin/owner-view/fiscal-year': () => ({ url: '/v1/admin/owner-view/fiscal-year?year=2026' }), // ⚠️ 07 v0.9.13 FB-O1: the token's own branches only
  'GET /v1/admin/branches': () => ({ url: '/v1/admin/branches' }),
  'GET /v1/admin/branches/:branch_id/floors': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/floors` }),
  'POST /v1/admin/branches/:branch_id/floors': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/floors`,
    payload: { name: 'Ground' },
  }),
  'PATCH /v1/admin/branches/:branch_id/floors/:floor_id': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/floors/${ids.floorId}`,
    payload: { name: 'Ground' },
  }),
  'POST /v1/admin/branches/:branch_id/zones': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/zones`,
    payload: { floor_id: ids.floorId, name: 'Patio' },
  }),
  'PATCH /v1/admin/branches/:branch_id/zones/:zone_id': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/zones/${ids.zoneId}`,
    payload: { name: 'Patio' },
  }),
  'POST /v1/admin/branches/:branch_id/tables': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/tables`,
    payload: { floor_id: ids.floorId, name: 'T1' },
  }),
  'PATCH /v1/admin/branches/:branch_id/tables/:table_id': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/tables/${ids.tableId}`,
    payload: { floor_id: ids.floorId, name: 'T1' },
  }),
  'GET /v1/admin/branches/:branch_id/stations': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/stations` }),
  'POST /v1/admin/branches/:branch_id/stations': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/stations`,
    payload: { name: 'Fryer', station_type: 'batch', capacity: 2 },
  }),
  'PATCH /v1/admin/branches/:branch_id/stations/:station_id': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/stations/${ids.stationId}`,
    payload: { name: 'Fryer' },
  }),
  'POST /v1/admin/branches/:branch_id/points': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/points`,
    payload: { name: 'Window' },
  }),
  'PATCH /v1/admin/branches/:branch_id/points/:point_id': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/points/${ids.pointId}`,
    payload: { expected_version: 'stale', name: 'Window' },
  }),
  'POST /v1/admin/branches/:branch_id/stations/:station_id/programs': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/stations/${ids.stationId}/programs`,
    payload: { name: 'Fries', cook_time_ms: 300000 },
  }),
  'PATCH /v1/admin/branches/:branch_id/stations/:station_id/programs/:program_id': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/stations/${ids.stationId}/programs/${ids.programId}`,
    payload: { cook_time_ms: 300000 },
  }),
  'POST /v1/admin/tax-classes': () => ({ url: '/v1/admin/tax-classes', payload: { name: 'GST', rate_bp: 1600 } }),
  'PATCH /v1/admin/tax-classes/:tax_class_id': (ids) => ({
    url: `/v1/admin/tax-classes/${ids.taxClassId}`,
    payload: { rate_bp: 1600 },
  }),
  'POST /v1/admin/categories': () => ({ url: '/v1/admin/categories', payload: { name: 'Mains' } }),
  'PATCH /v1/admin/categories/:category_id': (ids) => ({
    url: `/v1/admin/categories/${ids.categoryId}`,
    payload: { name: 'Mains' },
  }),
  'GET /v1/admin/menu': (ids) => ({ url: `/v1/admin/menu?category_id=${ids.categoryId}` }),
  'POST /v1/admin/menu-items': (ids) => ({
    url: '/v1/admin/menu-items',
    payload: {
      category_id: ids.categoryId,
      tax_class_id: ids.taxClassId,
      name: 'Karahi',
      price_minor: 100,
      serve_mode: 'sync',
      cook_time_ms: 60000,
      routes: [{ branch_id: ids.branchId, station_id: ids.stationId, program_id: ids.programId }],
    },
  }),
  'PATCH /v1/admin/menu-items/:item_id': (ids) => ({
    url: `/v1/admin/menu-items/${ids.itemId}`,
    payload: { category_id: ids.categoryId, tax_class_id: ids.taxClassId, price_minor: 100 },
  }),
  'PUT /v1/admin/menu-items/:item_id/routes/:branch_id': (ids) => ({
    url: `/v1/admin/menu-items/${ids.itemId}/routes/${ids.branchId}`,
    payload: { station_id: ids.stationId, program_id: ids.programId },
  }),
  'POST /v1/admin/variant-groups': (ids) => ({
    url: '/v1/admin/variant-groups',
    payload: { name: 'Karahi', category_id: ids.categoryId },
  }),
  'PATCH /v1/admin/variant-groups/:variant_group_id': (ids) => ({
    url: `/v1/admin/variant-groups/${ids.variantGroupId}`,
    payload: { expected_version: 'stale', name: 'Karahi' },
  }),
  'GET /v1/admin/stock-items': () => ({ url: '/v1/admin/stock-items' }),
  'POST /v1/admin/stock-items': () => ({ url: '/v1/admin/stock-items', payload: { name: 'Karahi pot', stock_unit: 'g' } }),
  'PATCH /v1/admin/stock-items/:stock_item_id': (ids) => ({
    url: `/v1/admin/stock-items/${ids.stockItemId}`,
    payload: { expected_version: 'stale', name: 'Karahi pot' },
  }),
  'PUT /v1/admin/stock-items/:stock_item_id/branches/:branch_id': (ids) => ({
    url: `/v1/admin/stock-items/${ids.stockItemId}/branches/${ids.branchId}`,
    payload: { expected_version: 'stale', station_id: ids.stationId },
  }),
  // 15 v0.3 O-1, O-3: tenant B's branch → 404 before any statement
  'GET /v1/admin/stock-items/:stock_item_id/branches/:branch_id/ordering': (ids) => ({ url: `/v1/admin/stock-items/${ids.stockItemId}/branches/${ids.branchId}/ordering` }),
  'PUT /v1/admin/stock-items/:stock_item_id/branches/:branch_id/ordering': (ids) => ({
    url: `/v1/admin/stock-items/${ids.stockItemId}/branches/${ids.branchId}/ordering`,
    payload: { expected_version: 'stale', stock_unit: 'g', min_qty: null, max_qty: null, safety_bp: null, keep_days: null, suppliers: [] },
  }),
  'GET /v1/admin/stock-items/:stock_item_id/inventory': (ids) => ({ url: `/v1/admin/stock-items/${ids.stockItemId}/inventory` }),
  'POST /v1/admin/stock-items/:stock_item_id/units': (ids) => ({
    url: `/v1/admin/stock-items/${ids.stockItemId}/units`,
    payload: { unit_name: 'peti', factor_num: 12000 },
  }),
  'POST /v1/admin/stock-items/:stock_item_id/prices': (ids) => ({
    url: `/v1/admin/stock-items/${ids.stockItemId}/prices`,
    payload: { kind: 'manual', unit_name: 'kg', price_minor: 150000 },
  }),
  'POST /v1/admin/stock-items/:stock_item_id/yields': (ids) => ({
    url: `/v1/admin/stock-items/${ids.stockItemId}/yields`,
    payload: { yield_bp: 7120 },
  }),
  // 08b §6.3, §6.4 (AD-2)
  'POST /v1/admin/recipes': (ids) => ({ url: '/v1/admin/recipes', payload: { owner_type: 'menu_item', owner_id: ids.itemId } }),
  'PUT /v1/admin/recipes/:recipe_id/draft': (ids) => ({
    url: `/v1/admin/recipes/${ids.recipeId}/draft`,
    payload: { expected_version: null, lines: [] },
  }),
  // 08b §6.1, §6.2 (AD-2)
  'GET /v1/admin/recipes': () => ({ url: '/v1/admin/recipes' }),
  'GET /v1/admin/recipes/:recipe_id': (ids) => ({ url: `/v1/admin/recipes/${ids.recipeId}` }),
  'POST /v1/admin/recipes/:recipe_id/publish': (ids) => ({ url: `/v1/admin/recipes/${ids.recipeId}/publish`, payload: { expected_version: 'stale' } }), // 08b §6.5 (AD-2)
  'PATCH /v1/admin/recipes/:recipe_id': (ids) => ({ url: `/v1/admin/recipes/${ids.recipeId}`, payload: { expected_version: 'stale', archived: true } }), // 08b §6.6 (AD-2)
  // 08c §6.8 (C11a)
  // 08 v1.4.9 §3.7: tenant B's branch → 404 before any statement
  'GET /v1/admin/delivery-prices': (ids) => ({ url: `/v1/admin/delivery-prices?branch_id=${ids.branchId}` }),
  // 16 v0.2 K-9: tenant B's branch → 404 before any statement
  'GET /v1/admin/stock-money': (ids) => ({ url: `/v1/admin/stock-money?branch_id=${ids.branchId}` }), // 15 v0.4 O-47
  // 17 v0.4 §6
  'GET /v1/admin/branches/:branch_id/forms': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/forms` }),
  'PUT /v1/admin/branches/:branch_id/forms': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/forms`, payload: { expected_version: 0, forms: [] } }),
  // 20 §4
  'GET /v1/admin/type-prices': (ids) => ({ url: `/v1/admin/type-prices?branch_id=${ids.branchId}` }),
  'PUT /v1/admin/type-prices': (ids) => ({ url: '/v1/admin/type-prices', payload: { branch_id: ids.branchId, version: 'v', percents: [], fixed: [] } }),
  // 23 §3
  'GET /v1/admin/rules': (ids) => ({ url: `/v1/admin/rules?branch_id=${ids.branchId}` }),
  'PUT /v1/admin/rules': (ids) => ({ url: '/v1/admin/rules', payload: { branch_id: ids.branchId, expected_version: 'v', changes: [] } }),
  'GET /v1/admin/form-days': (ids) => ({ url: `/v1/admin/form-days?branch_id=${ids.branchId}` }),
  'GET /v1/admin/form-days/:business_day_id': (ids) => ({ url: `/v1/admin/form-days/DAY?branch_id=${ids.branchId}` }),
  'GET /v1/admin/stock-shortage': (ids) => ({ url: `/v1/admin/stock-shortage?branch_id=${ids.branchId}` }),
  'PUT /v1/admin/delivery-prices/keep': (ids) => ({
    url: '/v1/admin/delivery-prices/keep',
    payload: { branch_id: ids.branchId, stock_item_id: ids.stockItemId, receipt_event_id: 'E1', line_no: 1, amount_minor: '1', price_id: null },
  }),
  // 14 v0.3 §3.8: tenant B's branch → 404 before any statement
  'GET /v1/admin/suppliers': (ids) => ({ url: `/v1/admin/suppliers?branch_id=${ids.branchId}` }),
  'GET /v1/admin/suppliers/statement': (ids) => ({ url: `/v1/admin/suppliers/statement?branch_id=${ids.branchId}&supplier_id=S1&from=2026-12-01&to=2026-12-31` }),
  'GET /v1/admin/suppliers/lowered': (ids) => ({ url: `/v1/admin/suppliers/lowered?branch_id=${ids.branchId}&from=2026-12-01&to=2026-12-31` }),
  'POST /v1/admin/suppliers': (ids) => ({ url: '/v1/admin/suppliers', payload: { branch_id: ids.branchId, name: 'Karim Meat', phone: null, cadence: 'weekly', late_after_days: 7 } }),
  'PATCH /v1/admin/suppliers/:supplier_id': (ids) => ({ url: '/v1/admin/suppliers/S1', payload: { branch_id: ids.branchId, active: false } }),
  'GET /v1/admin/meal-people': () => ({ url: '/v1/admin/meal-people' }),
  'POST /v1/admin/meal-people': () => ({ url: '/v1/admin/meal-people', payload: { name: 'Abbu', phone: '+923001234567' } }),
  'PATCH /v1/admin/meal-people/:meal_person_id': (ids) => ({ url: `/v1/admin/meal-people/${ids.mealPersonId}`, payload: { archived: true } }),
  'GET /v1/admin/modifier-groups': () => ({ url: '/v1/admin/modifier-groups' }),
  'POST /v1/admin/modifier-groups': (ids) => ({
    url: '/v1/admin/modifier-groups',
    payload: {
      name: 'Spice level',
      min_choices: 0,
      max_choices: 1,
      options: [{ name: 'Normal', price_minor: 0 }],
      links: [{ target_kind: 'category', target_id: ids.categoryId, mode: 'attach' }],
    },
  }),
  'PATCH /v1/admin/modifier-groups/:modifier_group_id': (ids) => ({
    url: `/v1/admin/modifier-groups/${ids.modifierGroupId}`,
    payload: { expected_version: 'stale', name: 'Spice level' },
  }),
  'PUT /v1/admin/modifier-groups/:modifier_group_id/branches/:branch_id': (ids) => ({
    url: `/v1/admin/modifier-groups/${ids.modifierGroupId}/branches/${ids.branchId}`,
    payload: { expected_version: 'stale', options: [] },
  }),
  'GET /v1/admin/deals': () => ({ url: '/v1/admin/deals' }),
  'POST /v1/admin/deals': (ids) => ({
    url: '/v1/admin/deals',
    payload: {
      name: 'Family karahi',
      category_id: ids.categoryId,
      tax_class_id: ids.taxClassId,
      price_minor: 250000,
      parts: [{ quantity: 1, choices: [{ item_id: ids.itemId }] }],
    },
  }),
  'PATCH /v1/admin/deals/:deal_id': (ids) => ({
    url: `/v1/admin/deals/${ids.dealId}`,
    payload: { expected_version: 'stale', name: 'Family karahi' },
  }),
  'PUT /v1/admin/deals/:deal_id/branches/:branch_id': (ids) => ({
    url: `/v1/admin/deals/${ids.dealId}/branches/${ids.branchId}`,
    payload: { expected_version: 'stale', is_sold: true },
  }),
  'GET /v1/admin/staff': (ids) => ({ url: `/v1/admin/staff?branch_id=${ids.branchId}` }),
  'POST /v1/admin/staff': (ids) => ({
    url: '/v1/admin/staff',
    payload: { display_name: 'Bilal', role_ids: [ids.roleId], branch_ids: [ids.branchId] },
  }),
  'PATCH /v1/admin/staff/:staff_id': (ids) => ({
    url: `/v1/admin/staff/${ids.staffId}`,
    payload: { expected_version: 'stale', display_name: 'Bilal' },
  }),
  'GET /v1/admin/roles': () => ({ url: '/v1/admin/roles' }),
  'POST /v1/admin/roles': (ids) => ({
    url: '/v1/admin/roles',
    payload: {
      name: 'Shift lead',
      idle_minutes: 30,
      grants: [{ permission: 'apply-discount', grant_type: 'requires_approval', approver_role_ids: [ids.roleId] }],
    },
  }),
  'PATCH /v1/admin/roles/:role_id': (ids) => ({
    url: `/v1/admin/roles/${ids.roleId}`,
    payload: { expected_version: 'stale', name: 'Shift lead' },
  }),
  'PUT /v1/admin/staff/:staff_id/pin': (ids) => ({ url: `/v1/admin/staff/${ids.staffId}/pin`, payload: { pin: '1234' } }),
  'PATCH /v1/admin/branches/:branch_id': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}`, payload: { name: 'Gulberg' } }),
  'GET /v1/admin/branches/:branch_id/settings': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/settings` }),
  'PATCH /v1/admin/branches/:branch_id/settings': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/settings`, payload: { expected_version: 'v', tax_enabled: true } }),
  // 05 row A-1 (4) (01a v2.6 §6.25, §6.26; C7): a schema-valid document, so the branch guard answers.
  'GET /v1/admin/branches/:branch_id/billing': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/billing` }),
  // ⚠️ 12 v1.3 row A-1 (01a v2.21): the delivery config
  'GET /v1/admin/delivery/charge-item': () => ({ url: '/v1/admin/delivery/charge-item' }),
  'PUT /v1/admin/delivery/charge-item': (ids) => ({ url: '/v1/admin/delivery/charge-item', payload: { name: 'Delivery charge', tax_class_id: ids.taxClassId } }),
  // 02q §5.4: a photo that stands there, so that the other tenant's request is the one that is refused
  'GET /v1/admin/menu-photos/:target_id': (ids) => ({ url: `/v1/admin/menu-photos/${ids.itemId}` }),
  'PUT /v1/admin/menu-photos/:target_id': (ids) => ({ url: `/v1/admin/menu-photos/${ids.itemId}`, payload: { content_type: 'image/png', data_base64: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('dish')]).toString('base64') } }),
  'DELETE /v1/admin/menu-photos/:target_id': (ids) => ({ url: `/v1/admin/menu-photos/${ids.itemId}` }),
  'GET /v1/admin/menu-videos/:target_id': (ids) => ({ url: `/v1/admin/menu-videos/${ids.itemId}` }),
  'PUT /v1/admin/menu-videos/:target_id': (ids) => ({ url: `/v1/admin/menu-videos/${ids.itemId}`, headers: { 'content-type': 'video/mp4' }, payload: readFileSync(new URL('../menu-photos/h264-2s.mp4', import.meta.url)) }),
  'DELETE /v1/admin/menu-videos/:target_id': (ids) => ({ url: `/v1/admin/menu-videos/${ids.itemId}` }),
  'GET /v1/sync/media/:sha256': () => ({ url: `/v1/sync/media/${'a'.repeat(64)}` }),
  'GET /v1/admin/branches/:branch_id/table-qr': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/table-qr` }),
  'PUT /v1/admin/branches/:branch_id/table-qr': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/table-qr`, payload: { enabled: true, expected_version: 'v' } }),
  'GET /v1/admin/branches/:branch_id/delivery-settings': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/delivery-settings` }),
  'PUT /v1/admin/branches/:branch_id/delivery-settings': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/delivery-settings`,
    payload: { enabled: false, default_charge_minor: 0, float_max_minor: 200_000 },
  }),
  'GET /v1/admin/branches/:branch_id/delivery-areas': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/delivery-areas` }),
  'PUT /v1/admin/branches/:branch_id/delivery-areas': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/delivery-areas`, payload: { areas: [] } }),
  'GET /v1/admin/branches/:branch_id/delivery-charge-rules': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/delivery-charge-rules` }),
  'PUT /v1/admin/branches/:branch_id/delivery-charge-rules': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/delivery-charge-rules`, payload: { rules: [] } }),
  'PUT /v1/admin/branches/:branch_id/billing': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/billing`,
    payload: { expected_version: 'v', ...defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }) },
  }),
  // ⚠️ 05 v1.0.41 DB-1 / 01a v2.13 BD-2: the static QR image of a payment mode (a valid PNG, so the branch guard answers)
  'PUT /v1/admin/branches/:branch_id/payment-modes/:mode_id/qr-image': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/payment-modes/cash/qr-image`,
    payload: { content_type: 'image/png', data_base64: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('qr')]).toString('base64') },
  }),
  'GET /v1/admin/branches/:branch_id/payment-modes/:mode_id/qr-image': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/payment-modes/cash/qr-image` }),
  'DELETE /v1/admin/branches/:branch_id/payment-modes/:mode_id/qr-image': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/payment-modes/cash/qr-image` }),
  'GET /v1/admin/jurisdictions': () => ({ url: '/v1/admin/jurisdictions?jurisdiction_id=PK' }),
  'GET /v1/admin/branches/:branch_id/responsibilities': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/responsibilities` }),
  'GET /v1/admin/branches/:branch_id/team-tree': (ids) => ({ url: `/v1/admin/branches/${ids.branchId}/team-tree` }),
  'PUT /v1/admin/branches/:branch_id/responsibilities': (ids) => ({
    url: `/v1/admin/branches/${ids.branchId}/responsibilities`,
    payload: {
      expected_version: 'stale',
      responsibilities: [{ responsibility: 'count_stock', station_id: ids.stationId, staff_ids: [ids.staffId], role_ids: [ids.roleId] }],
    },
  }),
};
