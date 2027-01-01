// Kitchen round, causes a and b (docs/reviews/kitchen-round-causes.md). Reads the engine, changes nothing.
// Run: apps/hub/node_modules/.bin/tsx docs/reviews/kitchen-round-causes/causes.mts
import type { PosEvent } from '../../../packages/events/src/index.ts';
import { getTickIntents, isQueued, type EngineState, type TickDraft } from '../../../packages/engine/src/index.ts';
import { at, batchStation, doneEv, fold, kitchen, M, stamp, startEv, submit, T0 } from '../../../packages/engine/test/priority-kit.ts';

let k = 0;
const min = (ms: number) => `${((ms - T0) / M).toFixed(1)} min`;
const pass = (s: EngineState, now: number): EngineState =>
  fold(s, getTickIntents(s, now).map((d: TickDraft) => stamp({ ...d, payload: d.payload as unknown as Record<string, unknown>, event_id: '', tenant_id: 't', branch_id: 'b', occurred_at: now, recorded_at: now, actor_id: null, device_id: 'hub', seq: (k += 1) } as PosEvent, now)));
/** ticks every 5 s from `from` to `to` */
const run = (s: EngineState, from: number, to: number): EngineState => {
  for (let t = from; t <= to; t += 5000) s = pass(s, t);
  return s;
};

console.log('a) Done pressed late: BBQ with 1 place, 10 min a dish');
{
  let s = kitchen([{ station_id: 'K', capacity: 1 }]);
  s = submit(s, 'O1', [{ id: 'A', station: 'K', cook: 10 * M }], T0).state;
  s = pass(s, T0);
  s = fold(s, [startEv('O1', 'A', T0)]);
  s = submit(s, 'O2', [{ id: 'B', station: 'K', cook: 10 * M }], T0).state;
  const planned = s.lines.B!.fire_ms!;
  s = run(s, T0 + 5000, at(11)); // A is still cooking: nobody pressed Done
  console.log(`   the next dish: planned ${min(planned)}, shown ${s.lines.B!.fired_at === null ? 'not by 11.0 min' : min(s.lines.B!.fired_at)}, A still ${s.lines.A!.stage}`);
}

console.log('b) Batch Tandoor (30), one garlic naan of an order of its own waits');
for (const mixed of [false, true]) {
  let s = kitchen([{ station_id: 'K', capacity: 8 }, batchStation('B', { capacity: 30, freshness_window_ms: 10 * M })]);
  s = submit(s, 'O1', [{ id: 'KU', station: 'B', cook: 12 * M, batch: true }], T0).state; // a load in the oven
  s = pass(s, T0);
  s = fold(s, [startEv('O1', 'KU', T0)]);
  if (mixed) s = submit(s, 'O2', [{ id: 'BOTI', station: 'K', cook: 16 * M }, { id: 'N2', station: 'B', cook: 4 * M, batch: true }], T0).state; // bread timed to a boti
  s = submit(s, 'O3', [{ id: 'N3', station: 'B', cook: 4 * M, batch: true }], at(0.5)).state; // the lone bread
  s = pass(s, at(1));
  if (mixed) s = fold(s, [startEv('O2', 'BOTI', at(1))]);
  s = fold(s, [doneEv('O1', 'KU', at(5))]); // the oven is free at 5 min, 7 min before its plan
  const load = Object.values(s.stations.B!.loads).find((l) => l.order_item_ids.includes('N3'))!;
  const q = load.order_item_ids.map((id) => `${id} ${isQueued(s, s.lines[id]!, at(5)) ? 'waits for nobody' : 'timed to its boti'}`).join(', ');
  s = run(s, at(5), at(20));
  console.log(`   ${mixed ? 'in one load with a timed bread' : 'alone in its load'}: [${q}] oven free at 5.0 min, lone bread shown ${min(s.lines.N3!.fired_at!)}`);
}
