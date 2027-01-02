// 23 v0.2 §5, E-7, E-11, E-11a, E-12 (03b KR4-2 … KR4-5, KR4-10): a dish's own late times on the hub. The kitchen's line, the
// Pass's line, the tile, the sheet and the kitchen's notice take the six values from one place, so they say one number.
import { performance } from 'node:perf_hooks';
import { dishLate, lateFromDishes, LATE_RULE_DEFAULTS, orderLate, ownLateRule, type LineDetail } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { currentDirectory } from '../../src/auth/guards';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { resetSlipReaders } from '../../src/engine-host/slip-readers';
import { guestMenu } from '../../src/guest/menu';
import { buildLineDetails } from '../../src/kds/details';
import { seatingOrdersBody } from '../../src/orders/queries/seating-orders';
import { lateDish } from '../../src/orders/round-late';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { currentConfigEntry, runBranchConfigHooks, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { heldWithNewRule, lateRuleNow, registerOrderRules } from '../../src/sync/order-rules';
import { tableMapBody } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, pairKds } from '../kds/fixtures';
import { fixtureMenu } from './fixtures';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;

describe('[23 §5] a dish with late times of its own', () => {
  let hub: TestHub;
  let stop: () => void = () => undefined;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    hub = await createTestHub({ provisioned: true });
    await seedDirectory(hub);
    for (const name of ['table_locks', 'pass_closures', 'ready_retarget', 'served_estimate', 'kds_presence', 'bag_ready_deadline', 'fiscal_outbox_stuck']) unregisterTick(name);
  });
  afterEach(async () => {
    stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetHostFlags();
    resetSlipReaders();
    await hub.close();
  });

  const engine = (): EngineState => hub.deps.state.get() as EngineState;
  const open = (over: Partial<BranchConfig> = {}): void => {
    const menu = fixtureMenu();
    openDay(hub, { menu: { ...menu, ...over, engine_settings: { ...menu.engine_settings, ...(over.engine_settings ?? {}) } } });
    pairKds(hub, { stationId: FX.station });
    hub.deps.db.prepare('UPDATE alert_flags SET dirty = 0').run();
    stop = startTickLoop(hub.deps, { error: vi.fn() });
  };
  const pass = async (at: number): Promise<void> => {
    hub.clock.set(at);
    await vi.advanceTimersByTimeAsync(TICK_MS);
  };
  const category = (item_id: string) => fixtureMenu().items.find((i) => i.item_id === item_id)!.category_id;
  const notices = (kind: string) => (hub.deps.db.prepare('SELECT state, close_reason, details_json FROM alerts WHERE kind = ? ORDER BY rowid').all(kind) as Array<{ state: string; close_reason: string | null; details_json: string }>).map((r) => ({ state: r.state, reason: r.close_reason, minutes: (JSON.parse(r.details_json) as { minutes_late?: number }).minutes_late }));

  /** every screen's answer for the table's only order, now */
  const numbers = (order_id: string) => {
    const now_ms = hub.clock.branchNow();
    const lines = engine().orders[order_id]!.line_ids.map((id) => engine().lines[id]!);
    const details = buildLineDetails(hub.deps.db, engine(), lines.map((l) => l.order_item_id));
    // what kitchen screen and Pass do with the line they get: its times and its `late`
    const screen = lines.map((l) => {
      const d: LineDetail = details.get(l.order_item_id)!;
      return { ...lateDish(l), prep_ms: d.prep_ms, cook_ms: d.cook_ms, rule: d.late };
    });
    const map = tableMapBody(hub.deps.db, { staffId: 'S_WAIT', deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: engine(), now: now_ms } });
    const tile = map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((t) => t.table_id === FX.table)!;
    const [sheet] = seatingOrdersBody(hub.deps.db, engine(), currentDirectory(hub.app), 'SEAT1', now_ms, { warn: () => undefined }).orders;
    return {
      kitchen: Math.max(0, ...screen.map((d) => dishLate(d, now_ms)?.minutes ?? 0)),
      pass: orderLate({ dishes: screen, promise_ms: null, now_ms })?.minutes ?? 0,
      tile: tile.late_min ?? 0,
      sheet: lateFromDishes({ ...sheet!, now_ms })?.minutes ?? 0,
    };
  };
  const all = (n: number) => ({ kitchen: n, pass: n, tile: n, sheet: n });

  const fire = (item_id: string, id = 'L1') => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: id, item_id }] });
    fireLines(hub, FX.station, [id]);
    const at = hub.clock.branchNow();
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', payload: { order_item_id: id, started_at: at, source: 'tap' } }]);
    const l = engine().lines[id]!;
    return { order_id, due: l.started_at! + l.cook_ms, cook: l.cook_ms };
  };

  it('orange and alert at its own minutes, the same number on every screen and in the notice', async () => {
    open({ order_rules: { 'late.orange_pct': { items: { [FX.naan]: 110 } }, 'late.orange_min': { items: { [FX.naan]: 6 } }, 'late.alert_min': { items: { [FX.naan]: 9 } } } } as Partial<BranchConfig>);
    const { order_id, due } = fire(FX.naan);
    hub.clock.set(due + 6 * MIN - 1);
    expect(numbers(order_id)).toEqual(all(0));
    hub.clock.set(due + 6 * MIN);
    expect(numbers(order_id)).toEqual(all(6));
    await pass(due + 9 * MIN - 1);
    expect(notices('line_cooking_long')).toEqual([]);
    await pass(due + 9 * MIN);
    expect(notices('line_cooking_long')).toMatchObject([{ state: 'open', minutes: 9 }]);
    expect(numbers(order_id)).toEqual(all(9));
  });

  it('the category\'s and the branch\'s values reach the dish; the line says nothing when all is as usual', () => {
    open({ order_rules: { 'late.stands_min': { base: 7, categories: { [category(FX.naan)]: 12 }, items: { [FX.piece]: 5 } } } } as Partial<BranchConfig>);
    expect([lateRuleNow(FX.naan).stands_min, lateRuleNow(FX.piece).stands_min, lateRuleNow('GONE').stands_min, lateRuleNow(null).stands_min]).toEqual([12, 5, 7, 7]);
    const { order_id } = fire(FX.piece, 'P');
    expect(Object.hasOwn(buildLineDetails(hub.deps.db, engine(), ['P']).get('P')!, 'late')).toBe(false);
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N', item_id: FX.naan }] });
    expect(buildLineDetails(hub.deps.db, engine(), ['N']).get('N')!.late).toEqual({ ...LATE_RULE_DEFAULTS, stands_min: 12 });
    expect(order_id).not.toBe('');
  });

  it('the alert switched off: no notice however late, the orange and its minutes stay', async () => {
    open({ order_rules: { 'late.alert_pct': { items: { [FX.naan]: 'off' } } } } as Partial<BranchConfig>);
    const { order_id, due } = fire(FX.naan);
    await pass(due + 60 * MIN);
    await pass(due + 60 * MIN + TICK_MS);
    expect(notices('line_cooking_long')).toEqual([]);
    expect(numbers(order_id).pass).toBeGreaterThanOrEqual(60);
  });

  const applyRules = (order_rules: unknown): void => {
    const entry = currentConfigEntry()!;
    const next = { ...entry.config, order_rules } as BranchConfig;
    hub.deps.writer.run((tx) => {
      tx.append([{ stream_type: 'hub', stream_id: tx.branchId, event_type: 'BranchConfigApplied', schema_version: 1, payload: { config_version: entry.configVersion, snapshot_schema_version: 4, snapshot_hash: entry.snapshotHash, previous_config_version: entry.configVersion }, occurred_at: tx.clock.branchNow(), actor_id: null, device_id: 'hub' }]);
      runBranchConfigHooks(entry.config, next, tx);
      tx.onCommit(() => swapBranchConfig({ ...entry, config: next }));
    });
  };

  it('[E-13] a limit lowered, raised and switched off with dishes on the fire: the notice follows at the next tick, closed as obsolete, never as done', async () => {
    open();
    const { order_id, due } = fire(FX.naan);
    await pass(due + 2 * MIN);
    expect([notices('line_cooking_long'), numbers(order_id)]).toEqual([[], all(2)]);
    applyRules({ 'late.orange_min': { base: 0 }, 'late.alert_min': { base: 1 }, 'late.alert_pct': { base: 110 }, 'late.orange_pct': { base: 110 } });
    await pass(due + 2 * MIN + TICK_MS);
    expect(notices('line_cooking_long')).toMatchObject([{ state: 'open' }]);
    applyRules({ 'late.orange_min': { base: 30 } });
    expect(numbers(order_id)).toEqual(all(0));
    await pass(due + 2 * MIN + 2 * TICK_MS);
    expect(notices('line_cooking_long')).toMatchObject([{ state: 'closed', reason: 'obsolete' }]);
    applyRules(undefined);
    await pass(due + 20 * MIN);
    expect(notices('line_cooking_long')).toMatchObject([{ state: 'closed' }, { state: 'open' }]);
    applyRules({ 'late.alert_pct': { items: { [FX.naan]: 'off' } } });
    await pass(due + 20 * MIN + TICK_MS);
    expect(notices('line_cooking_long')).toMatchObject([{ reason: 'obsolete' }, { state: 'closed', reason: 'obsolete' }]);
  });

  const fireOnly = async (item_id: string) => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'L1', item_id }] });
    fireLines(hub, FX.station, ['L1']);
    const l = engine().lines.L1!;
    return { fired: l.fired_at!, cook: l.cook_ms };
  };
  it('[E-10] "Press Start" at its own minutes: the line notice then, the station notice never before them', async () => {
    open({ order_rules: { 'late.press_start_min': { items: { [FX.naan]: 20 } } } } as Partial<BranchConfig>);
    const { fired, cook } = await fireOnly(FX.naan);
    expect(cook).toBeLessThan(20 * MIN);
    await pass(fired + 20 * MIN - 1);
    expect([notices('line_not_started'), notices('station_not_started')]).toEqual([[], []]);
    await pass(fired + 20 * MIN);
    expect([notices('line_not_started').length, notices('station_not_started').length]).toEqual([1, 1]);
  });
  it('[E-10] "Press Start" off: no line notice at all; the station\'s comes at the dish\'s own time', async () => {
    open({ order_rules: { 'late.press_start_min': { base: 'off' } } } as Partial<BranchConfig>);
    const { fired, cook } = await fireOnly(FX.naan);
    await pass(fired + Math.max(cook, 2 * MIN) - 1);
    expect([notices('line_not_started'), notices('station_not_started')]).toEqual([[], []]);
    await pass(fired + Math.max(cook, 2 * MIN));
    expect([notices('line_not_started').length, notices('station_not_started').length]).toEqual([0, 1]);
  });

  it('[23 §3, 22 K-7] the guest\'s menu never carries the settings', () => {
    open({ order_rules: { 'late.orange_pct': { base: 140, items: { [FX.naan]: 300 } } } } as Partial<BranchConfig>);
    const menu = JSON.stringify(guestMenu(currentConfigEntry()!.config, '2026-11-01'));
    expect([menu.includes(FX.naan), /order_rules|late\./.test(menu)]).toEqual([true, false]);
  });

  it('[E-13] the lines to send again are those whose six values changed, only in the commit of the new settings', () => {
    open();
    fire(FX.naan);
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'P', item_id: FX.piece }] });
    const applied = [{ event_type: 'BranchConfigApplied' }] as never;
    applyRules({ 'late.stands_min': { items: { [FX.naan]: 9 } } });
    expect(heldWithNewRule(new Set(['L1', 'P']), applied)).toEqual(['L1']);
    expect(heldWithNewRule(new Set(['L1', 'P']), [])).toEqual([]);
    applyRules(undefined);
    expect(heldWithNewRule(new Set(['L1', 'P']), applied)).toEqual(['L1']);
    applyRules(undefined);
    expect(heldWithNewRule(new Set(['L1', 'P']), applied)).toEqual([]);
  });

  it('nothing set, a broken value, an unknown key: as usual, with one line in the log', () => {
    const warn = vi.fn();
    registerOrderRules({ warn } as never);
    open({ order_rules: { 'late.orange_pct': { base: 'much', items: { [FX.naan]: 140 } }, 'later.thing': { base: 1 }, 'late.stands_min': 9 } } as Partial<BranchConfig>);
    expect(lateRuleNow(FX.piece)).toEqual(LATE_RULE_DEFAULTS);
    expect(lateRuleNow(FX.naan)).toEqual({ ...LATE_RULE_DEFAULTS, orange_pct: 140 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toEqual({ values: ['late.orange_pct base', 'later.thing', 'late.stands_min'], count: 3 });
  });

  it('[E-12] an old snapshot, or a cloud not yet updated, keeps its 140; the new key goes before it', () => {
    open({ engine_settings: { dish_late_pct: 140 } } as Partial<BranchConfig>);
    expect([lateRuleNow(FX.naan).orange_pct, lateRuleNow(null).orange_pct]).toEqual([140, 140]);
  });
  it('[E-12] both keys: `order_rules` counts', () => {
    open({ engine_settings: { dish_late_pct: 140 }, order_rules: { 'late.orange_pct': { base: 160, items: { [FX.naan]: 125 } } } } as unknown as Partial<BranchConfig>);
    expect([lateRuleNow(FX.naan).orange_pct, lateRuleNow(FX.piece).orange_pct]).toEqual([125, 160]);
    expect(ownLateRule(lateRuleNow(FX.naan))).toBeUndefined();
  });
});
