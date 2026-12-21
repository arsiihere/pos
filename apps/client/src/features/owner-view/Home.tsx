import { useState, type ReactNode } from 'react';
import type { OwnerHomeView, OwnerRuleRow } from '@pos/domain';
import { Dialog } from '../../components/Dialog';
import { Icon, type IconName } from '../../components/Icon';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { dt, DtText } from '../desk/i18n';
import type { OwnerDayRow } from './api';
import { addDays, clock, dataAt, dateLabel, dayMonth, delta, minuteLabel, openHour, pct, times, usualDates, weekdayName } from './format';
import { staffName } from './labels';
import type { OwnerFocus, OwnerTab } from './OwnerView';
import { shownSession } from './OwnerView';
import { Amt, Bar, Card, DeltaChip, Kv, Ltr, Missing, NotLiveBanner, Rs, SalesHelp, Tile, Tx } from './parts';
import { placeOnDate, wholeDateReports } from './rangeLabel';
import { SoFarChart } from './SoFarChart';

// 07 v0.9.3 §8 Home tab; frames CF-Home*: the one line, the Sales hero (vs usual at the same clock time, A3, with the
// dates usual used, A7), the KPIs (Total leakage, Bills paid, Average bill), Needs your eye (each row → its evidence,
// A2), Open now (A6, G-11), the payment and order-type splits, and the Yesterday card (G-8) on top while today is new.
// Every state is a compose output: not enough history, not live (dimmed, "as of", never 0), earlier hub, two sessions
// on one date, a missing section ("—" with its reason).

const zNo = (n: number) => fill(t('billing.report.z_no'), { no: String(n).padStart(4, '0') });

export function Home({
  view,
  asOf,
  dim,
  days,
  branchName,
  focus,
  onRule,
  onOpenDay,
  onTab,
}: {
  view: OwnerHomeView;
  asOf: number | null;
  dim: boolean;
  days: OwnerDayRow[] | null;
  branchName: string;
  focus: OwnerFocus | null;
  onRule: (rule: OwnerRuleRow) => void;
  onOpenDay: (id: string) => void;
  onTab: (tab: OwnerTab) => void;
}) {
  const offset = view.utc_offset_ms;
  // Q07-45: the E15′ row opens its explanation sheet (it has no evidence row to land on)
  const [sheet, setSheet] = useState<NotLive | null>(null);
  const s = shownSession(view);
  const date = s?.business_date ?? view.dates[0] ?? '';
  const wd = weekdayName(view.baseline.weekday);
  const money_ = view.money;
  const notLive = view.not_live !== null;
  const earlier = s !== null && view.earlier_hub.includes(s.business_day_id);
  const notClosedEarlier = s !== null && view.not_closed_earlier_hub.includes(s.business_day_id);
  const resetBanner = view.not_live === 'needs_reset' || view.not_live === 'hub_replaced';
  // Q07-71 (v0.9.8 §22): an unclosed earlier-hub or needs-Reset day has no comparison, same as its card
  const noCmp = notClosedEarlier || resetBanner;
  const stale = dim || (notLive && view.open); // v0.9.5 §19: a closed day keeps its figures
  const atTime = clock(asOf ?? dataAt(view), offset);
  const empty = view.open && money_ !== null && money_.bills === 0;
  const usual = view.sales_usual.usual_minor;
  const d = money_ === null ? null : delta(money_.sales_minor, usual);
  const history = view.baseline.n >= 2;
  const oneOfTwo = oneSessionOfTwo(view);

  // ⚠️ 07 v0.9.11 OV-2 (QA27 #82): the note on every session after the first, with its own place ("3rd day on this date")
  const place = s === null ? null : placeOnDate(days, s.business_day_id);
  const firstTwin = place?.first ?? null;
  // Q07-56: "this day only" only for a picked session; the whole date names its reports instead
  const whole = wholeDateReports(view);
  const isSecond = whole === null && view.scope === 'session' && firstTwin !== null && s !== null && firstTwin.business_day_id !== s.business_day_id;

  return (
    <div className={`ov-home${stale ? ' is-stale' : ''}`} data-state={homeState(view, empty, stale, earlier)}>
      {view.yesterday !== null && <YesterdayCard view={view} onOpen={onOpenDay} />}

      {/* Q07-69 (v0.9.7 §21): one banner at a time; needs a Reset / hub replaced > earlier hub > not live */}
      {(!notClosedEarlier || resetBanner) && <NotLiveBanner head={view} />}
      {notClosedEarlier && !resetBanner && (
        <div className="ov-note ov-note--info" role="status" data-earlier-hub>
          {/* Q07-97 (v0.9.9 §23): the label once, on its own line above the body */}
          <b>{t('owner_view.earlier_not_closed')}</b>
          <span>{fill(t('owner_view.earlier_hub_body'), { t: atTime })}</span>
        </div>
      )}
      {whole !== null && (
        <div className="ov-note" role="status" data-whole-date>
          {fill(t('owner_view.whole_date_note'), { list: whole })}
        </div>
      )}
      {isSecond && firstTwin !== null && (
        <div className="ov-note" role="status" data-day2>
          <b>{place?.text}</b>
          <span>
            {fill(t('owner_view.day2_body'), {
              d: dayMonth(firstTwin.business_date),
              dr: firstTwin.z_no === null ? '—' : zNo(firstTwin.z_no),
            })}
          </span>
        </div>
      )}

      <OneLine view={view} empty={empty} stale={stale} atTime={atTime} date={date} />

      <section className="ov-hero" data-card="sales">
        <header className="ov-hero__h">
          <span>
            {dt('today.net')} · {view.open && !stale ? t('owner_view.so_far') : stale || notClosedEarlier ? fill(t('owner_view.up_to'), { t: atTime }) : dateLabel(date)}
          </span>
          <span className="ov-pill">
            {stale ? (
              fill(t('owner_view.as_of'), { t: atTime })
            ) : view.open ? (
              <>
                {t('owner_view.live')} · <Ltr>{atTime}</Ltr>
              </>
            ) : s !== null && s.closed_at !== null ? (
              fill(t('owner_view.night.title'), { t: clock(s.closed_at, offset) })
            ) : (
              <Ltr>{dateLabel(date)}</Ltr>
            )}
          </span>
        </header>
        <p className="ov-hero__v" data-sales>
          {money_ === null ? <Missing reason={t('owner_view.missing_old')} /> : <Rs minor={money_.sales_minor} />}
        </p>
        <div className="ov-hero__cmp" data-cmp>
          {money_ === null ? null : noCmp ? (
            <span>{t('owner_view.no_cmp_unclosed')}</span>
          ) : oneOfTwo ? (
            <span data-no-usual-session>{t('owner_view.no_usual_session')}</span>
          ) : !history ? (
            <span data-no-history>
              <b>{t('owner_view.no_history')}</b>
              {' · '}
              {fill(t('owner_view.no_history_n'), { have: String(view.baseline.n), wd, d: dayMonth(addDays(date, 7 * (2 - view.baseline.n))) })}
            </span>
          ) : usual === 0 ? (
            // Q07-78 (v0.9.8 §22): a usual of Rs 0 at an early hour is still a usual
            <span data-usual-zero>{usualZero(view, wd)}</span>
          ) : d === null ? (
            <span>{t('owner_view.no_usual')}</span>
          ) : (
            <>
              <DeltaChip d={d}>{d.dir === 'same' ? undefined : fill(t(d.dir === 'up' ? 'owner_view.delta.up' : 'owner_view.delta.down'), { p: String(d.p) })}</DeltaChip>{' '}
              <span>
                {view.sales_usual.at.kind === 'clock'
                  ? fill(t('owner_view.vs_time'), { wd, t: minuteLabel(view.sales_usual.at.label_minute) })
                  : fill(t('owner_view.vs_day'), { wd })}
              </span>
            </>
          )}
        </div>
        {view.so_far !== null && !empty && <SoFarChart soFar={view.so_far} open={openHour(view.sessions, view.utc_offset_ms)} live={view.open && !stale && !noCmp} />}
        {history && usual !== null && !noCmp && (
          <p className="ov-hero__usual" data-usual>
            <Rs minor={usual} /> · <Ltr>{fill(t('owner_view.usual_dates'), { dates: usualDates(view.baseline.dates) })}</Ltr>
          </p>
        )}
        {/* Q07-73 (v0.9.7 §21): "compared at the same time of day" only on a live comparison */}
        {view.so_far !== null && !empty && <p className="ov-hero__s">{t(view.open ? 'owner_view.line.sub_live' : 'owner_view.line.sub')}</p>}
      </section>

      {empty && (
        <Card name="empty">
          <p className="ov-card__p">{t('owner_view.empty_day')}</p>
        </Card>
      )}

      <Kpis view={view} stale={stale} noCmp={noCmp} atTime={atTime} onTab={onTab} />

      <NeedsYourEye view={view} onRule={(rule) => (rule.id === 'E15' ? setSheet(rule.state) : onRule(rule))} />
      {sheet !== null && <NotLiveSheet view={view} state={sheet} onClose={() => setSheet(null)} />}

      {view.open_now !== null && <OpenNow view={view} focus={focus} />}

      {money_ !== null && money_.bills > 0 && <Splits money_={money_} />}

      <footer className="ov-foot">
        {money_ !== null && (
          <p>
            <SalesHelp tax={money_.sale_tax_minor} sc={money_.sale_service_charge_minor} />
          </p>
        )}
        {/* ⚠️ 07 v0.9.13 FB-O1 (05 FB-9): Sent to {AUTHORITY} / System only, gross and tax; no split → no lines */}
        {money_ !== null && money_.fiscal != null && (
          <p data-fiscal>
            <Tx k="owner_view.fiscal_sent" v={{ authority: <Ltr>{money_.fiscal.authority}</Ltr>, rs: <Rs minor={money_.fiscal.sent_gross_minor} />, tax: <Rs minor={money_.fiscal.sent_tax_minor} /> }} />
            <br />
            <Tx k="owner_view.fiscal_system_only" v={{ rs: <Rs minor={money_.fiscal.system_only_gross_minor} />, tax: <Rs minor={money_.fiscal.system_only_tax_minor} /> }} />
            {money_.fiscal.sent_later_gross_minor !== 0 && (
              <>
                <br />
                <Tx k="owner_view.fiscal_sent_later" v={{ authority: <Ltr>{money_.fiscal.authority}</Ltr>, rs: <Rs minor={money_.fiscal.sent_later_gross_minor} />, tax: <Rs minor={money_.fiscal.sent_later_tax_minor} /> }} />
              </>
            )}
          </p>
        )}
        {money_ !== null && view.open && money_.unrefunded_credits_minor > 0 && (
          <p data-unrefunded>
            <Tx k="owner_view.unrefunded" v={{ rs: <Rs minor={money_.unrefunded_credits_minor} /> }} />
          </p>
        )}
        <p className="ov-stamp">
          {/* Q07-72 (v0.9.7 §21): the hub page has no branch name, so no leading separator */}
          <Tx k={branchName === '' ? 'owner_view.as_of_stamp_hub' : 'owner_view.as_of_stamp'} v={{ b: <Ltr>{branchName}</Ltr>, d: <Ltr>{dateLabel(date)}</Ltr>, t: <Ltr>{atTime}</Ltr> }} />
        </p>
      </footer>
    </div>
  );
}

/** Q07-78 (v0.9.8 §22): the usual has no sales by this time (or all day): "a usual Friday has no sales by 10:30 AM". */
function usualZero(view: OwnerHomeView, wd: string): string {
  const at = view.sales_usual.at;
  return at.kind === 'clock' ? fill(t('owner_view.usual_zero'), { wd, t: minuteLabel(at.label_minute) }) : fill(t('owner_view.usual_zero_day'), { wd });
}

/** Q07-26 (v0.9.4 §8): a picked session of a two-session date stands alone; compose gives it no usual. */
function oneSessionOfTwo(view: OwnerHomeView): boolean {
  return view.scope === 'session' && view.sales_usual.usual_minor === null && view.baseline.n >= 2;
}

function homeState(view: OwnerHomeView, empty: boolean, stale: boolean, earlier: boolean): string {
  if (view.not_live !== null) return 'not-live';
  if (stale) return 'stale';
  if (earlier) return 'earlier-hub';
  if (empty) return 'empty';
  if (view.baseline.n < 2) return 'no-history';
  if (oneSessionOfTwo(view)) return 'one-session';
  return view.open ? 'live' : 'closed';
}

/** The one line (the car glance): "Rs 207,640 so far · 10% above a usual Friday · 5 things to look at". */
function OneLine({ view, empty, stale, atTime, date }: { view: OwnerHomeView; empty: boolean; stale: boolean; atTime: string; date: string }) {
  const m = view.money;
  if (m === null) return null;
  const s = shownSession(view);
  const wd = weekdayName(view.baseline.weekday);
  const rs = <Rs minor={m.sales_minor} />;
  let body: ReactNode;
  if (empty) body = <Tx k="owner_view.line.empty" v={{ t: <Ltr>{s === null ? '—' : clock(s.opened_at, view.utc_offset_ms)}</Ltr> }} />;
  // Q07-57: an earlier hub's unclosed session: never "closed", no comparison, no "all clear"
  else if (s !== null && view.not_closed_earlier_hub.includes(s.business_day_id))
    body = <Tx k="owner_view.line.earlier" v={{ d: <Ltr>{dateLabel(date)}</Ltr>, rs }} />;
  else if (stale) body = <Tx k="owner_view.line.stale" v={{ t: <Ltr>{atTime}</Ltr>, rs }} />;
  else {
    const d = delta(m.sales_minor, view.sales_usual.usual_minor);
    const cmp = view.not_live === 'needs_reset' || view.not_live === 'hub_replaced' ? (
      t('owner_view.no_cmp_unclosed')
    ) : oneSessionOfTwo(view) ? (
      t('owner_view.no_usual_session_s')
    ) : view.baseline.n < 2 ? (
      fill(t('owner_view.line.first'), { wd })
    ) : view.sales_usual.usual_minor === 0 ? (
      usualZero(view, wd)
    ) : d === null ? (
      t('owner_view.no_usual')
      ) : (
        <span className={d.dir === 'up' ? 'ov-up' : d.dir === 'down' ? 'ov-down' : undefined}>
          {fill(t(d.dir === 'up' ? 'owner_view.line.up' : d.dir === 'down' ? 'owner_view.line.down' : 'owner_view.line.same'), { p: String(d.p), wd })}
        </span>
      );
    const n = view.rules.total;
    const eye = n === 0 ? t('owner_view.line.eye_0') : n === 1 ? t('owner_view.line.eye_1') : fill(t('owner_view.line.eye_n'), { n: String(n) });
    body = view.open ? (
      <Tx k="owner_view.line.live" v={{ rs, cmp, eye }} />
    ) : (
      <Tx k="owner_view.line.closed" v={{ d: <Ltr>{dateLabel(date)}</Ltr>, rs, cmp, eye }} />
    );
  }
  return (
    <p className="ov-line" data-one-line>
      {body}
    </p>
  );
}

function Kpis({ view, stale, noCmp, atTime, onTab }: { view: OwnerHomeView; stale: boolean; noCmp: boolean; atTime: string; onTab: (tab: OwnerTab) => void }) {
  const m = view.money;
  const wd = weekdayName(view.baseline.weekday);
  const leak = view.leak_total_minor;
  // Q07-61: nothing leaked yet → "Rs 0" and the usual, never a "0.0× usual" chip
  const x = leak === null || leak === 0 || noCmp ? null : times(leak, view.leak_usual_minor);
  const sub = (node: ReactNode) => <span className="ov-kpi__s">{node}</span>;
  return (
    <div className="ov-kpis">
      <button type="button" className="ov-kpi" data-kpi="leakage" onClick={() => onTab('leakage')}>
        <span className="ov-kpi__l">{t('owner_view.kpi.leakage')}</span>
        <span className="ov-kpi__v">{leak === null ? <Missing reason={t('owner_view.missing_old')} /> : <Rs minor={leak} />}</span>
        {leak !== null &&
          (x !== null ? (
            <DeltaChip lowerIsGood d={{ dir: Number(x) > 1 ? 'up' : Number(x) < 1 ? 'down' : 'same', p: 0 }}>{fill(t('owner_view.delta.times'), { x })}</DeltaChip>
          ) : (
            sub(
              noCmp ? (
                t('owner_view.no_cmp_unclosed')
              ) : view.leak_usual_minor !== null && (view.leak_usual_minor === 0 || leak === 0) ? (
                // Q07-41: a usual of Rs 0 is a usual; Q07-61: today's Rs 0 shows the usual beside it
                <>
                  {fill(t('owner_view.vs_day'), { wd })} · <Rs minor={view.leak_usual_minor} />
                </>
              ) : oneSessionOfTwo(view) ? (
                t('owner_view.no_usual_session_s')
              ) : view.baseline.n < 2 ? (
                t('owner_view.no_usual')
              ) : (
                fill(t('owner_view.vs_day'), { wd })
              ),
            )
          ))}
        {leak !== null && x !== null && sub(view.open ? fill(t('owner_view.leak_whole_day'), { wd }) : fill(t('owner_view.vs_day'), { wd }))}
      </button>
      <button type="button" className="ov-kpi" data-kpi="bills" onClick={() => onTab('sales')}>
        <span className="ov-kpi__l">{dt('today.bills')}</span>
        <span className="ov-kpi__v">{m === null ? <Missing reason={t('owner_view.missing_old')} /> : <Ltr>{String(m.bills)}</Ltr>}</span>
        {sub(
          stale
            ? fill(t('owner_view.as_of'), { t: atTime })
            : view.open_now !== null
              ? fill(t('owner_view.kpi.open_n'), { n: String(view.open_now.bills) })
              : t('owner_view.this_day'),
        )}
      </button>
      <button type="button" className="ov-kpi" data-kpi="average" onClick={() => onTab('sales')}>
        <span className="ov-kpi__l">{dt('today.avg')}</span>
        <span className="ov-kpi__v">{m === null ? <Missing reason={t('owner_view.missing_old')} /> : m.bills === 0 ? <Missing reason={t('owner_view.avg_none')} /> : <Rs minor={m.bills_average_minor} />}</span>
        {sub(t('owner_view.avg_note'))}
      </button>
    </div>
  );
}

const RULE_ICON: Record<OwnerRuleRow['id'], IconName> = {
  E1: 'alert',
  E2: 'sync',
  E3: 'wifi',
  E4: 'tag',
  E6: 'block',
  E7: 'clock',
  E10: 'x',
  E15: 'wifi',
};

/** One Needs-your-eye row's words (strings-table e1–e10). */
// Q07-84 (v0.9.8 §22): money goes in as <Rs> (one unbreakable LTR run), never as text "Rs" + a breakable space
function ruleText(view: OwnerHomeView, rule: OwnerRuleRow): { title: ReactNode; sub: ReactNode } {
  const off = view.utc_offset_ms;
  const wd = weekdayName(view.baseline.weekday);
  switch (rule.id) {
    case 'E1':
      return { title: <Tx k={rule.variance_minor > 0 ? 'owner_view.e1_over' : 'owner_view.e1'} v={{ rs: <Rs minor={Math.abs(rule.variance_minor)} /> }} />, sub: fill(t('owner_view.shift_of'), { who: staffName(view.names, rule.staff_id) }) };
    case 'E2':
      return { title: fill(t('owner_view.e2'), { n: String(rule.count) }), sub: fill(t('owner_view.e2_s'), { d: rule.oldest_at === null ? '—' : clock(rule.oldest_at, off) }) };
    case 'E3':
      return { title: <Tx k="owner_view.e3" v={{ rs: <Rs minor={rule.value_minor} /> }} />, sub: '' };
    case 'E4':
      return {
        title: fill(t('owner_view.e4'), { x: times(rule.value_minor, rule.usual_minor) ?? '—', wd }),
        sub: <Tx k={view.open ? 'owner_view.e4_s' : 'owner_view.e4_s_closed'} v={{ rs: <Rs minor={rule.value_minor} />, u: <Rs minor={rule.usual_minor} /> }} />,
      };
    case 'E6':
      return { title: t(rule.kind === 'void' ? 'owner_view.e6_void' : 'owner_view.e6_reopen'), sub: fill(t('owner_view.k.n'), { n: String(rule.count) }) };
    case 'E7':
      return { title: fill(t('owner_view.e7_s'), { label: rule.label, m: String(rule.minutes) }), sub: dt('today.open_long') };
    case 'E10':
      return { title: fill(t('owner_view.e10'), { n: String(rule.rejected) }), sub: t('owner_view.e10_s') };
    case 'E15':
      return { title: t('owner_view.not_live.short'), sub: t(E15_SUB[rule.state]) };
  }
}

type NotLive = NonNullable<OwnerHomeView['not_live']>;
const E15_SUB: Record<NotLive, MessageKey> = { hub_offline: 'owner_view.e15_offline', data_delayed: 'owner_view.e15_delayed', needs_reset: 'owner_view.e15_reset', hub_replaced: 'owner_view.e15_reset' };
const E15_DO: Record<NotLive, MessageKey> = { hub_offline: 'owner_view.e15_sheet.do_offline', data_delayed: 'owner_view.e15_sheet.do_delayed', needs_reset: 'owner_view.e15_sheet.do_reset', hub_replaced: 'owner_view.e15_sheet.do_replaced' };

/** Q07-45 (v0.9.4 §3.6 E15′): what Not live means, since when (last_push_at, 12-hour local), what to do. */
function NotLiveSheet({ view, state, onClose }: { view: OwnerHomeView; state: NotLive; onClose: () => void }) {
  const offset = view.utc_offset_ms;
  return (
    <Dialog
      title={t('owner_view.not_live.short')}
      form={false}
      onClose={onClose}
      footer={
        <button type="button" className="pos-btn pos-btn--primary" data-close onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div className="ov-sheet" data-sheet="not-live">
        {view.not_live_since !== null && (
          <p>
            <b>
              <Tx k="owner_view.e15_sheet.since" v={{ t: <Ltr>{clock(view.not_live_since, offset)}</Ltr> }} />
            </b>
          </p>
        )}
        <p>
          <Tx k="owner_view.e15_sheet.what" v={{ t: <Ltr>{clock(dataAt(view), offset)}</Ltr> }} />
        </p>
        <p>{t(E15_DO[state])}</p>
        {/* Q-1 (v0.9.6 §20): "Hub offline" is also what a refused key or a needed Reset looks like from here */}
        {state === 'hub_offline' && <p data-offline-key>{t('owner_view.e15_sheet.do_offline_key')}</p>}
      </div>
    </Dialog>
  );
}

/** Q07-43 (v0.9.5 §19): Home shows this many rows; "N more" expands the rest the doc sent (≤ 50) in place. */
const EYE_SHOWN = 12;

function NeedsYourEye({ view, onRule }: { view: OwnerHomeView; onRule: (rule: OwnerRuleRow) => void }) {
  const [all, setAll] = useState(false);
  const rows = view.rules.rows;
  const shown = all ? rows : rows.slice(0, EYE_SHOWN);
  const hidden = view.rules.total - shown.length;
  // Q07-43: the badge counts every condition (view.rules.total), as the strip does. Rows come high first, so hidden
  // rows after a medium one are medium; after a high one their severity is unknown → the total alone.
  const high = rows.filter((r) => r.severity === 'high').length;
  const lastHigh = rows[rows.length - 1]?.severity === 'high';
  const med = view.rules.total - high;
  if (view.rules.total === 0) {
    return (
      <Card name="eye" className="ov-eye ov-eye--clear">
        <p className="ov-clear">
          <Icon name="check" />
          {t(view.open ? 'owner_view.eye.clear' : 'owner_view.eye.clear_closed')}
        </p>
      </Card>
    );
  }
  return (
    <Card
      name="eye"
      className="ov-eye"
      title={t('owner_view.eye.title')}
      aside={
        view.rules.more > 0 && lastHigh ? (
          fill(t('owner_view.all.things'), { n: String(view.rules.total) })
        ) : (
          <>
            {high > 0 && `${high} ${t('owner_view.eye.high')}`}
            {high > 0 && med > 0 && ' · '}
            {med > 0 && `${med} ${t('owner_view.eye.med')}`}
          </>
        )
      }
    >
      <ul className="ov-rules">
        {shown.map((rule, i) => {
          const { title, sub } = ruleText(view, rule);
          const urgent = rule.severity === 'high';
          return (
            <li key={`${rule.id}:${rule.target.ref ?? i}`}>
              <button type="button" className={`ov-rule${urgent ? ' ov-rule--urgent' : ''}`} data-rule={rule.id} onClick={() => onRule(rule)}>
                <Tile icon={RULE_ICON[rule.id]} tone={urgent ? 'urgent' : 'plain'} />
                <span className="ov-rule__t">
                  <b>{title}</b>{' '}
                  <span>
                    <span className="ov-sev">{t(urgent ? 'owner_view.eye.high' : 'owner_view.eye.med')}</span>
                    {sub !== '' && <> · {sub}</>}
                  </span>
                </span>
                {rule.value_minor > 0 && (
                  <span className="ov-rule__v">
                    <Amt minor={rule.value_minor} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!all && rows.length > EYE_SHOWN ? (
        <button type="button" className="ov-more" data-more aria-expanded={false} onClick={() => setAll(true)}>
          {fill(t('owner_view.eye.more'), { n: String(hidden) })}
        </button>
      ) : (
        hidden > 0 && (
          // beyond the 50 rows compose sends: counted, not openable
          <p className="ov-more" data-beyond>
            {fill(t(all ? 'owner_view.eye.and_more' : 'owner_view.eye.more'), { n: String(hidden) })}
          </p>
        )
      )}
    </Card>
  );
}

function OpenNow({ view, focus }: { view: OwnerHomeView; focus: OwnerFocus | null }) {
  const o = view.open_now!;
  const hl = focus?.kind === 'open_bills' ? focus.ref : null;
  return (
    <Card name="open-now" title={t('owner_view.open_now')} landed={focus?.kind === 'open_bills' && focus.section === true}>
      <Kv label={dt('today.open')} name="still-open">
        <Rs minor={o.due_minor} /> · <DtText k="mgr.bills_n" v={{ n: <Ltr>{String(o.bills)}</Ltr> }} />
        {o.too_long > 0 && <> · {fill(t('owner_view.open_long_n'), { n: String(o.too_long) })}</>}
      </Kv>
      {view.open_bills.length > 0 && (
        <ul className="ov-openbills">
          {view.open_bills.map((b) => (
            <li key={b.ref} className={`ov-openbill${b.ref === hl ? ' is-hl' : ''}`} data-ref={b.ref} aria-current={b.ref === hl ? 'true' : undefined}>
              <span>
                {fill(t('owner_view.e7_s'), { label: b.label, m: String(b.minutes) })}
                {b.too_long && <span className="ov-flag"> · {dt('today.open_long')}</span>}
              </span>
              <Amt minor={b.due_minor} />
            </li>
          ))}
        </ul>
      )}
      {o.fiscal !== null && (
        // QA1 MINOR: no fiscal adapter → no fiscal row
        <Kv label={dt('today.fiscal')} name="fiscal">
          <DtText k="today.fiscal_v" v={{ a: <Ltr>{String(o.fiscal.acked)}</Ltr>, p: <Ltr>{String(o.fiscal.pending)}</Ltr>, r: <Ltr>{String(o.fiscal.rejected)}</Ltr> }} />
        </Kv>
      )}
    </Card>
  );
}

function Splits({ money_ }: { money_: NonNullable<OwnerHomeView['money']> }) {
  const taken = money_.by_mode.reduce((a, m) => a + Math.max(0, m.net_minor), 0);
  const cash = money_.by_mode.find((m) => m.mode_name.toLowerCase() === 'cash');
  const ot = money_.order_type;
  const otTotal = ot.dine_in.sales_minor + ot.takeaway.sales_minor + ot.parking.sales_minor + (ot.delivery?.sales_minor ?? 0);
  const types = [
    { key: 'dine_in', label: dt('shell.tab.dine_in'), v: ot.dine_in.sales_minor },
    { key: 'takeaway', label: dt('shell.tab.takeaway'), v: ot.takeaway.sales_minor },
    { key: 'parking', label: dt('shell.tab.parking'), v: ot.parking.sales_minor },
    { key: 'delivery', label: t('order.delivery'), v: ot.delivery?.sales_minor ?? 0 }, // ⚠️ 12 v1.6 (owner 2026-12-21, D-2)
  ].filter((x) => x.v !== 0); // Q07-73: a type with Rs 0 over what is shown is hidden
  return (
    <>
      <Card name="by-mode" title={dt('today.by_how')}>
        {cash !== undefined && <p className="ov-card__p">{fill(t('owner_view.pay_take'), { p: String(pct(cash.net_minor, taken)) })}</p>}
        <ul className="ov-split">
          {money_.by_mode.filter((m) => m.net_minor !== 0).map((m) => (
            <li key={m.mode_name}>
              <span className="ov-split__l">
                <Ltr>{m.mode_name}</Ltr> · <Ltr>{`${pct(m.net_minor, taken)}%`}</Ltr>
              </span>
              <Rs minor={m.net_minor} />
              <Bar share={taken === 0 ? 0 : m.net_minor / taken} />
            </li>
          ))}
        </ul>
      </Card>
      <Card name="order-type" title={t('owner_view.order_type')}>
        {ot.dine_in.sales_minor > 0 && <p className="ov-card__p">{fill(t('owner_view.order_type_take'), { p: String(pct(ot.dine_in.sales_minor, otTotal)) })}</p>}
        <ul className="ov-split">
          {types.map((x) => (
            <li key={x.key} data-type={x.key}>
              <span className="ov-split__l">
                {x.label} · <Ltr>{`${pct(x.v, otTotal)}%`}</Ltr>
              </span>
              <Rs minor={x.v} />
              <Bar share={otTotal === 0 ? 0 : x.v / otTotal} tone="accent" />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function YesterdayCard({ view, onOpen }: { view: OwnerHomeView; onOpen: (id: string) => void }) {
  const y = view.yesterday!;
  const wd = weekdayName(y.weekday); // Q07-50: the previous date's own weekday (same convention as baseline.weekday)
  const d = y.sales_minor === null ? null : delta(y.sales_minor, y.usual_minor);
  const reports = y.sessions.filter((s) => s.z_no !== null).map((s) => zNo(s.z_no!)).reverse().join(' + ');
  return (
    <section className="ov-card ov-card--yday" data-card="yesterday">
      <header className="ov-card__h">
        <h2>
          {fill(t('owner_view.yday.title'), { d: `${dateLabel(y.business_date)}${reports === '' ? '' : ` · ${reports}`}` })}
        </h2>
      </header>
      <p className="ov-yday__v">{y.sales_minor === null ? <Missing reason={t('owner_view.missing_old')} /> : <Rs minor={y.sales_minor} />}</p>
      <p className="ov-yday__cmp">
        {y.sales_minor === null ? null : y.baseline.n < 2 || y.usual_minor === null ? (
          t('owner_view.no_history')
        ) : d === null ? (
          // Q07-41: a usual of Rs 0 is a usual
          <>
            {fill(t('owner_view.vs_day'), { wd })} · <Rs minor={y.usual_minor} />
          </>
        ) : (
          <>
            <DeltaChip d={d}>{d.dir === 'same' ? undefined : fill(t(d.dir === 'up' ? 'owner_view.delta.up' : 'owner_view.delta.down'), { p: String(d.p) })}</DeltaChip>{' '}
            {fill(t('owner_view.vs_day'), { wd })}
          </>
        )}
      </p>
      {y.baseline.n >= 2 && y.usual_minor !== null && (
        // Q07-20: the usual and the dates it used (A7)
        <p className="ov-card__p" data-yday-usual>
          <Rs minor={y.usual_minor} /> · <Ltr>{fill(t('owner_view.usual_dates'), { dates: usualDates(y.baseline.dates) })}</Ltr>
        </p>
      )}
      <div className="ov-yday__kv">
        <Kv label={dt('today.bills')}>{y.bills === null ? '—' : <Ltr>{String(y.bills)}</Ltr>}</Kv>
        <Kv label={t('owner_view.kpi.leakage')}>{y.leak_minor === null ? '—' : <Rs minor={y.leak_minor} />}</Kv>
        <Kv label={t('owner_view.eye.title')}>
          <Ltr>{String(y.rules_n)}</Ltr>
        </Kv>
      </div>
      <button type="button" className="pos-btn pos-btn--primary ov-yday__open" onClick={() => onOpen(y.sessions[0]!.business_day_id)}>
        {t('owner_view.yday.open')}
      </button>
      <p className="ov-card__p">{t('owner_view.yday.why')}</p>
    </section>
  );
}

