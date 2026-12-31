import { language, piece } from '../../i18n';
import { seedName } from '../../i18n/seed-names';
import { supplierDayRows } from '../suppliers/day-rows';
import type { ReportDocInput } from '@pos/domain';
import { withShortDate } from '../../i18n/token-label';
import { riderLineText, riderMoneyLines } from './rider-lines';
import { defaultBillingSettings } from '@pos/events';
import { BILL_REOPEN_REASONS_READ, cardSlipDifferences, currencyExponent, reportRoundingShown, RETURN_REASONS } from '@pos/domain';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HubError } from '../../api/hub-admin';
import { t } from '../../i18n';
import { fill, type MessageKey } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { Ico } from '../alerts/ui';
import { dayText, shortDayText } from '../audit/days';
import { billText } from '../audit/labels';
import { dt } from '../desk/i18n';
import { useShell } from '../staff/shell/hooks';
import { billingApi } from './api';
import type { ZPrintView, ZReportView } from './contracts';
import { billingErrorKey, returnReasonKey } from './errors';
import { BIco } from './icons';
import { durationText, rateText, wholeAmount, wholeMoney } from './money';

// ⚠️ 05 v1.0.54 R5-17: the day report screens show whole rupees (a rounding row signed: "+1" / "−1")
const wholeSigned = (minor: number, code: string) => (minor > 0 ? piece(`+${wholeAmount(minor, code)}`) : minor < 0 ? piece(wholeAmount(minor, code)) : wholeAmount(minor, code));
import './styles';

// 05 v1.0.24 §8 "Reports" (X any time and the Z list, `view-reports`), §6.26 (R-83 field names of ReportDocInput;
// R-85: a Z is keyed by `z_no`, a date can have several, the list is newest `z_no` first, cursor-paged), §6.28
// (Retry fiscal now, `close-business-day`), B26 (plan §4.1 task 42, after hub task 26b; frames XReport, ZList,
// ZReport, ReportsTablet). Every figure is the hub's: the client formats, never sums (D47). Names from `staff_names`
// (H16-5: the report carries ids only); brought / carried forward as their rows (R-83 (5)), never a client total. Print
// (§6.22 PrintReport, hub task 27b, R-87): the X, or the Z of a date (its latest z_no); a Z also prints by itself when it
// is issued (26b's live print fold).

type Tab = 'x' | 'z';

function errText(e: HubError): string {
  if (e.kind === 'signed_out') return t('billing.shift.signed_out');
  if (e.kind !== 'api') return t('tables.toast.needs_hub');
  return t(billingErrorKey(e.code, e.details));
}

export const dateOf = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};

export function ReportsScreen() {
  const shell = useShell();
  const [tab, setTab] = useState<Tab>('x');
  return (
    <main className="b5-page b5-rep">
      <div className="row b5-rep-h">
        <div className="b5-seg" role="group" aria-label={t('billing.report.title')}>
          <button type="button" aria-pressed={tab === 'x'} onClick={() => setTab('x')}>
            <BIco name="bill" />
            {t('billing.report.tab_x')}
          </button>
          <button type="button" aria-pressed={tab === 'z'} onClick={() => setTab('z')}>
            <BIco name="clock" />
            {t('billing.report.tab_z')}
          </button>
        </div>
      </div>
      {tab === 'x' ? <XView key="x" offset={shell.clock.utcOffsetMs} onShowZ={() => setTab('z')} /> : <ZView key="z" offset={shell.clock.utcOffsetMs} />}
    </main>
  );
}

function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="col b5-stack">
      <div className="msg c-warn" role="alert">
        <Ico name="warn" />
        <span>{text}</span>
      </div>
      <button type="button" className="btn" onClick={onRetry}>
        {t('billing.shift.retry')}
      </button>
    </div>
  );
}

function XView({ offset, onShowZ }: { offset: number; onShowZ: () => void }) {
  const shell = useShell();
  const api = useMemo(() => billingApi(shell.api), [shell.api]);
  const [view, setView] = useState<{ report: ReportDocInput; staff_names: Record<string, string> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [closedDay, setClosedDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const answer = await api.xReport();
    if (answer.ok) {
      setView(answer.data);
      setErr(null);
      setClosedDay(false);
    } else if (answer.error.kind === 'api' && answer.error.code === 'BUSINESS_DAY_NOT_OPEN') {
      // no open day, so no X: the day's figures are its Z (review m4)
      setView(null);
      setClosedDay(true);
    } else setErr(errText(answer.error));
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  if (closedDay)
    return (
      <div className="col b5-stack">
        <p className="b5-note">{t('billing.report.no_open_day')}</p>
        <button type="button" className="btn" onClick={onShowZ}>
          {t('billing.report.see_z')}
        </button>
      </div>
    );
  if (view === null) return err === null ? null : <Failed text={err} onRetry={() => void load()} />;
  const r = view.report;
  const run = async () => {
        if (busy) return;
        setBusy(true);
        const answer = await api.retryFiscalNow();
        setBusy(false);
        if (!answer.ok) {
          shell.toasts.show({ text: errText(answer.error), tone: 'warn' });
          return;
        }
        shell.toasts.show({ text: fill(t('billing.report.retry_done'), { count: String(answer.data.pending_count) }), tone: 'ok' });
        await load();
      };
  const retry = shell.permissions.allowed('close-business-day') ? { busy, run: () => void run() } : null;
  return (
    <>
      <div className="row b5-rep-line">
        <span className="b5-note">{fill(t('billing.report.x_line'), { date: dayText(dateOf(r.business_date), 0), time: timeText(r.issued_at, offset), currency: r.currency_code })}</span>
        <span className="b5-dc__fill" />
        <PrintReportButton payload={{ doc: 'x_report' }} label="billing.report.print" primary onDayClosed={() => void load()} />
      </div>
      {err !== null && <Failed text={err} onRetry={() => void load()} />}
      <ReportBody report={r} names={view.staff_names} offset={offset} retry={retry} />
    </>
  );
}

interface ZState {
  rows: ZReportView[];
  next: string | null;
  selected: number;
}

function ZView({ offset }: { offset: number }) {
  const shell = useShell();
  const api = useMemo(() => billingApi(shell.api), [shell.api]);
  const [state, setState] = useState<ZState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reading = useRef(false);
  const more = useCallback(
    async (cursor: string | null) => {
      if (reading.current) return;
      reading.current = true;
      setBusy(true);
      const answer = await api.zReports(cursor);
      reading.current = false;
      setBusy(false);
      if (!answer.ok) {
        setErr(errText(answer.error));
        return;
      }
      setErr(null);
      // R-85: the hub's order (newest z_no first); a later page goes after the rows already shown
      setState((s) => {
        const kept = cursor === null ? [] : (s?.rows ?? []);
        const seen = new Set(kept.map((z) => z.z_no));
        return { rows: [...kept, ...answer.data.data.reports.filter((z) => !seen.has(z.z_no))], next: answer.data.next_cursor, selected: cursor === null ? 0 : (s?.selected ?? 0) };
      });
    },
    [api],
  );
  useEffect(() => {
    void more(null);
  }, [more]);
  // R-93: after Print the Z list of the printed date is read again (the row may be on a later page); its rows replace
  // theirs (the new job's state), the pick stays
  const reread = async (date: string) => {
    const answer = await api.zReportOf(date);
    if (!answer.ok) return;
    const fresh = new Map(answer.data.data.reports.map((z) => [z.z_no, z]));
    setState((s) => (s === null ? s : { ...s, rows: s.rows.map((z) => fresh.get(z.z_no) ?? z) }));
  };
  if (state === null) return err === null ? null : <Failed text={err} onRetry={() => void more(null)} />;
  const picked = state.rows[state.selected] ?? null;
  return (
    <div className="b5-rep-z">
      <section className="b5-wl">
        <div className="b5-wl__h">
          <h1>{t('billing.report.z_title')}</h1>
          <span className="b5-note">{t('billing.report.newest_first')}</span>
        </div>
        <div className="b5-wl__b">
          {state.rows.length === 0 && <p className="b5-note">{t('billing.report.no_z')}</p>}
          {state.rows.map((z, i) => (
            <button key={z.z_no} type="button" className={i === state.selected ? 'b5-zl is-sel' : 'b5-zl'} aria-pressed={i === state.selected} onClick={() => setState({ ...state, selected: i })}>
              <span className="z">{zNo(z.z_no)}</span>
              <span>
                <b>{dayText(dateOf(z.business_date), 0)}</b>
                <span>{fill(t('billing.report.z_row'), { count: String(z.report.sales.invoice_count), time: timeText(z.report.issued_at, offset) })}</span>
                {/* R-93: whether this Z printed (no line once retention removed the job) */}
                {zLine(z)}
              </span>
              <span className="v">
                {wholeMoney(z.report.net_after_credits_minor, z.report.currency_code)}
                <small>{t('billing.report.net')}</small>
              </span>
              <BIco name="chev" />
            </button>
          ))}
          {err !== null && <Failed text={err} onRetry={() => void more(state.next)} />}
          {state.next !== null && (
            <button type="button" className="btn" disabled={busy} aria-disabled={busy} onClick={() => void more(state.next)}>
              {t('billing.report.older')}
            </button>
          )}
        </div>
      </section>
      {picked !== null && (
        <div className="col b5-stack">
          <div className="row b5-rep-line">
            <span className="b5-note">
              {fill(t('billing.report.z_line'), { z: zNo(picked.z_no), date: dayText(dateOf(picked.business_date), 0), time: timeText(picked.report.issued_at, offset), currency: picked.report.currency_code })}
            </span>
            <span className="b5-dc__fill" />
            {/* R-87 (1): a Z prints by its date, which prints that date's latest z_no; an older Z of the same date cannot */}
            {state.rows.findIndex((z) => z.business_date === picked.business_date) === state.selected ? (
              <PrintReportButton payload={{ doc: 'z_report', ref_id: picked.business_date }} label="billing.report.print" primary onPrinted={() => void reread(picked.business_date)} />
            ) : (
              <span className="b5-note">{t('billing.report.older_z')}</span>
            )}
          </div>
          <ReportBody report={picked.report} names={picked.staff_names} offset={offset} retry={null} />
        </div>
      )}
    </div>
  );
}

/** §6.22 PrintReport (R-87): one tap, one job; a lost reply is resent with the same command_id (no second print). */
export function PrintReportButton({
  payload,
  label,
  primary,
  onDayClosed,
  onPrinted,
}: {
  payload: { doc: 'x_report' } | { doc: 'z_report'; ref_id: string };
  label: MessageKey;
  primary?: boolean;
  /** R-87 (4): the X of a day closed meanwhile is refused BUSINESS_DAY_NOT_OPEN; the X view reads again */
  onDayClosed?: () => void;
  /** R-93: the hub took the print (a job was written or none could be): the Z's print state is read again */
  onPrinted?: () => void;
}) {
  const shell = useShell();
  const api = useMemo(() => billingApi(shell.api), [shell.api]);
  const [busy, setBusy] = useState(false);
  const print = async () => {
    if (busy) return;
    if (!shell.online) {
      shell.toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
      return;
    }
    setBusy(true);
    const answer = await api.printReport(payload);
    setBusy(false);
    if (!answer.ok) {
      const closed = answer.error.kind === 'api' && answer.error.code === 'BUSINESS_DAY_NOT_OPEN';
      shell.toasts.show({ text: closed ? t('billing.report.print_no_day') : errText(answer.error), tone: 'warn' });
      if (closed) onDayClosed?.();
      return;
    }
    shell.toasts.show(
      answer.data.printed && answer.data.printer_name !== null
        ? { text: fill(t('billing.report.printed'), { printer: answer.data.printer_name }), tone: 'ok' }
        : { text: t('billing.report.not_printed'), tone: 'warn' },
    );
    onPrinted?.();
  };
  return (
    <button type="button" className={primary === true ? 'btn btn--primary' : 'btn'} disabled={busy} aria-disabled={busy || !shell.online} onClick={() => void print()}>
      <BIco name="printer" />
      {t(label)}
    </button>
  );
}

/** R-93 (§8 Day close / Reports, §6.26 `print`): the Z's print line; null for 'expired' (retention removed the job). */
export function zPrintLine(print: ZPrintView | null): { text: string; tone: 'c-ok' | 'c-warn' | 'c-danger' | 'c-info' } | null {
  if (print === null || print.state === 'cancelled') return { text: t('billing.zprint.none'), tone: 'c-warn' };
  const printer = print.printer_name;
  switch (print.state) {
    case 'printed':
      return { text: printer === null ? t('billing.zprint.printed_plain') : fill(t('billing.zprint.printed'), { printer }), tone: 'c-ok' };
    case 'failed':
      return { text: printer === null ? t('billing.zprint.failed_plain') : fill(t('billing.zprint.failed'), { printer }), tone: 'c-danger' };
    case 'waiting':
    case 'printing':
      return { text: printer === null ? t('billing.zprint.printing') : fill(t('billing.zprint.printing_on'), { printer }), tone: 'c-info' };
    default:
      return null;
  }
}

/** R-93: a Z print the hub may still move on (03c retries a failed job). */
export const zPrintPending = (print: ZPrintView | null): boolean => print !== null && (print.state === 'waiting' || print.state === 'printing' || print.state === 'failed');

export const zNo = (n: number) => fill(t('billing.report.z_no'), { no: String(n).padStart(4, '0') });

/** The discount reasons' labels (settings, else the built-in ones). */
function useDiscountLabels(code: string): Map<string, string> {
  const shell = useShell();
  const json = useSyncExternalStore(shell.config.subscribe, () => JSON.stringify((shell.config.snapshot() as { billing?: { discount_reasons?: unknown } } | null)?.billing?.discount_reasons ?? null));
  return useMemo(() => {
    const list = JSON.parse(json) as Array<{ code: string; label: string }> | null;
    const source = Array.isArray(list) ? list : defaultBillingSettings({ currency_code: code, currency_exponent: currencyExponent(code) ?? 2 }).discount_reasons;
    return new Map(source.map((x) => [x.code, x.label]));
  }, [json, code]);
}

// ⚠️ 05 v1.0.41 DB-28: + payment_not_received; ⚠️ 05 v1.0.50 S5: retired, still read on an old day (R29)
const CREDIT_REASONS = new Set<string>(BILL_REOPEN_REASONS_READ);
// ⚠️ 05 v1.0.41 DB-31, DB-12: a return's partial credit counts under its return reason (RETURN_REASONS)
// ⚠️ 12 v1.6 (QA) R3-13 (5): every return reason, the delivery ones too (the desk sheet's RETURN_REASON_CODES leaves them out)
const RETURN_REASON_SET = new Set<string>(RETURN_REASONS);
/** A credit's reason as staff read it: a reopen reason, else a return reason, else the hub's code as is. */
function creditReasonText(code: string): string {
  if (CREDIT_REASONS.has(code)) return t(`billing.report.credit_reason.${code}` as MessageKey);
  if (RETURN_REASON_SET.has(code)) return t(returnReasonKey(code as (typeof RETURN_REASONS)[number]));
  return code;
}
const VOID_KEYS: Record<string, MessageKey> = {
  wastage: 'void.disposition.wastage',
  staff_meal: 'void.disposition.staff_meal',
  moved: 'void.disposition.moved',
  other: 'void.disposition.other',
};
const PETTY_KEYS: Record<string, MessageKey> = { advance: 'billing.petty.kind_advance', out: 'billing.petty.kind_out', in: 'billing.petty.kind_in' };
/** The hub's `signoff_state` strings (report.ts SIGNOFF_LABEL); an unknown one shows as is, never as "within". */
const SIGNOFF: Partial<Record<string, { key: MessageKey; tone: string }>> = {
  'pending sign-off': { key: 'billing.report.signoff_pending', tone: 'c-warn' },
  approved: { key: 'billing.report.signoff_approved', tone: 'c-ok' },
  disputed: { key: 'billing.report.signoff_disputed', tone: 'c-danger' },
};

/** ⚠️ QA P9-60 (Urdu round): the value box reads left to right; a text with an Urdu word in it ("2 bills · 2,990") is one piece of
 *  its own, or the count stood right before the amount and read as 22,990 */
function Row({ k, v, cls, children }: { k: ReactNode; v?: ReactNode; cls?: 'ind' | 'b' | 'rnd'; children?: ReactNode }) {
  return (
    <div className={cls === undefined ? 'b5-rr' : `b5-rr ${cls}`}>
      <span>{k}</span>
      {children ?? <span className="v">{typeof v === 'string' ? piece(v) : v}</span>}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon: 'bill' | 'cash' | 'card' | 'clock' | 'wallet' | 'split'; children: ReactNode }) {
  return (
    <section className="b5-rc">
      <h3>
        <BIco name={icon} />
        {title}
      </h3>
      {children}
      <div className="b5-rc__end" />
    </section>
  );
}

/** One report (X or Z): the four KPIs and the cards in the frames' order (CHANGES.md D-12). */
export function ReportBody({ report: r, names, offset, retry }: { report: ReportDocInput; names: Record<string, string>; offset: number; retry: { busy: boolean; run: () => void } | null }) {
  const code = r.currency_code;
  const amt = (m: number) => wholeAmount(m, code);
  const cardSlip = cardSlipDifferences(r);
  const neg = (m: number) => (m === 0 ? amt(0) : `−${amt(m)}`); // ⚠️ R5-46: one minus sign
  const name = (id: string | null) => (id === null ? '—' : (names[id] ?? '—'));
  const discountLabel = useDiscountLabels(code);
  const day = (iso: string) => shortDayText(dateOf(iso), 0);
  /** Urdu: "7 March" is one piece and never broken over two lines */
  const shiftDay = (d: string) => (language() === 'ur' ? piece(day(d).replace(/ /g, '\u00a0')) : day(d));
  const variance = (v: number) => (v === 0 ? t('billing.shift.exact') : fill(t(v < 0 ? 'billing.shift.short' : 'billing.shift.over'), { amount: amt(Math.abs(v)) }));
  const f = r.fiscal;
  const fiscalKpi = f.rejected > 0 ? fill(t('billing.report.kpi_rejected'), { count: String(f.rejected) }) : f.pending > 0 ? fill(t('billing.report.kpi_waiting'), { count: String(f.pending) }) : f.acked === 0 ? t('billing.report.kpi_none_required') : t('billing.report.kpi_all_sent'); // ⚠️ 05 v1.0.72 QA14 NIT: nothing sent, nothing to send
  return (
    <>
      <div className="b5-kpis">
        <div className="b5-kpi hero">
          <span>{t('billing.report.net_after_credits')}</span>
          <b>{wholeMoney(r.net_after_credits_minor, code)}</b>
          <small>{r.kind === 'x' ? t('billing.report.so_far') : zNo(r.z_no ?? 0)}</small>
        </div>
        {/* ⚠️ 05 v1.0.37 §6.26 (6) (QA-R2 BUG-20): one meaning — Bills = customer bills (a split bill once), the
            average is per bill; the invoices (one per closed split) are named as invoices, under it */}
        <div className="b5-kpi">
          <span>{t('billing.report.bills_k')}</span>
          <b>{r.bills.count}</b>
          <small>
            {fill(t(r.sales.invoice_count === 1 ? 'billing.report.invoices_one' : 'billing.report.invoices_n'), { count: String(r.sales.invoice_count) })} ·{' '}
            {fill(t(r.credits.count === 1 ? 'billing.report.credit_notes_one' : 'billing.report.credit_notes'), { count: String(r.credits.count) })}
          </small>
        </div>
        <div className="b5-kpi">
          <span>{t('billing.report.average')}</span>
          <b>{wholeMoney(r.bills.average_minor, code)}</b>
          <small>{t('billing.report.per_bill')}</small>
        </div>
        <div className="b5-kpi">
          <span>{t('billing.report.fiscal')}</span>
          <b className="b5-kpi__s">{fiscalKpi}</b>
          <small>{fill(t('billing.report.kpi_fiscal_sub'), { acked: String(f.acked), rejected: String(f.rejected) })}</small>
        </div>
      </div>
      <div className="b5-rep-grid">
        <div className="col b5-stack">
          <Card title={t('billing.report.sales')} icon="bill">
            <Row k={t('billing.report.gross')} v={amt(r.sales.gross_minor)} />
            <Row k={fill(t('billing.report.discounts'), { count: String(r.sales.discounts.count) })} v={neg(r.sales.discounts.value_minor)} />
            {r.sales.discounts.by_reason.map((d) => (
              <Row key={d.reason_code} cls="ind" k={`${seedName(discountLabel.get(d.reason_code) ?? d.reason_code)} · ${d.count}`} v={neg(d.value_minor)} />
            ))}
            {/* §6.26: who asked and who approved each discount (method from the audit fold, R-83 (3)) */}
            {r.sales.discounts.entries.map((d, i) => (
              <Row
                key={`d${i}`}
                cls="ind"
                k={d.approver_staff_id === null ? fill(t('billing.report.by_direct'), { name: name(d.requester_staff_id) }) : fill(t('billing.report.by_approved'), { name: name(d.requester_staff_id), approver: name(d.approver_staff_id) })}
                v={neg(d.value_minor)}
              />
            ))}
            {/* ⚠️ 05 v1.0.70 QA12-10: Net sales (items) — the items after discount — then the service charge (order only) */}
            <Row cls="b" k={t('billing.report.net_sales')} v={amt(r.sales.net_minor)} />
            {/* ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2): delivery charges their own row, as on the paper */}
            {(r.sales.delivery_charge_minor ?? 0) !== 0 && <Row k={t('billing.report.delivery_charges')} v={amt(r.sales.delivery_charge_minor!)} />}
            <Row k={t('billing.report.service_charge')} v={amt(r.sales.service_charge_minor)} />
            {/* R-83 (2): one row per (key, rate, label), never merged */}
            {r.sales.taxes.map((x) => (
              <Row key={`${x.tax_code}|${x.tax_profile_id}|${x.payment_class}|${x.rate_bp}|${x.label}`} k={`${x.label} · ${rateText(x.rate_bp)} · ${t(x.payment_class === 'cash' ? 'billing.report.class_cash' : 'billing.report.class_digital')}`} v={amt(x.tax_minor)} />
            ))}
            {/* ⚠️ 05 v1.0.74 QA16-9: what the rows shown leave to the Total (DR-0002 showed +1 and read 3,466 ≠ 3,465) */}
            <Row cls="rnd" k={t('billing.report.rounding')} v={wholeSigned(reportRoundingShown(r.sales, currencyExponent(code)), code)} />
            <Row cls="b" k={t('billing.report.total')} v={amt(r.sales.total_minor)} />
            <Row k={fill(t('billing.report.credits'), { count: String(r.credits.count) })} v={neg(r.credits.value_minor)} />
            {r.credits.by_reason.map((c) => (
              <Row key={c.reason_code} cls="ind" k={`${creditReasonText(c.reason_code)} · ${c.count}`} v={neg(c.value_minor)} />
            ))}
            {r.full_refunds.count > 0 && <Row cls="ind" k={fill(t('billing.report.full_refunds'), { count: String(r.full_refunds.count) })} v={neg(r.full_refunds.value_minor)} />}
            {/* ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line, by approving manager (absent: none) */}
            {r.returns !== undefined && (
              <>
                <Row k={<span data-returns>{fill(t('billing.report.returns'), { count: String(r.returns.count) })}</span>} v={neg(r.returns.value_minor)} />
                {r.returns.approvers.map((a) => (
                  <Row key={`ret${a.approver_staff_id}`} cls="ind" k={fill(t('billing.report.returns_by'), { name: name(a.approver_staff_id), count: String(a.count) })} v={neg(a.value_minor)} />
                ))}
              </>
            )}
            <Row cls="b" k={t('billing.report.net_after_credits')} v={amt(r.net_after_credits_minor)} />
          </Card>
        </div>
        <div className="col b5-stack">
          <Card title={t('billing.report.payments')} icon="card">
            {r.payments_by_mode.map((p) =>
              p.out_minor === 0 && p.change_minor === 0 ? (
                <Row key={p.mode_name} k={seedName(p.mode_name)} v={amt(p.in_minor)} />
              ) : (
                <Fragment key={p.mode_name}>
                  <Row k={fill(t('billing.report.mode_in'), { mode: seedName(p.mode_name) })} v={amt(p.in_minor)} />
                  {p.out_minor > 0 && <Row cls="ind" k={fill(t('billing.report.mode_back'), { mode: seedName(p.mode_name) })} v={neg(p.out_minor)} />}
                </Fragment>
              ),
            )}
            {/* ⚠️ 05 v1.0.73 QA15-17 (MINOR): the change given is a memo after the payment lines — "in" is already net of it,
                so it never sits among the lines as if it added ("Cash · change given 1,521" unsigned) */}
            {r.payments_by_mode
              .filter((p) => p.change_minor > 0)
              .map((p) => (
                <Row key={`c${p.mode_name}`} cls="ind" k={fill(t('billing.report.mode_change'), { mode: seedName(p.mode_name) })} v={amt(p.change_minor)} />
              ))}
            {/* review m6: takings by taker under their own heading (Q10) */}
            {r.takings_by_taker.length > 0 && <Row k={t('billing.report.by_taker')} v="" />}
            {/* ⚠️ 05 v1.0.71 QA13-20: a give-back counts against who paid it out — what they took, then their cash back on
                its own line (never netted silently) */}
            {r.takings_by_taker.map((x) => (
              <Fragment key={x.staff_id}>
                <Row cls="ind" k={name(x.staff_id)} v={amt(x.amount_minor + (x.out_minor ?? 0))} />
                {(x.out_minor ?? 0) > 0 && <Row cls="ind" k={fill(t('billing.report.taker_cash_back'), { name: name(x.staff_id) })} v={amt(-(x.out_minor ?? 0))} />}
              </Fragment>
            ))}
            {/* §6.26, R-83 (5): rows by mode and staff only; no client total (D47) — none at all reads 0.00 */}
            {/* ⚠️ 05 v1.0.68 QA11-6 (R11-6): the carried bills, count + money (the same carried list) — never 0 when bills were carried */}
            <Row k={t('billing.report.brought_forward')} v={forwardText(r.brought_bills, r.brought_forward.length, amt)} />
            {r.brought_forward.map((x, i) => (
              <Row key={`b${i}`} cls="ind" k={`${seedName(x.mode_name)} · ${name(x.staff_id)}`} v={amt(x.amount_minor)} />
            ))}
            <Row k={t('billing.report.carried_forward')} v={forwardText(r.carried_bills, r.carried_forward.length, amt)} />
            {r.carried_forward.map((x, i) => (
              <Row key={`c${i}`} cls="ind" k={`${seedName(x.mode_name)} · ${name(x.staff_id)}`} v={amt(x.amount_minor)} />
            ))}
          </Card>
          {/* ⚠️ 05 v1.0.119 CD-1 (QA R-85): a card difference of the close, in the words of Close the day; in no sum, absent when none */}
          {cardSlip.length > 0 && (
            <div data-card-slip="">
              <Card title={t('billing.report.card_slip')} icon="card">
                {cardSlip.map((c) => (
                  <Fragment key={c.mode_id}>
                    {cardSlip.length > 1 && <Row k={seedName(c.name)} v="" />}
                    <Row k={t('billing.card_check.typed')} v={amt(c.slip_minor)} />
                    <Row k={t('billing.card_check.pos')} v={amt(c.ours_minor)} />
                    <Row cls="b" k={dt(c.difference_minor < 0 ? 'shift.short' : 'shift.over')} v={amt(Math.abs(c.difference_minor))} />
                  </Fragment>
                ))}
              </Card>
            </div>
          )}
          <Card title={t('billing.report.shifts')} icon="cash">
            {r.shifts.map((s, i) => {
              const state: { key: MessageKey; tone: string } | { text: string; tone: string } = s.skipped
                ? { key: 'billing.report.skipped' as MessageKey, tone: 'c-mute' }
                : s.counted_minor === null
                  ? { key: 'billing.report.open' as MessageKey, tone: 'c-ok' }
                  : s.signoff_state === null
                    ? { key: 'billing.report.within' as MessageKey, tone: 'c-mute' }
                    : (SIGNOFF[s.signoff_state] ?? { text: s.signoff_state, tone: 'c-warn' });
              const what = s.skipped
                ? t('billing.report.skipped_count')
                : s.counted_minor === null
                  ? fill(t('billing.report.shift_open'), { float: amt(s.float_minor) })
                  : fill(t('billing.report.shift_counted'), { expected: s.expected_minor === null ? '—' : amt(s.expected_minor), counted: amt(s.counted_minor), variance: variance(s.variance_minor ?? 0) });
              return (
                <Row
                  key={`${s.staff_id}${i}`}
                  k={
                    <>
                      {/* ⚠️ 05 v1.0.62 QA9-20 (R9-20): the name with the shift's times — two shifts of one person apart */}
                      <span data-shift-who>
                        <b>{name(s.staff_id)}</b>
                        {s.opened_at !== undefined && ` · ${fill(t('billing.report.shift_times'), { from: timeText(s.opened_at, offset), to: s.closed_at == null ? t('billing.report.shift_now') : timeText(s.closed_at, offset) })}`}
                      </span>{' '}
                      · {what}
                      {/* ⚠️ 05 v1.0.54 R5-39: the wallet not received, its own line — never in expected cash */}
                      {(s.not_received_minor ?? 0) > 0 && (
                        <span data-shift-not-received>
                          {' · '}
                          {t('desk.s5.wallet_not_received')} {amt(s.not_received_minor ?? 0)}
                        </span>
                      )}
                    </>
                  }
                >
                  <span>
                    <span className={`st ${state.tone}`}>{'key' in state ? t(state.key) : state.text}</span>
                  </span>
                </Row>
              );
            })}
            {/* ⚠️ 05 v1.0.59 QA7-1 (R7-1): a closed shift's After close lines — the manager who marked it is the sign-off */}
            {r.shifts.flatMap((s, i) =>
              (s.after_close ?? []).map((a, j) => (
                <Row key={`ac${i}-${j}`} cls="ind" k={<span data-after-close>{fill(t(a.amount_minor < 0 ? 'billing.report.after_close_off' : 'billing.report.after_close'), { name: name(s.staff_id), mode: a.mode_name, by: a.by_staff_id === undefined ? '—' : name(a.by_staff_id) })}</span>} v={a.amount_minor < 0 ? `+${amt(-a.amount_minor)}` : neg(a.amount_minor)} />
              )),
            )}
            {r.variance_signoffs.length > 0 && <Row k={t('billing.report.signoffs')} v="" />}
            {r.variance_signoffs.map((x, i) => (
              <Row
                key={`s${i}`}
                cls="ind"
                k={`${name(x.staff_id)} · ${shiftDay(x.shift_date)} · ${wholeSigned(x.amount_minor, code)}`}
                v={`${fill(t(x.outcome === 'approved' ? 'billing.report.signed_approved' : 'billing.report.signed_disputed'), { name: name(x.approver_staff_id) })} · ${timeText(x.at, offset)}`}
              />
            ))}
            <Row k={t('billing.report.pending_signoffs')} v={String(r.pending_signoffs.length)} />
            {r.pending_signoffs.map((x, i) => (
              <Row key={`p${i}`} cls="ind" k={`${name(x.staff_id)} · ${shiftDay(x.shift_date)}`} v={wholeSigned(x.amount_minor, code)} />
            ))}
          </Card>
        </div>
        <div className="col b5-stack">
          <Card title={t('billing.report.fiscal')} icon="clock">
            <Row k={t('billing.report.acked')} v={String(f.acked)} />
            <Row k={t('billing.report.pending')} v={String(f.pending)} />
            <Row k={t('billing.report.rejected')} v={String(f.rejected)} />
            <Row k={t('billing.report.not_required')} v={String(f.not_required)} />
            {((retry !== null && f.pending > 0) || f.rejected > 0) && (
              <div className="b5-rr b5-rep-act">
                {retry !== null && f.pending > 0 ? (
                  <button type="button" className="btn" disabled={retry.busy} aria-disabled={retry.busy} onClick={retry.run}>
                    <Ico name="sync" />
                    {t('billing.report.retry')}
                  </button>
                ) : (
                  <span />
                )}
                {f.rejected > 0 && <span className="b5-note">{t('billing.report.rejected_note')}</span>}
              </div>
            )}
          </Card>
          {r.kind === 'x' && (
            <Card title={t('billing.report.open_bills')} icon="split">
              <Row k={t('billing.report.open_now')} v={String(r.open_bills.length)} />
              {/* ⚠️ 05 v1.0.40 DG-12 (B10): every open bill of §6.2 (count = rows), the long-open ones marked */}
              {r.open_bills.map((b, i) => (
                <Row key={`b${i}`} k={t(b.flagged ? 'billing.report.open_too_long' : 'billing.report.open_one')} v={`${withShortDate(b.identifier)} · ${durationText(b.open_minutes)}`} />
              ))}
              {r.carried_over.map((c, i) => (
                <Row key={`o${i}`} k={t(c.carried_in ? 'billing.report.carried_in' : 'billing.report.carried_over')} v={billText(c.label) ?? c.label} />
              ))}
            </Card>
          )}
          {r.kind === 'z' && r.carried_over.length > 0 && (
            <Card title={t('billing.report.carried')} icon="split">
              {r.carried_over.map((c, i) => (
                <Row key={`o${i}`} k={t(c.carried_in ? 'billing.report.carried_in' : 'billing.report.carried_over')} v={billText(c.label) ?? c.label} />
              ))}
            </Card>
          )}
          <Card title={t('billing.petty.title')} icon="wallet">
            {r.petty_cash.map((p, i) => (
              <Row key={`p${i}`} k={`${PETTY_KEYS[p.kind] === undefined ? p.kind : t(PETTY_KEYS[p.kind])} · ${seedName(p.category_name)}`} v={amt(p.amount_minor)} />
            ))}
            {/* ⚠️ 05 v1.0.61 QA8-25: the day's drops to the safe (not petty cash; absent on a Z stored before v1.0.41) */}
            {r.cash_to_safe !== undefined && r.cash_to_safe.count > 0 && <Row k={t('billing.drop.title')} v={`${r.cash_to_safe.count} · ${amt(r.cash_to_safe.amount_minor)}`} />}
            {r.open_advances.map((a, i) => (
              <Row key={`a${i}`} k={t('billing.report.open_advances')} v={`${name(a.staff_id)} · ${amt(a.amount_minor)} · ${durationText(a.age_minutes)}`} />
            ))}
          </Card>
          {/* ⚠️ 14 v0.3 P-46 (row M-2) */}
          {r.suppliers !== undefined && (
            <Card title={t('kh.day.title')} icon="wallet">
              {supplierDayRows(r.suppliers).map((x) => (
                <Row key={x.k} k={x.sub === undefined ? x.text : `${x.text} (${x.sub})`} v={x.amount}>
                  {/* "8,900 → 9,000" reads in the language's own direction, never the left-to-right figure class */}
                  {x.change === true ? <b>{x.amount}</b> : undefined}
                </Row>
              ))}
            </Card>
          )}
          <Card title={t('billing.report.cvr')} icon="bill">
            <Row k={t('billing.report.comps')} v={amt(r.comps.value_minor)} />
            {r.comps.voided_minor > 0 && <Row k={t('billing.report.comps_voided')} v={amt(r.comps.voided_minor)} />}
            <Row k={t('billing.report.comp_removals')} v={`${r.comps.removals.count} · ${amt(r.comps.removals.value_minor)}`} />
            {r.voids.map((x, i) => (
              <Row
                key={`v${i}`}
                k={fill(t('billing.report.voids'), { disposition: x.disposition === null ? t('billing.report.void_none') : VOID_KEYS[x.disposition] === undefined ? x.disposition : t(VOID_KEYS[x.disposition]!) })}
                v={`${x.count} · ${amt(x.value_minor)}`}
              />
            ))}
            {/* ⚠️ 05 v1.0.73 QA15-17: the held rounds removed at pay (05 v1.0.72 QA14-12), absent when none */}
            {r.held_removed !== undefined && <Row k={t('billing.report.held_removed')} v={`${r.held_removed.count} · ${amt(r.held_removed.value_minor)}`} />}
            <Row k={t('billing.report.reopens')} v={`${r.reopens.count} · ${amt(r.reopens.value_minor)}`} />
            {r.reopens.entries.map((x, i) => (
              <Row
                key={`r${i}`}
                cls="ind"
                k={x.approver_staff_id === null ? fill(t('billing.report.by_direct'), { name: name(x.requester_staff_id) }) : fill(t('billing.report.by_approved'), { name: name(x.requester_staff_id), approver: name(x.approver_staff_id) })}
                v=""
              />
            ))}
            {/* ⚠️ 05 v1.0.50 S5: the day's wallet money marked Not received (a shortage on its shift).
                ⚠️ 05 v1.0.68 QA11-5 (R11-5): after the reopens' own "asked …, approved …" lines (it read as the wallet's),
                with who marked it — "marked by Imran" */}
            {r.not_received !== undefined && r.not_received.count > 0 && (
              <Row
                k={
                  <span data-not-received>
                    {t('desk.s5.wallet_not_received')}
                    {(r.not_received.marked_by ?? []).length === 0 ? '' : ` · ${fill(t('billing.report.marked_by'), { by: (r.not_received.marked_by ?? []).map(name).join(', ') })}`}
                  </span>
                }
                v={`${r.not_received.count} · ${amt(r.not_received.amount_minor)}`}
              />
            )}
            {/* ⚠️ 12r v0.10 DP-12: who carries it, once a payment made at the door is among them */}
            {(r.not_received?.by_charge ?? []).map((c) => (
              <Row key={`nc${c.charge}`} cls="ind" k={t(`billing.report.charge.${c.charge}`)} v={`${c.count} · ${amt(c.amount_minor)}`} />
            ))}
          </Card>
          {/* ⚠️ 12 v1.6 (QA) R3-13 (2): the paper's RIDERS and DELIVERY OPEN (05 v1.0.102 DZ-4) on the screen too, as QA18-9;
              zero lines left out, an empty section not shown; "change money", never "float" on screen (R5-49) */}
          {r.delivery !== undefined && r.delivery.riders.length > 0 && (
            <Card title={t('billing.report.riders')} icon="cash">
              {r.delivery.riders.map((x) => (
                <Fragment key={x.rider_staff_id}>
                  <Row cls="b" k={name(x.rider_staff_id)} />
                  {riderMoneyLines(x).map((l) => (
                    <Row key={l.key} cls="ind" k={riderLineText(l)} v={amt(l.minor)} />
                  ))}
                  <Row cls="ind" k={fill(t('billing.report.rider.trips'), { trips: String(x.trips), delivered: String(x.delivered), back: String(x.came_back) })} />
                  {x.avg_delivered_minutes !== null && <Row cls="ind" k={t('billing.report.rider.avg')} v={fill(t('billing.report.rider.minutes'), { n: String(x.avg_delivered_minutes) })} />}
                </Fragment>
              ))}
            </Card>
          )}
          {/* ⚠️ 12r v0.10 §11.1: the paper's DOOR PAYMENTS */}
          {r.delivery?.door !== undefined && (
            <Card title={t('billing.report.door_payments')} icon="cash">
              {r.delivery.door.returned.count > 0 && <Row k={fill(t('billing.report.door_returned'), { n: String(r.delivery.door.returned.count) })} v={neg(r.delivery.door.returned.amount_minor)} />}
              {r.delivery.door.proved_later.map((x) => (
                <Row key={x.mode_name} k={fill(t('billing.report.door_proved'), { mode: x.mode_name })} v={amt(x.amount_minor)} />
              ))}
            </Card>
          )}
          {r.delivery !== undefined && deliveryOpenRows(r.delivery.open).length > 0 && (
            <Card title={t('billing.report.delivery_open')} icon="clock">
              {deliveryOpenRows(r.delivery.open).map((x, i) => (
                <Row key={i} k={x.kind === 'count' ? fill(t(x.key), { n: String(x.count) }) : fill(t(x.key), { name: name(x.rider), at: x.at })} v={amt(x.amount_minor)} />
              ))}
            </Card>
          )}
          {/* ⚠️ 05 v1.0.79 QA18-9: the paper's WALLETS TO VERIFY on the screen too (desk Reports, the phone's Closed days):
              the day's own first, then those still open from an earlier day ("from 18 Nov", or its DR number) */}
          {(r.unverified?.entries ?? []).length > 0 && (
            <Card title={t('billing.report.wallets_to_verify')} icon="wallet">
              {[...(r.unverified?.entries ?? []).filter((e) => e.from_business_date === undefined), ...(r.unverified?.entries ?? []).filter((e) => e.from_business_date !== undefined)].map((e) => (
                <Row
                  key={e.payment_id}
                  k={
                    e.from_business_date === undefined
                      ? fill(t('billing.report.verify_row'), { mode: seedName(e.mode_name), name: name(e.taken_by_staff_id) })
                      : fill(t('billing.day_close.verify_from'), { day: e.from_z_no !== undefined && e.from_business_date === r.business_date ? `DR-${String(e.from_z_no).padStart(4, '0')}` : shortDate(e.from_business_date), mode: seedName(e.mode_name), name: name(e.taken_by_staff_id) })
                  }
                  v={amt(e.amount_minor)}
                />
              ))}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

type OpenRow = { kind: 'count'; key: MessageKey; count: number; amount_minor: number } | { kind: 'rider'; key: MessageKey; rider: string; at: string; amount_minor: number };
/** ⚠️ 12 v1.6 (QA) R3-13 (2): DELIVERY OPEN as the paper's `deliveryLines` (05 DZ-4), in its order, empty parts left out */
function deliveryOpenRows(o: NonNullable<ReportDocInput['delivery']>['open']): OpenRow[] {
  const count = (key: MessageKey, c: { count: number; amount_minor: number }): OpenRow[] => (c.count === 0 ? [] : [{ kind: 'count', key, count: c.count, amount_minor: c.amount_minor }]);
  return [
    ...count('billing.report.open.paid_out', o.paid_out),
    ...count('billing.report.open.refunds_owed', o.refunds_owed),
    ...count('billing.report.open.money_held', o.money_held),
    ...o.floats.map((f): OpenRow => ({ kind: 'rider', key: 'billing.report.open.float', rider: f.rider_staff_id, at: fill(t('billing.report.rider.minutes'), { n: String(f.age_minutes) }), amount_minor: f.amount_minor })),
    ...o.receivables.map((x): OpenRow => ({ kind: 'rider', key: 'billing.report.open.owed', rider: x.rider_staff_id, at: shortDate(x.from_business_date), amount_minor: x.amount_minor })),
    // ⚠️ 12r v0.10 DP-11, §3.7a row 3
    ...(o.door_open === undefined ? [] : count('billing.report.open.door_open', o.door_open)),
    ...(o.door_not_checked === undefined ? [] : count('billing.report.open.door_not_checked', o.door_not_checked)),
  ];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11-18' → '18 Nov' (the day close's label) */
function shortDate(date: string): string {
  const [, mm, dd] = date.split('-');
  const mi = Number(mm) - 1;
  return mm === undefined || dd === undefined || MONTHS[mi] === undefined ? date : `${Number(dd)} ${MONTHS[mi]}`;
}

/** R-93: a Z row's print line (tone class on the kit's colour scale). */
export function zLine(z: Pick<ZReportView, 'print'>): ReactNode {
  const line = zPrintLine(z.print);
  return line === null ? null : <span className={`b5-zprint ${line.tone}`}>{line.text}</span>;
}

/** ⚠️ 05 v1.0.68 QA11-6 (R11-6): "2 bills · Rs 1,240" when bills were carried; else 0 when no payment row either */
function forwardText(bills: { count: number; amount_minor: number } | undefined, payments: number, amt: (m: number) => string): string {
  if (bills !== undefined && bills.count > 0) {
    const n = bills.count === 1 ? t('billing.report.bills_one') : fill(t('billing.report.bills'), { count: String(bills.count) });
    return `${n} · ${amt(bills.amount_minor)}`;
  }
  return payments === 0 ? amt(0) : '';
}
