import { dishLate, type DishLateNow, type LineDetail } from '@pos/domain';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { KdsRow } from '../store';
import { partsOf } from './parts';

// 03b v1.0.8 §3.3, #71 (K2; frame 03b-C03): the Now row's timer. Started → "cooking m:ss" since started_at; not
// started → "waiting m:ss" since fired_at; late (red, "late +N min", never colour alone).
// ⚠️ 03b v1.0.55 KR4-2, KR4-3 (owner 2027-01-01): late and its minutes are `@pos/domain` `dishLate`'s — the dish's own
// time in the menu from its Start (not started: its fire), red from the instant the Pass's row turns orange. ~~v1.0.18
// BUG-25: late past the engine-planned `planned_ready_ms`~~. `now` is always the hub clock (`hub_time`, S47), never the
// device's. An hour or more reads h:mm:ss.

/** what the screen knows beside the row */
export interface LateRule {
  /** the branch's `dish_late_pct`; absent = the default */
  orange_pct?: number;
  /** false = a "Ready at once" station: "not served yet", never "cooking" */
  cooked?: boolean;
  /** ⚠️ KR4-4: false = the station's cards have no Start (one tap): never "Press Start" */
  start?: boolean;
}

export type TimerState =
  | { kind: 'done' }
  | { kind: 'late'; why: DishLateNow['why']; minutes: number }
  | { kind: 'cooking'; elapsed: number; pct: number }
  /** ⚠️ 03b v1.0.55 KR4-4: fired 2 minutes ago and Start not pressed (orange) */
  | { kind: 'press'; elapsed: number; pct: number }
  | { kind: 'waiting'; elapsed: number; pct: number };

export function plannedDoneMs(row: Pick<KdsRow, 'started_at' | 'fired_at' | 'planned_ready_ms'>, d: Pick<LineDetail, 'cook_ms' | 'prep_ms'>): number | null {
  if (row.planned_ready_ms != null) return row.planned_ready_ms;
  if (row.started_at !== null) return row.started_at + d.cook_ms;
  if (row.fired_at !== null) return row.fired_at + d.prep_ms + d.cook_ms;
  return null;
}

/** m:ss, or h:mm:ss from an hour on; negative → 0:00 */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** §3.3 STAB-5, KR4-2: a grouped row is as late as its latest part, each part by its own time */
function lateOf(row: KdsRow, d: LineDetail, now: number, rule: LateRule): DishLateNow | null {
  let out: DishLateNow | null = null;
  for (const p of partsOf(row)) {
    if (p.stage !== 'added' && p.stage !== 'cooking') continue;
    const { prep_ms, cook_ms } = p === row ? d : (p.detail ?? d);
    const l = dishLate({ stage: p.stage, fired_at: p.fired_at, started_at: p.started_at, prep_ms, cook_ms, cooked: rule.cooked !== false }, now, rule.orange_pct);
    if (l !== null && (out === null || (l.minutes ?? -1) > (out.minutes ?? -1))) out = l;
  }
  return out;
}

export function timerOf(row: KdsRow, d: LineDetail, now: number, rule: LateRule = {}): TimerState {
  if (row.stage === 'done') return { kind: 'done' };
  const late = lateOf(row, d, now, rule);
  // KR4-4: "Press Start" only where the card has a Start to press (actions.ts buttonFor) and it does not say "Weigh first"
  const press = late?.why === 'press_start' && rule.start !== false && !d.from_stock && d.weight_pending !== true;
  if (late !== null && late.minutes !== null) return { kind: 'late', why: late.why === 'press_start' && !press ? 'cooking' : late.why, minutes: late.minutes };
  const pct = (elapsed: number, of: number) => (of > 0 ? Math.min(100, (elapsed / of) * 100) : 0);
  if (row.stage === 'cooking') {
    const elapsed = Math.max(0, now - (row.started_at ?? row.fired_at ?? now));
    return { kind: rule.cooked === false ? 'waiting' : 'cooking', elapsed, pct: pct(elapsed, d.cook_ms) };
  }
  const elapsed = Math.max(0, now - (row.fired_at ?? now));
  return { kind: press ? 'press' : 'waiting', elapsed, pct: pct(elapsed, d.prep_ms + d.cook_ms) };
}

const TONE = { done: 'ok', late: 'danger', cooking: 'brand', waiting: 'mute', press: 'warn' } as const;

/** The ring of a Now card: 84 px at 1920, 76 px on the 1280 tablet (classes in kds-03-additions.css, IR-14). */
export function LineTimer({ st, compact }: { st: TimerState; compact: boolean }) {
  const size = compact ? 76 : 84;
  const stroke = 7;
  const c = size / 2;
  const r = c - stroke / 2;
  const pct = st.kind === 'done' || st.kind === 'late' ? 100 : st.pct;
  const text = st.kind === 'cooking' || st.kind === 'waiting' || st.kind === 'press' ? clockText(st.elapsed) : '';
  const label =
    st.kind === 'late'
      ? fill(t('kds.late'), { n: String(st.minutes) })
      : st.kind === 'done'
        ? t('kds.ring.done')
        : fill(t(st.kind === 'cooking' ? 'kds.cooking' : 'kds.waiting'), { time: text });
  return (
    <div className={text.length > 5 ? 'ktm long' : 'ktm'}>
      <span className={`ring ring--${size} c-${TONE[st.kind]}`} role="img" aria-label={label}>
        <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle className="trk" cx={c} cy={c} r={r} strokeWidth={stroke} />
          <circle className="val" cx={c} cy={c} r={r} pathLength={100} strokeWidth={stroke} strokeDasharray={`${pct.toFixed(1)} 100`} />
        </svg>
        <span className="ring__in">
          {st.kind === 'done' ? (
            <>
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              <small>{t('kds.ring.done')}</small>
            </>
          ) : st.kind === 'late' ? (
            <>
              <b>+{st.minutes}</b>
              <small>{t('kds.ring.min_late')}</small>
            </>
          ) : (
            <>
              <b>{text}</b>
              <small>{t(st.kind === 'cooking' ? 'kds.ring.cooking' : 'kds.ring.waiting')}</small>
            </>
          )}
        </span>
      </span>
    </div>
  );
}
