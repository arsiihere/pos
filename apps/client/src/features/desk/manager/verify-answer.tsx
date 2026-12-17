import { useState, type ReactNode } from 'react';
import { t } from '../../../i18n';
import type { NotReceivedReason } from '../../billing/contracts';
import type { ToVerifyRow } from '../data/types';
import { dt, type DeskKey } from '../i18n';
import { Ico, off } from '../parts';
import { errText, NotReceivedDialog } from './parts';
import type { ReportProps } from './TodaySoFar';

// ⚠️ 05 v1.0.95 QA28-4a (QA27 #53): ONE way to answer a wallet payment to verify — Matched (`VerifyPayment
// { verified }`) or Not received (asked first: reason chips + note, 05 v1.0.47 QA-25) — used by To verify (DU-23) and by
// Close the day's wallet row (DB-4: the day close lists them, and now ticks them in place). Offline: nothing sent (B12).

const WALLET_KEY: Record<NonNullable<ToVerifyRow['wallet']>, DeskKey> = { easypaisa: 'qr.w.easypaisa', jazzcash: 'qr.w.jazzcash', bank_raast: 'qr.w.bank' };
export const walletText = (r: ToVerifyRow): string => (r.wallet === null ? r.mode_name : dt(WALLET_KEY[r.wallet]));

export type VerifyOutcome = { outcome: 'verified' } | { outcome: 'not_received'; reason_code: NotReceivedReason; note: string };

export interface VerifyAnswer {
  /** the payment being sent, or null */
  busy: string | null;
  /** Matched now; Not received opens its dialog first */
  matched(row: ToVerifyRow): void;
  notReceived(row: ToVerifyRow): void;
  /** the Not received dialog while it is open */
  dialog: ReactNode;
}

export function useVerifyAnswer(p: Pick<ReportProps, 'data' | 'online' | 'toast'>, o: { after: () => Promise<void>; onAnswered?: (row: ToVerifyRow, outcome: VerifyOutcome['outcome']) => void }): VerifyAnswer {
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<ToVerifyRow | null>(null);
  const answer = async (row: ToVerifyRow, outcome: VerifyOutcome) => {
    if (busy !== null || !p.online) return;
    setBusy(row.payment_id);
    const r = await p.data.verifyPayment(
      outcome.outcome === 'verified'
        ? { payment_id: row.payment_id, outcome: 'verified' }
        : { payment_id: row.payment_id, outcome: 'not_received', reason_code: outcome.reason_code, ...(outcome.note === '' ? {} : { note: outcome.note }) },
    );
    setAsking(null);
    if (r.ok) o.onAnswered?.(row, outcome.outcome);
    else p.toast({ text: r.error.kind === 'api' && r.error.code === 'PERMISSION_DENIED' && r.error.details['reason'] === 'own_payment' ? t('errors.PERMISSION_DENIED') : errText(r.error), tone: 'warn' });
    await o.after();
    setBusy(null);
  };
  return {
    busy,
    matched: (row) => void answer(row, { outcome: 'verified' }),
    notReceived: (row) => {
      if (busy === null && p.online) setAsking(row);
    },
    dialog:
      asking === null ? null : (
        <NotReceivedDialog
          wallet={walletText(asking)}
          amount_minor={asking.amount_minor}
          taker={asking.taken_by_name}
          afterClose={asking.shift_closed === true}
          online={p.online}
          onCancel={() => setAsking(null)}
          onConfirm={(reason_code, note) => answer(asking, { outcome: 'not_received', reason_code, note })}
        />
      ),
  };
}

/**
 * The two buttons of a payment to verify: Not received at the start, Matched at the far end (⚠️ 05 v1.0.88 QA24-17). An
 * answered row keeps their room, hidden and inert (⚠️ 05 v1.0.86 QA23-12), so the next row's buttons stay under the finger.
 */
export function VerifyButtons({ row, v, online }: { row: ToVerifyRow; v: VerifyAnswer; online: boolean }) {
  const open = row.state === 'unverified';
  const offNow = v.busy !== null || !online;
  return (
    <span className={`dk-ver-acts${open ? '' : ' is-done'}`} {...(open ? {} : { 'aria-hidden': true })}>
      <button type="button" className="tk-btn dk-x-h48" {...off(offNow || !open)} tabIndex={open ? undefined : -1} onClick={() => open && !offNow && v.notReceived(row)}>
        {dt('ver.not_btn')}
      </button>
      <button type="button" className="tk-btn tk-btn--ok dk-x-h48" {...off(offNow || !open)} tabIndex={open ? undefined : -1} onClick={() => open && !offNow && v.matched(row)}>
        <Ico n="check" />
        {dt('ver.tick')}
      </button>
    </span>
  );
}
