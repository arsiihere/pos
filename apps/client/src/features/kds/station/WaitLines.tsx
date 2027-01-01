import type { LineDetail } from '@pos/domain';
import type { StationPlanBody } from '@pos/events';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { isWeighed } from '../../../i18n/line-qty';
import { timeText } from '../../alerts/labels';
import { lineQty } from './qty';

// ⚠️ 03b v1.0.55 KR4-6 (owner 2027-01-01): a station with nothing to cook says why its dishes wait: "2 Seekh, waiting for
// the Karahi, start 1:46" — the plan's lines that are not in Next yet, one line per dish, reason and start minute, the
// soonest first. The reason is the plan line's `waits_for.name` (03a §3.6.3); without one only the start.

export const WAIT_MAX = 4;
const MIN = 60_000;

export function waitLines(plan: StationPlanBody | null, details: ReadonlyMap<string, LineDetail>, utcOffsetMs: number): string[] {
  const groups = new Map<string, { units: number; d: LineDetail; why: string | null; fire_ms: number }>();
  const lines = (plan?.lines ?? []).filter((l) => !l.frozen).sort((a, b) => a.fire_ms - b.fire_ms);
  for (const l of lines) {
    const d = details.get(l.order_item_id);
    if (d === undefined) continue; // its name has not come yet (kds_lines); "Later: n" counts it
    const name = (l as { waits_for?: { name?: unknown } | null }).waits_for?.name;
    const why = typeof name === 'string' && name !== '' ? name : null;
    // a weighed dish is its own line: its weight, never a sum of pieces
    const key = JSON.stringify([d.item_name, why, Math.floor(l.fire_ms / MIN), isWeighed(d) ? l.order_item_id : null]);
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { units: d.units, d, why, fire_ms: l.fire_ms });
    else g.units += d.units;
  }
  return [...groups.values()].map((g) => {
    const what = `${isWeighed(g.d) ? lineQty(g.d) : g.units} ${g.d.item_name}`;
    const time = timeText(g.fire_ms, utcOffsetMs).replace(/ [AP]M$/, '');
    return g.why === null ? fill(t('kds.wait'), { what, time }) : fill(t('kds.wait_for'), { what, dish: g.why, time });
  });
}

/** the list; nothing when no dish waits. CSS `.kwait`: under Later it takes only the room Next leaves, whole lines. */
export function WaitLines({ lines }: { lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="kwait" data-wait="">
      {lines.slice(0, WAIT_MAX).map((l, i) => (
        <div key={i}>{l}</div>
      ))}
      {lines.length > WAIT_MAX && <div className="kwait__more">{fill(t('kds.wait_more'), { n: String(lines.length - WAIT_MAX) })}</div>}
    </div>
  );
}
