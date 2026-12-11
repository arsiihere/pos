import { readyToServe } from './DeskStrip';
import { useEffect, useRef, useState } from 'react';
import { matchStaffRoute } from '../staff/shell/routes';
import { glowOnArrival } from './deeplink-tap';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from './labels';
import { isSilent } from './sounds';
import type { AlertRow } from './store';
import { Ico, OpenCard, Ring, RowCard, initial, isRequest, tableOf } from './ui';
import { dayText, hubMidnight, isoDay } from '../audit/days';

/**
 * ⚠️ 05 v1.0.83 QA21-F2b: the inbox's day header follows the business day, never the calendar day.
 * ⚠️ 05 v1.0.86 QA23-4: a closed business day (no day open since) is labelled as such — "Business day · Sat 12 Dec ·
 * closed" — even on its own calendar date; never "Today".
 */
export function todayHeader(businessDate: string | null, nowMs: number, utcOffsetMs: number, closed = false): string {
  if (businessDate === null || (!closed && businessDate === isoDay(nowMs, utcOffsetMs))) return t('alerts.today');
  const [y, m, d] = businessDate.split('-').map(Number) as [number, number, number];
  return fill(t(closed ? 'alerts.today_business_closed' : 'alerts.today_business'), { date: dayText(hubMidnight(y, m - 1, d, utcOffsetMs), utcOffsetMs) });
}

// 01d §8.1, §6.7 (S01, frames Inbox, InboxLead, InboxEmpty, InboxLoading, InboxOffline): two list cards, Open
// (big cards: open requests and action alerts) and Today (rows, newest first). A lead sees one "For <name>"
// group per person (DQ5), the first open; requests never go in a group. Offline: the last list stays with the
// B03 line, and details still open.

export interface InboxSections {
  open: AlertRow[];
  today: AlertRow[];
  groups: Array<{ name: string; rows: AlertRow[] }>;
}

/** ⚠️ 05 v1.0.62 QA9-15: the alert kinds that state a present condition, not an event */
const STATE_KINDS: ReadonlySet<string> = new Set(['no_approver', 'slip_warning']);

const newestFirst = (a: AlertRow, b: AlertRow) => b.raised_at - a.raised_at || (a.alert_id < b.alert_id ? 1 : -1);

/** §6.7 order: open action alerts first, then newest first. Open requests sit with them in the Open card. */
/** ⚠️ 01d v1.3.31 (QA19-6, the QA18-1 hold): for INBOX_HOLD_MS after a tap on the Inbox its open list keeps the
 *  order it had at the tap: a notice that arrives meanwhile goes after the held cards (never in at the top), so Answer
 *  hits the card the finger aimed at; then the list takes its own order again. */
export const INBOX_HOLD_MS = 1_000;

export function heldOrder<T extends { alert_id: string }>(rows: readonly T[], held: readonly string[] | null): T[] {
  if (held === null) return [...rows];
  const byId = new Map(rows.map((r) => [r.alert_id, r]));
  const kept = new Set(held);
  return [...held.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])), ...rows.filter((r) => !kept.has(r.alert_id))];
}

function useInboxHold() {
  const last = useRef<string[]>([]);
  const hold = useRef<{ until: number; keys: string[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setTick] = useState(0);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const startHold = () => {
    hold.current = { until: performance.now() + INBOX_HOLD_MS, keys: last.current };
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      hold.current = null;
      setTick((n) => n + 1);
    }, INBOX_HOLD_MS);
  };
  const holdOrder = <T extends { alert_id: string }>(rows: readonly T[]): T[] => {
    const h = hold.current;
    const out = heldOrder(rows, h !== null && performance.now() < h.until ? h.keys : null);
    last.current = out.map((r) => r.alert_id);
    return out;
  };
  return { holdOrder, startHold };
}

/**
 * ⚠️ 05 v1.0.86 QA23-13: THE rule — a request a cash desk person can neither answer nor withdraw: one that reached them
 * only as a holder told of it (`set: 'informed'`, 01d's holders_informed step: "T1 · Comp from Bilal") and was not raised
 * on this device. The list and the badge both read it (through `inboxSections`).
 */
export function notMineToAct(r: Pick<AlertRow, 'set' | 'raised_device_id'>, deviceId: string | null | undefined): boolean {
  return r.set === 'informed' && (deviceId == null || r.raised_device_id !== deviceId);
}

export function inboxSections(all: readonly AlertRow[], toPay?: ReadonlySet<string> | null, deviceId?: string | null): InboxSections {
  // ⚠️ 05 v1.0.61 QA8-13 (R8-13): on a cash desk device the Ready cards follow the desk's one rule (`toPay` given);
  // a tablet / phone (undefined) lists every one, as before
  // ⚠️ 05 v1.0.86 QA23-13: and a cash desk device lists no request it can't act on (`notMineToAct`)
  const rows = toPay === undefined ? all : all.filter((r) => readyToServe(r, toPay) && !notMineToAct(r, deviceId));
  const open: AlertRow[] = [];
  const today: AlertRow[] = [];
  const groups = new Map<string, AlertRow[]>();
  // ⚠️ 05 v1.0.50 QD-13 (R3-32): "No one can approve requests right now" is one state, not a list — only the newest
  // no_approver row is shown (QA saw it 7×)
  const lastNoApprover = rows.filter((r) => r.kind === 'no_approver').sort(newestFirst)[0];
  for (const r of rows) {
    if (r.kind === 'no_approver' && r !== lastNoApprover) continue;
    // ⚠️ 05 v1.0.62 QA9-15 (R9-15): "No one can approve" and "Running late" say how things ARE — once closed they are
    // not history ("stale" in QA9); they are listed only while open
    if (STATE_KINDS.has(r.kind) && r.state !== 'open') continue;
    const big = r.state === 'open' && !isSilent(r) && (r.family === 'action' || r.family === 'urgent');
    if (big) open.push(r);
    else if (r.for_staff_name !== null && !isRequest(r)) {
      const list = groups.get(r.for_staff_name) ?? [];
      list.push(r);
      groups.set(r.for_staff_name, list);
    } else today.push(r);
  }
  open.sort((a, b) => (a.family === 'action' ? 0 : 1) - (b.family === 'action' ? 0 : 1) || newestFirst(a, b));
  today.sort(newestFirst);
  return { open, today, groups: [...groups].map(([name, list]) => ({ name, rows: list.sort(newestFirst) })) };
}

/** ⚠️ 05 v1.0.70 QA12-12: the inbox badge — the unseen open rows the inbox LISTS (one "No one can approve", the desk's
 *  Ready rule), never every row the store holds (QA: a badge of 7 over 1 item) */
export function inboxUnseen(all: readonly AlertRow[], toPay?: ReadonlySet<string> | null, deviceId?: string | null): number {
  const s = inboxSections(all, toPay, deviceId);
  return [...s.open, ...s.today, ...s.groups.flatMap((g) => g.rows)].filter((r) => r.state === 'open' && !r.seen_by_me).length;
}

function SkeletonRows() {
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <div className="ar" aria-hidden="true" key={i}>
          <span className="sk sk--ic" />
          <span className="col col--8">
            <span className="sk sk--l1" />
            <span className="sk sk--l2" />
          </span>
          <span className="sk sk--t" />
        </div>
      ))}
    </>
  );
}

function ForGroup({ name, rows, first, utcOffsetMs, onOpen }: { name: string; rows: AlertRow[]; first: boolean; utcOffsetMs: number; onOpen: (r: AlertRow) => void }) {
  const [open, setOpen] = useState(first);
  // "For Ali · 2 · no device": the name part bold, the rest small (frame InboxLead)
  const [label, ...rest] = fill(t('alerts.for_group'), { name, n: String(rows.length) }).split(' · ');
  return (
    <div className="forg">
      <button type="button" className="forg__h" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="av av--sm">{initial(name)}</span>
        {label} <small>· {rest.join(' · ')}</small>
        <Ico name={open ? 'down' : 'chev'} />
      </button>
      {open && rows.map((r) => <RowCard key={r.alert_id} row={r} utcOffsetMs={utcOffsetMs} onOpen={() => onOpen(r)} />)}
    </div>
  );
}

export function Inbox({
  rows,
  loading,
  offlineAt,
  nowMs,
  utcOffsetMs,
  onOpen,
  hasMore = false,
  onMore,
  toPay,
  readOnly,
  businessDate = null,
  deviceId,
  businessDayClosed = false,
}: {
  rows: readonly AlertRow[];
  /**
   * ⚠️ 05 v1.0.83 QA21-F2b: the business day the hub's list holds ("2026-12-10"); the header reads "Today" while it is the
   * calendar date, else "Business day · Thu 10 Dec" (after midnight, between days). null = not known: "Today"
   */
  businessDate?: string | null;
  /** ⚠️ 05 v1.0.86 QA23-4: that business day is closed (no day open since): the header says so */
  businessDayClosed?: boolean;
  loading: boolean;
  /** B03: when the hub socket went down (the list is from then), or null while up */
  offlineAt: number | null;
  nowMs: number;
  utcOffsetMs: number;
  onOpen: (row: AlertRow) => void;
  hasMore?: boolean;
  onMore?: () => void;
  /** ⚠️ 05 v1.0.61 QA8-13: the desk's to-pay bills on a cash desk device (null = not read yet); undefined elsewhere */
  toPay?: ReadonlySet<string> | null;
  /** ⚠️ 05 v1.0.65 QA10-15 (R10-15): the requests this person may NOT answer (requests-to-answer `can_answer: false`,
   *  e.g. her own) are drawn read-only, never with "Answer". ⚠️ 05 v1.0.72 QA14-17: only those the hub said so — a
   *  request the read has not covered (yet) is never "Read only". Absent: as before */
  readOnly?: ReadonlySet<string>;
  /** ⚠️ 05 v1.0.86 QA23-13: this device (a request raised here stays listed: its person can withdraw it) */
  deviceId?: string | null;
}) {
  // 01d v1.3 §3.13.5, §3.13.7 (dl cp7): `#/inbox?focus=alert:<id>` comes only through the URL, with no tap behind it (a
  // 9b notification, kept through the sign-in, §3.13.4). It glows that card through the tap's own arrival helper
  // (integrator ruling (a): the one glow path; it drops `focus`), and opens nothing. No card here → nothing glows.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const { holdOrder, startHold } = useInboxHold();
  useEffect(() => {
    const ask = () => {
      const hash = window.location.hash.replace(/^#/, '');
      const route = matchStaffRoute(hash, 'tablet');
      if (route.name !== 'inbox' || route.focus?.kind !== 'alert') return;
      const id = route.focus.alert_id;
      const r = rowsRef.current.find((x) => x.alert_id === id);
      void glowOnArrival(hash, route.focus, fill(t('alerts.opened.inbox'), { name: r === undefined ? '' : (tableOf(r) ?? '') }).trim());
    };
    ask();
    window.addEventListener('hashchange', ask);
    return () => window.removeEventListener('hashchange', ask);
  }, []);
  const offline =
    offlineAt === null ? null : (
      <div className="body__full">
        <div className="msg c-danger" role="alert">
          <Ico name="wifioff" />
          <span>{fill(t('alerts.offline_since'), { time: timeText(offlineAt, utcOffsetMs) })}</span>
        </div>
      </div>
    );

  if (!loading && rows.length === 0) {
    return (
      <main className={`body${offline === null ? '' : ' body--msg'}`}>
        {offline}
        <section className="lcard">
          <div className="empty">
            <Ring size={96} pct={100} tone="ok">
              <Ico name="check" className="ico--36 ico--ok" />
            </Ring>
            <b>{t('alerts.empty')}</b>
            <span>{t('alerts.empty_sub')}</span>
          </div>
        </section>
      </main>
    );
  }

  const s = inboxSections(rows, toPay, deviceId);
  const openRows = holdOrder(s.open);
  const todayCount = s.today.length + s.groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <main className={`body body--two${offline === null ? '' : ' body--msg'}`} onPointerDownCapture={startHold}>
      {offline}
      <section className="lcard">
        <div className="lcard__h">
          <h2>{t('alerts.open')}</h2>
          {!loading && <span className="cnt num cnt--hot">{s.open.length}</span>}
          <div className="end" />
        </div>
        <div className="lcard__b">
          {loading ? <SkeletonRows /> : openRows.map((r) => <OpenCard key={r.alert_id} row={r} nowMs={nowMs} utcOffsetMs={utcOffsetMs} readOnly={readOnly !== undefined && isRequest(r) && readOnly.has(r.alert_id)} onOpen={() => onOpen(r)} />)}
        </div>
      </section>
      <section className="lcard">
        <div className="lcard__h">
          <h2 data-business-date={businessDate ?? undefined}>{todayHeader(businessDate, nowMs, utcOffsetMs, businessDayClosed)}</h2>
          {!loading && <span className="cnt num">{todayCount}</span>}
          <div className="end" />
        </div>
        <div className="lcard__b">
          {loading ? (
            <SkeletonRows />
          ) : (
            <>
              {s.today.map((r) => (
                <RowCard key={r.alert_id} row={r} utcOffsetMs={utcOffsetMs} onOpen={() => onOpen(r)} />
              ))}
              {s.groups.map((g, i) => (
                <ForGroup key={g.name} name={g.name} rows={g.rows} first={i === 0} utcOffsetMs={utcOffsetMs} onOpen={onOpen} />
              ))}
              {hasMore && (
                <button type="button" className="btn btn--quiet btn--block" onClick={onMore}>
                  {t('alerts.load_more')}
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
