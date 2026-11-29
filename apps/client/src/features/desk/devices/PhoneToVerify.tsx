import { useCallback, useEffect, useState } from 'react';
import { t } from '../../../i18n';
import { clockText, money } from '../format';
import { dt, type DeskKey } from '../i18n';
import { Chip, Ico, Tm, off } from '../parts';
import type { ManagerData } from '../data/manager-types';
import type { ToVerifyRow } from '../data/types';
import { PhoneTop } from './PhoneApprovals';
import './styles';

// 05 v1.0.43 DU-25, DU-27 (lane U4; frame PhoneToVerify, gen/frames_more.py `phone_verify`; CHANGES D-22): the manager
// ticks wallet payments on the phone — the ones waiting (05 v1.0.41 DB-4 `GET /queries/to-verify?state=unverified`),
// newest first as the hub lists them: wallet chip + time, bill + amount, the reference; Matched (`VerifyPayment {
// verified }`) or Not received (`{ flagged }` — raises the reopen request, DB-28). Offline: nothing sent (B12).

const WALLET_KEY: Record<NonNullable<ToVerifyRow['wallet']>, DeskKey> = { easypaisa: 'qr.w.easypaisa', jazzcash: 'qr.w.jazzcash', bank_raast: 'qr.w.bank' };
const walletText = (r: ToVerifyRow) => (r.wallet === null ? r.mode_name : dt(WALLET_KEY[r.wallet]));

export interface PhoneToVerifyProps {
  data: Pick<ManagerData, 'toVerify' | 'verifyPayment'>;
  online: boolean;
  utcOffsetMs: number;
  onInbox: () => void;
  toast: (m: { text: string; tone: 'ok' | 'warn' }) => void;
}

export function PhoneToVerify(p: PhoneToVerifyProps) {
  const { data } = p;
  const [rows, setRows] = useState<ToVerifyRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await data.toVerify('unverified');
    setFailed(!r.ok);
    if (r.ok) setRows(r.data.filter((x) => x.state === 'unverified'));
  }, [data]);
  useEffect(() => void load(), [load]);
  const answer = async (row: ToVerifyRow, outcome: 'verified' | 'flagged') => {
    if (busy !== null || !p.online) return;
    setBusy(row.payment_id);
    const r = await data.verifyPayment({ payment_id: row.payment_id, outcome });
    if (!r.ok)
      p.toast({
        text: r.error.kind === 'api' && r.error.code === 'PERMISSION_DENIED' && r.error.details['reason'] === 'own_payment' ? t('errors.PERMISSION_DENIED') : `${dt('pay.err.title')}`,
        tone: 'warn',
      });
    await load();
    setBusy(null);
  };
  const waiting = rows ?? [];
  const total = waiting.reduce((a, r) => a + r.amount_minor, 0);
  const offNow = busy !== null || !p.online;
  return (
    <div className="dk-root dk-root--phone dk-u4-phone" data-phone="verify">
      <PhoneTop title={dt('ver.title')} sub={dt('ver.total', { n: String(waiting.length), m: money(total) })} count={null} onInbox={p.onInbox} />
      <div className="ph-b">
        {!p.online && (
          <div className="tk-hint dk-u4-err" role="alert">
            <Ico n="wifioff" cls="ico ico--sm" />
            {dt('pay.why.offline')}
          </div>
        )}
        {failed && (
          <div className="tk-hint dk-u4-err" role="alert">
            <Ico n="warn" cls="ico ico--sm" />
            {dt('pay.err.title')}
            <button type="button" className="tk-btn dk-u4-end" onClick={() => void load()}>
              {dt('pay.err.retry')}
            </button>
          </div>
        )}
        {rows !== null && waiting.length === 0 && (
          <div className="ph-card dk-u4-empty">
            <Ico n="check" />
            <b>{dt('ver.title')}</b>
            <small className="muted">{dt('ver.total', { n: '0', m: money(0) })}</small>
          </div>
        )}
        {waiting.map((r) => (
          <div key={r.payment_id} className="ph-card dk-u4-gap8">
            <div className="row">
              <Chip tone="brand" icon="qr">
                {walletText(r)}
              </Chip>
              <span className="muted dk-u4-end">
                <Tm>{clockText(r.recorded_at, p.utcOffsetMs)}</Tm>
              </span>
            </div>
            <div className="row">
              <b dir="ltr" className="dk-u4-bill">
                {r.identifier}
              </b>
              <span className="ph-amt dk-u4-amt30" dir="ltr">
                {money(r.amount_minor)}
              </span>
            </div>
            <span className="mono dk-u4-ref" dir="ltr">
              {r.reference}
            </span>
            <div className="ph-acts">
              <button type="button" className="tk-btn" {...off(offNow)} onClick={() => void answer(r, 'flagged')}>
                {dt('ver.not_btn')}
              </button>
              <button type="button" className="tk-btn tk-btn--ok" {...off(offNow)} onClick={() => void answer(r, 'verified')}>
                <Ico n="check" />
                {dt('ver.tick')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
