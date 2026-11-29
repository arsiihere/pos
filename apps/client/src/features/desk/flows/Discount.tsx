import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Totals } from '../../billing/contracts';
import { dt, DtText, type DeskKey } from '../i18n';
import { Ico, Kbd, Money, Rs } from '../parts';
import { RowTitle } from '../Rail';
import { totalsFor } from '../model';
import type { DeskBill } from '../data/types';
import { minorOfText, Reasons, SegLocal, Sheet } from './parts';

// 05 v1.0.43 DU-16 (frames DiscountSheet, DiscountUrdu; gen/frames_flows.py `disc_body`): the round-off preset on top
// ("Round down to Rs 6,600 · Rs 24 off", R), then amount / percent, reason chips and the new total in cash. Every
// discount asks a manager (OA-7, 05 v1.0.41 DB-7) — the round-off preset too. The "− Rs 571" and the new total are a
// preview from the hub's cash totals of the bill; the hub's figures replace them once the manager says yes.

/** settings `discount_reasons` codes → the hand-off keys (any other code shows its own label, owner data) */
export const REASON_KEY: Record<string, DeskKey> = {
  regular: 'disc.r.regular',
  regular_customer: 'disc.r.regular', // ⚠️ 05 v1.0.46 DU-43: the hub's seed codes
  staff_meal: 'disc.r.staff',
  staff: 'disc.r.staff',
  owner: 'disc.r.owner',
  owner_guest: 'disc.r.owner',
  complaint: 'disc.r.complaint',
  round: 'disc.r.round',
  round_off: 'disc.r.round',
  other: 'disc.r.other',
};
export const reasonLabel = (code: string, reasons: ReadonlyArray<{ code: string; label: string }>) => (REASON_KEY[code] ? dt(REASON_KEY[code]) : (reasons.find((r) => r.code === code)?.label ?? code));
const roundCode = (reasons: ReadonlyArray<{ code: string }>) => reasons.find((r) => REASON_KEY[r.code] === 'disc.r.round')?.code ?? reasons.find((r) => r.code === 'other')?.code ?? reasons[0]?.code ?? 'other';

/** the cash total after a discount of `d` minor: the bill's own rate and service charge share, whole rupees (preview) */
export function previewTotal(t: Totals, d: number): number {
  const sub = t.subtotal_minor - t.discount_minor;
  const after = Math.max(0, sub - d);
  const svc = sub === 0 ? 0 : Math.round((t.service_charge_minor * after) / sub);
  const rate = t.taxes.reduce((a, x) => a + x.rate_bp, 0);
  return Math.round(((after + svc) * (10_000 + rate)) / 10_000 / 100) * 100;
}

export interface DiscountAsk {
  kind: 'amount' | 'percent';
  value: number;
  reason_code: string;
}

export function DiscountSheet({ bill, reasons, busy, err, onCancel, onAsk }: { bill: DeskBill; reasons: ReadonlyArray<{ code: string; label: string }>; busy: boolean; err: ReactNode | null; onCancel: () => void; onAsk: (a: DiscountAsk) => void }) {
  const [kind, setKind] = useState<'amount' | 'percent'>('amount');
  const [text, setText] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const t = totalsFor(bill, 'cash');
  const total = bill.totals_by_mode.find((m) => m.class === 'cash')?.total_minor ?? t.total_minor;
  const roundOff = total % 10_000;
  const value = kind === 'percent' ? (text === '' ? null : Math.round(Number(text.replace(/[^\d.]/g, '')) * 100)) : minorOfText(text);
  const off = value === null ? 0 : kind === 'percent' ? Math.round((t.subtotal_minor * value) / 10_000 / 100) * 100 : value;
  const ready = value !== null && value > 0 && reason !== null && !busy && off < t.subtotal_minor;
  const ask = () => ready && onAsk({ kind, value: value!, reason_code: reason! });
  const askRound = () => !busy && roundOff > 0 && onAsk({ kind: 'amount', value: roundOff, reason_code: roundCode(reasons) });
  // R in the sheet: the round-off preset (the desk's keys are off while a sheet is open)
  const roundRef = useRef(askRound);
  roundRef.current = askRound;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'r' && e.key !== 'R') return;
      if (e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      roundRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Sheet
      title={dt('disc.title')}
      sub={
        <>
          <RowTitle r={bill} />
          {bill.waiter_name !== null && <> · {bill.waiter_name}</>} · {dt('bill.total_cash')} <Rs m={total} />
        </>
      }
      width={820}
      onClose={onCancel}
      foot={
        <>
          <span className="muted dk-u2-needs">{dt('disc.needs')}</span>
          <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={ask} data-disc-ask>
            <Ico n="shield" />
            {dt('disc.ask')}
          </button>
        </>
      }
    >
      {err !== null && (
        <div className="dk-why dk-why--danger">
          <Ico n="warn" />
          {err}
        </div>
      )}
      {roundOff > 0 && (
        <div className="dk-round">
          <Ico n="percent" />
          <div>
            <b>
              <DtText k="disc.round" v={{ n: <Rs m={total - roundOff} /> }} />
            </b>
            <small className="muted dk-u2-sub">
              <DtText k="disc.round_sub_ask" v={{ n: <Rs m={roundOff} /> }} />
            </small>
          </div>
          <button type="button" className="tk-btn tk-btn--lg tk-btn--ok" onClick={askRound}>
            <Ico n="shield" />
            {dt('disc.ask_short')} <Kbd k="R" />
          </button>
        </div>
      )}
      <div className="tk-sec">{dt('disc.or')}</div>
      <SegLocal<'amount' | 'percent'>
        items={[
          ['amount', dt('disc.amount')],
          ['percent', dt('disc.percent')],
        ]}
        sel={kind}
        onSel={(k) => {
          setKind(k);
          setText('');
        }}
      />
      <div className="dk-in is-focus dk-u2-h72">
        <span>{dt(kind === 'percent' ? 'disc.percent' : 'disc.amount')}</span>
        <input className="money dk-u2-big" dir="ltr" inputMode="numeric" autoFocus aria-label={dt(kind === 'percent' ? 'disc.percent' : 'disc.amount')} placeholder={kind === 'percent' ? '0 %' : 'Rs 0'} value={text} onChange={(e) => setText(e.currentTarget.value.replace(/[^\d.]/g, '').slice(0, 7))} />
        {off > 0 && (
          <span className="muted dk-u2-w700" dir="ltr">
            {'− '}
            {`Rs ${Math.round(off / 100).toLocaleString('en-US')}`}
          </span>
        )}
      </div>
      <div className="dk-fld">
        <label>{dt('disc.reason')}</label>
        <Reasons items={reasons.map((r) => [r.code, reasonLabel(r.code, reasons)] as [string, ReactNode])} sel={reason} onSel={setReason} />
      </div>
      <div className="dk-kv dk-kv--b">
        {dt('disc.new_total')}
        <Money m={previewTotal(t, off)} />
      </div>
    </Sheet>
  );
}
