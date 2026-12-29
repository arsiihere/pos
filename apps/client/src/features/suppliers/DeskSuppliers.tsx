import type { SuppliersToPayResponse } from '@pos/events';
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { BillingTransport } from '../billing/api';
import { billingApi } from '../billing/api';
import type { ShiftPetty } from '../billing/contracts';
import { Sec } from '../desk/parts';
import { FormDialog, SendButton, StateLine } from '../inventory/parts';
import { useShell } from '../staff/shell/hooks';
import { useSend, useSupplierRead, useSupplierReads } from './api';
import { day, named, refusedText, rs } from './format';
import { Lock, TextBox } from './forms';
import { PayFields, PayOver, usePay } from './PayForm';
import './styles';

// 14 v0.3 P-21 – P-25, P-30 (picture 41): the suppliers' part of the Cash desk's rail, for whoever may record petty cash:
// the bills marked "to pay at the counter", what waits for an approval with Withdraw, and Undo on the payments of the
// own open shift.

type ToPay = SuppliersToPayResponse['suppliers'][number];
type Bill = ToPay['bills'][number];
type Entry = ShiftPetty & { supplier: NonNullable<ShiftPetty['supplier']> };

/** "Delivery today Rs 9,500, Rs 5,000 from the advance" */
function billText(b: Bill, today: string): string {
  const what = t(`kh.kind.${b.kind}`);
  const paid = b.amount_minor - b.open_minor - b.advance_minor;
  return [
    b.date === today ? fill(t('kh.desk.today'), { what, amount: rs(b.amount_minor) }) : fill(t('kh.desk.on'), { what, day: day(b.date), amount: rs(b.amount_minor) }),
    ...(b.advance_minor > 0 ? [fill(t('kh.desk.advance'), { amount: rs(b.advance_minor) })] : []),
    ...(paid > 0 ? [fill(t('kh.desk.paid'), { amount: rs(paid) })] : []),
  ].join(t('kh.comma'));
}

/** `pay`: what is to pay and what waits, over the bills to pay; `paid`: my own entries of this shift, over the bills paid */
export function DeskSuppliers({ part }: { part: 'pay' | 'paid' }) {
  const shell = useShell();
  const reads = useSupplierReads();
  const [open, setOpen] = useState<{ pay: ToPay } | { undo: Entry } | null>(null);
  const [said, setSaid] = useState<{ text: string; /** the supplier whose payment waits: said as long as it does */ waits: string | null; on: unknown; read: boolean } | null>(null);
  const [toPay, payAgain] = useSupplierRead(reads.toPay, 'to-pay', open !== null);
  const billing = useMemo(() => billingApi(shell.api as unknown as BillingTransport), [shell.api]);
  // no open shift (404): nothing of mine to take back
  const [shift, shiftAgain] = useSupplierRead(() => billing.shift(), `shift/${shell.me?.staff_id ?? ''}`);
  const rows = toPay.k === 'ready' ? toPay.data.suppliers : null;
  useEffect(() => {
    if (rows === null) return;
    setSaid((was) => {
      if (was === null || was.waits === null || was.on === rows) return was;
      return was.read && !rows.some((s) => s.supplier_id === was.waits && s.waiting !== null) ? null : { ...was, on: rows, read: true };
    });
  }, [rows]);
  // P7-20: above the list and in sight, also when the row paid stood far down in it
  const saidAt = useRef<HTMLDivElement>(null);
  const words = said?.text;
  useEffect(() => {
    if (words !== undefined) saidAt.current?.scrollIntoView?.({ block: 'nearest' });
  }, [words]);
  const list = part === 'pay' && rows !== null ? rows : [];
  const mine = part === 'paid' && shift.k === 'ready' && shift.data.state === 'open' ? shift.data.petty.filter((p): p is Entry => p.supplier?.can_undo === true) : [];
  if (list.length === 0 && mine.length === 0 && said === null && open === null) return null;

  const again = () => Promise.all([payAgain(), shiftAgain()]);
  const close = () => (setOpen(null), void again());
  const done = (text: string, waits: string | null = null) => {
    setOpen(null);
    setSaid({ text, waits, on: rows, read: false });
    void again();
  };
  return (
    <div className="kh kh-desk" data-desk-suppliers="">
      {said !== null && (
        <div ref={saidAt} data-said="">
          <StateLine tone="ok" text={said.text} />
        </div>
      )}
      {list.length > 0 && (
        <>
          <Sec icon="bill" count={list.length}>
            {t('kh.desk.title')}
          </Sec>
          {list.map((s) => (
            <SupplierRow key={s.supplier_id} s={s} today={toPay.k === 'ready' ? toPay.data.today : ''} onPay={() => (setSaid(null), setOpen({ pay: s }))} onDone={done} />
          ))}
        </>
      )}
      {(['out', 'in'] as const).map((kind) => {
        const rows = mine.filter((p) => p.kind === kind);
        return (
          rows.length > 0 && (
            <div key={kind}>
              <Sec icon="cash">{t(kind === 'out' ? 'kh.desk.done' : 'kh.desk.back')}</Sec>
              {rows.map((p) => (
                <div key={p.entry_id} className="kh-li" data-entry={p.entry_id}>
                  <span>
                    <b dir="auto">{p.supplier.name}</b>
                    <br />
                    <b className="kh-nw">{rs(p.amount_minor)}</b>
                  </span>
                  <button type="button" className="btn" onClick={() => (setSaid(null), setOpen({ undo: p }))}>
                    {t('kh.undo.go')}
                  </button>
                </div>
              ))}
            </div>
          )
        );
      })}
      {open !== null && 'pay' in open && <PayDialog s={list.find((x) => x.supplier_id === open.pay.supplier_id) ?? open.pay} limit={toPay.k === 'ready' ? toPay.data.limit_minor : 0} onClose={close} onDone={(text, waits) => done(text, waits === true ? open.pay.supplier_id : null)} onStale={() => void again()} />}
      {open !== null && 'undo' in open && <UndoDialog p={open.undo} onClose={close} onDone={done} onStale={() => void again()} />}
    </div>
  );
}

function SupplierRow({ s, today, onPay, onDone }: { s: ToPay; today: string; onPay: () => void; onDone: (said: string) => void }) {
  const shell = useShell();
  const send = useSend();
  const w = s.waiting;
  return (
    <div data-supplier={s.supplier_id}>
      <div className="kh-li">
        <span>
          <b dir="auto">{s.name}</b>
          <br />
          <b className="kh-nw">{rs(w === null ? s.bills.reduce((sum, b) => sum + b.open_minor, 0) : w.amount_minor)}</b>
          {w === null ? (
            s.bills.map((b) => (
              <span key={b.bill_id} className="kh-sub kh-desk__bill">
                {billText(b, today)}
              </span>
            ))
          ) : (
            <span className="kh-wrn kh-desk__bill">{w.direction === 'in' ? fill(t('kh.wait.in'), { amount: rs(w.amount_minor) }) : t('kh.waiting')}</span>
          )}
          {w === null && s.last_refused !== null && (
            <span className="kh-wrn kh-desk__bill">
              {refusedText(s.last_refused)} {fill(t('kh.refused.not_paid'), { amount: rs(s.last_refused.amount_minor) })}
            </span>
          )}
        </span>
        {w === null ? (
          <button type="button" className="btn btn--primary" disabled={!shell.online} onClick={onPay}>
            {t('kh.pay')}
          </button>
        ) : w.requester_staff_id !== shell.me?.staff_id ? null : (
          <button
            type="button"
            className="btn"
            disabled={send.busy || !shell.online}
            onClick={async () => {
              if ((await send.run('WithdrawRequest', { alert_id: w.alert_id }))?.ok === true) onDone(t('kh.wait.withdrawn'));
            }}
          >
            {t('kh.withdraw')}
          </button>
        )}
      </div>
      {send.error !== null && <StateLine tone="danger" text={send.error} />}
    </div>
  );
}

function PayDialog({ s, limit, onClose, onDone, onStale }: { s: ToPay; limit: number; onClose: () => void; onDone: (said: string, waits?: boolean) => void; onStale: () => void }) {
  const send = useSend();
  const pay = usePay({
    target: { supplier_id: s.supplier_id, name: s.name, balance_minor: null, seen_seq: s.seen_seq, bills: s.bills, used_minor: s.used_minor, limit_minor: limit },
    today: '', // the counter pays now: no date is asked
    send,
    sources: ['counter'],
    picks: s.bills.map((b) => b.bill_id),
    onDone,
    onStale,
  });
  return (
    <>
      <FormDialog
        title={fill(t('kh.desk.pay_to'), { name: named(s.name) })}
        onClose={onClose}
        error={send.error}
        cancel={t('common.cancel')}
        busy={send.busy}
        lost={send.lost}
        submit={<SendButton label={pay.label} busy={send.busy} running={send.busy} lost={send.lost} onClick={() => void pay.go()} />}
      >
        <div className="kh" data-form="pay">
          <PayFields pay={pay} />
        </div>
      </FormDialog>
      <PayOver pay={pay} />
    </>
  );
}

function UndoDialog({ p, onClose, onDone, onStale }: { p: Entry; onClose: () => void; onDone: (said: string) => void; onStale: () => void }) {
  const send = useSend();
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const go = async () => {
    if (note.trim() === '') {
      setBad(true);
      return send.say(t('kh.err.note'));
    }
    const r = await send.run('UndoSupplierEntry', { entry_id: p.entry_id, note: note.trim() });
    if (r?.ok === true) onDone(t('kh.undo.saved'));
    else if (r !== null && r.error.kind === 'api') onStale();
  };
  return (
    <FormDialog title={t('kh.undo')} onClose={onClose} error={send.error} cancel={t('common.cancel')} busy={send.busy} lost={send.lost} submit={<SendButton label={t('kh.undo.go')} busy={send.busy} running={send.busy} lost={send.lost} onClick={() => void go()} />}>
      <div className="kh" data-form="undo">
        <Lock send={send}>
        <p>
          <b dir="auto">{p.supplier.name}</b> <b className="kh-nw">{rs(p.amount_minor)}</b>
        </p>
        <p>{t(p.kind === 'in' ? 'kh.undo.drawer_out' : 'kh.undo.drawer')}</p>
        <TextBox label={t('kh.reason')} name="note" max={200} value={note} bad={bad} onChange={(v) => (setBad(false), send.say(null), setNote(v))} />
        </Lock>
      </div>
    </FormDialog>
  );
}
