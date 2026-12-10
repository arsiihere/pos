// ⚠️ EXPERIMENT (lane-05/formula-redteam; never merged): the "adaptive reserve" beside 03d's fixed padding reserve
// (§2.4). For a backfill that would land another group A later:
//   s = P(A) − A's planned ready after the move, g = minutes the move saves the moved group, μ = the station's mean
//   overrun (floor 0.5 min), r = exp(−s / μ), S = 1 / (1 + exp(−(g − w·r) / temp)); allowed only if S > threshold;
//   s ≤ 0 → never. At threshold 0.5 the temperature cancels: S > 0.5 ⇔ g > w·r ⇔ s > μ·ln(w / g).
// Pure: every input is a number (ms or min as named); no clock, no state. The optional fields are the red team's
// PROPOSED FIXES, all absent / neutral by default, so the default is the formula exactly as proposed.
export type AdaptivePolicy = {
  w: number;
  mu_min: Readonly<Record<string, number>>; // per station, minutes (learned by the host from history)
  mu_default_min?: number; // a station with no history (default: the floor)
  temp_min?: number; // default 5
  threshold?: number; // default 0.5
  // proposed fixes
  min_s_ms?: number; // F1: a floor on s, whatever the gain
  sources?: number; // F2: independent overruns that can hit A (1 = as proposed; 2 = the moved dish AND the pushed dish)
  tail?: Readonly<Record<string, readonly number[]>>; // F3: per station, sorted overrun samples (min): the empirical P(overrun > s)
  sum_groups?: boolean; // F4: w × the SUM of every pushed group's risk against one gain
  max_moves?: number; // F5: at most this many pushes per group, over its life
};

export const MU_FLOOR_MIN = 0.5;
export const TEMP_MIN = 5;
export const THRESHOLD = 0.5;
const MIN = 60_000;

const clean = (x: number, or: number): number => (Number.isFinite(x) ? x : or);

export function muOf(p: AdaptivePolicy, station_id: string): number {
  return Math.max(MU_FLOOR_MIN, clean(p.mu_min[station_id] ?? p.mu_default_min ?? MU_FLOOR_MIN, MU_FLOOR_MIN));
}

// P(the pushed group is late | s minutes of slack). The proposal: exp(−s / μ) (one exponential overrun). sources = k:
// the k-fold sum (Erlang-k survival). tail: the empirical survival of the station's own samples (add-one smoothed, so
// never 0 beyond the worst sample seen), convolved by taking every pair when sources = 2.
export function riskOf(p: AdaptivePolicy, s_min: number, station_id: string): number {
  if (!(s_min > 0)) return 1;
  const k = Math.max(1, Math.floor(p.sources ?? 1));
  const xs = p.tail?.[station_id];
  if (xs !== undefined && xs.length > 0) {
    const n = xs.length;
    const above = (x: number): number => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (xs[m]! > x) hi = m;
        else lo = m + 1;
      }
      return n - lo;
    };
    if (k === 1) return (above(s_min) + 1) / (n + 1);
    let c = 0;
    for (const x of xs) c += above(s_min - x);
    return (c + n) / (n * n + n);
  }
  const x = s_min / muOf(p, station_id);
  if (!Number.isFinite(x)) return 0;
  let term = 1;
  let sum = 1;
  for (let i = 1; i < k; i++) {
    term *= x / i;
    sum += term;
  }
  return Math.min(1, Math.exp(-x) * sum);
}

export function scoreOf(g_min: number, weighted_risk: number, temp_min = TEMP_MIN): number {
  const z = (g_min - weighted_risk) / Math.max(1e-9, temp_min);
  if (Number.isNaN(z)) return 0;
  return z > 700 ? 1 : z < -700 ? 0 : 1 / (1 + Math.exp(-z));
}

// The decision for one pushed group (s, g in ms).
export function adaptiveAllows(p: AdaptivePolicy, s_ms: number, g_ms: number, station_id: string): boolean {
  if (!(s_ms > 0) || !(g_ms > 0)) return false;
  if (s_ms < (p.min_s_ms ?? 0)) return false;
  return scoreOf(g_ms / MIN, p.w * riskOf(p, s_ms / MIN, station_id), p.temp_min) > (p.threshold ?? THRESHOLD);
}

// F4: one gain against every pushed group together.
export function adaptiveAllowsAll(p: AdaptivePolicy, pushed: ReadonlyArray<{ s_ms: number; station_id: string }>, g_ms: number): boolean {
  if (pushed.some((x) => !adaptiveAllows(p, x.s_ms, g_ms, x.station_id))) return false;
  if (p.sum_groups !== true || pushed.length < 2) return true;
  const r = pushed.reduce((a, x) => a + riskOf(p, x.s_ms / MIN, x.station_id), 0);
  return scoreOf(g_ms / MIN, p.w * r, p.temp_min) > (p.threshold ?? THRESHOLD);
}

// The least s (ms) the rule accepts for gain g: the adaptive twin of padding_reserve_ms (risk falls with s, so the
// allowed set is s ≥ this). +∞ when no s is enough (g ≤ 0; or a risk that never falls far enough).
export function requiredSlack(p: AdaptivePolicy, g_ms: number, station_id: string): number {
  if (!(g_ms > 0)) return Number.POSITIVE_INFINITY;
  let hi = 1;
  const CAP = 24 * 60 * MIN;
  while (hi < CAP && !adaptiveAllows(p, hi, g_ms, station_id)) hi *= 2;
  if (hi >= CAP) return Number.POSITIVE_INFINITY;
  let lo = hi / 2;
  if (hi === 1) return 1;
  while (hi - lo > 1) {
    const m = Math.floor((lo + hi) / 2);
    if (adaptiveAllows(p, m, g_ms, station_id)) hi = m;
    else lo = m;
  }
  return hi;
}
