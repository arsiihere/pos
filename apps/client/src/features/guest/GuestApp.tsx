import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GuestError, guestApi, wordOf, type Availability, type CartOp, type Ended, type JoinInput, type Menu, type Quote, type View, type ViewLine, type Why } from './api';
import { Going, money, Outcome, SendPart, type Serve } from './Order';
import { colourOf, MenuList, photoUrl, perKilo } from './Menu';
import { Calls, OldBills, OurTable } from './OurTable';
import { store } from './store';
import { openStream, useBack } from './stream';
import { hasKey, numbersAsWritten, translator, type Key, type Lang, type T } from './text';

const NONE: string[] = [];
const NO_MINUTES = {};

// 02q §8.1, plan tasks 17 and 19: scan, name, "Are you together?", one live cart, reconnect; Send is in Order.tsx. Plain
// on purpose: photos, options, the templates and the status are plan tasks 18 and 20.

const HERE_MS = 60_000;

type Screen =
  | { at: 'loading' }
  | { at: 'scan'; why: Key }
  | { at: 'failed'; key: Key; retry: () => void }
  | { at: 'hello'; code: string }
  | { at: 'ask'; input: Asking; visit_id: string; name: string; items: number }
  | { at: 'table'; token: string };

type Asking = Omit<JoinInput, 'new_token'>;

/** V-4 – V-8a: a visit that others ended says so; one that ended with the meal (or the day) says thank you */
const ENDED: Record<string, Key> = { timeout: 'ended_timeout', day_closed: 'ended_day_closed', merged: 'ended_merged', not_together: 'ended_not_together', others_seated: 'ended_not_together', table_taken: 'ended_not_together', new_party: 'ended_not_together' };
// who has paid is thanked, whoever came after them
const endedWord = (e: Ended): Key => (e.notice != null ? (e.notice.reason === 'bill_paid' ? 'not_sent_bill_paid' : 'ended_not_sent') : e.bill_until === null || e.reason === 'merged' ? ENDED[e.reason ?? ''] : undefined) ?? 'ended';
/** V-3: the code is used once; a reload or "back" must never join again */
const codeOf = (path: string): string | null => /^\/q\/([^/]+)$/.exec(path)?.[1] ?? null;

/** B-13: what the hub wrote into the page it served for this card; undefined = nothing, ask */
const said = (name: 'qr-table' | 'qr-photo' | 'qr-template' | 'qr-off'): string | undefined => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;

export function GuestApp() {
  const [lang, setLang] = useState<Lang>(store.lang);
  const t = useMemo(() => translator(lang), [lang]);
  const [screen, setScreen] = useState<Screen>({ at: 'loading' });
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
  }, [lang]);

  const over = useCallback((why: Key) => {
    setView(null);
    setScreen({ at: 'scan', why });
  }, []);

  const join = useCallback(async (input: Asking) => {
    setBusy(true);
    const before = store.token();
    try {
      const r = await guestApi.join({ ...input, new_token: store.nextToken() });
      if (r.ask !== undefined) {
        setScreen({ at: 'ask', input, ...r.ask });
        return;
      }
      store.joined(r.token);
      if (before !== null && before !== r.token) void keepBill(before);
      window.history.replaceState(null, '', '/q');
      setView(r.view);
      setScreen({ at: 'table', token: r.token });
    } catch (err) {
      const key = wordOf(err);
      if (key === 'QR_CODE_INVALID') window.history.replaceState(null, '', '/q');
      setScreen(key === 'QR_CODE_INVALID' || key === 'off_now' ? { at: 'scan', why: key } : { at: 'failed', key, retry: () => void join(input) });
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(async () => {
    setScreen({ at: 'loading' });
    const code = codeOf(window.location.pathname);
    const token = store.token();
    if (code !== null) {
      // a phone the restaurant's page knows is not asked its name again
      if (said('qr-table') === '') {
        window.history.replaceState(null, '', '/q');
        return over('QR_CODE_INVALID');
      }
      // QA P5-18: ordering is off: nobody new can join, so nobody is invited (§6.1)
      if (token === null && said('qr-off') !== undefined) setScreen({ at: 'scan', why: 'off_now' });
      else if (token === null) setScreen({ at: 'hello', code });
      else await join({ code, token, ...(store.name() === '' ? {} : { name: store.name() }) });
      return;
    }
    if (token === null) return over('scan');
    try {
      const r = await guestApi.me(token);
      if ('ended' in r) {
        if (r.bill_until !== null) store.keepBill({ token });
        return over(endedWord(r));
      }
      setView(r.view);
      setScreen({ at: 'table', token });
    } catch (err) {
      if (err instanceof GuestError && err.code === 'GUEST_TOKEN_INVALID') {
        store.dead(token);
        return over('scan');
      }
      setScreen({ at: 'failed', key: wordOf(err), retry: () => void start() });
    }
  }, [join, over]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  const language = (
    <button
      type="button"
      lang={lang === 'en' ? 'ur' : 'en'}
      onClick={() => {
        const next = lang === 'en' ? 'ur' : 'en';
        store.setLang(next);
        setLang(next);
      }}
    >
      {t('other_language')}
    </button>
  );
  const page = (title: string, body: React.ReactNode) => (
    <div className={said('qr-template') === 'plain' ? 'gq gq--plain' : 'gq'} dir={lang === 'ur' ? 'rtl' : 'ltr'} lang={lang}>
      <header className="gq__top">
        <h1>{title}</h1>
        {language}
      </header>
      {(view === null || view.settings.show_bill) && <OldBills t={t} current={screen.at === 'table' ? screen.token : null} />}
      {body}
    </div>
  );

  switch (screen.at) {
    case 'loading':
      return page('', <main className="gq__main gq__main--center" role="status">{t('loading')}</main>);
    case 'scan':
      return page('', <main className="gq__main gq__main--center"><p role="status">{t(screen.why)}</p></main>);
    case 'failed':
      return page(
        '',
        <main className="gq__main gq__main--center">
          <p role="alert">{t(screen.key)}</p>
          <button type="button" className="gq__go" disabled={busy} onClick={screen.retry}>{t('try_again')}</button>
        </main>,
      );
    case 'hello':
      return page(
        '',
        <Hello
          t={t}
          busy={busy}
          onOpen={(name, party_size) => {
            store.setName(name);
            void join({ code: screen.code, ...(name === '' ? {} : { name }), ...(party_size === null ? {} : { party_size }) });
          }}
        />,
      );
    case 'ask':
      return page(
        '',
        <main className="gq__main gq__main--center">
          <h2>{screen.items === 0 ? t('together_none', { name: screen.name }) : t('together', { name: screen.name, n: screen.items === 1 ? t('items_one') : t('items', { n: screen.items }) })}</h2>
          <div className="gq__pair">
            <button type="button" className="gq__go" disabled={busy} onClick={() => void join({ ...screen.input, together: true, asked: screen.visit_id })}>{t('yes_together')}</button>
            <button type="button" disabled={busy} onClick={() => void join({ ...screen.input, together: false, asked: screen.visit_id })}>{t('no_together')}</button>
          </div>
        </main>,
      );
    case 'table':
      return view === null ? null : page(t('table', { name: view.tables.join(' + ') }), <Table key={screen.token} t={t} lang={lang} token={screen.token} view={view} setView={setView} over={over} />);
  }
}

/** K-4: the phone has moved on; the bill of a paid visit stays readable */
async function keepBill(token: string): Promise<void> {
  try {
    const r = await guestApi.me(token);
    if ('ended' in r ? r.bill_until !== null : r.view.shown === 'paid') store.keepBill({ token });
  } catch {
    // no bill to keep, or no connection: nothing the guest asked for
  }
}

function Hello({ t, busy, onOpen }: { t: T; busy: boolean; onOpen: (name: string, party_size: number | null) => void }) {
  const [name, setName] = useState(store.name);
  const [size, setSize] = useState<number | null>(null);
  const [many, setMany] = useState(false);
  const table = said('qr-table') ?? '';
  const photo = said('qr-photo') ?? '';
  return (
    <form
      className="gq__hello"
      onSubmit={(e) => {
        e.preventDefault();
        onOpen(name.trim(), size);
      }}
    >
      <div className={photo === '' ? 'gq__welcome' : 'gq__welcome gq__welcome--photo'}>
        {photo !== '' && <img src={photoUrl(photo)} alt="" />}
        {table !== '' && <p className="gq__where">{t('table', { name: table })}</p>}
        <h2>{t('hello')}</h2>
        <p>{t('hello_sub')}</p>
      </div>
      <div className="gq__main">
        <label className="gq__field">
          {t('your_name')}
          <input value={name} maxLength={20} autoComplete="given-name" enterKeyHint="go" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="gq__field" role="group" aria-label={t('how_many')}>
          {t('how_many')}
          <div className="gq__sizes">
            {(many ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15] : [1, 2, 3, 4, 5]).map((n) => (
              <button key={n} type="button" aria-pressed={size === n} onClick={() => setSize(size === n ? null : n)}>{n}</button>
            ))}
            {!many && <button type="button" onClick={() => setMany(true)}><bdi dir="ltr">6+</bdi></button>}
          </div>
        </div>
        <p className="gq__soft">{t('skip_both')}</p>
      </div>
      <button type="submit" className="gq__go gq__go--foot" disabled={busy}>{t('open_menu')}</button>
    </form>
  );
}

interface TableProps {
  t: T;
  lang: Lang;
  token: string;
  view: View;
  setView: (f: (v: View | null) => View | null) => void;
  over: (why: Key) => void;
}
function Table({ t, lang, token, view, setView, over }: TableProps) {
  const [start, setStart] = useState<string | null>(null);
  const [tab, setTab] = useState<'menu' | 'cart' | 'ours'>('menu');
  const [live, setLive] = useState(true);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [problem, setProblem] = useState<Key | null>(null);
  useBack(live, problem === 'offline', () => setProblem(null));
  const [waiting, setWaiting] = useState(0);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [serve, setServe] = useState<{ order: number; as: Serve } | null>(null);

  useEffect(
    () =>
      openStream(token, {
        view: (v) => setView(() => v),
        availability: setAvailability,
        live: setLive,
        ended: (e) => {
          if (e.bill_until !== null) store.keepBill({ token });
          over(endedWord(e));
        },
        over: (err) => {
          if (err.reason !== 'ended') {
            store.dead(token);
            return over('scan');
          }
          // the visit ended while this phone slept: the hub knows why
          guestApi.me(token).then(
            (r) => {
              if ('ended' in r && r.bill_until !== null) store.keepBill({ token });
              over('ended' in r ? endedWord(r) : 'scan');
            },
            () => over('ended'),
          );
        },
      }),
    [token, setView, over],
  );

  // the menu again when the hub says it is another one, and after a lost line
  const etag = availability?.menu;
  useEffect(() => {
    if (etag === undefined) return;
    let gone = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      guestApi.menu(token).then(
        (m) => {
          if (!gone) setMenu(m);
        },
        () => {
          if (!gone) retry = setTimeout(load, 3000);
        },
      );
    void load();
    return () => {
      gone = true;
      clearTimeout(retry);
    };
  }, [token, etag]);

  // V-9b: "somebody is looking at this", at most once a minute
  const told = useRef(0);
  const here = useCallback(
    (now: boolean) => {
      if (!now && Date.now() - told.current < HERE_MS) return;
      told.current = Date.now();
      guestApi.here(token).catch(() => undefined); // the next touch says it again
    },
    [token],
  );
  useEffect(() => {
    const touch = () => here(false);
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('scroll', touch, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('scroll', touch);
    };
  }, [here]);

  const tap = async (op: CartOp): Promise<boolean> => {
    setWaiting((n) => n + 1);
    try {
      const cart = await guestApi.cart(token, op);
      setProblem(null);
      // a view that came by the stream meanwhile may be newer than this answer
      setView((v) => (v === null || cart.version < v.version ? v : { ...v, version: cart.version, cart: { lines: cart.lines } }));
      return true;
    } catch (err) {
      // the other phone removed that line a moment ago: its view is on the way
      if (!(err instanceof GuestError) || err.code !== 'QR_LINE_GONE') setProblem(wordOf(err));
      return false;
    } finally {
      setWaiting((n) => n - 1);
    }
  };

  const canChoose = live && ['open', 'being_cleaned', 'ask_staff', 'removed'].includes(view.shown);
  // §3.2: paid, paused or switched off: no cart at all, the menu is only to look at
  const noCart = view.shown === 'paid' || view.shown === 'paused';
  const tables = view.tables.join(' + ');
  useEffect(() => store.setTable(token, tables), [token, tables]);
  const at = noCart && tab === 'cart' ? 'menu' : tab;
  // QA P7-8: the three pages share the window's scroll: the menu keeps its place, the other two open at their top
  const page = useRef({ at, menu: 0 });
  useEffect(() => {
    const keep = () => {
      if (page.current.at === 'menu') page.current.menu = window.scrollY;
    };
    window.addEventListener('scroll', keep, { passive: true });
    return () => window.removeEventListener('scroll', keep);
  }, []);
  useLayoutEffect(() => {
    if (page.current.at === at) return;
    page.current.at = at;
    window.scrollTo(0, at === 'menu' ? page.current.menu : 0);
  }, [at]);
  // S-2 (QA P3-13): the choice stays until the order has gone; the next one starts anew
  const order = view.rounds.filter((r) => r.source === 'qr').length;
  // QA P5-9: it went: whoever stands on the empty "Our order" sees the food instead
  const gone = useRef(order);
  const nothing = view.cart.lines.length === 0;
  useEffect(() => {
    if (order > gone.current && nothing) setTab((x) => (x === 'cart' ? 'ours' : x));
    gone.current = order;
  }, [order, nothing]);
  // QA, Phase 6: Paid takes away what nobody has sent yet: the page says so
  const paid = view.shown === 'paid';
  const [unsent, setUnsent] = useState(!paid && !nothing);
  if (!paid && unsent === nothing) setUnsent(!nothing);
  const shownKey = `shown_${view.shown}`;
  const count = view.cart.lines.reduce((sum, l) => sum + (l.quantity ?? 1), 0);
  const why = new Map(availability?.unavailable.map((u) => [u.item_id, u.why]));

  const table = (
    <>
      {hasKey(shownKey) && <p className="gq__note">{t(shownKey)}{paid && unsent && ` ${t('unsent')}`}</p>}
      {availability?.day_open === false && <p className="gq__note">{t('closed')}</p>}
      {view.still_choosing && (
        <div className="gq__note" role="alert">
          {t('still_choosing')} <button type="button" onClick={() => here(true)}>{t('yes_choosing')}</button>
        </div>
      )}
      {problem !== null && <p className="gq__note" role="alert">{t(problem)}</p>}
      <main className="gq__main" aria-busy={waiting > 0}>
        {at === 'ours' ? (
          menu === null ? <p role="status">{t('loading')}</p> : <OurTable t={t} lang={lang} token={token} view={view} menu={menu} live={live} more={{ why, can: canChoose, tap, open: (id) => {
            setStart(id);
            setTab('menu');
          } }} />
        ) : at === 'menu' ? (
          menu === null ? <p role="status">{t('loading')}</p> : (
            <>
              <Calls t={t} lang={lang} token={token} view={view} menu={menu} live={live} compact />
              <MenuList t={t} lang={lang} token={token} view={view} menu={menu} minutes={availability?.minutes ?? NO_MINUTES} special={availability?.special ?? NONE} mostOrdered={availability?.most_ordered ?? null} start={start} why={why} can={canChoose} look={noCart} problem={problem} tap={tap} />
            </>
          )
        ) : view.pending === null && (
          <>
            <Cart t={t} lang={lang} view={view} menu={menu} quote={quote} can={canChoose} busy={waiting > 0} tap={tap} />
            {menu !== null && <SendPart chosen={serve?.order === order ? serve.as : null} setServe={(as) => setServe({ order, as })} onQuote={setQuote} t={t} token={token} view={view} menu={menu} live={live && waiting === 0} day_open={availability?.day_open !== false} stock={JSON.stringify([availability?.menu, availability?.unavailable])} />}
          </>
        )}
      </main>
      <nav className="gq__tabs">
        <button type="button" aria-pressed={at === 'menu'} onClick={() => {
          setStart(null);
          setTab('menu');
        }}>{t('menu')}</button>
        {!noCart && (
          <button type="button" aria-pressed={tab === 'cart'} onClick={() => setTab('cart')}>
            {t('cart')} ({count})
          </button>
        )}
        <button type="button" aria-pressed={at === 'ours'} onClick={() => setTab('ours')}>{t('our_table')}</button>
      </nav>
    </>
  );
  return (
    <>
      {!live && <p className="gq__note gq__lost" role="status">{t('reconnecting')}</p>}
      <Outcome t={t} view={view} />
      {/* QA P5-33: the seconds lie over the page: whoever is choosing finds the dish, the choices and the note as they were */}
      <div className="gq__table" inert={view.pending !== null}>{table}</div>
      {view.pending !== null && <Going key={view.pending.send_id} t={t} token={token} view={view} menu={menu} pending={view.pending} />}
    </>
  );
}

const whyKey = (why: Why): Key => `why_${why}`;

const WEIGHTS = [500, 1000, 2000];

const STILL_MS = 1500;
/** A dish that goes keeps its place for a moment: the list never moves up under a finger that is on its way (QA, Phase 2). */
function useStill(lines: readonly ViewLine[]): { rows: Array<{ line: ViewLine; over: boolean }>; /** a finger is still at work there: it stays a little longer (QA P5-35) */ stay: () => void } {
  const [taps, setTaps] = useState(0);
  const [rows, setRows] = useState(() => lines.map((line) => ({ line, over: false })));
  const [from, setFrom] = useState(lines);
  if (from !== lines) {
    setFrom(lines);
    const now = new Map(lines.map((l) => [l.line_id, l]));
    const kept = rows.map((r) => ({ line: now.get(r.line.line_id) ?? r.line, over: !now.has(r.line.line_id) }));
    const known = new Set(rows.map((r) => r.line.line_id));
    setRows([...kept, ...lines.filter((l) => !known.has(l.line_id)).map((line) => ({ line, over: false }))]);
  }
  const going = rows.filter((r) => r.over).map((r) => r.line.line_id).join();
  useEffect(() => {
    if (going === '') return;
    const wait = setTimeout(() => setRows((all) => all.filter((r) => !r.over)), STILL_MS);
    return () => clearTimeout(wait);
  }, [going, taps]);
  return { rows, stay: () => setTaps((n) => n + 1) };
}

/** QA P6-5: a long name is cut at its end, in both languages; the word beside it stays */
function By({ t, what, name }: { t: T; what: 'added_by' | 'changed_by'; name: string }) {
  const [before, after] = t(what, { name: '\n' }).split(/\u2068\n\u2069/);
  return <>{before}<bdi>{name}</bdi>{after}</>;
}

function Cart({ t, lang, view, menu, quote, can, busy, tap }: { t: T; lang: Lang; view: View; menu: Menu | null; quote: Quote | null; can: boolean; busy: boolean; tap: (op: CartOp) => Promise<boolean> }) {
  const cards = useMemo(() => (menu === null ? null : colourOf(menu)), [menu]);
  const { rows, stay } = useStill(view.cart.lines);
  const short = new Map(quote?.lines.flatMap((l) => (l.blocked !== null && l.left !== null && l.left > 0 ? [[l.line_id, l.left] as const] : [])));
  const line = (l: ViewLine, over: boolean) => {
    const kilo = l.wanted_g === null || menu === null ? null : perKilo(t, menu, l.item_id, l.options);
    const card = cards?.get(l.item_id ?? l.deal_id ?? '');
    const words = menu?.settings.note_chips.filter((c) => l.chips.includes(c.chip_id)).map((c) => (lang === 'ur' ? c.ur : c.en)) ?? [];
    const notes = [...words, ...(l.note === null ? [] : [l.note])].join(t('comma'));
    return (
    <li key={l.line_id} className={`gq__line gq-c${card?.colour ?? 7}${l.blocked === null && !over ? '' : ' gq__card--off'}`} onPointerDown={over ? stay : undefined}>
      {card?.photo != null && <img src={photoUrl(card.photo)} alt="" loading="lazy" />}
      <div>
        <h3><bdi>{l.name}</bdi></h3>
        {l.options.length > 0 && <p><bdi>{l.options.join(', ')}</bdi></p>}
        {notes !== '' && <p><i><bdi>{numbersAsWritten(notes)}</bdi></i></p>}
        <p className="gq__by">
          <span><By t={t} what="added_by" name={l.added_by} />{l.last_change !== null && l.last_change.by !== l.added_by && '\u00a0·\u00a0'}</span>
          {l.last_change !== null && l.last_change.by !== l.added_by && <span className="gq__last"><By t={t} what="changed_by" name={l.last_change.by} /></span>}
        </p>
        {l.price_minor !== null && menu !== null && <p>{money(l.price_minor, menu.prices.exponent)}</p>}
        {kilo !== null && <p>{kilo}</p>}
        {l.blocked !== null ? <p><b>{t(whyKey(l.blocked))}</b></p> : short.has(l.line_id) && <p role="status"><b>{t('only_left', { n: short.get(l.line_id)! })}</b></p>}
      </div>
      {over && <b className="gq__gone" role="status">{t('taken_off')}</b>}
      <div className="gq__count">
        <button
          type="button"
          aria-label={t('less', { name: l.name })}
          disabled={over || !can || (busy && l.quantity === null)}
          onClick={() => {
            const at = WEIGHTS.indexOf(l.wanted_g ?? 0);
            if (l.quantity !== null) void tap({ kind: 'step', line_id: l.line_id, by: -1 });
            else void tap(at > 0 && l.blocked !== 'gone' ? { kind: 'set_weight', line_id: l.line_id, wanted_g: WEIGHTS[at - 1]! } : { kind: 'remove', line_id: l.line_id });
          }}
        >
          −
        </button>
        <output>{l.quantity ?? <bdi>{(l.wanted_g ?? 0) / 1000} kg</bdi>}</output>
        <button
          type="button"
          aria-label={t('more', { name: l.name })}
          disabled={over || !can || (busy && l.quantity === null) || l.blocked !== null || l.wanted_g === WEIGHTS.at(-1)}
          onClick={() => {
            if (l.quantity !== null) void tap({ kind: 'step', line_id: l.line_id, by: 1 });
            else void tap({ kind: 'set_weight', line_id: l.line_id, wanted_g: WEIGHTS[WEIGHTS.indexOf(l.wanted_g ?? 0) + 1]! });
          }}
        >
          +
        </button>
      </div>
    </li>
    );
  };
  return (
    <>
      <section className="gq__who">
        <h2>{t('at_table')}</h2>
        <ul>
          {view.members.map((m) => (
            <li key={m.member_id} className={m.here ? '' : 'gq__soft'}>{m.member_id === view.me.member_id ? t('you', { name: m.name }) : <bdi>{m.name}</bdi>}</li>
          ))}
        </ul>
      </section>
      {rows.length === 0 ? <p>{t('empty')}</p> : <ul className="gq__lines">{rows.map((r) => line(r.line, r.over))}</ul>}
    </>
  );
}
