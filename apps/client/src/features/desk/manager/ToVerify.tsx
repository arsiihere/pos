import { useCallback, useEffect, useState } from 'react';
import { Chip, Ico, Money, Num, Tm } from '../parts';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { DtText, dt } from '../i18n';
import { clockText } from '../format';
import type { ToVerifyRow } from '../data/types';
import { Back, dayLabel, LoadFailed, MgrRoot, loadFailed } from './parts';
import { useVerifyAnswer, VerifyButtons, walletText } from './verify-answer';
import { useLiveReload, type ReportProps } from './TodaySoFar';
import { idName } from '../Rail';
import { listOrder, shownToVerify, type AnsweredHere } from '../data/to-verify-shown';

// 05 v1.0.43 DU-23 (frame ToVerify; gen/frames_more.py `to_verify`; CHANGES D-22): the wallet / bank payments taken
// on the QR (05 v1.0.41 DB-4 `GET /queries/to-verify`): time, bill, wallet, reference, amount, who took it, state;
// Matched (`VerifyPayment { verified }`) or Not received (`{ not_received, reason_code }`; ⚠️ 05 v1.0.50 S5: the hub
// marks the payment — a shortage on the shift that took it — and never reopens the bill) on the ones waiting. Unticked ones carry to tomorrow (never a day-close blocker). Offline: nothing sent (B12).

export function ToVerify(p: ReportProps) {
  const { data } = p;
  const [hubRows, setRows] = useState<ToVerifyRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const load = useCallback(async () => {
    const r = await data.toVerify('all');
    setFailed(loadFailed(r)); // ⚠️ 05 v1.0.68 QA11-8: between days is no failure
    if (r.ok) {
      setRows(r.data);
      setAsOf(p.now());
    }
  }, [data, p.now]);
  useEffect(() => void load(), [load]);
  useLiveReload(p.live, load);
  // ⚠️ 05 v1.0.90 QA25-5: the rows answered here — a carried one stays in its place with its result, like today's
  const [answered, setAnswered] = useState<ReadonlyMap<string, AnsweredHere>>(new Map());
  const rows = hubRows === null ? null : shownToVerify(hubRows, answered, listOrder);
  // ⚠️ 05 v1.0.47 QA-25 (F27, F28): Not received asks first (reason chips + note), never one tap
  // ⚠️ 05 v1.0.95 QA28-4a: the one answer (verify-answer.tsx), shared with Close the day's wallet row
  const v = useVerifyAnswer(p, { after: load, onAnswered: (row, outcome) => setAnswered((m) => new Map(m).set(row.payment_id, { row, outcome })) });
  // ⚠️ 05 v1.0.81 QA21-2: an earlier business day's payment still to verify stays here, named by its day, until ticked
  const waiting = (rows ?? []).filter((r) => r.state === 'unverified');
  const first = waiting[0]?.payment_id ?? null;
  const groups = new Map<string, { n: number; sum: number }>();
  for (const r of waiting) {
    const k = walletText(r);
    const x = groups.get(k) ?? { n: 0, sum: 0 };
    groups.set(k, { n: x.n + 1, sum: x.sum + r.amount_minor });
  }
  const total = waiting.reduce((a, r) => a + r.amount_minor, 0);
  const state = (r: ToVerifyRow) =>
    r.state === 'unverified' ? (
      <Chip tone="warn" icon="clock">
        {dt('ver.waiting')}
      </Chip>
    ) : r.state === 'verified' ? (
      <Chip tone="ok" icon="check">
        {dt('ver.matched')}
      </Chip>
    ) : (
      <Chip tone="danger" icon="x">
        {/* ⚠️ 12r v0.10 DP-12: who carries it */}
        {r.door?.charge == null ? dt('ver.not') : `${dt('ver.not')}: ${r.door.charge === 'rider' ? (r.door.rider_name ?? '—') : r.door.charge === 'cashier' ? (r.taken_by_name ?? '—') : t('dpay.ver.restaurant')}`}
      </Chip>
    );
  return (
    <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
      <main className="dk-page">
        <div className="dk-main">
          <div className="dk-h">
            <Back onNavigate={p.onNavigate} />
            <div>
              <h1>{dt('ver.title')}</h1>
              <p>{dt('ver.sub')}</p>
            </div>
          </div>
          {failed && <LoadFailed onRetry={() => void load()} />}
          <div className="dk-u3-scroll">
            <table className="dk-tbl">
              <thead>
                <tr>
                  {(['trail.col.time', 'trail.col.bill', 'ver.col.wallet', 'ver.col.ref', 'paid.col.amount', 'paid.col.by', 'ver.col.state', 'trail.col.what'] as const).map((k) => (
                    <th key={k}>{dt(k)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((r) => {
                  return (
                    <tr key={r.payment_id} className={r.payment_id === first ? 'is-sel' : undefined}>
                      <td>
                        <Tm>{clockText(r.recorded_at, p.utcOffsetMs)}</Tm>
                      </td>
                      <td dir="ltr">
                        {/* ⚠️ 05 v1.0.84 QA22-10: the earlier day's date is said once — "Token 2 · from 11 Dec", never
                            "Token 2 2026-12-11 · from 11 Dec" (the identifier's own date dropped when "from" names it) */}
                        <b>{idName(r.from_business_date !== undefined && r.identifier.endsWith(` ${r.from_business_date}`) ? r.identifier.slice(0, -(r.from_business_date.length + 1)) : r.identifier)}</b>
                        {r.from_business_date !== undefined && (
                          <small className="dk-ver-from">
                            {' · '}
                            <DtText k="ver.from" v={{ day: <Tm>{dayLabel(r.from_business_date)}</Tm> }} />
                          </small>
                        )}
                      </td>
                      <td>{walletText(r)}</td>
                      <td className="mono" dir="ltr">
                        {r.reference}
                      </td>
                      <td>
                        <Money m={r.amount_minor} />
                      </td>
                      <td>
                        {r.taken_by_name ?? '—'}
                        {r.door !== undefined && r.door.rider_name !== null && <small className="dk-ver-from"> · {fill(t('dpay.ver.rider'), { name: r.door.rider_name })}</small>}
                      </td>
                      <td className="dk-ver-state">{state(r)}</td>
                      <td>
                        {/* ⚠️ 05 v1.0.86 QA23-12, v1.0.88 QA24-17: the buttons' place and order (VerifyButtons) */}
                        <VerifyButtons row={r} v={v} online={p.online} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="dk-side dk-u3-side440">
          <div className="dk-card">
            <h2>
              <Ico n="qr" />
              {dt('ver.title')}
            </h2>
            {[...groups.entries()].map(([k, x]) => (
              <div key={k} className="dk-kv">
                {k}
                <small>· {x.n}</small>
                <Money m={x.sum} />
              </div>
            ))}
            <div className="dk-kv dk-kv--b">
              <DtText k="ver.total" v={{ n: <Num>{waiting.length}</Num>, m: '' }} />
              <Money m={total} />
            </div>
            <p>{dt('ver.carry')}</p>
          </div>
        </div>
      </main>
      {v.dialog}
    </MgrRoot>
  );
}
