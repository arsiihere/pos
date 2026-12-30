import { orderDoc } from '@pos/domain';
import { PurchaseChangedDetails, SendPurchaseOrderResult, type PurchaseOrderResponse } from '@pos/events';
import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { Field, HubAway, StateLine, useCanSend } from '../inventory/parts';
import { shownRupees } from '../owner/money';
import { useShell } from '../staff/shell/hooks';
import { useSend, useSupplierRead, whyNot, type Send } from '../suppliers/api';
import { copyFrom } from '../suppliers/copy';
import { Choice } from '../suppliers/forms';
import { usePurchaseReads } from './api';
import { totalOf, type Card, type CardLine } from './model';
import './styles';
import { holdButtons } from './useMoved';
import { amount, comingDays, keepLang, longDay, named, num, paperLang, perUnit, po, rs, supplierText, textInput, when } from './words';

// 15 v0.3 O-9 – O-11, O-17 (pictures 51, 53): an order goes out in one of three ways; then its words.

type By = 'print' | 'copy' | 'phone';
/** `PrintPurchaseOrder`: no printer for reports = `printed: false` */
type PrintAnswer = { printed: boolean; job_id: string | null };
const WAYS: readonly By[] = ['copy', 'print', 'phone'];

/** O-8: what the sum leaves out */
export function Unpriced({ lines }: { lines: ReadonlyArray<Pick<CardLine, 'stock_unit' | 'qty' | 'rate_minor'>> }) {
  const total = totalOf(lines);
  return total.without_rate > 0 && total.minor !== null && <p className="kh-sub">{total.without_rate === 1 ? po('without_one') : po('without', { n: num(total.without_rate) })}</p>;
}

export function LinesTable({ lines }: { lines: ReadonlyArray<Pick<CardLine, 'order_line_id' | 'name' | 'stock_unit' | 'qty' | 'rate_minor' | 'pack_qty'>> }) {
  return (
    <>
      <ul className="og-sum">
        {lines.map((l) => (
          <li key={l.order_line_id}>
            <span>
              <b dir="auto">{l.name}</b> {amount(l.qty, l.stock_unit)}
              {l.rate_minor !== null && <small>{po('rate_typed', { rate: rs(l.rate_minor), unit: perUnit(l.stock_unit) })}</small>}
            </span>
            {l.rate_minor === null ? <span className="kh-sub">{po('no_rate')}</span> : <b className="kh-nw">{rs(totalOf([l]).minor ?? 0)}</b>}
          </li>
        ))}
      </ul>
      <Unpriced lines={lines} />
    </>
  );
}

export interface Sending {
  order_id: string;
  supplier_id: string;
  due_date: string;
  lines: readonly CardLine[];
  as_of_seq: number;
  sent_here?: readonly string[];
  /** O-11: the version it takes the place of */
  replaces_seen_seq?: number;
}

export function SendBox({ order, today, after = null, one = false, closed = false, same = false, off = false, locked = null, onDue, onLock, onSent, onAgain, onStale }: {
  order: Sending;
  today: string;
  after?: string | null;
  /** O-48: one thing now: "Comes on: Today" */
  one?: boolean;
  /** no amount or no supplier yet */
  closed?: boolean;
  locked?: Card['locked'];
  /** as the supplier has it already: there is nothing to tell */
  same?: boolean;
  /** the lines have just moved (useMoved) */
  off?: boolean;
  onDue: (date: string) => void;
  /** sent, and no answer yet: kept on the device, so that a page opened again sends the same (P-28) */
  onLock?: (l: Card['locked']) => void;
  onSent: (r: SendPurchaseOrderResult, by: By) => void;
  onAgain: () => void;
  /** the order itself is not as it stood here */
  onStale?: () => void;
}) {
  const { clock } = useShell();
  const send = useSend();
  const [by, setBy] = useState<By | null>(null);
  const [there, setThere] = useState<PurchaseChangedDetails | null>(null);
  /** an item of this order that was put away in the owner app meanwhile */
  const [gone, setGone] = useState<string | null>(null);
  const held = send.lost || locked !== null;
  const canSend = useCanSend(held);
  // a refusal is of what was sent: another amount, rate or day takes it away
  const content = JSON.stringify([order.due_date, order.lines.map((l) => [l.stock_item_id, l.qty, l.rate_minor])]);
  const { say } = send;
  const lost = useRef(send.lost);
  lost.current = send.lost; // "no answer" stays until there is one
  useEffect(() => {
    if (!lost.current) say(null);
  }, [content, say]);
  const go = async (way: By, confirm: boolean) => {
    setBy(way);
    setGone(null);
    onLock?.({ by: way, confirm });
    const r = await send.run('SendPurchaseOrder', {
      order_id: order.order_id,
      supplier_id: order.supplier_id,
      due_date: order.due_date,
      lines: order.lines.map((l) => ({
        order_line_id: l.order_line_id, stock_item_id: l.stock_item_id, stock_unit: l.stock_unit, qty: l.qty, proposed_qty: l.proposed_qty,
        ...(l.rate_minor !== null && { rate_minor: l.rate_minor, rate_per: l.stock_unit === 'piece' ? ('piece' as const) : l.stock_unit === 'g' ? ('kg' as const) : ('l' as const) }),
      })),
      as_of_seq: order.as_of_seq,
      ...(order.sent_here !== undefined && order.sent_here.length > 0 && { sent_here: order.sent_here.slice(-20) }),
      by: way,
      ...(confirm && { confirm_changed: true }),
      ...(order.replaces_seen_seq !== undefined && { replaces_seen_seq: order.replaces_seen_seq }),
    });
    if (r === null) return;
    if (!r.ok && r.error.kind !== 'api') return; // no answer: the same order waits
    onLock?.(null);
    holdButtons(); // "Finished" or "Send anyway" may stand under the finger now (QA P9-21, P9-24)
    if (r.ok) return onSent(SendPurchaseOrderResult.parse(r.data), way);
    if (r.error.kind !== 'api') return;
    if (r.error.code === 'PERMISSION_DENIED' && order.replaces_seen_seq !== undefined) return send.say(po('over_limit'));
    const item = r.error.details['stock_item_id'];
    if (r.error.code === 'STOCK_ITEM_NOT_FOUND' && order.lines.some((l) => l.stock_item_id === item)) {
      send.say(null);
      return setGone(String(item));
    }
    if (r.error.code !== 'PURCHASE_ORDER_CHANGED') return;
    const d = PurchaseChangedDetails.safeParse(r.error.details);
    if (d.success && (d.data.orders?.length ?? 0) + (d.data.receipts?.length ?? 0) > 0) {
      send.say(null);
      setThere(d.data);
    } else onStale?.();
  };
  const days = comingDays(today, order.due_date);
  const due = days.includes(order.due_date) ? order.due_date : '';
  const late = after !== null && order.due_date > after;
  const nameOf = (id: string): string => named(order.lines.find((l) => l.stock_item_id === id)?.name ?? '');
  const who = (name: string | null): string => (name === null ? po('somebody') : named(name));
  const way = locked?.by ?? by;
  return (
    <>
      <Field label={po(one ? 'one.comes' : 'needed_on')}>
        <select className="kh-in" name="due" disabled={held || send.busy} value={due} onChange={(e) => (send.say(null), onDue(e.target.value))}>
          {due === '' && <option value="">{longDay(order.due_date)}</option>}
          {days.map((d) => (
            <option key={d} value={d}>
              {one && d === today ? po('one.today') : longDay(d)}
            </option>
          ))}
        </select>
      </Field>
      {late && <p className="kh-wrn">{po('too_late')}</p>}
      {there !== null && !held && (
        <div className="kh-note" role="alert">
          {(there.orders ?? []).map((o) => (
            <b key={`${o.order_id}${o.stock_item_id}`}>{po('already', { name: named(o.name), qty: amount(o.qty, o.stock_unit), who: who(o.by_name), time: when(o.at, clock.utcOffsetMs, today), no: num(o.order_no) })}</b>
          ))}
          {(there.receipts ?? []).map((g) => (
            <b key={g.event_id + g.stock_item_id}>{po('already_came', { name: nameOf(g.stock_item_id), qty: amount(g.qty, g.stock_unit), who: who(g.by_name), time: when(g.at, clock.utcOffsetMs, today) })}</b>
          ))}
          <div className="kh-btns">
            <button type="button" className="btn" disabled={send.busy} onClick={onAgain}>
              {po('sum_again')}
            </button>
            <button type="button" className="btn" disabled={send.busy || !canSend || closed || off} onClick={() => void go(by ?? 'phone', true)}>
              {po('anyway')}
            </button>
          </div>
        </div>
      )}
      {send.error !== null && <StateLine tone="danger" text={send.error} />}
      {gone !== null && order.lines.some((l) => l.stock_item_id === gone) && <StateLine tone="danger" text={po(order.replaces_seen_seq === undefined ? 'put_away_new' : 'put_away', { name: nameOf(gone), will_not: po('it_will_not') })} />}
      {!canSend && <HubAway />}
      {held && !send.busy ? (
        <div className="kh-btns is-fill">
          <button type="button" className="btn btn--primary" onClick={() => void go(way ?? 'phone', locked?.confirm ?? there !== null)}>
            {po('again')}
          </button>
        </div>
      ) : (
        <div className={`kh-btns is-fill${one ? ' og-ways' : ''}`}>
          {WAYS.map((w) => (
            <button key={w} type="button" className={`btn${w === 'copy' ? ' btn--primary' : ''}`} disabled={send.busy || !canSend || closed || same || off || due === ''} aria-busy={(send.busy && by === w) || undefined} onClick={() => void go(w, false)}>
              {send.busy && by === w ? t('inventory.saving') : po(w)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** O-17: the order as it goes to the supplier; `first` = what the person tapped to send it, done as soon as the text is here */
export function PaperBox({ order_id, first = null, preview = false }: { order_id: string; first?: By | null; preview?: boolean }) {
  const reads = usePurchaseReads();
  const [read] = useSupplierRead(() => reads.order(order_id), order_id, true);
  const send = useSend();
  const [printed, setPrinted] = useState(false);
  const { live, toasts } = useShell();
  const here = useRef(true);
  /** P9-24: a paper that did not print is said here, and by the toast to a person who is on another page already */
  const print = async (lang: 'en' | 'ur') => {
    const no = (text: string) => {
      setPrinted(false);
      send.say(text);
      if (!here.current) toasts.show({ text, tone: 'warn' });
    };
    setPrinted(false);
    // the printer's own answer; it may be here before the hub's
    let job: string | null = null;
    const ended = new Map<string, () => void>();
    const off = live.subscribe((m) => {
      if (m.kind !== 'print_job') return;
      ended.set(m.job_id, () => {
        off();
        if (m.state === 'not_printed') no(fill(t('stage.not_printed'), { printer: m.printer_name ?? '' }));
      });
      if (job !== null) ended.get(job)?.();
    });
    const r = await send.run('PrintPurchaseOrder', { order_id, lang });
    const data = r?.ok === true ? (r.data as PrintAnswer) : null;
    if (data?.printed !== true) {
      off();
      if (data !== null) no(t('billing.report.not_printed'));
      else if (r?.ok === false) no(whyNot(r.error));
      return;
    }
    setPrinted(true);
    job = data.job_id;
    if (job !== null) ended.get(job)?.();
  };
  const did = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  useEffect(() => {
    if (did.current || first !== 'print') return;
    did.current = true;
    void print(paperLang()); // P9-24: the hub writes the paper, so it does not wait for the text here, nor for the page to stay
  }, []);
  const failed = send.error !== null && <StateLine tone="danger" text={send.error} />;
  if (read.k === 'loading')
    return (
      <>
        <p className="kh-sub" role="status">{po('loading')}</p>
        {failed}
      </>
    );
  if (read.k === 'error')
    return (
      <>
        <StateLine tone="danger" text={whyNot(read.error)} />
        {failed}
      </>
    );
  return <PaperOf data={read.data} first={first} preview={preview} send={send} printed={printed} print={print} unsaid={() => setPrinted(false)} />;
}

function PaperOf({ data, first, preview, send, printed, print, unsaid }: { data: PurchaseOrderResponse; first: By | null; preview: boolean; send: Send; printed: boolean; print: (lang: 'en' | 'ur') => Promise<void>; unsaid: () => void }) {
  const { clock } = useShell();
  const canSend = useCanSend(send.lost);
  const [lang, setLang] = useState<'en' | 'ur'>(paperLang);
  const [said, setSaid] = useState<'copied' | 'refused' | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const o = textInput(data, clock.utcOffsetMs);
  const text = supplierText(o, lang);
  const copy = async () => {
    if (box.current === null) return;
    const ok = await copyFrom(box.current);
    unsaid();
    setSaid(ok ? 'copied' : 'refused');
  };
  const did = useRef(false);
  useEffect(() => {
    if (did.current) return;
    did.current = true;
    if (first === 'copy') void copy();
    // once, when the text is first here
  }, []);
  // drawn by the browser: in an Urdu line a Latin name would take the figure after it along, so each stands apart
  const apart = (x: string, mark: string): string => (lang === 'ur' && x !== '' ? `${mark}${x}\u2069` : x);
  const shown = {
    ...o,
    shop: apart(o.shop, '\u2068'),
    supplier_name: apart(o.supplier_name, '\u2068'),
    lines: o.lines.map((l) => ({ ...l, name: apart(l.name, '\u2068') })),
    replaces: o.replaces === null ? null : apart(o.replaces, '\u2066'),
  };
  const paper = !preview ? null : orderDoc(shown, { lang, number: shownRupees, money: (m) => apart(`Rs ${shownRupees(m)}`, '\u2066') }, 32, (x) => x);
  const words = (
    <>
      <Choice label={po('lang')} name={`paper_lang.${o.order_no}`} value={lang} options={[{ k: 'en', text: 'English' }, { k: 'ur', text: 'اردو' }]} onPick={(l) => (setLang(l), keepLang(l), unsaid(), setSaid(null))} />
      <textarea ref={box} className="kh-in kh-wa" name="order_text" aria-label={po('for_whatsapp')} readOnly lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'} rows={Math.min(text.split('\n').length + 1, 16)} value={text} />
      {printed ? <StateLine tone="ok" text={po('printed')} /> : said !== null && <StateLine tone={said === 'refused' ? 'warn' : 'ok'} text={t(`kh.copy.${said}`)} />}
      {send.error !== null && <StateLine tone="danger" text={send.error} />}
      <div className="kh-btns is-fill">
        <button type="button" className="btn btn--primary" onClick={() => void copy()}>
          {po('copy')}
        </button>
        <button type="button" className="btn" disabled={send.busy || !canSend} onClick={() => (setSaid(null), void print(lang))}>
          {po('print')}
        </button>
      </div>
    </>
  );
  if (paper === null) return words;
  return (
    <div className="og-cols">
      <section className="kh-card">
        <h2>{po('on_paper')}</h2>
        <div className="og-paper" lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'}>
          {paper.blocks.map((b, i) => ('rule' in b ? <hr key={i} /> : 'text' in b ? <div key={i} className={'h' in b && b.h === 2 ? 'is-big' : 'bold' in b && b.bold === true ? 'is-b' : undefined}>{b.text}</div> : null))}
        </div>
      </section>
      <section className="kh-card">
        <h2>{po('for_whatsapp')}</h2>
        {words}
      </section>
    </div>
  );
}
