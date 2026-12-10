// EXPERIMENT (lane-05/formula-redteam): a §3.12 scenario (priority-before-kit) as a red-team day.
import type { Scenario } from '../priority-before-kit';
import { RUSH_HOLD } from '../priority-after-kit';
import type { Day, OType } from './drive';

export const asDay = (sc: Scenario): Day => ({
  stations: sc.stations.map((s) => ({ id: s.station_id, cap: s.capacity!, ...(s.station_id === 'N' ? { batch: true } : {}) })),
  orders: sc.orders.map((o) => ({ id: o.id, at: o.at, type: (o.opts?.order_type ?? 'dine_in') as OType, items: o.items.map((i) => ({ id: i.id, st: i.station!, cook: i.cook, units: i.units ?? 1, batch: i.batch === true, hold: RUSH_HOLD[i.station!]! })) })),
  extra: (id) => sc.doneDelta?.[id] ?? 0,
  overruns: { K: [0.5], H: [0.5], B: [0.5], N: [0.5] },
});
