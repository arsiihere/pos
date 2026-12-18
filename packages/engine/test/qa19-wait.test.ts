// ⚠️ 03a v1.2.21 WT-1 (QA19-3, lead ruling 10 Dec 2026): the menu tile's wait (stations-live wait_ms) is read on the
// profile a new line is placed against (pass 1 re-places the hidden lines, as calculateETA does), so a Done that frees
// a unit shows on the tile at once, with no send, and the tile agrees with the cart's eta-preview.
import { describe, expect, it } from 'vitest';
import { calculateETA, getTickIntents, stationsLive, type EngineState, type TickDraft } from '../src/index';
import { at, doneEv, fold, kitchen, M, proposed, stamp, startEv, submit, T0 } from './priority-kit';
import type { PosEvent } from '@pos/events';

let k = 0;
function asEvents(drafts: readonly TickDraft[], now: number): PosEvent[] {
  return drafts.map((d) => stamp({ ...d, payload: d.payload as unknown as Record<string, unknown>, event_id: '', tenant_id: 't', branch_id: 'b', occurred_at: now, recorded_at: now, actor_id: null, device_id: 'hub', seq: (k += 1) } as PosEvent, now));
}
const pass = (s: EngineState, now: number) => fold(s, asEvents(getTickIntents(s, now), now));
const REF = 20 * M;
/** the tile: wait + the reference cook (no prep, no padding) */
const tile = (s: EngineState, now: number) => stationsLive(s, now, ['K']).stations[0]!.wait_ms + REF;
/** the cart: a takeaway of one reference line, as eta-preview plans it */
const cart = (s: EngineState, now: number) => calculateETA(s, proposed('Q', [{ id: 'Q1', station: 'K', cook: REF }], { order_type: 'takeaway' }), now, {}).lines[0]!.eta_ms - now;

function rng(seed: number): () => number {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

describe('03a v1.2.21 WT-1: the tile wait is the cart wait', () => {
  it('[03a WT-1, QA19-3] a Done frees a Karahi unit: the tile drops with no send, to the time the cart quotes', () => {
    let s = kitchen([{ station_id: 'K', capacity: 2, reference_cook_ms: REF }, { station_id: 'B', capacity: 2, reference_cook_ms: 30 * M }]);
    s = pass(s, at(1));
    s = submit(s, 'O1', [{ id: 'K1', station: 'K', cook: REF }, { id: 'B1', station: 'B', cook: 18 * M }], at(1)).state;
    s = submit(s, 'O2', [{ id: 'K2', station: 'K', cook: REF }], at(1)).state;
    s = pass(s, at(3));
    s = submit(s, 'O3', [{ id: 'K3', station: 'K', cook: REF }], at(3)).state;
    s = pass(s, at(6));
    s = fold(s, [startEv('O1', 'B1', at(6)), doneEv('O1', 'B1', at(6))]);
    s = pass(s, at(6));
    s = pass(s, at(10));
    s = submit(s, 'O4', [{ id: 'K4', station: 'K', cook: REF }], at(10), { order_type: 'takeaway' }).state;
    s = pass(s, at(13));
    s = fold(s, [startEv('O2', 'K2', at(13))]);
    const before = tile(s, at(13));
    s = fold(s, [doneEv('O2', 'K2', at(13))]); // K2 done at once: a unit is free
    s = pass(s, at(13));
    expect(tile(s, at(13))).toBeLessThan(before);
    expect(tile(s, at(13))).toBe(cart(s, at(13)));
  });

  it('[03a WT-1] property: through submits, fires, Starts and early Dones, the tile always equals the cart', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rng(seed);
      let s = kitchen([{ station_id: 'K', capacity: 2, reference_cook_ms: REF }, { station_id: 'B', capacity: 2, reference_cook_ms: 30 * M }]);
      let now = T0;
      let n = 0;
      for (let step = 0; step < 40; step++) {
        const x = r();
        if (x < 0.25) {
          n += 1;
          const items = [{ id: `K${n}`, station: 'K', cook: REF }, ...(r() < 0.6 ? [{ id: `B${n}`, station: 'B', cook: Math.round(10 + r() * 30) * M }] : [])];
          s = submit(s, `O${n}`, items, now, { order_type: r() < 0.4 ? 'takeaway' : 'dine_in' }).state;
        } else if (x < 0.45) {
          now += Math.round(r() * 5) * M;
          s = pass(s, now);
        } else {
          const cooking = x >= 0.65;
          const ls = Object.values(s.lines).filter((l) => (cooking ? l.stage === 'cooking' : l.stage === 'added' && l.fired_at !== null));
          if (ls.length === 0) continue;
          const l = ls[Math.floor(r() * ls.length)]!;
          s = fold(s, [(cooking ? doneEv : startEv)(l.order_id, l.order_item_id, now)]);
          if (cooking) s = pass(s, now);
        }
        expect(tile(s, now), `seed ${seed} step ${step}`).toBe(cart(s, now));
      }
    }
  });
});
