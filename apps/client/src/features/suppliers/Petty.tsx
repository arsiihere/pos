import type { PettyCashChangedDetails, PettyDelivery, PettyEntryLeft, PettyJoin, PettyJoinsResponse, SupplierBillWire } from '@pos/events';
import { useState } from 'react';
import { newUlid } from '../../app/ulid';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { Page, StateLine } from '../inventory/parts';
import { useShell } from '../staff/shell/hooks';
import { useSend, useSupplierRead, useSupplierReads, whyNot } from './api';
import { AmountBox, boxOf, Foot, Lock, minorOf, SureDialog, TextBox } from './forms';
import { inOwnUnit } from '../purchase/words';
import { day, figure, named, rs } from './format';
import { Failed } from './SupplierPage';

// 15 v0.3 O-30 – O-35, §8 S-11 (pictures 60, 61): petty cash that went out for goods, joined to the deliveries it paid.
// A join moves no money: it says which delivery the money was for, and what is owed falls by that part.

const pj = (key: string, values: Record<string, string> = {}): string => fill(t(`pj.${key}` as MessageKey), values);
const joined = (parts: readonly string[]): string => parts.join(t('kh.comma'));
type View = { k: 'lists' } | { k: 'join'; entry: PettyEntryLeft } | { k: 'opened'; join_id: string } | { k: 'undo'; join: PettyJoin };
type Entry = PettyJoin['entry'];
type Delivery = Pick<PettyDelivery, 'items' | 'date' | 'order_no' | 'order_nos' | 'made_afterwards' | 'supplier_name'>;
const LISTS: View = { k: 'lists' };
const SHOWN_ITEMS = 3;
const MAX_PARTS = 20;

/** an advance by who took it, the rest by what it was for */
const entryName = (e: Entry): string => named(e.person_name ?? e.category_name ?? t('billing.petty.title'));
/** what was written with it: two of one day are told apart by it (QA P8B-27) */
const Words = ({ e }: { e: Entry }) =>
  e.words == null ? null : (
    <small className="kh-sub" data-words="">
      {named(e.words)}
    </small>
  );
const goodsOf = (d: Delivery): string => {
  const said = d.items.slice(0, SHOWN_ITEMS).map((i) => `${named(i.name)} ${inOwnUnit(i)}`);
  const more = d.items.length - said.length;
  return d.items.length === 0 ? t('kh.kind.delivery') : `${joined(said)}${more > 0 ? ` ${pj('more', { n: String(more) })}` : ''}`;
};
const orderOf = (d: Delivery): string[] => {
  const nos = (d.order_nos ?? (d.order_no === null ? [] : [d.order_no])).map(figureOf);
  if (nos.length < 2) return nos.map((n) => pj('order', { n }));
  return [pj('orders', { first: joined(nos.slice(0, -1)), last: nos.at(-1)! })];
};
/** nothing of it stands: it was undone, or its deliveries were (QA P8B-20) */
const isOff = (j: PettyJoin): boolean => j.undone !== null || (j.rest_other_minor === 0 && j.parts.every((p) => p.gone));
const figureOf = (n: number): string => `\u2066${n}\u2069`;
const leftOf = (left: number, all: number): string => pj('left_of', { rs_left: rs(left), left: figure(left), rs_all: rs(all), all: figure(all) });

export function PettyPage({ onBack, onGone }: { onBack: () => void; /** something was written: the suppliers' list reads again */ onGone: () => void }) {
  const reads = useSupplierReads();
  const [view, setView] = useState<View>(LISTS);
  const [said, setSaid] = useState<string | null>(null);
  const [read, again] = useSupplierRead(reads.petty, 'petty', view.k === 'join' || view.k === 'undo');
  const toLists = () => (setView(LISTS), void again());
  const done = (text: string) => {
    setSaid(text);
    toLists();
    onGone();
  };
  if (read.k !== 'ready') {
    return (
      <Page title={pj('title')} onBack={onBack} backLabel={t('kh.title')}>
        <div className="kh">{read.k === 'error' ? <Failed text={whyNot(read.error)} again={() => void again()} /> : <p>{t('kh.loading')}</p>}</div>
      </Page>
    );
  }
  const data = read.data;
  const go = (v: View) => (setSaid(null), setView(v));
  if (view.k === 'join') {
    return (
      <Page key="join" title={pj('what', { amount: rs(view.entry.left_minor) })} onBack={toLists} backLabel={pj('title')}>
        <div className="kh">
          <JoinForm
            entry={view.entry}
            deliveries={data.deliveries}
            onCancel={toLists}
            onDone={done}
            onStale={(left) => (setView({ k: 'join', entry: { ...view.entry, left_minor: left } }), void again())}
          />
        </div>
      </Page>
    );
  }
  if (view.k === 'undo') {
    return (
      <Page key="undo" title={pj('undo')} onBack={() => setView({ k: 'opened', join_id: view.join.join_id })} backLabel={pj('title')}>
        <div className="kh">
          <UnjoinForm join_id={view.join.join_id} title={`${entryName(view.join.entry)}${t('kh.comma')}${day(view.join.entry.date)}`} onCancel={() => setView({ k: 'opened', join_id: view.join.join_id })} onDone={done} />
        </div>
      </Page>
    );
  }
  const opened = view.k === 'opened' ? data.joins.find((j) => j.join_id === view.join_id) : undefined;
  if (opened !== undefined) {
    return (
      <Page key="opened" title={`${entryName(opened.entry)}${t('kh.comma')}${day(opened.entry.date)}`} onBack={() => setView(LISTS)} backLabel={pj('title')}>
        <div className="kh">
          <Opened j={opened} onUndo={() => go({ k: 'undo', join: opened })} />
        </div>
      </Page>
    );
  }
  return (
    <Page key="lists" title={pj('title')} onBack={onBack} backLabel={t('kh.title')}>
      <div className="kh">
        {said !== null && <StateLine tone="ok" text={said} />}
        <Lists data={data} onJoin={(entry) => go({ k: 'join', entry })} onOpen={(j) => go({ k: 'opened', join_id: j.join_id })} />
      </div>
    </Page>
  );
}

/** Picture 60. Nothing here must be done. */
function Lists({ data, onJoin, onOpen }: { data: PettyJoinsResponse; onJoin: (e: PettyEntryLeft) => void; onOpen: (j: PettyJoin) => void }) {
  const unknown = data.deliveries.filter((d) => d.not_known);
  return (
    <>
      <div className="kh-cols">
        <section className="kh-card" data-petty="entries">
          <h2>{pj('entries', { n: figureOf(data.entries.length) })}</h2>
          {data.entries.map((e) => (
            <div className="kh-li" key={e.entry_id} data-entry={e.entry_id}>
              <span>
                <b>
                  {entryName(e)}
                  {t('kh.comma')}
                  {day(e.date)}
                </b>
                <Words e={e} />
                {e.left_minor < e.spent_minor ? (
                  <small className="kh-sub">{leftOf(e.left_minor, e.spent_minor)}</small>
                ) : (
                  e.kind === 'advance' && <small className="kh-sub">{pj('given', { given: rs(e.given_minor), spent: rs(e.spent_minor) })}</small>
                )}
              </span>
              <b className="kh-nw">{rs(e.left_minor)}</b>
              <button type="button" className="btn" onClick={() => onJoin(e)}>
                {pj('join')}
              </button>
            </div>
          ))}
          {data.entries.length === 0 && <p className="kh-sub">{pj('none')}</p>}
          {!data.goods_chosen && <p className="kh-sub">{pj('choose')}</p>}
        </section>
        <section className="kh-card" data-petty="deliveries">
          <h2>{pj('deliveries', { n: figureOf(unknown.length) })}</h2>
          {unknown.map((d) => (
            <div className="kh-li" key={d.bill_id} data-delivery={d.bill_id}>
              <span>
                <b>{goodsOf(d)}</b>
                <small className="kh-sub">{joined([day(d.date), ...orderOf(d), ...(d.made_afterwards ? [pj('afterwards')] : []), ...(d.supplier_name === null ? [] : [named(d.supplier_name)])])}</small>
                {d.amount_minor !== null && d.left_minor! < d.amount_minor && <small className="kh-sub">{leftOf(d.left_minor!, d.amount_minor)}</small>}
              </span>
              {d.left_minor === null ? <span className="kh-wrn">{t('kh.no_amount')}</span> : <b className="kh-nw">{rs(d.left_minor)}</b>}
            </div>
          ))}
          <p className="kh-sub">{pj('no_must')}</p>
        </section>
      </div>
      {data.joins.length > 0 && (
        <details className="kh-card kh-more" data-petty="joins">
          <summary>{pj('joins', { n: figureOf(data.joins.length) })}</summary>
          {data.joins.map((j) => (
            <div className={`kh-li${isOff(j) ? ' is-off' : ''}`} key={j.join_id} data-join={j.join_id}>
              <span>
                <b>
                  {entryName(j.entry)}
                  {t('kh.comma')}
                  {day(j.entry.date)}
                </b>
                <Words e={j.entry} />
                <small className="kh-sub">{joined([...(j.undone === null ? [] : [pj('undone')]), ...j.parts.map((p) => (p.gone ? pj('gone_of', { goods: goodsOf(p) }) : goodsOf(p))), ...(j.rest_other_minor > 0 ? [pj('rest')] : [])])}</small>
              </span>
              <b className="kh-nw">{rs((isOff(j) ? j.parts : j.parts.filter((p) => !p.gone)).reduce((n, p) => n + p.amount_minor, j.rest_other_minor))}</b>
              <button type="button" className="btn" onClick={() => onOpen(j)}>
                {t('kh.open')}
              </button>
            </div>
          ))}
        </details>
      )}
    </>
  );
}

/** Picture 61: what this money bought. A ticked delivery starts with what it can still take. */
function JoinForm({ entry, deliveries, onCancel, onDone, onStale }: { entry: PettyEntryLeft; deliveries: readonly PettyDelivery[]; onCancel: () => void; onDone: (said: string) => void; onStale: (left_minor: number) => void }) {
  const { clock } = useShell();
  const send = useSend();
  const [join_id] = useState(newUlid);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [rest, setRest] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [others, setOthers] = useState(false);
  const seen = entry.left_minor;
  // one that is gone meanwhile has no row and no part
  const parts = deliveries.flatMap((d) => (typed[d.bill_id] === undefined ? [] : [{ d, amount_minor: minorOf(typed[d.bill_id]!) ?? 0 }]));
  const left = seen - parts.reduce((n, p) => n + p.amount_minor, 0);
  const clear = () => (setBad(null), send.say(null));
  const pick = (d: PettyDelivery) => {
    clear();
    const next = { ...typed };
    if (next[d.bill_id] === undefined) next[d.bill_id] = boxOf(Math.min(Math.max(left, 0), d.left_minor!));
    else delete next[d.bill_id];
    setTyped(next);
  };
  const wrong = (at: string, text: string) => (setBad(at), send.say(text));
  const save = async (sure = false) => {
    const zero = parts.find((p) => p.amount_minor === 0);
    if (zero !== undefined) return wrong(zero.d.bill_id, t('kh.err.amount'));
    const much = parts.find((p) => p.amount_minor > p.d.left_minor!);
    if (much !== undefined) return wrong(much.d.bill_id, pj('too_much', { amount: rs(much.d.left_minor!) }));
    if (left < 0) return send.say(pj('over', { amount: rs(left) }));
    if (parts.length === 0 && !rest) return send.say(pj('pick'));
    const r = await send.run('JoinPettyCash', { join_id, entry_id: entry.entry_id, seen_left_minor: seen, parts: parts.map((p) => ({ bill_id: p.d.bill_id, amount_minor: p.amount_minor })), rest_other: rest && left > 0, ...(sure ? { confirm_advance: true } : {}) });
    if (r === null) return;
    if (r.ok) return onDone(pj('saved'));
    if (r.error.kind !== 'api') return;
    if (r.error.code === 'SUPPLIER_OVERPAID') {
      send.say(null);
      return setOver(Number(r.error.details['advance_minor']));
    }
    setOver(null);
    if (r.error.code === 'PETTY_CASH_CHANGED') {
      const now = r.error.details as unknown as PettyCashChangedDetails;
      if (now.by !== null && now.at !== null && now.left_minor < seen) send.say(pj('changed_by', { name: named(now.by), time: named(timeText(now.at, clock.utcOffsetMs)) }));
      onStale(now.left_minor);
    } else if (['PETTY_JOIN_TOO_MUCH', 'SUPPLIER_BILL_NOT_FOUND'].includes(r.error.code)) onStale(seen);
  };
  const row = (d: PettyDelivery) => {
    const on = typed[d.bill_id] !== undefined;
    return (
      <div className="kh-li kh-pick" key={d.bill_id} data-pick-delivery={d.bill_id}>
        <label className="kh-tick">
          <span>
            <input type="checkbox" name={`part.${d.bill_id}`} checked={on} disabled={d.left_minor === null || (!on && parts.length >= MAX_PARTS)} onChange={() => pick(d)} />
            <span>
              <b>{joined([goodsOf(d), ...orderOf(d)])}</b>
              <small className="kh-sub">{joined([day(d.date), ...(d.supplier_name === null ? [] : [named(d.supplier_name)])])}</small>
              {d.left_minor === null && <small className="kh-wrn">{pj('amount_first')}</small>}
            </span>
          </span>
        </label>
        {on ? (
          <AmountBox label={t('kh.amount')} name={`amount.${d.bill_id}`} value={typed[d.bill_id]!} bad={bad === d.bill_id} onChange={(v) => (clear(), setTyped({ ...typed, [d.bill_id]: v }))} />
        ) : (
          d.left_minor !== null && <span className="kh-sub kh-nw">{rs(d.left_minor)}</span>
        )}
      </div>
    );
  };
  const first = deliveries.filter((d) => d.not_known);
  const more = deliveries.filter((d) => !d.not_known);
  return (
    <section className="kh-card kh-narrow" data-form="join">
      <Words e={entry} />
      <Lock send={send}>
        {first.map(row)}
        {(others || first.length === 0) && more.map(row)}
        {!others && first.length > 0 && more.length > 0 && (
          <div className="kh-btns">
            <button type="button" className="btn" onClick={() => setOthers(true)}>
              {pj('others', { n: figureOf(more.length) })}
            </button>
          </div>
        )}
        {deliveries.length === 0 && <p>{pj('no_deliveries')}</p>}
        <div className={`kh-note${left === 0 ? ' is-ok' : ''}`} data-left={left}>
          <p>
            <b>{left === 0 ? pj('nothing_left') : left > 0 ? pj('is_left', { amount: rs(left) }) : pj('over', { amount: rs(left) })}</b>
          </p>
          {left > 0 && (
            <label className="kh-tick">
              <span>
                <input type="checkbox" name="rest_other" checked={rest} onChange={(e) => (clear(), setRest(e.target.checked))} />
                <span>{pj('rest')}</span>
              </span>
            </label>
          )}
        </div>
        <p className="kh-sub">{pj('no_drawer')}</p>
      </Lock>
      <Foot send={send} label={pj('join')} onCancel={onCancel} onSend={() => void save()} />
      {over !== null && <SureDialog title={pj('paid', { amount: rs(over) })} text={pj('paid_why')} no={t('kh.pay.change')} yes={pj('yes')} send={send} onNo={() => setOver(null)} onYes={() => void save(true)} />}
    </section>
  );
}

/** One join: who, when, which deliveries. Undone ones stay to be read. */
function Opened({ j, onUndo }: { j: PettyJoin; onUndo: () => void }) {
  const { clock } = useShell();
  const when = (ms: number): string => day(new Date(ms + clock.utcOffsetMs).toISOString().slice(0, 10));
  return (
    <section className="kh-card kh-narrow" data-join-detail={j.join_id}>
      <Words e={j.entry} />
      <p className="kh-sub">{joined([...(j.by_name === null ? [] : [named(j.by_name)]), when(j.at), named(timeText(j.at, clock.utcOffsetMs))])}</p>
      {j.parts.map((p) => (
        <div className="kh-li" key={p.bill_id}>
          <span>
            <b>{joined([goodsOf(p), ...orderOf(p)])}</b>
            <small className="kh-sub">{joined([day(p.date), ...(p.supplier_name === null ? [] : [named(p.supplier_name)]), ...(p.gone ? [pj('gone')] : [])])}</small>
          </span>
          <b className="kh-nw">{rs(p.amount_minor)}</b>
        </div>
      ))}
      {j.rest_other_minor > 0 && (
        <div className="kh-li">
          <span>{pj('rest')}</span>
          <b className="kh-nw">{rs(j.rest_other_minor)}</b>
        </div>
      )}
      {j.undone === null ? (
        <div className="kh-btns">
          <button type="button" className="btn" onClick={onUndo}>
            {pj('undo')}
          </button>
        </div>
      ) : (
        <p className="kh-sub" data-undone="">
          {pj('undone_stay', { who: joined([...(j.undone.by_name === null ? [] : [named(j.undone.by_name)]), when(j.undone.at), ...(j.undone.note === null ? [] : [named(j.undone.note)])]) })}
        </p>
      )}
    </section>
  );
}

/** O-33: from the join itself, or from its line on the supplier's page */
export function UnjoinForm({ join_id, title, onCancel, onDone }: { join_id: string; title: string; onCancel: () => void; onDone: (said: string) => void }) {
  const send = useSend();
  const [note, setNote] = useState('');
  const save = async () => {
    if (note.trim() === '') return send.say(t('kh.err.note'));
    if ((await send.run('UnjoinPettyCash', { join_id, note: note.trim() }))?.ok === true) onDone(pj('undone_said'));
  };
  return (
    <section className="kh-card kh-narrow" data-form="unjoin">
      <Lock send={send}>
        <p>
          <b>{title}</b>
        </p>
        <TextBox label={pj('why')} name="note" max={200} value={note} bad={send.error !== null} onChange={(v) => (send.say(null), setNote(v))} />
        <p className="kh-sub">{pj('no_drawer')}</p>
      </Lock>
      <Foot send={send} label={pj('undo')} onCancel={onCancel} onSend={() => void save()} />
    </section>
  );
}

/** O-34: "already paid" was written by mistake, so it is owed */
export function NotPaidForm({ supplier_id, receipt_event_id, title, onCancel, onDone }: { supplier_id: string; receipt_event_id: string; title: string; onCancel: () => void; onDone: (said: string) => void }) {
  const send = useSend();
  const [note, setNote] = useState('');
  const [same, setSame] = useState<{ date: string; amount_minor: number } | null>(null);
  const save = async (sure = false) => {
    if (note.trim() === '') return send.say(t('kh.err.note'));
    const r = await send.run('ChangeDeliverySupplier', { receipt_event_id, supplier_id, settle: 'later', note: note.trim(), ...(sure ? { confirm_same: true } : {}) });
    if (r === null) return;
    if (r.ok) return onDone(t('kh.saved'));
    if (r.error.kind === 'api' && r.error.code === 'SUPPLIER_BILL_SAME') {
      send.say(null);
      setSame(r.error.details as unknown as { date: string; amount_minor: number });
    } else if (r.error.kind === 'api') setSame(null);
  };
  return (
    <section className="kh-card kh-narrow" data-form="not-paid">
      <Lock send={send}>
        <p>
          <b>{title}</b>
        </p>
        <TextBox label={pj('why')} name="note" max={200} value={note} bad={send.error !== null} onChange={(v) => (send.say(null), setNote(v))} />
      </Lock>
      <Foot send={send} label={t('kh.save')} onCancel={onCancel} onSend={() => void save()} />
      {same !== null && <SureDialog title={fill(t('kh.same.there'), { amount: rs(same.amount_minor), day: day(same.date) })} text={t('kh.same.again')} no={t('kh.no')} yes={t('kh.same.yes')} send={send} onNo={() => setSame(null)} onYes={() => void save(true)} />}
    </section>
  );
}

/** O-32: what of this delivery was petty cash, on its line of the supplier's page */
export function BillPetty({ bill }: { bill: SupplierBillWire }) {
  if (bill.petty_minor === 0 || bill.amount_minor === null) return null;
  const all = bill.settle === 'petty_cash' ? bill.amount_minor - bill.reduced_minor : bill.amount_minor + bill.petty_minor - bill.petty_over_minor;
  return (
    <>
      <p data-bill-petty="">{pj('on_bill', { bill: rs(all), petty: rs(bill.petty_minor) })}</p>
      {bill.petty_over_minor > 0 && <p className="kh-wrn">{pj('more_than_bill', { amount: rs(bill.petty_over_minor) })}</p>}
    </>
  );
}
