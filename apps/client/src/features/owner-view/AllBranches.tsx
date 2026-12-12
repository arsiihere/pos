import { useState, type ReactNode } from 'react';
import type { OwnerBranchCard } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { OwnerBranchesRead, OwnerResult } from './api';
import { addDays, clock, delta, moneyShort, type Delta } from './format';
import { Amt, DeltaChip, Ltr, Rs } from './parts';
import { useRead } from './useRead';

// 07 v0.9.3 §6.3, §8 owner app landing (A4, D22); frames CF-AllBranches, CF-AllBranches15: the one line, the combined
// total (short form, with the full figure under it), then one card per allowed branch in the owner's branch order —
// never ranked. Each card: Sales vs its usual, Total leakage, its Needs-your-eye count, and "Not live" (E15′) with its
// figures dimmed and "as of", never 0. A card opens that branch's Dashboard.

export function AllBranches({
  load,
  branchName,
  onOpen,
  start,
  offsetMs = 5 * 3_600_000,
}: {
  load: (businessDate: string | null) => Promise<OwnerResult<OwnerBranchesRead>>;
  branchName: (id: string) => string;
  onOpen: (branchId: string) => void;
  start?: ReactNode;
  offsetMs?: number;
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
        {view !== null && <Body view={view} branchName={branchName} onOpen={onOpen} offsetMs={offsetMs} stale={state.status === 'ok' && state.stale} />}
      </main>
    </div>
  );
}

function Body({ view, branchName, onOpen, offsetMs, stale }: { view: OwnerBranchesRead; branchName: (id: string) => string; onOpen: (id: string) => void; offsetMs: number; stale: boolean }) {
  const n = view.cards.length;
  const notLive = view.cards.filter((c) => c.not_live !== null).length;
  const eye = view.total.rules_n === 0 ? t('owner_view.line.eye_0') : view.total.rules_n === 1 ? t('owner_view.line.eye_1') : fill(t('owner_view.line.eye_n'), { n: String(view.total.rules_n) });
  return (
    <div className={stale ? 'is-stale' : undefined}>
      <p className="ov-line" data-one-line>
        {fill(t('owner_view.all.line'), {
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
            <BranchCard card={card} name={branchName(card.branch_id)} asOf={view.as_of[card.branch_id] ?? null} offsetMs={offsetMs} onOpen={() => onOpen(card.branch_id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function BranchCard({ card, name, asOf, offsetMs, onOpen }: { card: OwnerBranchCard; name: string; asOf: number | null; offsetMs: number; onOpen: () => void }) {
  const stale = card.not_live !== null;
  const d: Delta | null = card.sales_minor === null ? null : delta(card.sales_minor, card.sales_usual.usual_minor);
  const since = asOf === null ? null : clock(asOf, offsetMs);
  return (
    <button type="button" className={`ov-bcard${stale ? ' is-stale' : ''}`} data-branch={card.branch_id} onClick={onOpen} aria-label={fill(t('owner_view.all.open'), { b: name })}>
      <span className="ov-bcard__h">
        <b>
          <Ltr>{name}</Ltr>
        </b>
        {stale ? (
          <span className="ov-tag ov-tag--bad" data-not-live>
            {t('owner_view.all.not_live_since')}
            {since !== null && (
              <>
                {' · '}
                <Ltr>{since}</Ltr>
              </>
            )}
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
          {stale && since !== null && <span className="ov-bcard__stale">{fill(t('owner_view.all.stale_body'), { t: since })}</span>}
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
