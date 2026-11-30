import { CARRY_OVER_REASONS } from '@pos/domain';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { blockedOf } from '../../billing/DayCloseScreen';
import { durationText } from '../../billing/money';
import { Chip, Ico, Money, Num, Rs, Tm, off } from '../parts';
import { DtText, dt, type DeskKey } from '../i18n';
import { clockText, minorOf } from '../format';
import type { DayCheck, DiffReason, TodayView } from '../data/manager-types';
import { checkRows, type CheckRow } from './day-check';
import { dayLabel, errText, LoadFailed, MgrRoot, printToast } from './parts';
import { useLiveReload, type ReportProps } from './TodaySoFar';
import { plateOf } from '../Rail';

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
  /**
   * ⚠️ 05 v1.0.50 QD-8 (R3-Q1 6): "Mark refunded" — the 01d AnswerRequest `accept` on the refund request, as the
   * signed-in person; resolves to an error text, or null when it was answered. Absent = no button.
   */
  answer?: (alert_id: string) => Promise<string | null>;
  /** ⚠️ 05 v1.0.50 QD-13 (R3-25): the day closed here (the header leaves "Day 30 Nov · open") */
  onClosed?: (business_date: string) => void;
}

const REASON_KEY: Record<DiffReason, DeskKey> = {
  change: 'shift.r.change',
  petty: 'shift.r.petty',
  card_as_cash: 'shift.r.card_as_cash',
  unknown: 'shift.r.unknown',
  count_again: 'shift.r.count_again',
};
const CARRY_TEXT = (r: (typeof CARRY_OVER_REASONS)[number]) =>
  r === 'table_still_seated' ? dt('close.carry_r') : r === 'customer_will_pay_later' ? t('billing.dayclose.reason.customer_will_pay_later') : t('billing.dayclose.reason.other');

/** what a 409 DAY_CLOSE_BLOCKED adds to the check (the hub's own list wins for that guard) */
type Hub = Partial<Pick<DayCheck, 'voids' | 'shifts' | 'diffs' | 'unbilled' | 'refunds'>>;
/** ⚠️ 05 v1.0.50 QD-8 (contract 5): a 409 refunds_open's items */
function refundsOf(details: Record<string, unknown>): NonNullable<DayCheck['refunds']> {
  const items = Array.isArray(details['items']) ? (details['items'] as unknown[]) : [];
  return items.flatMap((x) => {
    const o = x as Record<string, unknown> | null;
    if (o === null || typeof o !== 'object' || typeof o['alert_id'] !== 'string') return [];
    return [{ alert_id: o['alert_id'], identifier: typeof o['identifier'] === 'string' ? o['identifier'] : '—', amount_minor: typeof o['amount_minor'] === 'number' ? o['amount_minor'] : 0, raised_at: typeof o['raised_at'] === 'number' ? o['raised_at'] : null }];
  });
}
const ICON = { ok: 'check', bad: 'x', warn: 'clock' } as const;

export function DayClose(p: DayCloseProps) {
  const { data } = p;
  const [read, setRead] = useState<DayCheck | null>(null);
  const [hub, setHub] = useState<Hub>({});
  const [today, setToday] = useState<TodayView | null>(null);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [carry, setCarry] = useState(false);
  const [done, setDone] = useState<{ date: string; z: number | null } | null>(null);

  const load = useCallback(async () => {
    const [c, x] = await Promise.all([data.dayCheck(), data.today()]);
    setFailed(!c.ok);
    if (c.ok) {
      setRead(c.data);
      setAsOf(p.now());
    }
    if (x.ok) setToday(x.data);
  }, [data, p.now]);
  useEffect(() => void load(), [load]);
  // ⚠️ 05 v1.0.50 QD-12 (F39, R3-14): the page is live — a shift closed or opened elsewhere, a payment, a refund: read
  // again, and the hub's earlier 409 lists that have a read of their own (open shifts, differences, refunds) give way
  // to the fresh read (QA: "2 still open" after both closed). Void requests and the hub's unbilled list have no read.
  const reload = useCallback(async () => {
    await load();
    setHub((h) => ({ ...(h.voids === undefined ? {} : { voids: h.voids }), ...(h.unbilled === undefined ? {} : { unbilled: h.unbilled }) }));
  }, [load]);
  useLiveReload(p.live, reload);
  const [refundErr, setRefundErr] = useState<string | null>(null);

  const check: DayCheck | null = read === null ? null : { ...read, ...hub };
  const rows = check === null ? [] : checkRows(check);
  const bad = rows.filter((r) => r.state === 'bad').length;
  const d = today === null ? '' : dayLabel(today.business_date);

  const closeDay = async () => {
    if (busy || !p.online || typed !== 'CLOSE' || bad > 0) return;
    setBusy(true);
    setMsg(null);
    const r = await data.closeDay();
    if (!r.ok) {
      setBusy(false);
      setTyped('');
      if (r.error.kind === 'api' && r.error.code === 'DAY_CLOSE_BLOCKED' && r.error.details['reason'] === 'refunds_open') {
        // ⚠️ 05 v1.0.50 QD-8 (R3-Q1 6): the open customer refunds the read did not list
        const refunds = refundsOf(r.error.details);
        setHub((h) => ({ ...h, refunds }));
      } else if (r.error.kind === 'api' && r.error.code === 'DAY_CLOSE_BLOCKED') {
        const b = blockedOf(r.error.details);
        if (b.reason === 'void_pending') setHub((h) => ({ ...h, voids: { count: b.count, rows: b.rows } }));
        else if (b.reason === 'shift_open') setHub((h) => ({ ...h, shifts: b.rows.map((s) => ({ shift_id: s.shift_id, staff_name: s.staff_name, opened_at: s.at, is_drawer: s.is_drawer })) }));
        else if (b.reason === 'variance_pending') setHub((h) => ({ ...h, diffs: b.rows.map((s) => ({ shift_id: s.shift_id, staff_name: s.staff_name, amount_minor: 0, reason: null })) }));
        else if (b.reason === 'unbilled_orders') setHub((h) => ({ ...h, unbilled: b.rows.map((o) => ({ order_ids: o.order_ids, identifier: o.identifier, due_minor: o.total_minor, open_minutes: o.open_minutes, confirmed: true })) }));
        // DB-28: a machine's total is missing after all — read the machines again (their rows turn red)
        else if (r.error.details['reason'] === 'card_settlement_missing') await load();
        else setMsg(t('billing.dayclose.blocked_generic'));
      } else setMsg(errText(r.error));
      return;
    }
    if (!r.data.changed || r.data.business_date === null) {
      setBusy(false);
      setMsg(t(r.data.reason === 'opened_recently' ? 'billing.dayclose.opened_recently' : 'billing.dayclose.not_open'));
      return;
    }
    const date = r.data.business_date;
    p.onClosed?.(date);
    const z = await data.zOf(date);
    setBusy(false);
    setDone({ date, z: z.ok && z.data !== null ? z.data.z_no : null });
  };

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
            </b>
            <p className="dk-u3-w620">
              {/* ⚠️ 05 v1.0.50 QD-13 (R3-11, F45, R3-Q5): "Day report no. 1" — never a Z */}
              <DtText k="close.done_p" v={{ n: <span className="mono" dir="ltr">{done.z === null ? '—' : String(done.z)}</span> }} />
            </p>
            {p.exits.reports && (
              <div className="row">
                <button type="button" className="tk-btn tk-btn--lg" onClick={() => p.onNavigate('/days')}>
                  <Ico n="eye" />
                  {dt('days.title')}
                </button>
                <button type="button" className="tk-btn tk-btn--lg" {...off(!p.online)} onClick={() => void (p.online ? data.printDay(done.date).then((r) => p.toast(printToast(r))) : undefined)}>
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
    if (check === null || (r.state !== 'bad' && !(r.id === 'unbilled' && r.state === 'warn'))) return null;
    if (r.id === 'voids')
      return (
        p.exits.requests && (
          <div className="dk-sub">
            <div>
              {check.voids.rows.map((v) => `${plateOf(v.identifier)} · ${v.item}`).join(', ')}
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
                    <DtText k="shell.ctx.shift" v={{ t: tm(s.opened_at) }} />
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
              <span key={o.order_ids.join(',')} className="dk-x-contents">
                <b dir="ltr">{plateOf(o.identifier)}</b>
                <Money m={o.due_minor} />
                <span className="muted dk-u3-me18">
                  <Num>{durationText(o.open_minutes)}</Num>
                </span>
              </span>
            ))}
            {r.state === 'bad' && (
              <button type="button" className="tk-btn dk-u3-auto" {...off(!p.online)} onClick={() => p.online && setCarry(true)}>
                <Ico n="cal" />
                {dt('close.fix.carry')}
              </button>
            )}
          </div>
        </div>
      );
    if (r.id === 'refunds')
      return (
        <div className="dk-sub">
          {(check.refunds ?? []).map((x) => (
            <div key={x.alert_id} data-refund={x.alert_id}>
              <b dir="ltr">{plateOf(x.identifier)}</b>
              {' · '}
              <Rs m={x.amount_minor} />
              {x.raised_at !== null && <> · {tm(x.raised_at)}</>}
              <button type="button" className="tk-btn dk-u3-fix" onClick={() => p.onNavigate(`/inbox?focus=alert:${x.alert_id}`)}>
                {t('desk.close.refund')}
              </button>
              {p.answer !== undefined && (
                <button
                  type="button"
                  className="tk-btn tk-btn--primary dk-u3-fix"
                  {...off(!p.online)}
                  onClick={() => {
                    if (!p.online || p.answer === undefined) return;
                    setRefundErr(null);
                    void p.answer(x.alert_id).then(async (e) => {
                      setRefundErr(e);
                      if (e === null) {
                        setHub((h) => (h.refunds === undefined ? h : { ...h, refunds: h.refunds.filter((y) => y.alert_id !== x.alert_id) }));
                        await load();
                      }
                    });
                  }}
                >
                  {t('desk.close.mark_refunded')}
                </button>
              )}
            </div>
          ))}
          {refundErr !== null && (
            <span className="dk-u3-msg" role="alert">
              {refundErr}
            </span>
          )}
        </div>
      );
    if (r.id === 'card')
      return check.card
        .filter((c) => c.machine_total_minor === null)
        .map((c) => (
          <CardRow
            key={c.machine_id}
            name={c.machine_name ?? c.name}
            pos={c.pos_total_minor}
            online={p.online}
            onSave={async (total, note) => {
              const res = await data.recordCardSettlement({ machine_id: c.machine_id, machine_total_minor: total, ...(note === '' ? {} : { note }) });
              if (!res.ok) p.toast({ text: errText(res.error), tone: 'warn' });
              await load();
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
        <CheckLine key={r.id} r={r}>
          {sub(r)}
        </CheckLine>
      ))}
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
              <DtText k="close.btn" v={{ d: <Tm>{d}</Tm> }} />
            </button>
          </div>
        ) : (
          <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--danger" aria-disabled="true">
            <Ico n="lock" />
            <DtText k="close.btn_off" v={{ n: <Num>{bad}</Num> }} />
          </button>
        ))}
    </>
  );
  const side = !ready && check !== null && today !== null && (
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
      {carry && check !== null && (
        <CarryDialog
          n={check.unbilled.filter((o) => o.confirmed).length}
          online={p.online}
          onClose={() => setCarry(false)}
          onCarry={async (reason_code, note) => {
            // the hub's own list only: §6.2 rows name at most a bill's root order
            const order_ids = check.unbilled.filter((o) => o.confirmed).flatMap((o) => o.order_ids);
            const r = await data.carryOver({ order_ids, reason_code, ...(note === '' ? {} : { note }) });
            if (!r.ok) return errText(r.error);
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

function CheckLine({ r, children }: { r: CheckRow; children: ReactNode }) {
  return (
    <>
      <div className={`dk-check dk-check--${r.state}`}>
        <span className="dk-check__ic">
          <Ico n={ICON[r.state]} />
        </span>
        <div>
          <b>{r.msg !== undefined ? t(r.msg.title) : dt(r.title)}</b>
          {r.msg !== undefined ? (
            <small>{fill(t(r.msg.sub), { n: String(r.n) })}</small>
          ) : r.sub !== null ? (
            <small>
              <DtText k={r.sub} v={{ n: <Num>{r.n}</Num> }} />
            </small>
          ) : (
            r.text !== undefined && <small>{t(r.text)}</small>
          )}
        </div>
      </div>
      {children}
    </>
  );
}

/**
 * DB-5 / DB-28: one machine — the POS card total, the machine's total typed (short / extra shown live), Enter records
 * it; a difference needs its reason first (the note field opens with it; Enter without one asks for it).
 * ⚠️ 05 v1.0.50 QD-10 (R3-10): it also saves on blur / Tab and with its **Save** button (QA typed 13069 + Tab and the row
 * stayed red: only Enter saved, with no button and no hint); a total that matches says "Matches" at once.
 */
function CardRow({ name, pos, online, onSave }: { name: string; pos: number; online: boolean; onSave: (total_minor: number, note: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [why, setWhy] = useState(false);
  // one save at a time: a blur and an Enter on the same figure send it once
  const saving = useRef(false);
  // ⚠️ 05 v1.0.47 R-Q1 / QA-4 (F53): the machine total is whole rupees — a dot (paisa) or any other sign is refused on
  // screen (the text stays as typed, no figure, Enter does nothing), never stripped ("2845.50" never reads 284550)
  const plain = text.replace(/,/g, '');
  const typed = /^\d{1,9}$/.test(plain) ? minorOf(Number(plain)) : null;
  const refused = text !== '' && typed === null;
  const diff = typed === null ? null : typed - pos;
  /** `ask`: an explicit save (Enter, Save) asks for the reason; a blur waits quietly for it */
  const save = (ask: boolean) => {
    if (typed === null || !online || saving.current) return;
    if (diff !== 0 && note.trim() === '') {
      if (ask) setWhy(true);
      return;
    }
    saving.current = true;
    void onSave(typed, diff === 0 ? '' : note.trim()).finally(() => {
      saving.current = false;
    });
  };
  return (
    <div
      className="dk-sub"
      onBlur={(e) => {
        // focus leaving the row (Tab past its last box, a tap elsewhere) — not moving between its own boxes
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        save(false);
      }}
    >
      <div>
        {/* ⚠️ 05 v1.0.47 QA-4 (F40): each row names its machine */}
        <b data-machine="">{name}</b> · {dt('close.card_pos')} <Money m={pos} />
        <span className="muted dk-u3-ms24">{dt('close.card_machine')}</span>
        <span className="dk-in is-focus dk-u3-cardin">
          <input
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            aria-label={`${name} · ${dt('close.card_machine')}`}
            aria-invalid={refused || undefined}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save(true);
            }}
          />
        </span>
        {diff === 0 && (
          <Chip tone="ok" icon="check">
            <span data-match="">{t('desk.card.matches')}</span>
          </Chip>
        )}
        {diff !== null && diff !== 0 && (
          <Chip tone={diff < 0 ? 'danger' : 'warn'}>
            {dt(diff < 0 ? 'shift.short' : 'shift.over')} <Rs m={Math.abs(diff)} />
          </Chip>
        )}
        <button type="button" className="tk-btn tk-btn--primary dk-u3-fix" {...off(typed === null || !online)} onClick={() => save(true)}>
          {t('desk.card.save')}
        </button>
        {refused && (
          <span className="dk-u3-msg" role="alert" data-whole-rupees="">
            {t('desk.card.whole_rupees')}
          </span>
        )}
      </div>
      {diff !== null && diff !== 0 && (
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

function CarryDialog({ n, online, onClose, onCarry }: { n: number; online: boolean; onClose: () => void; onCarry: (reason: string, note: string) => Promise<string | null> }) {
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const needNote = reason === 'other' && note.trim() === '';
  const ok = reason !== null && !needNote && !busy && online;
  return (
    <>
      <div className="tk-scrim" onClick={onClose} />
      <div className="tk-dlg dk-u3-dlg680" role="dialog">
        <h2>
          <DtText k="close.carry_t" v={{ n: <Num>{n}</Num> }} />
        </h2>
        <div className="dk-reasons dk-reasons--3">
          {CARRY_OVER_REASONS.map((r) => (
            <button key={r} type="button" className={r === reason ? 'is-sel' : ''} onClick={() => setReason(r)}>
              {CARRY_TEXT(r)}
            </button>
          ))}
        </div>
        {reason === 'other' && (
          <div className="dk-fld">
            <label>{t('billing.sheet.note')}</label>
            <div className="dk-in">
              <input className="dk-u3-note" dir="auto" maxLength={200} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
            </div>
          </div>
        )}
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

