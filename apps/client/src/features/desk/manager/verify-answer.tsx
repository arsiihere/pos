import { useState, type ReactNode } from 'react';
import { t } from '../../../i18n';
import type { NotReceivedReason, VerifyPaymentPayload } from '../../billing/contracts';
import type { ToVerifyRow } from '../data/types';
import { dt, type DeskKey } from '../i18n';
import { Chip, Ico, off } from '../parts';
import { idName } from '../Rail';
import { DoorVerify } from './DoorVerify';
import { errText, NotReceivedDialog } from './parts';
import type { ReportProps } from './TodaySoFar';

// ⚠️ 05 v1.0.95 QA28-4a (QA27 #53): ONE way to answer a wallet payment to verify — Matched (`VerifyPayment
// { verified }`) or Not received (asked first: reason chips + note, 05 v1.0.47 QA-25) — used by To verify (DU-23) and by
// Close the day's wallet row (DB-4: the day close lists them, and now ticks them in place). Offline: nothing sent (B12).
// ⚠️ 12r v0.10 DP-12, DP-12b: a payment made at the door opens its own dialog (DoorVerify: who carries it, another number), and
// its answer can be corrected.

const WALLET_KEY: Record<NonNullable<ToVerifyRow['wallet']>, DeskKey> = { easypaisa: 'qr.w.easypaisa', jazzcash: 'qr.w.jazzcash', bank_raast: 'qr.w.bank' };
export const walletText = (r: ToVerifyRow): string => (r.wallet === null ? r.mode_name : dt(WALLET_KEY[r.wallet]));

export type VerifyOutcome = { outcome: 'verified' } | { outcome: 'not_received'; reason_code: NotReceivedReason; note: string };

export type DoorVerifyPayload = Exclude<VerifyPaymentPayload, { outcome: 'flagged' }>;

export interface VerifyAnswer {
  /** the payment being sent, or null */
  busy: string | null;
  /** Matched now; Not received opens its dialog first */
  matched(row: ToVerifyRow): void;
  notReceived(row: ToVerifyRow): void;
  /** the Not received dialog while it is open */
  dialog: ReactNode;
}

export function useVerifyAnswer(p: Pick<ReportProps, 'data' | 'online' | 'toast'>, o: { after: () => Promise<void>; /** the page's rows as they are now */ rows: readonly ToVerifyRow[] | null; onAnswered?: (row: ToVerifyRow, outcome: VerifyOutcome['outcome']) => void }): VerifyAnswer {
  const [busy, setBusy] = useState<string | null>(null);
  const [opened, setAsking] = useState<ToVerifyRow | null>(null);
  // 12r QA R-79: a picture may come while the dialog stands open
  const asking = opened === null ? null : (o.rows?.find((x) => x.payment_id === opened.payment_id) ?? opened);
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
    else p.toast({ text: r.error.kind === 'api' && r.error.code === 'PERMISSION_DENIED' && r.error.details['reason'] === 'own_payment' ? t('errors.PERMISSION_DENIED.own_payment') : errText(r.error), tone: 'warn' });
    await o.after();
    setBusy(null);
  };
  /** null = saved; else the refusal, shown in the dialog */
  const sendDoor = async (row: ToVerifyRow, payload: DoorVerifyPayload) => {
    if (busy !== null || !p.online) return null;
    setBusy(row.payment_id);
    const r = await p.data.verifyPayment(payload);
    if (r.ok) {
      setAsking(null);
      // the row may leave the hub's list with this answer: it keeps who carries it (12r QA R-60)
      o.onAnswered?.(row.door === undefined ? row : { ...row, door: { ...row.door, charge: payload.outcome === 'not_received' ? (payload.charge ?? null) : null } }, payload.outcome);
      await o.after();
    }
    setBusy(null);
    return r.ok ? null : r.error;
  };
  return {
    busy,
    matched: (row) => void answer(row, { outcome: 'verified' }),
    notReceived: (row) => {
      if (busy === null && p.online) setAsking(row);
    },
    dialog:
      asking === null ? null : asking.door !== undefined ? (
        <DoorVerify
          row={{ ...asking, door: asking.door }}
          wallet={walletText(asking)}
          online={p.online}
          {...(p.data.doorPayments === undefined ? {} : { doorPayments: (c: string | null) => p.data.doorPayments!(c) })}
          onAgain={() => void o.after()}
          onCancel={() => setAsking(null)}
          onSave={(payload) => sendDoor(asking, payload)}
        />
      ) : (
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

/** the bill's number; an earlier day's date is not said twice where "from" names it (⚠️ 05 v1.0.84 QA22-10) */
export const verifyBill = (r: ToVerifyRow): string => idName(r.from_business_date !== undefined && r.identifier.endsWith(` ${r.from_business_date}`) ? r.identifier.slice(0, -(r.from_business_date.length + 1)) : r.identifier);

/** what the row's payment is: to verify, or the answer it has (⚠️ 12r v0.10 DP-12: with who carries it) */
export function VerifyState({ row }: { row: ToVerifyRow }) {
  return row.state === 'unverified' ? (
    <Chip tone="warn" icon="clock">
      {dt('ver.waiting')}
    </Chip>
  ) : row.state === 'verified' ? (
    <Chip tone="ok" icon="check">
      {dt('ver.matched')}
    </Chip>
  ) : (
    <Chip tone="danger" icon="x">
      {row.door?.charge == null ? dt('ver.not') : `${dt('ver.not')}: ${row.door.charge === 'rider' ? (row.door.rider_name ?? '—') : row.door.charge === 'cashier' ? (row.taken_by_name ?? '—') : t('dpay.ver.restaurant')}`}
    </Chip>
  );
}

/**
 * The two buttons of a payment to verify: Not received at the start, Matched at the far end (⚠️ 05 v1.0.88 QA24-17). An
 * answered row keeps their room, hidden and inert (⚠️ 05 v1.0.86 QA23-12), so the next row's buttons stay under the finger.
 */
export function VerifyButtons({ row, v, online }: { row: ToVerifyRow; v: VerifyAnswer; online: boolean }) {
  const open = row.state === 'unverified';
  const offNow = v.busy !== null || !online;
  // ⚠️ 12r v0.10 DP-12b: an answer about a door payment can be corrected at any time
  if (row.door !== undefined && !open)
    return (
      <span className="dk-ver-acts">
        <button type="button" className="tk-btn dk-x-h48" data-door-correct="" {...off(offNow)} onClick={() => !offNow && v.notReceived(row)}>
          {t('dpay.ver.correct')}
        </button>
      </span>
    );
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
