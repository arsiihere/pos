import type { SupplierBillWire, SupplierLineWire, SupplierStatementResponse, SupplierWire } from '@pos/events';
import { useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { amount as qtyWords, po } from '../purchase/words';
import { useSend, type Send } from './api';
import { AmountBox, boxOf, Choice, DateBox, Foot, Lock, minorOf, SupplierPicker, SureDialog, TextBox } from './forms';
import { day, happened, named, rs } from './format';
import { useOldDates } from './old-date';
import { billName } from './PayForm';
import { Moved } from './Statement';

// 14 v0.3 P-13 – P-17, P-30 (pictures 37, 40, 43): the forms that write on a supplier's page and move no drawer.

interface FormProps {
  today: string;
  /** the day it starts with, else today */
  on?: string;
  onCancel: () => void;
  onDone: (said: string) => void;
}
type Bad = { at: string | null; wrong: (at: string, text: string) => void; clear: () => void };
function useBad(send: Send): Bad {
  const [at, setAt] = useState<string | null>(null);
  return { at, wrong: (x, text) => (setAt(x), send.say(text)), clear: () => (setAt(null), send.say(null)) };
}
/** P-15: "Already there: Rs 22,000 on 20 Dec." */
type Same = { date: string; amount_minor: number };
const sameOf = (details: Record<string, unknown>): Same => details as unknown as Same;
const sameText = (s: Same): string => fill(t('kh.same.there'), { amount: rs(s.amount_minor), day: day(s.date) });

/** P-15 (picture 43): gas, charcoal, a repair */
export function AddBillForm({ list, supplier_id, today, on = today, onCancel, onDone }: FormProps & { list: readonly SupplierWire[]; /** null = picked here */ supplier_id: string | null }) {
  const send = useSend();
  const bad = useBad(send);
  const old = useOldDates(send, today);
  const [f, setF] = useState({ supplier: supplier_id, what: '', amount: '', date: on });
  const [same, setSame] = useState<Same | null>(null);
  const set = (p: Partial<typeof f>) => (bad.clear(), setF({ ...f, ...p }));
  const save = async (sure = false) => {
    const amount = minorOf(f.amount);
    if (f.supplier === null) return bad.wrong('supplier', t('kh.err.supplier'));
    if (f.what.trim() === '') return bad.wrong('what', t('kh.err.what'));
    if (amount === null || amount === 0) return bad.wrong('amount', t('kh.err.amount'));
    if (f.date === '' || f.date > today) return bad.wrong('date', t('kh.err.date'));
    if (old.ask([{ name: 'date', date: f.date }], () => void save(sure))) return;
    const r = await send.run('AddSupplierBill', { supplier_id: f.supplier, date: f.date, amount_minor: amount, what: f.what.trim(), ...(sure ? { confirm_same: true } : {}) });
    if (r === null) return;
    if (r.ok) return onDone(fill(t('kh.bill.saved'), { amount: rs(amount) }));
    if (r.error.kind !== 'api') return;
    if (r.error.code === 'SUPPLIER_BILL_SAME') {
      send.say(null);
      setSame(sameOf(r.error.details));
    } else setSame(null);
  };
  return (
    <section className="kh-card kh-narrow" data-form="bill">
      <Lock send={send}>
      <p className="kh-sub">{t('kh.bill.about')}</p>
      {supplier_id === null && <SupplierPicker list={list} value={f.supplier} bad={bad.at === 'supplier'} onPick={(supplier) => set({ supplier })} />}
      <TextBox label={t('kh.what_for')} name="what" max={60} value={f.what} bad={bad.at === 'what'} onChange={(what) => set({ what })} />
      <div className="kh-two">
        <AmountBox label={t('kh.amount')} value={f.amount} bad={bad.at === 'amount'} onChange={(amount) => set({ amount })} />
        <DateBox label={t('kh.bill.date')} value={f.date} max={today} bad={bad.at === 'date'} onChange={(date) => set({ date })} />
      </div>
      </Lock>
      <Foot send={send} label={t('kh.save')} onCancel={onCancel} onSend={() => void save()} />
      {old.question}
      {same !== null && <SureDialog title={sameText(same)} text={t('kh.same.again')} no={t('kh.no')} yes={t('kh.same.yes')} send={send} onNo={() => setSame(null)} onYes={() => void save(true)} />}
    </section>
  );
}

/** P-16: what may be reduced */
export const canReduce = (b: SupplierBillWire): boolean => b.bill_id !== null && b.kind !== 'money_back' && b.amount_minor !== null && b.amount_minor > 0 && b.settle !== 'petty_cash';

/** P-16 (picture 40): money only. `onCorrect`: the delivery's own form, which lowers the stock and the bill together. */
export type Stock = 'told' | 'ask' | null;
export function ReduceForm({ bills, bill_id, today, on = today, onCancel, onDone, onCorrect }: Omit<FormProps, 'onDone'> & { bills: readonly SupplierBillWire[]; bill_id: string | null; /** `stock`: goods went back (P-16); 'ask' = of a typed bill, and nobody knows if they ever were in the stock (15 O-26, QA P8B-40) */ onDone: (p: { stock: Stock }) => void; onCorrect: ((receipt_event_id: string) => void) | null }) {
  const send = useSend();
  const bad = useBad(send);
  const may = bills.filter(canReduce);
  const [f, setF] = useState<{ bill: string; reason: 'sent_back' | 'let_off' | null; amount: string; date: string; note: string }>({ bill: bill_id ?? (may.length === 1 ? may[0]!.bill_id! : ''), reason: null, amount: '', date: on, note: '' });
  const [sure, setSure] = useState(false);
  const set = (p: Partial<typeof f>) => (bad.clear(), setF({ ...f, ...p }));
  const bill = may.find((b) => b.bill_id === f.bill);
  const off = minorOf(f.amount) ?? 0;
  const left = bill === undefined ? null : bill.amount_minor! - off;
  // P-16: never twice for the same goods
  const corrected = bill !== undefined && bill.kind === 'delivery' && bill.first_amount_minor !== null && bill.first_amount_minor > bill.amount_minor! + bill.reduced_minor + bill.petty_minor - bill.petty_over_minor;
  const correctFirst = f.reason === 'sent_back' && bill?.kind === 'delivery' && !bill.day_has_sheet && bill.receipt_event_id !== null && onCorrect !== null;
  const save = async (yes = false) => {
    if (bill === undefined) return bad.wrong('bill', t('kh.err.bill'));
    if (f.reason === null) return bad.wrong('reason', t('kh.err.reason'));
    if (off === 0) return bad.wrong('amount', t('kh.err.amount'));
    if (left! < 0) return bad.wrong('amount', fill(t('kh.reduce.too_much'), { amount: rs(bill.amount_minor!) }));
    if (f.date === '' || f.date > today || f.date < bill.date) return bad.wrong('date', fill(t('kh.reduce.date'), { day: day(bill.date) }));
    if (f.note.trim() === '') return bad.wrong('note', t('kh.err.note'));
    if (corrected && f.reason === 'sent_back' && !yes) return setSure(true);
    const r = await send.run('ReduceSupplierBill', { bill_id: f.bill, amount_minor: off, reason: f.reason, date: f.date, note: f.note.trim() });
    if (r === null) return;
    if (r.ok) onDone({ stock: f.reason !== 'sent_back' ? null : bill.kind === 'bill' ? 'ask' : 'told' });
    else if (r.error.kind === 'api') setSure(false);
  };
  if (may.length === 0) {
    return (
      <section className="kh-card kh-narrow">
        <p>{t('kh.reduce.none')}</p>
        <p className="kh-sub">{t('kh.reduce.older')}</p>
      </section>
    );
  }
  return (
    <section className="kh-card kh-narrow" data-form="reduce">
      <Lock send={send}>
      <label className="inv-fld">
        <span className="inv-fld__l">{t('kh.bill')}</span>
        <select className="kh-in" name="bill" value={f.bill} aria-invalid={bad.at === 'bill' || undefined} onChange={(e) => set({ bill: e.target.value })}>
          <option value="">{t('kh.f.pick')}</option>
          {may.map((b) => (
            <option key={b.bill_id} value={b.bill_id!}>
              {fill(t('kh.reduce.option'), { what: billName(b), day: day(b.date), amount: rs(b.amount_minor!) })}
            </option>
          ))}
        </select>
      </label>
      <Choice label={t('kh.reason')} name="reason" value={f.reason} options={(['sent_back', 'let_off'] as const).map((k) => ({ k, text: t(`kh.reduce.${k}`) }))} onPick={(reason) => set({ reason })} />
      {correctFirst && (
        <div className="kh-note" data-correct-first="">
          <p>
            <b>{t('kh.reduce.correct_first')}</b> {t('kh.reduce.correct_why')}
          </p>
          <div className="kh-btns">
            <button type="button" className="btn" onClick={() => onCorrect(bill.receipt_event_id!)}>
              {t('kh.reduce.correct')}
            </button>
          </div>
        </div>
      )}
      {bill?.refused.map((x) => (
        <p key={`${x.name}${x.charged}`} className="kh-note" data-refused={x.charged ? 'charged' : ''}>
          {po(x.charged ? 'bad.reduce_paid' : 'bad.reduce', { qty: `${named(x.name)} ${qtyWords(x.qty, x.stock_unit as 'g' | 'ml' | 'piece')}` })}
        </p>
      ))}
      {corrected && <p className="kh-wrn">{correctedText(bill)}</p>}
      <div className="kh-two">
        <AmountBox label={t('kh.reduce.off')} value={f.amount} bad={bad.at === 'amount'} onChange={(amount) => set({ amount })} />
        <DateBox label={t('kh.col.date')} value={f.date} {...(bill === undefined ? {} : { min: bill.date })} max={today} bad={bad.at === 'date'} onChange={(date) => set({ date })} />
      </div>
      <TextBox label={t('kh.reason')} name="note" max={200} value={f.note} bad={bad.at === 'note'} onChange={(note) => set({ note })} />
      {left !== null && off > 0 && left >= 0 && <p>{fill(t('kh.reduce.becomes'), { amount: rs(left) })}</p>}
      <p className="kh-sub">{t('kh.reduce.twice')}</p>
      {bill_id === null && <p className="kh-sub">{t('kh.reduce.older')}</p>}
      </Lock>
      <Foot send={send} label={t('kh.save')} onCancel={onCancel} onSend={() => void save()} />
      {sure && bill !== undefined && <SureDialog title={correctedText(bill)} text={t('kh.reduce.sure')} no={t('kh.no')} yes={t('kh.reduce.yes')} send={send} onNo={() => setSure(false)} onYes={() => void save(true)} />}
    </section>
  );
}
const correctedText = (b: SupplierBillWire): string => fill(t('kh.reduce.corrected'), { from: rs(b.first_amount_minor!), to: rs(b.amount_minor! + b.reduced_minor + b.petty_minor - b.petty_over_minor) });

/** P-13, P-14 (picture 43): what was owed before the start */
export function OpeningForm({ data, today, onCancel, onDone }: FormProps & { data: SupplierStatementResponse }) {
  const send = useSend();
  const bad = useBad(send);
  const old = useOldDates(send, today);
  const [bills, setBills] = useState([{ date: '', amount: '' }]);
  const [advance, setAdvance] = useState<string | null>(null);
  const put = (i: number, p: Partial<(typeof bills)[number]>) => (bad.clear(), setBills(bills.map((b, n) => (n === i ? { ...b, ...p } : b))));
  const save = async () => {
    const typed = bills.map((b, i) => ({ ...b, i })).filter((b) => b.date !== '' || b.amount !== '');
    const money = advance === null ? null : minorOf(advance);
    for (const b of typed) {
      if ((minorOf(b.amount) ?? 0) === 0) return bad.wrong(`amount.${b.i}`, t('kh.err.amount'));
      if (b.date === '' || b.date > today) return bad.wrong(`date.${b.i}`, t('kh.err.date'));
    }
    if (typed.length === 0 && (money ?? 0) === 0) return bad.wrong(advance === null ? 'amount.0' : 'advance', t('kh.err.amount'));
    if (old.ask(typed.map((b) => ({ name: `date.${b.i}`, date: b.date })), () => void save())) return;
    const r = await send.run('EnterOpeningBalance', { supplier_id: data.supplier.supplier_id, bills: typed.map((b) => ({ date: b.date, amount_minor: minorOf(b.amount)! })), ...((money ?? 0) > 0 ? { advance_minor: money! } : {}) });
    if (r?.ok === true) onDone(t('kh.opening.saved'));
  };
  const here = data.bills.filter((b) => b.bill_id !== null);
  return (
    <section className="kh-card kh-narrow" data-form="opening">
      <Lock send={send}>
      <p>{t('kh.opening.about')}</p>
      {bills.map((b, i) => (
        <div className="kh-two" key={i}>
          <DateBox label={t('kh.bill.date')} name={`date.${i}`} value={b.date} max={today} bad={bad.at === `date.${i}`} onChange={(date) => put(i, { date })} />
          <AmountBox label={t('kh.amount')} name={`amount.${i}`} value={b.amount} bad={bad.at === `amount.${i}`} onChange={(amount) => put(i, { amount })} />
        </div>
      ))}
      {advance !== null && <AmountBox label={t('kh.opening.advance')} name="advance" value={advance} bad={bad.at === 'advance'} onChange={(v) => (bad.clear(), setAdvance(v))} />}
      <div className="kh-btns">
        {bills.length < 30 && (
          <button type="button" className="btn" onClick={() => setBills([...bills, { date: '', amount: '' }])}>
            + {t('kh.opening.more')}
          </button>
        )}
        {advance === null && (
          <button type="button" className="btn" onClick={() => setAdvance('')}>
            {t('kh.list.they_have')}
          </button>
        )}
      </div>
      <div className="kh-note">
        <p>
          <b>{t('kh.opening.here')}</b>
        </p>
        {here.length === 0 && <p>{t('kh.opening.nothing')}</p>}
        {here.map((b) => (
          <p key={b.bill_id}>{b.amount_minor === null ? fill(t('kh.opening.to_follow'), { what: billName(b), day: day(b.date) }) : fill(t('kh.reduce.option'), { what: billName(b), day: day(b.date), amount: rs(b.amount_minor) })}</p>
        ))}
      </div>
      </Lock>
      <Foot send={send} label={t('kh.save')} onCancel={onCancel} onSend={() => void save()} />
      {old.question}
    </section>
  );
}

export interface Moving {
  receipt_event_id: string;
  date: string;
  amount_minor: number | null;
  /** null = it has no supplier yet (P-18) */
  from: string | null;
  /** the goods and who wrote it, for one without a supplier (P-18) */
  goods?: string;
  /** already paid of it: that money stays with who got it */
  paid_minor?: number;
}
/** P-17: whose delivery it is. No stock and no price moves. */
export function MoveForm({ list, of, onCancel, onDone }: Omit<FormProps, 'today'> & { list: readonly SupplierWire[]; of: Moving }) {
  const send = useSend();
  const bad = useBad(send);
  const [f, setF] = useState<{ supplier: string | null; settle: 'later' | 'petty_cash' | null; note: string }>({ supplier: null, settle: null, note: '' });
  const [same, setSame] = useState<Same | null>(null);
  const set = (p: Partial<typeof f>) => (bad.clear(), setF({ ...f, ...p }));
  const save = async (sure = false) => {
    if (f.supplier === null) return bad.wrong('supplier', t('kh.err.supplier'));
    if (of.from === null && f.settle === null) return bad.wrong('settle', t('kh.err.settle'));
    if (f.note.trim() === '') return bad.wrong('note', t('kh.err.note'));
    const r = await send.run('ChangeDeliverySupplier', { receipt_event_id: of.receipt_event_id, supplier_id: f.supplier, note: f.note.trim(), ...(of.from === null ? { settle: f.settle! } : {}), ...(sure ? { confirm_same: true } : {}) });
    if (r === null) return;
    if (r.ok) return onDone(fill(t('kh.move.saved'), { name: named(list.find((s) => s.supplier_id === f.supplier)?.name ?? '') }));
    if (r.error.kind !== 'api') return;
    if (r.error.code === 'SUPPLIER_BILL_SAME') {
      send.say(null);
      setSame(sameOf(r.error.details));
    } else setSame(null);
  };
  return (
    <section className="kh-card kh-narrow" data-form="move">
      <Lock send={send}>
      <p>
        {of.goods !== undefined && <>{of.goods}<br /></>}
        <b>{of.amount_minor === null ? fill(t('kh.move.of_to_follow'), { day: day(of.date) }) : fill(t('kh.reduce.option'), { what: t('kh.kind.delivery'), day: day(of.date), amount: rs(of.amount_minor) })}</b>
      </p>
      <SupplierPicker list={list} value={f.supplier} but={of.from} bad={bad.at === 'supplier'} onPick={(supplier) => set({ supplier })} />
      {of.from === null && (
        <Choice
          label={t('kh.settle')}
          name="settle"
          value={f.settle}
          options={[
            { k: 'later', text: t('kh.settle.later'), sub: t('kh.settle.later_sub') },
            { k: 'petty_cash', text: t('kh.settle.petty_cash'), sub: t('kh.settle.petty_cash_sub') },
          ]}
          onPick={(settle) => set({ settle })}
        />
      )}
      <TextBox label={t('kh.reason')} name="note" max={200} value={f.note} bad={bad.at === 'note'} onChange={(note) => set({ note })} />
      {(of.paid_minor ?? 0) > 0 && (
        <div className="kh-note">
          <p>{fill(t('kh.move.paid'), { amount: rs(of.paid_minor!), name: named(list.find((s) => s.supplier_id === of.from)?.name ?? '') })}</p>
        </div>
      )}
      </Lock>
      <Foot send={send} label={t('kh.save')} onCancel={onCancel} onSend={() => void save()} />
      {same !== null && <SureDialog title={sameText(same)} text={t('kh.same.again')} no={t('kh.no')} yes={t('kh.same.yes')} send={send} onNo={() => setSame(null)} onYes={() => void save(true)} />}
    </section>
  );
}

/** P-30: an entry taken back; a counter payment whose shift is over may bring the right one with it. */
export function UndoForm({ line, data, list, pageOf, onCancel, onDone, onStale }: Omit<FormProps, 'today'> & { line: SupplierLineWire; data: SupplierStatementResponse; list: readonly SupplierWire[]; /** another supplier's page as it stands now */ pageOf: (supplier_id: string) => Promise<{ seen_seq: number; balance_minor: number } | null>; onStale: () => void }) {
  const send = useSend();
  const bad = useBad(send);
  const own = data.supplier.supplier_id;
  const [f, setF] = useState<{ note: string; right: boolean; supplier: string | null; amount: string }>({ note: '', right: false, supplier: own, amount: boxOf(Math.abs(line.debt_minor)) });
  const [over, setOver] = useState<number | null>(null);
  const set = (p: Partial<typeof f>) => (bad.clear(), setF({ ...f, ...p }));
  const counter = line.source === 'counter';
  const save = async (sure = false) => {
    if (f.note.trim() === '') return bad.wrong('note', t('kh.err.note'));
    let correct: { supplier_id: string; amount_minor: number; seen_seq: number; confirm_advance?: boolean } | undefined;
    if (f.right) {
      const amount = minorOf(f.amount);
      if (f.supplier === null) return bad.wrong('supplier', t('kh.err.supplier'));
      if (amount === null || amount === 0) return bad.wrong('amount', t('kh.err.amount'));
      if (f.supplier === own && amount === Math.abs(line.debt_minor)) return bad.wrong('amount', t('kh.undo.same'));
      const page = f.supplier === own ? data : await pageOf(f.supplier);
      if (page === null) return bad.wrong('supplier', t('inventory.hub_down'));
      correct = { supplier_id: f.supplier, amount_minor: amount, seen_seq: page.seen_seq, ...(sure ? { confirm_advance: true } : {}) };
    }
    const r = await send.run('UndoSupplierEntry', { entry_id: line.entry_id, note: f.note.trim(), ...(correct === undefined ? {} : { correct }) });
    if (r === null) return;
    if (r.ok) return onDone(t(f.right ? 'kh.undo.saved_right' : 'kh.undo.saved'));
    if (r.error.kind !== 'api') return;
    if (r.error.code === 'SUPPLIER_OVERPAID') {
      send.say(null);
      return setOver(Number(r.error.details['advance_minor']));
    }
    setOver(null);
    if (['SUPPLIER_CHANGED', 'SUPPLIER_ENTRY_UNDONE', 'SUPPLIER_PAYMENT_WAITING'].includes(r.error.code)) onStale();
  };
  return (
    <section className="kh-card kh-narrow" data-form="undo">
      <Lock send={send}>
      <p>
        <b>{happened(line)}</b>{line.kind !== 'agreed' && <> <span className="kh-nw"><Moved line={line} /></span>, {day(line.date)}</>}
      </p>
      {counter && (
        <div className="kh-note">
          <p>{line.can_undo === 'drawer' ? t(line.kind === 'money_back' ? 'kh.undo.drawer_out' : 'kh.undo.drawer') : fill(t('kh.undo.no_drawer'), { day: day(line.date) })}</p>
        </div>
      )}
      {line.kind === 'opening' && <p>{t('kh.undo.opening')}</p>}
      {(line.kind === 'bill' || line.kind === 'opening') && <p className="kh-sub">{t('kh.undo.bill')}</p>}
      <TextBox label={t('kh.reason')} name="note" max={200} value={f.note} bad={bad.at === 'note'} onChange={(note) => set({ note })} />
      {line.can_correct && (
        <label className="kh-tick kh-li">
          <span>
            <input type="checkbox" name="right" checked={f.right} onChange={(e) => set({ right: e.target.checked })} />
            <span>{t('kh.undo.right')}</span>
          </span>
        </label>
      )}
      {f.right && (
        <>
          <SupplierPicker list={list} value={f.supplier} bad={bad.at === 'supplier'} onPick={(supplier) => set({ supplier })} />
          <AmountBox label={t('kh.undo.right_amount')} value={f.amount} bad={bad.at === 'amount'} onChange={(amount) => set({ amount })} />
        </>
      )}
      </Lock>
      <Foot send={send} label={t(f.right ? 'kh.undo.go_right' : 'kh.undo.go')} onCancel={onCancel} onSend={() => void save()} />
      {over !== null && <SureDialog title={fill(t('kh.pay.over'), { amount: rs(over) })} text={t('kh.pay.over_why')} no={t('kh.pay.change')} yes={t('kh.undo.over_yes')} send={send} onNo={() => setOver(null)} onYes={() => void save(true)} />}
    </section>
  );
}
