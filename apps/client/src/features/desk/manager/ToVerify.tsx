import { useCallback, useEffect, useState } from 'react';
import { t } from '../../../i18n';
import { Chip, Ico, Money, Num, Tm, off } from '../parts';
import { DtText, dt, type DeskKey } from '../i18n';
import { clockText } from '../format';
import type { ToVerifyRow } from '../data/types';
import { Back, dayLabel, errText, LoadFailed, MgrRoot, NotReceivedDialog, loadFailed } from './parts';
import { useLiveReload, type ReportProps } from './TodaySoFar';
import type { NotReceivedReason } from '../../billing/contracts';
import { idName } from '../Rail';
import { listOrder, shownToVerify, type AnsweredHere } from '../data/to-verify-shown';

// 05 v1.0.43 DU-23 (frame ToVerify; gen/frames_more.py `to_verify`; CHANGES D-22): the wallet / bank payments taken
// on the QR (05 v1.0.41 DB-4 `GET /queries/to-verify`): time, bill, wallet, reference, amount, who took it, state;
// Matched (`VerifyPayment { verified }`) or Not received (`{ not_received, reason_code }`; ⚠️ 05 v1.0.50 S5: the hub
// marks the payment — a shortage on the shift that took it — and never reopens the bill) on the ones waiting. Unticked ones carry to tomorrow (never a day-close blocker). Offline: nothing sent (B12).

const WALLET_KEY: Record<NonNullable<ToVerifyRow['wallet']>, DeskKey> = { easypaisa: 'qr.w.easypaisa', jazzcash: 'qr.w.jazzcash', bank_raast: 'qr.w.bank' };
const walletText = (r: ToVerifyRow) => (r.wallet === null ? r.mode_name : dt(WALLET_KEY[r.wallet]));

export function ToVerify(p: ReportProps) {
  const { data } = p;
  const [hubRows, setRows] = useState<ToVerifyRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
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
  const [asking, setAsking] = useState<ToVerifyRow | null>(null);
  const answer = async (row: ToVerifyRow, outcome: { outcome: 'verified' } | { outcome: 'not_received'; reason_code: NotReceivedReason; note: string }) => {
    if (busy !== null || !p.online) return;
    setBusy(row.payment_id);
    const r = await data.verifyPayment(
      outcome.outcome === 'verified'
        ? { payment_id: row.payment_id, outcome: 'verified' }
        : { payment_id: row.payment_id, outcome: 'not_received', reason_code: outcome.reason_code, ...(outcome.note === '' ? {} : { note: outcome.note }) },
    );
    setAsking(null);
    if (r.ok) setAnswered((m) => new Map(m).set(row.payment_id, { row, outcome: outcome.outcome }));
    if (!r.ok) p.toast({ text: r.error.kind === 'api' && r.error.code === 'PERMISSION_DENIED' && r.error.details['reason'] === 'own_payment' ? t('errors.PERMISSION_DENIED') : errText(r.error), tone: 'warn' });
    await load();
    setBusy(null);
  };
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
        {dt('ver.not')}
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
                  const offNow = busy !== null || !p.online;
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
                      <td>{r.taken_by_name ?? '—'}</td>
                      <td className="dk-ver-state">{state(r)}</td>
                      <td>
                        {/* ⚠️ 05 v1.0.86 QA23-12: every row keeps the two buttons' room — an answered row's are hidden and
                            inert — so after Matched the next row's buttons stay under the finger; Not received apart */}
                        <span className={`dk-ver-acts${r.state === 'unverified' ? '' : ' is-done'}`} {...(r.state === 'unverified' ? {} : { 'aria-hidden': true })}>
                          {/* ⚠️ 05 v1.0.88 QA24-17: Not received at the start, Matched at the far end (as on the phone) */}
                          <button type="button" className="tk-btn dk-x-h48" {...off(offNow || r.state !== 'unverified')} tabIndex={r.state === 'unverified' ? undefined : -1} onClick={() => r.state === 'unverified' && !offNow && setAsking(r)}>
                            {dt('ver.not_btn')}
                          </button>
                          <button type="button" className="tk-btn tk-btn--ok dk-x-h48" {...off(offNow || r.state !== 'unverified')} tabIndex={r.state === 'unverified' ? undefined : -1} onClick={() => r.state === 'unverified' && void answer(r, { outcome: 'verified' })}>
                            <Ico n="check" />
                            {dt('ver.tick')}
                          </button>
                        </span>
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
      {asking !== null && (
        <NotReceivedDialog
          wallet={walletText(asking)}
          amount_minor={asking.amount_minor}
          taker={asking.taken_by_name}
          afterClose={asking.shift_closed === true}
          online={p.online}
          onCancel={() => setAsking(null)}
          onConfirm={(reason_code, note) => answer(asking, { outcome: 'not_received', reason_code, note })}
        />
      )}
    </MgrRoot>
  );
}
