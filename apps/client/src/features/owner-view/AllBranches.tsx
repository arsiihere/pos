import { useEffect, useState, type ReactNode } from 'react';
import type { OwnerBranchCard } from '@pos/domain';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import type { OwnerBranchesView } from '@pos/domain';
import type { BranchesPick, OwnerResult } from './api';
import { clock, dateLabel, delta, moneyShort, type Delta } from './format';
import { DeltaChip, Ltr, Rs, Tx } from './parts';
import { useRead } from './useRead';

// 07 v0.9.3 §6.3, §8 owner app landing (A4, D22); frames CF-AllBranches, CF-AllBranches15: the one line, the combined
// total (short form, with the full figure under it), then one card per allowed branch in the owner's branch order —
// never ranked. Each card: Sales vs its usual, Total leakage, its Needs-your-eye count, and "Not live" (E15′) with its
// figures dimmed, never 0. A card opens that branch's Dashboard. Each card says how fresh it is from its own data time
// (Q07-18, Q07-44: `as_of`, never the read time): "Live · h:mm" when `open` (Q07-42), "Day closed · h:mm", or
// "Not live · since h:mm" with why (Q07-46). No zone is ever assumed (A3; each card carries its utc_offset_ms, D-3).

export function AllBranches({
  load,
  branchName,
  onOpen,
  start,
  every = 60_000,
}: {
  load: (pick: BranchesPick) => Promise<OwnerResult<OwnerBranchesView>>;
  branchName: (id: string) => string;
  onOpen: (branchId: string) => void;
  start?: ReactNode;
  every?: number;
}) {
  const [pick, setPick] = useState<BranchesPick>('today');
  const [state, retry] = useRead(pick, () => load(pick));
  // v0.9.6 §20 Q07-11 (00 §8.7): re-read every 60 s while the page is visible, like Home; a hidden page reads nothing.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') retry();
    }, every);
    return () => clearInterval(timer);
  }, [every, retry]);
  const view = state.status === 'ok' ? state.data : null;

  return (
    <div className="ov-root" data-where="cloud">
      <header className="ov-head">
        {start}
        <div className="ov-head__branch">
          <b>{t('owner_view.all.title')}</b>
        </div>
      </header>
      <div className="ov-range" role="group" aria-label={t('owner_view.all.title')}>
        <button type="button" className="ov-chip" aria-pressed={pick === 'today'} onClick={() => setPick('today')} data-range="today">
          {t('owner_view.range.today')}
        </button>
        <button
          type="button"
          className="ov-chip"
          aria-pressed={pick === 'yesterday'}
          data-range="yesterday"
          onClick={() => setPick('yesterday')}
        >
          {t('owner_view.range.yesterday')}
        </button>
      </div>
      {view !== null && state.status === 'ok' && <DateLine view={view} today={pick === 'today'} stale={state.stale} />}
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
        {view !== null && <Body view={view} today={pick === 'today'} branchName={branchName} onOpen={onOpen} stale={state.status === 'ok' && state.stale} />}
      </main>
    </div>
  );
}

/** QA1 MINOR: the date the cards show ("Fri 11 Dec · today"). Times sit on each card (its data time, Q07-44). */
function DateLine({ view, today, stale }: { view: OwnerBranchesView; today: boolean; stale: boolean }) {
  // v0.9.7 §21 Q07-65: null when the cards' dates differ; then each card names its own date
  const d = view.business_date === null ? null : dateLabel(view.business_date);
  return (
    <div className={`ov-fresh ov-fresh--${stale ? 'stale' : 'closed'}`}>
      <span className="ov-pill" data-all-date>
        {d === null ? t('owner_view.all.dates_differ') : today ? fill(t('owner_view.all.date_today'), { d }) : d}
      </span>
    </div>
  );
}

/** `today` (Q07-33): a past date's line has no "so far" and no live count. */
function Body({ view, today, branchName, onOpen, stale }: { view: OwnerBranchesView; today: boolean; branchName: (id: string) => string; onOpen: (id: string) => void; stale: boolean }) {
  const n = view.cards.length;
  const notLive = view.cards.filter((c) => c.not_live !== null).length;
  // Q07-42 (v0.9.6 §20): a branch whose day closed is not "live"; the line counts it, never "all live"
  const closed = view.cards.filter((c) => c.not_live === null && c.business_day_id !== null && !c.open && !c.earlier_hub).length;
  const nl = [
    ...(notLive === 0 ? [] : [fill(t('owner_view.all.nl_n'), { n: String(notLive) })]),
    ...(closed === 0 ? [] : [fill(t('owner_view.all.closed_n'), { n: String(closed) })]),
  ];
  // Q07-42: "so far" and the live count only while some branch's day is open
  const live = today && view.cards.some((c) => c.open);
  // Q07-18, Q07-70 (v0.9.7 §21): the total is as fresh as its oldest open or not-live card; a closed card's time is
  // final, not old, so closed cards count only when every card is closed (then the newest close)
  const timed = view.cards.filter((c) => c.as_of !== null && c.utc_offset_ms !== null);
  const moving = timed.filter((c) => c.open || c.not_live !== null);
  const oldest =
    moving.length > 0
      ? moving.reduce<OwnerBranchCard | null>((a, c) => (a === null || c.as_of! < a.as_of! ? c : a), null)
      : timed.reduce<OwnerBranchCard | null>((a, c) => (a === null || c.as_of! > a.as_of! ? c : a), null);
  const earlierHub = view.cards.some((c) => c.earlier_hub && !c.open);
  const eye = view.total.rules_n === 0 ? (earlierHub ? t('owner_view.earlier_hub') : t('owner_view.line.eye_0')) : view.total.rules_n === 1 ? t('owner_view.line.eye_1') : fill(t('owner_view.line.eye_n'), { n: String(view.total.rules_n) });
  return (
    <div className={stale ? 'is-stale' : undefined}>
      <p className="ov-line" data-one-line>
        {fill(t(live ? 'owner_view.all.line' : 'owner_view.all.line_past'), {
          n: String(n),
          rs: moneyShort(view.total.sales_minor),
          eye,
          nl: nl.length === 0 ? t('owner_view.all.nl_0') : nl.join(' · '),
        })}
        {/* Q07-89 (v0.9.8 §22): on Today, after every day has closed, the strip says so */}
        {today && !live && closed > 0 && ` · ${[...(notLive === 0 ? [] : [fill(t('owner_view.all.nl_n'), { n: String(notLive) })]), t('owner_view.all.all_closed')].join(' · ')}`}
      </p>
      <section className="ov-hero" data-card="all-total">
        <header className="ov-hero__h">
          <span>{fill(t('owner_view.all.total'), { n: String(n) })}</span>
        </header>
        <p className="ov-hero__v">
          {/* Q07-94: in Urdu the short form carries its own isolate and an Urdu unit word after it */}
          <span className="ov-short">{moneyShort(view.total.sales_minor)}</span>
        </p>
        <p className="ov-hero__s">
          <Rs minor={view.total.sales_minor} />
          {oldest !== null && (
            <>
              {' · '}
              <Tx k="owner_view.as_of" v={{ t: <Ltr>{clock(oldest.as_of!, oldest.utc_offset_ms!)}</Ltr> }} />
            </>
          )}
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
            <BranchCard card={card} name={branchName(card.branch_id)} dated={view.business_date === null} onOpen={() => onOpen(card.branch_id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** `dated` (v0.9.7 §21 Q07-65): the cards' dates differ, so this card names its own business date. */
function BranchCard({ card, name, dated, onOpen }: { card: OwnerBranchCard; name: string; dated: boolean; onOpen: () => void }) {
  const stale = card.not_live !== null && card.open; // v0.9.5 §19: only an open session's figures dim
  const d: Delta | null = card.sales_minor === null ? null : delta(card.sales_minor, card.sales_usual.usual_minor);
  const unclosed = card.not_closed_earlier_hub || card.not_live === 'needs_reset' || card.not_live === 'hub_replaced';
  return (
    <button type="button" className={`ov-bcard${stale ? ' is-stale' : ''}`} data-branch={card.branch_id} onClick={onOpen} aria-label={fill(t('owner_view.all.open'), { b: name })}>
      <span className="ov-bcard__h">
        <b>
          {/* Q07-92 (v0.9.9 §23): a long branch name wraps inside its card */}
          <Ltr className="ov-wrap">{name}</Ltr>
          {dated && card.business_date !== null && (
            <small className="ov-bcard__date" data-card-date>
              <Ltr>{dateLabel(card.business_date)}</Ltr>
            </small>
          )}
        </b>
        <CardFresh card={card} />
      </span>
      {card.not_live !== null && (
        <span className="ov-card__p" data-not-live-why>
          {t(WHY[card.not_live])}
        </span>
      )}
      {/* 07 v0.9.12 O-2: the hub's last good local or USB backup is over 30 h old (or missing) */}
      {card.backup_alert && (
        <span className="ov-card__p" data-backup-alert>
          {t('owner_view.all.backup_alert')}
        </span>
      )}
      {card.business_day_id === null ? (
        // Q07-19 (v0.9.6 §20): a hub that never pushed is "Not synced yet". v0.9.8 §22 Q07-19: a card with no date
        // (business_date null: no day for what was asked, Today or Yesterday) is "No days yet · …, last heard h:mm";
        // a date the owner named with no session there is "No day open on this date"
        <span className="ov-card__p" data-no-day={card.last_push_at === null ? 'not-synced' : card.business_date === null ? 'no-days' : 'date'}>
          {card.last_push_at === null ? (
            t('owner_view.not_synced')
          ) : card.business_date === null && card.utc_offset_ms !== null ? (
            <Tx k="owner_view.no_days_heard" v={{ t: <Ltr>{clock(card.last_push_at, card.utc_offset_ms)}</Ltr> }} />
          ) : (
            t('owner_view.all.no_day')
          )}
        </span>
      ) : (
        <>
          <span className="ov-bcard__v">{card.sales_minor === null ? '—' : <Rs minor={card.sales_minor} />}</span>
          <span className="ov-bcard__cmp">
            {unclosed ? (
              // Q07-71 (v0.9.7 §21): an unclosed earlier-hub or needs-Reset day has no comparison, like Home
              <span data-no-cmp>{t('owner_view.no_cmp_unclosed')}</span>
            ) : card.baseline.n < 2 ? (
              <span className="ov-tag">{t('owner_view.no_history')}</span>
            ) : d === null ? null : (
              <DeltaChip d={d}>{d.dir === 'same' ? t('owner_view.delta.same') : fill(t(d.dir === 'up' ? 'owner_view.delta.up' : 'owner_view.delta.down'), { p: String(d.p) })}</DeltaChip>
            )}
          </span>
        </>
      )}
      {card.business_day_id !== null && (
        <span className="ov-bcard__f">
          <span>
            {t('owner_view.kpi.leakage')} {card.leak_total_minor === null ? '—' : <Rs minor={card.leak_total_minor} />}
          </span>
          {!(card.earlier_hub && card.rules_n === 0) && <span>{card.rules_n === 0 ? t('owner_view.line.eye_0') : fill(t('owner_view.all.things'), { n: String(card.rules_n) })}</span>}
        </span>
      )}
    </button>
  );
}

const WHY: Record<NonNullable<OwnerBranchCard['not_live']>, MessageKey> = { hub_offline: 'owner_view.e15_offline', data_delayed: 'owner_view.e15_delayed', needs_reset: 'owner_view.e15_reset', hub_replaced: 'owner_view.e15_reset' };

/** Q07-42, Q07-46, Q07-18: the card's freshness from its own fields; no time without a zone. */
function CardFresh({ card }: { card: OwnerBranchCard }) {
  const at = (ms: number | null) => (ms === null || card.utc_offset_ms === null ? null : <Ltr>{clock(ms, card.utc_offset_ms)}</Ltr>);
  if (card.not_live !== null) {
    // Q07-95 (v0.9.9 §23): data delayed is since its data time (the hub keeps pushing, so its last push moves), as on Home
    const since = at(card.not_live === 'data_delayed' ? (card.as_of ?? card.not_live_since) : card.not_live_since);
    return (
      <span className="ov-tag ov-tag--bad" data-not-live>
        {since === null ? t('owner_view.not_live.short') : <Tx k="owner_view.all.not_live_since" v={{ t: since }} />}
      </span>
    );
  }
  if (card.business_day_id === null) return null;
  // Q07-57: a day from an earlier hub is never "Day closed"; one that never closed there says so (not_closed_earlier_hub)
  if (card.earlier_hub && !card.open) {
    return (
      <span className="ov-tag" data-card-fresh>
        {t(card.not_closed_earlier_hub ? 'owner_view.earlier_not_closed' : 'owner_view.earlier_hub')}
      </span>
    );
  }
  const time = at(card.as_of);
  if (card.open) {
    return (
      <span className="ov-live" data-card-fresh>
        <span className="ov-dot" aria-hidden="true" />
        {/* Q07-87 (v0.9.8 §22): one text run, so the flex pill keeps the space after the dot */}
        <span data-live-text>
          {t('owner_view.live')}
          {time !== null && <> · {time}</>}
        </span>
      </span>
    );
  }
  return (
    <span className="ov-tag" data-card-fresh>
      {time === null ? t('billing.state.closed') : <Tx k="owner_view.night.title" v={{ t: time }} />}
    </span>
  );
}
