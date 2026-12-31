import { currencyExponent, DomainError } from '@pos/domain';
import type {
  DeliveryAreasBody,
  DeliveryAreaWire,
  DeliveryChargeItemBody,
  DeliveryChargeItemWire,
  DeliveryChargeRulesBody,
  DeliveryChargeRuleWire,
  DeliverySettingsBody,
  DeliverySettingsWire,
  SnapshotDelivery,
} from '@pos/events';
import { DELIVERY_RUSH_OPEN_ORDERS_DEFAULT, DELIVERY_SLOW_KITCHEN_MS_DEFAULT } from '@pos/events';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { assertTenantWide, bumpConfigVersion, bumpEveryBranch, type TenantSql } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import {
  activeTaxClass,
  replaceRules,
  saveAreas,
  selectAreaBranches,
  selectAreas,
  selectBranchSettings,
  selectChargeItem,
  selectRules,
  upsertChargeItem,
  upsertSettings,
} from './repository.js';

// ⚠️ 12 v1.3 row A-1 (01a v2.21), §11 task 2a: the delivery config. Branch documents (settings, areas, charge rules)
// are branch-level writes (bump that branch, S8; the 05 billing PUT pattern, no idempotency key: a PUT of the whole
// document is safe to repeat). The charge item is tenant-wide (assertTenantWide first, then every branch bumps).
// Each write: one config_audit row (create / update) and the bump; a write that changes nothing writes neither.

export interface DeliverySettingsDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

export interface DeliveryOwnerRequest {
  tenant: TenantContext;
  ownerUserId: string;
}

/** The fixed system category of the charge line (CH-1; hidden from menus and item-sales reports). */
export const DELIVERY_CHARGE_CATEGORY_ID = 'delivery_charge';

/** A-1 "owner confirms the defaults on first enable" (as built, 01a v2.21): delivery off; float max 2 000 major (R-4). */
export function deliveryDefaults(currencyCode: string): Required<DeliverySettingsBody> {
  return {
    enabled: false,
    default_charge_minor: 0,
    float_max_minor: 2_000 * 10 ** currencyExponent(currencyCode),
    // ⚠️ 12 v1.5 DR-14 (01a v2.22)
    slow_kitchen_ms: DELIVERY_SLOW_KITCHEN_MS_DEFAULT,
    rush_open_orders: DELIVERY_RUSH_OPEN_ORDERS_DEFAULT,
    rider_app_enabled: false, // ⚠️ 12r v0.12 SW-1
    door_card_enabled: false, // ⚠️ 12r v0.10 DP-1
    // ⚠️ 12r v0.10 S-1 (01a v2.29)
    rider_tracking_enabled: false,
    rider_online_enabled: false,
    branch_lat: null,
    branch_lng: null,
  };
}

const owner = (req: DeliveryOwnerRequest) => ({ kind: 'owner' as const, ownerUserId: req.ownerUserId });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function lockedBranch(repo: TenantSql, branchId: string) {
  const stored = await selectBranchSettings(repo, branchId, { lock: true });
  if (stored === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return stored;
}

// ---- settings ----------------------------------------------------------------------------------------------------

export async function getDeliverySettings(deps: DeliverySettingsDeps, tenant: TenantContext, branchId: string): Promise<{ settings: DeliverySettingsWire }> {
  assertBranchAllowed(tenant, branchId);
  const stored = await selectBranchSettings(new TenantLevelRepository(tenant, deps.pool), branchId, { lock: false });
  if (stored === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return { settings: { ...(stored.settings ?? deliveryDefaults(stored.currency_code)), branch_id: branchId, saved: stored.settings !== null } };
}

/** ⚠️ 12r v0.10 GT-8, MP-3: the restaurant's point is both numbers or none, and tracking needs it. */
function assertPoint(s: Required<DeliverySettingsBody>): void {
  if ((s.branch_lat === null) !== (s.branch_lng === null)) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'branch_lat', message: 'both numbers of the point, or none' }] });
  if (s.rider_tracking_enabled && s.branch_lat === null) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'branch_lat', message: 'tracking needs the restaurant\'s point' }] });
}

/** PUT: 404 branch → enabling needs the tenant's charge item (422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED) → no-op or upsert + audit + bump. */
export async function putDeliverySettings(deps: DeliverySettingsDeps, req: DeliveryOwnerRequest, branchId: string, body: DeliverySettingsBody) {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    const stored = await lockedBranch(repo, branchId);
    if (body.enabled && (await selectChargeItem(repo)) === null) throw new DomainError('DELIVERY_CHARGE_TAX_CLASS_REQUIRED', {});
    // ⚠️ 12 v1.5 DR-14: an absent setting keeps the stored value (or the default)
    const base = { ...deliveryDefaults(stored.currency_code), ...(stored.settings ?? {}) };
    const full = { ...base, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as Required<DeliverySettingsBody>;
    assertPoint(full);
    const wire = { ...full, branch_id: branchId, saved: true };
    if (stored.settings !== null && same(stored.settings, full)) return { settings: wire };
    await upsertSettings(repo, branchId, full, deps.clock.branchNow());
    await writeConfigAudit(
      repo,
      { actor: owner(req), entity: 'delivery_settings', entityId: branchId, branchId, action: stored.settings === null ? 'create' : 'update', before: stored.settings, after: full },
      deps,
    );
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return { settings: wire };
  });
}

// ---- areas -------------------------------------------------------------------------------------------------------

export async function getDeliveryAreas(deps: DeliverySettingsDeps, tenant: TenantContext, branchId: string) {
  assertBranchAllowed(tenant, branchId);
  const repo = new TenantLevelRepository(tenant, deps.pool);
  if ((await selectBranchSettings(repo, branchId, { lock: false })) === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return { branch_id: branchId, areas: await selectAreas(repo, branchId) };
}

/** PUT the whole list (order = sort): a sent area_id must be this branch's (else 422 CONFIG_REFERENCE_INVALID); a new
 *  area gets a minted id; an existing area left out is kept is_active false; two active names alike → 400. */
export async function putDeliveryAreas(deps: DeliverySettingsDeps, req: DeliveryOwnerRequest, branchId: string, body: DeliveryAreasBody) {
  assertBranchAllowed(req.tenant, branchId);
  const names = body.areas.filter((a) => a.is_active).map((a) => a.name.toLowerCase());
  const dup = names.findIndex((name, i) => names.indexOf(name) !== i);
  if (dup !== -1) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'areas', message: 'two active areas have the same name' }] });
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    await lockedBranch(repo, branchId);
    const sentIds = body.areas.flatMap((a) => (a.area_id === undefined ? [] : [a.area_id]));
    const owners = await selectAreaBranches(repo, sentIds);
    const foreign = sentIds.find((id) => owners.get(id) !== branchId);
    if (foreign !== undefined) throw new DomainError('CONFIG_REFERENCE_INVALID', { entity: 'delivery_area', id: foreign });
    const before = await selectAreas(repo, branchId);
    // ⚠️ 12 v1.5 DR-4: absent aliases keep the stored ones (an older owner app never wipes them)
    const areas: DeliveryAreaWire[] = body.areas.map((a, sort) => ({ ...a, area_id: a.area_id ?? deps.ids.next(), sort, aliases: a.aliases ?? before.find((b) => b.area_id === a.area_id)?.aliases ?? [] }));
    const leftOut = before.filter((b) => !areas.some((a) => a.area_id === b.area_id)).map((b) => ({ ...b, is_active: false }));
    const after = [...areas, ...leftOut.map((a, i) => ({ ...a, sort: areas.length + i }))];
    if (same(before, after)) return { branch_id: branchId, areas: before };
    await saveAreas(repo, branchId, after, deps.clock.branchNow());
    await writeConfigAudit(repo, { actor: owner(req), entity: 'delivery_areas', entityId: branchId, branchId, action: before.length === 0 ? 'create' : 'update', before, after }, deps);
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return { branch_id: branchId, areas: after };
  });
}

// ---- charge rules ------------------------------------------------------------------------------------------------

export async function getDeliveryChargeRules(deps: DeliverySettingsDeps, tenant: TenantContext, branchId: string) {
  assertBranchAllowed(tenant, branchId);
  const repo = new TenantLevelRepository(tenant, deps.pool);
  if ((await selectBranchSettings(repo, branchId, { lock: false })) === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return { branch_id: branchId, rules: await selectRules(repo, branchId) };
}

/** PUT the whole ordered list (CR-1, CR-2); an area_id must be one of this branch's areas (422 CONFIG_REFERENCE_INVALID). */
export async function putDeliveryChargeRules(deps: DeliverySettingsDeps, req: DeliveryOwnerRequest, branchId: string, body: DeliveryChargeRulesBody) {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    await lockedBranch(repo, branchId);
    const areaIds = [...new Set(body.rules.flatMap((r) => (r.area_id === null ? [] : [r.area_id])))];
    const owners = await selectAreaBranches(repo, areaIds);
    const foreign = areaIds.find((id) => owners.get(id) !== branchId);
    if (foreign !== undefined) throw new DomainError('CONFIG_REFERENCE_INVALID', { entity: 'delivery_area', id: foreign });
    const before = await selectRules(repo, branchId);
    const strip = (r: Omit<DeliveryChargeRuleWire, 'rule_id'>) => ({ area_id: r.area_id, min_amount_minor: r.min_amount_minor, max_amount_minor: r.max_amount_minor, charge_minor: r.charge_minor });
    if (same(before.map(strip), body.rules.map(strip))) return { branch_id: branchId, rules: before };
    const after = body.rules.map((r) => ({ rule_id: deps.ids.next(), ...strip(r) }));
    await replaceRules(repo, branchId, after);
    await writeConfigAudit(repo, { actor: owner(req), entity: 'delivery_charge_rules', entityId: branchId, branchId, action: before.length === 0 ? 'create' : 'update', before, after }, deps);
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return { branch_id: branchId, rules: after };
  });
}

// ---- charge item (tenant) ----------------------------------------------------------------------------------------

export async function getDeliveryChargeItem(deps: DeliverySettingsDeps, tenant: TenantContext): Promise<{ charge_item: DeliveryChargeItemWire | null }> {
  return { charge_item: await selectChargeItem(new TenantLevelRepository(tenant, deps.pool)) };
}

/** PUT: tenant-wide (403 tenant_wide_write first) → an active tax class (422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED) →
 *  item_id minted once, category the fixed system id → audit + every branch bumps. */
export async function putDeliveryChargeItem(deps: DeliverySettingsDeps, req: DeliveryOwnerRequest, body: DeliveryChargeItemBody) {
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    await assertTenantWide(repo, req.ownerUserId);
    if (!(await activeTaxClass(repo, body.tax_class_id))) throw new DomainError('DELIVERY_CHARGE_TAX_CLASS_REQUIRED', {});
    const before = await selectChargeItem(repo, { lock: true });
    const after: DeliveryChargeItemWire = { item_id: before?.item_id ?? deps.ids.next(), name: body.name, tax_class_id: body.tax_class_id, category_id: DELIVERY_CHARGE_CATEGORY_ID };
    if (before !== null && same(before, after)) return { charge_item: before };
    await upsertChargeItem(repo, after, deps.clock.branchNow());
    await writeConfigAudit(repo, { actor: owner(req), entity: 'delivery_charge_item', entityId: after.item_id, branchId: null, action: before === null ? 'create' : 'update', before, after }, deps);
    await bumpEveryBranch(repo);
    return { charge_item: after };
  });
}

// ---- snapshot ----------------------------------------------------------------------------------------------------

/** The snapshot key, one statement: absent (undefined) when the branch has no settings row and the tenant no charge item. */
export async function selectSnapshotDelivery(level: TenantSql, branchId: string): Promise<SnapshotDelivery | undefined> {
  const rows = await level.query<{ currency_code: string; settings: DeliverySettingsBody | null; areas: DeliveryAreaWire[]; rules: DeliveryChargeRuleWire[]; item: DeliveryChargeItemWire | null }>(
    `SELECT t.currency_code,
            (SELECT json_build_object('enabled', s.enabled, 'default_charge_minor', s.default_charge_minor,
                                      'float_max_minor', s.float_max_minor, 'slow_kitchen_ms', s.slow_kitchen_ms, 'rush_open_orders', s.rush_open_orders,
                                      'rider_app_enabled', s.rider_app_enabled, 'door_card_enabled', s.door_card_enabled, 'rider_tracking_enabled', s.rider_tracking_enabled,
                                      'rider_online_enabled', s.rider_online_enabled, 'branch_lat', s.branch_lat, 'branch_lng', s.branch_lng)
               FROM delivery_settings s WHERE s.tenant_id = t.tenant_id AND s.branch_id = $2) AS settings,
            COALESCE((SELECT json_agg(json_build_object('area_id', a.area_id, 'name', a.name, 'travel_ms', a.travel_ms, 'min_order_minor', a.min_order_minor,
                                                        'is_active', a.is_active, 'sort', a.sort, 'aliases', to_json(a.aliases)) ORDER BY a.sort, a.area_id COLLATE "C")
                        FROM delivery_areas a WHERE a.tenant_id = t.tenant_id AND a.branch_id = $2), '[]'::json) AS areas,
            COALESCE((SELECT json_agg(json_build_object('rule_id', r.rule_id, 'area_id', r.area_id, 'min_amount_minor', r.min_amount_minor,
                                                        'max_amount_minor', r.max_amount_minor, 'charge_minor', r.charge_minor) ORDER BY r.position)
                        FROM delivery_charge_rules r WHERE r.tenant_id = t.tenant_id AND r.branch_id = $2), '[]'::json) AS rules,
            (SELECT json_build_object('item_id', i.item_id, 'name', i.name, 'tax_class_id', i.tax_class_id, 'category_id', i.category_id)
               FROM delivery_charge_item i WHERE i.tenant_id = t.tenant_id) AS item
       FROM tenants t WHERE t.tenant_id = $1`,
    [branchId],
  );
  const r = rows[0];
  if (r === undefined || (r.settings === null && r.item === null)) return undefined;
  const num = (v: unknown) => (v === null ? null : Number(v));
  const { rider_app_enabled, door_card_enabled, rider_tracking_enabled, rider_online_enabled, branch_lat, branch_lng, ...settings } = r.settings === null ? deliveryDefaults(r.currency_code) : { ...r.settings, default_charge_minor: Number(r.settings.default_charge_minor), float_max_minor: Number(r.settings.float_max_minor) };
  return {
    ...settings,
    // ⚠️ 12r v0.12 SW-1: absent = the rider app is off, and nothing below it is sent
    ...(rider_app_enabled !== true
      ? {}
      : {
          rider_app_enabled,
          ...(door_card_enabled === true ? { door_card_enabled } : {}), // ⚠️ 12r v0.10 DP-1: absent = off
          // ⚠️ 12r v0.10 S-1: absent = off / no point
          ...(rider_tracking_enabled === true ? { rider_tracking_enabled } : {}),
          ...(rider_online_enabled === true ? { rider_online_enabled } : {}),
          ...(branch_lat == null || branch_lng == null ? {} : { branch_lat, branch_lng }),
        }),
    areas: r.areas.map((a) => ({ ...a, min_order_minor: num(a.min_order_minor) })),
    charge_rules: r.rules.map((x) => ({ ...x, min_amount_minor: num(x.min_amount_minor), max_amount_minor: num(x.max_amount_minor), charge_minor: Number(x.charge_minor) })),
    charge_item: r.item,
  };
}
