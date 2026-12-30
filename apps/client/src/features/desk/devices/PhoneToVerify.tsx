import { useCallback, useEffect, useState } from 'react';
import { AlertBandSlot } from '../../alerts/band-slot';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { clockText, money } from '../format';
import { dt, type DeskKey } from '../i18n';
import { Chip, Ico, Tm, off } from '../parts';
import type { PhoneVerifyApi } from '../data/devices-types';
import type { ToVerifyRow } from '../data/types';
import { PhoneTop } from './PhoneApprovals';
import { DoorVerify } from '../manager/DoorVerify';
import { NotReceivedDialog } from '../manager/parts';
import type { NotReceivedReason } from '../../billing/contracts';
import './styles';
import { idName } from '../Rail';
import { shownToVerify, type AnsweredHere } from '../data/to-verify-shown';

// 05 v1.0.43 DU-25, DU-27 (lane U4; frame PhoneToVerify, gen/frames_more.py `phone_verify`; CHANGES D-22): the manager
// ticks wallet payments on the phone — the ones waiting (05 v1.0.41 DB-4 `GET /queries/to-verify?state=unverified`,
// desk-build's `api.toVerify`, every page), newest first as the frame draws them (the hub lists oldest first): wallet
// chip + time, bill + amount, the reference; Matched (`api.verifyPayment { verified }`) or Not received (`{ flagged }`
// — raises the reopen request, DB-28). Offline: nothing sent (B12).

/** a safety stop on the cursor walk (F §6.3 pages of 50) */
const MAX_PAGES = 20;

const WALLET_KEY: Record<NonNullable<ToVerifyRow['wallet']>, DeskKey> = { easypaisa: 'qr.w.easypaisa', jazzcash: 'qr.w.jazzcash', bank_raast: 'qr.w.bank' };
const walletText = (r: ToVerifyRow) => (r.wallet === null ? r.mode_name : dt(WALLET_KEY[r.wallet]));

export interface PhoneToVerifyProps {
  api: PhoneVerifyApi;
  online: boolean;
  utcOffsetMs: number;
  onInbox: () => void;
  toast: (m: { text: string; tone: 'ok' | 'warn' }) => void;
}

/**
 * ⚠️ 05 v1.0.86 QA23-12: the one order of the cards — newest first, then by payment id — so an answered card kept in
 * the list never trades places with a card of the same time (the hub's list and this one agree on every tie).
 */
export const cardOrder = (a: ToVerifyRow, b: ToVerifyRow): number => b.recorded_at - a.recorded_at || (a.payment_id < b.payment_id ? -1 : a.payment_id > b.payment_id ? 1 : 0);

export function PhoneToVerify(p: PhoneToVerifyProps) {
  const { api } = p;
  const [rows, setRows] = useState<ToVerifyRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // ⚠️ 05 v1.0.86 QA23-12: the cards answered here stay in their place with their result until the screen is left, so
  // the next card's Matched never moves under the finger (the list re-read drops them)
  // ⚠️ 05 v1.0.90 QA25-5: the one rule with the desk (`shownToVerify`)
  const [answered, setAnswered] = useState<ReadonlyMap<string, AnsweredHere>>(new Map());
  const load = useCallback(async () => {
    const all: ToVerifyRow[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await api.toVerify({ state: 'unverified', cursor });
      if (!r.ok) {
        setFailed(true);
        return;
      }
      all.push(...r.data.data.payments);
      cursor = r.data.next_cursor;
      if (cursor === null) break;
    }
    setFailed(false);
    setRows(all.filter((x) => x.state === 'unverified').sort(cardOrder));
  }, [api]);
  useEffect(() => void load(), [load]);
  // ⚠️ 05 v1.0.47 QA-25 (F48): Not received asks first (reason chips + note), as on the manager screen
  const [opened, setAsking] = useState<ToVerifyRow | null>(null);
  // 12r QA R-79: a picture may come while the dialog stands open
  const asking = opened === null ? null : (rows?.find((x) => x.payment_id === opened.payment_id) ?? opened);
  const answer = async (row: ToVerifyRow, outcome: { outcome: 'verified' } | { outcome: 'not_received'; reason_code: NotReceivedReason; note: string }) => {
    if (busy !== null || !p.online) return;
    setBusy(row.payment_id);
    const r = await api.verifyPayment(
      outcome.outcome === 'verified'
        ? { payment_id: row.payment_id, outcome: 'verified' }
        : { payment_id: row.payment_id, outcome: 'not_received', reason_code: outcome.reason_code, ...(outcome.note === '' ? {} : { note: outcome.note }) },
    );
    setAsking(null);
    if (r.ok) setAnswered((m) => new Map(m).set(row.payment_id, { row, outcome: outcome.outcome }));
    if (!r.ok)
      p.toast({
        text: r.error.kind === 'api' && r.error.code === 'PERMISSION_DENIED' && r.error.details['reason'] === 'own_payment' ? t('errors.PERMISSION_DENIED.own_payment') : `${dt('pay.err.title')}`,
        tone: 'warn',
      });
    await load();
    setBusy(null);
  };
  const waiting = (rows ?? []).filter((r) => !answered.has(r.payment_id));
  const total = waiting.reduce((a, r) => a + r.amount_minor, 0);
  // the cards drawn: the ones waiting and the ones answered here, in the list's own order (newest first)
  const cards = shownToVerify(waiting, answered, cardOrder);
  const offNow = busy !== null || !p.online;
  return (
    <div className="dk-root dk-root--phone dk-u4-phone" data-phone="verify">
      <PhoneTop title={dt('ver.title')} sub={rows === null ? '—' : dt('ver.total', { n: String(waiting.length), m: money(total) })} count={null} onInbox={p.onInbox} />
      <div className="ph-b">
        {/* ⚠️ 01d v1.3.41 QA26-3 (integration): the alert band at the top of the page's scrolling region */}
        <AlertBandSlot />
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
        {rows !== null && cards.length === 0 && (
          <div className="ph-card dk-u4-empty">
            <Ico n="check" />
            <b>{dt('ver.title')}</b>
            <small className="muted">{dt('ver.total', { n: '0', m: money(0) })}</small>
          </div>
        )}
        {cards.map((r) => {
          const done = answered.get(r.payment_id)?.outcome ?? null;
          return (
          <div key={r.payment_id} className="ph-card dk-u4-gap8" data-payment={r.payment_id}>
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
                {idName(r.identifier)}
              </b>
              <span className="ph-amt dk-u4-amt30" dir="ltr">
                {money(r.amount_minor)}
              </span>
            </div>
            <span className="mono dk-u4-ref" dir="ltr">
              {r.reference}
            </span>
            {/* ⚠️ 12r v0.10 DP-12: taken at the door */}
            {r.door !== undefined && r.door.rider_name !== null && <span className="muted">{fill(t('dpay.ver.rider'), { name: r.door.rider_name })}</span>}
            {/* ⚠️ 05 v1.0.86 QA23-12: an answered card keeps its buttons' room (hidden, inert) with its result on top */}
            <div className={`ph-acts dk-ver-acts${done === null ? '' : ' is-done'}`}>
              <button type="button" className="tk-btn" {...off(offNow || done !== null)} {...(done === null ? {} : { 'aria-hidden': true, tabIndex: -1 })} onClick={() => done === null && !offNow && setAsking(r)}>
                {dt('ver.not_btn')}
              </button>
              <button type="button" className="tk-btn tk-btn--ok" {...off(offNow || done !== null)} {...(done === null ? {} : { 'aria-hidden': true, tabIndex: -1 })} onClick={() => done === null && void answer(r, { outcome: 'verified' })}>
                <Ico n="check" />
                {dt('ver.tick')}
              </button>
              {done !== null && (
                <span className="dk-ver-done" role="status">
                  <Chip tone={done === 'verified' ? 'ok' : 'danger'} icon={done === 'verified' ? 'check' : 'x'}>
                    {dt(done === 'verified' ? 'ver.matched' : 'ver.not')}
                  </Chip>
                </span>
              )}
            </div>
          </div>
          );
        })}
      </div>
      {asking !== null && asking.door !== undefined && (
        <DoorVerify
          row={{ ...asking, door: asking.door }}
          wallet={walletText(asking)}
          online={p.online}
          {...(api.doorPayments === undefined ? {} : { doorPayments: (c: string | null) => api.doorPayments!(c) })}
          onAgain={() => void load()}
          onCancel={() => setAsking(null)}
          onSave={async (payload) => {
            if (busy !== null) return null;
            setBusy(asking.payment_id);
            const r = await api.verifyPayment(payload);
            if (r.ok) {
              setAsking(null);
              setAnswered((m) => new Map(m).set(asking.payment_id, { row: asking, outcome: payload.outcome }));
              await load();
            }
            setBusy(null);
            return r.ok ? null : r.error;
          }}
        />
      )}
      {asking !== null && asking.door === undefined && (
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
    </div>
  );
}
