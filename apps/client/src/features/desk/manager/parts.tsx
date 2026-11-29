import type { HubError } from '../../../api/hub-admin';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { billingErrorKey } from '../../billing/errors';
import { Ico, Tm } from '../parts';
import { DtText, dt } from '../i18n';
import { clockText } from '../format';
import type { HubResult } from '../data/types';
import './styles';

// 05 v1.0.42 DU-21 – DU-24, DU-27: the Manager tools pieces every screen shares — the root, the "← Manager tools"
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

/** Z-0214 */
export const zLabel = (z: number) => `Z-${String(z).padStart(4, '0')}`;

export function MgrRoot({ online, asOf, utcOffsetMs, children }: { online: boolean; asOf: number | null; utcOffsetMs: number; children: React.ReactNode }) {
  return (
    <div className="dk-root dk-root--kiosk" data-offline={online ? undefined : ''}>
      {!online && (
        <div className="tk-banner tk-banner--danger" role="alert">
          <Ico n="wifioff" />
          <span>
            <DtText k="shell.offline.banner" v={{ t: <Tm>{asOf === null ? '—' : clockText(asOf, utcOffsetMs)}</Tm> }} />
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
