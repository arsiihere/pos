import { riderLineText } from '../../billing/rider-lines';
import { supplierDayRows } from '../../suppliers/day-rows';
import { useCallback, useEffect, useState } from 'react';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { Chip, Ico, Money, Num, Rs, Tm } from '../parts';
import { DtText, TText, dt } from '../i18n';
import { clockText, majorOf, minorOf } from '../format';
import type { ManagerData, TodayView } from '../data/manager-types';
import { Back, DaySub, followReport, LoadFailed, MgrRoot, type Toast, loadFailed } from './parts';
import type { LiveBus } from '../../staff/shell/live';
import { idName } from '../Rail';
import { methodName } from '../PayCol';

// 05 v1.0.43 DU-22 (frame TodaySoFar, "was X report"; gen/frames_mgr.py `today`): the day so far in plain words
// (DU-28) — four KPIs, money by how it was paid (change given on cash), discounts · free items · voids · reopens with
// "See who gave them" (Money trail), EVERY open bill with its open time and "Open too long" (05 v1.0.40 DG-12: §6.2's
// rows, the Cash desk's), the shifts with their cash difference, petty cash, PRA. Print = PrintReport { x_report }.

export interface ReportProps {
  data: ManagerData;
  online: boolean;
  now: () => number;
  utcOffsetMs: number;
  onNavigate: (path: string) => void;
  toast: Toast;
  /**
   * ⚠️ 05 v1.0.47 QA-29 (F12): the shell's live bill frames (a payment, a removal, a To verify answer, a reconnect);
   * a screen reads the hub again on each. Absent = no live source (tests, an older shell).
   */
  live?: (onChange: () => void) => () => void;
  /** ⚠️ 05 v1.0.71 QA13-13: the shell's live bus — a report print follows its job's `print_job` frame to the end */
  jobs?: Pick<LiveBus, 'subscribe'>;
}

/** ⚠️ 05 v1.0.47 QA-29 (F12): read again on every live bill frame (the subscription follows `load`) */
export function useLiveReload(live: ReportProps['live'], load: () => unknown): void {
  useEffect(() => (live === undefined ? undefined : live(() => void load())), [live, load]);
}

export function TodaySoFar(p: ReportProps) {
  const { data } = p;
  const [v, setV] = useState<TodayView | null>(null);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await data.today();
    setFailed(loadFailed(r)); // ⚠️ 05 v1.0.68 QA11-8: between days is no failure
    if (r.ok) {
      setV(r.data);
      setAsOf(p.now());
    }
  }, [data, p.now]);
  useEffect(() => void load(), [load]);
  useLiveReload(p.live, load);
  const print = async () => {
    if (busy) return;
    if (!p.online) return p.toast({ text: t('tables.toast.needs_hub'), tone: 'warn' });
    setBusy(true);
    const r = await data.printToday();
    setBusy(false);
    followReport(r, p.toast, p.jobs);
  };
  const tm = (ms: number) => <Tm>{clockText(ms, p.utcOffsetMs)}</Tm>;

  const body =
    v === null ? null : (
      <>
        <div className="dk-grid4">
          <div className="dk-kpi">
            <small>{dt('today.net')}</small>
            <Money m={v.net_minor} />
            {/* ⚠️ 12 v1.6 (QA, owner D-16 2026-12-21): the day's delivery charges on their own line (05 DZ-7, D-4) */}
            {v.delivery_charge_minor !== undefined && (
              <span className="sub" data-today-delivery-charges="">
                {t('billing.report.delivery_charges')} <Rs m={v.delivery_charge_minor} />
              </span>
            )}
          </div>
          <div className="dk-kpi">
            <small>{dt('today.bills')}</small>
            <Num>{v.bills}</Num>
          </div>
          <div className="dk-kpi">
            <small>{dt('today.avg')}</small>
            {/* ⚠️ 05 v1.0.48 QB-11 (R2-17): whole rupees, never paisa */}
            <Money m={minorOf(majorOf(v.average_minor))} />
            {/* ⚠️ 05 v1.0.74 QA16-23: the formula, as the DR states it (v1.0.73 QA15-16) */}
            <span className="sub" data-avg-formula="">
              {t('billing.report.per_bill')}
            </span>
          </div>
          <div className="dk-kpi">
            <small>{dt('today.open')}</small>
            <Money m={v.open.due_minor} />
            <span className="sub">
              <DtText k="mgr.bills_n" v={{ n: <Num>{v.open.rows.length}</Num> }} />
            </span>
          </div>
        </div>
        <div className="dk-grid2 dk-u3-g3">
          <div className="dk-card">
            <h2>
              <Ico n="cash" />
              {dt('today.by_how')}
            </h2>
            {v.by_mode.map((x) => (
              <div key={x.mode_name} className="dk-kv">
                {/* ⚠️ 05 v1.0.50 S1 / QD-4: a wallet is its own line; ⚠️ 05 v1.0.74 QA16 NIT: a card always by its bank ("Card ·
                    Meezan"), one card method or several — Day 2 read "Card" where Day 1 split by bank */}
                {/* ⚠️ 05 v1.0.76 QA17-20: the "Card" word translated, the bank as named */}
                {x.kind === 'cash' ? dt('pay.cash') : x.kind === 'card' ? methodName({ mode_id: '', name: x.mode_name, kind: 'card' }) : x.mode_name}
                {x.to_verify !== undefined && (
                  <small className="dk-take__verify" data-unverified="">
                    {' · '}
                    <TText k="billing.desk.take_to_verify" v={{ amount: <Rs m={x.to_verify.amount_minor} />, n: <Num>{x.to_verify.count}</Num> }} />
                  </small>
                )}
                {x.change_minor > 0 ? (
                  <small>
                    · {dt('today.change')} <Rs m={x.change_minor} />
                  </small>
                ) : (
                  x.count !== null && (
                    <small>
                      · <Num>{x.count}</Num>
                    </small>
                  )
                )}
                <Money m={x.net_minor} />
              </div>
            ))}
            <div className="dk-kv dk-kv--b">
              {dt('bill.total')}
              <Money m={v.by_mode.reduce((a, x) => a + x.net_minor, 0)} />
            </div>
          </div>
          <div className="dk-card">
            <h2>
              <Ico n="percent" />
              {dt('today.disc')} · {dt('today.free')} · {dt('today.voids')}
            </h2>
            {(
              [
                ['today.disc', v.discounts.count, v.discounts.value_minor],
                ['today.free', v.free.count, v.free.value_minor],
                ['today.voids', v.voids.count, v.voids.value_minor],
                ['today.reopens', v.reopens.count, v.reopens.value_minor],
              ] as const
            ).map(([k, n, a]) => (
              <div key={k} className="dk-kv">
                {dt(k)}
                {n !== null && (
                  <small>
                    · <Num>{n}</Num>
                  </small>
                )}
                <Money m={a} />
              </div>
            ))}
            {/* ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line, with who approved them */}
            {v.returns !== undefined && v.returns.count > 0 && (
              <div className="dk-kv" data-returns-line>
                {fill(t('billing.report.returns'), { count: String(v.returns.count) })}
                {v.returns.approvers.length > 0 && <small> · {fill(t('billing.report.returns_approved'), { names: v.returns.approvers.join(', ') })}</small>}
                <Money m={v.returns.value_minor} />
              </div>
            )}
            {/* ⚠️ 05 v1.0.50 S5: wallet money marked Not received (a shortage on its shift; the bills stay paid) */}
            {v.not_received.count > 0 && (
              <div className="dk-kv" data-not-received-line>
                {t('desk.s5.wallet_not_received')}
                <small>
                  · <Num>{v.not_received.count}</Num>
                </small>
                <Money m={v.not_received.value_minor} />
              </div>
            )}
            {(v.not_received.by_charge ?? []).map((c) => (
              <div key={c.charge} className="dk-kv" data-not-received-by={c.charge}>
                {t(`billing.report.charge.${c.charge}`)}
                <small>
                  · <Num>{c.count}</Num>
                </small>
                <Money m={c.value_minor} />
              </div>
            ))}
            <button type="button" className="tk-btn tk-btn--block" onClick={() => p.onNavigate('/trail')}>
              <Ico n="trail" />
              {dt('today.see_trail')}
            </button>
          </div>
          <div className="dk-card dk-u3-span2">
            <h2>
              <Ico n="bill" />
              {dt('today.open_list')}
              <span className="tk-chip tk-chip--brand num">{v.open.rows.length}</span>
            </h2>
            <div className="dk-u3-two">
              {v.open.rows.map((b, i) => (
                <div key={`${b.identifier}-${i}`} className="dk-kv dk-u3-kv40">
                  <b dir="ltr">{idName(b.identifier)}</b>
                  <small>· {tm(b.opened_at)}</small>
                  {b.flagged && (
                    <Chip tone="danger" icon="clock">
                      {dt('today.open_long')}
                    </Chip>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="dk-card">
            <h2>
              <Ico n="user" />
              {dt('today.shifts')}
            </h2>
            {v.shifts.map((s, i) => (
              <div key={i} className="dk-kv">
                {s.name}
                {s.open && s.opened_at !== null ? (
                  <small>
                    · <DtText k="shell.ctx.shift" v={{ t: tm(s.opened_at) }} />
                  </small>
                ) : (
                  s.opened_at !== null &&
                  s.closed_at !== null && (
                    <small>
                      · <Tm>{`${clockText(s.opened_at, p.utcOffsetMs)} – ${clockText(s.closed_at, p.utcOffsetMs)}`}</Tm>
                    </small>
                  )
                )}
                {s.open ? (
                  <Chip tone="info">{dt('mgr.open_n', { n: '' })}</Chip>
                ) : (
                  s.variance_minor !== null &&
                  s.variance_minor !== 0 && (
                    <Chip tone={s.variance_minor < 0 ? 'danger' : 'warn'}>
                      {dt(s.variance_minor < 0 ? 'shift.short' : 'shift.over')} <Rs m={Math.abs(s.variance_minor)} />
                    </Chip>
                  )
                )}
                {/* ⚠️ 05 v1.0.54 R5-39: the shift's wallet not received — its own line, never in the cash difference */}
                {(s.not_received_minor ?? 0) > 0 && (
                  <Chip tone="danger">
                    <span data-shift-not-received>
                      {t('desk.s5.wallet_not_received')} <Rs m={s.not_received_minor ?? 0} />
                    </span>
                  </Chip>
                )}
              </div>
            ))}
            <div className="dk-kv">
              {dt('today.petty')}
              <small>
                · <Num>{v.petty.count}</Num>
              </small>
              <Money m={v.petty.value_minor} />
            </div>
            {/* ⚠️ 05 v1.0.57 P13 (R6-30): petty cash in, never "0 · Rs 0" while cash came in */}
            {v.petty_in !== undefined && v.petty_in.count > 0 && (
              <div className="dk-kv" data-petty-in>
                {t('desk.today.petty_in')}
                <small>
                  · <Num>{v.petty_in.count}</Num>
                </small>
                <Money m={v.petty_in.value_minor} />
              </div>
            )}
            {/* ⚠️ 05 v1.0.48 QB-7 (R2-8): the day's approved staff advances, under petty cash */}
            {v.advances.value_minor > 0 && (
              <div className="dk-kv">
                {t('desk.today.advances')}
                <Money m={v.advances.value_minor} />
              </div>
            )}
            {/* ⚠️ 05 v1.0.61 QA8-25: the returns given back and the cash to safe (a drop is not petty cash) */}
            {(v.given_back?.value_minor ?? 0) > 0 && (
              <div className="dk-kv" data-given-back>
                {t('desk.today.given_back')}
                <Money m={v.given_back!.value_minor} />
              </div>
            )}
            {(v.cash_to_safe?.count ?? 0) > 0 && (
              <div className="dk-kv" data-cash-to-safe>
                {t('desk.today.cash_to_safe')}
                <small>
                  · <Num>{v.cash_to_safe!.count}</Num>
                </small>
                <Money m={v.cash_to_safe!.value_minor} />
              </div>
            )}
          </div>
          {/* ⚠️ 14 v0.3 P-46 (picture 42): the suppliers' part, as on the X */}
          {v.suppliers !== undefined && (
            <div className="dk-card" data-today-suppliers="">
              <h2>
                <Ico n="cash" />
                {t('kh.day.title')}
              </h2>
              {supplierDayRows(v.suppliers).map((x) => (
                <div key={x.k} className={`dk-kv dk-kv--sup${x.change === true ? ' is-change' : ''}`} data-supplier-day={x.k}>
                  <div>
                    {x.text}
                    {x.sub !== undefined && (
                      <div>
                        <small>{x.sub}</small>
                      </div>
                    )}
                  </div>
                  {/* "8,900 → 9,000" reads in the language's own direction, so never the left-to-right figure class */}
                  <span className={x.change === true ? undefined : 'money num'}>{x.change === true ? <b>{x.amount}</b> : x.amount}</span>
                </div>
              ))}
            </div>
          )}
          {/* ⚠️ 12 v1.6 (QA 2026-12-21, R3-19 (3)): the X's Riders here too, as the Reports screen and the paper (05 DZ-4) */}
          {v.riders !== undefined && (
            <div className="dk-card" data-today-riders="">
              <h2>
                <Ico n="cash" />
                {t('billing.report.riders')}
              </h2>
              {v.riders.map((x, i) => (
                <div key={i} data-today-rider="">
                  <div className="dk-kv">
                    <b>{x.name}</b>
                    <small>· {fill(t('billing.report.rider.trips'), { trips: String(x.trips), delivered: String(x.delivered), back: String(x.came_back) })}</small>
                  </div>
                  {x.lines.map((l) => (
                    <div key={l.key} className="dk-kv">
                      {riderLineText(l)}
                      <Money m={l.minor} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {/* 12r §11.1 (QA R-34): the paper's DOOR PAYMENTS, as the Reports screen */}
          {v.door !== undefined && (
            <div className="dk-card" data-today-door="">
              <h2>
                <Ico n="cash" />
                {t('billing.report.door_payments')}
              </h2>
              {v.door.returned.count > 0 && (
                <div className="dk-kv">
                  {fill(t('billing.report.door_returned'), { n: String(v.door.returned.count) })}
                  <Money m={-v.door.returned.value_minor} />
                </div>
              )}
              {v.door.proved_later.map((x) => (
                <div key={x.mode_name} className="dk-kv">
                  {fill(t('billing.report.door_proved'), { mode: x.mode_name })}
                  <Money m={x.value_minor} />
                </div>
              ))}
            </div>
          )}
          <div className="dk-card">
            <h2>
              <Ico n="checkc" />
              {dt('today.fiscal')}
            </h2>
            {/* ⚠️ 05 v1.0.47 QA-13 (F42): not_required reads "Not needed" (never "0 sent" for a day PRA does not need) */}
            {v.fiscal.not_required > 0 && v.fiscal.acked === 0 && v.fiscal.pending === 0 && v.fiscal.rejected === 0 ? (
              <p>{t('desk.fiscal.not_needed')}</p>
            ) : (
              <p>
                <DtText k="today.fiscal_v" v={{ a: <Num>{v.fiscal.acked}</Num>, p: <Num>{v.fiscal.pending}</Num>, r: <Num>{v.fiscal.rejected}</Num> }} />
                {v.fiscal.not_required > 0 && ` · ${fill(t('desk.fiscal.not_needed_n'), { n: String(v.fiscal.not_required) })}`}
              </p>
            )}
          </div>
        </div>
      </>
    );
  return (
    <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
      <main className="dk-page dk-u3-col">
        <div className="dk-h">
          <Back onNavigate={p.onNavigate} />
          <div>
            <h1>{dt('today.title')}</h1>
            {v !== null && <DaySub v={v} />}
          </div>
          {/* ⚠️ 05 v1.0.83 QA21-F2a: a closed day is read-only here — its day report prints from Closed days */}
          {v?.closed === undefined && (
            <button type="button" className="tk-btn tk-btn--lg" aria-disabled={busy || !p.online} onClick={() => void print()}>
              <Ico n="print" />
              {dt('today.print')}
            </button>
          )}
        </div>
        {failed && <LoadFailed onRetry={() => void load()} />}
        {body}
      </main>
    </MgrRoot>
  );
}
