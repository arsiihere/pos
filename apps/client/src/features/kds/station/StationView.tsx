import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { KDS_GRID, kdsGridId, useFixedGrid, useStableSlots } from '../fixed-grid';
import { onSlotsChanged } from '../slots';
import type { KdsRow, KdsView } from '../store';
import { LineRow } from './LineRow';
import type { LateRule } from './LineTimer';
import { isReturn, ON_TOP } from './MarkTag';
import { nextOf, NextColumn } from './NextColumn';
import { joinWaiting, partsOf, roundsOf } from './parts';
import { WaitLines, waitLines } from './WaitLines';

// 03b v1.0.8 §3.3, §8, #70, Q-50 (K2; frames 03b-S01 Kds, Kds1280, KdsRush, KdsRush1280, KdsEmpty): the station
// view. Now = the store's rows in append order (new lines join at the end, Done leaves after its undo window, nothing
// visible reorders), with mark / return lines (RETURN, BOOST, EXPEDITE) on top in red; a moved line keeps its row.
// Next / Later on the right. 1920: 3 columns, Next 440 px; the 1280 wall tablet: 2 columns of compact cards, Next
// 340 px (`kgrid--1280`, kds-03-additions.css, IR-14). Re-renders on onSlotsChanged (03c's printed tag, Reprint).
// 03b v1.0.11 §3.3 (STAB-5): a split line's parts in one stage are one row (`groupNow` in `joinWaiting`); its actions get the row.

/** the 1280 × 800 wall tablet (frames Kds1280, KdsRush1280) */
export const COMPACT_QUERY = '(max-width: 1400px)';

function useCompact(): boolean {
  return useSyncExternalStore(
    (fn) => {
      const list = typeof window.matchMedia === 'function' ? window.matchMedia(COMPACT_QUERY) : null;
      list?.addEventListener('change', fn);
      return () => list?.removeEventListener('change', fn);
    },
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(COMPACT_QUERY).matches : false),
  );
}

/** §3.3: mark / return rows first, each group in append order (a stable partition, no re-sort by time) */
export function nowOrder(rows: readonly KdsRow[]): KdsRow[] {
  const top = (r: KdsRow) => isReturn(r.mark, r.detail) || (r.mark !== null && ON_TOP.has(r.mark));
  return [...rows.filter(top), ...rows.filter((r) => !top(r))];
}

export interface StationViewProps {
  view: KdsView;
  nowMs: number;
  utcOffsetMs: number;
  up: boolean;
  /** the notices (Reconnecting, archived, Give me more's, Refunded, the lock lines, Tap for sound); ⚠️ 03b v1.0.40
   *  KQ23-15 (6): docked over the top of the Next column — they never push the Now grid */
  banner?: ReactNode;
  /** K3: Start / Done / Undo of a row */
  actionsFor?: (row: KdsRow) => ReactNode;
  /** K3: an inline row error */
  messageFor?: (row: KdsRow) => ReactNode;
  /** K3: Give me more under Later */
  nextFooter?: ReactNode;
  /** K3: rows a batch tap just changed (highlighted together) */
  highlight?: ReadonlySet<string>;
  /** ⚠️ 03b v1.0.55 KR4-7 (QA KR-7): the parts of each tap on its way, one card until all changed stage */
  together?: ReadonlyArray<readonly string[]>;
  /** K4: a batch station (frames KdsBatch*): four compact columns at 1920 (`kgrid--batch`, IR-14) */
  batch?: boolean;
  /** ⚠️ 03b v1.0.55 KR4-3: how this branch and station count "late" */
  rule?: LateRule;
  /** ⚠️ 03b v1.0.55 KR4-9: the texts of the branch's allergy chips */
  allergyChips?: readonly string[];
}

export function StationView({ view, nowMs, utcOffsetMs, up, banner, actionsFor, messageFor, nextFooter, highlight, together, batch, rule, allergyChips }: StationViewProps) {
  const narrow = useCompact();
  const compact = narrow || batch === true;
  const [, rerender] = useState(0);
  useEffect(() => onSlotsChanged(() => rerender((n) => n + 1)), []);
  // ⚠️ 03b v1.0.40 KQ23-15 (QA21-15; replaces the tap hold of v1.0.35 – v1.0.39): one fixed card height (3 rows at
  // 1920: 9 cards; 2 rows on the 1280 wall tablet), a row that leaves keeps its slot, a new one (a mark / return row too)
  // ⚠️ 03b v1.0.42 KQ24-9: takes the first empty slot (else goes after the last); only Tidy compacts (no idle compaction)
  // ⚠️ 03b v1.0.43 KQ25-1 (QA25-1): the map in the grid store, per station, kept on this device (a reload, the lock screen)
  const slots = useStableSlots(kdsGridId(view.station?.station_id ?? ''));
  const gridRef = useFixedGrid(narrow ? KDS_GRID.compact : KDS_GRID.wide);
  const station = view.station;
  // ⚠️ 03b v1.0.55 KR4-13: the waiting part of a cooking dish is in its row, not in Next / Later
  const { rows: joined, plan } = joinWaiting(view, together);
  const rows = nowOrder(joined);
  const rounds = roundsOf(view);
  const waits = waitLines(plan, view.details, utcOffsetMs);
  const empty = rows.length === 0 && nextOf(plan).next.length === 0;
  const cardSlots = slots.arrange(
    rows.map((r) => r.order_item_id),
    (id) => rows.find((r) => partsOf(r).some((x) => x.order_item_id === id))?.order_item_id,
  );
  const waiting = slots.pending();
  const classes = ['kgrid'];
  if (narrow) classes.push('kgrid--1280');
  else if (batch === true) classes.push('kgrid--batch');
  return (
    <main className={classes.join(' ')}>
      <div className="kdock" data-dock="">
        {banner}
      </div>
      {empty ? (
        <div className="kfull kfull--panel">
          <span className="ring ring--120 c-ok" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <circle className="trk" cx={60} cy={60} r={56} strokeWidth={8} />
            </svg>
            <span className="ring__in">
              <svg className="ico" viewBox="0 0 24 24">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
          </span>
          <b>{t('kds.empty')}</b>
          <span>{t('kds.empty_sub')}</span>
          <WaitLines lines={waits} />
        </div>
      ) : (
        <section className="ksec">
          <div className="ksec__h">
            {t('kds.now')}
            <span className="n">{rows.length}</span>
            <span className="end">{t('kds.append_hint')}</span>
            {/* ⚠️ KQ23-15 (4): lay the grid out now */}
            <button type="button" className="btn ktidy" data-tidy="" disabled={waiting === 0} onClick={() => slots.tidy()}>
              {waiting === 0 ? t('pass.tidy') : fill(t('pass.tidy_n'), { n: String(waiting) })}
            </button>
          </div>
          <div className="kcards kcards--fixed" ref={gridRef}>
            {cardSlots.map((slot) => {
              const row = rows.find((r) => r.order_item_id === slot.key);
              // ⚠️ KQ23-15 (3): a row that left keeps its slot, empty and untouchable, until the grid compacts
              if (slot.gap || row === undefined) return <div key={`gap:${slot.key}`} className="kl kl--gap" data-gap="" aria-hidden="true" />;
              return (
              <LineRow
                key={row.order_item_id}
                row={row}
                nowMs={nowMs}
                utcOffsetMs={utcOffsetMs}
                up={up}
                compact={compact}
                stationId={station?.station_id ?? ''}
                hasPrinter={station?.has_printer ?? false}
                highlight={partsOf(row).some((p) => highlight?.has(p.order_item_id) === true)}
                {...(row.load_id != null && row.stage !== 'done' && rounds.has(row.load_id) ? { round: rounds.get(row.load_id)! } : {})}
                {...(rule === undefined ? {} : { rule })}
                {...(allergyChips === undefined ? {} : { allergyChips })}
                {...(actionsFor === undefined ? {} : { actions: actionsFor(row) })}
                {...(messageFor === undefined ? {} : { message: messageFor(row) })}
              />
              );
            })}
          </div>
        </section>
      )}
      <NextColumn plan={plan} details={view.details} nowMs={nowMs} rounds={rounds} waits={waits} {...(view.flagged === undefined ? {} : { flagged: view.flagged })} {...(nextFooter === undefined ? {} : { footer: nextFooter })} />
    </main>
  );
}
