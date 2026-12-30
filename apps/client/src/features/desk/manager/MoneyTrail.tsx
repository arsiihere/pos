import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Chip, Ico, Money, Tm } from '../parts';
import { useRiderApp } from '../../staff/orders/delivery/shared/rider-app';
import { dt, type DeskKey } from '../i18n';
import { clockText } from '../format';
import { DESK_STRINGS } from '../strings.gen';
import { en, fill } from '../../../i18n/en';
import { t, type MessageKey } from '../../../i18n';
import { billLabel } from '../../../i18n/token-label';
import type { MoneyFlagRow } from '../data/types';
import type { TrailDay, TrailKind, TrailRow } from '../data/manager-types';
import { Back, LoadFailed, MgrRoot, dayLabel, loadFailed, reportLabel } from './parts';
import type { ReportProps } from './TodaySoFar';
import { reasonWithNote } from '../reason-note';

// 05 v1.0.43 DU-23 (frame MoneyTrail; gen/frames_mgr.py `trail`; CHANGES D-15, D-26): every money change of the day —
// time · what · bill · amount · reason · asked by (device) · approved by (device) — with its flags (05 v1.0.41 DB-15
// `money-flags`: after the bill printed, many reopens, large cash given, payment removed, refund) under "what",
// filters by kind (All · Flags · … · Service charge · …) and totals by person. The rows are GAPS G-4's read (no 05 row
// yet: FIXTURE in PHASE 1); a flag joins its row by bill and time.

type Filter = 'all' | 'flags' | TrailKind;
const FILTERS: Array<[Filter, DeskKey | MessageKey]> = [
  ['all', 'trail.all'],
  ['flags', 'trail.flags'],
  ['discount', 'trail.k.discount'],
  ['free', 'trail.k.free'],
  ['void', 'trail.k.void'],
  ['removed_after_check', 'desk.trail.removed_after_check'], // ⚠️ 05 v1.0.94 D7G-2
  ['reopen', 'trail.k.reopen'],
  ['return', 'trail.f.returns'],
  ['payment', 'trail.k.payment'],
  ['service', 'trail.f.service'], // ⚠️ 05 v1.0.48 QB-10: on AND off rows ("Service charge")
  ['advance', 'trail.f.advances'],
  ['diff', 'trail.k.diff'],
  ['drawer', 'trail.k.drawer'],
];
const KIND_KEY: Record<Exclude<TrailKind, 'take_over' | 'drop' | 'petty_out' | 'petty_in' | 'removed_after_check' | 'door_back' | 'rider_charge'>, DeskKey> = {
  discount: 'trail.k.discount',
  free: 'trail.k.free',
  void: 'trail.k.void',
  reopen: 'trail.k.reopen',
  payment: 'trail.k.payment',
  not_received: 'ver.not', // ⚠️ 05 v1.0.47 R-Q4 (F33): "Not received"
  service: 'trail.k.service',
  diff: 'trail.k.diff',
  drawer: 'trail.k.drawer',
  return: 'trail.f.returns',
  advance: 'trail.f.advances',
};
const FLAG_KEY: Record<MoneyFlagRow['flag'], DeskKey> = {
  after_print: 'trail.f.after_print',
  many_reopens: 'trail.f.reopens',
  large_tender: 'trail.f.big_given',
  payment_removed: 'trail.f.removed',
  refund: 'trail.f.returns',
};
/** ⚠️ 05 v1.0.79 QA18-10, ⚠️ 12r v0.12 DP-12 (QA R-35): a kind whose undo takes the money back: a free item, a rider's charge */
const isPair = (r: TrailRow): boolean => r.kind === 'free' || r.kind === 'rider_charge';
const isKey = (s: string): s is DeskKey => Object.hasOwn(DESK_STRINGS, s);
/** a filter's words: a desk key, else a shared message key */
const label = (k: DeskKey | MessageKey): string => (isKey(k) ? dt(k) : t(k));

/** ⚠️ 05 v1.0.80 QA19-18: "Petty cash out" / "Petty cash in" */
const pettyText = (k: 'petty_out' | 'petty_in'): string => t(k === 'petty_out' ? 'desk.sm4.petty_out' : 'desk.sm4.petty_in');

/** ⚠️ 05 v1.0.48 QB-10 (R2-13): "Service charge on" / "Service charge off" by the row */
function whatText(r: TrailRow): string {
  if (r.kind === 'take_over') return t('audit.action.bill_taken_over'); // ⚠️ 05 v1.0.50 S2
  if (r.kind === 'drop') return t('billing.shift.cash_to_safe'); // ⚠️ 05 v1.0.54 QA5-16 (R5-16)
  if (r.kind === 'petty_out' || r.kind === 'petty_in') return pettyText(r.kind); // ⚠️ 05 v1.0.80 QA19-18
  if (r.kind === 'removed_after_check') return t('desk.trail.removed_after_check'); // ⚠️ 05 v1.0.94 D7G-2
  // ⚠️ 12r v0.12 DP-12 (QA R-35)
  if (r.kind === 'not_received' && r.carried !== undefined) return r.carried;
  if (r.kind === 'door_back') return t('audit.action.door_payment_returned');
  if (r.kind === 'rider_charge') return t(r.on === false ? 'audit.action.door_payment_charge_lifted' : 'audit.action.door_payment_charged_to_rider');
  if (r.kind === 'service' && r.on === true) return t('desk.trail.sc_on');
  if (r.kind === 'free' && r.on === false) return t('desk.trail.comp_removed'); // ⚠️ 05 v1.0.76 QA17-14
  return dt(KIND_KEY[r.kind]);
}

/**
 * ⚠️ 05 v1.0.84 QA22-14: the subtitle names the day the trail shows — "Every money change · today: …" on the open day,
 * "· 11 Dec, closed: …" between a close and the next Start day ("· 12 Dec · DR-0003, closed" when two days share it)
 */
/** ⚠️ 05 v1.0.86 QA23-8: THE reason cell of a trail row — the reason in words, then the request's typed note
 *  ("Other · Guest left"); was the reason alone */
export function trailReason(r: Pick<TrailRow, 'reason' | 'note'>): string {
  const words = isKey(r.reason) ? dt(r.reason) : Object.hasOwn(en, r.reason) ? t(r.reason as MessageKey) : r.reason;
  return reasonWithNote(words, r.note); // ⚠️ 05 v1.0.88 QA23-8: THE join (reason-note.tsx)
}

export function trailSub(day: TrailDay | null): string {
  const d = day === null || !day.closed ? dt('trail.day_today') : fill(dt('trail.day_closed'), { d: day.z_no === undefined ? dayLabel(day.business_date) : `${dayLabel(day.business_date)} · ${reportLabel(day.z_no)}` });
  return fill(dt('trail.sub'), { day: d });
}

export function MoneyTrail(p: ReportProps) {
  const { data } = p;
  const [rows, setRows] = useState<TrailRow[] | null>(null);
  const [flags, setFlags] = useState<MoneyFlagRow[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [day, setDay] = useState<TrailDay | null>(null);
  const load = useCallback(async () => {
    const [r, f, td] = await Promise.all([data.moneyTrail(), data.moneyFlags(), data.trailDay?.()]);
    setDay(td?.ok === true ? td.data : null); // ⚠️ 05 v1.0.84 QA22-14
    setFailed(loadFailed(r)); // ⚠️ 05 v1.0.68 QA11-8: between days is no failure
    if (r.ok) {
      setRows(r.data);
      setAsOf(p.now());
    }
    setFlags(f.ok ? f.data : []);
  }, [data, p.now]);
  useEffect(() => void load(), [load]);

  const flagsOf = useMemo(() => {
    const m = new Map<string, MoneyFlagRow[]>();
    for (const f of flags) {
      const row = (rows ?? []).find((r) => r.bill_id !== null && r.bill_id === f.bill_id && r.at === f.at);
      if (row !== undefined) m.set(row.id, [...(m.get(row.id) ?? []), f]);
    }
    return m;
  }, [flags, rows]);
  // ⚠️ 05 v1.0.47 F33: a payment not received is a payment that came off the bill — the Payment removed filter keeps it
  const shown = (rows ?? []).filter((r) => (filter === 'all' ? true : filter === 'flags' ? flagsOf.has(r.id) : r.kind === filter || (filter === 'payment' && r.kind === 'not_received')));
  // ⚠️ 05 v1.0.65 QA10-18 (R10-18): By person keeps each kind apart — a removed payment and a cash short are different
  // money and are never netted into one figure ("Payment removed Rs 500 · Cash difference −Rs 33", was "Rs 467")
  const app = useRiderApp(); // ⚠️ 12r v0.12 SW-3
  const byPerson = useMemo(() => {
    const m = new Map<string, { n: number; kinds: Map<TrailRow['kind'], number> }>();
    // ⚠️ 05 v1.0.79 QA18-10 (lead ruling): a Comp removed counts under the person who gave that comp (its line), so the
    // pair nets in By person ("Zain · Free item Rs 0"), never "Zain Rs 110 · Sana −Rs 110"
    const compBy = new Map((rows ?? []).filter((r) => isPair(r) && r.on !== false && r.item !== undefined).map((r) => [r.item!, r.asked.name] as const));
    for (const r of rows ?? []) {
      const who = isPair(r) && r.on === false && r.item !== undefined ? (compBy.get(r.item) ?? r.asked.name) : r.asked.name;
      const x = m.get(who) ?? { n: 0, kinds: new Map<TrailRow['kind'], number>() };
      // ⚠️ 05 v1.0.50 QD-13 (R3-21): a service charge taken off counts against its add (on + off + on = one charge)
      // ⚠️ 05 v1.0.76 QA17-14: and a comp undone counts against the comp (Comp removed)
      const amount = (r.amount_minor ?? 0) * ((r.kind === 'service' || isPair(r)) && r.on === false ? -1 : 1);
      // ⚠️ 12r v0.12 DP-12 (QA R-35): one payment counts once, by the answer that stands; received in the end counts nothing
      if (r.stands !== false || (!app && r.carried === undefined)) x.kinds.set(r.kind, (x.kinds.get(r.kind) ?? 0) + amount);
      m.set(who, { n: x.n + 1, kinds: x.kinds });
    }
    // most entries first (the frame's order), then the day's order
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [rows, app]);
  const kindLabel = (k: TrailRow['kind']): string => {
    if (k === 'drop') return t('billing.shift.cash_to_safe'); // ⚠️ 05 v1.0.68 QA11 NIT: "Cash to safe", never the code "drop"
    // ⚠️ 12r v0.12 DP-12 (QA R-35): on its own line, never "Payment removed"
    if (k === 'not_received' && app) return dt('ver.not');
    if (k === 'door_back') return t('audit.action.door_payment_returned');
    if (k === 'rider_charge') return t('audit.action.door_payment_charged_to_rider');
    if (k === 'petty_out' || k === 'petty_in') return pettyText(k); // ⚠️ 05 v1.0.80 QA19-18: never the code
    const f = FILTERS.find(([x]) => x === k || (k === 'not_received' && x === 'payment'));
    return f === undefined ? k : label(f[1]);
  };

  return (
    <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
      <main className="dk-page">
        <div className="dk-main">
          <div className="dk-h">
            <Back onNavigate={p.onNavigate} />
            <div>
              <h1>{dt('trail.title')}</h1>
              <p>{trailSub(day)}</p>
            </div>
          </div>
          {failed && <LoadFailed onRetry={() => void load()} />}
          <div className="dk-filters">
            {FILTERS.map(([f, k]) => (
              <button key={f} type="button" className={f === filter ? 'is-sel' : ''} onClick={() => setFilter(f)}>
                {label(k)}
              </button>
            ))}
          </div>
          <div className="dk-u3-scroll">
            <table className="dk-tbl">
              <thead>
                <tr>
                  {(['trail.col.time', 'trail.col.what', 'trail.col.bill', 'trail.col.amount', 'trail.col.reason', 'trail.col.asked', 'trail.col.ok'] as const).map((k) => (
                    <th key={k}>{dt(k)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Tm>{clockText(r.at, p.utcOffsetMs)}</Tm>
                    </td>
                    <td>
                      <b>{whatText(r)}</b>
                      {(flagsOf.get(r.id) ?? []).map((f, i) => (
                        <Fragment key={i}>
                          <br />
                          <span className="dk-flag">⚑ {dt(FLAG_KEY[f.flag])}</span>
                        </Fragment>
                      ))}
                    </td>
                    {/* ⚠️ 05 v1.0.50 QD-13 (R3-21): an advance names who got it ("To Arsalan"), never "—" */}
                    <td dir={r.kind === 'advance' && r.to != null ? 'auto' : 'ltr'}>{r.kind === 'advance' && r.to != null ? fill(t('desk.trail.advance_to'), { name: r.to }) : (billLabel(r.bill) ?? '—')}</td>
                    {/* ⚠️ 05 v1.0.76 QA17-14: Comp removed takes the money back (−) */}
                    <td>{r.amount_minor === null ? '—' : <Money m={isPair(r) && r.on === false ? -r.amount_minor : r.amount_minor} />}</td>
                    <td>{trailReason(r)}</td>
                    <td>
                      <span className="who">
                        <b>{r.asked.name}</b>
                        <small>{r.asked.device}</small>
                      </span>
                    </td>
                    <td>
                      {r.approved !== null ? (
                        <span className="who">
                          <b>{r.approved.name}</b>
                          <small>{r.approved.device}</small>
                        </span>
                      ) : (
                        <Chip>{dt('trail.self')}</Chip>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="dk-side dk-u3-side420">
          <div className="dk-card">
            <h2>
              <Ico n="user" />
              {dt('trail.by_person')}
            </h2>
            {byPerson.map(([name, x]) => (
              <div key={name} data-person={name}>
                <div className="dk-kv">
                  {name}
                  <small>· {x.n}</small>
                </div>
                {[...x.kinds].map(([k, sum]) => (
                  <div key={k} className="dk-kv dk-u4-small" data-person-kind={k}>
                    {kindLabel(k)}
                    <Money m={sum} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </main>
    </MgrRoot>
  );
}
