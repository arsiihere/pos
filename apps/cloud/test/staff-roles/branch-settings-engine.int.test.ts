import { BranchConfigSnapshotSchemaV4 } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const T = 1_761_000_000_000;

// 01a v2.1 §5.2a A-12: defaults and ranges, written out here so a change to either fails.
const DEFAULTS = {
  weight_dine_in_pct: 100,
  weight_takeaway_pct: 200,
  weight_delivery_pct: 200,
  weight_parking_pct: 200,
  weight_follow_up_pct: 300,
  promise_padding_dine_in_ms: 180_000,
  promise_padding_takeaway_ms: 180_000,
  promise_padding_delivery_ms: 180_000,
  promise_padding_parking_ms: 180_000,
  slip_threshold_ms: 120_000,
  slip_escalate_ms: 120_000,
  cascade_step_ms: 60_000,
  min_gain_ms: 60_000,
  table_lock_ttl_ms: 600_000,
  returns_boost: true,
  order_abandon_ms: 14_400_000,
  // 01a v2.3 §5.2a (02b A-1): written by this endpoint since 02p task 9; served_estimate_ms is not (AD-20), below.
  queue_auto_send_max_ms: 14_400_000,
  zone_undo_ms: 300_000,
  slow_item_threshold_ms: 900_000,
  comp_reason_chips: ['Guest (free)', 'Remake / quality', 'Staff meal', 'Owner meal'], // ⚠️ 01a v2.19 CR-1 (QA28-3): the owner app's reasons (0032's default)
  comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal'], // ⚠️ 01a v2.19 CR-1 (QA28-3): the owner app's reasons (0032's default, on the settings wire, AD-20)
  // 03b v1.0.2 §4.5 A-1 / B-2 (01b v1.8, owner ruling (a) 2026-11-11): on the owner wire, writable. A row written after
  // 0012 takes served_estimate_ms null (Off).
  served_estimate_ms: null,
  ready_window_ms: 60_000,
  kds_offline_ms: 30_000,
  takeaway_slip_on_send: true,
  show_part_times_to_customers: true, // ⚠️ 01a v2.7.3 §5.2a PT-1 (STAB-5)
  max_delay_default_ms: 300_000, // ⚠️ 01a v2.7.5 §5.2a MD-2 (STAB-7)
  // ⚠️ 08d v1.0 (01b row B-2, 01a row A-1; 08 Part D S16, §5.1): the variance thresholds, cloud column defaults.
  inventory_variance_pct_bp: 300,
  inventory_variance_value_minor: 50_000,
  // ⚠️ 03b v1.0.46 KR3-18 / KR3-20 (01b row B-3, 01a row A-4): the Pass's late factor, buzz and sound, 0031's defaults.
  dish_late_pct: 125, // ⚠️ 03b v1.0.55 KR4-3: was 150
  pass_vibrate: true,
  pass_sound: false,
  inventory_count_at_close: 'warn', // 08 v1.4.7 E4-1 (01a A-5): 0038's default
  order_approval_over_minor: null, // 15 v0.3 O-10 (01a C-1): 0041's default, off
  receive_prefilled: false, // 15 v0.3 O-18a (01a C-1): 0042's default, the receiver writes
  receipt_price_alert_bp: 500, // ⚠️ 08 v1.4.9 E6-6
};
const RANGES: Array<[string, number, number]> = [
  ['weight_dine_in_pct', 10, 1000],
  ['weight_takeaway_pct', 10, 1000],
  ['weight_delivery_pct', 10, 1000],
  ['weight_parking_pct', 10, 1000],
  ['weight_follow_up_pct', 10, 1000],
  ['promise_padding_dine_in_ms', 0, 1_800_000],
  ['promise_padding_takeaway_ms', 0, 1_800_000],
  ['promise_padding_delivery_ms', 0, 1_800_000],
  ['promise_padding_parking_ms', 0, 1_800_000],
  ['slip_threshold_ms', 60_000, 1_800_000],
  ['slip_escalate_ms', 30_000, 1_800_000],
  ['cascade_step_ms', 15_000, 300_000],
  ['min_gain_ms', 0, 600_000],
  ['table_lock_ttl_ms', 60_000, 3_600_000],
  ['order_abandon_ms', 3_600_000, 86_400_000],
  ['queue_auto_send_max_ms', 3_600_000, 86_400_000],
  ['zone_undo_ms', 0, 1_800_000],
  ['slow_item_threshold_ms', 60_000, 7_200_000],
  // 03b §4.5 A-1 / B-2: the 0012 CHECKs.
  ['ready_window_ms', 15_000, 300_000],
  ['kds_offline_ms', 10_000, 300_000],
  ['served_estimate_ms', 60_000, 1_800_000],
  // ⚠️ 01a v2.7.5 MD-2 / 01b v1.10.3 §6.10 (STAB-7; re-review F-1): the 0017 CHECK.
  ['max_delay_default_ms', 60_000, 1_800_000],
  // ⚠️ 08d v1.0 (01b row B-2; 08 Part D §5.1): the 0029 CHECKs.
  ['inventory_variance_pct_bp', 1, 10_000],
  ['inventory_variance_value_minor', 0, 100_000_000],
];
const BRANCH_SETTINGS = { tax_enabled: false, day_stale_after_hours: 16, day_min_gap_hours: 4, business_day_end_local_ms: 14_400_000 };
describe('GET / PATCH /v1/admin/branches/:branch_id/settings: engine fields (01b v1.5 §6.10, B-6; 01a v2.1 A-12)', () => {
  let cloud: TestCloud;
  let f: RestaurantFixture;
  let counter: ReturnType<typeof pgCounter>;
  // Set by a race test: the first writer's PATCH waits here with its row writes done and its transaction open.
  let holdBeforeBump: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset(), beforeBump: async () => holdBeforeBump?.() } });
    counter = pgCounter(cloud.pool);
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    cloud.clock.set(T);
    holdBeforeBump = undefined;
    f = await restaurantFixture(cloud);
  });

  const url = (branchId: string) => `/v1/admin/branches/${branchId}/settings`;
  const auth = () => ({ authorization: `Bearer ${f.token}` });
  const getSettings = (branchId = f.branches[0]) => cloud.app.inject({ method: 'GET', url: url(branchId), headers: auth() });
  const patchSettings = (payload: object, branchId = f.branches[0]) =>
    cloud.app.inject({ method: 'PATCH', url: url(branchId), headers: auth(), payload });
  const branchOf = async (branchId = f.branches[0]) => (await getSettings(branchId)).json().data.branch as Record<string, unknown> & { version: string };
  const patchCurrent = async (changes: object, branchId = f.branches[0]) =>
    patchSettings({ expected_version: (await branchOf(branchId)).version, ...changes }, branchId);
  const configVersion = async (branchId = f.branches[0]) =>
    Number((await cloud.pool.query(`SELECT config_version FROM branches WHERE branch_id = $1`, [branchId])).rows[0].config_version);
  const audits = async () =>
    (
      await cloud.pool.query<{ entity_id: string; action: string; before: Record<string, unknown>; after: Record<string, unknown> }>(
        `SELECT entity_id, action, before, after FROM config_audit WHERE tenant_id = $1 AND entity = 'branch_settings' ORDER BY at, audit_id`,
        [f.tenantId],
      )
    ).rows;
  // ⚠️ 08d B-2: inventory_variance_value_minor is a BIGINT (pg returns a string); compared as the wire's number.
  const engineRow = async (branchId = f.branches[0]): Promise<Record<string, unknown>> => {
    const row = (await cloud.pool.query(`SELECT * FROM branch_engine_settings WHERE branch_id = $1`, [branchId])).rows[0] as Record<string, unknown>;
    return row === undefined ? row : { ...row, inventory_variance_value_minor: Number(row.inventory_variance_value_minor) };
  };

  it('[01b B-6] GET returns every A-12 field with its default and a version, in 1 statement', async () => {
    const response = await getSettings();
    expect(response.statusCode, response.body).toBe(200);
    expect(counter.count).toBe(1);
    const branch = response.json().data.branch;
    expect(branch).toMatchObject({ ...BRANCH_SETTINGS, ...DEFAULTS });
    expect(branch.version).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(branch).sort()).toEqual(
      ['branch_id', 'name', 'status', 'hub_last_seen_at', 'hub_synced_at', 'version', ...Object.keys(BRANCH_SETTINGS), ...Object.keys(DEFAULTS)].sort(),
    );
  });

  it('[01b v1.12 #116, 01a #217] saves the slip switch, publishes it, and treats a repeat as a no-op', async () => {
    const initial = await branchOf();
    expect(initial.takeaway_slip_on_send).toBe(true);
    const config = await configVersion();
    const [branchId] = f.branches;
    const otherConfig = await configVersion(f.branches[1]);
    const directory = (await cloud.pool.query<{ directory_version: string }>(
      'SELECT directory_version FROM tenants WHERE tenant_id = $1', [f.tenantId],
    )).rows[0]!.directory_version;
    const changed = await patchSettings({ expected_version: initial.version, takeaway_slip_on_send: false });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(counter.count).toBe(7);
    const stored = await branchOf();
    expect(stored.takeaway_slip_on_send).toBe(false);
    expect(stored.version).not.toBe(initial.version);
    expect(changed.json().data.branch).toEqual(stored);
    expect((await engineRow()).takeaway_slip_on_send).toBe(false);
    expect(await configVersion()).toBe(config + 1);
    expect(await configVersion(f.branches[1])).toBe(otherConfig);
    const audit = await audits();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      entity_id: branchId,
      action: 'update',
      before: { takeaway_slip_on_send: true },
      after: { takeaway_slip_on_send: false },
    });

    const repeat = await patchSettings({ expected_version: stored.version, takeaway_slip_on_send: false });
    expect(repeat.statusCode).toBe(200);
    expect(counter.count).toBe(3);
    expect(repeat.json().data.branch.version).toBe(stored.version);
    for (const invalid of ['no', null]) {
      const refused = await patchSettings({ expected_version: stored.version, takeaway_slip_on_send: invalid });
      expect(refused.statusCode).toBe(400);
      const { error } = refused.json();
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.details.issues[0]).toMatchObject({ path: 'takeaway_slip_on_send' });
    }
    expect(await branchOf()).toEqual(stored);
    expect(await audits()).toEqual(audit);
    expect(await configVersion()).toBe(config + 1);

    const synced = await cloud.app.inject({
      method: 'GET',
      url: `/v1/sync/config?config_version=${config}&directory_version=${directory}`,
      headers: { authorization: `Bearer ${f.branchKey}` },
    });
    expect(synced.statusCode, synced.body).toBe(200);
    expect(counter.count).toBeLessThanOrEqual(38); // 23 v0.2 §3: + 1 order_rules; 20 §4: + 1 type prices; 17 v0.4 §3: + 1 forms; 02q §5.3: + 1 table_qr; [08c A-2] config-only sync bound + 1 (meal_people)
    expect(BranchConfigSnapshotSchemaV4.parse(synced.json().data.config.snapshot).engine_settings.takeaway_slip_on_send).toBe(false);
  });

  it('[01b v1.12 #117, 01a #218] updates the day end with other settings once', async () => {
    const initial = await branchOf();
    expect(initial.business_day_end_local_ms).toBe(14_400_000);
    const config = await configVersion();
    const settings = { business_day_end_local_ms: 12_600_000, day_stale_after_hours: 18 };
    const changed = await patchSettings({ expected_version: initial.version, ...settings });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(counter.count).toBe(7);
    const stored = await branchOf();
    expect(stored).toMatchObject(settings);
    expect(stored.version).not.toBe(initial.version);
    expect(changed.json().data.branch).toEqual(stored);
    expect(await configVersion()).toBe(config + 1);
    const audit = await audits();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'update',
      before: { business_day_end_local_ms: 14_400_000, day_stale_after_hours: 16 },
      after: settings,
    });
    // ⚠️ 01a v2.11 test 218 (L-CLOSE-2): the PATCHed value reaches the hub snapshot's top-level key
    const synced = await cloud.app.inject({
      method: 'GET',
      url: `/v1/sync/config?config_version=${config}&directory_version=0`,
      headers: { authorization: `Bearer ${f.branchKey}` },
    });
    expect(synced.statusCode, synced.body).toBe(200);
    expect(BranchConfigSnapshotSchemaV4.parse(synced.json().data.config.snapshot).business_day_end_local_ms).toBe(12_600_000);
    const noop = await patchSettings({ expected_version: stored.version, ...settings });
    expect(noop.statusCode).toBe(200);
    expect(counter.count).toBe(3);
    expect(noop.json().data.branch.version).toBe(stored.version);
    expect(await audits()).toEqual(audit);
    expect(await configVersion()).toBe(config + 1);
  });

  it('[01b v1.12 #117, 01a #218] accepts only whole minutes from 00:00 through 23:59', async () => {
    for (const end of [0, 86_340_000]) {
      const response = await patchCurrent({ business_day_end_local_ms: end });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().data.branch.business_day_end_local_ms).toBe(end);
    }
    const before = await branchOf();
    const config = await configVersion();
    const audit = await audits();
    for (const end of [-1, 1.5, 12_600_001, 12_630_000, 86_340_001, 86_399_999, 86_400_000, null]) {
      const response = await patchSettings({ expected_version: before.version, business_day_end_local_ms: end });
      expect(response.statusCode, response.body).toBe(400);
      const { error } = response.json();
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.details.issues[0]).toMatchObject({ path: 'business_day_end_local_ms' });
    }
    expect(await branchOf()).toEqual(before);
    expect(await configVersion()).toBe(config);
    expect(await audits()).toEqual(audit);
  });

  it('[01b B-6; 03b §4.5 B-2] the fields are exactly engine_settings of BranchConfigSnapshotSchemaV4 (served_estimate_ms, ready_window_ms, kds_offline_ms included)', () => {
    // [08c B-1] (AD-20): comp_reason_chip_kinds is on both the snapshot schema and the settings wire
    const snapshotKeys = Object.keys(BranchConfigSnapshotSchemaV4.shape.engine_settings.shape);
    // ⚠️ 08 v1.4.9 E6-6 (A-3): receipt_price_alert_bp is the cloud's own setting, never in the hub's snapshot
    expect(Object.keys(DEFAULTS).sort()).toEqual([...snapshotKeys, 'receipt_price_alert_bp'].sort());
  });

  it('[01b B-6] a missing settings row on read is an error, not a default', async () => {
    await cloud.pool.query(`DELETE FROM branch_engine_settings WHERE branch_id = $1`, [f.branches[0]]);
    expect((await getSettings()).statusCode).toBe(500);
    expect((await patchSettings({ expected_version: 'any', weight_dine_in_pct: 150 })).statusCode).toBe(500);
    expect(await audits()).toEqual([]);
  });

  it.each(RANGES)('[01b B-6] %s: both range ends are accepted, one past either end is 400', async (field, min, max) => {
    for (const value of [min, max]) {
      const accepted = await patchCurrent({ [field]: value });
      expect(accepted.statusCode, accepted.body).toBe(200);
      expect(accepted.json().data.branch[field]).toBe(value);
      expect((await engineRow())[field]).toBe(value);
    }
    const auditCount = (await audits()).length;
    const config = await configVersion();
    for (const value of [min - 1, max + 1, min + 0.5]) {
      const refused = await patchCurrent({ [field]: value });
      expect(refused.statusCode, `${field}=${value}`).toBe(400);
      expect(refused.json().error.code).toBe('VALIDATION_FAILED');
    }
    expect((await audits()).length).toBe(auditCount);
    expect(await configVersion()).toBe(config);
  });

  const CHIP_REFUSED: Array<[string, unknown]> = [
    ['no chips', []],
    ['11 chips', Array.from({ length: 11 }, (_, i) => `Reason ${i}`)],
    ['an empty label', ['Late', '']],
    ['a 31-character label', ['x'.repeat(31)]],
    ['a case-insensitive duplicate (AD-19)', ['Late', 'late']],
    ['not a list', 'Late'],
  ];

  it('[01a #193] comp_reason_chips: 1 and 10 labels, a 1 and a 30-character label are written and delivered; the list is replaced whole', async () => {
    for (const chips of [['x'], Array.from({ length: 10 }, (_, i) => `R${i}`), ['x'.repeat(30), 'Late']]) {
      const accepted = await patchCurrent({ comp_reason_chips: chips });
      expect(accepted.statusCode, accepted.body).toBe(200);
      expect(accepted.json().data.branch.comp_reason_chips).toEqual(chips);
      expect((await engineRow()).comp_reason_chips).toEqual(chips);
    }
  });

  it.each(CHIP_REFUSED)('[01a #193] comp_reason_chips: %s → 400 VALIDATION_FAILED, nothing written', async (_name, chips) => {
    const config = await configVersion();
    const refused = await patchCurrent({ comp_reason_chips: chips });
    expect(refused.statusCode, refused.body).toBe(400);
    expect(refused.json().error.code).toBe('VALIDATION_FAILED');
    expect((await engineRow()).comp_reason_chips).toEqual(DEFAULTS.comp_reason_chips);
    expect(await audits()).toEqual([]);
    expect(await configVersion()).toBe(config);
  });

  it('[01a #193] comp_reason_chips: the same list in a different order is a change; the old version goes stale', async () => {
    const before = await branchOf();
    const reordered = await patchSettings({ expected_version: before.version, comp_reason_chips: [...DEFAULTS.comp_reason_chips].reverse() });
    expect(reordered.statusCode, reordered.body).toBe(200);
    expect(reordered.json().data.branch.version).not.toBe(before.version);
  });

  it('[03b §4.5 B-2] served_estimate_ms is writable (AD-20 inverted): GET carries it, a value is stored, null turns it Off', async () => {
    expect((await branchOf()).served_estimate_ms).toBeNull();
    const on = await patchCurrent({ served_estimate_ms: 600_000 });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().data.branch.served_estimate_ms).toBe(600_000);
    expect((await engineRow()).served_estimate_ms).toBe(600_000);
    const off = await patchCurrent({ served_estimate_ms: null });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().data.branch.served_estimate_ms).toBeNull();
    expect((await engineRow()).served_estimate_ms).toBeNull();
  });

  it.each(['ready_window_ms', 'kds_offline_ms'])('[03b §4.5 B-2] %s has no Off: null is 400, nothing written', async (field) => {
    const config = await configVersion();
    const refused = await patchCurrent({ [field]: null });
    expect(refused.statusCode, refused.body).toBe(400);
    expect(refused.json().error.code).toBe('VALIDATION_FAILED');
    expect(await audits()).toEqual([]);
    expect(await configVersion()).toBe(config);
  });

  it('[03b §4.5 B-2] a PATCH of the three kitchen keys bumps config_version once and the next sync delivers them to the hub', async () => {
    const held = await configVersion();
    const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
    const patched = await patchCurrent({ ready_window_ms: 90_000, kds_offline_ms: 45_000, served_estimate_ms: 240_000 });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(await configVersion()).toBe(held + 1);
    const next = await cloud.app.inject({
      method: 'GET',
      url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`,
      headers: { authorization: `Bearer ${f.branchKey}` },
    });
    expect(next.statusCode, next.body).toBe(200);
    const snapshot = BranchConfigSnapshotSchemaV4.parse(next.json().data.config.snapshot);
    expect(snapshot.config_version).toBe(held + 1);
    expect(snapshot.engine_settings).toMatchObject({ ready_window_ms: 90_000, kds_offline_ms: 45_000, served_estimate_ms: 240_000 });
  });

  it('[01a v2.7.3 #201] show_part_times_to_customers: default true; false is returned, bumps once and reaches the snapshot; the same value again writes nothing (STAB-5)', async () => {
    const held = await configVersion();
    const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
    const off = await patchCurrent({ show_part_times_to_customers: false });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().data.branch.show_part_times_to_customers).toBe(false);
    expect(await configVersion()).toBe(held + 1);
    const next = await cloud.app.inject({ method: 'GET', url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`, headers: { authorization: `Bearer ${f.branchKey}` } });
    expect(next.statusCode, next.body).toBe(200);
    expect(BranchConfigSnapshotSchemaV4.parse(next.json().data.config.snapshot).engine_settings.show_part_times_to_customers).toBe(false);
    const again = await patchCurrent({ show_part_times_to_customers: false });
    expect(again.statusCode, again.body).toBe(200);
    expect(await configVersion()).toBe(held + 1);
    expect((await patchCurrent({ show_part_times_to_customers: 'no' })).statusCode).toBe(400);
  });

  it('[08 v1.4.7 #70; E4-1] inventory_count_at_close: default warn; off is returned, bumps once and reaches the snapshot; the same value again writes nothing; there is no block', async () => {
    const held = await configVersion();
    const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
    const off = await patchCurrent({ inventory_count_at_close: 'off' });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().data.branch.inventory_count_at_close).toBe('off');
    expect(await configVersion()).toBe(held + 1);
    const next = await cloud.app.inject({ method: 'GET', url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`, headers: { authorization: `Bearer ${f.branchKey}` } });
    expect(BranchConfigSnapshotSchemaV4.parse(next.json().data.config.snapshot).engine_settings.inventory_count_at_close).toBe('off');
    expect((await patchCurrent({ inventory_count_at_close: 'off' })).statusCode).toBe(200);
    expect(await configVersion()).toBe(held + 1);
    expect((await patchCurrent({ inventory_count_at_close: 'block' })).statusCode).toBe(400);
    await expect(cloud.pool.query(`UPDATE branch_engine_settings SET inventory_count_at_close = 'block'`)).rejects.toMatchObject({ code: '23514' });
  });

  it('[15 v0.3 O-10, T-8] order_approval_over_minor: off by default and then absent in the snapshot; an amount reaches it, bumps once; null is off again', async () => {
    const snapshotSettings = async (held: number) => {
      const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
      const r = await cloud.app.inject({ method: 'GET', url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`, headers: { authorization: `Bearer ${f.branchKey}` } });
      return r.json().data.config.snapshot.engine_settings as Record<string, unknown>;
    };
    const held = await configVersion();
    expect(await snapshotSettings(held - 1)).not.toHaveProperty('order_approval_over_minor');
    const on = await patchCurrent({ order_approval_over_minor: 2_500_000 });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().data.branch.order_approval_over_minor).toBe(2_500_000);
    expect(await configVersion()).toBe(held + 1);
    expect((await snapshotSettings(held)).order_approval_over_minor).toBe(2_500_000);
    for (const bad of [0, -1, 1.5, 1_000_000_001, '5']) expect((await patchCurrent({ order_approval_over_minor: bad })).statusCode, String(bad)).toBe(400);
    const off = await patchCurrent({ order_approval_over_minor: null });
    expect(off.json().data.branch.order_approval_over_minor).toBeNull();
    expect(await configVersion()).toBe(held + 2);
    expect(await snapshotSettings(held + 1)).not.toHaveProperty('order_approval_over_minor');
  });

  it('[15 v0.3 O-18a, T-10a] receive_prefilled: false by default and then absent in the snapshot; true reaches it', async () => {
    const snapshotSettings = async (held: number) => {
      const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
      const r = await cloud.app.inject({ method: 'GET', url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`, headers: { authorization: `Bearer ${f.branchKey}` } });
      return r.json().data.config.snapshot.engine_settings as Record<string, unknown>;
    };
    const held = await configVersion();
    expect(await snapshotSettings(held - 1)).not.toHaveProperty('receive_prefilled');
    const on = await patchCurrent({ receive_prefilled: true });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().data.branch.receive_prefilled).toBe(true);
    expect(await configVersion()).toBe(held + 1);
    expect((await snapshotSettings(held)).receive_prefilled).toBe(true);
    expect((await patchCurrent({ receive_prefilled: null })).statusCode).toBe(400);
    await patchCurrent({ receive_prefilled: false });
    expect(await snapshotSettings(held + 1)).not.toHaveProperty('receive_prefilled');
  });

  it('[01b v1.10.3 #115; 01a v2.7.5 #204] max_delay_default_ms: 600 000 → one audit row with the field, bump; null is stored and returned null; refusals are 400 at the field; the same value again writes nothing (STAB-7)', async () => {
    const held = await configVersion();
    const ten = await patchCurrent({ max_delay_default_ms: 600_000 });
    expect(ten.statusCode, ten.body).toBe(200);
    expect(ten.json().data.branch.max_delay_default_ms).toBe(600_000);
    expect((await branchOf()).max_delay_default_ms).toBe(600_000);
    const rows = await audits();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.before).toMatchObject({ max_delay_default_ms: 300_000 });
    expect(rows[0]!.after).toMatchObject({ max_delay_default_ms: 600_000 });
    expect(await configVersion()).toBe(held + 1);
    const before = (await branchOf()).version;
    const none = await patchCurrent({ max_delay_default_ms: null });
    expect(none.statusCode, none.body).toBe(200);
    expect(none.json().data.branch.max_delay_default_ms).toBeNull();
    expect(none.json().data.branch.version).not.toBe(before); // BRANCH_ENGINE_SETTING_KEYS lists the key
    expect((await engineRow()).max_delay_default_ms).toBeNull();
    expect(await configVersion()).toBe(held + 2);
    for (const value of [0, 59_999, 1_800_001, 7_200_000, 1.5]) {
      const refused = await patchCurrent({ max_delay_default_ms: value });
      expect(refused.statusCode, `${value}`).toBe(400);
      expect(refused.json().error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'max_delay_default_ms' }] } });
    }
    const again = await patchCurrent({ max_delay_default_ms: null });
    expect(again.statusCode, again.body).toBe(200);
    expect(await audits()).toHaveLength(2);
    expect(await configVersion()).toBe(held + 2);
  });

  it('[01a v2.7.5 #204 MD-5] the snapshot always carries engine_settings.max_delay_default_ms, an explicit null kept (STAB-7)', async () => {
    const held = await configVersion();
    const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
    expect((await patchCurrent({ max_delay_default_ms: null })).statusCode).toBe(200);
    const next = await cloud.app.inject({ method: 'GET', url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`, headers: { authorization: `Bearer ${f.branchKey}` } });
    expect(next.statusCode, next.body).toBe(200);
    const raw = next.json().data.config.snapshot as { engine_settings: Record<string, unknown> };
    expect('max_delay_default_ms' in raw.engine_settings).toBe(true);
    expect(BranchConfigSnapshotSchemaV4.parse(raw).engine_settings.max_delay_default_ms).toBeNull();
  });

  it('[01b B-6] returns_boost takes a boolean only', async () => {
    const accepted = await patchCurrent({ returns_boost: false });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().data.branch.returns_boost).toBe(false);
    expect((await patchCurrent({ returns_boost: 'no' })).statusCode).toBe(400);
  });

  it('[01b B-6] one PATCH of branch and engine fields is one audit row and one bump of this branch only, in 7 statements (5 before B-6: + the A-12 UPDATE, + the read split from the lock); the others stay', async () => {
    const before = await branchOf();
    const [config, otherConfig] = [await configVersion(), await configVersion(f.branches[1])];
    cloud.clock.set(T + 5000);
    const response = await patchSettings({ expected_version: before.version, tax_enabled: true, weight_takeaway_pct: 250, returns_boost: false });
    expect(response.statusCode, response.body).toBe(200);
    expect(counter.count).toBe(7);
    const branch = response.json().data.branch;
    expect(branch).toMatchObject({ ...DEFAULTS, ...BRANCH_SETTINGS, tax_enabled: true, weight_takeaway_pct: 250, returns_boost: false });
    expect(branch).toEqual(await branchOf());

    const settings = { ...BRANCH_SETTINGS, ...DEFAULTS };
    expect(await audits()).toEqual([
      {
        entity_id: f.branches[0],
        action: 'update',
        before: settings,
        after: { ...settings, tax_enabled: true, weight_takeaway_pct: 250, returns_boost: false },
      },
    ]);
    expect(await configVersion()).toBe(config + 1);
    expect(await configVersion(f.branches[1])).toBe(otherConfig);
    expect(await engineRow()).toMatchObject({ weight_takeaway_pct: 250, returns_boost: false, updated_at: String(T + 5000) });
    expect(await engineRow(f.branches[1])).toMatchObject(DEFAULTS);
  });

  it('[01b B-6] a failure after the engine write rolls the branch fields back too (same transaction)', async () => {
    const before = await branchOf();
    await cloud.pool.query(`ALTER TABLE branch_engine_settings ADD CONSTRAINT c7_refuse CHECK (weight_dine_in_pct <> 777) NOT VALID`);
    try {
      const failed = await patchSettings({ expected_version: before.version, tax_enabled: true, weight_dine_in_pct: 777 });
      expect(failed.statusCode).toBe(500);
    } finally {
      await cloud.pool.query(`ALTER TABLE branch_engine_settings DROP CONSTRAINT c7_refuse`);
    }
    expect((await branchOf()).tax_enabled).toBe(false);
    expect(await audits()).toEqual([]);
  });

  it('[01b B-6, B23] a stale or missing expected_version: 409 CONFIG_STALE / 400, nothing written; the version check runs before the merged-row rule, and a stale no-op is still 409', async () => {
    const stale = await branchOf();
    expect((await patchSettings({ expected_version: stale.version, min_gain_ms: 90_000 })).statusCode).toBe(200);
    const config = await configVersion();
    const auditCount = (await audits()).length;

    for (const payload of [{ min_gain_ms: 120_000 }, { min_gain_ms: 90_000 }, { day_stale_after_hours: 4 }]) {
      const response = await patchSettings({ expected_version: stale.version, ...payload });
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json().error).toMatchObject({ code: 'CONFIG_STALE', details: { entity: 'branch_settings', id: f.branches[0] } });
    }
    expect((await patchSettings({ min_gain_ms: 120_000 })).statusCode).toBe(400);
    expect((await patchSettings({ expected_version: (await branchOf()).version })).statusCode).toBe(400);

    expect(await configVersion()).toBe(config);
    expect(await audits()).toHaveLength(auditCount);
    expect((await engineRow()).min_gain_ms).toBe(90_000);
  });

  it.each([...RANGES.map(([field, min]) => [field, min] as [string, number]), ['returns_boost', false] as [string, boolean], ['tax_enabled', true] as [string, boolean], ['day_stale_after_hours', 20] as [string, number], ['day_min_gap_hours', 5] as [string, number]])(
    '[01b B-6, B23] a change to %s changes the version and the old version goes stale',
    async (field, value) => {
      const before = await branchOf();
      const changed = await patchSettings({ expected_version: before.version, [field]: value });
      expect(changed.statusCode, changed.body).toBe(200);
      expect(changed.json().data.branch.version).not.toBe(before.version);
      expect((await branchOf()).version).toBe(changed.json().data.branch.version);
      expect((await patchSettings({ expected_version: before.version, [field]: value })).statusCode).toBe(409);
    },
  );

  it('[01b B23] the version covers only what this write replaces: a rename keeps it, and answers the engine fields', async () => {
    const before = await branchOf();
    const renamed = await cloud.app.inject({ method: 'PATCH', url: `/v1/admin/branches/${f.branches[0]}`, headers: auth(), payload: { name: 'Gulberg' } });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json().data.branch).toEqual({ ...before, name: 'Gulberg' });
    expect((await branchOf()).version).toBe(before.version);
  });

  it('[01b B-6, S26] an unchanged PATCH is a no-op: 200 with the stored branch, 3 statements, no audit, no bump, no row write', async () => {
    const before = await branchOf();
    const config = await configVersion();
    const response = await patchSettings({ expected_version: before.version, weight_dine_in_pct: 100, returns_boost: true, tax_enabled: false });
    expect(response.statusCode, response.body).toBe(200);
    expect(counter.count).toBe(3);
    expect(response.json().data.branch).toEqual(before);
    expect(await audits()).toEqual([]);
    expect(await configVersion()).toBe(config);
    expect((await engineRow()).updated_at).toBe((await engineRow()).created_at);
  });

  it('[01b B-6, 01a §4.3 V3] the next GET /v1/sync/config delivers the new value in engine_settings: a hub up to date gets 304 before the PATCH, the new snapshot after', async () => {
    const held = await configVersion();
    const directory = Number((await cloud.pool.query(`SELECT directory_version FROM tenants WHERE tenant_id = $1`, [f.tenantId])).rows[0].directory_version);
    const poll = () =>
      cloud.app.inject({
        method: 'GET',
        url: `/v1/sync/config?config_version=${held}&directory_version=${directory}`,
        headers: { authorization: `Bearer ${f.branchKey}` },
      });
    expect((await poll()).statusCode).toBe(304);

    const patched = await patchCurrent({ order_abandon_ms: 7_200_000, table_lock_ttl_ms: 120_000, returns_boost: false });
    expect(patched.statusCode, patched.body).toBe(200);

    const next = await poll();
    expect(next.statusCode, next.body).toBe(200);
    const snapshot = BranchConfigSnapshotSchemaV4.parse(next.json().data.config.snapshot);
    expect(snapshot.config_version).toBe(held + 1);
    // [08c A-1] the snapshot's engine_settings carries comp_reason_chip_kinds, as the settings wire does
    const HUB_DEFAULTS = Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => k !== 'receipt_price_alert_bp' && k !== 'order_approval_over_minor' && k !== 'receive_prefilled')); // ⚠️ 08 v1.4.9 E6-6; 15 v0.3 O-10: off = absent
    expect(snapshot.engine_settings).toEqual({
      ...HUB_DEFAULTS,
      served_estimate_ms: null,
      ready_window_ms: 60_000, // 03b A-1
      kds_offline_ms: 30_000, // 03b A-1
      show_part_times_to_customers: true, // ⚠️ 01a v2.7.3 §5.2a PT-1 (STAB-5)
      order_abandon_ms: 7_200_000,
      table_lock_ttl_ms: 120_000,
      returns_boost: false,
    });
  });

  // A first writer through the real route, stopped inside its transaction after writing only an A-12 field; `second`
  // is sent once it is held, and the first commits only when Postgres reports the second blocked on the branch row.
  const raceAgainstEngineWrite = async (second: (heldVersion: string) => ReturnType<typeof patchSettings>) => {
    const held = await branchOf();
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const reachedHold = new Promise<void>((resolve) => (reached = resolve));
    holdBeforeBump = () => {
      holdBeforeBump = undefined; // the second request must not stop here
      reached();
      return released;
    };
    const first = patchSettings({ expected_version: held.version, weight_dine_in_pct: 150 });
    await reachedHold;
    const secondResponse = second(held.version);
    try {
      await blockedOnBranchRow();
    } finally {
      release();
    }
    const firstResponse = await first;
    expect(firstResponse.statusCode, firstResponse.body).toBe(200);
    return { held, first: firstResponse, second: await secondResponse };
  };
  const blockedOnBranchRow = async () => {
    for (let i = 0; i < 500; i += 1) {
      const blocked = await cloud.pool.query(
        `SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%FROM branches%FOR UPDATE%'`,
      );
      if (blocked.rows.length > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('the second request never blocked on the branch row');
  };

  it('[01b B23, B-6] race: a PATCH with the old version, blocked on the branch lock while another save commits an engine field, gets 409 CONFIG_STALE and keeps that value', async () => {
    const race = await raceAgainstEngineWrite((heldVersion) => patchSettings({ expected_version: heldVersion, weight_takeaway_pct: 300 }));
    expect(race.second.statusCode, race.second.body).toBe(409);
    expect(race.second.json().error).toMatchObject({ code: 'CONFIG_STALE', details: { entity: 'branch_settings', id: f.branches[0] } });
    expect(await engineRow()).toMatchObject({ weight_dine_in_pct: 150, weight_takeaway_pct: 200 });
    expect(await audits()).toHaveLength(1);
    expect((await branchOf()).version).toBe(race.first.json().data.branch.version);
  });

  it('[01b §6.9, B-6] race: a rename blocked on the branch lock while a save commits an engine field answers the committed values and version', async () => {
    const race = await raceAgainstEngineWrite(() =>
      cloud.app.inject({ method: 'PATCH', url: `/v1/admin/branches/${f.branches[0]}`, headers: auth(), payload: { name: 'Gulberg' } }),
    );
    expect(race.second.statusCode, race.second.body).toBe(200);
    expect(race.second.json().data.branch).toEqual(await branchOf());
    expect(race.second.json().data.branch).toMatchObject({ name: 'Gulberg', weight_dine_in_pct: 150, version: race.first.json().data.branch.version });
  });
});
