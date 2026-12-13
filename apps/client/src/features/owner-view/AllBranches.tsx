import { useState, type ReactNode } from 'react';
import type { OwnerBranchCard } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { OwnerBranchesView } from '@pos/domain';
import type { OwnerResult } from './api';
import { addDays, clock, dateLabel, delta, moneyShort, type Delta } from './format';
import { Amt, DeltaChip, Ltr, Rs } from './parts';
import { useRead } from './useRead';

// 07 v0.9.3 §6.3, §8 owner app landing (A4, D22); frames CF-AllBranches, CF-AllBranches15: the one line, the combined
// total (short form, with the full figure under it), then one card per allowed branch in the owner's branch order —
// never ranked. Each card: Sales vs its usual, Total leakage, its Needs-your-eye count, and "Not live" (E15′) with its
// figures dimmed, never 0. A card opens that branch's Dashboard. A card carries no time of its own (§6.3), so it shows
// "Not live" without one; no zone is ever assumed (A3; each card carries its doc's utc_offset_ms, D-3).

export function AllBranches({
  load,
  branchName,
  onOpen,
  start,
}: {
  load: (businessDate: string | null) => Promise<OwnerResult<OwnerBranchesView>>;
  branchName: (id: string) => string;
  onOpen: (branchId: string) => void;
  start?: ReactNode;
}) {
  const [date, setDate] = useState<string | null>(null);
  const [state, retry] = useRead(date ?? 'today', () => load(date));
  const view = state.status === 'ok' ? state.data : null;
  const today = view === null ? null : date === null ? view.business_date : null;

  return (
    <div className="ov-root" data-where="cloud">
      <header className="ov-head">
        {start}
        <div className="ov-head__branch">
          <b>{t('owner_view.all.title')}</b>
        </div>
      </header>
      <div className="ov-range" role="group" aria-label={t('owner_view.all.title')}>
        <button type="button" className="ov-chip" aria-pressed={date === null} onClick={() => setDate(null)} data-range="today">
          {t('owner_view.range.today')}
        </button>
        <button
          type="button"
          className="ov-chip"
          aria-pressed={date !== null}
          data-range="yesterday"
          onClick={() => {
            const base = today ?? view?.business_date;
            if (base !== undefined && base !== null) setDate(addDays(base, -1));
          }}
        >
          {t('owner_view.range.yesterday')}
        </button>
      </div>
      {view !== null && state.status === 'ok' && <DateLine view={view} today={date === null} at={state.at} stale={state.stale} />}
      <main className="ov-page">
        {state.status === 'loading' && <p className="ov-loading">{t('owner_view.loading')}</p>}
        {state.status === 'error' && (
          <section className="ov-card ov-error" role="alert" data-state="error">
            <h2>{t('owner_view.error.title')}</h2>
            <p>{t('owner_view.error.body_cloud')}</p>
            <button type="button" className="pos-btn pos-btn--primary" onClick={retry}>
              {t('owner_view.retry')}
            </button>
          </section>
        )}
        {view !== null && <Body view={view} today={date === null} branchName={branchName} onOpen={onOpen} stale={state.status === 'ok' && state.stale} />}
      </main>
    </div>
  );
}

/** QA1 MINOR: the date the cards show ("Fri 11 Dec · today") and when they were read. A card carries no time of its
 * own (§6.3), so "as of" is the last good read, in the cards' own zone (A3: never the runtime zone; none → no time). */
function DateLine({ view, today, at, stale }: { view: OwnerBranchesView; today: boolean; at: number; stale: boolean }) {
  const offset = view.cards.find((c) => c.utc_offset_ms !== null)?.utc_offset_ms ?? null;
  const d = dateLabel(view.business_date);
  return (
    <div className={`ov-fresh ov-fresh--${stale ? 'stale' : 'closed'}`}>
      <span className="ov-pill" data-all-date>
        {today ? fill(t('owner_view.all.date_today'), { d }) : d}
      </span>
      {offset !== null && <span data-as-of>{fill(t('owner_view.as_of'), { t: clock(at, offset) })}</span>}
    </div>
  );
}

/** `today` (Q07-33): a past date's line has no "so far" and no live count. */
function Body({ view, today, branchName, onOpen, stale }: { view: OwnerBranchesView; today: boolean; branchName: (id: string) => string; onOpen: (id: string) => void; stale: boolean }) {
  const n = view.cards.length;
  const notLive = view.cards.filter((c) => c.not_live !== null).length;
  const eye = view.total.rules_n === 0 ? t('owner_view.line.eye_0') : view.total.rules_n === 1 ? t('owner_view.line.eye_1') : fill(t('owner_view.line.eye_n'), { n: String(view.total.rules_n) });
  return (
    <div className={stale ? 'is-stale' : undefined}>
      <p className="ov-line" data-one-line>
        {fill(t(today ? 'owner_view.all.line' : 'owner_view.all.line_past'), {
          n: String(n),
          rs: moneyShort(view.total.sales_minor),
          eye,
          nl: notLive === 0 ? t('owner_view.all.nl_0') : fill(t('owner_view.all.nl_n'), { n: String(notLive) }),
        })}
      </p>
      <section className="ov-hero" data-card="all-total">
        <header className="ov-hero__h">
          <span>{fill(t('owner_view.all.total'), { n: String(n) })}</span>
        </header>
        <p className="ov-hero__v">
          <Ltr>{moneyShort(view.total.sales_minor)}</Ltr>
        </p>
        <p className="ov-hero__s">
          <Rs minor={view.total.sales_minor} />
        </p>
        <div className="ov-hero__pair">
          <span>
            {t('owner_view.kpi.leakage')} <Rs minor={view.total.leak_total_minor} />
          </span>
          <span>
            {t('owner_view.eye.title')} · <Ltr>{String(view.total.rules_n)}</Ltr>
          </span>
        </div>
      </section>
      <p className="ov-note-s">{t('owner_view.all.order')}</p>
      <ul className="ov-bcards">
        {view.cards.map((card) => (
          <li key={card.branch_id}>
            <BranchCard card={card} name={branchName(card.branch_id)} onOpen={() => onOpen(card.branch_id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function BranchCard({ card, name, onOpen }: { card: OwnerBranchCard; name: string; onOpen: () => void }) {
  const stale = card.not_live !== null;
  const d: Delta | null = card.sales_minor === null ? null : delta(card.sales_minor, card.sales_usual.usual_minor);
  return (
    <button type="button" className={`ov-bcard${stale ? ' is-stale' : ''}`} data-branch={card.branch_id} onClick={onOpen} aria-label={fill(t('owner_view.all.open'), { b: name })}>
      <span className="ov-bcard__h">
        <b>
          <Ltr>{name}</Ltr>
        </b>
        {stale ? (
          <span className="ov-tag ov-tag--bad" data-not-live>
            {t('owner_view.not_live.short')}
          </span>
        ) : card.business_day_id !== null ? (
          <span className="ov-live">
            <span className="ov-dot" aria-hidden="true" />
            {t('owner_view.live')}
          </span>
        ) : null}
      </span>
      {card.business_day_id === null ? (
        <span className="ov-card__p">{t('owner_view.all.no_day')}</span>
      ) : (
        <>
          <span className="ov-bcard__v">{card.sales_minor === null ? '—' : <Rs minor={card.sales_minor} />}</span>
          <span className="ov-bcard__cmp">
            {card.baseline.n < 2 ? (
              <span className="ov-tag">{t('owner_view.no_history')}</span>
            ) : d === null ? null : (
              <DeltaChip d={d}>{d.dir === 'same' ? t('owner_view.delta.same') : fill(t(d.dir === 'up' ? 'owner_view.delta.up' : 'owner_view.delta.down'), { p: String(d.p) })}</DeltaChip>
            )}
          </span>
        </>
      )}
      <span className="ov-bcard__f">
        <span>
          {t('owner_view.kpi.leakage')} {card.leak_total_minor === null ? '—' : <Amt minor={card.leak_total_minor} />}
        </span>
        <span>{card.rules_n === 0 ? t('owner_view.line.eye_0') : fill(t('owner_view.all.things'), { n: String(card.rules_n) })}</span>
      </span>
    </button>
  );
}
