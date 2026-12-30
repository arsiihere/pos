import type { DeliveryAreaWire, DeliveryChargeItemWire, DeliveryChargeRuleWire, DeliverySettingsBody } from '@pos/events';
import type { TenantSql } from '../../lib/config-version.js';

// ⚠️ 12 v1.3 row A-1 (01a v2.21), §11 task 2a: the SQL of the delivery config. Tenant SQL goes through
// TenantLevelRepository (`tenant_id = $1`). BIGINT columns arrive as strings: read through Number().

const n = (v: string | number | null): number | null => (v === null ? null : Number(v));

/** The branch (locked for a write: two saves of one branch serialize on the branch row) with the tenant's currency
 *  and its saved settings (null = none); undefined = no such branch. 1 statement. */
export async function selectBranchSettings(
  db: TenantSql,
  branchId: string,
  o: { lock: boolean },
): Promise<{ currency_code: string; settings: DeliverySettingsBody | null } | undefined> {
  const rows = await db.query<{
    currency_code: string;
    enabled: boolean | null;
    default_charge_minor: string | null;
    float_max_minor: string | null;
    slow_kitchen_ms: number | null;
    rush_open_orders: number | null;
    rider_app_enabled: boolean | null;
    door_card_enabled: boolean | null;
    rider_tracking_enabled: boolean | null;
    rider_online_enabled: boolean | null;
    branch_lat: number | null;
    branch_lng: number | null;
  }>(
    `SELECT t.currency_code, s.enabled, s.default_charge_minor, s.float_max_minor, s.slow_kitchen_ms, s.rush_open_orders, s.rider_app_enabled, s.door_card_enabled,
            s.rider_tracking_enabled, s.rider_online_enabled, s.branch_lat, s.branch_lng
       FROM branches b
       JOIN tenants t ON t.tenant_id = b.tenant_id
       LEFT JOIN delivery_settings s ON s.tenant_id = b.tenant_id AND s.branch_id = b.branch_id
      WHERE b.tenant_id = $1 AND b.branch_id = $2${o.lock ? ' FOR UPDATE OF b' : ''}`,
    [branchId],
  );
  const r = rows[0];
  if (r === undefined) return undefined;
  return {
    currency_code: r.currency_code,
    settings:
      r.enabled === null
        ? null
        : {
            enabled: r.enabled,
            default_charge_minor: n(r.default_charge_minor)!,
            float_max_minor: n(r.float_max_minor)!,
            slow_kitchen_ms: r.slow_kitchen_ms!,
            rush_open_orders: r.rush_open_orders!,
            rider_app_enabled: r.rider_app_enabled!,
            door_card_enabled: r.door_card_enabled!,
            rider_tracking_enabled: r.rider_tracking_enabled!,
            rider_online_enabled: r.rider_online_enabled!,
            branch_lat: r.branch_lat,
            branch_lng: r.branch_lng,
          },
  };
}

/** ⚠️ 12 v1.5 DR-14: `s` is the full row (the service fills absent settings from the stored row or the defaults). */
export async function upsertSettings(db: TenantSql, branchId: string, s: Required<DeliverySettingsBody>, now: number): Promise<void> {
  await db.query(
    `INSERT INTO delivery_settings (tenant_id, branch_id, enabled, default_charge_minor, float_max_minor, slow_kitchen_ms, rush_open_orders, door_card_enabled,
                                    rider_tracking_enabled, rider_online_enabled, branch_lat, branch_lng, rider_app_enabled, created_at, updated_at)
     SELECT tenant_id, $2, $3, $4, $5, $7, $8, $9, $10, $11, $12, $13, $14, $6, $6 FROM tenants WHERE tenant_id = $1
     ON CONFLICT (tenant_id, branch_id) DO UPDATE SET enabled = EXCLUDED.enabled, default_charge_minor = EXCLUDED.default_charge_minor,
       float_max_minor = EXCLUDED.float_max_minor, slow_kitchen_ms = EXCLUDED.slow_kitchen_ms, rush_open_orders = EXCLUDED.rush_open_orders,
       door_card_enabled = EXCLUDED.door_card_enabled, rider_tracking_enabled = EXCLUDED.rider_tracking_enabled,
       rider_online_enabled = EXCLUDED.rider_online_enabled, branch_lat = EXCLUDED.branch_lat, branch_lng = EXCLUDED.branch_lng,
       rider_app_enabled = EXCLUDED.rider_app_enabled, updated_at = EXCLUDED.updated_at`,
    [branchId, s.enabled, s.default_charge_minor, s.float_max_minor, now, s.slow_kitchen_ms, s.rush_open_orders, s.door_card_enabled, s.rider_tracking_enabled, s.rider_online_enabled, s.branch_lat, s.branch_lng, s.rider_app_enabled],
  );
}

/** The tenant's charge item, or null. 1 statement. */
export async function selectChargeItem(db: TenantSql, o: { lock: boolean } = { lock: false }): Promise<DeliveryChargeItemWire | null> {
  const rows = await db.query<DeliveryChargeItemWire>(
    `SELECT item_id, name, tax_class_id, category_id FROM delivery_charge_item WHERE tenant_id = $1${o.lock ? ' FOR UPDATE' : ''}`,
  );
  return rows[0] ?? null;
}

/** Is this an active tax class of the tenant? 1 statement. */
export async function activeTaxClass(db: TenantSql, taxClassId: string): Promise<boolean> {
  const rows = await db.query(`SELECT 1 FROM tax_classes WHERE tenant_id = $1 AND tax_class_id = $2 AND archived_at IS NULL`, [taxClassId]);
  return rows.length === 1;
}

export async function upsertChargeItem(db: TenantSql, item: DeliveryChargeItemWire, now: number): Promise<void> {
  await db.query(
    `INSERT INTO delivery_charge_item (tenant_id, item_id, name, tax_class_id, category_id, created_at, updated_at)
     SELECT tenant_id, $2, $3, $4, $5, $6, $6 FROM tenants WHERE tenant_id = $1
     ON CONFLICT (tenant_id) DO UPDATE SET name = EXCLUDED.name, tax_class_id = EXCLUDED.tax_class_id, updated_at = EXCLUDED.updated_at`,
    [item.item_id, item.name, item.tax_class_id, item.category_id, now],
  );
}

interface RawArea {
  area_id: string;
  name: string;
  travel_ms: number;
  min_order_minor: string | null;
  is_active: boolean;
  sort: number;
  aliases: string[];
}
const areaWire = (r: RawArea): DeliveryAreaWire => ({ area_id: r.area_id, name: r.name, travel_ms: r.travel_ms, min_order_minor: n(r.min_order_minor), is_active: r.is_active, sort: r.sort, aliases: r.aliases });

/** The branch's areas in their order, inactive included. 1 statement. */
export async function selectAreas(db: TenantSql, branchId: string): Promise<DeliveryAreaWire[]> {
  const rows = await db.query<RawArea>(
    `SELECT area_id, name, travel_ms, min_order_minor, is_active, sort, aliases FROM delivery_areas
      WHERE tenant_id = $1 AND branch_id = $2 ORDER BY sort, area_id COLLATE "C"`,
    [branchId],
  );
  return rows.map(areaWire);
}

/** Every area id of the tenant with its branch (a sent id must be this branch's). 1 statement. */
export async function selectAreaBranches(db: TenantSql, areaIds: string[]): Promise<Map<string, string>> {
  const rows = await db.query<{ area_id: string; branch_id: string }>(`SELECT area_id, branch_id FROM delivery_areas WHERE tenant_id = $1 AND area_id = ANY($2)`, [areaIds]);
  return new Map(rows.map((r) => [r.area_id, r.branch_id]));
}

/** The whole list in one statement: upsert every sent area; an existing area left out → is_active false. 2 statements. */
export async function saveAreas(db: TenantSql, branchId: string, areas: DeliveryAreaWire[], now: number): Promise<void> {
  // the left-out ones first, so a name freed by them may be taken by a sent one (delivery_areas_active_name)
  await db.query(
    `UPDATE delivery_areas SET is_active = false, updated_at = $3
      WHERE tenant_id = $1 AND branch_id = $2 AND is_active AND NOT (area_id = ANY($4))`,
    [branchId, now, areas.map((a) => a.area_id)],
  );
  if (areas.length === 0) return;
  await db.query(
    `INSERT INTO delivery_areas (tenant_id, area_id, branch_id, name, travel_ms, min_order_minor, is_active, sort, aliases, created_at, updated_at)
     SELECT t.tenant_id, a.area_id, $2, a.name, a.travel_ms, a.min_order_minor, a.is_active, a.sort,
            ARRAY(SELECT json_array_elements_text(COALESCE(a.aliases, '[]'::json))), $3, $3
       FROM tenants t CROSS JOIN json_to_recordset($4::json) AS a(area_id text, name text, travel_ms int, min_order_minor bigint, is_active boolean, sort int, aliases json)
      WHERE t.tenant_id = $1
     ON CONFLICT (tenant_id, area_id) DO UPDATE SET name = EXCLUDED.name, travel_ms = EXCLUDED.travel_ms,
       min_order_minor = EXCLUDED.min_order_minor, is_active = EXCLUDED.is_active, sort = EXCLUDED.sort, aliases = EXCLUDED.aliases,
       updated_at = EXCLUDED.updated_at`,
    [branchId, now, JSON.stringify(areas.map((a) => ({ ...a, aliases: a.aliases ?? [] })))],
  );
}

interface RawRule {
  rule_id: string;
  area_id: string | null;
  min_amount_minor: string | null;
  max_amount_minor: string | null;
  charge_minor: string;
}
const ruleWire = (r: RawRule): DeliveryChargeRuleWire => ({
  rule_id: r.rule_id,
  area_id: r.area_id,
  min_amount_minor: n(r.min_amount_minor),
  max_amount_minor: n(r.max_amount_minor),
  charge_minor: Number(r.charge_minor),
});

/** The branch's rules in order. 1 statement. */
export async function selectRules(db: TenantSql, branchId: string): Promise<DeliveryChargeRuleWire[]> {
  const rows = await db.query<RawRule>(
    `SELECT rule_id, area_id, min_amount_minor, max_amount_minor, charge_minor FROM delivery_charge_rules
      WHERE tenant_id = $1 AND branch_id = $2 ORDER BY position`,
    [branchId],
  );
  return rows.map(ruleWire);
}

/** Replace the whole ordered list: 2 statements. */
export async function replaceRules(db: TenantSql, branchId: string, rules: DeliveryChargeRuleWire[]): Promise<void> {
  await db.query(`DELETE FROM delivery_charge_rules WHERE tenant_id = $1 AND branch_id = $2`, [branchId]);
  if (rules.length === 0) return;
  await db.query(
    `INSERT INTO delivery_charge_rules (tenant_id, rule_id, branch_id, position, area_id, min_amount_minor, max_amount_minor, charge_minor)
     SELECT t.tenant_id, r.rule_id, $2, r.position, r.area_id, r.min_amount_minor, r.max_amount_minor, r.charge_minor
       FROM tenants t CROSS JOIN json_to_recordset($3::json) AS r(rule_id text, position int, area_id text, min_amount_minor bigint, max_amount_minor bigint, charge_minor bigint)
      WHERE t.tenant_id = $1`,
    [branchId, JSON.stringify(rules.map((r, position) => ({ ...r, position })))],
  );
}
