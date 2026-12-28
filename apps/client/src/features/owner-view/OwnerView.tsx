import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { OwnerHomeView, OwnerRuleRow, OwnerRuleTargetKind } from '@pos/domain';
import { Chip } from '../../components/Chip';
import { Icon } from '../../components/Icon';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { dt } from '../desk/i18n';
import type { OwnerApi, OwnerDayRow, OwnerError, OwnerHomeRead } from './api';
import { clock, dataAt, dateLabel, dayMonth } from './format';
import { Home } from './Home';
import { Leakage } from './Leakage';
import { businessBefore, businessToday, rangeHasOpen } from './businessDate';
import { BuildingCard, Ltr, NoDataCard, Tx } from './parts';
import { rangeFor } from './RangeChips';
import { dayName, iso, partList, partOf, rangeLabel, wholeDateReports, type RangeHead } from './rangeLabel';
import { currentRoute, formatPlace, parsePlace, type OwnerPlace } from './ownerHash';
import { Sales } from './Sales';
import { SessionPicker } from './SessionPicker';
import { STALE_AFTER_MS, useClock } from './useRead';

// 07 v0.9.3 §8 Tabs: the shared owner-view screens (hub page /admin/owner/ and the owner app's Dashboard), built on
// compose's output types only and read through one OwnerApi. Header: the branch, the session picker ("Day 2"), the
// freshness line (always visible: Live / As of / Not live / Closed) and the "From an earlier hub" chip; then the
// Home / Sales / Leakage tabs. Home re-reads every 60 s while the page is visible (00 §8.7). A failed re-read keeps
// the last figures, dimmed with their "as of" (never 0, never shown as live).

export type OwnerTab = 'home' | 'sales' | 'leakage';
export const OWNER_REREAD_MS = 60_000;

/** A Needs-your-eye tap's landing: the kind to open and the row to mark (A2). */
export interface OwnerFocus {
  kind: OwnerRuleTargetKind | null;
  ref: string | null;
  /** The marked row is not in the evidence shown: "Older than the newest 50 rows". */
  older: boolean;
  /** Q07-4: a rule with no ref lands on its kind's section (highlighted, scrolled to), not on a row. */
  section?: boolean;
}

export interface OwnerRange {
  preset: 'today' | 'yesterday' | '7' | '28' | 'custom';
  from: string;
  to: string;
}

type HomeState =
  | { status: 'loading' }
  | { status: 'error'; error: OwnerError }
  | { status: 'ok'; read: OwnerHomeRead; stale: null | { since: number } };

/** The session the Home view shows (a Home read is one session). */
export const shownSession = (view: OwnerHomeView) => view.sessions[0] ?? null;

export function OwnerView({
  api,
  branchName,
  start,
  notice,
  every = OWNER_REREAD_MS,
}: {
  api: OwnerApi;
  /** The branch's name; '' on the hub page (one hub, one branch: its app bar says where). */
  branchName: string;
  /** Before the header: the hub page's "← Hub admin" link, or the owner app's menu button. */
  start?: ReactNode;
  /** ⚠️ 08 v1.4.9 E6-19: the owner app's one line above Home (delivery prices to answer); the hub page has none. */
  notice?: ReactNode;
  every?: number;
}) {
  // Q07-12, Q07-28: tab, picked day, range and open kind live in the hash (ownerHash.ts); a choice writes it (a
  // history entry), and Back or a refresh reads it back. The rule tap's row mark stays in memory (`mark`).
  const [{ base, place }, setPlaceState] = useState(() => parsePlace(currentRoute()));
  const { tab, day: dayId, range } = place;
  const [mark, setMark] = useState<OwnerFocus | null>(null);
  const [home, setHome] = useState<HomeState>({ status: 'loading' });
  const [days, setDays] = useState<OwnerDayRow[] | null>(null);
  const [picker, setPicker] = useState(false);
  // Q07-6: the range read's head (Sales / Leakage), for the status strip
  const [head, setHead] = useState<RangeHead | null>(null);
  const [homeAt, setHomeAt] = useState(0);
  const clockNow = useClock();
  const seq = useRef(0);

  useEffect(() => {
    const onHash = () => {
      const next = parsePlace(currentRoute());
      setPlaceState((prev) => (formatPlace(prev.base, prev.place) === formatPlace(next.base, next.place) ? prev : next));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback(
    (patch: Partial<OwnerPlace>) => {
      const next = { ...place, ...patch };
      setPlaceState({ base, place: next });
      const hash = formatPlace(base, next);
      if (hash !== currentRoute()) window.location.hash = hash;
    },
    [base, place],
  );
  const setTab = (next: OwnerTab) => go({ tab: next });
  const setRange = (next: OwnerRange | null) => go({ range: next });
  // the open kind: its kind is in the hash; a rule's row mark rides with it while the kind is the same
  const focus: OwnerFocus | null = place.kind === null ? null : mark !== null && mark.kind === place.kind ? mark : { kind: place.kind, ref: null, older: false };
  const setFocus = (next: OwnerFocus | null) => {
    setMark(next);
    go({ kind: next?.kind ?? null });
  };

  const readDays = useCallback(async () => {
    const answer = await api.days();
    if (answer.ok) setDays(answer.data);
  }, [api]);

  const readHome = useCallback(
    async (id: string | null) => {
      // ⚠️ 07 v0.9.11 OV-1 (QA27 #68): the day list is re-read with every Home read (a failed one keeps the last list)
      void readDays();
      const mine = ++seq.current;
      const answer = await api.home(id);
      if (mine !== seq.current) return;
      if (answer.ok) setHomeAt(Date.now());
      setHome((prev) => {
        if (answer.ok) return { status: 'ok', read: answer.data, stale: null };
        // a failed re-read keeps what the owner saw, dimmed with its time (§8: never 0, never live)
        if (prev.status === 'ok' && answer.error.kind === 'network') {
          const since = prev.stale?.since ?? (prev.read.building ? Date.now() : dataAt(prev.read.home));
          return { ...prev, stale: { since } };
        }
        return { status: 'error', error: answer.error };
      });
    },
    [api, readDays],
  );

  useEffect(() => {
    void readHome(dayId);
  }, [readHome, dayId]);

  // 00 §8.7: Home re-reads every 60 s while the page is visible; a hidden page reads nothing.
  useEffect(() => {
    if (tab !== 'home') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void readHome(dayId);
    }, every);
    return () => clearInterval(timer);
  }, [tab, dayId, every, readHome]);

  const view = home.status === 'ok' && !home.read.building ? home.read.home : null;
  // v0.9.7 §21 Q07-19 / Q-12: a synced branch with no day yet: when its hub was last heard
  const heard = home.status === 'error' && home.error.kind === 'no_data' ? (home.error.heard ?? null) : null;
  const offset = view?.utc_offset_ms ?? 0;
  // v0.9.6 §20 (Q07-52 – Q07-55): the business date, never the phone's calendar date
  const today = businessToday(days, view);
  const yesterday = today === null ? null : businessBefore(days, today);
  const shown = view !== null ? shownSession(view) : null;
  const shownDate = shown?.business_date ?? days?.find((d) => d.business_day_id === dayId)?.business_date ?? today;
  // a preset is re-read from the business today (a "Today" link saved before midnight still means the open day)
  const effectiveRange: OwnerRange | null =
    range !== null && range.preset !== 'custom' && today !== null && yesterday !== null
      ? rangeFor(range.preset, today, yesterday)
      : range ?? (shownDate === null ? null : { preset: shownDate === today ? 'today' : 'custom', from: shownDate, to: shownDate });

  function openNewest() {
    setMark(null);
    go({ day: null, range: null, kind: null });
    setHome({ status: 'loading' });
  }

  function pickDay(id: string) {
    setPicker(false);
    setMark(null);
    go({ day: id, range: null, kind: null });
    setHome({ status: 'loading' });
  }

  function onRule(rule: OwnerRuleRow) {
    const target = rule.target;
    // E6 with no ref: the marked row is older than the newest 50 the doc keeps (A2)
    const older = rule.id === 'E6' && target.ref === null;
    setMark({ kind: target.kind, ref: target.ref, older, section: target.ref === null && !older });
    go({
      tab: target.tab === 'home' ? 'home' : 'leakage',
      kind: target.kind,
      range: shownDate === null ? place.range : { preset: shownDate === today ? 'today' : 'custom', from: shownDate, to: shownDate },
    });
  }

  // a failed re-read (banner), or no good read for over 2 min (Q07-11): dimmed, "as of", never Live
  const failed = home.status === 'ok' ? home.stale : null;
  const aged = view !== null && failed === null && clockNow - homeAt > STALE_AFTER_MS;
  const stale = failed ?? (aged ? { since: dataAt(view) } : null);

  // Q07-11: back on Home from another tab re-reads at once
  const wasTab = useRef(tab);
  useEffect(() => {
    if (tab === 'home' && wasTab.current !== 'home') void readHome(dayId);
    wasTab.current = tab;
  }, [tab, dayId, readHome]);
  const rangeTab = tab !== 'home';
  // ⚠️ 07 v0.9.11 OV-5 (QA27 #69): a picked session on a date of two or more sessions — Sales and Leakage read by date
  // (Q07-5), so they say they show the whole date
  const pickedRow = dayId === null ? null : (days?.find((d) => d.business_day_id === dayId) ?? null);
  const pickedTwins = pickedRow === null ? [] : (days ?? []).filter((d) => d.business_date === pickedRow.business_date);
  const pickedWhole = rangeTab && range === null && pickedRow !== null && pickedTwins.length > 1 ? fill(t('owner_view.picked_whole_date'), { dr: partOf(pickedRow), list: partList(pickedTwins) }) : null;

  return (
    <div className="ov-root" data-where={api.where}>
      {/* Q07-58 (v0.9.8 §22): the branch header, freshness strip and tabs stay in view while the content scrolls */}
      <div className="ov-top" data-top>
        <header className="ov-head">
          {start}
          {branchName !== '' && (
            <div className="ov-head__branch">
              <small>{t('owner_view.branch')}</small>
              <b>
                <Ltr className="ov-wrap">{branchName}</Ltr>
              </b>
            </div>
          )}
          <button type="button" className="ov-session" aria-haspopup="dialog" onClick={() => {
              // ⚠️ 07 v0.9.11 OV-1: and each time the picker opens
              setPicker(true);
              void readDays();
            }}
            data-session
          >
            <Icon name="clock" />
            <ChipLabel text={rangeTab && effectiveRange !== null ? rangeLabel(effectiveRange, today, days, yesterday) : sessionLabel(view, days, dayId, today, yesterday)} />
          </button>
        </header>
        {(home.status === 'error' && home.error.kind === 'no_data') || (days !== null && days.length === 0) ? (
          // Q07-19: a branch whose hub has sent nothing yet (Home says so, or it has no day at all): no time to show, on every tab
          <div className="ov-fresh ov-fresh--stale" data-fresh={heard === null ? 'not-synced' : 'no-days'}>
            <span>{heard === null ? t('owner_view.not_synced') : <Tx k="owner_view.no_days_heard" v={{ t: <Ltr>{clock(heard.at, heard.offset)}</Ltr> }} />}</span>
          </div>
        ) : rangeTab ? (
          effectiveRange !== null && <RangeFreshness range={effectiveRange} days={days} head={head} />
        ) : (
          <Freshness view={view} stale={stale} />
        )}
        <nav className="ov-tabs" aria-label={t('owner_view.title')}>
          {(['home', 'sales', 'leakage'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className="ov-tab"
              aria-pressed={tab === k}
              data-tab={k}
              onClick={() => {
                if (k !== 'leakage') setMark(null);
                go({ tab: k, kind: k === 'leakage' ? place.kind : null });
              }}
            >
              {t(`owner_view.tab.${k === 'leakage' ? 'leakage' : k}`)}
            </button>
          ))}
        </nav>
      </div>
      {failed !== null && view !== null && (
        <p className="ov-banner ov-banner--warn" role="status" data-stale-banner>
          <Icon name="wifi" />
          <span>{fill(t(api.where === 'cloud' ? 'owner_view.cloud_down' : 'owner_view.error.body_hub'), { t: clock(failed.since, offset) })}</span>
        </p>
      )}
      <main className="ov-page">
        {tab === 'home' && notice}
        {tab === 'home' && (
          <HomeTab
            home={home}
            where={api.where}
            days={days}
            branchName={branchName}
            dim={stale !== null}
            focus={focus}
            onRule={onRule}
            onOpenDay={pickDay}
            onTab={setTab}
            onRetry={() => void readHome(dayId)}
            onNewest={openNewest}
          />
        )}
        {/* Q07-79 (v0.9.8 §22): a branch with no day has no range to read: Sales and Leakage say what Home says */}
        {tab !== 'home' && (effectiveRange === null || today === null) && ((home.status === 'error' && home.error.kind === 'no_data') || (days !== null && days.length === 0)) && <NoDataCard />}
        {pickedWhole !== null && (
          <div className="ov-note" role="status" data-picked-whole>
            {pickedWhole}
          </div>
        )}
        {tab === 'sales' && effectiveRange !== null && today !== null && (
          <Sales api={api} range={effectiveRange} today={today} yesterday={yesterday ?? today} onRange={setRange} branchName={branchName} onHead={setHead} />
        )}
        {tab === 'leakage' && effectiveRange !== null && today !== null && (
          <Leakage api={api} range={effectiveRange} today={today} yesterday={yesterday ?? today} onRange={setRange} focus={focus} onFocus={setFocus} onHead={setHead} />
        )}
      </main>
      {picker && <SessionPicker days={days} today={today} selected={shown?.business_day_id ?? dayId} onPick={pickDay} onClose={() => setPicker(false)} />}
    </div>
  );
}

/** Q07-83 (v0.9.8 §22): the chip's parts each stay whole and keep their own direction ("DR-0337" never splits,
 *  never reorders in Urdu); the chip wraps only between parts. */
function ChipLabel({ text }: { text: string }) {
  const parts = text.split(' · ');
  return (
    <span data-chip-label>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          <bdi className="ov-session__part">{part}</bdi>
        </Fragment>
      ))}
    </span>
  );
}

function HomeTab(props: {
  home: HomeState;
  where: 'hub' | 'cloud';
  days: OwnerDayRow[] | null;
  branchName: string;
  dim: boolean;
  focus: OwnerFocus | null;
  onRule: (rule: OwnerRuleRow) => void;
  onOpenDay: (id: string) => void;
  onTab: (tab: OwnerTab) => void;
  onRetry: () => void;
  onNewest: () => void;
}) {
  const { home } = props;
  if (home.status === 'loading') return <p className="ov-loading">{t('owner_view.loading')}</p>;
  if (home.status === 'error' && home.error.kind === 'no_data') return <NoDataCard />;
  // Q07-59 (v0.9.6 §20): 404 BUSINESS_DAY_NOT_FOUND for a picked day is a state, with the way to the newest day
  if (home.status === 'error' && home.error.kind === 'not_found') {
    return (
      <section className="ov-card" role="status" data-state="day-missing">
        <h2>{t('owner_view.day_missing')}</h2>
        <p>{t('owner_view.day_missing_body')}</p>
        <button type="button" className="pos-btn pos-btn--primary" data-newest onClick={props.onNewest}>
          {t('owner_view.day_missing_open')}
        </button>
      </section>
    );
  }
  if (home.status === 'error') {
    const body =
      home.error.kind === 'forbidden'
        ? t('owner_view.error.no_access')
        : t(props.where === 'cloud' ? 'owner_view.error.body_cloud' : 'owner_view.error.body_hub');
    return (
      <section className="ov-card ov-error" role="alert" data-state="error">
        <h2>{t('owner_view.error.title')}</h2>
        <p>{body}</p>
        <button type="button" className="pos-btn pos-btn--primary" onClick={props.onRetry}>
          {t('owner_view.retry')}
        </button>
      </section>
    );
  }
  if (home.read.building) {
    return <BuildingCard left={home.read.left} />;
  }
  return (
    <Home
      view={home.read.home}
      asOf={home.stale?.since ?? null}
      dim={props.dim}
      days={props.days}
      branchName={props.branchName}
      focus={props.focus}
      onRule={props.onRule}
      onOpenDay={props.onOpenDay}
      onTab={props.onTab}
    />
  );
}

/** "Today · 11 Dec", "Fri 4 Dec", "Sat 5 Dec · DR-0337", "Today · 17 Dec · open day" (a date of two or more sessions). */
function sessionLabel(view: OwnerHomeView | null, days: OwnerDayRow[] | null, dayId: string | null, today: string | null, yesterday: string | null): string {
  const s = view !== null ? shownSession(view) : null;
  const date = s?.business_date ?? days?.find((d) => d.business_day_id === dayId)?.business_date ?? today;
  if (date === null) return t('owner_view.picker.open');
  const whole = view === null ? null : wholeDateReports(view);
  const base = date === today || date === yesterday ? dayName(date, today, yesterday) : iso(dateLabel(date));
  if (whole !== null) return fill(t('owner_view.session.whole_date'), { d: base, list: whole });
  // ⚠️ 07 v0.9.11 OV-4 (QA27 #58): a picked session on a date of two or more sessions keeps its number (or "open day")
  // on every date, Today and Yesterday included (was: they returned before this check)
  const twins = days?.filter((d) => d.business_date === date) ?? [];
  if (twins.length > 1 && s !== null) return `${base} · ${partOf(s)}`;
  return base;
}

/** §8 "Freshness is always visible": Live · 2:31 PM / Closed · 10 Dec · DR-0341 / Not live / as of. */
function Freshness({ view, stale }: { view: OwnerHomeView | null; stale: null | { since: number } }) {
  if (view === null) return null;
  const offset = view.utc_offset_ms;
  const s = shownSession(view);
  const asOf = stale?.since ?? dataAt(view);
  const earlier = s !== null && view.earlier_hub.includes(s.business_day_id);
  const notClosedEarlier = s !== null && view.not_closed_earlier_hub.includes(s.business_day_id);
  let line: ReactNode;
  let tone = 'live';
  if (stale !== null || (view.not_live !== null && view.open)) {
    tone = 'stale';
    line = (
      <>
        {view.not_live !== null && <b>{t('owner_view.not_live.short')} · </b>}
        {fill(t('owner_view.as_of'), { t: clock(asOf, offset) })}
      </>
    );
  } else if (notClosedEarlier) {
    tone = 'stale';
    line = t('owner_view.earlier_not_closed'); // Q07-57
  } else if (view.open) {
    line = (
      <>
        <span className="ov-dot" aria-hidden="true" />
        {t('owner_view.live')} · <Ltr>{clock(asOf, offset)}</Ltr>
      </>
    );
  } else {
    tone = 'closed';
    line = dt('today.closed', {
      d: s === null ? '' : dayMonth(s.business_date),
      // Q07-56: the whole date names both reports
      n: wholeDateReports(view) ?? (s?.z_no === null || s?.z_no === undefined ? '—' : fill(t('billing.report.z_no'), { no: String(s.z_no).padStart(4, '0') })),
    });
  }
  return (
    <div className={`ov-fresh ov-fresh--${tone}`} data-fresh={tone}>
      <span>{line}</span>
      {earlier && (
        <Chip tone="info" icon="archive">
          {t('owner_view.earlier_hub')}
        </Chip>
      )}
    </div>
  );
}

/** Q07-6, v0.9.6 §20 (Q07-55): on Sales and Leakage the strip follows the range read: Live while the range holds an
 * open session; a failed re-read keeps its "as of"; "Closed" only when every session in it is closed. */
function RangeFreshness({ range, days, head }: { range: OwnerRange; days: OwnerDayRow[] | null; head: RangeHead | null }) {
  if (head === null) return null;
  const at = clock(head.at, head.offset);
  const open = rangeHasOpen(days, range.from, range.to);
  // Q07-67 (v0.9.7 §21): the view's not_live dims the strip like a failed read; never "Live" above a Not live banner
  const tone = head.stale || head.notLive ? 'stale' : open ? 'live' : 'closed';
  return (
    <div className={`ov-fresh ov-fresh--${tone}`} data-fresh={tone}>
      <span>
        {tone === 'live' && (
          <>
            <span className="ov-dot" aria-hidden="true" />
            {t('owner_view.live')} · <Ltr>{at}</Ltr>
          </>
        )}
        {tone === 'stale' && head.notLive && <b>{t('owner_view.not_live.short')} · </b>}
        {tone === 'stale' && fill(t('owner_view.as_of'), { t: at })}
        {tone === 'closed' && fill(t('owner_view.fresh.closed_range'), { t: at })}
      </span>
      {head.earlier && (
        <Chip tone="info" icon="archive">
          {t('owner_view.earlier_hub')}
        </Chip>
      )}
    </div>
  );
}
