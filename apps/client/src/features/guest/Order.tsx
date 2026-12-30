import { useEffect, useRef, useState } from 'react';
import { newUlid } from '../../app/ulid';
import { GuestError, guestApi, hubNow, wordOf, type Menu, type Quote, type View } from './api';
import type { Key, T } from './text';

// 02q §3.4, §8.1 (plan task 19): the total, the popup, five seconds to take it back, and what became of it. Every word
// about an order comes from a view of the hub, never from a tap (S-3).

export type Serve = Menu['settings']['default_serve'];
const QUOTE_MS = 500;
const RETRY_MS = 2000;
/** a button that became another one by itself rests so long (QA P5-11); after this guest's own tap, as long as a double tap (P5-22) */
const REST_MS = 1500;
const DOUBLE_TAP_MS = 600;
const UNDO_MS = 5000;

/** whole, or with every digit of the currency: 1,340 and 800.40, never 800.4 */
export const money = (minor: number, exponent: number): string => (minor / 10 ** exponent).toLocaleString('en-US', { minimumFractionDigits: minor % 10 ** exponent === 0 ? 0 : exponent, maximumFractionDigits: exponent });
/** "2", or "1 kg" in its own direction */
function Amount({ l }: { l: { quantity: number | null; wanted_g: number | null } }) {
  return l.wanted_g === null ? <>{l.quantity}</> : <bdi dir="ltr">{l.wanted_g / 1000} kg</bdi>;
}
export const clockTime = (ms: number): string => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const sign = (currency: string): string => (currency === 'PKR' ? 'Rs' : currency);

function Totals({ t, quote, menu, big }: { t: T; quote: Quote; menu: Menu; big?: boolean }) {
  const weighed = quote.lines.filter((l) => l.wanted_g !== null && l.blocked === null);
  return (
    <div className={big === true ? 'gq__totals gq__totals--big' : 'gq__totals'}>
      {quote.totals.map((x) => (
        <p key={x.total_minor}>
          <span>{quote.totals.length === 1 ? t('total') : <bdi>{x.modes.join(', ')}</bdi>}</span>
          <b><bdi>{sign(menu.prices.currency)} {money(x.total_minor, menu.prices.exponent)}</bdi></b>
        </p>
      ))}
      {quote.totals.length === 0 && quote.lines.some((l) => l.blocked === null && l.price_minor !== null) && <p>{t('total_unknown')}</p>}
      {weighed.map((l) => <p key={l.line_id} className="gq__soft">{t('weighed_later', { name: l.name })}</p>)}
    </div>
  );
}

/** Below the cart: totals, "All together / Drinks first", Send, and the popup. */
export function SendPart({ t, token, view, menu, live, day_open, stock, onQuote, chosen, setServe }: { /** S-2: what this phone chose for the order that is being made; null = the branch's own */ chosen: Serve | null; setServe: (serve: Serve) => void; /** the cart above says what the quote found (C-5) */ onQuote: (quote: Quote | null) => void; t: T; token: string; view: View; menu: Menu; live: boolean; day_open: boolean; /** changes when something was switched off or on */ stock: string }) {
  const lines = view.cart.lines;
  const cart = JSON.stringify([lines.map((l) => [l.line_id, l.quantity, l.wanted_g, l.chips, l.note, l.price_minor, l.blocked]), stock, view.shown]);
  const can = live && day_open && view.shown === 'open' && lines.length > 0;
  const [popup, setPopup] = useState(false);
  const [quoted, setQuoted] = useState<{ cart: string; quote: Quote } | null>(null);
  const serve = chosen ?? menu.settings.default_serve;
  const [problem, setProblem] = useState<Key | null>(null);
  /** why there is no total yet; asked again by itself */
  const [quoteProblem, setQuoteProblem] = useState<Key | null>(null);
  const [asked, setAsked] = useState(0);
  const [busy, setBusy] = useState(false);
  /** the same id again for the same order: a lost answer never makes a second one (S-1) */
  const attempt = useRef<{ hash: string; serve: string; send_id: string } | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!can) return;
    let gone = false;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      guestApi.quote(token, popup ? { for: 'popup', serve } : {}).then(
        (quote) => {
          if (gone) return;
          setQuoted({ cart, quote });
          setQuoteProblem(null);
        },
        (err: unknown) => {
          if (gone) return;
          setQuoteProblem(wordOf(err));
          wait = setTimeout(ask, RETRY_MS);
        },
      );
    if (first.current || popup) void ask();
    else wait = setTimeout(ask, QUOTE_MS);
    first.current = false;
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [can, cart, popup, popup ? serve : null, asked, token]);
  // nothing left to send: the popup must not open again by itself with the next dish
  const empty = lines.length === 0;
  useEffect(() => {
    if (empty) setPopup(false);
  }, [empty]);

  const quote = quoted?.quote;
  useEffect(() => onQuote(quote ?? null), [onQuote, quote]);
  const fresh = can && quoted?.cart === cart;
  const refused = quote?.lines.some((l) => l.blocked !== null) ?? false;
  // QA P5-11: "Leave that out" and "Yes, send it" stand in one place. When it changes without a tap of this guest, it rests
  const asking = popup || !menu.settings.confirm_popup;
  const [seen, setSeen] = useState(refused);
  const own = useRef(false);
  useEffect(() => {
    if (seen === refused) return;
    if (!asking) return setSeen(refused);
    const wait = setTimeout(() => {
      own.current = false;
      setSeen(refused);
    }, own.current ? DOUBLE_TAP_MS : REST_MS);
    return () => clearTimeout(wait);
  }, [asking, refused, seen, quote]);
  /** what the popup said cannot be had, since it opened */
  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (popup) setMissed((m) => new Set([...m, ...(quote?.lines.filter((l) => l.blocked !== null).map((l) => l.line_id) ?? [])]));
    else setMissed(new Set());
  }, [popup, quote]);

  const send = async () => {
    if (quote === undefined) return;
    if (attempt.current?.hash !== quote.quote_hash || attempt.current.serve !== serve) attempt.current = { hash: quote.quote_hash, serve, send_id: newUlid() };
    setBusy(true);
    setProblem(null);
    try {
      const r = await guestApi.send(token, { send_id: attempt.current.send_id, quote_hash: quote.quote_hash, serve });
      if (r.state === 'undone' || r.state === 'not_sent') attempt.current = null;
      setPopup(false);
    } catch (err) {
      if (err instanceof GuestError && err.code === 'QR_QUOTE_CHANGED') setQuoted({ cart, quote: err.details['quote'] as Quote });
      setProblem(err instanceof GuestError && err.code === 'offline' ? 'send_unknown' : wordOf(err));
    } finally {
      setBusy(false);
    }
  };
  const rest = async () => {
    own.current = true;
    setBusy(true);
    try {
      await guestApi.quote(token, { drop_refused: true });
      setProblem(null);
      setAsked((n) => n + 1); // also when nothing had to go: the dish may be back
    } catch (err) {
      setProblem(wordOf(err));
    } finally {
      setBusy(false);
    }
  };

  if (lines.length === 0) return null;
  const last = <p>{t('only_staff_remove')}</p>;
  const go = (label: Key) =>
    refused ? (
      <button type="button" className="gq__go" disabled={!fresh || busy || seen !== refused} onClick={() => void rest()}>{t('send_rest')}</button>
    ) : (
      <button type="button" className="gq__go" disabled={!fresh || busy || seen !== refused} onClick={() => void send()}>{t(label)}</button>
    );
  const said = problem ?? quoteProblem;
  const problems = said !== null && <p className="gq__note" role="alert">{t(said)}</p>;
  return (
    <section className="gq__send">
      <div className="gq__two" role="group" aria-label={t('how_serve')}>
        <button type="button" aria-pressed={serve === 'sync'} onClick={() => setServe('sync')}>{t('all_together')}</button>
        <button type="button" aria-pressed={serve === 'immediate'} onClick={() => setServe('immediate')}>{t('drinks_first')}</button>
      </div>
      {quote !== undefined && <Totals t={t} quote={quote} menu={menu} big={!menu.settings.confirm_popup} />}
      {!popup && problems}
      {menu.settings.confirm_popup ? (
        <button type="button" className="gq__go" disabled={!can} onClick={() => { setProblem(null); setPopup(true); }}>{t('send_to_kitchen')}</button>
      ) : (
        <>
          {last}
          {go('send_to_kitchen')}
        </>
      )}
      {popup && (
        <Sheet label={t('send_it', { name: view.tables.join(' + ') })} onClose={() => setPopup(false)}>
          <h2>{t('send_it', { name: view.tables.join(' + ') })}</h2>
          {quote === undefined ? (
            <p role="status">{t('loading')}</p>
          ) : (
            <>
              <ul className="gq__asklist">
                {quote.lines.map((l) => (
                  <li key={l.line_id} className={l.blocked === null ? 'gq__row' : 'gq__row gq__row--off'}>
                    <div>
                      <h3><Amount l={l} /> <bdi>{l.name}</bdi></h3>
                      {l.options.length > 0 && <p><bdi>{l.options.join(', ')}</bdi></p>}
                      {l.blocked !== null && <p>{l.left !== null && l.left > 0 ? t('only_left', { n: l.left }) : t(`why_${l.blocked}`)}</p>}
                      {l.blocked === null && missed.has(l.line_id) && <p role="status"><b>{t('back_again')}</b></p>}
                    </div>
                    {l.price_minor !== null && <span>{money(l.price_minor, menu.prices.exponent)}</span>}
                  </li>
                ))}
              </ul>
              {quote.choosing.map((name) => <p key={name} className="gq__soft">{t('is_choosing', { name })}</p>)}
              <Totals t={t} quote={quote} menu={menu} big />
              {quote.promise_ms !== null && <p>{t('food_around', { time: `\u2066${clockTime(quote.promise_ms)}\u2069` })}</p>}
            </>
          )}
          {last}
          {problems}
          <div className="gq__answers">
            {go('yes_send')}
            <button type="button" onClick={() => setPopup(false)}>{t('go_back')}</button>
          </div>
        </Sheet>
      )}
    </section>
  );
}

/** QA P5-28: the phone's Back closes what lies on top; only from the menu itself does it leave */
const sheets: Array<() => void> = [];
/** steps back that a closed sheet took itself */
let own_steps = 0;
const onBack = () => {
  if (own_steps > 0) own_steps -= 1;
  else sheets.at(-1)?.();
};

export function Sheet({ label, onClose, children, full }: { label: string; onClose: () => void; children: React.ReactNode; /** the whole screen, the dish's page */ full?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    let back = false;
    const close = () => {
      back = true;
      latest.current();
    };
    sheets.push(close);
    window.addEventListener('popstate', onBack); // the same function: once, however many sheets
    window.history.pushState(null, '');
    return () => {
      sheets.splice(sheets.indexOf(close), 1);
      if (back) return;
      own_steps += 1;
      window.history.back();
    };
  }, []);
  return (
    <div className="gq__veil" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={full === true ? 'gq__sheet gq__sheet--full' : 'gq__sheet'} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        {children}
      </div>
    </div>
  );
}

/** On every phone of the table while the order waits. */
export function Going({ t, token, view, menu, pending }: { t: T; token: string; view: View; menu: Menu | null; pending: NonNullable<View['pending']> }) {
  const [ends] = useState(() => Date.now() + pending.remaining_ms);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Key | null>(null);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(tick);
  }, []);
  const left = Math.max(0, Math.ceil((ends - now) / 1000));
  const names = new Set(pending.lines.map((l) => l.name));
  const photo = [...(menu?.items ?? []), ...(menu?.deals ?? [])].find((x) => x.photo !== null && names.has(x.name))?.photo ?? null;
  const undo = async () => {
    setBusy(true);
    setProblem(null);
    try {
      // not undone and not sent either: the next view says why it did not go
      if ((await guestApi.undo(token, pending.send_id)).state === 'sent') setProblem('too_late');
    } catch (err) {
      setProblem(left === 0 && err instanceof GuestError && err.code === 'offline' ? 'send_unknown' : wordOf(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="gq__main gq__going">
      <div className="gq__fly">{photo !== null && <img src={`/g/v1/media/${photo}`} alt="" />}</div>
      <div className="gq__beat">
        <p className="gq__left" aria-hidden="true">{left}</p>
        <h2 role="status">{t('going')}</h2>
      </div>
      <p>{[t('table', { name: view.tables.join(' + ') }), t('sent_by', { name: pending.by })].join(t('comma'))}</p>
      <progress className="gq__run" aria-hidden="true" max={UNDO_MS} value={Math.min(UNDO_MS, Math.max(0, ends - now))} />
      <ul>
        {pending.lines.map((l, i) => <li key={i}><Amount l={l} /> <bdi>{l.name}</bdi></li>)}
      </ul>
      <div className="gq__mind">
        {problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
        <p><b>{t('changed_mind')}</b></p>
        <button type="button" className="gq__go" disabled={busy} onClick={() => void undo()}>{t('take_back')}</button>
      </div>
    </main>
  );
}

const OVER: ReadonlySet<string> = new Set(['paused', 'off', 'ask_staff']);

/** QA P6-15: the order waited and neither went nor was refused: somebody took it back. A round may come a moment after the wait ends. */
function useTakenBack(view: View): boolean {
  const waits = view.pending !== null;
  const sent = view.rounds.filter((r) => r.source === 'qr').length;
  const before = useRef<number | null>(null);
  const [back, setBack] = useState(false);
  useEffect(() => {
    if (waits) {
      before.current = sent;
      return setBack(false);
    }
    if (before.current === null) return;
    if (sent > before.current || view.notice !== null) return void (before.current = null);
    const wait = setTimeout(() => {
      before.current = null;
      setBack(true);
    }, DOUBLE_TAP_MS);
    return () => clearTimeout(wait);
  }, [waits, sent, view.notice]);
  useEffect(() => {
    if (!back) return;
    const wait = setTimeout(() => setBack(false), 8000);
    return () => clearTimeout(wait);
  }, [back]);
  return back;
}

/** After the five seconds: "Order received" only when the hub's view has the round (S-3), or why it did not go. */
export function Outcome({ t, view }: { t: T; view: View }) {
  const known = useRef(new Set(view.rounds.map((r) => r.order_id)));
  const [received, setReceived] = useState<View['rounds'][number] | null>(null);
  useEffect(() => {
    const fresh = view.rounds.filter((r) => r.source === 'qr' && !known.current.has(r.order_id));
    for (const r of view.rounds) known.current.add(r.order_id);
    if (fresh.length > 0) setReceived(fresh.at(-1)!);
  }, [view.rounds]);
  useEffect(() => {
    if (received === null) return;
    const wait = setTimeout(() => setReceived(null), 8000);
    return () => clearTimeout(wait);
  }, [received]);
  const back = useTakenBack(view);
  if (view.notice !== null) {
    // what stopped it is over (the table is allowed again): the lines are in the cart, and Send works
    const reason = view.shown === 'open' && OVER.has(view.notice.reason) ? 'restart' : view.notice.reason;
    return (
      <p className="gq__note" role="alert">
        {view.notice.items.length > 0 ? t('not_sent_items', { name: view.notice.items.join(', ') }) : t(`not_sent_${reason}`)}
      </p>
    );
  }
  if (received === null && back) return <div className="gq__over"><p className="gq__note" role="status">{t('taken_back')}</p></div>;
  return received === null ? null : <div className="gq__over"><p className="gq__note gq__note--good" role="status">{received.by === null ? t('received') : [t('received'), t('sent_by', { name: received.by })].join(t('comma'))}</p></div>;
}

/** §3.6: what the table has ordered and how far it is, no amounts (PR-3). A dish taken off stays, struck through (R11-8). */
export function Rounds({ t, view }: { t: T; view: View }) {
  if (view.rounds.length === 0) return null;
  return (
    <section>
      <h2>{t('ordered')}</h2>
      {view.rounds.map((r) => (
        <div key={r.order_id} className="gq__round">
          <p className="gq__soft">
            <bdi dir="ltr">{clockTime(r.placed_at)}</bdi> · {r.by === null ? t('by_staff') : <bdi>{r.by}</bdi>}
          </p>
          {r.promise_ms !== null && <ReadyAt t={t} at={r.promise_ms} />}
          <ul>
            {r.lines.map((l, i) => {
              const what = <><Amount l={l} /> <bdi>{l.name}</bdi>{l.again === true && <> <span className="gq__soft">({t('again')})</span></>}</>;
              return (
                <li key={i}>
                  {l.status === 'removed' ? <s>{what}</s> : <span>{what}</span>}
                  {l.status !== null && <span className={`gq__status gq__status--${l.status}`}>{t(`status_${l.status}`)}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** R5-3: "About 8:27 PM"; once that is over, "A little longer" and no old time. */
function ReadyAt({ t, at }: { t: T; at: number }) {
  const [, look] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => look((n) => n + 1), 15_000);
    return () => clearInterval(tick);
  }, []);
  return <p>{at > hubNow() ? t('about', { time: `\u2066${clockTime(at)}\u2069` }) : t('little_longer')}</p>;
}
