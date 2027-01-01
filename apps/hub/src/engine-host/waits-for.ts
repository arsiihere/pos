import type { EngineLine, EngineState } from '@pos/engine';
import type { StationPlanLine } from '@pos/events';
import { lineName } from '../kds/line-names.js';
import { customerReadyAt } from '../print/render/ready-at.js';

// ⚠️ 03b v1.0.55 KR4-6: why an unfired dish waits — the slowest open dish of its serve group, by the plan as it stands (no
// planning change, 0 statements). Slowest = the latest planned land; dishes planned to land together are told apart by
// who must start first. A dish that is itself the slowest, or that is served on its own, waits for none.

const open = (l: EngineLine | undefined): l is EngineLine => l !== undefined && (l.stage === 'added' || l.stage === 'cooking') && l.units > 0;
const begins = (l: EngineLine): number => l.started_at ?? l.fired_at ?? l.fire_ms ?? Number.POSITIVE_INFINITY;

export function waitsFor(state: EngineState, order_item_id: string): NonNullable<StationPlanLine['waits_for']> | null {
  const line = state.lines[order_item_id];
  const order = line === undefined ? undefined : state.orders[line.order_id];
  if (line === undefined || order === undefined) return null;
  const together = (l: EngineLine): boolean => order.pickup_at_ms !== null || l.serve_mode === 'sync'; // as groupReadiness
  if (!together(line)) return null;
  const mates = (order.groups[line.group_id]?.line_ids ?? []).map((id) => state.lines[id]).filter((l): l is EngineLine => open(l) && together(l));
  let slowest = line;
  let land = customerReadyAt(state, line)?.land_at ?? Number.NEGATIVE_INFINITY;
  for (const l of mates) {
    const at = customerReadyAt(state, l)?.land_at ?? Number.NEGATIVE_INFINITY;
    if (at < land || (at === land && begins(l) >= begins(slowest))) continue;
    slowest = l;
    land = at;
  }
  const name = lineName(slowest.order_item_id);
  // the same dish in several pieces (02b step 4a) never waits for itself
  if (slowest === line || name === null || name === lineName(order_item_id)) return null;
  const units = mates.filter((l) => lineName(l.order_item_id) === name).reduce((n, l) => n + l.units, 0);
  return { name, units };
}
