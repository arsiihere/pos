import { seedName } from '../../../i18n/seed-names';
import { CARRY_OVER_REASONS } from '@pos/domain';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRiderApp } from '../../staff/orders/delivery/shared/rider-app';
import { t } from '../../../i18n';
import { blockedOf } from '../../billing/DayCloseScreen';
import { durationText } from '../../billing/money';
import { Chip, Ico, Money, Num, Rs, SteadyLabel, Tm, off } from '../parts';
import { DtText, dt, type DeskKey } from '../i18n';
import { clockText, majorOf, minorOf } from '../format';
import type { DayCheck, DiffReason, TodayView } from '../data/manager-types';
import type { BackupStatusView, ZPrintView } from '../../billing/contracts';
import { en, fill, type MessageKey } from '../../../i18n/en';
import { supportText } from '../../../app/support';
import { codeWords } from '../../audit/labels';
import { followDocument } from '../../print/follow';
import { checkRows, closableAt, refusalShown, type CheckRow, type DayRefusal } from './day-check';
import type { KitchenOrderRow } from '../../billing/contracts';
import { closedDayLabel, DaySub, dayHeader, dayLabel, errText, LoadFailed, MgrRoot, followReport, reportLabel, loadFailed } from './parts';
import { useLiveReload, type ReportProps } from './TodaySoFar';
import { idName } from '../Rail';
import { NoteField, noteNeeded, noteReady } from '../reason-note';
import { itemText, type QtyLine } from '../../../i18n/line-qty';
import type { ToVerifyRow } from '../data/types';
import { listOrder, shownToVerify, type AnsweredHere } from '../data/to-verify-shown';
import { useVerifyAnswer, verifyBill, VerifyButtons, VerifyState } from './verify-answer';
import { inventoryHref, REMIND_MS, ReminderCard, type InventoryReminder } from '../../inventory/reminder';

// 05 v1.0.43 DU-24 (frames DayCloseChecklist, DayCloseReady, DayCloseDone, DayCloseUrdu; gen/frames_mgr.py
// `checklist`, `day_close*`; CHANGES D-14, D-22, D-25): every day-close blocker at once (GAPS G-5 check, read-only)
// with its fix in place — Close this shift (own → My shift, another's → that shift, R5 exits), Answer (Requests),
// Carry to tomorrow (CarryOverOrders), the card machine's settlement total typed per machine (05 v1.0.41 DB-5 /
// DB-28: a blocker; Enter records it) — wallet payments to verify and PRA as warnings (never blockers, DB-4).
// "Close the day · {n} to fix" stays off while a row is red; all green → the End of day zone: type CLOSE, then
// CloseBusinessDay. A guard the check did not show (the hub answers 409 DAY_CLOSE_BLOCKED in its guard order — no 05
// read lists open shifts, void requests or the hub's own unbilled orders, G-5) turns its row red with the hub's list
// (billing/DayCloseScreen `blockedOf`); `card_settlement_missing` (DB-28) reads the machines again. A card difference
// needs its reason before Enter records it (DB-28, `note`). After the close: the day's report number (R-85, newest
// z_no), Closed days and Print again.

export interface DayCloseExits {
  closeShift: boolean;
  ownShift: boolean;
  bill: boolean;
  requests: boolean;
  reports: boolean;
}

export interface DayCloseProps extends ReportProps {
  /** the signed-in person: their own open shift opens as My shift */
  meName: string | null;
  exits: DayCloseExits;
  /** ⚠️ 05 v1.0.50 QD-8 (R3-25): the day closed here (the header leaves "Day 30 Nov · open") */
  onClosed?: (business_date: string) => void;
  /** ⚠️ 05 v1.0.95 QA28-4b: the branch's `day_min_gap_hours` (the applied config), for when "opened too recently" lifts; absent = unknown */
  minGapHours?: number | null;
  /** ⚠️ 08 v1.4.7 E4-9 (QA P4-04): the shell's day state; closed under an open checklist = closed on another device */
  dayOpen?: 'open' | 'closed' | 'unknown';
  /** ⚠️ 08 v1.4.7 E4-6 – E4-8: the inventory reminder; absent = none */
  inventory?: InventoryReminder;
  /** 17 v0.4 C-25, C-26: the card of the closed day, and the row of the closing forms */
  forms?: { card: ReactNode; row: ReactNode };
}

const REASON_KEY: Record<DiffReason, DeskKey> = {
  change: 'shift.r.change',
  petty: 'shift.r.petty',
  card_as_cash: 'shift.r.card_as_cash',
  unknown: 'shift.r.unknown',
  count_again: 'shift.r.count_again',
};
/** the hub's delivery bill identifier, "DELIVERY D12" (05 v1.0.99 BL-6), also with an earlier day's date */
const DELIVERY_IDENT = /^DELIVERY D\d+/;
const CARRY_TEXT = (r: (typeof CARRY_OVER_REASONS)[number]) =>
  r === 'table_still_seated' ? dt('close.carry_r') : r === 'customer_will_pay_later' ? t('billing.dayclose.reason.customer_will_pay_later') : t('billing.dayclose.reason.other');

/** what a 409 DAY_CLOSE_BLOCKED adds to the check (the hub's own list wins for that guard) */
type Hub = Partial<Pick<DayCheck, 'voids' | 'shifts' | 'diffs' | 'unbilled'>>;

/** ⚠️ 05 v1.0.94 D7G-1: a held / kitchen list line — "4 × Naan", a weighed line "1.25 kg Fried Fish" (`itemText`) */
type DayLine = { name: string; units: number; sale_unit?: string | null; quantity?: number | null };
/** QA P9-50 (Urdu round): a dish broke over two lines in an Urdu list and its count then stood at the next dish: a short
 *  dish keeps its spaces unbreakable in Urdu, a long one may still wrap on a phone */
const whole = (text: string): string => (text.startsWith('\u2068') && text.length <= 34 ? text.replaceAll(' ', '\u00a0') : text);
const lineText = (l: DayLine): string => whole(itemText(l.name, { units: l.units, sale_unit: (l.sale_unit ?? null) as QtyLine['sale_unit'], quantity: l.quantity ?? null }));

/**
 * ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): the hub's `held_items` refusal (Carry or Close) as one line naming each held
 * round — "Not sent yet: T8 · 4 × Naan. Send now or Remove from bill on the Cash desk first."; null = another refusal
 */
export function heldRefusal(details: Record<string, unknown>): string | null {
  if (details['reason'] !== 'held_items' || !Array.isArray(details['orders'])) return null;
  return heldText(details['orders'] as Array<{ identifier?: string; lines?: DayLine[] }>);
}
/** ⚠️ 05 v1.0.74 QA16-17: the same line from the X's held list (the checklist, up front) */
export function heldText(orders: ReadonlyArray<{ identifier?: string; lines?: ReadonlyArray<DayLine> }>): string {
  const list = orders.map((o) => [o.identifier ?? '', ...(o.lines ?? []).map(lineText)].filter((x) => x !== '').join(' · ')).join('; ');
  return fill(t('held.dayclose'), { list });
}
const ICON = { ok: 'check', bad: 'x', warn: 'clock' } as const;
/** ⚠️ 05 v1.0.76 QA17-19: "2 × Mutton Karahi Full, 1 × Naan" */
/** ⚠️ 05 v1.0.76 QA17-19: the "Kitchen still working" entries shown before "+N more" (a phone screen) */
const KITCHEN_SHOWN = 8;
const kitchenLines = (o: KitchenOrderRow): string => o.lines.map(lineText).join(', ');

// 05 v1.0.97 B-2 (10 v0.20 row B-2, A19, A22a, §4.2): the done screen reads GET /backup/status and says whether the PC
// may be switched off. The backup starts after the close commits; the close never waits for it. "running" is read
// again every 2 s until it ends; a refusal (an api answer) ends the reads, a lost read is tried again.
const BACKUP_READ_MS = 2_000;
function useBackupStatus(data: DayCloseProps['data'], active: boolean): BackupStatusView | null {
  const [status, setStatus] = useState<BackupStatusView | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      const r = await data.backupStatus();
      if (!live) return;
      if (r.ok) {
        setStatus(r.data);
        if (r.data.state !== 'running') return;
      } else if (r.error.kind === 'api') return;
      timer = setTimeout(() => void read(), BACKUP_READ_MS);
    };
    void read();
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [data, active]);
  return status;
}
/** B-2's five texts (`due`: 10 v0.22 BR-23); the USB reason in words (`billing.dayclose.backup.r.<code>`, else the code as words) */
export function backupText(s: BackupStatusView): string {
  if (s.state === 'running') return t('billing.dayclose.backup.running');
  if (s.state === 'done') return t('billing.dayclose.backup.done');
  if (s.state === 'due') return t('billing.dayclose.backup.due');
  if (s.state === 'failed') return supportText('billing.dayclose.backup.failed');
  const code = s.reason ?? 'unknown';
  const key = `billing.dayclose.backup.r.${code}`;
  return fill(t('billing.dayclose.backup.local_only'), { reason: Object.hasOwn(en, key) ? t(key as MessageKey) : codeWords(code) });
}
const BACKUP_LOOK = { running: ['tk-banner tk-banner--warn', 'clock'], due: ['tk-banner tk-banner--warn', 'warn'], done: ['tk-banner', 'checkc'], local_only: ['tk-banner tk-banner--warn', 'warn'], failed: ['tk-banner tk-banner--danger', 'warn'] } as const;

export function DayClose(p: DayCloseProps) {
  const app = useRiderApp();
  const { data } = p;
  const [read, setRead] = useState<DayCheck | null>(null);
  const [hub, setHub] = useState<Hub>({});
  const [today, setToday] = useState<TodayView | null>(null);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<DayRefusal | null>(null);
  const [carry, setCarry] = useState(false);
  // ⚠️ 05 v1.0.76 QA17-19: the paid-not-fired orders the manager carried (after the confirm), the confirm open, the tick
  const [kCarried, setKCarried] = useState<ReadonlySet<string>>(new Set());
  const [kAsk, setKAsk] = useState(false);
  const [kTicked, setKTicked] = useState(false);
  const [done, setDone] = useState<{ date: string; z: number | null; print?: ZPrintView | null } | null>(null);
  // ⚠️ 05 v1.0.70 QA12-2 (R11-2 / R10-2): the day report's line follows its print job (THE document follow) — "is
  // printing" until the printer's ack ("printed on X") or a failed send ("Not printed · X"), never left standing
  const doneDate = done?.date ?? null;
  const zPending = done !== null && done.z !== null && (done.print === undefined || done.print === null || done.print.state !== 'printed');
  useEffect(() => {
    if (!zPending || doneDate === null) return;
    return followDocument<ZPrintView | null>({
      job_id: null,
      read: async () => {
        const z = await data.zOf(doneDate);
        return z.ok && z.data !== null && z.data.print !== undefined ? z.data.print : null;
      },
      fromFrame: () => null,
      rank: (s) => (s === null || s.state === 'waiting' || s.state === 'printing' ? 0 : s.state === 'printed' ? 2 : 1),
      on: (print) => setDone((d) => (d !== null && d.date === doneDate ? { ...d, print } : d)),
    });
  }, [zPending, doneDate, data]);

  // ⚠️ 05 v1.0.95 QA28-4a (QA27 #53): the wallet payments still to verify, each with its Matched / Not received here
  const [ver, setVer] = useState<ToVerifyRow[] | null>(null);
  const [verAnswered, setVerAnswered] = useState<ReadonlyMap<string, AnsweredHere>>(new Map());
  // ⚠️ 05 v1.0.95 QA28-4b (QA27 #56): which read the refusal message answered (a newer read decides again)
  const reads = useRef(0);
  const load = useCallback(async () => {
    const [c, x, v] = await Promise.all([data.dayCheck(), data.today(), data.toVerify('unverified')]);
    setFailed(loadFailed(c)); // ⚠️ 05 v1.0.68 QA11-8: between days is no failure
    if (c.ok) {
      reads.current += 1;
      setRead(c.data);
      setAsOf(p.now());
    }
    if (x.ok) setToday(x.data);
    if (v.ok) setVer(v.data);
  }, [data, p.now]);
  useEffect(() => void load(), [load]);
  // ⚠️ 05 v1.0.50 QD-7 (F39, R3-14): the page is live — a shift closed or opened elsewhere, a payment: read again, and
  // the hub's earlier 409 lists that have a read of their own (open shifts, differences) give way to the fresh read
  // (QA: "2 still open" after both closed). Void requests and the hub's unbilled list have no read.
  const reload = useCallback(async () => {
    await load();
    setHub((h) => ({ ...(h.voids === undefined ? {} : { voids: h.voids }), ...(h.unbilled === undefined ? {} : { unbilled: h.unbilled }) }));
  }, [load]);
  useLiveReload(p.live, reload);
  // ⚠️ 08 v1.4.7 E4-7: a count sends no live message, so the inventory row reads again by itself: on focus, every 60 s
  // while it is amber, and beside the close. It is no read of the checklist (`reads`): a refusal of the close stays.
  const readCount = useCallback(async () => {
    const r = await data.inventoryCount();
    if (r.ok) setRead((c) => (c === null ? c : { ...c, inventory: r.data }));
  }, [data]);
  useEffect(() => {
    const seen = () => document.visibilityState === 'visible' && void readCount();
    window.addEventListener('focus', seen);
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.removeEventListener('focus', seen);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [readCount]);
  // ⚠️ 05 v1.0.95 QA28-4a (QA27 #53): the wallet row ticks its payments here, the To verify way (verify-answer.tsx);
  // a row answered here keeps its place with its result (QA25-5's rule), the checklist reads again
  const verify = useVerifyAnswer(p, { after: load, rows: ver, onAnswered: (row, outcome) => setVerAnswered((m) => new Map(m).set(row.payment_id, { row, outcome })) });
  const verRows = ver === null ? null : shownToVerify(ver, verAnswered, listOrder);

  // ⚠️ 08 v1.4.7 E4-9 (QA P4-04; 05 v1.0.83 QA21-F2a): the day closed on another device while its checklist stands here →
  // the read-only page of the closed day, with the inventory card. A close from here waits for its own answer.
  const closedElsewhere = p.dayOpen === 'closed' && read !== null && done === null && !busy;
  useEffect(() => {
    if (closedElsewhere) void load(); // a lost read: again on reconnect (useLiveReload)
  }, [closedElsewhere, load]);

  const check: DayCheck | null = read === null ? null : { ...read, ...hub };
  const rows = check === null ? [] : checkRows(check, { carried: kCarried, ticked: kTicked });
  const countLeft = done === null && !closedElsewhere && rows.some((r) => r.id === 'inventory' && r.state === 'warn');
  useEffect(() => {
    if (!countLeft) return;
    const id = setInterval(() => void readCount(), REMIND_MS);
    return () => clearInterval(id);
  }, [countLeft, readCount]);
  const mayCount = p.inventory !== undefined && p.inventory.device && p.inventory.sees && p.inventory.mayCount;
  // ⚠️ 05 v1.0.65 QA10-8 (R10-8): every red row blocks — the Close button never looks ready before the hub says no
  // ⚠️ 05 v1.0.76 QA17-19: and the kitchen warning until it is ticked
  const bad = rows.filter((r) => r.state === 'bad' || r.mustTick === true).length;
  // ⚠️ 05 v1.0.84 QA22-8: a same-date Day 3 is "Close the day · 12 Dec · DR-0003" (the previous DR + 1, as Today so far)
  const d = today === null ? '' : dayHeader(today.business_date, today.prev_day);

  // ⚠️ 05 v1.0.95 QA28-4b (QA27 #56): the message shown is `refusalShown` of the refusal (one rule); a time-lifted
  // refusal re-renders at its time
  const [, tick] = useState(0);
  const until = refusal?.kind === 'recent' ? refusal.until : null;
  useEffect(() => {
    if (until === null) return;
    const id = setTimeout(() => tick((n) => n + 1), Math.max(0, until - p.now()) + 50);
    return () => clearTimeout(id);
  }, [until, p]);
  const msg = refusalShown(refusal, { read: reads.current, now: p.now(), held: (read?.held ?? []).length > 0 });

  const closeDay = async () => {
    if (busy || !p.online || typed !== 'CLOSE' || bad > 0) return;
    setBusy(true);
    setRefusal(null);
    void readCount(); // E4-7: beside the close, which never waits for it
    const r = await data.closeDay();
    if (!r.ok) {
      setBusy(false);
      setTyped('');
      if (r.error.kind === 'api' && r.error.code === 'DAY_CLOSE_BLOCKED') {
        const b = blockedOf(r.error.details);
        if (b.reason === 'void_pending' || b.reason === 'requests_open') setHub((h) => ({ ...h, voids: { count: b.count, rows: b.rows } }));
        else if (b.reason === 'shift_open') setHub((h) => ({ ...h, shifts: b.rows.map((s) => ({ shift_id: s.shift_id, staff_name: s.staff_name, opened_at: s.at, is_drawer: s.is_drawer })) }));
        else if (b.reason === 'variance_pending') setHub((h) => ({ ...h, diffs: b.rows.map((s) => ({ shift_id: s.shift_id, staff_name: s.staff_name, amount_minor: 0, reason: null })) }));
        else if (b.reason === 'unbilled_orders') setHub((h) => ({ ...h, unbilled: b.rows.map((o) => ({ order_ids: o.order_ids, identifier: o.identifier, due_minor: o.total_minor, open_minutes: o.open_minutes, confirmed: true })) }));
        // DB-28: a machine's total is missing after all — read the machines again (their rows turn red)
        else if (r.error.details['reason'] === 'card_settlement_missing') await load();
        else {
          const held = heldRefusal(r.error.details);
          setRefusal(held === null ? { kind: 'other', text: t('billing.dayclose.blocked_generic'), read: reads.current } : { kind: 'held', text: held, read: reads.current });
        }
      } else setRefusal({ kind: 'other', text: errText(r.error), read: reads.current });
      return;
    }
    if (!r.data.changed || r.data.business_date === null) {
      setBusy(false);
      setRefusal(
        r.data.reason === 'opened_recently'
          ? { kind: 'recent', text: t('billing.dayclose.opened_recently'), read: reads.current, until: closableAt(r.data.opened_at, p.minGapHours) }
          : { kind: 'other', text: t('billing.dayclose.not_open'), read: reads.current },
      );
      return;
    }
    const date = r.data.business_date;
    // ⚠️ 05 v1.0.54 R5-53: the done screen always names the number ("Day report DR-0001 is printing"); the day report
    // is written by the close's own transaction, so a read that comes back empty is asked once more
    let z = await data.zOf(date);
    if (z.ok && z.data === null) z = await data.zOf(date);
    setBusy(false);
    setDone({ date, z: z.ok && z.data !== null ? z.data.z_no : null, print: z.ok && z.data !== null ? (z.data.print ?? null) : null });
    p.onClosed?.(date);
  };

  const backup = useBackupStatus(data, done !== null);
  if (done !== null)
    return (
      <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
        <main className="dk-page dk-u3-center">
          <div className="tk-empty dk-u3-w720">
            <div className="tk-empty__ic dk-u3-icok">
              <Ico n="checkc" />
            </div>
            <b>
              <DtText k="close.done_t" v={{ d: <Tm>{dayLabel(done.date)}</Tm> }} />
              {/* ⚠️ 05 v1.0.70 QA12-16: two days on one date are told apart by their DR number */}
              {done.z !== null && (
                <>
                  {' · '}
                  <span className="mono" dir="ltr">
                    {reportLabel(done.z)}
                  </span>
                </>
              )}
            </b>
            <p className="dk-u3-w620">
              {done.print?.state === 'printed' || done.print?.state === 'failed' ? (
                <span data-z-print={done.print.state}>
                  {fill(t(done.print.state === 'printed' ? 'billing.dayclose.report_printed' : 'billing.dayclose.report_not_printed'), { n: done.z === null ? '—' : reportLabel(done.z), printer: done.print.printer_name ?? '' })}
                </span>
              ) : (
                <DtText k="close.done_p" v={{ n: <span className="mono" dir="ltr">{done.z === null ? '—' : reportLabel(done.z)}</span> }} />
              )}
            </p>
            {p.forms?.card}
            {backup !== null && (
              <div className={`${BACKUP_LOOK[backup.state][0]} dk-u3-w620`} data-backup={backup.state} role={backup.state === 'failed' ? 'alert' : 'status'}>
                <Ico n={BACKUP_LOOK[backup.state][1]} />
                <span>{backupText(backup)}</span>
              </div>
            )}
            {p.inventory !== undefined && <ReminderCard reminder={p.inventory} />}
            {p.exits.reports && (
              <div className="row">
                <button type="button" className="tk-btn tk-btn--lg" onClick={() => p.onNavigate('/days')}>
                  <Ico n="eye" />
                  {dt('days.title')}
                </button>
                <button type="button" className="tk-btn tk-btn--lg" {...off(!p.online)} onClick={() => void (p.online ? data.printDay(done.date).then((r) => followReport(r, p.toast, p.jobs)) : undefined)}>
                  <Ico n="print" />
                  {dt('done.reprint')}
                </button>
              </div>
            )}
          </div>
        </main>
      </MgrRoot>
    );

  // ⚠️ 05 v1.0.83 QA21-F2a: between a close and the next Start day the screen shows the last closed day, read-only
  // ("Closed · 10 Dec · DR-0001 · nothing can change"), with Closed days and Print again — never an empty checklist
  const lastClosed = (read === null || closedElsewhere) && !failed ? (today?.closed ?? null) : null;
  if (lastClosed !== null)
    return (
      <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
        <main className="dk-page dk-u3-center">
          <div className="tk-empty dk-u3-w720" data-day-closed-view="">
            <div className="tk-empty__ic dk-u3-icok">
              <Ico n="lock" />
            </div>
            <b>
              {/* ⚠️ 05 v1.0.84 QA22-8: two business days on the date → its DR number too */}
              {dt('close.title')} · <Tm>{closedDayLabel(lastClosed)}</Tm>
            </b>
            <DaySub v={today!} />
            {p.forms?.card}
            {p.inventory !== undefined && <ReminderCard reminder={p.inventory} />}
            {p.exits.reports && (
              <div className="row">
                <button type="button" className="tk-btn tk-btn--lg" onClick={() => p.onNavigate('/days')}>
                  <Ico n="eye" />
                  {dt('days.title')}
                </button>
                <button type="button" className="tk-btn tk-btn--lg" {...off(!p.online)} onClick={() => void (p.online ? data.printDay(lastClosed.business_date).then((r) => followReport(r, p.toast, p.jobs)) : undefined)}>
                  <Ico n="print" />
                  {dt('done.reprint')}
                </button>
              </div>
            )}
          </div>
        </main>
      </MgrRoot>
    );

  const tm = (ms: number) => <Tm>{clockText(ms, p.utcOffsetMs)}</Tm>;
  const sub = (r: CheckRow): ReactNode => {
    // ⚠️ 05 v1.0.50 S1 (R3-10): the card totals stay on screen once typed (green when they match), so a total can be fixed
    // ⚠️ 05 v1.0.62 QA9-11 (R9-11): the wallet row names the money carried from an earlier day
    // ⚠️ 05 v1.0.65 QA10-6 (R10-6): and every wallet payment still to verify from an earlier day ("To verify · from <day>")
    // ⚠️ 05 v1.0.76 QA17-13: and today's ("To verify · today · JazzCash · Ali") — every unverified wallet is listed
    if (check !== null && r.id === 'verify' && ((check.carried ?? []).length > 0 || (check.verify_from ?? []).length > 0 || (check.verify_today ?? []).length > 0 || (verRows ?? []).length > 0))
      return (
        <div className="dk-sub" data-carried>
          <div className="dk-sub__inline">
            {/* ⚠️ 05 v1.0.95 QA28-4a: each payment to verify with its Matched / Not received, in the same words as before */}
            {verRows !== null &&
              verRows.map((v) => {
                const zNo = v.from_business_date === undefined ? undefined : (check.verify_from ?? []).find((c) => c.business_date === v.from_business_date)?.z_no;
                const text =
                  v.from_business_date === undefined
                    ? fill(t('billing.day_close.verify_today'), { mode: seedName(v.mode_name), name: v.taken_by_name ?? '—' })
                    : fill(t('billing.day_close.verify_from'), { day: zNo !== undefined && today?.business_date === v.from_business_date ? reportLabel(zNo) : dayLabel(v.from_business_date), mode: seedName(v.mode_name), name: v.taken_by_name ?? '—' });
                // ⚠️ 12r v0.12 SW-3: the row as before the rider app; a payment made at the door keeps its own
                if (!app && v.door === undefined)
                  return (
                    <span key={v.payment_id} className="dk-x-contents" data-verify-row={v.payment_id} {...(v.from_business_date === undefined ? { 'data-verify-today': '' } : { 'data-verify-from': '' })}>
                      {text}
                      <Money m={v.amount_minor} />
                      <VerifyButtons row={v} v={verify} online={p.online} />
                    </span>
                  );
                return (
                  <span key={v.payment_id} className="dk-x-verline" data-verify-row={v.payment_id} {...(v.from_business_date === undefined ? { 'data-verify-today': '' } : { 'data-verify-from': '' })}>
                    <span>{text}</span>
                    {/* 12r QA R-60: what To verify shows, beside the same buttons: the bill, the number, the rider; then the answer */}
                    <span className="dk-x-keep">
                      <b dir="ltr">{verifyBill(v)}</b>
                      <Money m={v.amount_minor} />
                    </span>
                    {v.reference !== null && (
                      <span className="mono" dir="ltr" data-verify-number="">
                        {v.reference}
                      </span>
                    )}
                    {v.door !== undefined && v.door.rider_name !== null && <span className="dk-x-keep">{fill(t('dpay.ver.rider'), { name: v.door.rider_name })}</span>}
                    {v.state !== 'unverified' && <VerifyState row={v} />}
                    <VerifyButtons row={v} v={verify} online={p.online} />
                  </span>
                );
              })}
            {verRows === null && (check.verify_from ?? []).map((c, i) => (
              <span key={`v${i}`} className="dk-x-contents" data-verify-from="">
                {/* ⚠️ 05 v1.0.68 QA11-8 (R11-8): the DR number when both days share a date ("from DR-0001"), else the day */}
                {fill(t('billing.day_close.verify_from'), { day: c.z_no !== undefined && today?.business_date === c.business_date ? reportLabel(c.z_no) : dayLabel(c.business_date), mode: seedName(c.mode_name), name: c.name })}
                <Money m={c.amount_minor} />
              </span>
            ))}
            {verRows === null && (check.verify_today ?? []).map((c, i) => (
              <span key={`t${i}`} className="dk-x-contents" data-verify-today="">
                {fill(t('billing.day_close.verify_today'), { mode: seedName(c.mode_name), name: c.name })}
                <Money m={c.amount_minor} />
              </span>
            ))}
            {(check.carried ?? []).map((c, i) => (
              <span key={i} className="dk-x-contents">
                {fill(t('billing.day_close.carried'), { mode: seedName(c.mode_name), name: c.name })}
                <Money m={c.amount_minor} />
              </span>
            ))}
          </div>
        </div>
      );
    // ⚠️ 05 v1.0.76 QA17-19: the kitchen rows list their orders (and the carry / the tick) while there is something to say
    if (check !== null && check.kitchen !== undefined && r.id === 'kitchen_unfired') {
      const left = check.kitchen.unfired_paid.filter((o) => !kCarried.has(o.order_id));
      return (
        <div className="dk-sub" data-kitchen-unfired>
          <div className="dk-sub__inline">
            {check.kitchen.unfired_paid.map((o) => (
              <span key={o.order_id} className="dk-x-together">
                <b dir="ltr">{idName(o.identifier)}</b> {kitchenLines(o)}
              </span>
            ))}
            {left.length > 0 && (
              <button type="button" className="tk-btn dk-u3-auto" data-kitchen-carry onClick={() => setKAsk(true)}>
                <Ico n="cal" />
                {t('billing.day_close.kitchen_carry')}
              </button>
            )}
          </div>
        </div>
      );
    }
    if (check !== null && check.kitchen !== undefined && r.id === 'kitchen' && r.n > 0) {
      const k = check.kitchen;
      const item = (o: KitchenOrderRow, what: string) => (
        <span key={`${what}-${o.order_id}`} className="dk-x-together" data-kitchen-item={what}>
          <b dir="ltr">{idName(o.identifier)}</b> {what} · {kitchenLines(o)}
        </span>
      );
      // a late order is listed once (its cooking food is the lateness); at most KITCHEN_SHOWN entries, then "+N more"
      const late = new Set(k.late.map((o) => o.order_id));
      const items = [
        ...k.late.map((o) => item(o, fill(t('billing.day_close.k.late'), { n: String(o.late_min ?? 0) }))),
        ...k.cooking.filter((o) => !late.has(o.order_id)).map((o) => item(o, t('billing.day_close.k.cooking'))),
        ...k.waiting.map((o) => item(o, t(o.order_type === 'dine_in' ? 'billing.day_close.k.waiting_dine' : 'billing.day_close.k.waiting_tk'))),
      ];
      return (
        <div className="dk-sub" data-kitchen-working>
          <div className="dk-sub__inline">
            {items.slice(0, KITCHEN_SHOWN)}
            {items.length > KITCHEN_SHOWN && (
              <span className="dk-x-contents" data-kitchen-more>
                <bdi>{fill(t('item.more_n'), { n: String(items.length - KITCHEN_SHOWN) })}</bdi>
              </span>
            )}
            <label className="dk-u3-auto" data-kitchen-tick>
              <input type="checkbox" checked={kTicked} onChange={(e) => setKTicked(e.currentTarget.checked)} /> {t('billing.day_close.kitchen_tick')}
            </label>
          </div>
        </div>
      );
    }
    if (check === null || (r.state !== 'bad' && !(r.id === 'unbilled' && r.state === 'warn') && r.id !== 'card')) return null;
    if (r.id === 'voids')
      return (
        p.exits.requests && (
          <div className="dk-sub">
            <div>
              {check.voids.rows.map((v) => `${idName(v.identifier)} · ${v.item}`).join(', ')}
              <button type="button" className="tk-btn dk-u3-fix" onClick={() => p.onNavigate('/requests')}>
                {dt('close.fix.open')}
              </button>
            </div>
          </div>
        )
      );
    if (r.id === 'shifts')
      return (
        <div className="dk-sub">
          {check.shifts.map((s, i) => {
            const mine = p.meName !== null && s.staff_name === p.meName;
            // ⚠️ 05 v1.0.47 QA-3 (F39): a shift from the X has no id — another person's opens once the hub names it
            const id = s.shift_id;
            return (
              <div key={id ?? `${s.staff_name}-${i}`}>
                {s.staff_name}
                {s.drawer_name != null && s.drawer_name !== '' && ` · ${s.drawer_name}`}
                {s.opened_at !== null && (
                  <>
                    {' · '}
                    <span>
                      <DtText k="shell.ctx.shift" v={{ t: tm(s.opened_at) }} />
                    </span>
                  </>
                )}
                {(mine ? p.exits.ownShift : p.exits.closeShift && id !== null) && (
                  <button type="button" className="tk-btn dk-u3-fix" onClick={() => p.onNavigate(mine || id === null ? '/shift' : `/shift?shift_id=${encodeURIComponent(id)}`)}>
                    {dt('close.fix.close_shift')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      );
    if (r.id === 'diffs')
      return (
        <div className="dk-sub">
          {check.diffs.map((s) => (
            <div key={s.shift_id}>
              {s.staff_name}
              {s.amount_minor !== 0 && (
                <>
                  {' · '}
                  {dt(s.amount_minor < 0 ? 'shift.short' : 'shift.over')} <Rs m={Math.abs(s.amount_minor)} />
                </>
              )}
              {s.reason !== null && ` · ${dt(REASON_KEY[s.reason])}`}
              {p.exits.requests && (
                <button type="button" className="tk-btn tk-btn--primary dk-u3-fix" onClick={() => p.onNavigate('/requests')}>
                  {dt('close.fix.answer')}
                </button>
              )}
            </div>
          ))}
        </div>
      );
    if (r.id === 'unbilled')
      return (
        <div className="dk-sub">
          <div className="dk-sub__inline">
            {check.unbilled.map((o) => (
              <span key={o.order_ids.join(',')} className="dk-x-keep" data-unpaid-order="">
                <b dir="ltr">{idName(o.identifier)}</b>
                <Money m={o.due_minor} />
                <span className="muted dk-u3-me18">
                  <Num>{durationText(o.open_minutes)}</Num>
                </span>
              </span>
            ))}
            {/* ⚠️ 05 v1.0.74 QA16-17 (MINOR): a held round is named up front — never only after Carry was tapped */}
            {(check.held ?? []).length > 0 && (
              <span className="dk-why dk-why--danger" role="alert" data-held-list>
                <Ico n="warn" />
                {heldText(check.held!)}
              </span>
            )}
            {/* ⚠️ 05 v1.0.52 QA4-25: the row is red from the start; Carry once the hub named the orders (their ids) */}
            {r.state === 'bad' && check.unbilled.some((o) => o.confirmed) && (
              <button type="button" className="tk-btn dk-u3-auto" {...off(!p.online)} onClick={() => p.online && setCarry(true)}>
                <Ico n="cal" />
                {dt('close.fix.carry')}
              </button>
            )}
          </div>
        </div>
      );
    // ⚠️ 05 v1.0.50 S1: every card METHOD is a row (typed or not); a typed one keeps its total and turns green when it
    // matches
    if (r.id === 'card')
      return check.card.map((c) => (
        <CardRow
          key={c.mode_id}
          id={c.mode_id}
          name={seedName(c.name)}
          pos={c.pos_total_minor}
          typed={c.typed_total_minor}
          // ⚠️ 12 v1.6 R3-28 note (owner ruling 2026-12-21 21:20): a method with card refunds today (or a refunds line
          // already typed) asks for the slip's two lines, Card sales and Card refunds, both positive, matched each
          split={
            c.pos_sales_minor !== undefined && c.pos_refunds_minor !== undefined && (c.pos_refunds_minor > 0 || (c.typed_refunds_minor ?? 0) > 0)
              ? { posSales: c.pos_sales_minor, posRefunds: c.pos_refunds_minor, typedSales: c.typed_sales_minor ?? null, typedRefunds: c.typed_refunds_minor ?? null }
              : null
          }
          changed={c.changed_since_typed === true}
          online={p.online}
          onSave={async (total, note, refunds) => {
            const res = await data.recordCardSettlement({ mode_id: c.mode_id, typed_total_minor: total, ...(refunds === undefined ? {} : { typed_refunds_minor: refunds }), ...(note === '' ? {} : { note }) });
            if (!res.ok) p.toast({ text: errText(res.error), tone: 'warn' });
            // ⚠️ 05 v1.0.72 QA14-28: the row answers when the hub does; the checklist is read again behind it
            void load();
            return res.ok;
          }}
        />
      ));
    return null;
  };

  const ready = bad === 0;
  const main = (
    <>
      <div className="dk-h">
        <div>
          <h1>
            {dt('close.title')} · <Tm>{d}</Tm>
          </h1>
          <p>{dt('close.sub')}</p>
        </div>
      </div>
      {failed && <LoadFailed onRetry={() => void load()} />}
      {rows.map((r) => (
        <CheckLine key={r.id} r={r} onCount={r.id === 'inventory' && r.state === 'warn' && mayCount ? () => p.onNavigate(inventoryHref('count', null)) : null}>
          {sub(r)}
        </CheckLine>
      ))}
      {p.forms?.row}
      {verify.dialog}
      {msg !== null && (
        <div className="tk-banner tk-banner--warn dk-x-r14" role="alert">
          <Ico n="warn" />
          <span>{msg}</span>
        </div>
      )}
      <span className="grow" />
      {check !== null &&
        (ready ? (
          <div className="dk-zone">
            <h2>
              <Ico n="lock" />
              {dt('mgr.zone')}
            </h2>
            <p>{dt('mgr.zone_p')}</p>
            <div className="dk-fld">
              <label htmlFor="dk-close-word">{dt('close.confirm')}</label>
              <div className="dk-in is-focus">
                <input id="dk-close-word" className="dk-u3-closeword" dir="ltr" autoComplete="off" maxLength={5} value={typed} onChange={(e) => setTyped(e.currentTarget.value.toUpperCase())} />
              </div>
            </div>
            <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger" {...off(typed !== 'CLOSE' || busy || !p.online)} onClick={() => void closeDay()}>
              <Ico n="lock" />
              <span>
                <DtText k="close.btn" v={{ d: <Tm>{d}</Tm> }} />
              </span>
            </button>
          </div>
        ) : (
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger" aria-disabled="true">
            <Ico n="lock" />
            {/* ⚠️ 05 v1.0.54 QA5-9 (R5-9): "N to fix" = every red row (⚠️ 05 v1.0.76 QA17-19: and the kitchen tick) */}
            <DtText k="close.btn_off" v={{ n: <Num>{bad}</Num> }} />
          </button>
        ))}
    </>
  );
  // ⚠️ 05 v1.0.91 QA26-7 (NIT): "Today so far" stays when the last row turns green (was `!ready && …`): the column never
  // leaves under a saved total, so the page keeps its width and the Save buttons stay put
  const side = check !== null && today !== null && (
    <div className="dk-side dk-u3-side480">
      <div className="dk-card">
        <h2>
          <Ico n="chart" />
          {dt('today.title')}
        </h2>
        <div className="dk-kv">
          {dt('today.net')}
          <Money m={today.net_minor} />
        </div>
        <div className="dk-kv">
          {dt('today.bills')}
          <Num>{today.bills}</Num>
        </div>
        <div className="dk-kv">
          {dt('shift.card')}
          <Money m={today.card_minor} />
        </div>
        <div className="dk-kv">
          {dt('today.open')}
          <Money m={check.unbilled.reduce((a, o) => a + o.due_minor, 0)} />
        </div>
      </div>
    </div>
  );
  return (
    <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
      <main className="dk-page">
        <div className="dk-main">{main}</div>
        {side}
      </main>
      {kAsk && check?.kitchen !== undefined && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-kitchen-carry-dlg>
          <h2>{t('billing.day_close.kitchen_carry_q')}</h2>
          <p>{fill(t('billing.day_close.kitchen_carry_p'), { list: check.kitchen.unfired_paid.filter((o) => !kCarried.has(o.order_id)).map((o) => `${idName(o.identifier)} · ${kitchenLines(o)}`).join('; ') })}</p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg" data-safe onClick={() => setKAsk(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--lg tk-btn--danger"
              data-kitchen-carry-yes
              onClick={() => {
                setKCarried(new Set([...kCarried, ...check.kitchen!.unfired_paid.map((o) => o.order_id)]));
                setKAsk(false);
              }}
            >
              {t('billing.day_close.kitchen_carry_yes')}
            </button>
          </div>
        </div>
      )}
      {carry && check !== null && (
        <CarryDialog
          n={check.unbilled.filter((o) => o.confirmed).length}
          tableless={check.unbilled.filter((o) => o.confirmed).every((o) => DELIVERY_IDENT.test(o.identifier))}
          online={p.online}
          onClose={() => setCarry(false)}
          onCarry={async (reason_code, note) => {
            // the hub's own list only: §6.2 rows name at most a bill's root order
            const order_ids = check.unbilled.filter((o) => o.confirmed).flatMap((o) => o.order_ids);
            const r = await data.carryOver({ order_ids, reason_code, ...(note === '' ? {} : { note }) });
            // ⚠️ 05 v1.0.72 QA14-12: a held round is never carried — the refusal lists it
            if (!r.ok) return (r.error.kind === 'api' ? heldRefusal(r.error.details) : null) ?? errText(r.error);
            setCarry(false);
            // the carried orders leave the list; the next Close asks the hub afresh
            setHub((h) => (h.unbilled === undefined ? h : { ...h, unbilled: h.unbilled.filter((o) => !o.order_ids.some((id) => r.data.order_ids.includes(id))) }));
            await load();
            return null;
          }}
        />
      )}
    </MgrRoot>
  );
}

function CheckLine({ r, onCount, children }: { r: CheckRow; onCount: (() => void) | null; children: ReactNode }) {
  return (
    <>
      <div className={`dk-check dk-check--${r.state}`} data-check-row={r.id}>
        <span className="dk-check__ic">
          <Ico n={r.id === 'inventory' && r.state === 'warn' ? 'warn' : ICON[r.state]} />
        </span>
        <div>
          <b>{r.titleText !== undefined ? t(r.titleText) : dt(r.title)}</b>
          {r.sub !== null ? (
            <small>
              <DtText k={r.sub} v={{ n: <Num>{r.n}</Num> }} />
            </small>
          ) : (
            r.text !== undefined && <small>{fill(t(r.text), { n: String(r.n), ...(r.vars ?? {}) })}</small>
          )}
        </div>
        {onCount !== null && (
          <button type="button" className="tk-btn" onClick={onCount}>
            {t('inventory.close.count')}
          </button>
        )}
      </div>
      {children}
    </>
  );
}

/**
 * ⚠️ 05 v1.0.50 S1 (DB-28; R3-10): one card METHOD — the POS total, the total typed (short / extra shown live). The row
 * saves on blur (Tab out), on Enter and on its Save button; a difference needs its reason first (the note field opens
 * with it; Save / Enter without one asks for it, a blur waits for it). Once saved the row keeps its total and turns green
 * when it matches. Whole rupees only (QA-4, F53).
 * ⚠️ 12 v1.6 R3-28 note (owner ruling 2026-12-21 21:20): with `split` (card refunds today) the row asks for the slip's
 * two lines — Card sales and Card refunds, both positive whole rupees — each with its own short / extra; green when both
 * match; a difference on either line needs the reason. Saved as `typed_total_minor` = sales + `typed_refunds_minor`.
 */
type CardSplit = { posSales: number; posRefunds: number; typedSales: number | null; typedRefunds: number | null };
/** "" → null; whole rupees → minor; anything else (a dot, a sign) → null (refused on screen, never stripped) */
const wholeOf = (text: string): number | null => {
  const plain = text.replace(/,/g, '');
  return /^\d{1,9}$/.test(plain) ? minorOf(Number(plain)) : null;
};
const startText = (typed: number | null, pos: number) => (typed === null ? (pos === 0 ? '0' : '') : String(majorOf(typed)));

function CardRow(p: { id: string; name: string; pos: number; typed: number | null; split: CardSplit | null; changed: boolean; online: boolean; onSave: (total_minor: number, note: string, refunds_minor?: number) => Promise<boolean> }) {
  const sp = p.split;
  // ⚠️ 05 v1.0.72 QA14-28 (MINOR): a method with POS Rs 0 starts with 0 typed (Save records it; nothing is saved unasked)
  const [text, setText] = useState(sp === null ? startText(p.typed, p.pos) : startText(sp.typedSales, sp.posSales));
  const [rtext, setRtext] = useState(sp === null ? '' : startText(sp.typedRefunds, sp.posRefunds));
  // ⚠️ 05 v1.0.72 QA14-28: the total the hub just took — the row shows it before the checklist is read again
  const [took, setTook] = useState<{ s: number; r: number } | null>(null);
  useEffect(() => setTook(null), [p.typed, sp?.typedSales, sp?.typedRefunds, p.pos, p.changed]);
  // ⚠️ 05 v1.0.117 CT-1 (rider QA R-85): card money changed after this total was typed — it is asked again
  const again = p.changed && took === null;
  const stored = took ?? (sp === null ? (p.typed === null ? null : { s: p.typed, r: 0 }) : sp.typedSales === null ? null : { s: sp.typedSales, r: sp.typedRefunds ?? 0 });
  const [note, setNote] = useState('');
  const [why, setWhy] = useState(false);
  const [busy, setBusy] = useState(false);
  // ⚠️ 05 v1.0.47 R-Q1 / QA-4 (F53): the total is whole rupees — a dot (paisa) or any other sign is refused on screen
  // (the text stays as typed, no figure, nothing is saved), never stripped ("2845.50" never reads 284550)
  const typed = wholeOf(text);
  const rtyped = sp === null ? 0 : wholeOf(rtext);
  const refused = (text !== '' && typed === null) || (sp !== null && rtext !== '' && rtyped === null);
  const ready = typed !== null && rtyped !== null;
  const diff = typed === null ? null : typed - (sp === null ? p.pos : sp.posSales);
  const rdiff = sp === null || rtyped === null ? null : rtyped - sp.posRefunds;
  const differs = (diff ?? 0) !== 0 || (rdiff ?? 0) !== 0;
  const saved = !again && stored !== null && typed === stored.s && rtyped === stored.r;
  const matches = saved && (sp === null ? stored.s === p.pos : stored.s === sp.posSales && stored.r === sp.posRefunds);
  /** `ask`: Save / Enter say "write why" when the note is missing; a blur only waits for it */
  const save = (ask: boolean) => {
    if (typed === null || rtyped === null || !p.online || busy) return;
    if (differs && note.trim() === '') {
      if (ask) setWhy(true);
      return;
    }
    if (saved) return; // the hub has this total already
    setBusy(true);
    void p
      .onSave(typed, differs ? note.trim() : '', sp === null ? undefined : rtyped)
      .then((ok) => ok && setTook({ s: typed, r: rtyped }))
      .finally(() => setBusy(false));
  };
  const chip = (d: number | null) =>
    d !== null &&
    d !== 0 && (
      <Chip tone={d < 0 ? 'danger' : 'warn'}>
        {dt(d < 0 ? 'shift.short' : 'shift.over')} <Rs m={Math.abs(d)} />
      </Chip>
    );
  const input = (label: string, value: string, set: (v: string) => void) => (
    <span className="dk-in is-focus dk-u3-cardin">
      <input
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        aria-label={`${p.name} · ${label}`}
        aria-invalid={(value !== '' && wholeOf(value) === null) || undefined}
        value={value}
        onChange={(e) => set(e.currentTarget.value)}
        onBlur={() => save(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save(true);
        }}
      />
    </span>
  );
  // ⚠️ 05 v1.0.90 QA25-11: Save never moves — one width for Save / Saving…, and the row's state in a fixed slot after it
  const saveButton = (
    <button type="button" className="tk-btn" data-card-save="" {...off(!ready || !p.online || busy)} onClick={() => save(true)}>
      <SteadyLabel text={busy ? t('billing.card_check.saving') : t('billing.card_check.save')} others={[t('billing.card_check.save'), t('billing.card_check.saving')]} />
    </button>
  );
  const status = (lineChips: boolean) => (
    <span className="dk-cardst" data-card-status="">
      {matches && (
        <Chip tone="ok" icon="check">
          {t('billing.card_check.match')}
        </Chip>
      )}
      {lineChips && chip(diff)}
      {refused && (
        <span className="dk-u3-msg" role="alert" data-whole-rupees="">
          {t('desk.card.whole_rupees')}
        </span>
      )}
    </span>
  );
  return (
    <div className={`dk-sub${matches ? ' dk-sub--ok' : ''}`} data-card-method={p.id}>
      {sp === null ? (
        <div>
          <b data-machine="">{p.name}</b> · {t('billing.card_check.pos')} <Money m={p.pos} />
          <span className="muted dk-u3-ms24">{t('billing.card_check.typed')}</span>
          {input(t('billing.card_check.typed'), text, setText)}
          {saveButton}
          {status(true)}
        </div>
      ) : (
        <>
          {/* ⚠️ 12 v1.6 (QA R3-28 minor): the method's header only — name + net POS total, no input, no Save (the
              one Save is on the last slip line) */}
          <div>
            <b data-machine="">{p.name}</b> · {t('billing.card_check.net')} <Money m={p.pos} />
          </div>
          <div data-card-line="sales">
            {t('billing.card_check.sales')} · {t('billing.card_check.pos')} <Money m={sp.posSales} />
            <span className="muted dk-u3-ms24">{t('billing.card_check.typed')}</span>
            {input(t('billing.card_check.sales'), text, setText)}
            {chip(diff)}
          </div>
          <div data-card-line="refunds">
            {t('billing.card_check.refunds')} · {t('billing.card_check.pos')} <Money m={sp.posRefunds} />
            <span className="muted dk-u3-ms24">{t('billing.card_check.typed')}</span>
            {input(t('billing.card_check.refunds'), rtext, setRtext)}
            {chip(rdiff)}
            {saveButton}
            {status(false)}
          </div>
        </>
      )}
      {again && (
        <span className="dk-u3-msg" role="alert" data-card-changed="">
          {t('billing.card_check.changed')}
        </span>
      )}
      {differs && (
        <div className="dk-fld">
          <label>{t('billing.sheet.note')}</label>
          <div className="dk-in">
            <input
              className="dk-u3-note"
              dir="auto"
              maxLength={200}
              aria-label={t('billing.sheet.note')}
              value={note}
              onChange={(e) => {
                setNote(e.currentTarget.value);
                setWhy(false);
              }}
              onBlur={() => save(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save(true);
              }}
            />
          </div>
          {why && (
            <span className="dk-u3-msg" role="alert">
              {t('billing.sheet.write_why')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** ⚠️ 05 v1.0.88 QA24-12: exported for its test (desk-qa24.test.tsx) */
export function CarryDialog({ n, online, onClose, onCarry, tableless = false }: { n: number; online: boolean; onClose: () => void; onCarry: (reason: string, note: string) => Promise<string | null>; tableless?: boolean }) {
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // ⚠️ 05 v1.0.88 QA24-12: the one rule of a reason's note (reason-note.tsx) — the field's label and this button
  const needNote = reason !== null && !noteReady(reason, note);
  const ok = noteReady(reason, note) && !busy && online;
  return (
    <>
      <div className="tk-scrim" onClick={onClose} />
      <div className="tk-dlg dk-u3-dlg680" role="dialog">
        <h2>
          <DtText k="close.carry_t" v={{ n: <Num>{n}</Num> }} />
        </h2>
        <div className="dk-reasons dk-reasons--3">
          {/* ⚠️ 12 v1.6 (QA) R3-13 (6): only deliveries carried → no "still eating" (no table is seated) */}
          {CARRY_OVER_REASONS.filter((r) => !(tableless && r === 'table_still_seated')).map((r) => (
            <button key={r} type="button" className={r === reason ? 'is-sel' : ''} onClick={() => setReason(r)}>
              {CARRY_TEXT(r)}
            </button>
          ))}
        </div>
        {noteNeeded(reason) && <NoteField needed reasonLabel={CARRY_TEXT('other')} value={note} inputClass="dk-u3-note" onChange={setNote} />}
        {err !== null && <span className="dk-u3-msg">{err}</span>}
        <div className="tk-dlg__acts">
          <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
            {dt('common.cancel')}
          </button>
          <button
            type="button"
            className="tk-btn tk-btn--lg tk-btn--primary"
            {...off(!ok)}
            onClick={() => {
              if (!ok || reason === null) return;
              setBusy(true);
              void onCarry(reason, note.trim()).then((e) => {
                setBusy(false);
                setErr(e);
              });
            }}
          >
            <Ico n="cal" />
            {needNote ? t('billing.sheet.write_why') : dt('close.fix.carry')}
          </button>
        </div>
      </div>
    </>
  );
}

