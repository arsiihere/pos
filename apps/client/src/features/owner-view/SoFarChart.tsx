import { useLayoutEffect, useRef } from 'react';
import type { OwnerHomeView } from '@pos/domain';
import { t } from '../../i18n';
import { hourLabel } from './format';

// 07 v0.9.3 §8 Home "sales so far vs usual" (A3: clock hours of the business date). Today's running total as a solid
// line up to the current hour; the usual running total (mean per clock hour over the baseline dates) dashed for the
// whole day. Charts stay left to right in Urdu (design-c README); the one sentence under the chart says what it shows.

const W = 320;
const H = 96;

function cumulative(values: number[]): number[] {
  let sum = 0;
  return values.map((v) => (sum += v));
}

/** `open`: the hour the session opened; the axis starts there, or at the first sale or usual if earlier (QA1 MINOR).
 *  `live` (Q07-80, v0.9.8 §22): only a live open day marks "Now", its line running to the current hour; a not-live,
 *  needs-Reset, earlier-hub or closed chart ends at its data with no "Now". */
export function SoFarChart({ soFar, open = null, live = false }: { soFar: NonNullable<OwnerHomeView['so_far']>; open?: number | null; live?: boolean }) {
  const nowHour = live ? soFar.now_hour : null;
  const sold = soFar.hours.map((h) => h.sales_minor);
  // hours after the last sale up to now sold nothing: the running total stays flat to the now dot
  const today = nowHour !== null && sold.length < nowHour + 1 ? [...sold, ...Array<number>(nowHour + 1 - sold.length).fill(0)] : sold;
  const usual = soFar.usual_hours ?? [];
  const last = Math.max(today.length, usual.length, 1);
  const first = Math.max(
    0,
    Math.min(
      ...[today.findIndex((v) => v > 0), usual.findIndex((v) => v > 0), open ?? -1].map((i) => (i < 0 ? last : i)),
    ),
  );
  const end = Math.max(24, last);
  const span = Math.max(1, end - first);
  const upTo = nowHour === null ? today.length : Math.min(today.length, nowHour + 1);
  const cumToday = cumulative(today).slice(first, upTo);
  const cumUsual = cumulative(usual).slice(first);
  const top = Math.max(1, ...cumToday, ...cumUsual);
  const x = (i: number) => ((i + 1) / span) * W;
  const y = (v: number) => H - (v / top) * (H - 8);
  const line = (values: number[]) => [`0,${H}`, ...values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)].join(' ');
  const nowX = nowHour === null ? null : x(nowHour - first);
  const nowPct = nowX === null ? 0 : (Math.min(Math.max(nowX, 0), W) / W) * 100;
  const capRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    capRef.current?.style.setProperty('--at', `${nowPct.toFixed(1)}%`);
  }, [nowPct]);

  return (
    <figure className="ov-chart" dir="ltr" data-chart="so-far">
      <svg viewBox={`0 0 ${W} ${H + 2}`} role="img" aria-label={t('owner_view.chart.so_far')} preserveAspectRatio="none">
        {cumUsual.length > 0 && <polyline className="ov-chart__usual" points={line(cumUsual)} fill="none" />}
        {cumToday.length > 0 && <polyline className="ov-chart__today" points={line(cumToday)} fill="none" />}
        {nowX !== null && cumToday.length > 0 && <circle className="ov-chart__now" cx={nowX} cy={y(cumToday[cumToday.length - 1]!)} r="4" />}
      </svg>
      <figcaption>
        <div className="ov-chart__axis">
          <span>{hourLabel(first)}</span>
          <span>{hourLabel(end)}</span>
        </div>
        {/* Q-4 (v0.9.6 §20): "Now" sits under the now dot (its own row, so it never covers the hour labels) */}
        {nowX !== null && cumToday.length > 0 && (
          <span ref={capRef} className="ov-chart__nowcap" data-now-cap data-edge={nowPct < 8 ? 'start' : nowPct > 92 ? 'end' : undefined}>
            {t('owner_view.chart.now')}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
