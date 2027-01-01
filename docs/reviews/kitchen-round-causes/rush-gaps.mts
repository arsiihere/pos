// Kitchen round, cause b: a hub's log is played again in the engine; prints each stretch in which the batch Tandoor stood empty
// while loads waited, and for whom each load waited. Run: tsx rush-gaps.mts <hub.sqlite> [how many]. The log is QA's rush (not in git).
import { createRequire } from 'node:module';
const Db = createRequire(new URL('../../../apps/hub/package.json', import.meta.url))('better-sqlite3');
import * as E from '../../../packages/engine/src/index.ts';
// rows of the log, read as they are
type Ev = { seq: number; event_type: string; recorded_at: number; payload: { station_id?: string; reason?: string; order_item_ids: string[] } };
const db = new Db(process.argv[2]!, { readonly: true });
const types = Object.values(E.ENGINE_REPLAY_EVENTS).flat();
const evs = db.prepare(`select * from events where event_type in (${types.map((t) => `'${t}'`)}) order by seq`).all().map((e: { payload: string }) => ({ ...e, payload: JSON.parse(e.payload) }));
const names = new Map(db.prepare('select order_item_id i, name n from order_lines').all().map((r: { i: string; n: string }) => [r.i, r.n]));
const cfg = JSON.parse(db.prepare('select s.body b from branch_config c join config_snapshots s using(snapshot_hash)').get().b);
const T = cfg.stations.find((s: { name: string }) => s.name === 'Tandoor').station_id, S0 = 9702, clock = (t: number) => new Date(t + 5 * 36e5).toISOString().slice(11, 19);
let s = E.buildEngineState([]), i = 0;
const out: Array<{ from: number; t: number; before: E.EngineState; mid: E.EngineState; fire: Ev }> = [];
const busy = (x: E.EngineState) => Object.values(x.lines).some((l) => l.station_id === T && (l.stage === 'cooking' || (l.stage === 'added' && l.fired_at !== null)));
let from: number | null = null, at: E.EngineState | null = null;
while (i < evs.length) {
  const t = evs[i].recorded_at; const ch: Ev[] = []; while (i < evs.length && evs[i].recorded_at === t) ch.push(evs[i++]);
  const fire = ch.find((e) => e.event_type === 'FireDispatched' && e.payload.station_id === T);
  if (from !== null && at !== null && fire && t - from > 25000) out.push({ from, t, before: at, mid: s, fire });
  s = E.applyEvents(s, ch as never, { strict: false });
  const q = Object.values(s.stations[T]?.loads ?? {}).length > 0;
  if (ch[0]!.seq > S0 && !busy(s) && q) { if (from === null) { from = t; at = s; } } else { from = null; at = null; }
}
console.log('stretches > 25 s with the Tandoor empty and loads waiting:', out.length);
for (const g of out.sort((a, b) => (b.t - b.from) - (a.t - a.from)).slice(0, Number(process.argv[3] ?? 4))) {
  const now = g.from + 1000, x = g.before, st = x.stations[T]!;
  console.log(`\n== empty ${clock(g.from)} -> ${clock(g.t)} (${((g.t - g.from) / 60000).toFixed(1)} min), then ${g.fire.payload.reason} of ${g.fire.payload.order_item_ids.length}`);
  for (const l of Object.values(st.loads).sort((a, b) => a.fire_ms - b.fire_ms).slice(0, 6)) {
    const q = l.order_item_ids.filter((id) => E.isQueued(x, x.lines[id]!, now));
    console.log(`  load fire ${clock(l.fire_ms)} booked ${clock(l.booked.start)}-${clock(l.booked.end)} ${names.get(l.order_item_ids[0])} x${l.order_item_ids.length}, queued ${q.length}/${l.order_item_ids.length}`);
    for (const id of l.order_item_ids.filter((y) => !q.includes(y)).slice(0, 2)) { const ln = x.lines[id]!, o = x.orders[ln.order_id]!; console.log('     waits on purpose:', names.get(id), 'for', o.groups[ln.group_id]!.line_ids.filter((y) => y !== id && x.lines[y] && !['done', 'served'].includes(x.lines[y]!.stage)).map((y) => `${names.get(y)}(${x.lines[y]!.stage}${x.lines[y]!.fired_at ? ',shown' : ''})`).slice(0, 4).join(', ')); }
  }
}
