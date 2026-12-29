import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemMinutes, shownMinutes } from '../../src/guest/item-time';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

// 02q P-2 (T-22, hub rows): the time that stands on a dish.
let hub: TestHub;
beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub);
  const m = fixtureMenu();
  openDay(hub, { menu: { ...m, stations: m.stations.map((s) => ({ ...s, station_type: 'slot' as const })), items: m.items.map((i) => (i.item_id === FX.naan ? { ...i, program_id: null, cook_time_ms: 7 * 60_000, prep_buffer_ms: 60_000 } : i)) } });
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});
const state = (o: (s: EngineState) => EngineState = (s) => s) => o(hub.deps.state.get() as EngineState);
const times = (s = state(), config = branchConfig()!) => itemMinutes(s, config, hub.clock.branchNow());

describe('02q P-2: item time', () => {
  it('minutes to 10, then the next 5', () => expect([0, 1, 540_000, 600_000, 600_001, 1_380_000].map(shownMinutes)).toEqual([0, 1, 9, 10, 15, 25]));

  it('cook and prep of a quiet kitchen; the way to the pass and the padding on top; a dish that stands ready is 0', () => {
    const quiet = times()[FX.naan]!;
    expect(quiet).toBeGreaterThanOrEqual(8);
    const c = branchConfig()!;
    const naan = c.items.find((i) => i.item_id === FX.naan)!;
    const far = { ...c, stations: c.stations.map((s) => (s.station_id === naan.station_id ? { ...s, carry_times: [{ point_id: s.point_id, carry_ms: 20 * 60_000 }] } : s)) };
    expect(times(state(), far)[FX.naan]!).toBeGreaterThanOrEqual(quiet + 15);
    expect(times(state(), { ...c, items: c.items.map((i) => (i === naan ? { ...i, is_ready_item: true } : i)) })[FX.naan]).toBe(0);
  });

  it('a paused station and a closed day have no time; a deal takes its slowest part, and none when one has none', () => {
    const c = branchConfig()!;
    const naan = c.items.find((i) => i.item_id === FX.naan)!;
    const slow = { ...naan, item_id: 'SLOW', cook_time_ms: 40 * 60_000 };
    const deal = { ...c.deals[0]!, deal_id: 'D', parts: [naan, slow].map((i, k) => ({ deal_part_id: `P${k}`, quantity: 1, sort_order: k, choices: [{ item_id: i.item_id, extra_price_minor: 0, sort_order: 0 }] })) } as unknown as (typeof c.deals)[number];
    const config = { ...c, items: [...c.items, slow], deals: [deal] };
    const all = times(state(), config);
    expect(all['D']).toBe(all['SLOW']);
    const paused = state((s) => ({ ...s, stations: { ...s.stations, [naan.station_id]: { ...s.stations[naan.station_id]!, paused: true } } }));
    expect(times(paused, config)).not.toHaveProperty(FX.naan);
    expect(times(paused, config)).not.toHaveProperty('D');
    expect(times(state((s) => ({ ...s, business_day: null })))).toEqual({});
  });
});
