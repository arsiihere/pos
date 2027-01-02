import type { EngineState } from '@pos/engine';
import type { BranchConfig, OrderLinesMovedPayload } from '@pos/events';
import { carryTo, routedPointOf, zoneOf } from '../build-submit.js';
import type { OrderType, SubmitInput } from '../contracts.js';
import type { ChangeLine } from './dishes.js';

type Moved = OrderLinesMovedPayload['lines'][number];
interface Where {
  type: OrderType;
  /** of a table, for the zone's own routes */
  table_id: string | null;
}

/**
 * R-12: the Pass point, and for a dish not started whether the target's type has another station (01a alternates). Everything
 * else stays where it is. `null` station = nothing to say about it.
 */
export function placeOf(config: BranchConfig, state: EngineState, l: ChangeLine, from: Where, to: Where, movable: boolean): { point_id: string | null; station?: NonNullable<Moved['station']>; other: boolean } {
  const stations = new Map(config.stations.map((s) => [s.station_id, s]));
  const line = state.lines[l.order_item_id];
  const now = line?.station_id ?? l.station_id;
  if (now === null || l.line_kind === 'deal') return { point_id: null, other: false };
  const at = stations.get(now);
  const keep = { point_id: at === undefined ? (line?.point_id ?? null) : routedPointOf(config, at, to.type), other: false };
  if (from.type === to.type || line === undefined || !movable) return keep;

  const item = config.items.find((i) => i.item_id === l.item_id);
  if (item === undefined) return keep;
  const ways = (w: Where) => {
    const routed = zoneOf(config, { order_type: w.type } as SubmitInput, w.table_id)?.routes.find((r) => r.item_id === item.item_id)?.station_id ?? item.station_id;
    const rows = stations.get(routed)?.alternates.filter((a) => a.order_types.includes(w.type)) ?? [];
    const home = rows.find((a) => a.home_for_order_types.includes(w.type))?.station_id ?? routed;
    return { home, all: [...new Set([routed, ...rows.map((a) => a.station_id)])] };
  };
  const old = ways(from);
  const next = ways(to);
  const station_id = next.home === old.home && next.all.includes(now) ? now : next.home;
  const station = stations.get(station_id);
  if (station === undefined) return keep;
  const point_id = routedPointOf(config, station, to.type);
  return {
    point_id,
    station: {
      station_id,
      carry_ms: carryTo(stations, station_id, point_id),
      alternates: next.all.filter((id) => id !== station_id).map((id) => ({ station_id: id, carry_ms: carryTo(stations, id, point_id), home: id === next.home })),
    },
    other: station_id !== now,
  };
}
