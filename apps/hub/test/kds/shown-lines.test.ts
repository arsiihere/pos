// ⚠️ 03a HD-2: one pass over the lines serves the screens of every station; each station gets the ids, in the order, that
// its own pass gave before.
import type { EngineState } from '@pos/engine';
import { describe, expect, it } from 'vitest';
import { shownLineIds } from '../../src/ws/kds-catch-up';

/** as it stood: one pass for each station */
function before(state: EngineState, station_id: string): string[] {
  const ids: string[] = [];
  for (const id in state.lines) {
    const l = state.lines[id]!;
    if (state.orders[l.order_id]?.held === true) continue;
    if (l.station_id === station_id && (l.stage === 'added' || l.stage === 'cooking')) ids.push(id);
  }
  return ids;
}

describe('[03a HD-2] the lines of the kitchen screens', () => {
  it('the same ids in the same order for each station, from one pass', () => {
    const stages = ['added', 'cooking', 'done', 'served'];
    const lines = Object.fromEntries(Array.from({ length: 240 }, (_, i) => [`L${(i * 7919) % 1000}`, { station_id: `S${(i * 5) % 3}`, stage: stages[(i * 3) % 4], order_id: `O${i % 9}` }]));
    // O3 is held, O8 is not in the engine
    const orders = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`O${i}`, i === 3 ? { held: true } : i === 4 ? { held: false } : {}]));
    let passes = 0;
    const counted = new Proxy(lines, { ownKeys: (t) => (passes++, Reflect.ownKeys(t)) });
    const got = shownLineIds({ lines: counted, orders } as unknown as EngineState);
    expect(passes).toBe(1);
    const state = { lines, orders } as unknown as EngineState;
    expect([...got.keys()].sort()).toEqual(['S0', 'S1', 'S2']);
    for (const [station_id, ids] of got) {
      expect([...ids]).toEqual(before(state, station_id));
      expect(ids.size).toBeGreaterThan(20);
    }
  });
});
