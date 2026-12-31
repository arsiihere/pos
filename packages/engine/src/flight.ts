// ⚠️ 03a HD-1: the in-flight lines (COOKING, fired-not-started) of every station for the slip upkeep, gathered with one
// pass over the lines and then kept right by the lines each fold of a batch changed (slip.ts touchedKeys tells them). It
// belongs to one applyEvents call (BatchMaps), or to one fold or read outside a batch, and ends with it: never in the state
// or the module. The lists are those of a pass over the lines at that moment, in the order of `state.lines`.
import type { EngineLine, EngineState } from './state.js';

export function isInFlight(line: EngineLine): boolean {
  return line.stage === 'cooking' || (line.stage === 'added' && line.fired_at !== null);
}

export class FlightIndex {
  /** the place in `state.lines` of every line that was not served at the pass; null = nothing gathered */
  private place: Map<string, number> | null = null;
  private readonly flying = new Map<string, EngineLine>();
  private stations: Map<string, EngineLine[]> | null = null;

  /** the in-flight lines per station of `lines`: the map the last `changed` led to */
  of(lines: EngineState['lines']): ReadonlyMap<string, readonly EngineLine[]> {
    const place = this.place ?? this.gather(lines);
    if (this.stations === null) {
      this.stations = new Map();
      for (const l of [...this.flying.values()].sort((a, b) => place.get(a.order_item_id)! - place.get(b.order_item_id)!)) {
        const list = this.stations.get(l.station_id);
        if (list === undefined) this.stations.set(l.station_id, [l]);
        else list.push(l);
      }
    }
    return this.stations;
  }

  private gather(lines: EngineState['lines']): Map<string, number> {
    const place = new Map<string, number>();
    let n = 0;
    for (const id in lines) {
      const l = lines[id]!;
      n++;
      if (l.stage === 'served') continue;
      place.set(id, n);
      if (isInFlight(l)) this.flying.set(id, l);
    }
    this.place = place;
    return place;
  }

  /** One line of a fold's result, `before` = as the fold found it. A line without a known place: gathered anew. */
  changed(before: EngineLine | undefined, after: EngineLine | undefined): void {
    if (this.place === null) return;
    const id = (after ?? before)!.order_item_id;
    if (before === undefined || after === undefined) return this.drop();
    if (isInFlight(after)) {
      if (!this.place.has(id)) return this.drop();
      this.flying.set(id, after);
      this.stations = null;
    } else if (this.flying.delete(id)) this.stations = null;
  }

  drop(): void {
    this.place = null;
    this.flying.clear();
    this.stations = null;
  }
}
