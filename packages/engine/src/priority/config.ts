// 03d v1.0 Smart kitchen priority (lane-05/priority-build STEP 0 prototype): the switch, its platform-admin policies,
// the per-station levels and "When to fire a batch", and the per-line hold time, read from state only (03d §2.2: the
// switch and policies come from state.config, set by EngineConfigApplied; never a clock or a host flag).
// The keys are optional payload fields the engine reads as they are (03d §3.1 S-3, §3.3a BF-7, §3.7 W-1, §3.8 H-2);
// absent = OFF / Fire now / Normal / hold 0, so a state without them is 03a v1.2.20 exactly (03d §2.1).
// STEP 0 reads them through these accessors; the @pos/events schemas (K-1, K-3) are not changed in step 0.
import type { EngineLine, EngineState } from '../state.js';
import type { AdaptivePolicy } from './adaptive.js';

export type SmartPolicies = {
  enabled: boolean;
  shadow: boolean;
  epsilon_ms: number; // ε, "slack near zero" (§3.1a PL-1, default 2 min, OQ-5)
  padding_reserve_ms: number; // padding always left (§2.4, default 1 min)
  keep_spendable: boolean; // B-3 (default true, OQ-2)
  early_pull: boolean; // R1 E-2 (default true)
  // owner ruling step 0.5 (1): R3 tolerance — 'quality' strict R3 (wait 0; the default, step 0.6), 'balanced' a dish may fire before its
  // partner can start if its expected wait stays within its own hold, 'speed' today's early fire (03a EF-1)
  r3_tolerance: 'quality' | 'balanced' | 'speed';
  // EXPERIMENT (formula red team): present = the adaptive reserve replaces padding_reserve_ms for every push (R2)
  adaptive?: AdaptivePolicy;
};
// owner ruling step 0.5: reserve 2 min (2), ε 1 min (3); step 0.6 (2): R3 'quality' — the decision rule picked it
// (balanced lets ready dishes wait past their hold on 5a, 5b and 5c)
export const SMART_DEFAULTS: SmartPolicies = { enabled: false, shadow: false, epsilon_ms: 60_000, padding_reserve_ms: 120_000, keep_spendable: true, early_pull: true, r3_tolerance: 'quality' };

export type Level = 'higher' | 'normal' | 'lower';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery' | 'parking';
export type BatchFire = { policy: 'fire_now' | 'wait_to_fill' | 'full_only'; wait_ms: number | null };

type SmartConfig = { smart_priority?: Partial<SmartPolicies> };
type StationExtra = { levels?: Partial<Record<OrderType, Level>>; batch_fire?: { policy: BatchFire['policy']; wait_ms?: number } };

// §3.1 S-3, PL-2: the switch and policies in force (absent key = OFF, an absent policy reads its default).
export function smartOf(state: EngineState): SmartPolicies {
  const sp = (state.config as unknown as SmartConfig | null)?.smart_priority;
  return sp === undefined ? SMART_DEFAULTS : { ...SMART_DEFAULTS, ...sp };
}

export function smartOn(state: EngineState): boolean {
  return (state.config as unknown as SmartConfig | null)?.smart_priority?.enabled === true;
}

function stationCfg(state: EngineState, station_id: string): (StationExtra & { policy: string; station_type: string }) | undefined {
  return state.config?.stations.find((s) => s.station_id === station_id) as unknown as (StationExtra & { policy: string; station_type: string }) | undefined;
}

// §3.0 "Smart station": a Waada Guard station of a branch with the switch ON (OQ-9). A station the config no longer
// lists keeps the 01a defaults (Waada Guard), as stationPolicy does.
export function smartStation(state: EngineState, station_id: string): boolean {
  if (!smartOn(state)) return false;
  const cfg = stationCfg(state, station_id);
  return cfg === undefined || cfg.policy === 'waada_guard';
}

// §3.7 W-1: the station's order-type level (absent = Normal).
export function levelOf(state: EngineState, station_id: string, order_type: OrderType): Level {
  return stationCfg(state, station_id)?.levels?.[order_type] ?? 'normal';
}
export const levelRank = (l: Level): number => (l === 'higher' ? 0 : l === 'normal' ? 1 : 2);

// §3.3a BF-1, BF-2, BF-7: "When to fire a batch" — read whether the switch is ON or OFF; only on a Waada Guard batch
// station (an EDF / FIFO batch station, a slot station, or the key absent = Fire now, today's 03a v1.2.20).
export function batchFireOf(state: EngineState, station_id: string): BatchFire {
  const cfg = stationCfg(state, station_id);
  const bf = cfg?.batch_fire;
  if (cfg === undefined || bf === undefined || cfg.station_type !== 'batch' || cfg.policy !== 'waada_guard' || bf.policy === 'fire_now') return { policy: 'fire_now', wait_ms: null };
  return { policy: bf.policy, wait_ms: bf.wait_ms ?? null };
}

// §3.8 H-2, H-6: the line's hold time (the ItemAdded.hold_ms D25 copy; absent = 0).
export function holdOf(line: Pick<EngineLine, 'order_item_id'> & { hold_ms?: number }): number {
  return line.hold_ms ?? 0;
}
