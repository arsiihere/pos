import { billChargeMinor } from '../../billing/delivery-charge';
import { defaultBillingSettings } from '@pos/events';
import { t as i18n } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { money } from '../format';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Totals } from '../../billing/contracts';
import { dt, type DeskKey } from '../i18n';
import { Ico, Money, Rs } from '../parts';
import { RowTitle } from '../Rail';
import { totalsFor } from '../model';
import type { DeskBill } from '../data/types';
import { minorOfText, Reasons, SegLocal, Sheet } from './parts';
import { pinOk, type DiscountRight } from '../../billing/discount-right';
import { NoteField, noteNeeded, noteReady, reasonWithNote } from '../reason-note';

// 05 v1.0.43 DU-16 (frames DiscountSheet, DiscountUrdu; gen/frames_flows.py `disc_body`): ⚠️ 05 v1.0.54 QA5-40 (R5-40,
// S4): no round-off preset any more; amount / percent, reason chips and the new total in cash. Every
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
/** the built-in English label of each seed code (the hub's defaults) */
const SEED_LABEL: ReadonlyMap<string, string> = new Map(defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }).discount_reasons.map((r) => [r.code, r.label]));
/**
 * ⚠️ 05 v1.0.96 DR-1 (QA27 #11): a seed code reads the desk's own en / ur word only while the branch's label for it is
 * still the built-in English one (or the branch sends none); a seed the owner renamed reads the owner's label (null here).
 */
export function seedReasonKey(code: string, ownerLabel: string | null | undefined): DeskKey | null {
  const k = REASON_KEY[code];
  if (k === undefined) return null;
  if (ownerLabel === null || ownerLabel === undefined) return k;
  return ownerLabel.trim() === SEED_LABEL.get(code) ? k : null;
}
export const reasonLabel = (code: string, reasons: ReadonlyArray<{ code: string; label: string }>) => {
  const owner = reasons.find((r) => r.code === code)?.label;
  const k = seedReasonKey(code, owner);
  return k !== null ? dt(k) : (owner ?? code);
};

/** the cash total after a discount of `d` minor: the bill's own rate and service charge share, whole rupees (preview) */
export function previewTotal(t: Totals, d: number): number {
  const sub = t.subtotal_minor - t.discount_minor;
  const after = Math.max(0, sub - d);
  // ⚠️ 05 v1.0.63 SC-1: the charge is whole rupees (the hub's scAmountOf); this preview only scales the bill's own
  const svc = sub === 0 ? 0 : Math.round((t.service_charge_minor * after) / sub / 100) * 100;
  const rate = t.taxes.reduce((a, x) => a + x.rate_bp, 0);
  return Math.round(((after + svc) * (10_000 + rate)) / 10_000 / 100) * 100;
}

export interface DiscountAsk {
  kind: 'amount' | 'percent';
  value: number;
  reason_code: string;
  /** ⚠️ 05 v1.0.59 QA7-17 (R7-17): required with reason `other` (the hub refuses it without) */
  note?: string;
  /** ⚠️ 05 v1.0.67 SM-5: the giver's own PIN (a shared screen, the role allows it) */
  pin?: string;
}

/** ⚠️ 05 v1.0.73 QA15-15: the hub's preview — the new total, or over the cap the most that can be given (null = not read) */
export type DiscountPreviewed = { total_minor: number } | { max_minor: number } | null;

export function DiscountSheet({ bill, reasons, busy, err, onCancel, onAsk, preview, right = 'ask', chargeName = null }: { bill: DeskBill; reasons: ReadonlyArray<{ code: string; label: string }>; busy: boolean; err: ReactNode | null; onCancel: () => void; onAsk: (a: DiscountAsk) => void; /** ⚠️ 05 v1.0.57 P9 (R6-11): the hub's real new total */ preview?: (d: { kind: 'amount' | 'percent'; value: number }) => Promise<DiscountPreviewed>; /** ⚠️ 05 v1.0.67 SM-5: give it here, with the own PIN, or ask a manager (discountRight) */ right?: DiscountRight; /** ⚠️ 12 v1.6 CH-3 (QA): the snapshot's charge item name — the discount base leaves the charge out */ chargeName?: string | null }) {
  const [kind, setKind] = useState<'amount' | 'percent'>('amount');
  // ⚠️ 05 v1.0.76 QA17-18: Amount / Percent tapped → the number field has the focus again (the first typing counts)
  const numRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // ⚠️ 05 v1.0.88 QA24-12: the one rule of a reason's note (reason-note.tsx) — the field's label and the Ask
  const needNote = reason !== null && !noteReady(reason, note);
  const [pin, setPin] = useState('');
  const t = totalsFor(bill, 'cash');
  const total = bill.totals_by_mode.find((m) => m.class === 'cash')?.total_minor ?? t.total_minor;
  const value = kind === 'percent' ? (text === '' ? null : Math.round(Number(text.replace(/[^\d.]/g, '')) * 100)) : minorOfText(text);
  // ⚠️ 12 v1.6 (QA 2026-12-21, CH-3): a whole-bill discount's base excludes the delivery charge line (as the hub does)
  const base = Math.max(0, t.subtotal_minor - (billChargeMinor(bill, chargeName) ?? 0));
  const off = value === null ? 0 : kind === 'percent' ? Math.round((base * value) / 10_000 / 100) * 100 : value;
  // ⚠️ 05 v1.0.57 P9 (R6-11): the new total is the hub's (the asked discount REPLACES the bill's; its own rates) — never a
  // desk sum ("New total Rs 4,933" for a real Rs 11,693); while it is read, nothing (never a guess)
  // ⚠️ 05 v1.0.73 QA15-15 (MINOR): the cap is checked as you type — over it the preview is the hub's DISCOUNT_TOO_LARGE
  // { max_minor }: "The most you can give is Rs N", Ask off; New total says the typed amount is refused
  // (05 v1.0.74 QA16-11 — never the total at the cap)
  const [hubTotal, setHubTotal] = useState<{ key: string; minor: number | null; max: number | null } | null>(null);
  const key = value === null || value <= 0 ? '' : `${kind}:${value}`;
  useEffect(() => {
    if (preview === undefined || key === '') return;
    let live = true;
    void preview({ kind, value: value! }).then((r) => {
      // ⚠️ 05 v1.0.74 QA16-11 (MINOR): over the cap New total is the typed amount, refused — never the total at the cap
      if (r !== null && 'max_minor' in r) {
        if (live) setHubTotal({ key, minor: null, max: r.max_minor });
        return;
      }
      if (live) setHubTotal({ key, minor: r === null ? null : r.total_minor, max: null });
    });
    return () => {
      live = false;
    };
  }, [key]); // the kind and value are in `key`
  const shownTotal = preview === undefined ? previewTotal(t, off) : hubTotal !== null && hubTotal.key === key ? hubTotal.minor : null;
  const capMax = hubTotal !== null && hubTotal.key === key && key !== '' ? hubTotal.max : null;
  const overCap = capMax !== null;
  const ready = value !== null && value > 0 && reason !== null && !needNote && !busy && off < t.subtotal_minor && !overCap && (right !== 'give_pin' || pinOk(pin));
  const ask = () => ready && onAsk({ kind, value: value!, reason_code: reason!, ...(note.trim() !== '' ? { note: note.trim() } : {}), ...(right === 'give_pin' ? { pin } : {}) });
  const giving = right !== 'ask';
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
          {/* ⚠️ 05 v1.0.72 QA14-18 (MINOR): a refusal ("The most you can give is Rs 130") is the footer's line — always in
              view, never under "Your role can give this discount" */}
          {err !== null ? (
            <span className="dk-why dk-why--danger dk-u2-needs" role="alert" data-disc-err>
              <Ico n="warn" />
              {err}
            </span>
          ) : capMax !== null ? (
            <span className="dk-why dk-why--danger dk-u2-needs" role="alert" data-disc-cap="">
              <Ico n="warn" />
              {fill(i18n('errors.DISCOUNT_TOO_LARGE'), { amount: money(capMax) })}
            </span>
          ) : (
            <span className="muted dk-u2-needs" {...(needNote ? { 'data-disc-need-note': '' } : {})}>{needNote ? i18n('billing.desk.disc_add_note') : giving ? i18n(right === 'give_pin' ? 'billing.disc.give_pin_help' : 'billing.disc.give_help') : dt('disc.needs')}</span>
          )}
          <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={ask} data-disc-ask {...(giving ? { 'data-disc-give': '' } : {})}>
            <Ico n={giving ? 'percent' : 'shield'} />
            {giving ? i18n('billing.discount.apply') : dt('disc.ask')}
          </button>
        </>
      }
    >
      {/* ⚠️ 05 v1.0.54 QA5-40 (R5-40): one discount per bill — a new one replaces it (a manager approves); no round-down helper (S4) */}
      {bill.discount !== null && bill.discount.discount_minor > 0 && (
        <div className="dk-why" data-disc-replaces>
          <Ico n="percent" />
          {fill(i18n('billing.desk.disc_replaces'), { amount: money(bill.discount.discount_minor), reason: reasonWithNote(reasonLabel(bill.discount.reason_code, reasons), bill.discount.note) })}
        </div>
      )}
      <SegLocal<'amount' | 'percent'>
        items={[
          ['amount', dt('disc.amount')],
          ['percent', dt('disc.percent')],
        ]}
        sel={kind}
        onSel={(k) => {
          setKind(k);
          setText('');
          numRef.current?.focus();
        }}
      />
      <div className="dk-in is-focus dk-u2-h72">
        <span>{dt(kind === 'percent' ? 'disc.percent' : 'disc.amount')}</span>
        <input ref={numRef} className="money dk-u2-big" dir="ltr" inputMode="numeric" autoFocus aria-label={dt(kind === 'percent' ? 'disc.percent' : 'disc.amount')} placeholder={kind === 'percent' ? '0 %' : 'Rs 0'} value={text} onChange={(e) => setText(e.currentTarget.value.replace(/[^\d.]/g, '').slice(0, 7))} />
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
      {/* ⚠️ 05 v1.0.67 SM-5: a shared screen — the giver confirms with their OWN PIN (no manager) */}
      {right === 'give_pin' && (
        <div className="dk-fld">
          <label>{i18n('billing.disc.pin')}</label>
          <div className="dk-in">
            {/* ⚠️ 05 v1.0.74 QA16 NIT: the field rendered as a grey bar — one dot per digit typed, drawn by the desk */}
            <span className="dk-pin-dots" data-pin-dots aria-hidden="true" dir="ltr">
              {'●'.repeat(pin.length)}
            </span>
            <input type="password" className="dk-pin-in" inputMode="numeric" autoComplete="off" dir="ltr" aria-label={i18n('billing.disc.pin')} data-disc-pin maxLength={12} value={pin} onChange={(e) => setPin(e.currentTarget.value.replace(/\D/g, ''))} />
          </div>
        </div>
      )}
      {/* ⚠️ 05 v1.0.59 QA7-17 (R7-17): "Other" asks for a note before the Ask (never a refusal in payment words) */}
      {reason !== null && noteNeeded(reason) && <NoteField needed reasonLabel={reasonLabel(reason, reasons)} value={note} mark="disc-note" onChange={setNote} />}
      <div className="dk-kv dk-kv--b">
        {dt('disc.new_total')}
        {overCap ? (
          <span className="dk-refused" data-disc-refused="">
            {fill(i18n('billing.desk.disc_refused'), { amount: kind === 'percent' ? `${text}%` : money(off) })}
          </span>
        ) : shownTotal === null ? <span className="muted">…</span> : <Money m={key === '' ? (bill.totals_by_mode.find((m) => m.class === 'cash')?.total_minor ?? t.total_minor) : shownTotal} />}
      </div>
    </Sheet>
  );
}
