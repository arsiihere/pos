import { useState } from 'react';
import type { HubError } from '../../../api/hub-admin';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { NOT_RECEIVED_REASONS, type NotReceivedReason } from '../../billing/contracts';
import { billingErrorKey } from '../../billing/errors';
import { AlertBandSlot } from '../../alerts/band-slot';
import { Ico, Tm, off } from '../parts';
import { DtText, dt } from '../i18n';
import { clockText, money } from '../format';
import type { HubResult } from '../data/types';
import type { TodayView } from '../data/manager-types';
import { followDocument } from '../../print/follow';
import type { LiveBus } from '../../staff/shell/live';
import './styles';
import { NoteField, noteNeeded, noteReady } from '../reason-note';

// 05 v1.0.43 DU-21 – DU-24, DU-27: the Manager tools pieces every screen shares — the root, the "← Manager tools"
// back button (gen/frames_mgr.py `back`), the offline banner (core.py `banner('offline')`: money actions off, lists
// "as of"), the load-error line, the day label ("28 Nov") and the print / refusal toasts.

export type Toast = (m: { text: string; tone: 'ok' | 'warn' }) => void;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11-28' → '28 Nov' (the frames' day label, LTR) */
export function dayLabel(date: string): string {
  const [, mm, dd] = date.split('-');
  const mi = Number(mm) - 1;
  return mm === undefined || dd === undefined || MONTHS[mi] === undefined ? date : `${Number(dd)} ${MONTHS[mi]}`;
}

/** ⚠️ 05 v1.0.50 QD-13 (R3-11, F45, R3-Q5): the day report number "DR-0214" — no "Z" on screen (was "Z-0214") */
export const reportLabel = (z: number) => `DR-${String(z).padStart(4, '0')}`;

/** ⚠️ 05 v1.0.72 QA14-21 (MINOR): the header's day — on a day with the previous day's date it names itself by its day
 *  report number ("8 Dec · DR-0002", the previous DR + 1); otherwise the plain "8 Dec" */
/** ⚠️ 05 v1.0.84 QA22-8: a closed day's label — "12 Dec · DR-0003" when another business day shares its date, else "12 Dec" */
export function closedDayLabel(c: { business_date: string; z_no: number; shared?: boolean }): string {
  return c.shared === true ? `${dayLabel(c.business_date)} · ${reportLabel(c.z_no)}` : dayLabel(c.business_date);
}

export function dayHeader(date: string, prev: { business_date: string; z_no: number } | null | undefined): string {
  return prev != null && prev.business_date === date ? `${dayLabel(date)} · ${reportLabel(prev.z_no + 1)}` : dayLabel(date);
}

/**
 * ⚠️ 05 v1.0.83 QA21-F2a: the day line under a Manager tools title — "Day 10 Dec · live · nothing is closed yet" on the
 * open day, "Closed · 10 Dec · DR-0001 · nothing can change" between a close and the next Start day (the last closed day,
 * read-only)
 */
export function DaySub({ v }: { v: Pick<TodayView, 'business_date' | 'prev_day' | 'closed'> }) {
  return (
    <p data-day-closed={v.closed === undefined ? undefined : ''}>
      {v.closed === undefined ? (
        <DtText k="today.sub" v={{ d: <Tm>{dayHeader(v.business_date, v.prev_day)}</Tm> }} />
      ) : (
        <DtText k="today.closed" v={{ d: <Tm>{dayLabel(v.closed.business_date)}</Tm>, n: <span className="mono" dir="ltr">{reportLabel(v.closed.z_no)}</span> }} />
      )}
    </p>
  );
}

export function MgrRoot({ online, asOf, utcOffsetMs, children }: { online: boolean; asOf: number | null; utcOffsetMs: number; children: React.ReactNode }) {
  return (
    <div className="dk-root dk-root--kiosk dk-mgr" data-offline={online ? undefined : ''}>
      {/* ⚠️ 01d v1.3.41 QA26-3 (integration): the phone's alert band, at the top of the page's one scrolling region */}
      <AlertBandSlot />
      {!online && (
        <div className="tk-banner tk-banner--danger" role="alert">
          <Ico n="wifioff" />
          <span>
            {asOf === null ? dt('shell.offline.banner_only') : <DtText k="shell.offline.banner" v={{ t: <Tm>{clockText(asOf, utcOffsetMs)}</Tm> }} />}
          </span>
          <span className="dk-x-offdo">{dt('shell.offline.do')}</span>
        </div>
      )}
      {children}
    </div>
  );
}

export function Back({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <button type="button" className="tk-btn tk-btn--lg" onClick={() => onNavigate('/manager')}>
      <Ico n="back" cls="ico flip" />
      {dt('mgr.title')}
    </button>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="tk-banner tk-banner--warn dk-x-r14" role="alert">
      <Ico n="warn" />
      <span>{dt('desk.failed')}</span>
      <button type="button" className="tk-btn dk-x-offdo" onClick={onRetry}>
        {dt('desk.retry')}
      </button>
    </div>
  );
}

/**
 * ⚠️ 05 v1.0.68 QA11-8 (R11-8, a regression of R10-6): THE manager screens' "Bills didn't load" test — a read the hub
 * refused only because no business day is open (between DR-0001 and Day 2: `BUSINESS_DAY_NOT_OPEN`) is no failure: the
 * screen shows what it has (nothing for today) and reads again when the day starts; Try again never brings it back.
 */
export function loadFailed(r: { ok: true } | { ok: false; error: HubError }): boolean {
  if (r.ok) return false;
  return !(r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_OPEN');
}

export function errText(e: HubError): string {
  if (e.kind === 'signed_out') return t('billing.shift.signed_out');
  if (e.kind !== 'api') return t('tables.toast.needs_hub');
  return t(billingErrorKey(e.code, e.details));
}

/** §6.22 PrintReport's answer as the old Reports screen said it */
export function printToast(r: HubResult<{ printed: boolean; printer_name: string | null }>): { text: string; tone: 'ok' | 'warn' } {
  if (!r.ok) {
    const closed = r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_OPEN';
    return { text: closed ? t('billing.report.print_no_day') : errText(r.error), tone: 'warn' };
  }
  return r.data.printed && r.data.printer_name !== null ? { text: fill(t('billing.report.printed'), { printer: r.data.printer_name }), tone: 'ok' } : { text: t('billing.report.not_printed'), tone: 'warn' };
}

/**
 * ⚠️ 05 v1.0.71 QA13-13 (the QA12-2 rule on this path too): a report print (Today so far, a day report) says "Sent to
 * <printer>", then follows its job to the printer's answer — "Not printed · <printer>" (off), "Printed · <printer>"
 * (the ack, late too) — from the hub's `print_job` frame. Returns stop (a no-op when nothing was queued).
 */
export function followReport(
  r: HubResult<{ printed: boolean; printer_name: string | null; job_id?: string | null }>,
  toast: Toast,
  jobs: Pick<LiveBus, 'subscribe'> | undefined,
): () => void {
  toast(printToast(r));
  if (!r.ok || !r.data.printed || r.data.job_id == null || jobs === undefined) return () => undefined;
  const sent = r.data.printer_name;
  return followDocument<{ state: 'printed' | 'not_printed'; printer: string | null }>({
    live: jobs,
    job_id: r.data.job_id,
    read: async () => null, // no read of a report's job: the frame is the answer (the hub sends it to every staff socket)
    fromFrame: (state, printer_name) => ({ state, printer: printer_name ?? sent }),
    rank: (s) => (s.state === 'printed' ? 2 : 1),
    on: (s) =>
      toast(
        s.state === 'printed'
          ? { text: fill(t('billing.report.printed_ack'), { printer: s.printer ?? '' }), tone: 'ok' }
          : { text: fill(t('stage.not_printed'), { printer: s.printer ?? '' }), tone: 'warn' },
      ),
    everyMs: 60_000,
  });
}

/**
 * ⚠️ 05 v1.0.47 R-Q4 / QA-25 (F27, F28): "Not received" never applies on one tap — this confirm asks why (the reason
 * chips `not_in_account` · `wrong_amount` · `other`, one required) with an optional note, then sends
 * `VerifyPayment { outcome: 'not_received', reason_code, note? }`. The manager screen and the phone share it.
 */
export function NotReceivedDialog(p: {
  wallet: string;
  amount_minor: number;
  /** ⚠️ 05 v1.0.52 QA4-7 (R4-7, S5): who took it — the shortage lands on their shift; null = not known */
  taker?: string | null;
  /** ⚠️ 05 v1.0.59 QA7-1 (R7-22): the taker's shift is closed — the copy says After close, never "a shortage on" */
  afterClose?: boolean;
  online: boolean;
  onCancel: () => void;
  onConfirm: (reason_code: NotReceivedReason, note: string) => Promise<void>;
}) {
  const [reason, setReason] = useState<NotReceivedReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // ⚠️ 05 v1.0.88 QA24-12: "Other" needs its note (the hub refuses it without one: §6.10) — the one rule of a reason's
  // note (reason-note.tsx) drives the field's label and this button
  const can = noteReady(reason, note) && !busy && p.online;
  return (
    <>
      <div className="tk-scrim" onClick={p.onCancel} />
      <div className="tk-dlg dk-u3-dlg680" role="dialog" aria-modal="true" data-not-received="">
        <h2>{fill(t('desk.nr.title'), { amount: money(p.amount_minor), wallet: p.wallet })}</h2>
        <p>{p.taker != null && p.taker !== '' ? fill(t(p.afterClose === true ? 'desk.nr.what_after' : 'desk.nr.what'), { amount: money(p.amount_minor), name: p.taker }) : fill(t('desk.nr.what_any'), { amount: money(p.amount_minor) })}</p>
        <b>{t('desk.nr.why')}</b>
        <div className="dk-reasons dk-reasons--3">
          {NOT_RECEIVED_REASONS.map((r) => (
            <button key={r} type="button" className={r === reason ? 'is-sel' : ''} aria-pressed={r === reason} onClick={() => setReason(r)}>
              {t(`desk.nr.reason.${r}` as MessageKey)}
            </button>
          ))}
        </div>
        <NoteField needed={noteNeeded(reason)} reasonLabel={t('desk.nr.reason.other')} value={note} inputId="dk-nr-note" inputClass="dk-u3-note" onChange={setNote} />
        <div className="tk-dlg__acts">
          <button type="button" className="tk-btn tk-btn--lg" onClick={p.onCancel}>
            {dt('common.cancel')}
          </button>
          <button
            type="button"
            className="tk-btn tk-btn--lg tk-btn--danger"
            {...off(!can)}
            onClick={() => {
              if (!can || reason === null) return;
              setBusy(true);
              void p.onConfirm(reason, note.trim()).finally(() => setBusy(false));
            }}
          >
            {dt('ver.not_btn')}
          </button>
        </div>
      </div>
    </>
  );
}
