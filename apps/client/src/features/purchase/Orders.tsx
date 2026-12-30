import type { PurchaseOrderResponse, PurchaseOrderWire } from '@pos/events';
import { useEffect, useRef, useState } from 'react';
import { newUlid } from '../../app/ulid';
import { t } from '../../i18n';
import { Field, FormDialog, ItemPicker, Page, SendButton, StateLine } from '../inventory/parts';
import { useShell } from '../staff/shell/hooks';
import { useSend, useSupplierRead, whyNot, type Send } from '../suppliers/api';
import { Choice, Lock, typedRupees } from '../suppliers/forms';
import { usePurchaseReads } from './api';
import { useMoved } from './useMoved';
import { addDays, boxText, minorOf, readBox, totalOf, type Card, type CardLine } from './model';
import { LinesTable, PaperBox, SendBox, Unpriced } from './SendBox';
import { amount, boxUnit, comingDays, joined, linesText, longDay, named, nearDay, num, perUnit, po, rs, stop, when } from './words';

// 15 v0.3 O-10 – O-14 (pictures 52, 53): the orders, one order, its day, what will not come, its change.

type Reason = 'had_none' | 'elsewhere' | 'not_needed' | 'was_bad';
export const REASONS: readonly Reason[] = ['had_none', 'elsewhere', 'not_needed', 'was_bad'];
export interface Closing {
  order_id: string;
  line_ids: string[];
  seen_seq: number;
  /** "12 kg"; null = more than one item */
  qty: string | null;
  order: Named;
}
type Named = { order_no: number; supplier: string };
/** the order's page may be out of sight behind the window */
const OrderName = ({ o }: { o: Named }) => (
  <p className="inv-dlg__p">
    {po('number', { no: num(o.order_no) })} · <bdi>{o.supplier}</bdi>
  </p>
);

function useDialogSend(onSaved: () => void): [Send, (r: Promise<Awaited<ReturnType<Send['run']>>>) => Promise<void>] {
  const send = useSend();
  return [send, async (r) => void ((await r)?.ok === true && onSaved())];
}

export function CloseDialog({ of, start = 'had_none', onClose, onSaved }: { of: Closing; start?: Reason; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState<Reason>(start);
  const [send, done] = useDialogSend(onSaved);
  const go = () => void done(send.run('ClosePurchaseOrderLines', { order_id: of.order_id, line_ids: of.line_ids, reason, seen_seq: of.seen_seq }));
  return (
    <FormDialog title={of.qty === null ? po('why_not_all') : po('why_not', { qty: of.qty })} cancel={t('common.cancel')} onClose={onClose} error={send.error} busy={send.busy} lost={send.lost} submit={<SendButton label={po('save')} busy={send.busy} running={send.busy} lost={send.lost} onClick={go} />}>
      <Lock send={send}>
        <OrderName o={of.order} />
        <div className="og-reasons">
          <Choice label={po('it_will_not')} name="reason" value={reason} options={REASONS.map((k) => ({ k, text: po(`r.${k}`) }))} onPick={setReason} />
        </div>
      </Lock>
    </FormDialog>
  );
}

export function MoveDialog({ order, order_id, seen_seq, due_date, today, onClose, onSaved }: { order: Named; order_id: string; seen_seq: number; due_date: string; today: string; onClose: () => void; onSaved: () => void }) {
  const days = comingDays(today, due_date).filter((d) => d !== due_date);
  const [to, setTo] = useState(days.find((d) => d > today) ?? days[0]!);
  const [send, done] = useDialogSend(onSaved);
  return (
    <FormDialog title={po('which_day')} cancel={t('common.cancel')} onClose={onClose} error={send.error} busy={send.busy} lost={send.lost} submit={<SendButton label={po('save')} busy={send.busy} running={send.busy} lost={send.lost} onClick={() => void done(send.run('MovePurchaseOrder', { order_id, due_date: to, seen_seq }))} />}>
      <Lock send={send}>
        <OrderName o={order} />
        <Field label={po('needed_on')}>
          <select className="kh-in" name="move_to" value={to} onChange={(e) => setTo(e.target.value)}>
            {days.map((d) => (
              <option key={d} value={d}>
                {longDay(d)}
              </option>
            ))}
          </select>
        </Field>
      </Lock>
    </FormDialog>
  );
}

function DeclineDialog({ o, onClose, onSaved }: { o: PurchaseOrderWire; onClose: () => void; onSaved: () => void }) {
  const [send, done] = useDialogSend(onSaved);
  const line_ids = o.lines.filter((l) => l.closed_reason === null).map((l) => l.order_line_id);
  return (
    <FormDialog title={po('decline_ask', { no: num(o.order_no) })} cancel={t('common.cancel')} onClose={onClose} error={send.error} busy={send.busy} lost={send.lost} submit={<SendButton label={po('decline')} busy={send.busy} running={send.busy} lost={send.lost} onClick={() => void done(send.run('ClosePurchaseOrderLines', { order_id: o.order_id, line_ids, reason: 'declined', seen_seq: o.last_seq }))} />}>
      <p className="inv-dlg__p">{linesText(o.lines)}</p>
    </FormDialog>
  );
}

/** what is still to come: a line at most 2 % short has arrived (O-24) */
export const openLines = (o: PurchaseOrderWire) => o.lines.filter((l) => l.closed_reason === null && (l.arrived === 0 || l.rest > 0));
const asCard = (o: PurchaseOrderWire): CardLine[] => openLines(o).map((l) => ({ order_line_id: l.order_line_id, stock_item_id: l.stock_item_id, name: l.name, stock_unit: l.stock_unit, qty: l.qty, proposed_qty: l.proposed_qty, rate_minor: l.rate_minor, pack_qty: l.pack_qty }));

type Tab = 'way' | 'late' | 'not' | 'done';

/** the order the page opens with */
export interface OrderAt {
  order_id: string;
  late: boolean;
}

export function OrdersPage({ at = null, backLabel, onBack, onOrder }: { at?: OrderAt | null; /** where `onBack` goes; Inventory when not said */ backLabel?: string; onBack: () => void; onOrder: () => void }) {
  const { phone, permissions } = useShell();
  const reads = usePurchaseReads();
  const [tab, setTab] = useState<Tab>(at?.late === true ? 'late' : 'way');
  const [picked, setPicked] = useState<string | null>(at?.order_id ?? null);
  const [page, setPage] = useState<'list' | 'paper' | 'change'>('list');
  const [first, setFirst] = useState<'copy' | 'print' | 'phone' | null>(null);
  const [open, again] = useSupplierRead(() => reads.orders('open'), 'open', page !== 'list');
  const [done, againDone] = useSupplierRead(() => reads.orders('done'), 'done', page !== 'list');
  const read = tab === 'done' ? done : open;
  const orders = open.k === 'ready' ? open.data.orders : [];
  const by: Record<Tab, PurchaseOrderWire[]> = { way: orders.filter((o) => !o.late), late: orders.filter((o) => o.late), not: [], done: done.k === 'ready' ? done.data.orders : [] };
  const list = by[tab];
  // the picked one stays when it leaves this list, finished here or on another device (QA P8B-32)
  const seen = useRef<PurchaseOrderWire | undefined>(undefined);
  const found = [...list, ...orders, ...by.done].find((o) => o.order_id === picked);
  if (found !== undefined) seen.current = found;
  const shown = picked === null ? list[0] : (found ?? (seen.current?.order_id === picked ? seen.current : undefined));
  const [key, setKey] = useState(0);
  // after a save here another order may stand where this one stood
  const [asleep, moved] = useMoved(open.k === 'ready' ? orders.map((o) => o.order_id).join() : null);
  const onOne = picked !== null && phone;
  // phone: an order opens at its top, and the list comes back where one was
  const left = useRef<string | null>(null);
  useEffect(() => {
    if (!phone) return;
    if (picked !== null) document.querySelector('.og-orders')?.closest('main')?.scrollIntoView?.({ block: 'start' });
    else if (left.current !== null) document.querySelector(`[data-order="${list.find((o) => o.order_id === left.current)?.order_no}"]`)?.scrollIntoView?.({ block: 'center' });
    left.current = picked;
  }, [picked]);
  const refresh = () => {
    setKey((n) => n + 1);
    moved();
    void again();
    void againDone();
  };
  if (page === 'paper' && picked !== null) {
    const o = [...orders, ...by.done].find((x) => x.order_id === picked);
    return (
      <Page key="paper" title={po('paper')} backLabel={o === undefined ? po('orders') : po('number', { no: num(o.order_no) })} onBack={() => (setPage('list'), setFirst(null))}>
        <div className="kh og-pg">
          <PaperBox order_id={picked} first={first} preview />
        </div>
      </Page>
    );
  }
  if (page === 'change' && picked !== null)
    return (
      <ChangePage
        order_id={picked}
        onBack={() => (setPage('list'), refresh())}
        onSent={(waits, way) => {
          refresh();
          setFirst(waits ? null : way);
          setPage(waits ? 'list' : 'paper');
        }}
      />
    );
  return (
    <Page key="orders" title={po('orders')} {...(onOne ? { backLabel: po('orders') } : backLabel !== undefined && { backLabel })} onBack={onOne ? () => setPicked(null) : onBack} right={permissions.allowed('order-stock') ? <button type="button" className="kh-new" onClick={onOrder}>+ {po('back')}</button> : undefined}>
      <div className={`kh og-pg og-orders${picked === null ? '' : ' has-one'}`}>
        <div className="og-tabs" role="tablist">
          {(['way', 'late', 'not', 'done'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => (setTab(k), setPicked(null))}>
              {k === 'done' || k === 'not' ? po(`tab.${k}`) : po(`tab.${k}`, { n: num(by[k].length) })}
            </button>
          ))}
        </div>
        {tab === 'not' && <DidNotCome today={open.k === 'ready' ? open.data.today : null} />}
        {tab !== 'not' && read.k === 'loading' && <p className="kh-sub" role="status">{po('loading')}</p>}
        {tab !== 'not' && read.k === 'error' && <StateLine tone="danger" text={whyNot(read.error)} />}
        {tab !== 'not' && read.k === 'ready' && list.length === 0 && !(onOne && shown !== undefined) && <p className="kh-card">{po('no_orders')}</p>}
        <div className="og-cols">
          <div className="og-list">
            {list.map((o) => <OrderRow key={o.order_id} o={o} on={shown?.order_id === o.order_id} today={read.k === 'ready' ? read.data.today : o.due_date} onPick={() => setPicked(o.order_id)} />)}
          </div>
          {shown !== undefined && <Detail key={`${shown.order_id}/${key}`} row={shown} listToday={read.k === 'ready' ? read.data.today : shown.due_date} onPaper={(w) => (setPicked(shown.order_id), setFirst(w), setPage('paper'))} onChange={() => (setPicked(shown.order_id), setPage('change'))} onDone={refresh} asleep={asleep} />}
        </div>
      </div>
    </Page>
  );
}

/** what an order brings: a line as it was ordered, one closed short with what arrived of it (QA P8B-06, P8B-19) */
const cameLines = (o: PurchaseOrderWire) => o.lines.flatMap((l) => (l.closed_reason === null || l.closed_reason === 'came' ? [l] : l.arrived > 0 ? [{ ...l, qty: l.arrived }] : []));

/** what came and is still to come, and its money; when nothing did, why */
function OrderRow({ o, on, today, onPick }: { o: PurchaseOrderWire; on: boolean; today: string; onPick: () => void }) {
  const kept = cameLines(o);
  const total = totalOf(kept).minor;
  const why = kept.length > 0 ? [] : [...new Set(o.lines.flatMap((l) => (l.closed_reason === null ? [] : [l.closed_reason])))];
  return (
    <button type="button" className={`kh-card og-ord${on ? ' is-on' : ''}`} data-order={o.order_no} onClick={onPick}>
      <b>
        {po('number', { no: num(o.order_no) })} · <bdi>{o.supplier_name}</bdi>
      </b>
      <b className="og-ord__a">{kept.length === 0 ? null : total === null ? <span className="kh-sub">{po('no_rate')}</span> : rs(total)}</b>
      <span className="kh-sub">
        {nearDay(o.due_date, today)}{stop()} {linesText(kept.length === 0 ? o.lines : kept)}
      </span>
      {o.state === 'waiting' ? <span className="kh-wrn">{po('waiting')}</span> : o.late ? <span className="kh-red">{po('late')}</span> : <span>{joined(why.map((r) => po(`r.${r}`)))}</span>}
    </button>
  );
}

/** the order as it stood when this page was opened */
function useOpened(data: PurchaseOrderResponse | null): PurchaseOrderResponse | null {
  const [was, setWas] = useState(data);
  if (was === null && data !== null) setWas(data);
  return was ?? data;
}

type Version = PurchaseOrderResponse['versions'][number];
const linesKey = (v: Version): string => JSON.stringify(v.lines.map((l) => [l.stock_item_id, l.qty, l.rate_minor]));
/** approved as it was written is no change */
const approvedAs = (a: Version, b: Version): boolean => a.waits && !b.waits && linesKey(a) === linesKey(b);

/** of a closed line: what the reason is for (QA P8B-47) */
const notCome = (l: PurchaseOrderWire['lines'][number]): number => (l.arrived > 0 && l.arrived < l.qty ? l.qty - l.arrived : l.qty);

/** O-11, O-22: what somebody else wrote on this order since the page was opened: who, when and what */
function News({ was, now }: { was: PurchaseOrderResponse; now: PurchaseOrderResponse }) {
  const { clock } = useShell();
  const { versions, order: o, today } = now;
  const closed = o.lines.filter((l) => l.closed_reason !== null && was.order.lines.find((x) => x.order_line_id === l.order_line_id)?.closed_reason === null);
  const sent = versions.flatMap((v, i) => {
    if (v.version <= was.order.version) return [];
    const by = { name: v.by_name === null ? po('somebody') : named(v.by_name), time: when(v.at, clock.utcOffsetMs, today) };
    const total = totalOf(v.lines).minor;
    const before = versions[i - 1];
    return [before !== undefined && approvedAs(before, v) ? po(`sent.${v.by}`, by) : po('news', { ...by, what: joined([linesText(v.lines), ...(total === null ? [] : [rs(total)])]) })];
  });
  const moved = o.due_date !== was.order.due_date;
  if (sent.length === 0 && closed.length === 0 && !moved) return null;
  return (
    <div className="kh-note" role="alert" data-news="">
      {sent.map((x) => <b key={x}>{x}</b>)}
      {closed.map((l) => <b key={l.order_line_id}>{`${named(l.name)} ${amount(notCome(l), l.stock_unit)}: ${po(`r.${l.closed_reason!}`)}`}</b>)}
      {moved && <b>{`${po('needed_on')} ${longDay(o.due_date)}`}</b>}
    </div>
  );
}

function Detail({ row, listToday, onPaper, onChange, onDone, asleep }: { row: PurchaseOrderWire; listToday: string; onPaper: (first: 'copy' | 'print' | 'phone' | null) => void; onChange: () => void; onDone: () => void; asleep: boolean }) {
  const { clock, permissions } = useShell();
  const reads = usePurchaseReads();
  const [ask, setAsk] = useState<'move' | 'decline' | Closing | null>(null);
  const [earlier, setEarlier] = useState(false);
  const [due, setDue] = useState<string | null>(null);
  const [read, again] = useSupplierRead(() => reads.order(row.order_id), row.order_id, ask !== null);
  const data: PurchaseOrderResponse | null = read.k === 'ready' ? read.data : null;
  const was = useOpened(data);
  const o = data?.order ?? row;
  const time = (ms: number): string => when(ms, clock.utcOffsetMs, today);
  const today = data?.today ?? listToday;
  // declined or closed while it waited: the supplier never heard of it
  const told = o.first_sent_at !== null && o.state !== 'waiting';
  const versions = data?.versions ?? [];
  // who wrote one that had to wait, then who told the supplier first; a later version stands under them
  const wrote = versions[0]?.waits === true ? versions[0] : told ? null : { at: o.sent_at, by_name: o.by_name };
  const first = !told ? null : (versions.find((v) => !v.waits) ?? { at: o.first_sent_at ?? o.sent_at, by: o.sent_by, by_name: o.by_name });
  const before = versions.slice(0, -1).filter((v, i) => !approvedAs(v, versions[i + 1]!)).reverse();
  const who = (x: string | null): string => (x === null ? po('somebody') : named(x));
  const rest = openLines(o);
  const self: Named = { order_no: o.order_no, supplier: o.supplier_name ?? '' };
  const may = permissions.allowed('order-stock');
  const some = o.lines.some((l) => l.arrived > 0);
  const saved = () => (setAsk(null), void again(), onDone());
  const approve = data !== null && o.state === 'waiting' && data.may_approve;
  return (
    <section className="kh-card og-one" data-order-page={o.order_no}>
      <h2>
        {po('number', { no: num(o.order_no) })} · <bdi>{o.supplier_name}</bdi>
      </h2>
      <p className="kh-sub">
        {wrote !== null && po('written_by', { name: who(wrote.by_name), time: time(wrote.at) })}
        {wrote !== null && first !== null && <br />}
        {first !== null && po(`sent.${first.by}`, { name: who(first.by_name), time: time(first.at) })}
        {before.length > 0 && (
          <>
            <br />
            {po('changed_at', { time: time(o.sent_at) })}{' '}
            <button type="button" className="inv-link" aria-expanded={earlier} onClick={() => setEarlier((x) => !x)}>
              {po(earlier ? 'hide_earlier' : 'see_earlier')}
            </button>
          </>
        )}
      </p>
      {earlier && before.map((v) => (
        <div key={v.version} className="og-old">
          <b>{po('earlier', { time: time(v.at) })}</b>
          <LinesTable lines={v.lines.map((l) => ({ ...l, pack_qty: null }))} />
        </div>
      ))}
      {was !== null && data !== null && <News was={was} now={data} />}
      {o.state === 'waiting' && <p className="kh-wrn">{po('waiting')}</p>}
      {o.late && <p className="kh-red">{po('late')}</p>}
      <p>
        {po('needed_on')}: <b>{longDay(o.due_date)}</b>
      </p>
      {some ? <Came o={o} deliveries={data?.deliveries ?? []} /> : rest.length > 0 && <LinesTable lines={rest} />}
      {o.lines.some((l) => l.closed_reason !== null) && (
        <ul className="og-sum">
          {o.lines.flatMap((l) => (l.closed_reason === null ? [] : [<li key={l.order_line_id}><span><b dir="auto">{l.name}</b> {amount(notCome(l), l.stock_unit)}</span><span className="kh-sub">{po(`r.${l.closed_reason}`)}</span></li>]))}
        </ul>
      )}
      {totalOf(rest).minor !== null && !some && <p className="kh-big">{rs(totalOf(rest).minor!)}</p>}
      {approve && (
        <SendBox
          off={asleep}
          order={{ order_id: o.order_id, supplier_id: o.supplier_id, due_date: due ?? (o.due_date < today ? today : o.due_date), lines: asCard(o), as_of_seq: o.last_seq, replaces_seen_seq: o.last_seq }}
          today={today}
          onDue={setDue}
          onSent={(r, w) => (onDone(), r.waits ? void again() : onPaper(w))}
          onAgain={() => void again()}
          onStale={() => void again()}
        />
      )}
      {o.state !== 'done' && data !== null && (
        <div className="kh-btns">
          {approve && <button type="button" className="btn" disabled={asleep} onClick={() => setAsk('decline')}>{po('decline')}</button>}
          {may && rest.length === o.lines.length && !some && <button type="button" className="btn" disabled={asleep} onClick={onChange}>{po('change_order')}</button>}
          {may && told && <button type="button" className="btn" disabled={asleep} onClick={() => setAsk('move')}>{po('change_day')}</button>}
          {may && <button type="button" className="btn" disabled={asleep} onClick={() => setAsk({ order_id: o.order_id, line_ids: rest.map((l) => l.order_line_id), seen_seq: o.last_seq, qty: rest.length === 1 ? amount(rest[0]!.rest, rest[0]!.stock_unit) : null, order: self })}>{po('it_will_not')}</button>}
          {may && told && <button type="button" className="btn" disabled={asleep} onClick={() => onPaper(null)}>{po('paper')}</button>}
        </div>
      )}
      {o.state !== 'done' && may && rest.length > 1 && (
        <ul className="og-sum">
          {rest.map((l) => (
            <li key={l.order_line_id}>
              <span>
                <b dir="auto">{l.name}</b> {amount(l.rest, l.stock_unit)}
              </span>
              <button type="button" className="btn" disabled={asleep} onClick={() => setAsk({ order_id: o.order_id, line_ids: [l.order_line_id], seen_seq: o.last_seq, qty: `${named(l.name)} ${amount(l.rest, l.stock_unit)}`, order: self })}>
                {po('will_not')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {ask === 'move' && <MoveDialog order={self} order_id={o.order_id} seen_seq={o.last_seq} due_date={o.due_date} today={today} onClose={() => (setAsk(null), void again())} onSaved={saved} />}
      {ask === 'decline' && <DeclineDialog o={o} onClose={() => (setAsk(null), void again())} onSaved={saved} />}
      {ask !== null && typeof ask === 'object' && <CloseDialog of={ask} onClose={() => (setAsk(null), void again())} onSaved={saved} />}
    </section>
  );
}

/** O-21, O-24: per line what came and what is left; then each delivery, by whom and when */
function Came({ o, deliveries }: { o: PurchaseOrderWire; deliveries: PurchaseOrderResponse['deliveries'] }) {
  const { clock } = useShell();
  // as it was ordered; one that was not ordered by the name the hub gives it
  const name = (x: { stock_item_id: string; name?: string | null | undefined }): string | null => o.lines.find((l) => l.stock_item_id === x.stock_item_id)?.name ?? x.name ?? null;
  return (
    <>
      <ul className="og-sum">
        {o.lines.filter((l) => l.closed_reason === null || l.arrived > 0).map((l) => (
          <li key={l.order_line_id}>
            <span>
              <b dir="auto">{l.name}</b> {po('arrived', { came: amount(l.arrived, l.stock_unit), qty: amount(l.qty, l.stock_unit) })}
              {l.rest > 0 && <small className="kh-wrn">{po('rest', { qty: amount(l.rest, l.stock_unit) })}</small>}
            </span>
          </li>
        ))}
      </ul>
      {deliveries.map((d) => (
        <div key={d.event_id} className="og-old" data-came={d.event_id}>
          <b>{po('came_on', { day: longDay(d.business_date), time: when(d.at, clock.utcOffsetMs, d.business_date), name: d.by_name === null ? po('somebody') : named(d.by_name) })}</b>
          {d.lines.map((l, i) => (
            <p key={i} className="kh-sub">
              {name(l) === null ? po('recv.extra') : named(name(l)!)} {amount(l.qty, l.stock_unit)}
              {name(l) !== null && l.order_line_id === null && po('extra_too')}
            </p>
          ))}
          {d.refused.map((r, i) => (
            <p key={`r${i}`} className="kh-sub">
              {name(r) !== null && `${named(name(r)!)}: `}
              {po(r.charged ? 'bad.charged' : 'bad.line', { qty: amount(r.qty, r.stock_unit) })}
            </p>
          ))}
        </div>
      ))}
    </>
  );
}

const monthOf = (today: string, back: 0 | 1): { from: string; to?: string } => {
  if (back === 0) return { from: `${today.slice(0, 7)}-01` };
  const to = addDays(`${today.slice(0, 7)}-01`, -1);
  return { from: `${to.slice(0, 7)}-01`, to };
};
/** O-24, picture 59: ordered, did not come; `came` and `declined` are no shortfall of the supplier */
function DidNotCome({ today }: { today: string | null }) {
  const reads = usePurchaseReads();
  const [month, setMonth] = useState<'this' | 'last'>('this');
  const time = today === null ? null : monthOf(today, month === 'this' ? 0 : 1);
  const [read] = useSupplierRead(() => reads.orders('did_not_come', time ?? undefined), `not/${time?.from ?? ''}`, false);
  const orders = read.k !== 'ready' ? [] : read.data.orders.map((o) => ({ o, lines: o.lines.filter((l) => (l.closed_reason === null ? o.late && l.rest > 0 : l.closed_reason !== 'came' && l.closed_reason !== 'declined' && l.qty > l.arrived)) })).filter((x) => x.lines.length > 0);
  return (
    <div className="og-list">
      <select className="kh-in" name="month" aria-label={po('not.month')} value={month} onChange={(e) => setMonth(e.target.value as 'this' | 'last')}>
        <option value="this">{po('not.this_month')}</option>
        <option value="last">{po('not.last_month')}</option>
      </select>
      {read.k === 'loading' && <p className="kh-sub" role="status">{po('loading')}</p>}
      {read.k === 'error' && <StateLine tone="danger" text={whyNot(read.error)} />}
      {read.k === 'ready' && orders.length === 0 && <p className="kh-card">{po('not.none')}</p>}
      {orders.map(({ o, lines }) => (
        <section key={o.order_id} className="kh-card" data-short={o.order_no}>
          <div className="kh-row">
            <h2>
              <bdi>{o.supplier_name}</bdi>
            </h2>
            <span className="kh-sub">{po('not.order', { no: num(o.order_no), day: longDay(o.due_date) })}</span>
          </div>
          <ul className="og-sum og-not">
            {lines.map((l) => (
              <li key={l.order_line_id}>
                <span>{po('not.line', { name: named(l.name), qty: amount(l.qty, l.stock_unit), came: amount(l.arrived, l.stock_unit), rest: amount(l.qty - l.arrived, l.stock_unit) })}</span>
                {l.closed_reason === null ? <span className="kh-red">{po('not.late')}</span> : <span className="kh-sub">{po(`r.${l.closed_reason}`)}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** O-11: the order's own lines, with the numbers they were sent with */
function ChangePage({ order_id, onBack, onSent }: { order_id: string; onBack: () => void; onSent: (waits: boolean, by: 'copy' | 'print' | 'phone') => void }) {
  const reads = usePurchaseReads();
  const [read, again] = useSupplierRead(() => reads.order(order_id), order_id, true);
  const [needs] = useSupplierRead(() => reads.needs(null), 'needs', true);
  const [typed, setTyped] = useState<Record<string, { qty?: string; rate?: string }>>({});
  const [more, setMore] = useState<CardLine[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(null);
  // sent, and no answer yet: the same goes again, so nothing here can be changed (O-16)
  const [locked, setLocked] = useState<Card['locked']>(null);
  const was = useOpened(read.k === 'ready' ? read.data : null);
  if (read.k !== 'ready' || was === null)
    return (
      <Page key="change" title={po('change_order')} backLabel={po('orders')} onBack={onBack}>
        <div className="kh og-pg">{read.k === 'error' ? <StateLine tone="danger" text={whyNot(read.error)} /> : <p className="kh-sub">{po('loading')}</p>}</div>
      </Page>
    );
  const { order: o, today } = read.data;
  const shut = o.state === 'done' || o.lines.some((l) => l.closed_reason !== null);
  // typed is kept by item: also for one that somebody else took out of the order meanwhile, or put in as well
  const mine = [...asCard(was.order).filter((l) => typed[l.stock_item_id] !== undefined), ...more];
  const all = [...asCard(o), ...mine.filter((l) => !o.lines.some((x) => x.stock_item_id === l.stock_item_id))];
  let wrong = false;
  const lines = all.map((l): CardLine => {
    const x = typed[l.stock_item_id];
    const qty = x?.qty === undefined ? l.qty : x.qty.trim() === '' ? 0 : readBox(x.qty, l.stock_unit);
    const rate_minor = x?.rate === undefined ? l.rate_minor : x.rate.trim() === '' ? null : minorOf(x.rate);
    if (qty === null || (x?.rate !== undefined && x.rate.trim() !== '' && rate_minor === null)) wrong = true;
    return { ...l, qty: qty ?? 0, rate_minor };
  });
  const sent = lines.filter((l) => l.qty > 0);
  const day = due ?? (o.due_date < today ? today : o.due_date);
  const told = (x: readonly CardLine[]) => JSON.stringify(x.map((l) => [l.stock_item_id, l.qty, l.rate_minor]));
  const same = o.state !== 'waiting' && day === o.due_date && told(sent) === told(asCard(o));
  const free = (needs.k === 'ready' ? needs.data.items : []).filter((i) => !all.some((l) => l.stock_item_id === i.stock_item_id));
  const put = (id: string, v: { qty?: string; rate?: string }) => setTyped((s) => ({ ...s, [id]: { ...s[id], ...v } }));
  return (
    <Page key="change" title={po('change_order')} backLabel={po('number', { no: num(o.order_no) })} onBack={onBack}>
      <div className="kh og-pg">
        <section className="kh-card kh-narrow">
          <h2>
            {po('number', { no: num(o.order_no) })} · <bdi>{o.supplier_name}</bdi>
          </h2>
          <News was={was} now={read.data} />
          <fieldset className="kh-lock" disabled={locked !== null || shut}>
            {all.map((l) => (
              <div key={l.order_line_id} className="og-edit" data-line={l.stock_item_id}>
                <b dir="auto">{l.name}</b>
                <label>
                  <small>{po('amount')}</small>
                  <span className="og-box">
                    <input name={`qty.${l.stock_item_id}`} inputMode="decimal" autoComplete="off" value={typed[l.stock_item_id]?.qty ?? (l.qty === 0 ? '' : boxText(l.qty, l.stock_unit))} onChange={(e) => put(l.stock_item_id, { qty: e.target.value })} />
                    <span>{boxUnit(l.stock_unit)}</span>
                  </span>
                </label>
                <label>
                  <small>{po('rate', { unit: perUnit(l.stock_unit) })}</small>
                  <span className="og-box" dir="ltr">
                    <span>Rs</span>
                    <input name={`rate.${l.stock_item_id}`} inputMode="decimal" autoComplete="off" value={typed[l.stock_item_id]?.rate ?? (l.rate_minor === null ? '' : typedRupees(String(l.rate_minor / 100)))} onChange={(e) => put(l.stock_item_id, { rate: typedRupees(e.target.value) })} />
                  </span>
                </label>
              </div>
            ))}
            {shut ? null : adding !== null ? (
              <ItemPicker
                i={0}
                items={free}
                value=""
                search={adding}
                onSearch={setAdding}
                onPick={(id) => {
                  const i = free.find((x) => x.stock_item_id === id)!;
                  const s = i.suppliers.find((x) => x.supplier_id === o.supplier_id);
                  setMore((m) => [...m, { order_line_id: newUlid(), stock_item_id: id, name: i.name, stock_unit: i.stock_unit, qty: 0, proposed_qty: null, rate_minor: s?.last_rate?.rate_minor || null, pack_qty: s?.pack_qty ?? null }]);
                  setAdding(null);
                }}
              />
            ) : (
              all.length < 20 && (
                <div className="kh-btns">
                  <button type="button" className="btn" onClick={() => setAdding('')}>
                    + {po('add')}
                  </button>
                </div>
              )
            )}
          </fieldset>
          {shut ? (
            <StateLine tone="danger" text={po('no_change')} />
          ) : wrong ? (
            <StateLine tone="danger" text={po('bad_number')} />
          ) : sent.length === 0 ? (
            <p className="kh-sub">{po('nothing')}</p>
          ) : (
            <>
              <p className="kh-big">{totalOf(sent).minor === null ? po('no_rate') : rs(totalOf(sent).minor!)}</p>
              <Unpriced lines={sent} />
              <SendBox same={same} locked={locked} onLock={setLocked} order={{ order_id, supplier_id: o.supplier_id, due_date: day, lines: sent, as_of_seq: o.last_seq, replaces_seen_seq: o.last_seq }} today={today} onDue={setDue} onSent={(r, w) => onSent(r.waits, w)} onAgain={onBack} onStale={() => void again()} />
            </>
          )}
        </section>
      </div>
    </Page>
  );
}
