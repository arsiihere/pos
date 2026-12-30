import { useCallback, useEffect, useRef, useState } from 'react';
import { GuestError, guestApi, hubNow, wordOf, type Bill, type Bills, type BillSum, type CartOp, type Menu, type View, type Why } from './api';
import { clockTime, money, Rounds, Sheet, sign } from './Order';
import { Film, videoOf } from './Film';
import { asIs, photoUrl } from './Menu';
import { store, type OldBill } from './store';
import { useBack } from './stream';
import type { Key, Lang, T } from './text';

// 02q §3.7 M-4, §3.11, §8.1: what the table has ordered, calling somebody, the bill. No amount stands here but in the
// bill itself (PR-3), and every figure in it is the hub's.

const BILL_AGAIN_MS = 500;
/** a time inside a sentence keeps its own direction */
const at = (ms: number): string => `\u2066${clockTime(ms)}\u2069`;
const own = (text: string): string => `\u2068${text}\u2069`;

export function OurTable({ t, lang, token, view, menu, live, more }: { t: T; lang: Lang; token: string; view: View; menu: Menu; live: boolean; more: More }) {
  const [bill, setBill] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Key | null>(null);
  useBack(live, problem === 'offline', () => setProblem(null));
  const run = async (go: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await go();
    } catch (err) {
      setProblem(wordOf(err));
    } finally {
      setBusy(false);
    }
  };
  const ordered = view.rounds.some((r) => r.lines.some((l) => l.status !== 'removed'));
  const paid = view.shown === 'paid';
  const ask = (mode_id: string) => run(() => guestApi.askBill(token, mode_id));
  const rounds = (
    <>
      <Rounds t={t} view={view} />
      <Calls t={t} lang={lang} token={token} view={view} menu={menu} live={live} />
    </>
  );
  return (
    <>
      <Head t={t} view={view} menu={menu} />
      {view.after_meal !== null && <After t={t} view={view} menu={menu} {...more} />}
      {view.after_meal === null && rounds}
      {(paid ? view.settings.show_bill : ordered) && (
        <section>
          <h2>{t('bill')}</h2>
          {view.settings.show_bill ? (
            <button type="button" className={view.after_meal === null || paid ? 'gq__wide' : 'gq__wide gq__go'} disabled={!live} onClick={() => setBill(true)}>{t(paid ? 'see_paid' : view.after_meal === null ? 'see_bill' : 'ask_bill')}</button>
          ) : (
            <Modes t={t} view={view} modes={menu.payment_modes.map((m) => ({ ...m, amount: null }))} busy={!live || busy} ask={ask} />
          )}
          {/* under the buttons: it comes by itself when another phone asks, and must not move them */}
          <Asked t={t} view={view} menu={menu} />
        </section>
      )}
      {view.after_meal !== null && rounds}
      {!bill && problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
      {bill && view.settings.show_bill && (
        <Sheet label={t('bill')} onClose={() => setBill(false)}>
          <BillPages t={t} token={token} live={live} version={view.version} chosen={view.bill_asked?.mode_id ?? null}>
            {(open, prices) =>
              open === null || paid ? null : (
                <>
                  {/* paid in full and opened again: nothing to ask for */}
                  {open.sums.some((s) => s.left_minor > 0 || s.paid_minor === 0) && <Modes t={t} view={view} busy={!live || busy} ask={ask} modes={open.sums.map((s) => ({ mode_id: s.mode_id!, name: s.name!, amount: `${sign(prices.currency)} ${money(s.left_minor, prices.exponent)}` }))} />}
                  <AskedPlace t={t} view={view} menu={menu} />
                  <p className="gq__soft">{t('more_later')}</p>
                </>
              )
            }
          </BillPages>
          {problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
          <button type="button" onClick={() => setBill(false)}>{t('close')}</button>
        </Sheet>
      )}
    </>
  );
}

interface More {
  why: ReadonlyMap<string, Why>;
  can: boolean;
  tap: (op: CartOp) => Promise<boolean>;
  /** something must be chosen first: its page on the menu */
  open: (item_id: string) => void;
}

/** PR-6: what they had, again, as many as they sent last; and the owner's one dish. With its price, into the cart. */
function After({ t, view, menu, why, can, tap, open }: More & { t: T; view: View; menu: Menu }) {
  const had = new Map<string, number>();
  for (const r of [...view.rounds].reverse()) {
    const sent = new Map<string, number>();
    for (const l of r.lines) if (l.item_id !== null && l.status !== 'removed') sent.set(l.item_id, (sent.get(l.item_id) ?? 0) + l.quantity);
    for (const [id, n] of sent) if (!had.has(id)) had.set(id, n);
  }
  const dish = (id: string) => menu.items.find((i) => i.item_id === id);
  const again = [...had].flatMap(([id, quantity]) => {
    const item = dish(id);
    return item !== undefined && !item.weighed && menu.settings.repeat_category_ids.includes(item.category_id) ? [{ item, quantity }] : [];
  });
  const last = menu.settings.after_meal_item_id === null ? undefined : dish(menu.settings.after_meal_item_id);
  // QA P7-10: chosen once for these rounds. A dish that goes into the order, or is sold out, keeps its row: else the next
  // one comes under the finger
  const [chosen, setChosen] = useState<{ rounds: number; ids: string[] } | null>(null);
  if (chosen === null || chosen.rounds !== view.rounds.length) {
    const two = again.filter((a) => !why.has(a.item.item_id)).slice(0, 2).map((a) => a.item.item_id);
    setChosen({ rounds: view.rounds.length, ids: last === undefined || why.has(last.item_id) || two.includes(last.item_id) ? two : [...two, last.item_id] });
  }
  const going = useRef(false); // a double tap adds it once
  const offers = (chosen?.ids ?? []).flatMap((id) => again.find((a) => a.item.item_id === id) ?? (last?.item_id === id ? { item: last, quantity: 1 } : []));
  if (view.shown === 'paid' || view.shown === 'paused' || offers.length === 0) return null;
  return (
    <section>
      <h2>{t('more_of_it')}</h2>
      <div className="gq__modes gq__again">
        {offers.map(({ item, quantity }) => {
          const units = view.cart.lines.reduce((n, l) => (l.item_id === item.item_id ? n + (l.quantity ?? 1) : n), 0);
          const off = why.get(item.item_id);
          return (
            <button
              key={item.item_id}
              type="button"
              disabled={!can || units > 0 || off !== undefined}
              onClick={() => {
                const op = item.weighed ? null : asIs(menu, item);
                if (op === null) return open(item.item_id);
                if (going.current) return;
                going.current = true;
                void tap({ ...op, quantity }).finally(() => (going.current = false));
              }}
            >
              <bdi>{quantity > 1 && `${quantity} × `}{item.name}{item.size === null ? '' : ` ${item.size}`}</bdi>
              {/* the widest it can say keeps the row as high as it is */}
              <b data-wide={t('have', { n: quantity })}>{units > 0 ? t('have', { n: units }) : off !== undefined ? t(`why_${off}`) : <bdi dir="ltr">+{money(item.price_minor * quantity, menu.prices.exponent)}</bdi>}</b>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Design A: how long still, over the picture of what is coming. The time only where the owner shows it (R5-3). */
function Head({ t, view, menu }: { t: T; view: View; menu: Menu }) {
  const [, look] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => look((n) => n + 1), 15_000);
    return () => clearInterval(tick);
  }, []);
  if (view.rounds.length === 0) return null;
  const ends = view.rounds.flatMap((r) => (r.promise_ms === null ? [] : [r.promise_ms]));
  const last = ends.length === 0 ? null : Math.max(...ends);
  const now = hubNow(); // QA P5-13: never the phone's own clock
  const names = new Set(view.rounds.at(-1)!.lines.map((l) => l.name));
  const photo = [...menu.items, ...menu.deals].find((i) => i.photo !== null && names.has(i.name))?.photo ?? null;
  // P-4: something to look at while it cooks: of what is awaited, the longest-cooking dish that has one
  const video = videoOf(menu, view.rounds.flatMap((r) => r.lines.flatMap((l) => (l.item_id !== null && (l.status === null || !['served', 'counter', 'removed'].includes(l.status)) ? [l.item_id] : []))));
  return (
    <div className={photo === null ? 'gq__welcome gq__welcome--low' : 'gq__welcome gq__welcome--low gq__welcome--photo'}>
      {photo !== null && <img src={photoUrl(photo)} alt="" />}
      <h2>{last !== null && last > now ? t('to_go', { n: Math.ceil((last - now) / 60_000) }) : t(view.after_meal === 'served' ? 'all_served' : view.after_meal === 'over' ? 'enjoy' : 'your_food')}</h2>
      {view.after_meal === null && video !== null && <Film key={video.sha256} t={t} video={video} photo={photo} />}
    </div>
  );
}

/** B-1. `compact` = the words over the menu (design A). */
export function Calls({ t, lang, token, view, menu, live, compact }: { t: T; lang: Lang; token: string; view: View; menu: Menu; live: boolean; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Key | null>(null);
  useBack(live, problem === 'offline', () => setProblem(null));
  const calls = menu.settings.shortcuts.filter((s) => s.kind === 'call');
  // QA P6-16: the answer to a tap stands where the finger is: the row over the menu slides to it
  const tapped = useRef<HTMLElement | null>(null);
  const answers = JSON.stringify(view.calls);
  useEffect(() => {
    const row = tapped.current;
    const box = row?.parentElement;
    if (row == null || box == null) return;
    const [r, b] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
    box.scrollLeft += r.right > b.right ? r.right - b.right : r.left < b.left ? r.left - b.left : 0;
  }, [answers]);
  if (calls.length === 0) return null;
  const ring = (shortcut_id: string) => {
    setBusy(true);
    setProblem(null);
    guestApi.call(token, shortcut_id).then(
      () => setBusy(false),
      (err: unknown) => {
        setBusy(false);
        setProblem(wordOf(err));
      },
    );
  };
  return (
    <section className={compact === true ? 'gq__calls gq__calls--top' : 'gq__calls'} aria-label={t('call_somebody')}>
      {compact !== true && <h2>{t('call_somebody')}</h2>}
      <ul>
        {calls.map((s) => {
          const c = view.calls.find((x) => x.shortcut_id === s.shortcut_id);
          return (
            <li key={s.shortcut_id} className="gq__row">
              <button type="button" disabled={!live || busy} onClick={(e) => { tapped.current = e.currentTarget.parentElement; ring(s.shortcut_id); }}>
                <bdi>{lang === 'ur' ? s.name_ur : s.name_en}</bdi>
              </button>
              {c !== undefined && <span className="gq__soft" role="status">{c.done ? t('call_done') : t('called_at', { time: at(c.at) })}</span>}
            </li>
          );
        })}
      </ul>
      {problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
    </section>
  );
}

function Asked({ t, view, menu }: { t: T; view: View; menu: Menu }) {
  const a = view.bill_asked;
  if (a === null) return null;
  const mode = menu.payment_modes.find((m) => m.mode_id === a.mode_id)?.name;
  return <p role="status">{mode === undefined ? t('bill_asked', { time: at(a.at) }) : t('bill_asked_mode', { mode: own(mode), time: at(a.at) })}</p>;
}

/** The sheet stands on the bottom of the screen: a line that comes later would push its buttons up, so its place is kept. */
function AskedPlace(p: { t: T; view: View; menu: Menu }) {
  const longest = p.menu.payment_modes.reduce((a, m) => (m.name.length > a.length ? m.name : a), '');
  return (
    <div className="gq__asked">
      <p aria-hidden="true">{p.t('bill_asked_mode', { mode: own(longest), time: at(hubNow()) })}</p>
      <Asked {...p} />
    </div>
  );
}

/** B-3: one tap asks; another mode later is the one that counts. */
function Modes({ t, view, modes, busy, ask }: { t: T; view: View; modes: Array<{ mode_id: string; name: string; amount: string | null }>; busy: boolean; ask: (mode_id: string) => Promise<void> }) {
  return (
    <div role="group" aria-label={t('ask_bill')}>
      <h3>{t('ask_bill')}</h3>
      <p className="gq__soft">{t('how_pay')} {t('no_payment_here')}</p>
      <div className="gq__modes">
        {modes.map((m) => (
          <button key={m.mode_id} type="button" disabled={busy} aria-pressed={view.bill_asked?.mode_id === m.mode_id} onClick={() => void ask(m.mode_id)}>
            <bdi>{m.name}</bdi>
            {m.amount !== null && <b><bdi dir="ltr">{m.amount}</bdi></b>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The party's bills, read again when the table changed. `live` = the table's own line is there; an old bill has none. `gone` = the hub shows them no longer; `off` = the owner shows no bills now. */
function BillPages({ t, token, live, version, chosen, gone, off, children }: { t: T; token: string; live: boolean; version: number; chosen: string | null; gone?: () => void; off?: () => void; children?: (open: Bill | null, prices: Bills['prices']) => React.ReactNode }) {
  const [bills, setBills] = useState<Bills | null>(null);
  const [problem, setProblem] = useState<Key | null>(null);
  const [again, setAgain] = useState(0);
  const first = bills === null;
  useEffect(() => {
    let left = false;
    const wait = setTimeout(
      () =>
        guestApi.bill(token).then(
          (b) => {
            if (left) return;
            setBills(b);
            setProblem(null);
          },
          (err: unknown) => {
            if (left) return;
            if (gone !== undefined && err instanceof GuestError && (err.reason === 'ended' || err.code === 'GUEST_TOKEN_INVALID')) return gone();
            if (off !== undefined && err instanceof GuestError && err.reason === 'off') return off();
            setProblem(wordOf(err));
          },
        ),
      first ? 0 : BILL_AGAIN_MS,
    );
    return () => {
      left = true;
      clearTimeout(wait);
    };
    // `first`, `gone` and `off` only say how, not when
  }, [token, version, again]);
  if (bills === null) {
    return problem === null ? (
      <p role="status">{t('loading')}</p>
    ) : (
      <>
        <p className="gq__note" role="alert">{t(problem)}</p>
        <button type="button" onClick={() => setAgain((n) => n + 1)}>{t('try_again')}</button>
      </>
    );
  }
  return (
    <>
      {problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
      {bills.bills.length === 0 && <p>{t('no_bill')}</p>}
      {bills.bills.map((b, i) => <BillPage key={i} t={t} bill={b} prices={bills.prices} chosen={chosen} />)}
      {bills.bills.length > 0 && <Keep t={t} token={token} live={live} />}
      {children?.(bills.bills.find((b) => b.state === 'open') ?? null, bills.prices)}
    </>
  );
}

/** §3.12: fetched with the token and then handed to the phone as a file */
function Keep({ t, token, live }: { t: T; token: string; live: boolean }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Key | null>(null);
  useBack(live, problem === 'offline', () => setProblem(null)); // QA J-1
  const keep = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const url = URL.createObjectURL(await guestApi.billPdf(token));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bill.pdf';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setProblem(wordOf(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="gq__wide" disabled={busy} onClick={() => void keep()}>{t('keep_bill')}</button>
      {problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
    </>
  );
}

const ROW: Record<BillSum['rows'][number]['kind'], Key> = { items: 'row_items', discount: 'row_discount', service: 'row_service', tax: 'row_tax', rounding: 'row_rounding' };

function BillPage({ t, bill, prices, chosen }: { t: T; bill: Bill; prices: Bills['prices']; chosen: string | null }) {
  const show = (minor: number) => <bdi dir="ltr">{money(minor, prices.exponent)}</bdi>;
  const total = (minor: number) => <b><bdi dir="ltr">{sign(prices.currency)} {money(minor, prices.exponent)}</bdi></b>;
  // R9-2: a mode of its own only where the sums differ; the rows are those of the mode they asked for
  const totals = new Map<number, string[]>();
  for (const s of bill.sums) totals.set(s.total_minor, [...(totals.get(s.total_minor) ?? []), s.name ?? '']);
  const sum = bill.sums.find((s) => s.mode_id === chosen) ?? bill.sums[0];
  return (
    <article className="gq__bill">
      <h2>{t('bill')}</h2>
      {bill.state === 'paid' && <p>{t('bill_is_paid')}</p>}
      {bill.invoices.map((n) => <p key={n} className="gq__soft">{t('invoice', { n: own(n) })}</p>)}
      <ul>
        {bill.lines.map((l, i) => (
          <li key={i} className="gq__row">
            <div>
              <h3>
                {l.sale_unit === 'piece' ? <span>{l.units} ×</span> : l.quantity !== null && <bdi dir="ltr">{l.quantity / 1000} {l.sale_unit === 'g' ? 'kg' : 'l'}</bdi>} <bdi>{l.name}</bdi>
              </h3>
              {l.options.length > 0 && <p className="gq__soft"><bdi>{l.options.join(', ')}</bdi></p>}
              {l.returned_units > 0 && <p className="gq__soft">{t('bill_returned')}: <bdi dir="ltr">{l.returned_units}</bdi></p>}
            </div>
            <span>{l.again === true ? t('again_free') : l.amount_minor === null ? t('priced_later') : show(l.amount_minor)}</span>
          </li>
        ))}
      </ul>
      {sum !== undefined && (
        <div className="gq__totals">
          {sum.rows.length > 1 && sum.rows.map((r, i) => <p key={i} className="gq__soft"><span>{t(r.included ? 'row_tax_included' : ROW[r.kind], r.rate_bp === null ? {} : { rate: own(`${r.rate_bp / 100}%`) })}{r.kind === 'tax' && totals.size > 1 && sum.name !== null && <> (<bdi>{r.modes.join(', ')}</bdi>)</>}</span>{show(r.minor)}</p>)}
        </div>
      )}
      <div className="gq__totals gq__totals--big">
        {[...totals].map(([minor, names]) => <p key={minor}><span>{totals.size === 1 ? t('bill_total') : <bdi>{names.join(', ')}</bdi>}</span>{total(minor)}</p>)}
      </div>
      {sum !== undefined && bill.state === 'open' && sum.paid_minor > 0 && (
        <div className="gq__totals">
          <p><span>{t('bill_paid_part')}</span>{show(sum.paid_minor)}</p>
          <p><span>{t('bill_left')}</span>{total(sum.left_minor)}</p>
        </div>
      )}
      {sum !== undefined && sum.returned_minor > 0 && <div className="gq__totals"><p><span>{t('bill_returned')}</span>{show(sum.returned_minor)}</p></div>}
      {bill.by_name !== null && (
        <details className="gq__names">
          <summary>{t('by_name')}</summary>
          <div className="gq__totals">{bill.by_name.map((n, i) => <p key={i}><span>{n.name === null ? t('by_staff') : t('added_by', { name: n.name })}</span>{show(n.minor)}</p>)}</div>
          {sum?.rows.some((r) => !r.included && r.kind !== 'items' && r.kind !== 'rounding') === true && <p className="gq__soft">{t('by_name_dishes')}</p>}
        </details>
      )}
    </article>
  );
}

/** a party that still sits there has no last hour for its bill yet */
const LOOK_AGAIN_MS = 10 * 60_000;
const due = (b: OldBill) => (b.look_at ?? 0) <= hubNow();
/** V-3: the hub says until when a bill is shown, and that may run on; one it shows no longer leaves the page by itself. */
async function lookAtOld(): Promise<void> {
  for (const { token } of store.oldBills().filter(due))
    try {
      const me = await guestApi.me(token);
      if (!('ended' in me)) store.lookAgain(token, hubNow() + LOOK_AGAIN_MS);
      else if (me.bill_until !== null && me.bill_until > hubNow()) store.lookAgain(token, me.bill_until);
      else store.dropBill(token);
    } catch (err) {
      if (err instanceof GuestError && err.code === 'GUEST_TOKEN_INVALID') store.dropBill(token);
      // no answer: asked again in a minute
    }
}

/** K-4: the bills of paid visits, on every screen until the hub shows them no longer. */
export function OldBills({ t, current }: { t: T; current: string | null }) {
  const [old, setOld] = useState(store.oldBills);
  const [open, setOpen] = useState<OldBill | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const read = () => setOld(store.oldBills());
    read(); // one may have been kept before this effect
    const stop = store.watchBills(read);
    void lookAtOld();
    const again = setInterval(() => void lookAtOld(), 60_000);
    return () => {
      stop();
      clearInterval(again);
    };
  }, []);
  const gone = useCallback(() => {
    if (open !== null) store.dropBill(open.token);
    setOpen(null);
  }, [open]);
  const off = useCallback(() => setHidden(true), []);
  const others = old.filter((b) => b.token !== current && !due(b));
  if (hidden || others.length === 0) return null;
  return (
    <>
      <div className="gq__olds">{others.map((b) => <button key={b.token} type="button" className="gq__old" onClick={() => setOpen(b)}>{t('old_bill', { name: b.table })}</button>)}</div>
      {open !== null && (
        <Sheet label={t('old_bill', { name: open.table })} onClose={() => setOpen(null)}>
          <BillPages t={t} token={open.token} live={false} version={0} chosen={null} gone={gone} off={off} />
          <button type="button" onClick={() => setOpen(null)}>{t('close')}</button>
        </Sheet>
      )}
    </>
  );
}
