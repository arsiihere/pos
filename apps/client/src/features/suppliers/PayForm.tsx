import type { SupplierBillWire, SupplierEntryResult } from '@pos/events';
import { useMemo, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { useShell } from '../staff/shell/hooks';
import type { Send } from './api';
import { useOldDates } from './old-date';
import { AmountBox, boxOf, Choice, DateBox, Lock, minorOf, SureDialog, TextBox } from './forms';
import { day, named, rs } from './format';

// 14 v0.3 P-22 – P-29 (picture 39): money to a supplier, or back from one. The same boxes stand on a supplier's page
// (counter, owner, bank) and on the Cash desk (the counter only).

export type Source = 'counter' | 'owner' | 'bank';
export interface PayTarget {
  supplier_id: string;
  name: string;
  /** null = the Cash desk: what is owed in all is not said there (P-44) */
  balance_minor: number | null;
  seen_seq: number;
  bills: ReadonlyArray<{ bill_id: string; date: string; open_minor: number; late?: boolean; kind?: SupplierBillWire['kind']; what?: string | null }>;
  used_minor: number;
  limit_minor: number;
}
export interface PayState {
  source: Source;
  amount: string;
  picks: readonly string[];
  paid_on: string;
  reference: string;
  note: string;
}

export function usePay({ target, today, send, sources, back = false, picks = [], paid_on = today, starts, onDone, onStale }: { target: PayTarget; today: string; send: Send; sources: readonly Source[]; back?: boolean; picks?: readonly string[]; /** the day it starts with */ paid_on?: string; /** the amount it starts with while no bill is ticked; absent = what we owe */ starts?: number; /** `waits`: nothing is paid yet */ onDone: (said: string, waits?: boolean) => void; /** the page read again: something newer stands on it (P-28) */ onStale: () => void }) {
  const shell = useShell();
  const openOf = (ids: readonly string[]) => target.bills.filter((b) => ids.includes(b.bill_id)).reduce((n, b) => n + b.open_minor, 0);
  const prefill = (ids: readonly string[]) => boxOf(ids.length > 0 ? openOf(ids) : (starts ?? target.balance_minor ?? 0));
  const [s, setS] = useState<PayState>(() => ({ source: sources[0]!, amount: back ? '' : prefill(picks), picks, paid_on, reference: '', note: '' }));
  const old = useOldDates(send, today);
  const [typed, setTyped] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  /** P-27: this much more than is owed, asked about once more */
  const [over, setOver] = useState<number | null>(null);
  // P-28: the page was read again; a ticked bill that is still open stays ticked
  const ticked = s.picks.filter((id) => target.bills.some((b) => b.bill_id === id && b.open_minor > 0));
  const have = Math.max(-(target.balance_minor ?? 0), 0);
  const set = (p: Partial<PayState>) => {
    setBad(null);
    send.say(null);
    setS((was) => ({ ...was, ...p }));
  };
  const amount = minorOf(s.amount);
  const more = back || target.balance_minor === null ? 0 : Math.max((amount ?? 0) - Math.max(target.balance_minor, 0), 0);
  const counter = s.source === 'counter';
  // P-23, P-29: said before the tap; the hub decides
  const asks = counter && (shell.permissions.requiresApproval('record-petty-cash') || (back ? 0 : target.used_minor) + (amount ?? 0) > target.limit_minor);

  const pick = (id: string) => {
    const next = ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id];
    set({ picks: next, ...(typed ? {} : { amount: prefill(next) }) });
  };
  const wrong = (at: string, text: string) => {
    setBad(at);
    send.say(text);
  };
  const go = async (sure = false) => {
    if (amount === null || amount === 0) return wrong('amount', t('kh.err.amount'));
    if (back && amount > have) return wrong('amount', fill(t('kh.back.too_much'), { amount: rs(have) }));
    if (!counter && (s.paid_on === '' || s.paid_on > today)) return wrong('paid_on', t('kh.err.date'));
    if (s.source === 'bank' && s.reference.trim() === '') return wrong('reference', t('kh.err.reference'));
    if (s.source === 'owner' && s.note.trim() === '') return wrong('note', t('kh.err.note'));
    send.say(null); // what was said of the last tap is not about this one
    if (!counter && old.ask([{ name: 'paid_on', date: s.paid_on }], () => void go(sure))) return;
    if (more > 0 && !sure) return setOver(more);
    const note = s.note.trim() === '' ? {} : { note: s.note.trim() };
    const base = { supplier_id: target.supplier_id, amount_minor: amount, seen_seq: target.seen_seq, ...note };
    const extra = { ...(ticked.length > 0 && !back ? { bill_ids: ticked } : {}), ...(more > 0 || sure ? { confirm_advance: true } : {}) };
    const r = counter
      ? back
        ? await send.run('TakeSupplierMoneyBack', base)
        : await send.run('PaySupplierFromCounter', { ...base, ...extra })
      : await send.run('RecordSupplierPayment', { ...base, ...extra, direction: back ? 'back' : 'paid', source: s.source as 'owner' | 'bank', paid_on: s.paid_on, ...(s.source === 'bank' ? { reference: s.reference.trim() } : {}) });
    if (r === null) return;
    if (r.ok) {
      const waits = (r.data as SupplierEntryResult).pending !== undefined;
      return onDone(fill(t(waits ? 'kh.pay.sent' : back ? 'kh.back.saved' : 'kh.pay.saved'), { amount: rs(amount), name: named(target.name) }), waits);
    }
    if (r.error.kind === 'api') {
      if (r.error.code === 'SUPPLIER_OVERPAID') {
        send.say(null);
        return setOver(Number(r.error.details['advance_minor']));
      }
      setOver(null);
      if (['SUPPLIER_CHANGED', 'SUPPLIER_PAYMENT_WAITING', 'SUPPLIER_BILL_NOT_FOUND', 'SUPPLIER_BACK_TOO_MUCH'].includes(r.error.code)) onStale();
    }
  };
  return { s, set, setAmount: (v: string) => (setTyped(true), set({ amount: v })), pick, bad, asks, amount, ticked, have, over, noOver: () => (setOver(null), send.say(null)), go, oldDate: old.question, back, sources, target, today, send, label: asks ? t('kh.pay.ask') : back ? t('kh.save') : t('kh.pay') };
}
export type Pay = ReturnType<typeof usePay>;

const billName = (b: { kind?: SupplierBillWire['kind']; what?: string | null }): string => (b.what != null ? named(b.what) : t(b.kind === 'opening' ? 'kh.kind.opening' : b.kind === 'bill' ? 'kh.kind.bill' : b.kind === 'money_back' ? 'kh.kind.money_back' : 'kh.kind.delivery'));
export { billName };

export function PayFields({ pay }: { pay: Pay }) {
  const { s, target, back } = pay;
  const bills = useMemo(() => target.bills.filter((b) => b.open_minor > 0), [target.bills]);
  return (
    <Lock send={pay.send}>
      {target.balance_minor !== null && (
        <p>
          {t(back || pay.have > 0 ? 'kh.back.have' : 'kh.we_owe')} <b className="kh-nw">{rs(back ? pay.have : target.balance_minor)}</b>
        </p>
      )}
      {pay.sources.length > 1 && (
        <Choice
          three={pay.sources.length === 3}
          label={t(back ? 'kh.back.where' : 'kh.pay.from')}
          name="source"
          value={s.source}
          options={pay.sources.map((k) => ({ k, text: t(`kh.source.${k}`) }))}
          onPick={(source) => pay.set({ source })}
        />
      )}
      <AmountBox label={t('kh.amount')} value={s.amount} bad={pay.bad === 'amount'} onChange={pay.setAmount} />
      {s.source !== 'counter' && <DateBox label={t('kh.col.date')} name="paid_on" value={s.paid_on} max={pay.today} bad={pay.bad === 'paid_on'} onChange={(paid_on) => pay.set({ paid_on })} />}
      {s.source === 'bank' && <TextBox label={t('kh.reference')} name="reference" max={40} value={s.reference} bad={pay.bad === 'reference'} onChange={(reference) => pay.set({ reference })} />}
      {!back && bills.length > 1 && (
        <div role="group" aria-label={t('kh.pay.which')}>
          <b>{t('kh.pay.which')}</b> <span className="kh-sub">{t('kh.pay.none_ticked')}</span>
          {bills.map((b) =>
            b.bill_id === null ? null : (
              <label key={b.bill_id} className="kh-li kh-tick">
                <span>
                  <input type="checkbox" name={`bill.${b.bill_id}`} checked={pay.ticked.includes(b.bill_id)} disabled={!pay.ticked.includes(b.bill_id) && pay.ticked.length >= 20} onChange={() => pay.pick(b.bill_id)} />
                  <span>
                    {day(b.date)} {billName(b)} {b.late === true && <b className="kh-red">{t('kh.late')}</b>}
                  </span>
                </span>
                <b className="kh-nw">{rs(b.open_minor)}</b>
              </label>
            ),
          )}
        </div>
      )}
      <TextBox label={t(s.source === 'owner' ? 'kh.note' : 'kh.note.may')} name="note" max={200} value={s.note} bad={pay.bad === 'note'} onChange={(note) => pay.set({ note })} />
      {s.source === 'counter' && pay.asks && (
        <div className="kh-note" role="status">
          <p>
            <b>{t('kh.pay.will_ask')}</b>
          </p>
          {!back && <p>{fill(t('kh.pay.limit'), { limit: rs(target.limit_minor), used: rs(target.used_minor) })}</p>}
        </div>
      )}
      {s.source !== 'counter' && <p className="kh-sub">{t('kh.pay.no_drawer')}</p>}
    </Lock>
  );
}

/** P-47: an old date is asked about first; P-27: more than is owed only with a second tap */
export function PayOver({ pay }: { pay: Pay }) {
  if (pay.over === null) return pay.oldDate;
  return <SureDialog title={fill(t('kh.pay.over'), { amount: rs(pay.over) })} text={t('kh.pay.over_why')} no={t('kh.pay.change')} yes={fill(t(pay.asks ? 'kh.pay.over_ask' : 'kh.pay.over_yes'), { amount: rs(pay.amount ?? 0) })} send={pay.send} onNo={pay.noOver} onYes={() => void pay.go(true)} />;
}
