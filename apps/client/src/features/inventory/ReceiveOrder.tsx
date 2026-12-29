import { arrivedEnough } from '@pos/domain';
import type { PurchaseOrderWire } from '@pos/events';
import { useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { usePurchaseReads } from '../purchase/api';
import { addDays } from '../purchase/model';
import { CloseDialog, MoveDialog, openLines, REASONS } from '../purchase/Orders';
import { amount, comingDays, countUnit, joined, longDay, named, num, perUnit, po, rs } from '../purchase/words';
import { useSupplierRead } from '../suppliers/api';
import { Choice } from '../suppliers/forms';
import { isOut, rupees } from './bill';
import type { Line, OrderRest, ReceiveForm } from './draft';
import { BadDialog } from './BadGoods';
import { Bold } from './EntryCard';
import { type FormItem } from './forms';
import { BillLine, BillTotal, Lines, LineMoney, Pieces } from './MoveFields';
import { atOrderRates, differenceOf, goodStock, leftOf, offItems, orderedItems, outside, pickedOf, restDay, unwritten, withOrders, withoutOrders, withRoom, type ItemOrdered } from './order-goods';
import { Field, FormDialog, SendButton, useCanSend } from './parts';
import { readQty } from './qty';

// 15 v0.3 §8 S-8, S-9 (O-18 – O-26; pictures 56 – 58, 63, 64): Receive with the orders the goods are for. The receiver
// writes the weight: what was ordered shows only after a number stands and its box is left (O-18a).

const namesOf = (o: PurchaseOrderWire, filled: boolean): string => joined(openLines(o).map((l) => (filled ? `${named(l.name)} ${amount(l.rest || l.qty, l.stock_unit)}` : named(l.name))));
const dayWord = (date: string, today: string): string => (date === addDays(today, 1) ? po('recv.tomorrow') : date === today ? po('recv.today') : longDay(date));

/** O-18: the supplier's orders to pick from; nothing to pick → nothing here */
export function OrderPick({ goods, items, unitFor, filled, onChange }: { goods: ReceiveForm; items: readonly FormItem[]; unitFor: (id: string) => string; filled: boolean; onChange: (f: ReceiveForm) => void }) {
  const reads = usePurchaseReads();
  const [read] = useSupplierRead(() => reads.receive(goods.supplier_id!), `receive/${goods.supplier_id}`);
  const orders = read.k === 'ready' ? read.data.orders : [];
  const picked = goods.orders ?? [];
  const has = (o: PurchaseOrderWire) => picked.some((x) => x.order_id === o.order_id);
  // the one picked order is the form's head already
  if (orders.length === 0 || (picked.length > 0 && orders.every(has))) return null;
  const open = orders.filter((o) => openLines(o).length > 0);
  const tap = (o: PurchaseOrderWire) => {
    const next = has(o) ? picked.filter((x) => x.order_id !== o.order_id) : [...picked, pickedOf(o)];
    const bare = withoutOrders(goods, items, filled);
    onChange(next.length === 0 ? bare : withOrders(bare, next, items, unitFor, filled ? 'filled' : 'write'));
  };
  const row = (o: PurchaseOrderWire) => (
    <button key={o.order_id} type="button" className={`btn og-pick${has(o) ? ' is-on' : ''}`} aria-pressed={has(o)} data-pick-order={o.order_no} onClick={() => tap(o)}>
      <b>
        {po('recv.opt', { no: num(o.order_no) })} · {longDay(o.due_date)}
      </b>
      <small>{namesOf(o, filled) || joined(o.lines.map((l) => named(l.name)))}</small>
    </button>
  );
  const earlier = orders.filter((o) => !open.includes(o));
  return (
    <div className="kh og-picks" data-order-picks="">
      <h2>{po('recv.pick')}</h2>
      {open.map(row)}
      {earlier.length > 0 && <p className="kh-sub">{po('recv.earlier')}</p>}
      {earlier.map(row)}
      <button type="button" className={`btn og-pick${goods.separate === true ? ' is-on' : ''}`} aria-pressed={goods.separate === true} data-pick-order="none" onClick={() => onChange({ ...withoutOrders(goods, items, filled), separate: goods.separate === true ? undefined : true })}>
        <b>{po('recv.none')}</b>
      </button>
    </div>
  );
}

interface Props {
  goods: ReceiveForm;
  items: readonly FormItem[];
  bad: string | null;
  /** the open day, until the hub's own is read */
  day: string;
  filled: boolean;
  busy: boolean;
  running: boolean;
  /** Save is off: no open day */
  off: boolean;
  unitFor: (id: string) => string;
  /** what the form has to say, over its buttons */
  say: ReactNode;
  settle: ReactNode;
  onChange: (f: ReceiveForm) => void;
  onRefuse: (e: { error: string; at: string }) => void;
  onSave: (f: ReceiveForm) => void;
  onCancel: () => void;
  /** the order got another day, or was closed: nothing is left to save here */
  onGone: () => void;
}

export function ReceiveOrder({ goods, items: plain, bad, day, filled, busy, running, off, unitFor, say, settle, onChange, onRefuse, onSave: save, onCancel, onGone }: Props) {
  const reads = usePurchaseReads();
  const canSend = useCanSend();
  const [read] = useSupplierRead(() => reads.receive(goods.supplier_id ?? ''), `receive/${goods.supplier_id ?? ''}`);
  const today = read.k === 'ready' ? read.data.today : day;
  const [adding, setAdding] = useState(false);
  const [badAt, setBadAt] = useState<number | null>(null);
  const [resting, setResting] = useState(false);
  const [shut, setShut] = useState<'move' | 'close' | null>(null);
  const orders = goods.orders ?? [];
  const items = atOrderRates(plain, orders);
  const ordered = orderedItems(orders);
  const of = (id: string) => ordered.find((o) => o.stock_item_id === id);
  const item = (id: string) => items.find((x) => x.stock_item_id === id);
  const setLines = (lines: Line[]) => onChange(withRoom({ ...goods, lines }, plain, unitFor, filled));
  const setLine = (i: number, l: Line) => setLines(goods.lines.map((x, j) => (j === i ? l : x)));
  /** O-18a: they come in the next entry, so the order stays with today until then */
  const more = outside(goods, plain);
  const onSave = (f: ReceiveForm) => save(more.length === 0 ? f : { ...f, rest: { due_date: today } });
  const mine = goods.lines.flatMap((l, i) => (of(l.stock_item_id) === undefined || item(l.stock_item_id) === undefined ? [] : [{ l, i, o: of(l.stock_item_id)!, item: item(l.stock_item_id)! }]));
  const said = mine.some(({ l }) => l.seen === true || l.absent === true);
  const left = leftOf(goods, items);
  /** O-18a: nothing was weighed of what did not come, so what was ordered of it is not told (QA P8B-04) */
  const untold = (id: string) => !filled && goods.lines.some((l) => l.stock_item_id === id && l.absent === true);
  const told = (left?.items ?? []).filter((x) => !untold(x.stock_item_id));
  const leftList = joined((left?.items ?? []).map((x) => (untold(x.stock_item_id) ? named(x.name) : `${named(x.name)} ${amount(x.qty, x.stock_unit)}`)));
  const extra = goods.lines.some((l) => l.stock_item_id !== '' && of(l.stock_item_id) === undefined);
  /** nothing that came goes into the stock: the order itself is what is left to settle (O-26) */
  const nothing = mine.length > 0 && !extra && mine.every(({ l }) => isOut(l));
  const billing = goods.billing === true;
  const check = (): boolean => {
    const at = unwritten(goods);
    if (at < 0) return true;
    onRefuse({ error: po('recv.empty', { name: named(item(goods.lines[at]!.stock_item_id)?.name ?? '') }), at: `qty.${at}` });
    return false;
  };
  const noBill = (f: ReceiveForm): ReceiveForm => ({ ...f, billing: undefined, total: undefined, rounded: undefined, settle: undefined, paid_note: undefined, lines: f.lines.map((l) => ({ ...l, price: '', rate: undefined })) });
  const one = orders.length === 1 ? orders[0]! : null;
  const openIds = one === null ? [] : one.lines.filter((l) => l.closed_reason === null && !arrivedEnough(l.qty, l.arrived)).map((l) => l.order_line_id);
  const allBad = nothing && mine.some(({ l }) => l.absent !== true);
  return (
    <>
      <section className="inv-card inv-form">
        <fieldset className="inv-fs kh og-recv" disabled={busy}>
          <h2>{joined([po('recv.head', { no: orders.map((o) => num(o.order_no)).join(' + '), supplier: named(goods.supplier) })])}</h2>
          {!said && (
            <p className="kh-note" role="note">
              <b>{po(filled ? 'recv.only' : 'recv.weigh')}</b>
            </p>
          )}
          {filled && said && !nothing && <p className="kh-sub">{po('recv.only')}</p>}
          <OrderPick goods={goods} items={plain} unitFor={unitFor} filled={filled} onChange={onChange} />
          <ul className="og-rows og-recv__rows">
            {mine.map(({ l, i, o, item: x }) => (
              <OrderedRow key={l.stock_item_id} i={i} line={l} of={o} item={x} bad={bad} onChange={(n) => setLine(i, n)} onBad={() => setBadAt(i)} />
            ))}
          </ul>
          {offItems(goods, plain).map((o) => (
            <p key={o.stock_item_id} className="kh-sub" data-off={o.stock_item_id}>
              {po('recv.off', { name: named(o.name) })}
            </p>
          ))}
          {more.length > 0 && (
            <p className="kh-note" role="note" data-more="">
              {po('recv.no_room', { list: joined(more.map((o) => named(o.name))) })}
            </p>
          )}
          {nothing ? (
            <div className="kh-note" role="status" data-nothing="">
              <p>
                <b>{allBad ? po('bad.all') : po('recv.nothing')}</b>
                {allBad && (
                  <>
                    <br />
                    {po(one === null ? 'bad.all_sub_none' : 'bad.all_sub')}
                  </>
                )}
              </p>
              {one !== null && openIds.length > 0 && (
                <div className="kh-btns is-fill">
                  <button type="button" className="btn" disabled={!canSend} onClick={() => setShut('move')}>
                    {po('bad.new_day')}
                  </button>
                  <button type="button" className="btn" disabled={!canSend} onClick={() => setShut('close')}>
                    {po('bad.close')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            more.length === 0 &&
            left !== null &&
            left.items.length > 0 && (
              <div className="kh-note og-rest" role="status" data-rest="">
                <b>
                  {left.items.length === 1 && told.length === 1 && ordered.length > 1 && `${named(left.items[0]!.name)}: `}
                  {po(`recv.${told.length === 0 ? 'gone' : 'left'}${goods.rest !== undefined && 'close' in goods.rest ? '_close' : ''}`, {
                    qty: left.items.length === 1 && told.length === 1 ? amount(left.items[0]!.qty, left.items[0]!.stock_unit) : leftList,
                    day: goods.rest !== undefined && 'due_date' in goods.rest ? dayWord(goods.rest.due_date, today) : dayWord(restDay(left.orders[0]!.order, today), today),
                  })}
                </b>
                <button type="button" className="btn" onClick={() => setResting(true)}>
                  {po('change')}
                </button>
              </div>
            )
          )}
          <Lines
            lines={goods.lines}
            items={plain}
            goods={false}
            weights
            hide={(l, i) => (l.stock_item_id === '' ? !adding && bad !== `search.${i}` && (l.search ?? '') === '' : of(l.stock_item_id) !== undefined)}
            bad={bad}
            defaultUnit={unitFor}
            onLines={(lines) => (setAdding(false), setLines(lines))}
          />
          {!adding && (
            <div className="kh-btns">
              <button type="button" className="btn" data-add="" onClick={() => setAdding(true)}>
                + {po('recv.not_ordered')}
              </button>
            </div>
          )}
        </fieldset>
        {!billing && (
          <div className="inv-ft og-recv__ft">
            {say}
            {!nothing && (
              <div className="kh-btns is-fill">
                <SendButton className="og-later" label={po('recv.later')} busy={busy} running={running} disabled={off} onClick={() => check() && onSave(noBill(goods))} />
                <button type="button" className="btn btn--primary" data-bill-now="" disabled={busy} onClick={() => check() && onChange({ ...goods, billing: true })}>
                  {po('recv.now')}
                </button>
              </div>
            )}
            <button type="button" className="inv-link og-recv__x" disabled={busy} onClick={onCancel}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </section>
      {billing && !nothing && (
        <section className="inv-card inv-form og-bill" data-bill-card="">
          <fieldset className="inv-fs" disabled={busy}>
            <h2>{po('recv.bill')}</h2>
            <BillRows goods={goods} items={items} of={of} bad={bad} setLine={setLine} />
            <BillTotal goods={goods} items={items} bad={bad} onChange={onChange} />
            {settle}
          </fieldset>
          <div className="inv-ft">
            {say}
            <BillLine goods={goods} items={items} busy={busy} onChange={onChange} />
            <div className="kh-btns is-fill">
              <button type="button" className="btn" disabled={busy} data-no-bill="" onClick={() => onChange(noBill(goods))}>
                {t('common.cancel')}
              </button>
              <SendButton label={t('inventory.save')} busy={busy} running={running} disabled={off} onClick={() => check() && onSave(goods)} />
            </div>
          </div>
        </section>
      )}
      {badAt !== null && goods.lines[badAt] !== undefined && item(goods.lines[badAt]!.stock_item_id) !== undefined && (
        <BadDialog line={goods.lines[badAt]!} item={item(goods.lines[badAt]!.stock_item_id)!} onClose={() => setBadAt(null)} onDone={(l) => (setLine(badAt, l), setBadAt(null))} />
      )}
      {resting && left !== null && left.items.length > 0 && (
        <RestDialog
          title={left.items.length === 1 ? (told.length === 0 ? po('recv.when_none', { name: leftList }) : po('recv.when', { left: amount(left.items[0]!.qty, left.items[0]!.stock_unit), qty: amount(left.items[0]!.of, left.items[0]!.stock_unit) })) : po('recv.when_many', { list: leftList })}
          has={goods.rest ?? { due_date: restDay(left.orders[0]!.order, today) }}
          today={today}
          onClose={() => setResting(false)}
          onDone={(rest) => (onChange({ ...goods, rest }), setResting(false))}
        />
      )}
      {shut === 'move' && one !== null && <MoveDialog order={{ order_no: one.order_no, supplier: goods.supplier }} order_id={one.order_id} seen_seq={one.seen_seq} due_date={one.due_date} today={today} onClose={() => setShut(null)} onSaved={onGone} />}
      {shut === 'close' && one !== null && <CloseDialog of={{ order_id: one.order_id, line_ids: openIds, seen_seq: one.seen_seq, qty: null, order: { order_no: one.order_no, supplier: goods.supplier } }} start={allBad ? 'was_bad' : 'had_none'} onClose={() => setShut(null)} onSaved={onGone} />}
    </>
  );
}

function OrderedRow({ i, line, of, item, bad, onChange, onBad }: { i: number; line: Line; of: ItemOrdered; item: FormItem; bad: string | null; onChange: (l: Line) => void; onBad: () => void }) {
  const shown = line.seen === true && line.absent !== true;
  const good = goodStock(line, item);
  const diff = shown ? (differenceOf(line, item, of)?.qty ?? (good === null ? null : good - of.rest)) : null;
  /** O-18a: only a number that reads, once its box and its unit are left */
  const seen = () => line.seen !== true && readQty(line.qty, item, line.unit).ok && onChange({ ...line, seen: true });
  return (
    <li data-item={line.stock_item_id} data-line={i}>
      <div className="og-recv__row">
        <span>
          <b dir="auto">{of.name}</b>
          {shown && <small>{of.before > 0 ? po('recv.before', { qty: amount(of.ordered, of.stock_unit), came: amount(of.before, of.stock_unit) }) : po('recv.ordered', { qty: amount(of.ordered, of.stock_unit) })}</small>}
          {line.absent === true && <small className="kh-wrn">{po('recv.absent')}</small>}
        </span>
        {line.absent !== true && (
          <span
            className={`og-box${bad === `qty.${i}` ? ' is-bad' : ''}`}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) seen();
            }}
          >
            <input name={`qty.${i}`} aria-label={`${of.name}: ${t('inventory.f.qty')}`} aria-invalid={bad === `qty.${i}` || undefined} inputMode="decimal" autoComplete="off" value={line.qty} onChange={(e) => onChange({ ...line, qty: e.target.value })} />
            {item.units.length < 2 ? (
              <span>{countUnit(line.unit)}</span>
            ) : (
              <select name={`unit.${i}`} aria-label={t('inventory.f.unit')} value={line.unit} onChange={(e) => onChange({ ...line, unit: e.target.value })}>
                {item.units.map((u) => (
                  <option key={u.unit_name} value={u.unit_name}>
                    {countUnit(u.unit_name)}
                  </option>
                ))}
              </select>
            )}
          </span>
        )}
      </div>
      {line.absent !== true && item.track_piece_count && <Pieces i={i} line={line} bad={bad} onChange={onChange} />}
      {line.bad !== undefined && line.absent !== true && <p className="kh-wrn">{po(line.bad.charged ? 'bad.charged' : 'bad.line', { qty: `${num(Number(line.bad.qty))} ${countUnit(line.unit)}` })}</p>}
      {diff !== null && diff !== 0 && (
        <p className="kh-note" role="status" data-diff={diff}>
          <b>{po(diff < 0 ? 'recv.less' : 'recv.more', { qty: amount(Math.abs(diff), of.stock_unit) })}</b>
        </p>
      )}
      <div className="kh-btns">
        {line.absent === true ? (
          <button type="button" className="btn" data-came-after="" onClick={() => onChange({ ...line, absent: undefined })}>
            {po('recv.came_after')}
          </button>
        ) : (
          <>
            <button type="button" className="btn" data-bad="" onClick={onBad}>
              {po('recv.bad')}
            </button>
            <button type="button" className="btn" data-absent="" onClick={() => onChange({ ...line, qty: '', pieces: '', price: '', rate: undefined, bad: undefined, seen: undefined, absent: true })}>
              {po('recv.absent')}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

/** O-19: the bill, a row per item that came; the order's rate stands grey until a rate or the total says otherwise */
function BillRows({ goods, items, of, bad, setLine }: { goods: ReceiveForm; items: readonly FormItem[]; of: (id: string) => ItemOrdered | undefined; bad: string | null; setLine: (i: number, l: Line) => void }) {
  const rows = goods.lines.flatMap((l, i) => {
    const item = items.find((x) => x.stock_item_id === l.stock_item_id);
    return item === undefined || isOut(l) ? [] : [{ l, i, item, o: of(l.stock_item_id) }];
  });
  return (
    <>
      {rows.map(({ l, i, item, o }) => {
        const d = differenceOf(l, item, o);
        const rate = o === undefined || o.rate_minor === null || o.rate_minor === 0 ? null : o.rate_minor;
        const dear = d === null || d.rate_minor === null || d.rate_minor === 0n ? null : po(d.rate_minor > 0n ? 'recv.dearer' : 'recv.cheaper', { rate: rs(Number(d.rate_minor < 0n ? -d.rate_minor : d.rate_minor)), unit: perUnit(o!.stock_unit) });
        const less = d === null || d.qty === 0 ? null : po(d.qty < 0 ? 'recv.less' : 'recv.more', { qty: amount(Math.abs(d.qty), o!.stock_unit) });
        return (
          <div key={l.stock_item_id} className="kh og-bill__row" data-bill-item={l.stock_item_id}>
            {rows.length > 1 && <b dir="auto">{item.name}</b>}
            <LineMoney inWords={countUnit} i={i} line={l} item={item} alone={rows.length === 1} bad={bad} onChange={(n) => setLine(i, n)} />
            {rate !== null && (l.rate ?? '') + l.price !== '' && <small className="kh-sub">{po('recv.rate', { rate: named(rupees(BigInt(rate))) })}</small>}
            {dear !== null && (
              <p className="kh-note" role="status" data-difference="">
                <Bold text={po('recv.diff', { what: less === null ? dear : po('recv.what', { qty: less, rate: dear }), money: rs(Number(d!.minor! < 0n ? -d!.minor! : d!.minor!)) })} />
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}

/** O-24: "Tomorrow", another day, or it will not come */
function RestDialog({ title, has, today, onClose, onDone }: { title: string; has: OrderRest; today: string; onClose: () => void; onDone: (r: OrderRest) => void }) {
  const next = addDays(today, 1);
  const days = comingDays(today, today).filter((d) => d !== next);
  const [pick, setPick] = useState<'next' | 'day' | 'close'>('close' in has ? 'close' : has.due_date === next ? 'next' : 'day');
  const [date, setDate] = useState('due_date' in has && days.includes(has.due_date) ? has.due_date : (days.find((d) => d > next) ?? today));
  const [why, setWhy] = useState('close' in has ? has.close : 'had_none');
  return (
    <FormDialog title={title} cancel={t('common.cancel')} onClose={onClose} error={null} submit={<button type="button" className="btn btn--primary" data-rest-done="" onClick={() => onDone(pick === 'close' ? { close: why } : { due_date: pick === 'next' ? next : date })}>{po('done')}</button>}>
      <div className="kh">
        <Choice three label={title} name="rest" value={pick} options={[{ k: 'next', text: po('recv.next_day') }, { k: 'day', text: po('another_day') }, { k: 'close', text: po('it_will_not') }]} onPick={setPick} />
        {pick === 'day' && (
          <Field label={po('which_day')}>
            <select className="kh-in" name="rest_day" value={date} onChange={(e) => setDate(e.target.value)}>
              {days.map((d) => (
                <option key={d} value={d}>
                  {longDay(d)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {pick === 'close' && (
          <div className="og-reasons">
            <Choice label={po('it_will_not')} name="rest_why" value={why} options={REASONS.map((k) => ({ k, text: po(`r.${k}`) }))} onPick={setWhy} />
          </div>
        )}
      </div>
    </FormDialog>
  );
}

/** O-29: the order a delivery belongs to, on its correction; `had` = as it is stored */
export function OrderOfDelivery({ goods, had, stays, onChange }: { goods: ReceiveForm; had: string; /** false = the supplier is another one now: it leaves the old one's order */ stays: boolean; onChange: (f: ReceiveForm) => void }) {
  const reads = usePurchaseReads();
  const [read] = useSupplierRead(() => reads.receive(goods.supplier_id ?? ''), `receive/${goods.supplier_id ?? ''}`);
  const list = read.k === 'ready' ? read.data.orders : [];
  const was = stays ? had : po('recv.none');
  const value = goods.orders === undefined ? 'was' : goods.orders.length === 0 ? 'none' : goods.orders[0]!.order_id;
  const gone = value !== 'was' && value !== 'none' && !list.some((o) => o.order_id === value) ? goods.orders![0]! : null;
  if (list.length === 0 && !stays && gone === null) return null;
  return (
    <Field label={po('recv.which_order')}>
      <select
        className="inp"
        name="of-order"
        value={value}
        onChange={(e) => {
          const o = list.find((x) => x.order_id === e.target.value);
          onChange({ ...goods, orders: o !== undefined ? [pickedOf(o)] : e.target.value === 'none' ? [] : undefined });
        }}
      >
        <option value="was">{was}</option>
        {gone !== null && <option value={gone.order_id}>{po('recv.opt', { no: num(gone.order_no) })}</option>}
        {list.filter((o) => po('recv.opt', { no: num(o.order_no) }) !== was).map((o) => (
          <option key={o.order_id} value={o.order_id}>
            {po('recv.opt', { no: num(o.order_no) })} · {longDay(o.due_date)}
          </option>
        ))}
        {stays && was !== po('recv.none') && <option value="none">{po('recv.none')}</option>}
      </select>
    </Field>
  );
}

/** O-23: goods of a supplier with an open order for them, and nobody said whose they are */
export function WhichOrder({ orders, today, off, onPick, onClose }: { orders: readonly PurchaseOrderWire[]; today: string; off: boolean; /** null = none of them */ onPick: (o: PurchaseOrderWire | null) => void; onClose: () => void }) {
  const canSend = useCanSend();
  const one = orders.length === 1 ? orders[0]! : null;
  const text = (o: PurchaseOrderWire) => po('recv.of', { supplier: named(o.supplier_name ?? ''), lines: namesOf(o, true), day: o.due_date === today ? po('recv.today') : longDay(o.due_date) });
  return (
    <FormDialog
      title={one !== null ? po('recv.is_order', { no: num(one.order_no) }) : po('recv.which')}
      cancel={po('recv.no')}
      cancelOff={off || !canSend}
      onClose={onClose}
      onCancel={() => onPick(null)}
      error={null}
      submit={one === null ? null : <SendButton label={po('recv.yes', { no: num(one.order_no) })} busy={false} running={false} disabled={off} onClick={() => onPick(one)} />}
    >
      {one !== null ? (
        <p className="inv-dlg__p">{text(one)}</p>
      ) : (
        <div className="kh og-picks">
          {orders.map((o) => (
            <button key={o.order_id} type="button" className="btn og-pick" disabled={off || !canSend} data-is-order={o.order_no} onClick={() => onPick(o)}>
              <b>{po('recv.opt', { no: num(o.order_no) })}</b>
              <small>{text(o)}</small>
            </button>
          ))}
        </div>
      )}
    </FormDialog>
  );
}
