import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HubError } from '../../../../../api/hub-admin';
import { newUlid } from '../../../../../app/ulid';
import { t, type MessageKey } from '../../../../../i18n';
import { seedName } from '../../../../../i18n/seed-names';
import { errorKey, fill } from '../../../../../i18n/en';
import { carriedTag, shortDate } from '../../../../../i18n/token-label';
import { timeText } from '../../../../alerts/labels';
import { CloseX, Dialog } from '../../../../alerts/ui';
import { activeModes } from '../../../../billing/BillScreen';
import { Chip, Ico, Money, Sec } from '../../../../desk/parts';
import { majorOf, minorOf } from '../../../../desk/format';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { riderCashApi } from './api';
import { CameBackRow } from './CameBackRow';
import { DeskDoorPayments } from './DoorList';
import { doorError } from './door-list-model';
import { selectsAll } from './DoorSheets';
import type { OwnSettle } from './DoorSettle';
import { nextRider, RiderSettle } from './RiderSettle';
import { riderAppOn, useRiderApp } from '../shared/rider-app';
import { cashModes, repayCheck, riderRows, WRITE_OFF_REASONS, writeOffCheck, type RiderCash, type WriteOffReason } from './model';

// 12 v1.5 §8 desk Riders (§11 task 11b; frames RiderReturn, DebtRepay; owner 12-Q40 (22)): the Riders section of the
// desk rail, read from Q2 `rider-cash` (`settle-rider-cash`), again on `delivery_board_changed`, a reconnect and the page
// coming back. A rider opens his sheet: his delivered / out keys (Paid or the cash he collects), the bags that came
// back, the change money he took, Should bring, and his old shorts with Repay (#9, `settle-rider-cash`, cash only) and
// Write off (#10, `close-shift-for-others`). Never on one's own short (the hub refuses it: own_request).
// ⚠️ 12 v1.6 §8 (#8 built): the sheet offers Settle (`settle-rider-cash` + `take-payment`, never one's own) → RiderSettle.

const REFETCH_MS = 250;
const WO_KEY: Record<WriteOffReason, MessageKey> = { unrecoverable: 'dc.wo.unrecoverable', left_job: 'dc.wo.left_job', other: 'dc.wo.other' };
// ⚠️ 12 v1.6 D-17: what became of today's short
const SHORT_OUT: Record<NonNullable<RiderCash['short_today_outcome']>, MessageKey> = { owed: 'dc.short_out.owed', written_off: 'dc.short_out.written_off', loss: 'dc.short_out.loss' };


function useRiderCash() {
  const shell = useShell();
  const api = useMemo(() => riderCashApi(shell.api), [shell.api]);
  const [riders, setRiders] = useState<RiderCash[] | null>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const mine = ++request.current;
    const r = await api.riders().catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    if (mine !== request.current) return;
    if (r.ok) setRiders(r.data.riders);
    else if (r.error.kind !== 'network') setRiders(null); // a refused read shows nothing; a lost network keeps the list
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = shell.live.subscribe((m) => {
      if (m.kind !== 'delivery_board_changed' && m.kind !== 'reconnect' && m.kind !== 'visible') return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, REFETCH_MS);
    });
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [shell.live, load]);
  return { riders, reload: load, api };
}

/** `doorPayments`: ⚠️ 12r v0.10 §6.7a: + Door payments, also with no rider to settle (a payment can prove real days later) */
export function DeskRiders({ doorPayments = false, onOwnSettle }: { doorPayments?: boolean; onOwnSettle?(s: OwnSettle | null): void } = {}) {
  const shell = useShell();
  const { riders, reload, api } = useRiderCash();
  const [open, setOpen] = useState<string | null>(null);
  // the rider being settled, kept as opened: his row leaves Q2 once settled, the Settled screen stays
  const [settle, setSettle] = useState<RiderCash | null>(null);
  if ((riders === null || (riders.length === 0 && !doorPayments)) && settle === null) return null;
  const list = riders ?? [];
  const rows = riderRows(list);
  const now = shell.clock.nowMs();
  const rider = list.find((r) => r.staff_id === open) ?? null;
  return (
    <div data-desk-riders="">
      <Sec icon="bike" count={rows.length}>
        {t('dc.riders')}
      </Sec>
      {rows.map((r) => (
        <button key={r.staff_id} type="button" className={`dk-row dk-t--delivery${open === r.staff_id ? ' is-sel' : ''}`} data-rider-row={r.staff_id} onClick={() => setOpen(r.staff_id)}>
          <span className="dk-id">{r.name.slice(0, 1)}</span>
          <span className="dk-row__m">
            <b>{r.name}</b>
            <small>
              {fill(t('dc.orders'), { n: String(r.orders) })}
              {' · '}
              {r.back || r.out_since === null ? t('dc.is_back') : fill(t('dc.out_since'), { t: timeText(r.out_since, shell.clock.utcOffsetMs) })}
            </small>
            {(r.owes_minor > 0 || r.came_back > 0) && (
              <span className="row dk-x-gap6">
                {r.came_back > 0 && <Chip tone="warn" icon="repeat">{fill(t('dc.came_back_n'), { n: String(r.came_back) })}</Chip>}
                {r.owes_minor > 0 && <Chip tone="info" icon="cash">{fill(t('dc.owes_short'), { amount: money(r.owes_minor) })}</Chip>}
              </span>
            )}
          </span>
          <span className="dk-row__r">
            <Money m={r.bring_minor} />
          </span>
        </button>
      ))}
      {doorPayments && <DeskDoorPayments riders={list} onSettle={setSettle} onChanged={() => void reload()} />}
      {rider !== null && settle === null && (
        <RiderSheet rider={rider} now={now} api={api} onClose={() => setOpen(null)} onChanged={() => void reload()} onSettle={() => setSettle(rider)} />
      )}
      {settle !== null && (
        <RiderSettle
          key={settle.staff_id}
          rider={list.find((x) => x.staff_id === settle.staff_id) ?? settle /* ⚠️ 12r v0.10 RC-5: the fresh Q2 */}
          next={nextRider(list, settle.staff_id)}
          onClose={() => (setSettle(null), setOpen(null))}
          onNext={(id) => {
            const n = list.find((x) => x.staff_id === id) ?? null;
            setSettle(n);
            setOpen(n === null ? null : id);
          }}
          onChanged={() => void reload()}
          {...(onOwnSettle === undefined ? {} : { onOwnSettle })}
        />
      )}
    </div>
  );
}

type Action = { kind: 'repay' | 'write_off'; receivable_id: string; open_minor: number; date: string };

function RiderSheet(p: { rider: RiderCash; now: number; api: ReturnType<typeof riderCashApi>; onClose(): void; onChanged(): void; onSettle(): void }) {
  const shell = useShell();
  const [act, setAct] = useState<Action | null>(null);
  const [noBag, setNoBag] = useState<string | null>(null); // ⚠️ 12r v0.10 RC-8
  const app = riderAppOn(shell.config.snapshot()); // ⚠️ 12r v0.12 SW-3
  const r = p.rider;
  const own = shell.me?.staff_id === r.staff_id;
  const canRepay = !own && shell.permissions.allowed('settle-rider-cash');
  const canWriteOff = !own && shell.permissions.allowed('close-shift-for-others');
  // 12 v1.6 S-1: #8 needs settle-rider-cash + take-payment, caller ≠ rider; something to settle (a key or a float)
  const canSettle = !own && shell.permissions.allowed('settle-rider-cash') && shell.permissions.allowed('take-payment') && (r.deliveries.length > 0 || r.floats.length > 0);
  const at = (ms: number) => timeText(ms, shell.clock.utcOffsetMs);
  const modeName = (id: string) => seedName(shell.config.snapshot()?.billing?.payment_modes.find((x) => x.mode_id === id)?.name ?? id);
  if (act !== null)
    return act.kind === 'repay' ? (
      <RepaySheet rider={r} act={act} api={p.api} onBack={() => setAct(null)} onDone={() => (setAct(null), p.onChanged())} />
    ) : (
      <WriteOffSheet rider={r} act={act} api={p.api} onBack={() => setAct(null)} onDone={() => (setAct(null), p.onChanged())} />
    );
  return (
    <Dialog sheet={shell.phone || shell.portrait} labelledBy="dc-sheet-t" onClose={p.onClose}>
      <div data-rider-sheet={r.staff_id}>
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id="dc-sheet-t">{fill(t('dc.sheet_t'), { name: r.name })}</h2>
          </div>
          <CloseX onClose={p.onClose} />
        </div>
        <div className="dk-list">
          {r.deliveries.map((d) => (
            <div key={d.order_id} className="dk-row" data-rd={d.order_id}>
              <span className="dk-id" dir="ltr">{carriedTag(d.token_label) /* ⚠️ 12 v1.6 D-28 (R3-15) */}</span>
              <span className="dk-row__m">
                <b>{d.area_name}</b>
                <small>{t(d.state === 'out' ? 'dc.st.out' : 'dc.st.delivered')}</small>
                {/* ⚠️ 12r v0.10 DP-14: a payment at the door nobody has checked yet ("Check later"), with its age */}
                {!d.paid &&
                  d.door_payments?.map((x) => (
                    <small key={x.door_payment_id} data-rd-door={x.door_payment_id}>
                      {fill(t(d.delivered_at === null ? 'dc.not_checked_out' : 'dc.not_checked'), { mode: modeName(x.mode_id), amount: money(x.shown_minor), t: d.delivered_at === null ? '' : at(d.delivered_at) })}
                    </small>
                  ))}
              </span>
              <span className="dk-row__r">{d.paid ? <Chip tone="ok" icon="check">{t('dc.paid')}</Chip> : <Money m={d.cash_due_minor} />}</span>
            </div>
          ))}
          {r.came_back.map((c) =>
            app || c.bag === 'waiting' ? (
              <CameBackRow key={c.order_id} rider={r.name} c={c} noBag={noBag === c.order_id} onNoBag={(on) => setNoBag(on ? c.order_id : null)} onChanged={p.onChanged} />
            ) : (
              <div key={c.order_id} className="dk-row" data-rd-back={c.order_id}>
                <span className="dk-id" dir="ltr">{carriedTag(c.token_label)}</span>
                <span className="dk-row__m">
                  <b>{c.area_name}</b>
                  <small>{t('dc.came_back')}</small>
                </span>
              </div>
            ),
          )}
          {r.floats.map((f) => (
            <div key={f.trip_id} className="dk-row" data-rd-float={f.trip_id}>
              <span className="dk-row__m">
                <small>{fill(t('dc.float'), { t: at(f.dispatched_at) })}</small>
              </span>
              <span className="dk-row__r">
                <Money m={f.float_minor} />
              </span>
            </div>
          ))}
          <div className="dk-sum">
            <span>{t('dc.should_bring')}</span>
            <Money m={r.should_bring_minor} />
          </div>
          {/* ⚠️ 12 v1.6 (owner D-17 → R3-09 (2)): "Short today Rs 120 · owed" / "· written off" / "· loss" */}
          {r.short_today_minor > 0 && (
            <div className="dk-sum" data-short-today={r.short_today_outcome ?? ''}>
              <span>{t('dc.short_today')}</span>
              <Money m={r.short_today_minor} />
              {r.short_today_outcome !== undefined && <span>· {t(SHORT_OUT[r.short_today_outcome])}</span>}
            </div>
          )}
          {canSettle && (
            <div className="dlg__f">
              <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-settle-open="" onClick={p.onSettle}>
                {fill(t('ds.settle_n'), { n: String(r.deliveries.length) })}
              </button>
            </div>
          )}
          {r.receivables.map((x) => {
            const a = { receivable_id: x.receivable_id, open_minor: x.open_minor, date: shortDate(x.business_date) };
            return (
              <div key={x.receivable_id} className="dk-row" data-receivable={x.receivable_id}>
                <span className="dk-row__m">
                  <b>{fill(t('dc.owes'), { name: r.name, amount: money(x.open_minor), date: a.date })}</b>
                </span>
                <span className="dk-row__r row dk-x-gap6">
                  {canRepay && (
                    <button type="button" className="tk-btn" data-repay="" onClick={() => setAct({ kind: 'repay', ...a })}>
                      <Ico n="cash" />
                      {t('dc.repay')}
                    </button>
                  )}
                  {canWriteOff && (
                    <button type="button" className="tk-btn" data-write-off="" onClick={() => setAct({ kind: 'write_off', ...a })}>
                      <Ico n="x" />
                      {t('dc.write_off')}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}

/** the amount field: Rs in whole rupees, as the desk's Petty sheet */
function AmountField(p: { value: string; onChange(v: string): void; data: string; disabled: boolean }) {
  const app = useRiderApp();
  return (
    <div className="tk-field">
      <label>{t('dc.amount')}</label>
      <input dir="ltr" inputMode="numeric" {...{ [`data-${p.data}`]: '' }} value={p.value} disabled={p.disabled} {...(app ? selectsAll : {})} onChange={(e) => p.onChange(e.currentTarget.value.replace(/[^0-9]/g, '').slice(0, 7))} />
    </div>
  );
}

function RepaySheet(p: { rider: RiderCash; act: Action; api: ReturnType<typeof riderCashApi>; onBack(): void; onDone(): void }) {
  const shell = useShell();
  const modes = cashModes(activeModes(shell.config.snapshot()));
  const [amount, setAmount] = useState(String(majorOf(p.act.open_minor)));
  const [modeId, setModeId] = useState<string | null>(modes[0]?.mode_id ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const app = useRiderApp();
  // no answer: it may be booked. The next tap sends the same move again, so nothing on it changes (12r QA R-67; also with the rider app off, SW-5)
  const id = useRef(newUlid());
  const [lost, setLost] = useState(false);
  const refused = (e: HubError) => {
    setLost(e.kind !== 'api');
    if (e.kind === 'api') id.current = newUlid();
    setErr(app || e.kind !== 'api' ? doorError(e) : t(errorKey(e.code))); // ⚠️ 12r v0.12 SW-3: off, a refusal has 12 v1.7's words
  };
  const minor = minorOf(Number(amount === '' ? 0 : amount));
  const check = repayCheck(minor, p.act.open_minor);
  const ready = check === 'ok' && modeId !== null && !busy;
  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setErr(null);
    const r = await p.api.repay({ repayment_id: id.current, receivable_id: p.act.receivable_id, amount_minor: minor, mode_id: modeId! }).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(false);
    if (!r.ok) return refused(r.error);
    shell.toasts.show({ text: fill(t('dc.repaid'), { name: p.rider.name, amount: money(minor) }), tone: 'ok' });
    p.onDone();
  };
  return (
    <Dialog sheet={shell.phone || shell.portrait} labelledBy="dc-repay-t" onClose={p.onBack}>
      <div className="dlg__h">
        <div className="dlg__t">
          <h2 id="dc-repay-t">{fill(t('dc.repay_t'), { name: p.rider.name })}</h2>
          <div className="ac__who">{fill(t('dc.owes'), { name: p.rider.name, amount: money(p.act.open_minor), date: p.act.date })}</div>
        </div>
        <CloseX onClose={p.onBack} />
      </div>
      <AmountField value={amount} onChange={setAmount} data="repay-amount" disabled={busy || lost} />
      {modes.length > 0 ? (
        <div className="bchips" role="group" aria-label={t('dc.mode')}>
          {modes.map((m) => (
            <button key={m.mode_id} type="button" className={`bchip${modeId === m.mode_id ? ' is-sel' : ''}`} data-repay-mode={m.mode_id} disabled={busy || lost} aria-pressed={modeId === m.mode_id} onClick={() => setModeId(m.mode_id)}>
              {seedName(m.name)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="dk-sum">
        <span>{t('dc.takes_now')}</span>
        <Money m={check === 'ok' ? minor : 0} />
      </div>
      <div className="dk-sum">
        <span>{t('dc.still_owes')}</span>
        <Money m={check === 'ok' ? p.act.open_minor - minor : p.act.open_minor} />
      </div>
      {check !== 'ok' && <div className="tk-hint">{t(check === 'zero' ? 'dc.zero' : 'dc.over')}</div>}
      {err !== null && (
        <div className="tk-banner tk-banner--warn" role="alert">
          {err}
        </div>
      )}
      <div className="dlg__f">
        <button type="button" className="tk-btn tk-btn--lg" onClick={p.onBack}>
          {t('dc.back')}
        </button>
        <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-repay-go="" aria-disabled={!ready} onClick={() => void go()}>
          {fill(t('dc.take'), { amount: money(minor) })}
        </button>
      </div>
    </Dialog>
  );
}

function WriteOffSheet(p: { rider: RiderCash; act: Action; api: ReturnType<typeof riderCashApi>; onBack(): void; onDone(): void }) {
  const shell = useShell();
  const [amount, setAmount] = useState(String(majorOf(p.act.open_minor)));
  const [reason, setReason] = useState<WriteOffReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const app = useRiderApp();
  // no answer: it may be booked. The next tap sends the same move again, so nothing on it changes (12r QA R-67; also with the rider app off, SW-5)
  const id = useRef(newUlid());
  const [lost, setLost] = useState(false);
  const refused = (e: HubError) => {
    setLost(e.kind !== 'api');
    if (e.kind === 'api') id.current = newUlid();
    setErr(app || e.kind !== 'api' ? doorError(e) : t(errorKey(e.code))); // ⚠️ 12r v0.12 SW-3: off, a refusal has 12 v1.7's words
  };
  const minor = minorOf(Number(amount === '' ? 0 : amount));
  const check = repayCheck(minor, p.act.open_minor);
  const ready = check === 'ok' && writeOffCheck(reason, note) && !busy;
  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setErr(null);
    const n = note.trim();
    const r = await p.api
      .writeOff({ write_off_id: id.current, receivable_id: p.act.receivable_id, amount_minor: minor, reason_code: reason!, ...(n === '' ? {} : { note: n }) })
      .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(false);
    if (!r.ok) return refused(r.error);
    shell.toasts.show({ text: fill(t('dc.written_off'), { amount: money(minor) }), tone: 'ok' });
    p.onDone();
  };
  return (
    <Dialog sheet={shell.phone || shell.portrait} labelledBy="dc-wo-t" onClose={p.onBack}>
      <div className="dlg__h">
        <div className="dlg__t">
          <h2 id="dc-wo-t">{fill(t('dc.write_off_t'), { name: p.rider.name })}</h2>
          <div className="ac__who">{fill(t('dc.owes'), { name: p.rider.name, amount: money(p.act.open_minor), date: p.act.date })}</div>
        </div>
        <CloseX onClose={p.onBack} />
      </div>
      <AmountField value={amount} onChange={setAmount} data="wo-amount" disabled={busy || lost} />
      <div className="bchips" role="group">
        {WRITE_OFF_REASONS.map((w) => (
          <button key={w} type="button" className={`bchip${reason === w ? ' is-sel' : ''}`} data-wo-reason={w} disabled={busy || lost} aria-pressed={reason === w} onClick={() => setReason(w)}>
            {t(WO_KEY[w])}
          </button>
        ))}
      </div>
      <div className="tk-field">
        <label>{t(reason === 'other' ? 'dc.note_required' : 'dc.note')}</label>
        <input dir="auto" maxLength={200} data-wo-note="" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      </div>
      {check !== 'ok' && <div className="tk-hint">{t(check === 'zero' ? 'dc.zero' : 'dc.over')}</div>}
      {err !== null && (
        <div className="tk-banner tk-banner--warn" role="alert">
          {err}
        </div>
      )}
      <div className="dlg__f">
        <button type="button" className="tk-btn tk-btn--lg" onClick={p.onBack}>
          {t('dc.back')}
        </button>
        <button type="button" className="tk-btn tk-btn--lg tk-btn--danger" data-wo-go="" aria-disabled={!ready} onClick={() => void go()}>
          {/* ⚠️ 12 v1.6 (QA R3-09 (4)): the typed amount, greyed while refused — never "Write off Rs 0" */}
          {minor > 0 ? fill(t('dc.write_off_go'), { amount: money(minor) }) : t('dc.write_off')}
        </button>
      </div>
    </Dialog>
  );
}


