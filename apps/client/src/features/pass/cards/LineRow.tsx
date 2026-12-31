import { Fragment, type ReactNode } from 'react';
import { piece, t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { timeText } from '../../alerts/labels';
import type { PointLine } from '../contracts';
import { PassIcon } from './icons';
import { dishName, type RowEnd, type RowView } from './marks';
import { isWeighed } from '../../../i18n/line-qty';
import { passQty } from '../../kds/station/qty';

// ⚠️ 03b v1.0.45 KR3-1, KR3-2 (Pass redesign round 3; design `Final`, `Icons`): one Pass dish row, 48 px — the state icon
// at its start (ring / flame / tick, green with the whole card ready, red ⊘ refunded), the name and quantity (bold while
// not done, muted when done), then at its end: the pills (waiting: Start + Done; cooking: Done — every station, owner
// ruling 14 Dec 2026) or the Undo (`action`, drawn by ScreenlessActions), with the not-printed / ⏲ / ⏱ marks beside
// them; else one icon (+ number). What the row shows comes from `rowView` (marks.ts) only.
// The options, kitchen note and "Moved from …" stay on their own line under the name.

/** ⚠️ 03b v1.0.11 / v1.0.26: kept for the Ready / Hand-over sheets' stage words (pickers, not cards) */
export function stageOf(line: PointLine): 'waiting' | 'cooking' | 'done' | 'handed_over' {
  if (line.handed_over) return 'handed_over';
  return line.stage === 'added' ? 'waiting' : line.stage;
}

/** the row end's icon (+ number), or nothing; an action pill or the Undo is the caller's */
export function RowMark({ end, utcOffsetMs = 0 }: { end: RowEnd; utcOffsetMs?: number }) {
  if (end.kind === 'not_printed')
    return (
      <span className="pl__mk c-warn" data-mark="not_printed" title={end.title} aria-label={end.title} role="img">
        <PassIcon name="not_printed" />
      </span>
    );
  if (end.kind === 'next_round' || (end.kind === 'start' && end.next !== undefined)) {
    const at = end.kind === 'next_round' ? end.at : (end.next?.at ?? null);
    // ⚠️ 03b v1.0.46 KR3-18: due now = the orange ⏲ (its Start is one tap); else muted with its fire time
    const due = end.kind === 'next_round' ? end.due === true : end.next?.due === true;
    const label = due ? t('pass.r3.due_now') : at === null ? t('pass.r3.next_round') : fill(t('pass.r3.next_round_at'), { time: timeText(at, utcOffsetMs) });
    return (
      <span className={due ? 'pl__mk c-warn' : 'pl__mk c-mute'} data-mark={due ? 'due_now' : 'next_round'} title={label} aria-label={label} role="img">
        <PassIcon name="clock" />
        {at !== null && !due && <span className="num">{timeText(at, utcOffsetMs)}</span>}
      </span>
    );
  }
  // ⚠️ KR3-18: cooking long (dish late a) — the orange ⏱ + the minutes since its Start
  if (end.kind === 'late') {
    const label = fill(t('pass.r3.dish_late'), { n: String(end.minutes) });
    return (
      <span className="pl__mk c-warn" data-mark="dish_late" data-late-mark="dish" title={label} aria-label={label} role="img">
        <PassIcon name="late" />
        <span className="num">{end.minutes}</span>
      </span>
    );
  }
  if (end.kind === 'priority') {
    const label = end.minutes === null ? t('kds.priority_short') : fill(t('pass.r3.priority'), { n: String(end.minutes) });
    return (
      <span className="pl__mk c-warn" data-mark="priority" title={label} aria-label={label} role="img">
        <PassIcon name="late" />
        {end.minutes !== null && <span className="num">{end.minutes}</span>}
      </span>
    );
  }
  return null;
}

export interface LineRowProps {
  line: PointLine;
  view: RowView;
  /** the Start / Done pill or the Undo (ScreenlessActions) when `view.end` is one */
  action?: ReactNode;
  /** ⚠️ 03b v1.0.23 KQ1-1: a split line part done — "n of m" after the quantity */
  of?: { done: number; all: number };
  utcOffsetMs?: number;
  /** ⚠️ 03b v1.0.46 KR3-20: the row just became late — its one flash (motion.ts) */
  flash?: boolean;
}

export function LineRow({ line, view, action, of, utcOffsetMs = 0, flash = false }: LineRowProps) {
  // ⚠️ 03b v1.0.26 KQ2-6 (QA2 D2-26): the note is an isolated run (<bdi>) with the quotes outside
  const extra: ReactNode[] = [...(line.wanted_g === undefined ? [] : [fill(t('kds.about'), { w: `${line.wanted_g / 1000} ${t('quantity.kg')}` })]), ...line.options.map(piece), ...(line.kitchen_note === null ? [] : [<Fragment key="note">“<bdi>{line.kitchen_note}</bdi>”</Fragment>])];
  const acts = view.end.kind === 'start' || view.end.kind === 'done' || view.end.kind === 'undo';
  const stateWord = view.icon === 'refunded' ? t('pass.r3.refunded') : t(`pass.stage.${stageOf(line)}`);
  // ⚠️ 03b v1.0.46 KR3-18: a soft orange row while the dish is cooking long or due now (dishLate)
  const hot = view.late?.kind === 'cooking_long' || view.late?.kind === 'due_now';
  const cls = ['pl', 'pl--r3', view.muted ? 'pl--muted' : null, line.handed_over ? 'ho' : null, view.struck ? 'pl--struck' : null, hot ? 'pl--late' : null, flash ? 'pl--flash' : null]
    .filter((c) => c !== null)
    .join(' ');
  return (
    <div className={cls} data-id={line.order_item_id} data-state={view.icon} data-end={view.end.kind} data-dish-late={view.late?.kind ?? 'none'}>
      <span className={`pl__si c-${view.tone}`} title={stateWord}>
        <PassIcon name={view.icon} />
        <span className="sr">{stateWord}</span>
      </span>
      <span className="pl__t">
        <bdi className="pl__nm">{dishName(line.item_name)}</bdi>
        {(line.units > 1 || isWeighed(line)) && ' '}
        {(line.units > 1 || isWeighed(line)) && (
          <span className="q num" dir="ltr">
            {passQty(line) /* ⚠️ 05 v1.0.94 D7G-1: a weighed line its weight ("1.25 kg"), a piece line "×2" */}
          </span>
        )}
        {of !== undefined && (
          <span className="pl__of num" data-of="">
            {fill(t('pass.of_done'), { done: String(of.done), all: String(of.all) })}
          </span>
        )}
      </span>
      <span className="pl__end">
        {(view.end.kind === 'start' || view.end.kind === 'done' || view.end.kind === 'undo') && view.end.warn !== undefined && <RowMark end={{ kind: 'not_printed', title: view.end.warn }} />}
        {view.end.kind === 'start' && view.end.next !== undefined && <RowMark end={view.end} utcOffsetMs={utcOffsetMs} />}
        {(view.end.kind === 'start' || view.end.kind === 'done') && view.end.prio !== undefined && <RowMark end={{ kind: 'priority', minutes: view.end.prio.minutes }} />}
        {view.end.kind === 'done' && view.end.late !== undefined && <RowMark end={{ kind: 'late', minutes: view.end.late.minutes }} />}
        {acts ? action : <RowMark end={view.end} utcOffsetMs={utcOffsetMs} />}
      </span>
      {extra.length > 0 && (
        <span className="pl__o">
          {extra.map((x, i) => (
            <Fragment key={i}>
              {i > 0 && ' · '}
              {x}
            </Fragment>
          ))}
        </span>
      )}
      {/* ⚠️ 03b v1.0.16 §3.10, §6.15 (R3-M-1), D7: a line a Pass archive moved here, with the old point's name */}
      {line.moved_from !== undefined && (
        <span className="pl__o">
          <span className="kround" data-moved>
            {fill(t('pass.moved_from'), { point: line.moved_from })}
          </span>
        </span>
      )}
    </div>
  );
}
