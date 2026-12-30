import { piece } from '../../../i18n';
import { useCallback, useContext, useEffect, useState } from 'react';
import { ShellContext } from '../../staff/shell/hooks';
import { billingApi, type BillingTransport } from '../../billing/api';
import { ReportBody } from '../../billing/ReportsScreen';
import type { ZReportView } from '../../billing/contracts';
import { t } from '../../../i18n';
import { Chip, Money } from '../parts';
import { dt } from '../i18n';
import { money } from '../format';
import type { ClosedDayRow } from '../data/manager-types';
import { Back, closedDayLabel, LoadFailed, MgrRoot, followReport, reportLabel, loadFailed } from './parts';
import type { ReportProps } from './TodaySoFar';

// 05 v1.0.43 DU-22 (frame ClosedDays, "was Z reports"; gen/frames_mgr.py `closed_days`): one row per closed day —
// day, report no., sales, cash, card, cash difference, closed by, printed (§6.26 R-85 / R-93, newest first, cursor
// pages). A tap picks a day; its Printed cell prints it again (§6.22 PrintReport { z_report, ref_id: date }; R-87:
// only the latest report of a date).

export function ClosedDays(p: ReportProps) {
  const { data } = p;
  const [rows, setRows] = useState<ClosedDayRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (cursor: string | null) => {
      const r = await data.closedDays(cursor);
      setFailed(loadFailed(r)); // ⚠️ 05 v1.0.68 QA11-8: between days is no failure
      if (!r.ok) return;
      setAsOf(p.now());
      setNext(r.data.next_cursor);
      setRows((old) => {
        if (cursor === null || old === null) return r.data.rows;
        const seen = new Set(old.map((x) => x.z_no));
        const dates = new Set(old.map((x) => x.business_date));
        return [...old, ...r.data.rows.filter((x) => !seen.has(x.z_no)).map((x) => (dates.has(x.business_date) ? { ...x, latest: false } : x))];
      });
    },
    [data, p.now],
  );
  useEffect(() => void load(null), [load]);
  const print = async (row: ClosedDayRow) => {
    if (busy) return;
    if (!p.online) return p.toast({ text: t('tables.toast.needs_hub'), tone: 'warn' });
    if (!row.latest) return p.toast({ text: t('billing.report.older_z'), tone: 'warn' });
    setBusy(true);
    const r = await data.printDay(row.business_date);
    setBusy(false);
    followReport(r, p.toast, p.jobs); // ⚠️ 05 v1.0.71 QA13-13
  };
  const diff = (df: number) => (df === 0 ? <Chip tone="ok">0</Chip> : <Chip tone={df < 0 ? 'danger' : 'warn'}>{df < 0 ? money(df) : piece(`+${money(df)}`)}</Chip>);
  const printed = (row: ClosedDayRow) =>
    row.print === 'printed' ? (
      <Chip tone="ok" icon="print">
        ✓
      </Chip>
    ) : row.print === 'failed' ? (
      <Chip tone="danger" icon="warn">
        {dt('done.print_to')}
      </Chip>
    ) : row.print === 'waiting' ? (
      <Chip tone="info" icon="clock">
        …
      </Chip>
    ) : (
      <Chip icon="print">{dt('done.reprint')}</Chip>
    );
  return (
    <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
      <main className="dk-page dk-u3-col">
        <div className="dk-h">
          <Back onNavigate={p.onNavigate} />
          <div>
            <h1>{dt('days.title')}</h1>
            <p>{dt('days.sub')}</p>
          </div>
        </div>
        {failed && <LoadFailed onRetry={() => void load(null)} />}
        {rows !== null && (
          <div className="dk-u3-scroll">
            <table className="dk-tbl">
              <thead>
                <tr>
                  {(['days.col.day', 'days.col.no', 'days.col.net', 'days.col.cash', 'days.col.card', 'days.col.diff', 'days.col.by', 'days.col.print'] as const).map((k) => (
                    <th key={k}>{dt(k)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.z_no} className={i === sel ? 'is-sel' : undefined} onClick={() => setSel(i)}>
                    <td>
                      {/* ⚠️ 05 v1.0.84 QA22-8: two business days on one date — the day names its DR number ("12 Dec · DR-0003") */}
                      <b dir="ltr">{closedDayLabel({ ...r, shared: rows.some((o) => o.business_date === r.business_date && o.z_no !== r.z_no) })}</b>
                    </td>
                    <td className="mono" dir="ltr">
                      {reportLabel(r.z_no)}
                    </td>
                    <td>
                      <Money m={r.net_minor} />
                    </td>
                    <td>
                      <Money m={r.cash_minor} />
                    </td>
                    <td>
                      <Money m={r.card_minor} />
                    </td>
                    <td>{diff(r.diff_minor)}</td>
                    <td>{r.closed_by ?? '—'}</td>
                    <td>
                      <button type="button" className="dk-u3-cell" aria-disabled={busy || !p.online} onClick={() => void print(r)}>
                        {printed(r)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* ⚠️ 05 v1.0.65 QA10-17 (R10-17): a tapped closed day OPENS — its day report below the list (desk and phone) */}
            {/* ⚠️ 05 v1.0.74 QA16-1: the TAPPED row's report — by its DR number, never by its date (two closes on 8 Dec showed DR-0002 for DR-0001) */}
            {rows[sel] !== undefined && <DayReport key={rows[sel].z_no} business_date={rows[sel].business_date} z_no={rows[sel].z_no} utcOffsetMs={p.utcOffsetMs} />}
            {next !== null && (
              <button type="button" className="tk-btn tk-btn--block" onClick={() => void load(next)}>
                {t('billing.report.older')}
              </button>
            )}
          </div>
        )}
      </main>
    </MgrRoot>
  );
}

/** ⚠️ 05 v1.0.65 QA10-17: the selected closed day's report (the stored Z, `GET /queries/z-reports?business_date`);
 *  ⚠️ 05 v1.0.74 QA16-1: the one with this DR number (`z_no`) */
function DayReport({ business_date, z_no, utcOffsetMs }: { business_date: string; z_no: number; utcOffsetMs: number }) {
  // ⚠️ 05 v1.0.80 QA19-2: keyed on the shell's transport, never on the shell value — a new value (alerts, clock,
  // online) read the report again and drew it empty, so the list collapsed and the scroll jumped back to the top
  const api = useContext(ShellContext)?.api ?? null;
  const [z, setZ] = useState<ZReportView | null>(null);
  useEffect(() => {
    if (api === null) return;
    let live = true;
    setZ(null);
    void billingApi(api as unknown as BillingTransport)
      .zReportByNo(business_date, z_no)
      .then((r) => live && r.ok && setZ(r.data));
    return () => {
      live = false;
    };
  }, [api, business_date, z_no]);
  if (z === null) return null;
  return (
    <section className="dk-card" data-day-report={business_date} data-day-report-no={z_no}>
      <ReportBody report={z.report} names={z.staff_names} offset={utcOffsetMs} retry={null} />
    </section>
  );
}
