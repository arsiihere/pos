import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { askHow, backFrom, cashDue, isOut, locationOff, notCash, photoOf, queuedOf, screenOf, SETTINGS, signedIn, stopOf, stopsOf, toBring, unsentOf, withPort, type Open } from './model';
import { RiderRefused, type CameBackReason, type PhoneSetting, type RiderNative, type PhotoArgs, type RiderDue, type RiderNotice, type RiderState, type RiderStop, type TapCard, type Why } from './native';
import type { Word } from './strings';
import { Count, Day, LanguageContext, Mode, Money, Time, Tok, useWord, W } from './words';

// 12r §8.1: the rider's screens (docs/design/handoff/12r). They show `state()` and send taps, nothing else (RA-2): no hub
// call, no storage of an order. What a person has open is the only state here.

export interface RiderAppProps {
  native: RiderNative;
  now: () => number;
  /** "Set up this phone" was closed once. */
  firstRun: { done(): boolean; close(): void };
}

const HOME: Open = { at: 'home' };

/** ⚠️ 12r v0.12 RT-4, second round (QA R-63): what the phone's back button must know, and what he typed on a page he left. */
interface Held {
  /** taps that are being written now: back waits */
  saving: number;
  /** a question on top of a page: back closes it */
  close: (() => void) | null;
  typed: Map<string, string>;
}
const HeldContext = createContext<Held>({ saving: 0, close: null, typed: new Map() });

declare global {
  interface Window {
    /** MainActivity.kt asks it for the phone's back button; false = the first page: it leaves the app. */
    riderBack?: () => boolean;
  }
}

/** QA R-62: Android makes every letter bigger, not the page: a "0" of 100 px says by how much. */
const BIG_LETTERS = 140;
function useBigLetters(): [boolean, (el: HTMLElement | null) => void] {
  const [big, setBig] = useState(false);
  const seen = useRef<ResizeObserver | null>(null);
  const probe = useCallback((el: HTMLElement | null) => {
    seen.current?.disconnect();
    seen.current = null;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      el.parentElement?.style.setProperty('--letters', String(el.offsetHeight / 100)); // QA R-100: the amount to take keeps to the screen by it
      setBig(el.offsetHeight >= BIG_LETTERS);
    };
    seen.current = new ResizeObserver(read);
    seen.current.observe(el);
    read();
  }, []);
  return [big, probe];
}

/** 12r QA R-75: the second tap of a double tap lands on the page that has just opened: it takes no finger for this long. The phone's
 *  own back button is not held. */
const FRESH_MS = 400;
function useFresh(page: string | null) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (el === null) return;
    el.setAttribute('data-fresh', '');
    const timer = setTimeout(() => el.removeAttribute('data-fresh'), FRESH_MS);
    return () => clearTimeout(timer);
  }, [page]);
  return root;
}

/** What he typed stays when he goes a page back and comes again (RT-4). */
function useTyped(key: string, first: string): [string, (x: string) => void] {
  const { typed } = useContext(HeldContext);
  const [text, setText] = useState(() => typed.get(key) ?? first);
  return [text, (x) => (typed.set(key, x), setText(x))];
}

/** longer than between two rounds of the app (RiderLoop.kt: 10 s on Wi-Fi, 15 s elsewhere): each one ends with a `state` */
const QUIET_MS = 20_000;

export function RiderApp({ native, now, firstRun }: RiderAppProps) {
  const [got, setGot] = useState<{ state: RiderState; at: number } | null>(null);
  const [open, setOpen] = useState<Open>(HOME);
  const [firstDone, setFirstDone] = useState(() => firstRun.done());

  useEffect(() => {
    // ⚠️ 12r QA R-81: on a slow start Android can lose that this page listens (Capacitor forgets the listeners when a page starts
    // to load); taps and answers go on, but no change is shown. Nothing heard for a while, or back on the screen: ask and listen anew.
    let events = 0;
    let timer: ReturnType<typeof setTimeout>;
    const listen = () =>
      native.onState((state) => {
        events += 1;
        wait();
        setGot({ state, at: now() });
      });
    const again = () => {
      off();
      off = listen();
      wait();
      const before = events;
      native.state().then((state) => events === before && setGot({ state, at: now() }), () => undefined);
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(again, QUIET_MS);
    };
    const shown = () => document.visibilityState === 'visible' && again();
    let off = listen();
    wait();
    document.addEventListener('visibilitychange', shown);
    void native.state().then((state) => {
      setGot((g) => g ?? { state, at: now() });
      // Android ended the app behind the camera: back to where he was
      const photo = state.photos.at(-1);
      if (photo !== undefined) setOpen({ at: 'number', order_id: photo.order_id, mode_id: photo.mode_id });
    });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', shown);
      off();
    };
  }, [native, now]);

  const language = got?.state.language ?? 'en';
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ur' ? 'rtl' : 'ltr';
  }, [language]);

  const home = useCallback(() => setOpen(HOME), []);
  const held = useRef<Held>({ saving: 0, close: null, typed: new Map() }).current;
  const who = got?.state.session?.staff_id ?? null;
  useEffect(() => held.typed.clear(), [held, who]); // the next rider starts with nothing of the last one
  const [big, probe] = useBigLetters();
  useEffect(() => {
    window.riderBack = () => {
      if (held.saving > 0) return true;
      if (held.close !== null) return (held.close(), true);
      const to = got === null ? null : backFrom(screenOf(got.state, open, firstDone).at, open);
      if (to !== null) setOpen(to);
      return to !== null;
    };
    return () => void delete window.riderBack;
  }, [got, open, firstDone, held]);
  const screen = got === null ? null : screenOf(got.state, open, firstDone);
  const root = useFresh(screen === null ? null : [screen.at, 'stop' in screen ? screen.stop.order_id : '', 'due' in screen ? screen.due.mode_id : ''].join(' '));
  if (got === null || screen === null) return null;
  const { state } = got;
  const p = { native, state, home, go: setOpen };
  return (
    <LanguageContext.Provider value={language}>
      <HeldContext.Provider value={held}>
      <div ref={root} className="pu rd dl dl--h dl-s--rider" data-letters={big ? 'big' : undefined} dir={language === 'ur' ? 'rtl' : 'ltr'} lang={language} data-screen={screen.at}>
        {screen.at === 'address' && <Address {...p} />}
        {screen.at === 'code' && <Code {...p} />}
        {screen.at === 'first_run' && (
          <FirstRun
            {...p}
            close={() => {
              firstRun.close();
              setFirstDone(true);
            }}
          />
        )}
        {screen.at === 'pin' && <Pin {...p} now={now} />}
        {screen.at === 'rules' && <Rules {...p} />}
        {screen.at === 'location' && <LocationNotice {...p} />}
        {screen.at === 'no_trip' && <NoTrip {...p} at={got.at} now={now} />}
        {screen.at === 'list' && <List {...p} at={got.at} now={now} />}
        {screen.at === 'finished' && <Finished {...p} at={got.at} now={now} />}
        {screen.at === 'sign_out' && <CannotLeave {...p} />}
        {screen.at === 'notice' && <Notice key={screen.notice.id} {...p} notice={screen.notice} />}
        {screen.at === 'stop' && <Stop key={screen.stop.order_id} {...p} stop={screen.stop} />}
        {screen.at === 'cash' && <Cash {...p} stop={screen.stop} />}
        {screen.at === 'paid' && <HowPaid {...p} stop={screen.stop} />}
        {screen.at === 'number' && <PaymentNumber key={`${screen.stop.order_id} ${screen.due.mode_id}`} {...p} stop={screen.stop} due={screen.due} />}
        {screen.at === 'why' && <WhyBack key={screen.stop.order_id} {...p} stop={screen.stop} />}
        <span className="rd-probe" ref={probe} aria-hidden="true">
          0
        </span>
      </div>
      </HeldContext.Provider>
    </LanguageContext.Provider>
  );
}

interface P {
  native: RiderNative;
  state: RiderState;
  home: () => void;
  go: (open: Open) => void;
}

// ---------------------------------------------------------------------------------------------- pieces

function Head({ icon, title, sub, native }: { icon: IconName; title: ReactNode; sub: ReactNode; /** shows the language switch */ native?: RiderNative }) {
  const word = useWord();
  return (
    <header className="dl-ph">
      <span className="tk-ctx__ic">
        <Icon name={icon} />
      </span>
      <div>
        <b>{title}</b>
        <small>{sub}</small>
      </div>
      {native !== undefined && <LanguageButton native={native} label={word('other_language')} />}
    </header>
  );
}

function LanguageButton({ native, label }: { native: RiderNative; label: string }) {
  const word = useWord();
  const other = word('other_language') === 'English' ? 'en' : 'ur';
  return (
    <button type="button" className="rd-lang" lang={other} onClick={() => void native.setLanguage(other)}>
      {label}
    </button>
  );
}

/** Held for a second it opens the last crash report, for the developer; nothing says so. */
function Version({ native, state }: { native: RiderNative; state: RiderState }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const start = () => {
    stop();
    timer.current = setTimeout(() => void native.showCrash(), 1_000);
  };
  return (
    <p className="rd-ver" dir="ltr" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()}>
      {state.version.name}
    </p>
  );
}

function Big({ kind = '', block = false, icon, onClick, disabled = false, children }: { kind?: '' | 'primary' | 'ok'; block?: boolean; icon?: IconName; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={`tk-btn tk-btn--xl${kind === '' ? '' : ` tk-btn--${kind}`}${block ? ' tk-btn--block' : ''}`} onClick={onClick} disabled={disabled}>
      {icon !== undefined && <Icon name={icon} />}
      <span className="dl-l">{children}</span>
    </button>
  );
}

const Problem = ({ k, foot = false }: { k: Word; foot?: boolean }) => (
  <p className={`rd-err${foot ? ' rd-apf-err' : ''}`} role="alert">
    <W k={k} />
  </p>
);

const WHY: Record<string, Word> = {
  bad_address: 'why_bad_address', no_wifi: 'why_no_wifi', no_hub: 'why_no_hub', guest: 'why_guest', not_pos: 'why_not_pos', host_not_allowed: 'why_host_not_allowed', starting: 'why_starting',
  other_branch: 'why_other_branch', not_rider: 'why_not_rider', expired: 'why_expired', IP_LOCKED_OUT: 'why_busy', SERVICE_UNAVAILABLE: 'why_busy',
};
const whyWord = (why: string): Word => WHY[why] ?? 'why_other';

const REFUSED: Record<string, Word> = { already_done: 'err_already_done', other_rider: 'err_other_rider', no_dialler: 'err_no_dialler', no_camera: 'err_no_camera', no_gallery: 'err_no_gallery', bad_photo: 'err_bad_photo' };

/** One call at a time; a tap that was not written says why, and nothing else moves on. */
function useTap(): { busy: boolean; problem: Word | null; run: (job: () => Promise<void>) => void } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Word | null>(null);
  const held = useContext(HeldContext);
  const run = (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    held.saving += 1;
    setProblem(null);
    job()
      .catch((e: unknown) => {
        const why = e instanceof RiderRefused ? e.why : '';
        setProblem(REFUSED[why] ?? 'err_not_saved');
      })
      .finally(() => {
        held.saving -= 1;
        setBusy(false);
      });
  };
  return { busy, problem, run };
}

// ---------------------------------------------------------------------------------------------- pairing

function Address({ native, state, home }: P) {
  const [text, setText] = useState(() => state.hub?.replace(/^http:\/\//, '').replace(/:3000$/, '') ?? '');
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<Why>(state.pairing.error);
  const connect = async () => {
    if (busy) return;
    setBusy(true);
    const no = text.trim() === '' ? 'bad_address' : ((await native.setHub(withPort(text))) ?? (await native.pair()));
    setBusy(false);
    setWhy(no);
    if (no === null) home();
  };
  return (
    <>
      <Head icon="wifi" title={<W k="app" />} sub={<W k="brand" />} native={native} />
      <form
        id="address"
        className="dl-ap"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <h1>
          <W k="addr_title" />
        </h1>
        <p className="rd-p">
          <W k="addr_help" />
        </p>
        <div className="tk-field">
          <label htmlFor="addr">
            <W k="addr_label" />
          </label>
          <div className="tk-input rd-addr">
            <input id="addr" dir="ltr" inputMode="url" autoCapitalize="none" autoComplete="off" value={text} onChange={(e) => (setText(e.target.value), setWhy(null))} />
          </div>
        </div>
        {why !== null && <Problem k={whyWord(why)} />}
        <Version native={native} state={state} />
      </form>
      <div className="dl-apf">
        <Big kind="primary" block disabled={busy} onClick={() => void connect()}>
          <W k="addr_go" />
        </Big>
      </div>
    </>
  );
}

function Code({ state, go }: P) {
  const code = state.pairing.code ?? '';
  return (
    <>
      <Head icon="phone_device" title={<W k="code_head" />} sub={<W k="code_sub" />} />
      <div className="dl-ap">
        <h1>
          <W k="code_title" />
        </h1>
        <div className="dl-hand">
          <small>
            <W k="code_label" />
          </small>
          <span className="rd-code" dir="ltr">
            {code.slice(0, 3)} {code.slice(3)}
          </span>
        </div>
        <p className="rd-p">
          <W k="code_help" />
        </p>
      </div>
      <div className="dl-apf">
        <Big block onClick={() => go({ at: 'address' })}>
          <W k="code_other" />
        </Big>
      </div>
    </>
  );
}

const SETTING_ICON: Record<PhoneSetting, IconName> = { notifications: 'bell', battery: 'battery', exact_alarms: 'clock' };

function FirstRun({ native, state, close }: P & { close: () => void }) {
  return (
    <>
      <Head icon="shield" title={<W k="first_head" />} sub={<W k="first_sub" />} native={native} />
      <div className="dl-ap">
        <h1>
          <W k="first_title" />
        </h1>
        {SETTINGS.map((k) => (
          <div className="dl-note" key={k} data-setting={k}>
            <Icon name={SETTING_ICON[k]} />
            <span>
              <b>
                <W k={`first_${k}`} />
              </b>
              <small>
                <W k={`first_${k}_p`} />
              </small>
            </span>
            {state.permissions[k] ? (
              <span className="tk-chip tk-chip--ok">
                <Icon name="check" />
                <span className="dl-l">
                  <W k="first_done" />
                </span>
              </span>
            ) : (
              <button type="button" className="tk-btn tk-btn--primary" onClick={() => openSetting(native, k)}>
                <W k="first_allow" />
              </button>
            )}
          </div>
        ))}
        <p className="rd-p">
          <W k="first_help" />
        </p>
      </div>
      <div className="dl-apf">
        <Big block onClick={close}>
          <W k="first_go" />
        </Big>
      </div>
    </>
  );
}

/** A phone without that page: the line simply stays "not set up". */
const openSetting = (native: RiderNative, which: PhoneSetting | 'location') => void native.openSetting(which).catch(() => undefined);

// ---------------------------------------------------------------------------------------------- PIN

const PIN_WHY: Record<string, Word> = { PIN_INVALID: 'pin_wrong', PIN_LOCKED_OUT: 'pin_locked', DEVICE_LOCKED_OUT: 'pin_locked', PERMISSION_DENIED: 'pin_not_rider', DEVICE_ACCESS_DENIED: 'pin_not_rider', STAFF_NOT_FOUND: 'pin_not_rider', RIDER_APP_OFF: 'pin_app_off' };

function Pin({ native, state, home, now }: P & { now: () => number }) {
  const word = useWord();
  const [picked, setPicked] = useState<string | null>(state.session?.staff_id ?? null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Word | null>(null);
  const [holder, setHolder] = useState<{ name: string; pin: string } | null>(null);
  const who = state.people.find((x) => x.staff_id === picked) ?? (state.people.length === 1 ? state.people[0] : undefined);
  const hour = new Date(now()).getHours();
  const held = useContext(HeldContext);
  useEffect(() => {
    if (holder === null) return;
    held.close = () => setHolder(null);
    return () => void (held.close = null);
  }, [held, holder]);

  const submit = async (typed: string, takeover: boolean) => {
    if (who === undefined || busy) return;
    setBusy(true);
    setProblem(null);
    setPin('');
    const r = await native.signIn({ staff_id: who.staff_id, pin: typed, takeover });
    setBusy(false);
    setHolder(null);
    if (r.result === 'done') home();
    else if (r.result === 'take_over') setHolder({ name: r.name, pin: typed });
    else setProblem(r.result === 'no_wifi' ? 'pin_no_wifi' : (PIN_WHY[r.code ?? ''] ?? 'why_other'));
  };

  if (holder !== null && who !== undefined) {
    const other = { name: <bdi>{holder.name}</bdi> };
    return (
      <div className="rd-take">
        <Head icon="bike" title={<W k="take_head" />} sub={<W k="app" />} />
        <div className="dl-ap">
          <h1>
            <W k="take_title" v={other} />
          </h1>
          <p className="rd-p">
            <W k="take_help" v={other} />
          </p>
        </div>
        <div className="dl-apf">
          <Big kind="primary" block disabled={busy} onClick={() => void submit(holder.pin, true)}>
            <W k="take_yes" v={{ name: <bdi>{who.name}</bdi> }} />
          </Big>
          <Big block onClick={() => setHolder(null)}>
            <W k="back" />
          </Big>
        </div>
      </div>
    );
  }
  const digit = (d: string) => {
    setProblem(null);
    setPin((x) => (x.length < 6 ? x + d : x));
  };
  return (
    <>
      <Head icon="bike" title={<W k={hour < 12 ? 'hello_morning' : hour < 17 ? 'hello_afternoon' : 'hello_evening'} />} sub={<W k={state.network === 'wifi' ? 'on_wifi' : 'off_wifi'} />} native={native} />
      <div className="dl-ap">
        <h1>
          <W k="pin_title" />
        </h1>
        {state.people.length === 0 && (
          <p className="rd-p">
            <W k="pin_none" />
          </p>
        )}
        <div className="dk-reasons dl-r1">
          {state.people.map((x) => (
            <button
              type="button"
              key={x.staff_id}
              className={x.staff_id === who?.staff_id ? 'is-sel' : undefined}
              aria-pressed={x.staff_id === who?.staff_id}
              onClick={() => {
                setPicked(x.staff_id);
                setPin('');
                setProblem(null);
              }}
            >
              <bdi>{x.name}</bdi>
            </button>
          ))}
        </div>
        {stopsOf(state).length > 0 && ( // not after he signed out himself (RT-4, QA R-64)
          <Big block onClick={home}>
            <W k="back" />
          </Big>
        )}
      </div>
      <div className="dl-apf">
        {problem !== null ? (
          <Problem k={problem} />
        ) : (
          <p className="dl-pinl">{who === undefined ? <W k="pin_pick" /> : <W k="pin_enter" v={{ name: <bdi>{who.name}</bdi> }} />}</p>
        )}
        <div className="dl-dots" aria-hidden="true">
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <i key={i} className={i < pin.length ? 'on' : undefined} />
          ))}
        </div>
        <div className="tk-keypad" dir="ltr">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button type="button" key={d} dir="ltr" disabled={who === undefined || busy} onClick={() => digit(d)}>
              {d}
            </button>
          ))}
          <button type="button" className="rd-ok" aria-label={word('pin_ok')} disabled={who === undefined || busy || pin.length < 4} onClick={() => void submit(pin, false)}>
            <Icon name="check" />
          </button>
          <button type="button" dir="ltr" disabled={who === undefined || busy} onClick={() => digit('0')}>
            0
          </button>
          <button type="button" aria-label={word('pin_delete')} disabled={pin === ''} onClick={() => setPin((x) => x.slice(0, -1))}>
            <Icon name="del" />
          </button>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------- no trip, the list, finished

const nameOf = (s: RiderState): string => s.session?.name ?? '';

function SignOut({ native, home, go }: P) {
  const [busy, setBusy] = useState(false);
  return (
    <Big
      block
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void native.signOut().then((r) => {
          setBusy(false);
          if (r.result === 'unsent') go({ at: 'sign_out' });
          else home();
        });
      }}
    >
      <W k="sign_out" />
    </Big>
  );
}

/** ⚠️ 12r v0.12 §3.7a (QA R-24): the counter gave him cash back; it is his check that it did. 7 days */
function Returned({ state, at, now }: { state: RiderState; at: number; now: () => number }) {
  const t = state.hub_ms === undefined ? now() : state.hub_ms + now() - at;
  const rows = (state.returned ?? []).filter((x) => t - x.at <= 7 * 86_400_000);
  if (rows.length === 0) return null;
  return (
    <div className="rd-sum">
      {rows.map((x) => {
        const [token, day] = x.token_label.split(' ');
        const [y, m, d] = (day ?? '').split('-').map(Number);
        const order = (
          <bdi>
            {token}
            {day !== undefined && (
              <>
                {' · '}
                <Day at={new Date(y!, m! - 1, d).getTime()} />
              </>
            )}
          </bdi>
        );
        const today = new Date(x.at).toDateString() === new Date(t).toDateString();
        return (
          <p className="rd-p" key={`${x.token_label} ${x.at}`} data-returned="">
            <W k={today ? 'returned_today' : 'returned_on'} v={{ order, amount: <Money minor={x.cash_minor} />, name: <bdi>{x.by_name ?? '—'}</bdi>, date: <Day at={x.at} /> }} />
          </p>
        );
      })}
    </div>
  );
}

function NoTrip(p: P & { at: number; now: () => number }) {
  const { native, state } = p;
  const wifi = state.network === 'wifi';
  return (
    <>
      <Head icon="bike" title={<bdi>{nameOf(state)}</bdi>} sub={<W k={wifi ? 'on_wifi' : 'off_wifi'} />} native={native} />
      <div className="dl-ap">
        <div className="rd-none">
          <span>
            <Icon name="bike" />
          </span>
          <h1>
            <W k="none_title" />
          </h1>
          <p className="rd-p">
            <W k={wifi ? 'none_help' : 'none_help_off'} />
          </p>
        </div>
        <Returned state={state} at={p.at} now={p.now} />
        {state.version.update === 'ready' && (
          <button type="button" className="dl-note" onClick={() => void native.installUpdate()}>
            <Icon name="download" />
            <span>
              <b>
                <W k="update" />
              </b>
              <small>
                <W k="update_p" />
              </small>
            </span>
          </button>
        )}
        {SETTINGS.filter((k) => !state.permissions[k]).map((k) => (
          <button type="button" className="dl-note" key={k} data-setting={k} onClick={() => openSetting(native, k)}>
            <Icon name={SETTING_ICON[k]} />
            <span>
              <b>
                <W k={`not_set_${k}`} />
              </b>
              <small>
                <W k="not_set_p" />
              </small>
            </span>
          </button>
        ))}
        <Version native={native} state={state} />
      </div>
      <div className="dl-apf">
        <SignOut {...p} />
      </div>
    </>
  );
}

/** RS-3: the session ended; the trip stays open, and only the staff Wi-Fi can take the PIN. */
function PinNote({ state, go }: P) {
  if (signedIn(state)) return null;
  const n = unsentOf(state);
  return (
    <button type="button" className="dl-note dl-note--pf" onClick={() => go({ at: 'pin' })}>
      <Icon name="info" />
      <span>
        <b>{n === 0 ? <W k="pin_get" /> : <Count k="pin_send" n={n} />}</b>
        <small>
          <W k="pin_there" />
        </small>
      </span>
    </button>
  );
}

function NoSignal({ state }: { state: RiderState }) {
  if (state.network !== 'none') return null;
  return (
    <div className="dl-raoff">
      <Icon name="wifi" />
      <span>
        <W k="no_signal" />
      </span>
    </div>
  );
}

const cardWord = (what: string): Word => (what === 'door' ? 'row_door' : what === 'cash' ? 'row_cash' : what === 'already_paid' ? 'row_already' : what === 'came_back' ? 'row_back' : 'row_paid');

/** "Delivered, cash Rs 2,840" while only the phone knows; "Delivered, sent" once the hub has it. */
function DoneRow({ state, stop, waiting = false }: { state: RiderState; stop: RiderStop; waiting?: boolean }) {
  const q = queuedOf(state, stop.order_id);
  const back = stop.state === 'came_back' || stop.state === 'came_back_here';
  const sent = stop.state === 'cancelled' ? 'row_cancelled' : back ? (stop.said == null ? 'row_back_sent' : 'row_back') : 'row_sent';
  const here = back ? 'row_back' : stop.said === 'cash' ? 'row_cash' : stop.said === 'already_paid' ? 'row_already' : stop.paid_by != null ? 'row_door' : 'row_paid';
  return (
    <div className={`dl-ras dl-ras--done${q?.stuck === true ? ' dl-ras--stuck' : back ? ' dl-ras--back' : ''}`} data-order={stop.order_id} data-state={stop.state}>
      <Icon name={waiting ? 'clock' : q?.stuck === true ? 'info' : back ? 'undo' : 'done'} />
      <b dir="ltr">{stop.token_label}</b>
      <small>{q?.stuck === true ? <W k="row_stuck" /> : q === undefined ? <W k={sent} /> : <W k={here} v={{ mode: <Mode name={stop.paid_by?.label} />, amount: <Money minor={stop.paid_by?.amount_minor ?? cashDue(stop)} /> }} />}</small>
    </div>
  );
}

function Rows({ state, go }: { state: RiderState; go: (o: Open) => void }) {
  const stops = stopsOf(state);
  return (
    <>
      {stops.filter(isOut).map((s) => (
        <button type="button" className="dl-fr dl-ras" key={s.order_id} data-order={s.order_id} data-state="out" onClick={() => go({ at: 'stop', order_id: s.order_id })}>
          <b className="tok" dir="ltr">
            {s.token_label}
          </b>
          <span>
            <b>
              <bdi>{s.area_name ?? s.customer_name ?? ''}</bdi>
            </b>
            <small>
              <bdi>{s.address_text ?? ''}</bdi>
            </small>
          </span>
          {s.paid ? (
            <span className="tk-chip tk-chip--ok">
              <Icon name="check" />
              <span className="dl-l">
                <W k="paid" />
              </span>
            </span>
          ) : (
            <Money minor={cashDue(s)} />
          )}
        </button>
      ))}
      {stops
        .filter((s) => !isOut(s))
        .reverse()
        .map((s) => (
          <DoneRow key={`${s.order_id}-${s.state}`} state={state} stop={s} />
        ))}
    </>
  );
}

/** RT-5: ten seconds, counted from what native said was left. */
function UndoBar({ native, state, at, now }: { native: RiderNative; state: RiderState; at: number; now: () => number }) {
  const [, tick] = useState(0);
  const newest = state.queue.reduce<RiderState['queue'][number] | null>((a, q) => (q.undo_ms > (a?.undo_ms ?? 0) ? q : a), null);
  const left = newest === null ? 0 : newest.undo_ms - (now() - at);
  const running = left > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, [running]);
  if (newest === null || !running) return null;
  return (
    <div className="rd-undo" role="status">
      <span>
        <b>
          <W k="undo_title" v={{ order: <Tok>{stopOf(state, newest.order_id)?.token_label ?? ''}</Tok> }} />
        </b>
        <small>
          <Count k="undo_for" n={Math.ceil(left / 1000)} />
        </small>
      </span>
      <Big kind="primary" icon="undo" onClick={() => void native.undo(newest.command_id)}>
        <W k="undo" />
      </Big>
    </div>
  );
}

function List(p: P & { at: number; now: () => number }) {
  const { native, state, go } = p;
  return (
    <>
      <Head icon="bike" title={<bdi>{nameOf(state)}</bdi>} sub={<Count k="left" n={stopsOf(state).filter(isOut).length} />} native={native} />
      <NoSignal state={state} />
      <div className="dl-ap">
        {locationOff(state) && (
          <button type="button" className="dl-note rd-locoff" onClick={() => openSetting(native, 'location')}>
            <Icon name="place_off" />
            <span>
              <b>
                <W k="loc_off" />
              </b>
              <small>
                <W k="loc_off_p" />
              </small>
            </span>
          </button>
        )}
        <PinNote {...p} />
        <Rows state={state} go={go} />
        <Returned state={state} at={p.at} now={p.now} />
      </div>
      <UndoBar {...p} />
    </>
  );
}

function Finished(p: P & { at: number; now: () => number }) {
  const { native, state, go } = p;
  const b = toBring(state);
  const other = notCash(state);
  return (
    <>
      <Head icon="bike" title={<bdi>{nameOf(state)}</bdi>} sub={<W k="end_head" />} native={native} />
      <NoSignal state={state} />
      <div className="dl-ap">
        <PinNote {...p} />
        <h1>
          <W k="end_title" />
        </h1>
        <div className="dl-hand">
          <small>
            <W k="end_cash" />
          </small>
          <Money minor={b.cash + b.float} />
        </div>
        {b.float > 0 && (
          <div className="rd-sum">
            <div>
              <W k="end_from_stops" />
              <Money minor={b.cash} />
            </div>
            <div>
              <W k="end_float" />
              <Money minor={b.float} />
            </div>
          </div>
        )}
        {other.length > 0 && (
          <div className="rd-sum rd-other">
            <b>
              <W k="end_not_cash" />
            </b>
            {other.map(({ stop, checking }) => (
              <div key={stop.order_id} data-not-cash={stop.order_id}>
                <span>
                  <Tok>{stop.token_label}</Tok> <Mode name={stop.paid_by?.label} />
                  {checking && (
                    <small>
                      <W k="end_checking" v={{ order: <Tok>{stop.token_label}</Tok> }} />
                    </small>
                  )}
                </span>
                <Money minor={stop.paid_by?.amount_minor ?? 0} />
              </div>
            ))}
          </div>
        )}
        {b.bags.length > 0 && (
          <div className="dl-note dl-note--pf">
            <Icon name="undo" />
            <span>
              <b>
                <Count k="end_bags" n={b.bags.length} />
              </b>
              <small>
                <Tok>{b.bags.map((x) => x.token_label).join(', ')}</Tok>
              </small>
            </span>
          </div>
        )}
        <Rows state={state} go={go} />
        <Returned state={state} at={p.at} now={p.now} />
      </div>
      {state.queue.some((q) => q.undo_ms - (p.now() - p.at) > 0) ? (
        <UndoBar {...p} />
      ) : (
        <div className="dl-apf">
          <SignOut {...p} />
        </div>
      )}
    </>
  );
}

function CannotLeave(p: P) {
  const { state, home } = p;
  const waiting = state.queue.filter((q) => !q.stuck && (state.session === null || q.staff_id === state.session.staff_id));
  return (
    <>
      <Head icon="wifi" title={<W k="sign_out" />} sub={<bdi>{nameOf(state)}</bdi>} />
      <div className="dl-ap">
        <h1>
          <Count k="out_title" n={waiting.length} />
        </h1>
        {signedIn(state) ? (
          <p className="rd-p">
            <W k="out_help" />
          </p>
        ) : (
          <PinNote {...p} /> // RS-3, QA R-95: the sign-in ended, nothing goes before his PIN
        )}
        {waiting.map((q) => {
          const stop = stopOf(state, q.order_id);
          return stop === undefined ? null : <DoneRow key={q.command_id} state={state} stop={stop} waiting />;
        })}
      </div>
      <div className="dl-apf">
        <Big kind="primary" block onClick={home}>
          <W k="out_stay" />
        </Big>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------- one stop

function Stop({ native, state, stop, home, go }: P & { stop: RiderStop }) {
  const word = useWord();
  const tap = useTap();
  const n = (stop.items ?? []).reduce((sum, i) => sum + i.qty, 0);
  const hint = [stop.landmark, stop.note].filter((x) => x != null && x !== '').join(', ');
  const deliver = () => {
    if (!stop.paid) return go({ at: askHow(stop) ? 'paid' : 'cash', order_id: stop.order_id });
    tap.run(async () => {
      await native.deliver({ order_id: stop.order_id });
      home();
    });
  };
  return (
    <>
      <header className="dl-ph">
        <button type="button" className="tk-ctx__ic" aria-label={word('back')} onClick={home}>
          <Icon name="back" />
        </button>
        <div>
          <b>
            <W k="stop_title" />
          </b>
          <small>{stop.promised_at != null && <W k="stop_by" v={{ time: <Time at={stop.promised_at} /> }} />}</small>
        </div>
      </header>
      <NoSignal state={state} />
      <div className="dl-stopc">
        <div className="dl-stopc__t">
          <b className="tok" dir="ltr">
            {stop.token_label}
          </b>
          <span>
            <bdi>{stop.customer_name ?? ''}</bdi>
            {n > 0 && (
              <small>
                <Count k="items" n={n} />
              </small>
            )}
          </span>
        </div>
        {stop.address_text == null && stop.phone == null ? (
          <p className="rd-p">
            <W k="no_details" />
          </p>
        ) : (
          <div className="dl-stopc__a">
            <b>
              <bdi>{stop.area_name ?? ''}</bdi>
            </b>
            <p>
              <bdi>{stop.address_text ?? ''}</bdi>
            </p>
            {hint !== '' && (
              <p className="lm">
                <bdi>{hint}</bdi>
              </p>
            )}
          </div>
        )}
        <div className="dl-stopc__m">
          {stop.paid ? (
            <span className="rd-one">
              <small>
                <W k="nothing" />
              </small>
              <b className="money">
                <W k="paid" />
              </b>
            </span>
          ) : (
            <>
              <span className={(stop.change_minor ?? 0) > 0 ? undefined : 'rd-one'}>
                <small>
                  <W k="collect" />
                </small>
                <Money minor={cashDue(stop)} />
              </span>
              {(stop.change_minor ?? 0) > 0 && (
                <span>
                  <small>
                    <W k="give_back" />
                  </small>
                  <Money minor={stop.change_minor ?? 0} />
                </span>
              )}
            </>
          )}
        </div>
      </div>
      {tap.problem !== null && <Problem k={tap.problem} foot />}
      <div className="dl-raf">
        <Big icon="call" disabled={stop.phone == null} onClick={() => tap.run(() => native.call(stop.order_id))}>
          <W k="call" />
        </Big>
        <Big icon="undo" onClick={() => go({ at: 'why', order_id: stop.order_id })}>
          <W k="could_not" />
        </Big>
        <Big kind="ok" block icon="check" disabled={tap.busy} onClick={deliver}>
          <W k="delivered" />
        </Big>
      </div>
    </>
  );
}

const whoWhere = (stop: RiderStop) => <bdi>{[stop.customer_name, stop.area_name].filter((x) => x != null && x !== '').join(', ')}</bdi>;

function Cash({ native, stop, home, go }: P & { stop: RiderStop }) {
  const tap = useTap();
  const cash = stop.dues.find((d) => d.kind === 'cash');
  const yes = () =>
    tap.run(async () => {
      if (cash === undefined) throw new RiderRefused('bad_choice');
      await native.deliver({ order_id: stop.order_id, mode_id: cash.mode_id });
      home();
    });
  return (
    <>
      <Head icon="cash" title={<W k="cash_head" v={{ order: <Tok>{stop.token_label}</Tok> }} />} sub={whoWhere(stop)} />
      <div className="dl-ap">
        <div className="dl-hand">
          <small>
            <W k="to_collect" />
          </small>
          <Money minor={cashDue(stop)} />
        </div>
        <h1>
          <W k="cash_title" />
        </h1>
        {(stop.change_minor ?? 0) > 0 && stop.pays_with_minor != null && (
          <p className="rd-p">
            <W k="cash_change" v={{ gives: <Money minor={stop.pays_with_minor} />, back: <Money minor={stop.change_minor ?? 0} /> }} />
          </p>
        )}
      </div>
      {tap.problem !== null && <Problem k={tap.problem} foot />}
      <div className="dl-raf">
        <Big kind="ok" block icon="check" disabled={tap.busy} onClick={yes}>
          <W k="cash_yes" />
        </Big>
        <Big block={!askHow(stop)} onClick={() => go({ at: 'stop', order_id: stop.order_id })}>
          <W k="back" />
        </Big>
        {askHow(stop) && (
          <Big onClick={() => go({ at: 'paid', order_id: stop.order_id })}>
            <W k="cash_no" />
          </Big>
        )}
      </div>
    </>
  );
}

const modeIcon = (d: RiderDue): IconName => (d.kind === 'cash' ? 'cash' : d.kind === 'card' ? 'card' : 'phone_device');

/** DP-3: one button for each way the counter takes, with its own price; "already paid" only on an order sent again. */
function HowPaid({ native, stop, home, go }: P & { stop: RiderStop }) {
  const tap = useTap();
  const already = () =>
    tap.run(async () => {
      await native.deliver({ order_id: stop.order_id, already_paid: true });
      home();
    });
  return (
    <>
      <Head
        icon="cash"
        title={<W k="paid_head" v={{ order: <Tok>{stop.token_label}</Tok> }} />}
        sub={stop.sent_again ? <W k="paid_again" v={{ who: whoWhere(stop) }} /> : whoWhere(stop)}
      />
      <div className="dl-ap">
        <div className="dk-reasons rd-ways">
          {stop.dues.map((d) => (
            <button type="button" key={d.mode_id} data-mode={d.mode_id} onClick={() => go(d.kind === 'cash' ? { at: 'cash', order_id: stop.order_id } : { at: 'number', order_id: stop.order_id, mode_id: d.mode_id })}>
              <Icon name={modeIcon(d)} />
              <b>
                <Mode name={d.label} />
              </b>
              <Money minor={d.due_minor} />
            </button>
          ))}
          {stop.sent_again && (
            <button type="button" disabled={tap.busy} onClick={already}>
              <Icon name="done" />
              <b>
                <W k="paid_already" />
                <small>
                  <W k="paid_already_p" />
                </small>
              </b>
            </button>
          )}
        </div>
        {tap.problem !== null && <Problem k={tap.problem} />}
      </div>
      <div className="dl-apf">
        <Big block onClick={() => go({ at: 'stop', order_id: stop.order_id })}>
          <W k="back" />
        </Big>
      </div>
    </>
  );
}

/** DP-4: the number and the picture, each or neither. Both are asked before he saves; nothing is added afterwards (§8.2). */
function PaymentNumber({ native, state, stop, due, home, go }: P & { stop: RiderStop; due: RiderDue }) {
  const tap = useTap();
  const [number, setNumber] = useTyped(`number ${stop.order_id} ${due.mode_id}`, state.photos.findLast((p) => p.order_id === stop.order_id && p.mode_id === due.mode_id)?.reference ?? '');
  const photo = photoOf(state, stop.order_id);
  const reference = number.trim() === '' ? {} : { reference: number.trim() };
  const args: PhotoArgs = { order_id: stop.order_id, mode_id: due.mode_id, ...reference };
  const mode = <Mode name={due.label} />;
  const save = () =>
    tap.run(async () => {
      await native.deliver({ ...args, ...(photo === undefined ? {} : { photo_id: photo.photo_id }) });
      home();
    });
  return (
    <>
      <Head icon={modeIcon(due)} title={<><Tok>{stop.token_label}</Tok>: {mode}</>} sub={whoWhere(stop)} />
      <div className="dl-ap">
        <div className="dl-hand">
          <small>
            <W k="num_by" v={{ mode }} />
          </small>
          <Money minor={due.due_minor} />
        </div>
        <div className="tk-field">
          <label htmlFor="number">
            <W k={due.kind === 'card' ? 'num_card' : 'num_wallet'} />
          </label>
          <div className="tk-input">
            <input id="number" dir="ltr" maxLength={40} autoCapitalize="characters" autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
          </div>
        </div>
        <div className="rd-pic">
          <div data-photo={photo?.photo_id}>
            <span>
              <Icon name="picture" />
              <W k={photo === undefined ? 'num_no_pic' : 'num_pic'} />
              {photo !== undefined && <Time at={photo.at} />}
            </span>
          </div>
          <div>
            <Big icon="camera" disabled={tap.busy} onClick={() => tap.run(async () => void (await native.takePhoto(args)))}>
              <W k={photo === undefined ? 'num_take' : 'num_again'} />
            </Big>
            {photo === undefined ? (
              <Big icon="picture" disabled={tap.busy} onClick={() => tap.run(async () => void (await native.pickPhoto(args)))}>
                <W k="num_pick" />
              </Big>
            ) : (
              <Big icon="close" disabled={tap.busy} onClick={() => tap.run(() => native.dropPhoto(photo.photo_id))}>
                <W k="num_remove" />
              </Big>
            )}
          </div>
        </div>
        <p className="rd-p rd-p--quiet">
          <W k="num_help" />
        </p>
      </div>
      {tap.problem !== null && <Problem k={tap.problem} foot />}
      <div className="dl-raf">
        <Big kind="ok" block icon="check" disabled={tap.busy} onClick={save}>
          <W k="num_save" />
        </Big>
        <Big onClick={() => go({ at: 'paid', order_id: stop.order_id })}>
          <W k="back" />
        </Big>
        <Big onClick={() => go({ at: 'cash', order_id: stop.order_id })}>
          <W k="num_cash" />
        </Big>
      </div>
    </>
  );
}

const RULES: ReadonlyArray<[IconName, Word, Word]> = [
  ['cash', 'rules_cash', 'rules_cash_p'],
  ['phone_device', 'rules_own', 'rules_own_p'],
  ['bag', 'rules_bag', 'rules_bag_p'],
];

/** DP-15: once per person and phone, after his first sign-in. */
const Rules = ({ native, state }: P) => <ReadOnce state={state} icon="shield" head="rules_head" title="rules_title" lines={RULES} read={() => void native.understoodRules()} />;

const LOCATION: ReadonlyArray<[IconName, Word, Word]> = [
  ['bike', 'loc_when', 'loc_when_p'],
  ['shield', 'loc_who', 'loc_who_p'],
  ['clock', 'loc_long', 'loc_long_p'],
  ['info', 'loc_can', 'loc_can_p'],
];

/** GT-7: once per phone, only while the branch has it on (GT-8). Then Android asks its own question; a no changes nothing else (GT-6). */
const LocationNotice = ({ native, state }: P) => (
  <ReadOnce
    state={state}
    icon="place"
    head="loc_head"
    title="loc_title"
    lines={LOCATION}
    read={() =>
      void native.understoodLocation().then(() => {
        if (!state.permissions.location) openSetting(native, 'location');
      })
    }
  />
);

function ReadOnce({ state, icon, head, title, lines, read }: { state: RiderState; icon: IconName; head: Word; title: Word; lines: typeof RULES; read: () => void }) {
  return (
    <>
      <Head icon={icon} title={<W k={head} />} sub={<W k="rules_sub" v={{ name: <bdi>{nameOf(state)}</bdi> }} />} />
      <div className="dl-ap">
        <h1>
          <W k={title} />
        </h1>
        {lines.map(([sign, what, text]) => (
          <div className="dl-note rd-rule" key={what}>
            <Icon name={sign} />
            <span>
              <b>
                <W k={what} />
              </b>
              <small>
                <W k={text} />
              </small>
            </span>
          </div>
        ))}
      </div>
      <div className="dl-apf">
        <Big kind="primary" block onClick={read}>
          <W k="rules_ok" />
        </Big>
      </div>
    </>
  );
}

const REASONS: readonly CameBackReason[] = ['customer_not_found', 'refused', 'wrong_address', 'customer_cancelled', 'other'];

function WhyBack({ native, stop, home, go }: P & { stop: RiderStop }) {
  const tap = useTap();
  const [picked, setReason] = useTyped(`why ${stop.order_id}`, '');
  const reason = picked === '' ? null : (picked as CameBackReason);
  const [note, setNote] = useTyped(`note ${stop.order_id}`, '');
  const ready = reason !== null && (reason !== 'other' || note.trim() !== '');
  const save = () =>
    tap.run(async () => {
      if (reason === null) return;
      await native.cameBack({ order_id: stop.order_id, reason, ...(reason === 'other' ? { note: note.trim() } : {}) });
      home();
    });
  return (
    <>
      <Head
        icon="undo"
        title={<W k="why_title" />}
        sub={
          <>
            <Tok>{stop.token_label}</Tok>
            {stop.customer_name != null && (
              <>
                , <bdi>{stop.customer_name}</bdi>
              </>
            )}
          </>
        }
      />
      <div className="dl-ap">
        <div className="dk-reasons dl-r1">
          {REASONS.map((r) => (
            <button type="button" key={r} className={r === reason ? 'is-sel' : undefined} aria-pressed={r === reason} data-reason={r} onClick={() => setReason(r)}>
              <W k={`reason_${r}`} />
            </button>
          ))}
        </div>
        {reason === 'other' && (
          <div className="tk-field">
            <label htmlFor="note">
              <W k="why_say" />
            </label>
            <div className="tk-input">
              <input id="note" dir="auto" maxLength={200} autoFocus autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
        )}
        <p className="rd-p">
          <W k="why_bag" />
        </p>
      </div>
      {tap.problem !== null && <Problem k={tap.problem} foot />}
      <div className="dl-raf">
        <Big onClick={() => go({ at: 'stop', order_id: stop.order_id })}>
          <W k="back" />
        </Big>
        <Big kind="primary" disabled={!ready || tap.busy} onClick={save}>
          <W k="why_save" />
        </Big>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------- please read

const STATE_WORD: Record<string, Word> = { delivered: 'state_delivered', came_back: 'state_came_back', settled: 'state_settled', cancelled: 'state_cancelled' };

const cardLine = (c: TapCard) => <W k={cardWord(c.what)} v={{ mode: <Mode name={c.mode} />, amount: <Money minor={c.amount_minor ?? 0} /> }} />;

const TappedWord = ({ tap }: { tap: TapCard }) =>
  tap.what === 'door' ? <><Mode name={tap.mode} /> <Money minor={tap.amount_minor ?? 0} /></> : <W k={tap.what === 'came_back' ? 'state_came_back' : 'delivered'} />;

function Notice({ native, notice }: P & { notice: RiderNotice }) {
  const order = useMemo(() => (notice.kind === 'refused' ? <Tok>{notice.tap.token_label}</Tok> : null), [notice]);
  // a refused payment says nothing about the stop: his Delivered goes by itself (§3.9)
  const state = notice.kind === 'refused' && notice.tap.what !== 'door' ? STATE_WORD[notice.state ?? ''] : undefined;
  // ⚠️ 12r QA R-13: the hub refuses a tap with state `out` only when the order is on another trip (mark.ts requireTrip)
  const again = notice.kind === 'refused' && notice.tap.what !== 'door' && notice.state === 'out';
  return (
    <>
      <Head icon="info" title={<W k="read_head" />} sub={<W k="read_sub" />} />
      <div className="dl-ap">
        {notice.kind === 'refused' ? (
          <>
            <h1>{again ? <W k="read_again" v={{ order }} /> : state === undefined ? <W k="read_other" v={{ order }} /> : <W k="read_state" v={{ order, state: <W k={state} /> }} />}</h1>
            {notice.code === 'RIDER_APP_OFF' && ( // ⚠️ 12r v0.12 SW-2 (QA R-89)
              <p className="rd-p">
                <W k="pin_app_off" />
              </p>
            )}
            <p className="rd-p">
              <W k="read_not_used" v={{ what: <TappedWord tap={notice.tap} />, time: <Time at={notice.at} /> }} />
            </p>
            {(notice.tap.what === 'cash' || notice.tap.what === 'door') && (
              <div className="dl-note">
                <Icon name={notice.tap.what === 'cash' ? 'cash' : 'phone_device'} />
                <span>
                  <b>
                    <W k="read_paid" />
                  </b>
                  <small>
                    <W k={notice.tap.what === 'cash' ? 'read_paid_p' : 'read_door_p'} />
                  </small>
                </span>
              </div>
            )}
          </>
        ) : (
          <>
            <h1>
              <Count k="lost_title" n={notice.taps.length} />
            </h1>
            <p className="rd-p">{notice.rider == null ? <W k="lost_help" /> : <W k="lost_help_name" v={{ name: <bdi>{notice.rider}</bdi> }} />}</p>
            {notice.taps.map((c, i) => (
              <div className="dl-ras dl-ras--done dl-ras--stuck" key={i}>
                <Icon name="info" />
                <b dir="ltr">{c.token_label}</b>
                <small>{cardLine(c)}</small>
              </div>
            ))}
          </>
        )}
      </div>
      <div className="dl-apf">
        <Big kind="primary" block onClick={() => void native.closeNotice(notice.id)}>
          <W k="read_ok" />
        </Big>
      </div>
    </>
  );
}
