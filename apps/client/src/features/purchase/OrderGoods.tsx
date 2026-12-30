import type { OrderNeedsOpenLine, OrderNeedsResponse } from '@pos/events';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, HubAway, ItemPicker, Page, StateLine, useCanSend } from '../inventory/parts';
import { useStoredDraft } from '../inventory/use-stored-draft';
import { useShell } from '../staff/shell/hooks';
import { useSend, useSupplierRead, whyNot } from '../suppliers/api';
import { minorOf as rupeesOf, typedRupees } from '../suppliers/forms';
import { NewSupplier } from '../suppliers/SuppliersScreen';
import { usePurchaseReads } from './api';
import { useMoved } from './useMoved';
import { boxText, cameKey, cameLines, cardsOf, EMPTY_ORDER, groupBy, homeless, itemStates, lateLines, lookAgain, mustFinish, ofToday, platesOf, rateKey, rateOf, totalOf, wrongPlates, type Card, type DraftLine, type ItemState, type OrderDraft } from './model';
import { CloseDialog, MoveDialog, OrdersPage, type Closing, type OrderAt } from './Orders';
import { LinesTable, PaperBox, SendBox } from './SendBox';
import { amount, at, between, boxUnit, countAge, day, joined, lateText, longDay, named, num, perUnit, po, rs, someSent, stop, weekday, when } from './words';

// 15 v0.3 §3.2, §8 S-1 – S-3 (pictures 48 – 51): "Order goods": what is needed, from whom, and the orders to send. What was
// typed stays on this device, per person, until it is sent; it counts for nothing before that.

const KEY = 'pos.order';
function load(key: string): OrderDraft {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<OrderDraft> | null;
    return d === null ? EMPTY_ORDER : { ...EMPTY_ORDER, ...d };
  } catch {
    return EMPTY_ORDER;
  }
}
function save(key: string, d: OrderDraft): void {
  try {
    localStorage.setItem(key, JSON.stringify(d));
  } catch {
    // no storage: it holds while the page is open
  }
}

type View = { k: 'order' } | { k: 'item'; id: string } | { k: 'send' };

export function OrderGoods({ start = 'order', onBack, onCame = null }: { start?: 'order' | 'orders'; onBack: () => void; /** O-12: "It came" opens Receive with it; null = this person receives nothing */ onCame?: ((order_id: string) => void) | null }) {
  const [page, setPage] = useState(start);
  const [at, setAt] = useState<OrderAt | null>(null);
  if (page === 'orders') return <OrdersPage at={at} {...(start !== 'orders' && { backLabel: po('back') })} onBack={start === 'orders' ? onBack : () => setPage('order')} onOrder={() => setPage('order')} />;
  return <Goods onBack={onBack} onOrders={(one) => (setAt(one ?? null), setPage('orders'))} onCame={onCame} />;
}

function Goods({ onBack, onOrders, onCame }: { onBack: () => void; onOrders: (at?: OrderAt) => void; onCame: ((order_id: string) => void) | null }) {
  const shell = useShell();
  const reads = usePurchaseReads();
  const key = `${KEY}.${shell.meta.branchId}.${shell.me?.staff_id ?? ''}`;
  const [stored, setStored] = useStoredDraft<OrderDraft>(key, EMPTY_ORDER, load, save);
  const [view, setView] = useState<View>({ k: 'order' });
  // where one was in the list, for the way back from an item
  const [enough, setEnough] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  // an order with no answer yet is finished first, also when the page is opened again; its page then stays
  if (mustFinish(stored) && view.k !== 'send') setView({ k: 'send' });
  const [read, again] = useSupplierRead(() => reads.needs(stored.until), stored.until ?? '', view.k === 'send');
  const last = useRef<OrderNeedsResponse | null>(null);
  if (read.k === 'ready') last.current = read.data;
  // begun on another day: put away before anything of it is shown, with the last day picked then; the page opens with the
  // day it proposes now (O-4)
  if (read.k === 'ready' && ofToday(stored, read.data.today) !== stored) {
    if (!mustFinish(stored)) last.current = null;
    setStored((d) => ofToday(d, read.data.today));
  }
  // not while an order waits for its answer: it goes out again as it was sent
  if (read.k === 'ready' && !mustFinish(stored) && lookAgain(stored, read.data) !== stored) setStored((d) => lookAgain(d, read.data));
  // another day is on its way: what stands here stays until it is here
  const data = read.k === 'ready' ? read.data : read.k === 'loading' ? last.current : null;
  const [names, setNames] = useState<Record<string, string>>({});
  // a day picked before the day moved on is no day to buy for any more: the page opens with the one it proposes
  if (read.k === 'error' && read.error.kind === 'api' && read.error.status === 400 && stored.until !== null) setStored((d) => ({ ...d, until: null, plates: {} }));

  if (data === null) {
    return (
      <Page key="goods" title={po('back')} onBack={onBack}>
        <div className="kh og-pg">
          {read.k === 'error' ? <StateLine tone="danger" text={whyNot(read.error)} /> : <p className="kh-sub" role="status">{po('loading')}</p>}
          {read.k === 'error' && (
            <div className="kh-btns">
              <button type="button" className="btn" onClick={() => void again()}>
                {po('look')}
              </button>
            </div>
          )}
        </div>
      </Page>
    );
  }
  const draft = ofToday(stored, data.today);
  const edit = (fn: (d: OrderDraft) => OrderDraft) => setStored((d) => ({ ...fn(ofToday(d, data.today)), today: data.today }));
  const supplier = (id: string): string => data.suppliers.find((s) => s.supplier_id === id)?.name ?? names[id] ?? '';
  const states = itemStates(data, draft);
  const one = view.k === 'item' ? states.find((s) => s.item.stock_item_id === view.id) : undefined;

  if (view.k === 'send' && draft.cards.length > 0)
    return (
      <SendPage
        data={data}
        draft={draft}
        states={states}
        supplier={supplier}
        edit={edit}
        onBack={() => (void again(), edit((d) => (mustFinish(d) ? d : { ...d, cards: [] })), setView({ k: 'order' }))}
        onFinish={() => {
          // stored at once: this page goes with the same tap, and a state change on its way would go with it
          save(key, { ...EMPTY_ORDER, today: data.today, plates: draft.plates, there: draft.there, there_seq: draft.there_seq, until: draft.until, not_it: draft.not_it });
          onOrders();
        }}
      />
    );
  if (one !== undefined)
    return <ItemPage key={one.item.stock_item_id} s={one} data={data} draft={draft} supplier={supplier} edit={edit} onNamed={(s) => setNames((n) => ({ ...n, [s.supplier_id]: s.name }))} onBack={() => setView({ k: 'order' })} />;
  return (
    <MainPage
      data={data}
      onCame={onCame}
      draft={draft}
      states={states}
      supplier={supplier}
      edit={edit}
      onBack={onBack}
      onOrders={onOrders}
      again={again}
      onItem={(id) => (setFrom(id), setView({ k: 'item', id }))}
      enough={enough}
      onEnough={setEnough}
      from={from}
      onSend={() => {
        // a sent order with no answer is finished first, as it stands
        if (!mustFinish(draft)) edit((d) => ({ ...d, cards: cardsOf(data, states), as_of_seq: data.as_of_seq, sent_here: [] }));
        setView({ k: 'send' });
      }}
    />
  );
}

interface Shared {
  data: OrderNeedsResponse;
  draft: OrderDraft;
  supplier: (id: string) => string;
  edit: (fn: (d: OrderDraft) => OrderDraft) => void;
}

function QtyBox({ name, value, unit, hint = '', label, bad = false, onChange }: { name: string; value: string; unit: ItemState['item']['stock_unit']; hint?: string; label: string; bad?: boolean; onChange: (v: string) => void }) {
  return (
    <span className={`og-box${bad ? ' is-bad' : ''}`}>
      <input name={name} inputMode="decimal" autoComplete="off" aria-label={label} aria-invalid={bad || undefined} placeholder={hint} value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{boxUnit(unit)}</span>
    </span>
  );
}

function Plates({ data, draft, edit, open, onOpen }: Pick<Shared, 'data' | 'draft' | 'edit'> & { open: boolean; onOpen: (v: boolean) => void }) {
  const [refused, setRefused] = useState(false);
  const plates = data.dishes.map((d) => ({ d, n: platesOf(d, draft) }));
  const totalOf = (l: readonly { d: { sale_unit: string }; n: number | null }[]): string => {
    const sum = (unit: string): number => l.reduce((n, x) => n + (x.d.sale_unit === unit ? (x.n ?? 0) : 0), 0);
    return joined([
      ...(sum('piece') > 0 || (sum('g') === 0 && sum('ml') === 0) ? [po('plates', { n: num(sum('piece')) })] : []),
      ...(['g', 'ml'] as const).flatMap((u) => (sum(u) > 0 ? [amount(sum(u), u)] : [])),
    ]);
  };
  const total = totalOf(plates);
  // a number the person changed is no copy any more
  const changed = plates.some((x) => x.n !== x.d.plates);
  const was = totalOf(data.dishes.map((d) => ({ d, n: d.plates })));
  const from = data.days.flatMap((d) => (d.copied_from === null ? [] : [{ of: d.date, from: d.copied_from }]));
  const lastWeek = from.length === 1 && Date.parse(from[0]!.of) - Date.parse(from[0]!.from) === 7 * 86_400_000;
  const wrong = wrongPlates(data, draft);
  const gaps = plates.filter((x) => x.n === null && !wrong.includes(x.d));
  const title = data.dishes.length > 0 && gaps.length === data.dishes.length ? po('plates_none') : from.length === 0 ? total : lastWeek ? po(changed ? 'plates_like_not' : 'plates_like', { n: total, was, weekday: weekday(from[0]!.from), day: day(from[0]!.from) }) : po(changed ? 'plates_from_not' : 'plates_from', { n: total, was, days: joined([...new Set(from.map((x) => x.from))].map(day)) });
  const out = (reason: 'no_recipe' | 'recipe_incomplete') => data.left_out.filter((x) => x.reason === reason && x.plates > 0);
  const note = (reason: 'no_recipe' | 'recipe_incomplete') => out(reason).length > 0 && (
    <div className="kh-note">
      <p>
        <b>{po(reason === 'no_recipe' ? 'left_out' : 'left_out_part')}</b> {joined(out(reason).map((x) => `${named(x.name)} (${x.sale_unit === 'piece' ? num(x.plates) : amount(x.plates, x.sale_unit)})`))}
      </p>
    </div>
  );
  return (
    <section className="kh-card og-plates">
      <Field label={po('until')}>
        <select className="kh-in" name="until" value={data.until} onChange={(e) => edit((d) => ({ ...d, until: e.target.value, plates: {} }))}>
          {data.choices.map((d) => (
            <option key={d} value={d}>
              {longDay(d)}
            </option>
          ))}
        </select>
      </Field>
      {data.dishes.length > 0 && (
        <div className="kh-row">
          <b>{title}</b>
          <button type="button" className="btn" aria-expanded={open} onClick={() => (open && wrong.length > 0 ? setRefused(true) : (setRefused(false), onOpen(!open)))}>
            {po(open ? 'done' : 'change')}
          </button>
        </div>
      )}
      {(!open || refused) && wrong.length > 0 && <StateLine tone="danger" text={po('bad_item', { name: joined(wrong.map((d) => named(d.name))) })} />}
      {!open && gaps.length > 0 && gaps.length < data.dishes.length && <p className="kh-wrn">{po('plates_gap', { names: joined(gaps.map((x) => named(x.d.name))) })}</p>}
      {open && (
        <>
          <p className="kh-sub">{po('plates_help')}</p>
          <ul className="og-rows">
            {plates.map(({ d, n }) => (
              <li key={d.item_id} data-dish={d.item_id}>
                <span>
                  <b dir="auto">{d.name}</b>
                  {d.plates === null && draft.plates[d.item_id] === undefined && <small>{po('plates_none')}</small>}
                  {d.plates !== null && n !== d.plates && <small>{po('plates_then', { n: d.sale_unit === 'piece' ? num(d.plates) : amount(d.plates, d.sale_unit) })}</small>}
                </span>
                <span className={`og-box is-on${wrong.includes(d) ? ' is-bad' : ''}`}>
                  <input name={`plates.${d.item_id}`} inputMode="decimal" autoComplete="off" aria-label={d.name} aria-invalid={wrong.includes(d) || undefined} value={draft.plates[d.item_id] ?? (d.plates === null ? '' : boxText(d.plates, d.sale_unit))} onChange={(e) => edit((x) => ({ ...x, plates: { ...x.plates, [d.item_id]: e.target.value } }))} />
                  {d.sale_unit !== 'piece' && <span>{boxUnit(d.sale_unit)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {note('no_recipe')}
      {note('recipe_incomplete')}
    </section>
  );
}

function Coming({ data, draft, supplier, edit, onCame, again, onOrders }: Shared & { onCame: ((order_id: string) => void) | null; again: () => Promise<void>; onOrders: (at?: OrderAt) => void }) {
  const { clock } = useShell();
  const send = useSend();
  const canSend = useCanSend(send.lost);
  const [ask, setAsk] = useState<{ k: 'move'; l: OrderNeedsOpenLine } | { k: 'close'; of: Closing } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const came = cameLines(data, draft);
  const due = groupBy(data.open_lines.filter((l) => !l.waits && l.due_date <= data.today && !came.includes(l)), (l) => l.order_id).sort((a, b) => (a[0]!.due_date === b[0]!.due_date ? a[0]!.order_no - b[0]!.order_no : a[0]!.due_date < b[0]!.due_date ? 1 : -1));
  const finish = async (lines: readonly OrderNeedsOpenLine[], tag: string) => {
    setSaid(null);
    setFailed(tag);
    const r = await send.run('ClosePurchaseOrderLines', { order_id: lines[0]!.order_id, line_ids: lines.map((l) => l.order_line_id), reason: 'came', seen_seq: lines[0]!.last_seq });
    if (r === null) return;
    if (r.ok && tag.startsWith('due')) setSaid(po('came_done', { no: num(lines[0]!.order_no) }));
    if (r.ok || r.error.kind === 'api') void again();
  };
  const [asleep, moved] = useMoved([...came.map(cameKey), ...due.map((x) => x[0]!.order_id), said ?? ''].join());
  const off = send.busy || !canSend || asleep;
  const error = (tag: string) => send.error !== null && failed === tag && <StateLine tone="danger" text={send.error} />;
  const saved = () => (setAsk(null), moved(), void again());
  return (
    <>
      {said !== null && <StateLine tone="ok" text={said} />}
      {came.map((l) => (
        <div key={cameKey(l)} className="kh-note og-come" data-came={l.order_no}>
          <b>{po('is_it', { name: named(l.name), qty: amount(l.came!.qty, l.stock_unit), day: day(new Date(l.came!.at + clock.utcOffsetMs).toISOString().slice(0, 10)), time: at(l.came!.at, clock.utcOffsetMs), no: num(l.order_no) })}</b>
          <div className="kh-btns">
            <button type="button" className="btn btn--primary" disabled={off || (send.lost && failed !== cameKey(l))} onClick={() => void finish([l], cameKey(l))}>
              {po('yes')}
            </button>
            <button type="button" className="btn" disabled={send.busy || send.lost || asleep} onClick={() => edit((d) => ({ ...d, not_it: [...d.not_it, cameKey(l)] }))}>
              {po('no')}
            </button>
          </div>
          {error(cameKey(l))}
        </div>
      ))}
      {due.map((lines) => {
        const l = lines[0]!;
        const late = l.due_date < data.today;
        const tag = `due${l.order_id}`;
        const v = { no: num(l.order_no), supplier: named(supplier(l.supplier_id)), day: day(l.due_date) };
        return (
          <div key={l.order_id} className={`kh-note og-come${late ? ' is-late' : ''}`} data-due={l.order_no}>
            <button type="button" className="og-come__t" onClick={() => onOrders({ order_id: l.order_id, late })}>
              {po(late ? 'due_late' : 'due_today', v)}
            </button>
            <div className="kh-btns">
              <button type="button" className="btn btn--primary" disabled={off || (send.lost && failed !== tag)} onClick={() => (onCame !== null ? onCame(l.order_id) : void finish(lines, tag))}>
                {po('it_came')}
              </button>
              <button type="button" className="btn" disabled={off || send.lost} onClick={() => setAsk({ k: 'move', l })}>
                {po('another_day')}
              </button>
              <button type="button" className="btn" disabled={off || send.lost} onClick={() => setAsk({ k: 'close', of: { order_id: l.order_id, line_ids: lines.map((x) => x.order_line_id), seen_seq: l.last_seq, qty: lines.length === 1 ? `${named(l.name)} ${amount(l.qty, l.stock_unit)}` : null, order: { order_no: l.order_no, supplier: supplier(l.supplier_id) } } })}>
                {po('will_not')}
              </button>
            </div>
            {error(tag)}
          </div>
        );
      })}
      {ask?.k === 'move' && <MoveDialog order={{ order_no: ask.l.order_no, supplier: supplier(ask.l.supplier_id) }} order_id={ask.l.order_id} seen_seq={ask.l.last_seq} due_date={ask.l.due_date} today={data.today} onClose={saved} onSaved={saved} />}
      {ask?.k === 'close' && <CloseDialog of={ask.of} onClose={saved} onSaved={saved} />}
    </>
  );
}

const wayOf = (s: ItemState): number => Number(s.sum.on_the_way);
/** beside "On the way": what waits for approval is not counted, but said (O-7) */
function Waits({ s, today }: { s: ItemState; today: string }) {
  const { clock } = useShell();
  return (
    <>
      {s.waits.map((l) => (
        <p key={l.order_line_id} className="kh-wrn">
          {po('waits', { qty: amount(l.qty, l.stock_unit), no: num(l.order_no), name: l.by_name === null ? po('somebody') : named(l.by_name), time: when(l.at, clock.utcOffsetMs, today) })}
        </p>
      ))}
    </>
  );
}

/** O-7, D-12: what is sent and comes too late is said; the sum stays as it is */
function Late({ s, data }: { s: ItemState; data: OrderNeedsResponse }) {
  return (
    <>
      {lateLines(s, data.until).map((l) => (
        <p key={l.order_line_id} className="kh-wrn">
          {lateText(l, data)}
        </p>
      ))}
    </>
  );
}

function MainPage({ data, draft, states, supplier, edit, onCame, onBack, onOrders, again, onItem, onSend, enough, onEnough, from }: Shared & { onCame: ((order_id: string) => void) | null; enough: boolean; onEnough: (v: boolean) => void; from: string | null; states: readonly ItemState[]; onBack: () => void; onOrders: (at?: OrderAt) => void; again: () => Promise<void>; onItem: (id: string) => void; onSend: () => void }) {
  const [plates, setPlates] = useState(false);
  useEffect(() => {
    if (from !== null) document.querySelector(`:is([data-item="${from}"], [data-look="${from}"])`)?.scrollIntoView?.({ block: 'center' });
    // once, when the page is back
  }, []);
  const [adding, setAdding] = useState<string | null>(null);
  // "See the orders" was refused: what is in the way is said as it stands now, and goes with its reason
  const [tried, setTried] = useState(false);
  const canSend = useCanSend();
  const at_ = (k: ItemState['at']) => states.filter((s) => s.at === k);
  const order = at_('order');
  const look = at_('look');
  const rest = at_('enough');
  const change: Shared['edit'] = (fn) => (setTried(false), edit(fn));
  const inTheWay = (): string | null => {
    const wrong = states.find((s) => s.wrong || (s.at === 'look' && (draft.there[s.item.stock_item_id] ?? '').trim() !== '' && s.there === null));
    const from = homeless(states)[0];
    if (cameLines(data, draft).length > 0) return po('answer_first');
    const dishes = wrongPlates(data, draft);
    if (dishes.length > 0) return po('bad_item', { name: joined(dishes.map((d) => named(d.name))) });
    if (wrong !== undefined) return po('bad_item', { name: named(wrong.item.name) });
    if (from !== undefined) return po('homeless', { name: named(from.item.name) });
    if (!states.some((s) => s.lines.some((l) => l.qty > 0))) return po('nothing');
    return null;
  };
  const no = tried ? inTheWay() : null;
  const see = () => (mustFinish(draft) || inTheWay() === null ? onSend() : setTried(true));
  const row = (s: ItemState) => {
    const i = s.item;
    return (
      <li key={i.stock_item_id} data-item={i.stock_item_id}>
        <button type="button" className="og-it" onClick={() => onItem(i.stock_item_id)}>
          <span>
            <b dir="auto">{i.name}</b>
            <small>
              {draft.there[i.stock_item_id] !== undefined && s.there !== null ? po('written') : countAge(i, data.today)}
              {(s.need_about || i.there?.about === true) && ` · ${po('about')}`}
            </small>
            {s.below_zero && <small className="kh-red">{po('below')}</small>}
          </span>
          <span className="og-it__c is-wide">
            <small>{po('needed')}</small>
            {s.sum.by === 'limits' ? <span className="kh-sub">{between(i.limits!.min, i.limits!.max, i.stock_unit)}</span> : s.sum.need === null ? '–' : s.unread ? '?' : amount(Number(s.sum.need + (s.sum.safety ?? 0n)), i.stock_unit)}
          </span>
          <span className="og-it__c">
            <small>{po('there')}</small>
            {s.there === null ? '–' : amount(s.there, i.stock_unit)}
          </span>
          <span className="og-it__c is-wide">
            <small>{po('way')}</small>
            {amount(wayOf(s), i.stock_unit)}
          </span>
          <span className="og-it__c">
            <small>{po('order')}</small>
            <span className="og-box">{s.wrong || s.open || s.qty === null ? '?' : amount(s.qty, i.stock_unit)}</span>
          </span>
        </button>
        {s.at === 'order' && <Late s={s} data={data} />}
        <Waits s={s} today={data.today} />
      </li>
    );
  };
  return (
    <Page key="goods" title={po('back')} onBack={plates ? () => setPlates(false) : onBack}>
      <div className="kh og-pg">
        {!plates && !canSend && <HubAway />}
        {!plates && data.stale_day !== null && <StateLine tone="warn" text={po('stale', { day: weekday(data.stale_day) })} />}
        {!plates && <Coming data={data} draft={draft} supplier={supplier} edit={edit} onCame={onCame} again={again} onOrders={onOrders} />}
        <Plates data={data} draft={draft} edit={change} open={plates} onOpen={setPlates} />
        {!plates && (
          <>
            <section className="kh-card">
              <h2>{po('to_order')}</h2>
              {order.length === 0 ? <p className="kh-sub">{po('none_to_order')}</p> : <ul className="og-rows">{order.map(row)}</ul>}
            </section>
            {look.length > 0 && (
              <section className="kh-card">
                <h2>{po('look_write')}</h2>
                <ul className="og-rows">
                  {look.map((s) => {
                    const i = s.item;
                    const typed = draft.there[i.stock_item_id] ?? '';
                    const bad = typed.trim() !== '' && s.there === null;
                    const had: Record<string, string> = i.last_count === null ? {} : { qty: amount(i.last_count.qty, i.stock_unit), day: day(i.last_count.business_date) };
                    return (
                      <li key={i.stock_item_id} data-look={i.stock_item_id}>
                        <span>
                          <b dir="auto">{i.name}</b>
                          <small>{po(`why.${i.why_not ?? 'never'}`, had)}</small>
                          {s.there !== null && (s.open || (s.qty ?? 0) > 0 ? <button type="button" className="inv-link" onClick={() => onItem(i.stock_item_id)}>{po('order_n', { qty: s.open ? '?' : amount(s.qty!, i.stock_unit) })}</button> : <small className="kh-grn">{po('enough_now')}</small>)}
                          {(s.there === null || s.open || (s.qty ?? 0) > 0) && <Late s={s} data={data} />}
                          <Waits s={s} today={data.today} />
                        </span>
                        <QtyBox name={`there.${i.stock_item_id}`} label={`${po('there')}: ${i.name}`} unit={i.stock_unit} value={typed} bad={bad} hint={i.why_not === 'used_not_known' && i.last_count !== null ? boxText(i.last_count.qty, i.stock_unit) : ''} onChange={(v) => change((d) => ({ ...d, there: { ...d.there, [i.stock_item_id]: v }, there_seq: { ...d.there_seq, [i.stock_item_id]: data.as_of_seq } }))} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {rest.length > 0 && (
              <section className="kh-card">
                <div className="kh-row">
                  <b>{po('enough', { n: num(rest.length) })}</b>
                  <button type="button" className="btn" aria-expanded={enough} onClick={() => onEnough(!enough)}>
                    {po(enough ? 'hide' : 'look')}
                  </button>
                </div>
                {enough && <ul className="og-rows">{rest.map(row)}</ul>}
              </section>
            )}
            {adding !== null && (
              <section className="kh-card kh-narrow">
                <ItemPicker
                  i={0}
                  items={states.filter((s) => s.at !== 'order').map((s) => s.item)}
                  value=""
                  search={adding}
                  onSearch={setAdding}
                  onPick={(id) => {
                    change((d) => ({ ...d, added: [...d.added, id] }));
                    setAdding(null);
                    onItem(id);
                  }}
                />
              </section>
            )}
            {no !== null && <StateLine tone="danger" text={no} />}
            <div className="kh-btns og-end">
              <button type="button" className="btn" aria-expanded={adding !== null} onClick={() => setAdding((x) => (x === null ? '' : null))}>
                + {po('add')}
              </button>
              <button type="button" className="btn btn--primary" onClick={see}>
                {po('see')}
              </button>
            </div>
          </>
        )}
      </div>
    </Page>
  );
}

function ItemPage({ s, data, draft, supplier, edit, onNamed, onBack }: Shared & { s: ItemState; onNamed: (s: { supplier_id: string; name: string }) => void; onBack: () => void }) {
  const i = s.item;
  const id = i.stock_item_id;
  const [rate, setRate] = useState<string | null>(null);
  const [pick, setPick] = useState(false);
  const [fresh, setFresh] = useState(false);
  const q = (n: number | bigint): string => amount(Number(n), i.stock_unit);
  const lines: DraftLine[] = s.lines.map(({ supplier_id, text, keep }) => ({ supplier_id, text, keep }));
  const first = i.suppliers.find((x) => data.suppliers.some((y) => y.active && y.supplier_id === x.supplier_id))?.supplier_id ?? null;
  const last = rateOf(i, first, draft);
  const shown = s.lines.length > 0 ? s.lines : [{ supplier_id: first, text: '', keep: false, typed: 0, qty: 0, pack_qty: null, packs: null, rate_minor: last.minor, rate_date: last.date }];
  const put = (n: number, v: Partial<DraftLine>) => {
    const base = lines.length > 0 ? lines : shown.map(({ supplier_id, text, keep }) => ({ supplier_id, text, keep }));
    edit((d) => ({ ...d, lines: { ...d.lines, [id]: base.map((l, x) => (x === n ? { ...l, ...v } : l)) } }));
  };
  const add = (supplier_id: string) => {
    const base = lines.length > 0 ? lines : shown.map(({ supplier_id: x, text, keep }) => ({ supplier_id: x, text, keep }));
    // nobody chosen yet: this one brings what stands there
    const none = base.findIndex((l) => l.supplier_id === null);
    edit((d) => ({ ...d, lines: { ...d.lines, [id]: none >= 0 ? base.map((l, x) => (x === none ? { ...l, supplier_id } : l)) : [...base, { supplier_id, text: '', keep: false }] } }));
    setPick(false);
  };
  const free = data.suppliers.filter((x) => x.active && !shown.some((l) => l.supplier_id === x.supplier_id));
  const typedThere = draft.there[id] !== undefined && s.there !== null;
  const parts = i.there;
  const facts =
    parts === null || i.last_count === null || typedThere
      ? null
      : joined([
          po('p.counted', { day: day(i.last_count.business_date), qty: q(i.last_count.qty) }),
          po('p.came', { qty: parts.came === 0 ? num(0) : q(parts.came) }),
          ...(parts.used === null ? [] : [po('p.used', { qty: parts.used === 0 ? num(0) : q(parts.used) })]),
          ...(parts.wasted > 0 ? [po('p.wasted', { qty: q(parts.wasted) })] : []),
          ...(parts.prepared > 0 ? [po('p.prepared', { qty: q(parts.prepared) })] : []),
        ]);
  // O-7: for an item by recipe only what comes by the last day bought for is taken off
  const tooLate = lateLines(s, data.until);
  const inTime = s.way.filter((l) => !tooLate.includes(l));
  const wayLine = (l: OrderNeedsOpenLine): string => po('way_line', { qty: q(l.qty), no: num(l.order_no), supplier: named(supplier(l.supplier_id)), day: day(l.due_date), name: l.by_name === null ? po('somebody') : named(l.by_name) });
  const after = (s.there ?? 0) + wayOf(s) + (s.qty ?? 0);
  const line = (a: string, b: string, sub: string | null = null) => (
    <li>
      <span>
        {a}
        {sub !== null && <small>{sub}</small>}
      </span>
      <b className="kh-nw">{b}</b>
    </li>
  );
  return (
    <Page key={`item-${id}`} title={i.name} backLabel={po('back')} onBack={onBack}>
      <div className="kh og-pg">
        <div className="og-cols">
          <section className="kh-card">
            <p className="kh-sub">{po('order')}</p>
            <p className="kh-big">{s.wrong || s.open ? '?' : q(s.qty ?? 0)}</p>
            <ul className="og-sum">
              {s.sum.by === 'recipe' && line(po('dish_need'), s.unread ? '?' : `${s.need_about ? `${po('about')} ` : ''}${q(s.sum.need!)}`)}
              {s.sum.by === 'recipe' && line(po('safety', { n: num(i.safety_bp / 100) }), `+ ${q(s.sum.safety!)}`)}
              {s.sum.by === 'limits' && line(po('keep_between'), between(i.limits!.min, i.limits!.max, i.stock_unit))}
              {line(po('there'), s.there === null ? '–' : `${s.sum.by === 'recipe' ? '− ' : ''}${q(s.there)}`, typedThere ? po('written') : s.there === null ? po(`why.${i.why_not ?? 'never'}`, i.last_count === null ? {} : { qty: q(i.last_count.qty), day: day(i.last_count.business_date) }) : facts)}
              {line(po('way'), `${s.sum.by === 'recipe' ? '− ' : ''}${q(wayOf(s))}`, inTime.length === 0 ? null : inTime.map(wayLine).join(' · '))}
            </ul>
            {s.below_zero && <p className="kh-red">{po('below')}</p>}
            {tooLate.map((l) => <p key={l.order_line_id} className="kh-wrn">{`${wayLine(l)}${stop()} ${lateText(l, data)}${stop()}`}</p>)}
            <Waits s={s} today={data.today} />
            {i.not_included.map((n) => (
              <div key={`${n.name}${n.business_date}`} className="kh-note">
                <p>{po('not_included', { qty: amount(n.qty, n.stock_unit), name: named(n.name) })}</p>
              </div>
            ))}
            {i.limits !== null && s.there !== null && after > i.limits.max && (
              <div className="kh-note">
                <p>{po('above_most', { qty: q(after - i.limits.max) })}</p>
              </div>
            )}
          </section>
          <section className="kh-card">
            <h2>{po('from_whom')}</h2>
            {shown.map((l, n) => (
              <div key={l.supplier_id ?? 'none'} className="og-from" data-from={l.supplier_id ?? ''}>
                <div className="kh-row">
                  <span>
                    <b>{l.supplier_id === null ? po('pick_supplier') : <bdi>{supplier(l.supplier_id)}</bdi>}</b>
                    <br />
                    <span className="kh-sub">{l.rate_minor === null ? po('no_rate') : l.rate_date === null ? po('rate_typed', { rate: rs(l.rate_minor), unit: perUnit(i.stock_unit) }) : po('rate_on', { rate: rs(l.rate_minor), unit: perUnit(i.stock_unit), day: day(l.rate_date) })}</span>{' '}
                    {l.supplier_id !== null && (
                      <button type="button" className="inv-link" aria-expanded={rate === l.supplier_id} onClick={() => setRate((x) => (x === l.supplier_id ? null : l.supplier_id))}>
                        {po('change')}
                      </button>
                    )}
                    {l.packs !== null && l.pack_qty !== null && <><br /><span className="kh-wrn">{po('packs', { pack: q(l.pack_qty), qty: q(l.packs) })}</span></>}
                  </span>
                  <QtyBox name={`qty.${n}`} label={`${po('amount')}: ${l.supplier_id === null ? i.name : supplier(l.supplier_id)}`} unit={i.stock_unit} value={l.text} bad={l.typed === null} onChange={(text) => put(n, { text, keep: false })} />
                </div>
                {l.supplier_id !== null && rate === l.supplier_id && (
                  <Field label={po('rate', { unit: perUnit(i.stock_unit) })}>
                    <span className="kh-in kh-amt" dir="ltr">
                      <span aria-hidden="true">Rs</span>
                      <input
                        name={`rate.${n}`}
                        inputMode="decimal"
                        autoComplete="off"
                        value={draft.rates[rateKey(id, l.supplier_id)] ?? (l.rate_minor === null ? '' : typedRupees(String(l.rate_minor / 100)))}
                        onChange={(e) => {
                          const v = typedRupees(e.target.value);
                          edit((d) => ({ ...d, rates: { ...d.rates, [rateKey(id, l.supplier_id!)]: rupeesOf(v) === 0 ? '' : v } }));
                        }}
                      />
                    </span>
                  </Field>
                )}
                {l.packs !== null && l.typed !== null && (
                  <div className="kh-btns">
                    <button type="button" className="btn" onClick={() => put(n, { text: boxText(l.packs!, i.stock_unit), keep: false })}>
                      {po('make_it', { qty: q(l.packs) })}
                    </button>
                    <button type="button" className="btn" aria-pressed={l.keep} onClick={() => put(n, { keep: true })}>
                      {po('keep', { qty: q(l.typed) })}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {s.wrong && <StateLine tone="danger" text={po('bad_number')} />}
            {pick || shown[0]!.supplier_id === null ? (
              <Field label={po('pick_supplier')}>
                <select className="kh-in" name="supplier" value="" onChange={(e) => (e.target.value === '+' ? setFresh(true) : add(e.target.value))}>
                  <option value="">{po('pick_supplier')}</option>
                  {free.map((x) => (
                    <option key={x.supplier_id} value={x.supplier_id}>
                      {x.name}
                    </option>
                  ))}
                  <option value="+">+ {po('new_supplier')}</option>
                </select>
              </Field>
            ) : (
              <div className="kh-btns">
                <button type="button" className="btn" onClick={() => setPick(true)}>
                  + {po('another')}
                </button>
              </div>
            )}
            <div className="kh-btns is-fill">
              <button type="button" className="btn btn--primary" onClick={onBack}>
                {po('done')}
              </button>
            </div>
          </section>
        </div>
      </div>
      {fresh && (
        <NewSupplier
          onClose={() => setFresh(false)}
          onDone={(x) => {
            setFresh(false);
            onNamed(x);
            add(x.supplier_id);
          }}
        />
      )}
    </Page>
  );
}

function SendPage({ data, draft, states, supplier, edit, onBack, onFinish }: Shared & { states: readonly ItemState[]; onBack: () => void; onFinish: () => void }) {
  const [first, setFirst] = useState<Record<string, 'copy' | 'print' | 'phone'>>({});
  const cards = draft.cards;
  const total = totalOf(cards.flatMap((c) => c.lines)).minor;
  const title = total === null ? po('send_title_bare', { n: num(cards.length) }) : cards.length === 1 ? po('send_title_one', { total: rs(total) }) : po('send_title', { n: num(cards.length), total: rs(total) });
  const put = (id: string, v: Partial<Card>, more: (d: OrderDraft) => Partial<OrderDraft> = () => ({})) => edit((d) => ({ ...d, cards: d.cards.map((c) => (c.order_id === id ? { ...c, ...v } : c)), ...more(d) }));
  // O-8: the sum and the order side by side, where a person made it another number or split it
  const sums = useMemo(() => {
    return groupBy(cards.flatMap((c) => c.lines), (l) => l.stock_item_id).flatMap((ls) => {
      const l = ls[0]!;
      const qty = ls.reduce((n, x) => n + x.qty, 0);
      return l.proposed_qty === null || (ls.length === 1 && qty === l.proposed_qty) ? [] : [po('by_sum', { name: named(l.name), sum: amount(l.proposed_qty, l.stock_unit), qty: amount(qty, l.stock_unit) })];
    });
  }, [cards]);
  const open = cards.filter((c) => c.sent === null);
  return (
    <Page key="send" title={title} backLabel={po('back')} busy={mustFinish(draft)} onBack={open.length === 0 ? onFinish : onBack}>
      <div className="kh og-pg" data-items={states.length}>
        {(!someSent(draft) || sums.length > 0) && (
          <p className="kh-sub">
            {!someSent(draft) && `${po('not_sent')} `}
            {sums.join(' ')}
          </p>
        )}
        <div className="og-cols">
          {cards.map((c) => (
            <section key={c.order_id} className="kh-card" data-card={c.supplier_id}>
              <div className="kh-row">
                <h2>
                  <bdi>{supplier(c.supplier_id)}</bdi>
                </h2>
                <span className="kh-big">{totalOf(c.lines).minor === null ? <span className="kh-sub">{po('no_rate')}</span> : rs(totalOf(c.lines).minor!)}</span>
              </div>
              <LinesTable lines={c.lines} />
              {c.sent === null ? (
                <SendBox
                  order={{ order_id: c.order_id, supplier_id: c.supplier_id, due_date: c.due_date, lines: c.lines, as_of_seq: draft.as_of_seq, sent_here: draft.sent_here }}
                  today={data.today}
                  after={c.after}
                  locked={c.locked}
                  onDue={(due_date) => put(c.order_id, { due_date })}
                  onLock={(locked) => put(c.order_id, { locked })}
                  onSent={(r, by) => {
                    setFirst((f) => ({ ...f, [c.order_id]: by }));
                    const gone = new Set(c.lines.map((l) => l.stock_item_id));
                    // on the way now: the sum starts from the hub's numbers again
                    put(c.order_id, { locked: null, sent: { order_no: r.order_no, waits: r.waits } }, (d) => ({ sent_here: [...d.sent_here, c.order_id], lines: Object.fromEntries(Object.entries(d.lines).filter(([id]) => !gone.has(id))), added: d.added.filter((id) => !gone.has(id)) }));
                  }}
                  onAgain={onBack}
                />
              ) : (
                <>
                  <StateLine tone={c.sent.waits ? 'warn' : 'ok'} text={po(c.sent.waits ? 'now_waits' : 'on_way', { no: num(c.sent.order_no) })} />
                  {!c.sent.waits && first[c.order_id] !== 'phone' && <PaperBox order_id={c.order_id} first={first[c.order_id] ?? null} />}
                </>
              )}
            </section>
          ))}
        </div>
        {open.length === 0 && (
          <div className="kh-btns is-fill">
            <button type="button" className="btn btn--primary" onClick={onFinish}>
              {po('finish')}
            </button>
          </div>
        )}
      </div>
    </Page>
  );
}
