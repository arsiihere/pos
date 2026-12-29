import { useState } from 'react';
import { t } from '../../i18n';
import { amount, countUnit, named, perUnit, po, rs } from '../purchase/words';
import { useShell } from '../staff/shell/hooks';
import { visibleScreens } from '../staff/shell/screens';
import { Choice } from '../suppliers/forms';
import { amountOf, goodOf } from './bill';
import type { Line } from './draft';
import type { FormItem } from './forms';
import { goodStock } from './order-goods';
import { Field, FormDialog } from './parts';
import { parseQty, readQty } from './qty';

/** O-26: money taken for goods that all went back is a bill on the supplier's page; who has no such page here is told whom to ask (QA P8B-18) */
export function useTookMoney(): string {
  const { screens, permissions } = useShell();
  return po(visibleScreens(screens ?? [], permissions).includes('suppliers') ? 'bad.took_money' : 'bad.took_money_ask');
}

/** O-26, picture 58: how much was bad, and whether it is in the bill all the same */
export function BadDialog({ line, item, onClose, onDone }: { line: Line; item: FormItem; onClose: () => void; onDone: (l: Line) => void }) {
  const [came, setCame] = useState(line.qty);
  const [back, setBack] = useState(line.bad?.qty ?? '');
  const [charged, setCharged] = useState(line.bad?.charged ?? false);
  const [no, setNo] = useState<string | null>(null);
  const tookMoney = useTookMoney();
  const now = (c: boolean): Line => ({ ...line, qty: came, bad: { qty: back, charged: c } });
  const [a, b] = [parseQty(came), parseQty(back)];
  const both = a !== null && b !== null && b.qty_num > 0;
  const over = both && b.qty_num * a.qty_den > a.qty_num * b.qty_den;
  const all = both && !over && goodOf(now(false)) === null;
  const good = both && !over && !all ? goodStock(now(false), item) : null;
  const bill = (c: boolean): bigint | null => {
    const m = amountOf(now(c), item);
    return good === null || (m.k !== 'typed' && m.k !== 'grey') ? null : m.minor;
  };
  const [bare, whole] = [bill(false), bill(true)];
  const per = item.stock_unit === 'piece' ? 1n : 1000n;
  const exact = whole === null || good === null || good === 0 ? null : (2n * whole * per + BigInt(good)) / (2n * BigInt(good));
  // only shown, never sent: whole rupees from Rs 100 on
  const each = exact === null || exact < 10_000n ? exact : ((exact + 50n) / 100n) * 100n;
  const done = () => {
    const c = readQty(came, item, line.unit);
    if (!c.ok) return setNo(po('bad_number'));
    if (back.trim() === '' || (b !== null && b.qty_num === 0)) return onDone({ ...line, qty: came, bad: undefined, seen: true });
    if (!readQty(back, item, line.unit).ok) return setNo(po('bad_number'));
    if (over) return setNo(po('bad.too_much'));
    onDone({ ...now(charged && !all), absent: undefined, seen: true });
  };
  const box = (label: string, name: string, value: string, set: (v: string) => void) => (
    <Field label={label}>
      <span className="kh-in kh-amt" dir="ltr">
        <input name={name} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => (setNo(null), set(e.target.value))} />
        <span>{countUnit(line.unit)}</span>
      </span>
    </Field>
  );
  return (
    <FormDialog title={`${named(item.name)}: ${po('bad.title')}`} cancel={t('common.cancel')} onClose={onClose} error={no ?? (over ? po('bad.too_much') : null)} submit={<button type="button" className="btn btn--primary" data-bad-done="" onClick={done}>{po('done')}</button>}>
      <div className="kh">
        <div className="kh-two">
          {box(po('bad.came'), 'bad-came', came, setCame)}
          {box(po('bad.back'), 'bad-back', back, setBack)}
        </div>
        {good !== null && (
          <p className="kh-note is-ok" role="status">
            <b>{po('bad.stock', { qty: amount(good, item.stock_unit as 'g' | 'ml' | 'piece') })}</b>
          </p>
        )}
        {all && (
          <p className="kh-note" role="status" data-all-bad="">
            <b>{po('bad.all')}</b>
            <span>{tookMoney}</span>
          </p>
        )}
        {good !== null && (
          <>
            <h3>{po('bad.paid')}</h3>
            <Choice
              label={po('bad.paid')}
              name="charged"
              value={charged ? 'yes' : 'no'}
              options={[
                { k: 'no', text: po('bad.no'), ...(bare !== null && { sub: po('bad.bill', { money: rs(Number(bare)) }) }) },
                { k: 'yes', text: po('bad.yes'), ...(whole !== null && each !== null && { sub: po('bad.bill_yes', { money: rs(Number(whole)), rate: rs(Number(each)), unit: perUnit(item.stock_unit as 'g' | 'ml' | 'piece') }) }) },
              ]}
              onPick={(k) => setCharged(k === 'yes')}
            />
          </>
        )}
      </div>
    </FormDialog>
  );
}
