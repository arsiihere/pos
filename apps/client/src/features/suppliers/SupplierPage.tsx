import type { SupplierBillWire, SupplierLineWire, SupplierStatementResponse, SupplierWire } from '@pos/events';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { navigate } from '../../app/router';
import { language, t } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { Page, StateLine } from '../inventory/parts';
import { useShell } from '../staff/shell/hooks';
import { isRefusal, useSend, useSupplierRead, useSupplierReads, whyNot } from './api';
import { AddBillForm, canReduce, MoveForm, OpeningForm, ReduceForm, UndoForm, type Moving, type Stock } from './BillForms';
import { copyFrom, copyText } from './copy';
import { Choice, Foot } from './forms';
import { cadenceText, day, happened, named, refusedText, rs } from './format';
import { PayFields, PayOver, usePay, type Source } from './PayForm';
import { BillPetty, NotPaidForm, UnjoinForm } from './Petty';
import { PeriodPick, usePeriod } from './PeriodPick';
import { AgreedNote, settlePeriod, SettleUp, startSettling, type Settling } from './SettleUp';
import { LineDetail, pairOf, StatementTable } from './Statement';

// 14 v0.3 §3.10, §8 (pictures 36, 37, 39, 40, 43, 44): a supplier's page on the device, and what is written from it.

type View =
  | { k: 'page' }
  | { k: 'line'; line_id: string }
  | { k: 'pay'; back: boolean; picks: readonly string[]; /** from "Settle up": the amount it starts with */ starts?: number }
  | { k: 'bill' }
  | { k: 'reduce'; bill_id: string | null }
  | { k: 'opening' }
  | { k: 'move'; of: Moving }
  | { k: 'settle' }
  | { k: 'undo'; line: SupplierLineWire }
  /** ⚠️ 15 v0.3 O-33, O-34 */
  | { k: 'unjoin'; line: SupplierLineWire }
  | { k: 'not_paid'; line: SupplierLineWire; receipt_event_id: string }
  | { k: 'copy' };
const PAGE: View = { k: 'page' };

/** where Inventory opens from here (08 §8, I-3): the Waste form with its reason, or the deliveries */
export const WASTE_SENT_BACK = '/inventory?page=waste&reason=sent_back';
/** its form (its amount, or its Undo with the correction); `look`: the delivery itself (P-41) */
export const deliveryHref = (receipt_event_id: string, look = false): string => `/inventory?page=deliveries&receipt=${encodeURIComponent(receipt_event_id)}${look ? '&look=1' : ''}`;

export interface Reach {
  /** this device has the Inventory screen */
  inventory: boolean;
}

export function SupplierPage({ supplier_id, name, today, list, reach, onBack, onGone }: { supplier_id: string; name: string; today: string; list: readonly SupplierWire[]; reach: Reach; onBack: () => void; /** something was written: the list reads again */ onGone: () => void }) {
  const reads = useSupplierReads();
  const [readDay, setReadDay] = useState(today);
  const [period, setPeriod] = usePeriod(today, readDay);
  const [view, setView] = useState<View>(PAGE);
  /** what was done, and the page as it was then: what we owe now is said once the page is read again */
  const [said, setSaid] = useState<{ text: string; on: SupplierStatementResponse | null; waits: boolean; /** more than one supplier is in the words: the balance names its own */ of?: string; /** the page it was first shown with */ at?: string } | null>(null);
  const [stock, setStock] = useState<Stock>(null);
  /** "Settle up" is open, also under a form it opened: the page is read for its days, and every form comes back to it */
  const [settle, setSettle] = useState<Settling | null>(null);
  const form = !['page', 'line', 'copy', 'settle'].includes(view.k);
  // the head and the forms keep the last read while another period is on its way
  // P7B-09: state, not a ref: the days to read follow from it, and a render React throws away must not move them
  const [data, setData] = useState<SupplierStatementResponse | null>(null);
  const { from, to } = (settle !== null && data !== null && settlePeriod(settle.up_to, data.today, data.agreed)) || period;
  const [read, again] = useSupplierRead(() => reads.statement({ supplier_id, from, to }), `${supplier_id}/${from}/${to}`, form);
  const kept = read.k === 'ready' ? read.data : read.k === 'error' && isRefusal(read.error) ? null : data;
  if (kept !== data) setData(kept);
  const day_now = data?.today ?? today;
  useEffect(() => setReadDay(day_now), [day_now]);
  // what was done is said until something new is on the page: approved, declined, or written by somebody else
  useEffect(() => {
    if (data === null) return;
    const at = `${data.seen_seq}/${data.waiting?.alert_id ?? ''}`;
    setSaid((was) => {
      if (was === null || was.on === data) return was;
      if (was.at === undefined) return { ...was, at };
      return was.at !== at || (was.waits && data.waiting === null) ? null : was;
    });
  }, [data]);
  const go = (v: View) => (setSaid(null), setStock(null), setView(v));
  // left while an answer was lost: it may have been written, so the page is read again
  const toPage = (): void => {
    setView(settle === null ? PAGE : { k: 'settle' });
    void again();
  };
  const done = (text: string, waits = false, of?: string) => {
    setSaid({ text, on: data, waits, ...(of === undefined ? {} : { of }) });
    setView(settle === null ? PAGE : { k: 'settle' });
    void again();
    onGone();
  };
  const shown = data?.supplier.name ?? name;

  if (data === null) {
    return (
      <Page title={named(shown)} onBack={onBack} backLabel={t('kh.title')}>
        <div className="kh">{read.k === 'error' ? <Failed text={whyNot(read.error)} again={() => void again()} /> : <p>{t('kh.loading')}</p>}</div>
      </Page>
    );
  }
  const settled = (): void => (setSettle(null), setView(PAGE));
  /** under "Settle up" a form starts with its day */
  const on = settle === null || settle.up_to === '' ? {} : { on: settle.up_to };
  const inner = (title: string, body: ReactNode, back = toPage) => (
    <Page key={view.k} title={title} onBack={back} backLabel={named(shown)}>
      <div className="kh">{body}</div>
    </Page>
  );
  const bills = data.bills;
  switch (view.k) {
    case 'settle':
      if (settle === null) break;
      return inner(
        t('kh.agree'),
        <>
          {said !== null && <Said text={said.text} of={undefined} owe={null} />}
          {stock !== null && <StockNote ask={stock === 'ask'} reach={reach} onLater={() => setStock(null)} />}
          {read.k === 'error' && <Failed text={whyNot(read.error)} again={() => void again()} />}
          <SettleUp
            data={data}
            ready={read.k === 'ready'}
            value={settle}
            onChange={setSettle}
            onOpen={(l) => go({ k: 'line', line_id: l.line_id })}
            onBill={data.supplier.active ? () => go({ k: 'bill' }) : null}
            onReduce={() => go({ k: 'reduce', bill_id: null })}
            onPaid={(starts) => go({ k: 'pay', back: false, picks: [], starts })}
            onAgreed={(text) => {
              settled();
              setSaid({ text, on: data, waits: false });
              void again();
              onGone();
            }}
            onStale={() => void again()}
          />
        </>,
        () => (setSaid(null), settled()),
      );
    case 'pay':
      return inner(t(view.back ? 'kh.back.title' : view.starts === undefined ? 'kh.pay' : 'kh.agree.owner_bank'), <PayCard data={data} back={view.back} picks={view.picks} {...on} {...(view.starts === undefined ? {} : { starts: view.starts })} onCancel={toPage} onDone={done} onStale={() => void again()} />);
    case 'bill':
      return inner(t('kh.add_bill'), <AddBillForm list={list} supplier_id={supplier_id} today={data.today} {...on} onCancel={toPage} onDone={done} />);
    case 'reduce':
      return inner(
        t('kh.reduce'),
        <ReduceForm
          bills={bills}
          bill_id={view.bill_id}
          today={data.today}
          {...on}
          onCancel={toPage}
          onCorrect={reach.inventory ? (id) => navigate(deliveryHref(id)) : null}
          onDone={(p) => {
            done(t('kh.saved'));
            setStock(p.stock);
          }}
        />,
      );
    case 'opening':
      return inner(t('kh.opening'), <OpeningForm data={data} today={data.today} onCancel={toPage} onDone={done} />);
    case 'move':
      return inner(t('kh.move'), <MoveForm list={list} of={view.of} onCancel={toPage} onDone={(text) => done(text, false, shown)} />);
    case 'undo':
      return inner(
        t('kh.undo'),
        <UndoForm
          line={view.line}
          data={data}
          list={list}
          pageOf={async (id) => {
            const r = await reads.statement({ supplier_id: id, from: data.today, to: data.today });
            return r.ok ? r.data : null;
          }}
          onCancel={() => (setView({ k: 'line', line_id: view.line.line_id }), void again())}
          onDone={done}
          onStale={() => void again()}
        />,
        () => setView({ k: 'line', line_id: view.line.line_id }),
      );
    case 'unjoin':
    case 'not_paid': {
      const { line } = view;
      const back = () => (setView({ k: 'line', line_id: line.line_id }), void again());
      const title = `${happened(line)}${t('kh.comma')}${day(line.date)}`;
      return view.k === 'unjoin'
        ? inner(t('pj.undo'), <UnjoinForm join_id={line.entry_id} title={title} onCancel={back} onDone={done} />, back)
        : inner(t('pj.not_paid'), <NotPaidForm supplier_id={supplier_id} receipt_event_id={view.receipt_event_id} title={title} onCancel={back} onDone={done} />, back);
    }
    case 'copy':
      return inner(t('kh.copy'), <CopyCard data={data} />);
    case 'line': {
      const line = data.rows.find((r) => r.line_id === view.line_id);
      if (line !== undefined) return inner(happened(line), <LineCard key={line.line_id} supplier_id={supplier_id} line={line} pair={pairOf(data.rows, line)} bill={bills.find((b) => b.bill_id !== null && b.bill_id === line.bill_id)} reach={reach} onGo={go} />);
    }
  }
  return (
    <Page key="page" title={named(shown)} onBack={onBack} backLabel={t('kh.title')}>
      <div className="kh">
        {said !== null && <Said text={said.text} of={said.of} owe={said.on === data ? null : data.balance_minor} />}
        {stock !== null && <StockNote ask={stock === 'ask'} reach={reach} onLater={() => setStock(null)} />}
        <Head data={data} onGo={go} onSettle={() => (setSettle(startSettling(data.today, data.agreed)), go({ k: 'settle' }))} />
        {data.agreed !== null && <AgreedNote agreed={data.agreed} />}
        <Waiting data={data} onDone={done} />
        <section className="kh-card">
          <div className="kh-row">
            <PeriodPick value={period} today={data.today} onChange={setPeriod} />
            <Paper data={data} ready={read.k === 'ready'} onCopy={() => go({ k: 'copy' })} />
          </div>
          {read.k === 'error' && <Failed text={whyNot(read.error)} again={() => void again()} />}
          {read.k === 'loading' && <p>{t('kh.loading')}</p>}
          {read.k === 'ready' && (
            <>
              <StatementTable data={data} onOpen={(l) => go({ k: 'line', line_id: l.line_id })} />
              {data.rows.length === 0 && <p className="kh-sub">{t('kh.no_rows')}</p>}
            </>
          )}
        </section>
      </div>
    </Page>
  );
}

export function Failed({ text, again }: { text: string; again: () => void }) {
  return (
    <section className="kh-card" role="alert">
      <p>{text}</p>
      <div className="kh-btns">
        <button type="button" className="btn" onClick={again}>
          {t('kh.try_again')}
        </button>
      </div>
    </section>
  );
}

function Said({ text, of, owe }: { text: string; of: string | undefined; owe: number | null }) {
  const now = of === undefined ? t(owe !== null && owe < 0 ? 'kh.now_have' : 'kh.now_owe') : t(owe !== null && owe < 0 ? 'kh.now_have_of' : 'kh.now_owe_of');
  return <StateLine tone="ok" text={owe === null ? text : `${text} ${fill(now, { amount: rs(owe), name: named(of ?? '') })}`} />;
}

/** P-16: the bill moved, the goods did not */
function StockNote({ ask, reach, onLater }: { /** a typed bill: were its goods ever in the stock? */ ask: boolean; reach: Reach; onLater: () => void }) {
  const { permissions } = useShell();
  const may = reach.inventory && permissions.allowed('record-waste');
  return (
    <div className="kh-note" role="status" data-stock-note="">
      <p>
        <b>{t('kh.stock.same')}</b>
      </p>
      <p>{t(ask ? 'kh.stock.came_in' : 'kh.stock.take_out')}</p>
      <div className="kh-btns">
        <button type="button" className="btn" onClick={onLater}>
          {t('kh.later')}
        </button>
        {may && (
          <button type="button" className="btn btn--primary" onClick={() => navigate(WASTE_SENT_BACK)}>
            {t('kh.stock.go')}
          </button>
        )}
      </div>
    </div>
  );
}

function Head({ data, onGo, onSettle }: { data: SupplierStatementResponse; onGo: (v: View) => void; onSettle: () => void }) {
  const [more, setMore] = useState(false);
  const owe = data.balance_minor;
  const oldest = data.bills.find((b) => b.open_minor > 0);
  const follow = data.bills.filter((b) => b.state === 'to_follow').length;
  const often = cadenceText(data.supplier);
  return (
    <section className="kh-card" data-balance={owe}>
      <div className="kh-row">
        <div>
          <p className="kh-sub">{t(owe < 0 ? 'kh.list.they_have' : 'kh.we_owe')}</p>
          <div className={`kh-big${owe < 0 ? ' kh-grn' : ''}`}>{owe < 0 ? fill(t('kh.advance_of'), { amount: rs(owe) }) : rs(owe)}</div>
          <p className="kh-sub">
            {often}
            {oldest !== undefined && <>. {fill(t('kh.oldest'), { day: day(oldest.date) })}</>}
          </p>
          {follow > 0 && <p className="kh-wrn">{follow === 1 ? t('kh.to_follow_one') : fill(t('kh.to_follow'), { n: String(follow) })}</p>}
        </div>
        <div className="kh-btns">
          <button type="button" className="btn btn--primary" disabled={data.waiting !== null} onClick={() => onGo({ k: 'pay', back: false, picks: [] })}>
            {t('kh.pay')}
          </button>
          {data.supplier.active && (
            <button type="button" className="btn" onClick={() => onGo({ k: 'bill' })}>
              {t('kh.add_bill')}
            </button>
          )}
          <button type="button" className="btn" onClick={onSettle}>
            {t('kh.agree')}
          </button>
          <button type="button" className="btn" aria-expanded={more} onClick={() => setMore(!more)}>
            {t('kh.more')}
          </button>
        </div>
      </div>
      {more && (
        <div className="kh-btns" data-more="">
          <button type="button" className="btn" onClick={() => onGo({ k: 'reduce', bill_id: null })}>
            {t('kh.reduce')}
          </button>
          <button type="button" className="btn" disabled={owe >= 0 || data.waiting !== null} onClick={() => onGo({ k: 'pay', back: true, picks: [] })}>
            {t('kh.back.title')}
          </button>
          {!data.opening_entered && (
            <button type="button" className="btn" disabled={data.waiting !== null} onClick={() => onGo({ k: 'opening' })}>
              {t('kh.opening')}
            </button>
          )}
        </div>
      )}
      {!data.supplier.active && <p className="kh-sub">{t('kh.not_used')}</p>}
    </section>
  );
}

/** P-24, P-25: one waits, with Withdraw; or why the last one was not approved */
function Waiting({ data, onDone }: { data: SupplierStatementResponse; onDone: (said: string) => void }) {
  const shell = useShell();
  const send = useSend();
  const w = data.waiting;
  const no = data.last_refused;
  if (w !== null) {
    return (
      <div className="kh-note" data-waiting="">
        <p>
          <b>{fill(t(w.direction === 'out' ? 'kh.wait.out' : 'kh.wait.in'), { amount: rs(w.amount_minor) })}</b> {w.requester_name !== null && fill(t('kh.wait.by'), { name: named(w.requester_name) })}
        </p>
        {send.error !== null && <StateLine tone="danger" text={send.error} />}
        {w.requester_staff_id === shell.me?.staff_id && <div className="kh-btns">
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
        </div>}
      </div>
    );
  }
  if (no === null) return null;
  return (
    <div className="kh-note" data-refused={no.why}>
      <p>
        <b>{refusedText(no)}</b> {fill(t('kh.refused.not_paid'), { amount: rs(no.amount_minor) })}
      </p>
    </div>
  );
}

function PayCard({ data, back, picks, on, starts, onCancel, onDone, onStale }: { data: SupplierStatementResponse; /** "Settle up": of that day, and not from the counter */ on?: string; starts?: number; back: boolean; picks: readonly string[]; onCancel: () => void; onDone: (said: string, waits?: boolean) => void; onStale: () => void }) {
  const { permissions } = useShell();
  const send = useSend();
  const counter = permissions.allowed('record-petty-cash') || permissions.requiresApproval('record-petty-cash');
  const sources: Source[] = [...(counter && on === undefined ? (['counter'] as const) : []), 'owner', 'bank'];
  const bills = useMemo(() => data.bills.flatMap((b) => (b.bill_id === null ? [] : [{ ...b, bill_id: b.bill_id }])), [data.bills]);
  const pay = usePay({
    target: { supplier_id: data.supplier.supplier_id, name: data.supplier.name, balance_minor: data.balance_minor, seen_seq: data.seen_seq, bills, used_minor: data.used_minor, limit_minor: data.limit_minor },
    today: data.today,
    send,
    sources,
    back,
    picks,
    ...(on === undefined ? {} : { paid_on: on }),
    ...(starts === undefined ? {} : { starts }),
    onDone,
    onStale,
  });
  return (
    <section className="kh-card kh-narrow" data-form={back ? 'back' : 'pay'}>
      <PayFields pay={pay} />
      <Foot send={send} label={pay.label} onCancel={onCancel} onSend={() => void pay.go()} />
      <PayOver pay={pay} />
    </section>
  );
}

function LineCard({ supplier_id, line, pair, bill, reach, onGo }: { supplier_id: string; line: SupplierLineWire; pair: SupplierLineWire | undefined; bill: SupplierBillWire | undefined; reach: Reach; onGo: (v: View) => void }) {
  const { clock } = useShell();
  const send = useSend();
  const [mark, setMark] = useState<boolean | null>(null);
  const isBill = !line.undone && bill !== undefined && line.debt_minor >= 0 && line.undoes === null && ['delivery', 'moved_in', 'bill', 'opening'].includes(line.kind);
  const toPay = mark ?? bill?.to_pay ?? false;
  const receipt = line.receipt_event_id;
  return (
    <LineDetail line={line} pair={pair} at={(ms) => timeText(ms, clock.utcOffsetMs)}>
      {isBill && bill.state !== 'to_follow' && bill.settle !== 'petty_cash' && <p>{fill(t(bill.open_minor === 0 ? 'kh.bill.paid' : 'kh.bill.left'), { amount: rs(bill.open_minor) })}</p>}
      {isBill && <BillPetty bill={bill} />}
      {send.error !== null && <StateLine tone="danger" text={send.error} />}
      <div className="kh-btns is-fill">
        {isBill && bill.open_minor > 0 && (
          <button type="button" className="btn btn--primary" onClick={() => onGo({ k: 'pay', back: false, picks: [bill.bill_id!] })}>
            {t('kh.pay')}
          </button>
        )}
        {isBill && bill.open_minor > 0 && (
          <button
            type="button"
            className="btn"
            aria-pressed={toPay}
            disabled={send.busy}
            onClick={async () => {
              if ((await send.run('MarkSupplierBill', { bill_id: bill.bill_id!, to_pay: !toPay }))?.ok === true) setMark(!toPay);
            }}
          >
            {t(toPay ? 'kh.mark.off' : 'kh.mark.on')}
          </button>
        )}
        {isBill && canReduce(bill) && (
          <button type="button" className="btn" onClick={() => onGo({ k: 'reduce', bill_id: bill.bill_id })}>
            {t('kh.reduce')}
          </button>
        )}
        {isBill && bill.kind === 'delivery' && receipt !== null && (
          <button type="button" className="btn" onClick={() => onGo({ k: 'move', of: { receipt_event_id: receipt, date: bill.date, amount_minor: bill.amount_minor, from: supplier_id, paid_minor: Math.max((bill.amount_minor ?? 0) - bill.open_minor, 0) } })}>
            {t('kh.move')}
          </button>
        )}
        {isBill && bill.kind === 'delivery' && bill.settle === 'petty_cash' && receipt !== null && (
          <button type="button" className="btn" onClick={() => onGo({ k: 'not_paid', line, receipt_event_id: receipt })}>
            {t('pj.not_paid')}
          </button>
        )}
        {line.kind === 'petty' && !line.undone && (
          <button type="button" className="btn" onClick={() => onGo({ k: 'unjoin', line })}>
            {t('pj.undo')}
          </button>
        )}
        {line.can_undo !== null && (
          <button type="button" className="btn" onClick={() => onGo({ k: 'undo', line })}>
            {t('kh.undo')}
          </button>
        )}
        {pair !== undefined && (
          <button type="button" className="btn" onClick={() => onGo({ k: 'line', line_id: pair.line_id })}>
            {t(line.undone ? 'kh.open_undo' : 'kh.open_undone')}
          </button>
        )}
        {receipt !== null && reach.inventory && (
          <button type="button" className="btn" onClick={() => navigate(deliveryHref(receipt, true))}>
            {t('kh.open_delivery')}
          </button>
        )}
      </div>
    </LineDetail>
  );
}

function Paper({ data, ready, onCopy }: { data: SupplierStatementResponse; ready: boolean; onCopy: () => void }) {
  const send = useSend();
  const [said, setSaid] = useState<string | null>(null);
  const print = async () => {
    setSaid(null);
    if (data.rows.length > 100) return send.say(t('kh.print.too_long'));
    const r = await send.run('PrintSupplierStatement', { supplier_id: data.supplier.supplier_id, from: data.from, to: data.to, lang: language() });
    if (r?.ok !== true) return;
    const p = r.data as { printed: boolean; printer_name: string | null };
    if (p.printed) setSaid(fill(t('billing.report.printed'), { printer: p.printer_name ?? '' }));
    else send.say(t('billing.report.not_printed'));
  };
  return (
    <div className="kh-paper">
      <div className="kh-btns">
        <button type="button" className="btn" disabled={!ready || send.busy} onClick={() => void print()}>
          {t('kh.print')}
        </button>
        <button type="button" className="btn" disabled={!ready} onClick={onCopy}>
          {t('kh.copy')}
        </button>
      </div>
      {(said ?? send.error) !== null && <StateLine tone={said !== null ? 'ok' : 'danger'} text={(said ?? send.error)!} />}
    </div>
  );
}

/** P-42 (picture 44): the text in English or Urdu, copied where the browser lets it be */
function CopyCard({ data }: { data: SupplierStatementResponse }) {
  const [lang, setLang] = useState<'en' | 'ur'>(language());
  const [state, setState] = useState<'copied' | 'refused' | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const text = copyText(data, lang);
  useEffect(() => setState(null), [text]);
  return (
    <section className="kh-card kh-narrow">
      <Choice label={t('kh.copy.lang')} name="copy_lang" value={lang} options={[{ k: 'en', text: 'English' }, { k: 'ur', text: 'اردو' }]} onPick={setLang} />
      <textarea ref={box} className="kh-in kh-wa" name="statement" readOnly lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'} rows={Math.min(text.split('\n').length + 1, 16)} value={text} />
      {state !== null && <StateLine tone={state === 'copied' ? 'ok' : 'warn'} text={t(`kh.copy.${state}`)} />}
      <div className="kh-btns is-fill">
        <button type="button" className="btn btn--primary" onClick={async () => box.current !== null && setState((await copyFrom(box.current)) ? 'copied' : 'refused')}>
          {t('kh.copy.go')}
        </button>
      </div>
    </section>
  );
}
