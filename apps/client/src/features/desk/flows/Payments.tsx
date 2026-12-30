import { clearTypedBoxSelection, typedBoxSelected } from '../typed-box';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { money } from '../format';
import { dt, DtText, TText } from '../i18n';
import { methodName } from '../PayCol';
import { Ico, Money, Rs, Tm } from '../parts';
import type { FlowPayment } from '../data/flows-types';
import { AskCard, Dlg, Shield, Waiting } from './parts';
import { NoteField, noteNeeded, noteReady } from '../reason-note';

// 05 v1.0.43 DU-18 (frames MixedPay, FixCardCode; gen/frames_flows.py `pay_rows`, `fix_code`): the payments already on
// a part-paid bill, above the pay panel. ⚠️ 05 v1.0.50 S3 (replaces the 2-minute undo, DB-19 `undo_until`): no timer —
// while the bill is open, the cashier who holds it removes their own part payment with one tap (`ownRemovable`: the
// desk's own rule, the hub's RemovePayment decides); anyone else's — or a bill closed once — asks a manager (DG-5).
// Fixing a card code = remove + add (one tap on one's own, else through a manager).

export function PaymentsList({ payments, locked = false, meId, ownRemovable, clock, onUndo, onFix, onAsk, kinds }: { payments: FlowPayment[]; /** 02q QA P1-32: money went back out of this bill: the list shows it, and no `in` is removed while it stands (PC-5) */ locked?: boolean; meId: string | null; ownRemovable: boolean; kinds?: Record<string, string>; clock: (ms: number) => string; onUndo: (p: FlowPayment) => void; onFix: (p: FlowPayment) => void; onAsk: (p: FlowPayment) => void }) {
  return (
    <>
      <div className="tk-sec">{dt('rm.title')}</div>
      {payments
        .filter((p) => p.direction === 'in' || locked)
        .map((p) => {
          // ⚠️ 05 v1.0.52 QA4-6 (R4-6): every card method is a card ("Card · HBL · code …"), not only the built-in id
          const card = (kinds?.[p.mode_id] ?? (p.mode_id === 'card' ? 'card' : null)) === 'card';
          const name = methodName({ mode_id: p.mode_id, name: p.mode_name, kind: kinds?.[p.mode_id] ?? null });
          const undo = ownRemovable && p.taken_by_staff_id === meId;
          return (
            <div key={p.payment_id} className="dk-person dk-person--done" data-payment={p.payment_id} {...(p.direction === 'out' ? { 'data-given-back': '' } : {})}>
              <span className="dk-person__n">
                <Ico n={p.mode_id === 'cash' ? 'cash' : card ? 'card' : 'qr'} />
              </span>
              <div>
                <b>
                  {p.direction === 'out' && `${t('billing.desk.rm.given_back')} · `}
                  {card ? (
                    <TText k="billing.desk.method_code" v={{ method: name, code: <span className="mono" dir="ltr">{p.reference ?? ''}</span> }} />
                  ) : (
                    name
                  )}
                </b>
                <small>
                  {p.taken_by_name ?? ''}
                  {p.recorded_at != null && (
                    <>
                      {' · '}
                      <Tm>{clock(p.recorded_at)}</Tm>
                    </>
                  )}
                </small>
              </div>
              <Money m={p.direction === 'out' ? -p.amount_minor : p.amount_minor} />
              {locked && p.direction === 'in' ? null : undo && p.direction === 'in' ? (
                <button type="button" className="tk-btn dk-x-h48" data-remove-own onClick={() => onUndo(p)}>
                  <Ico n="undo" />
                  {t('billing.desk.rm.remove')}
                </button>
              ) : card && p.direction === 'in' ? (
                <button type="button" className="tk-btn dk-x-h48" onClick={() => onFix(p)}>
                  <Ico n="edit" />
                  {dt('fixref.go')}
                  <Shield />
                </button>
              ) : (
                <button type="button" className="tk-btn dk-x-h48" onClick={() => onAsk(p)}>
                  {dt('rm.ask')}
                  <Shield />
                </button>
              )}
            </div>
          );
        })}
      {/* 12r QA R-30: only where it is true; on a reopened bill also her own needs a manager */}
      {(locked || ownRemovable) && (
        <div className="tk-hint">
          <Ico n="shield" cls="ico ico--sm" />
          {t(locked ? 'billing.desk.rm.locked' : 'billing.desk.rm.note')}
        </div>
      )}
    </>
  );
}

/** FixCardCode: what was typed (red), the correct code typed big, a manager says yes on their phone */
export function FixCodeDialog({ payment, waitingMin, busy, onClose, onAsk, onWithdraw, err = null }: { payment: FlowPayment; waitingMin: number | null; busy: boolean; onClose: () => void; onAsk: (code: string) => void; onWithdraw: () => void; /** ⚠️ 05 v1.0.91 QA26-1 (class): the hub's refusal, in the dialog */ err?: ReactNode }) {
  const [code, setCode] = useState('');
  // ⚠️ 05 v1.0.55 QA5-41 (R5-41): a key outside letters and digits empties the box and says so — never trimmed silently
  const [junk, setJunk] = useState(false);
  const junkAt = useRef<number | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (waitingMin !== null) return;
      // ⚠️ 05 v1.0.86 QA21-33: Ctrl+A selects this box only (the desk's handler does it); a selected box starts afresh
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (typedBoxSelected('fixcode') && (e.key === 'Backspace' || (e.key.length === 1 && /[0-9a-z]/i.test(e.key)))) {
        clearTypedBoxSelection();
        junkAt.current = null;
        setJunk(false);
        setCode(e.key === 'Backspace' ? '' : e.key.toUpperCase());
        return;
      }
      if (e.key === 'Backspace') {
        junkAt.current = null; // QA6-24: a person's key ends a refused burst
        if (code.length <= 1) setJunk(false);
        setCode((c) => c.slice(0, -1));
      } else if (e.key.length === 1 && /[0-9a-z]/i.test(e.key)) {
        // ⚠️ 05 v1.0.58 QA6-24 (R6-24): the rest of a refused burst is dropped; the next keystroke clears the message
        if (junkAt.current !== null && e.timeStamp - junkAt.current < 80) {
          junkAt.current = e.timeStamp;
          return;
        }
        junkAt.current = null;
        if (junk) {
          setJunk(false);
          setCode(e.key.toUpperCase());
        } else setCode((c) => (c.length >= 6 ? c : c + e.key.toUpperCase()));
      } else if (e.key.length === 1) {
        setCode('');
        setJunk(true);
        junkAt.current = e.timeStamp;
      } else if (e.key === 'Enter' && code.length === 6 && !junk) onAsk(code);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [waitingMin, code, junk, onAsk]);
  const ready = code.length === 6 && !busy && waitingMin === null && !junk;
  return (
    <Dlg
      title={dt('fixref.title')}
      p={<DtText k="fixref.sub" v={{ n: <Rs m={payment.amount_minor} /> }} />}
      width={680}
      onClose={onClose}
      acts={
        <>
          <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
            {waitingMin === null ? dt('common.cancel') : dt('common.close')}
          </button>
          <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && onAsk(code)}>
            <Ico n="shield" />
            {dt('rm.ask')}
          </button>
        </>
      }
    >
      {err !== null && (
        <div className="dk-why dk-why--danger" role="alert" data-fix-err="">
          <Ico n="warn" />
          {err}
        </div>
      )}
      <div className="dk-fld">
        <label>{dt('fixref.was')}</label>
        <div className="dk-ref dk-ref--err">
          <span>
            <Ico n="card" />
          </span>
          <b dir="ltr">{payment.reference ?? ''}</b>
        </div>
      </div>
      <div className="dk-fld">
        <label>{dt('fixref.now')}</label>
        <div className="dk-ref">
          <span>
            <Ico n="card" />
          </span>
          <b dir="ltr" data-typed-box="fixcode">
            {code}
          </b>
          <span className="cur" />
        </div>
        {junk && (
          <small className="dk-x-hint15" role="alert" data-junk="">
            {t('billing.desk.only_alnum')}
          </small>
        )}
        <small className="muted dk-x-hint15">{dt('card.code_hint')}</small>
      </div>
      {waitingMin === null ? <AskCard icon="phone" title="disc.needs" /> : <Waiting min={waitingMin} onWithdraw={onWithdraw} />}
    </Dlg>
  );
}

/**
 * ⚠️ 05 v1.0.54 QA5-26 (R5-26) + QA5-7 (R5-7): removing a payment — your own (at once) or asking a manager about
 * someone else's — always asks WHY: the trail and the approver read the cashier's own reason (and note), never an
 * invented "Wrong amount". "Other" needs a note.
 */
/** ⚠️ 05 v1.0.58 QA6-12: "Cash · Rs 500 · taken by Ali. A manager has to say yes; …" */
export function rmSubText(payment: FlowPayment, kinds?: Record<string, string>): string {
  const method = methodName({ mode_id: payment.mode_id, name: payment.mode_name, kind: kinds?.[payment.mode_id] ?? null });
  // 02q QA P2-4: a give-back was not "taken by" anybody
  if (payment.direction === 'out') return fill(t('billing.desk.rm.sub_anon'), { method: `${t('billing.desk.rm.given_back')} · ${method}`, amount: money(payment.amount_minor) });
  const v = { method, amount: money(payment.amount_minor) };
  return payment.taken_by_name ? fill(t('billing.desk.rm.sub'), { ...v, name: payment.taken_by_name }) : fill(t('billing.desk.rm.sub_anon'), v);
}

export const RM_REASONS = ['wrong_amount', 'wrong_mode', 'customer_changed', 'other'] as const;
export type RmReason = (typeof RM_REASONS)[number];
export function RemoveReasonDialog({ payment, own, busy, kinds, onClose, onPick }: { payment: FlowPayment; own: boolean; busy: boolean; kinds?: Record<string, string>; onClose: () => void; onPick: (reason: RmReason, note: string | undefined) => void }) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState('');
  const pick = (r: RmReason) => {
    if (busy) return;
    if (r === 'other') return setOther(true);
    onPick(r, undefined);
  };
  return (
    <Dlg
      title={own ? t('billing.desk.rm.remove') : dt('rm.ask')}
      // ⚠️ 05 v1.0.58 QA6-12 (R6-12): the payment as it is — its real method and who took it ("Cash · Rs 500 · taken by
      // Ali"), never "a card payment" (the card-code fix's sentence)
      p={<span data-rm-sub="">{rmSubText(payment, kinds)}</span>}
      onClose={onClose}
      acts={
        <>
          <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
            {dt('common.cancel')}
          </button>
          {other && (
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-rm-other-go {...(!noteReady('other', note) || busy ? { 'aria-disabled': true as const } : {})} onClick={() => noteReady('other', note) && !busy && onPick('other', note.trim())}>
              {own ? t('billing.desk.rm.remove') : dt('rm.ask')}
            </button>
          )}
        </>
      }
    >
      <div className="dk-reasons dk-reasons--2" data-rm-reasons>
        {RM_REASONS.map((r) => (
          <button key={r} type="button" className={`tk-btn tk-btn--lg${other && r === 'other' ? ' is-sel' : ''}`} data-rm-reason={r} onClick={() => pick(r)}>
            {t(`billing.pay_remove.reason.${r}`)}
          </button>
        ))}
      </div>
      {/* ⚠️ 05 v1.0.88 QA24-12: "Note (required)" — the one rule of a reason's note (reason-note.tsx) */}
      {other && <NoteField needed={noteNeeded('other')} reasonLabel={t('billing.pay_remove.reason.other')} value={note} autoFocus onChange={setNote} />}
    </Dlg>
  );
}
