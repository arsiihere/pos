import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { HUB_ENGINE_SETTING_DEFAULTS } from '@pos/events';
import { RefundedNotes } from '../kds/station/RefundedNotes';
import { piece, t } from '../../i18n';
import { Ring } from '../alerts/ui';
import { fill } from '../../i18n/en';
import type { KdsApi } from '../kds/contracts';
import type { CompletionMode } from '../kds/actions/actions';
import type { PassApi } from './contracts';
import { notifySlots } from '../kds/slots';
import { useShell, type Shell } from '../staff/shell/hooks';
import { HandOverSheet } from './actions/HandOverSheet';
import { CardLayer } from '../kds/card-layer';
import { PassConfirm } from './actions/PassConfirm';
import { notOnPaper } from '../print/register';
import { doneToHand, handedLine, type Handed } from './actions/handover';
import { createPassApi, createReadyActions, readyBand, retrying, type CardMessage } from './actions/ready';
import { ReadySheet } from './actions/ReadySheet';
import { ScreenlessActions } from './actions/ScreenlessActions';
import { guardEnd, guarded } from '../kds/actions/tap-rule';
import { cardGroups, PassCard } from './cards/PassCard';
import { PassIcon } from './cards/icons';
import { allergyChips } from '../../components/AllergyNote';
import { cardLate, dishLate } from './cards/marks';
import { motionOf, type CardMotion } from './motion';
import { Loading, Offline } from './states/Offline';
import { PointArchived, watchPoint } from './states/PointArchived';
import { PointRetired } from './states/PointRetired';
import { ReadOnly } from './states/ReadOnly';
import { GivenOutSheet } from '../take-back/GivenOutSheet';
import { PassGrid } from './PassGrid';
import { cardSpan, dishColumns, estimateHeight, fitsGap, spreadable } from './layout';
import { buzzSettingsOf, pageBuzz } from './buzz';
import { StationStrip } from './cards/StationStrip';
import { registerPrintSlots, type PrintTransport } from '../print/register';
import { passLiveOf } from './live';
import { onGridsChanged, passGridId, tidyGrids, useStableSlots } from '../kds/fixed-grid';
import { glowOnArrival } from '../alerts/deeplink-tap';
import { identifierText } from '../kds/station/Identifier';
import { matchStaffRoute } from '../staff/shell/routes';
import { passOpenedText } from './pass-place';
import { useBannerBand } from './banner-strip';
import { PASS_FILTERS, ordersFor, orderTypeOf, readPassFilter, typeCounts, writePassFilter, type PassFilter } from './order-filter';
import { createTakeawayPromises } from './takeaway-promises';
import { counterTimeOf } from '../staff/orders/takeaway/queue-model';
import { createBillEligibility, createCustomerHandover, customerButton, customerIdent, eligibilityOf, type Eligibility } from './actions/customer';
import { AskChip, AskSheet, type AskItem } from './actions/AskSheet';
import { bagPending, bagPickupOk, bagLinesState, bagState, bagsOf, type PassBag } from './bags';
import { doneCount, openReady } from './cards/readiness';
import { money } from '../staff/orders/money';
import { createHandovers } from '../staff/orders/takeaway/handover';
import { idleHoldOf } from '../staff/orders/lock/idle-hold';
import '../staff/orders/takeaway/styles';
import { unpaidRequestsOf } from '../staff/orders/unpaid/requests';
import { unpaidBills } from '../staff/orders/unpaid/candidate';

// 03b v1.0.8 §3.4, §8 Pass screen (`/staff/` `#/pass` on a device with a point; W0.6 mounts it; P2). The page's Pass
// live (P1, `passLiveOf`) holds the point's view; the screen draws the station strip and the cards oldest first
// (placed_at), one column in portrait (`pcards--1`, `pstrip--wrap`, IR-18), "No orders at the Pass" when empty.
// Buttons need `run-pass`. P3: per card Hand over (a done line here) and Ready to serve (no open Ready), the Ready
// band ("Ready · time · name", count-up, Undo for 30 s), the card's line (B13, hand-over results), the Hand over sheet,
// Start / Done / Undo on screenless lines (Q-45). P4: the takeover sections above the cards (§3.6) and the
// "{Station} screen is back" toast (Q-56). 02b-tk C3-4 (frame PackerPass): the filter chip by order type (All /
// Dine-in / Takeaway / Parking, order-filter.ts); Takeaway sorted by promise (open-orders, read only while that filter
// is on, takeaway-promises.ts), its first card "Pack next", "Ready by {time}"; a takeaway card's ready button reads
// "Bag ready" (the same MarkReadyToServe and pick sheet, §6.6). P5: the offline warn bar (buttons off), the read-only line (no run-pass),
// the archived point (404 POINT_NOT_FOUND → actions hidden until the next catch-up), the loading skeleton.
// IR-15 (03c §3.5, Q-50, Q-52): 03c's `printed` tag is registered when this module loads (the staff page imports it
// with its routes, before the socket's first catch-up). Its Pass card Reprint runs on ONE transport for the page's
// whole life (`PASS_TRANSPORT`), forwarding to the shell of the mounted Pass (`passShell`, a ref). Leaving the Pass
// or a new staff session (sign-out / sign-in, a new api) never drops it, so 03c's reprinter keeps the command_id of a
// send whose reply was lost and the retry prints once (00 M19). With no Pass mounted it answers like a lost reply and
// `canReprint` is false (no Reprint shown).
// 02b-TK L-CLIENT-1 item 1 (03b v1.0.16 §3.4 R3-B-1, R3-M-5, R3-B-2, R3-M-4, R3-M-10; frames PackerPass, HandoverUndo):
// a pickup card shows its pickup time and station-less lines and follows the hub's whole-order readiness (Bag ready
// only when the whole bag is ready). "Handed to customer" on takeaway / parking cards for a person holding run-pass
// and mark-served: greyed until billing eligibility is known (one open-orders?order_type=all read while such a card
// is visible, actions/customer.ts), "Due — customer pays at counter" on a Due card; the tap checks the whole order
// afresh, then "{identifier} handed to customer · Undo" for 5 s (createHandovers) before one queued MarkServed.
registerPrintSlots();

/** The print transport on the staff session of the current shell (read through `ref` at call time). */
export function passPrintTransport(ref: { current: Pick<Shell, 'api' | 'permissions' | 'me'> | null }): PrintTransport {
  return {
    command: (type, payload, commandId) =>
      ref.current === null ? Promise.resolve({ ok: false, error: { kind: 'network' } }) : ref.current.api.command(type, payload, commandId === undefined ? {} : { commandId }),
    orderTickets: (order_id) =>
      ref.current === null ? Promise.resolve({ ok: false, error: { kind: 'network' } }) : ref.current.api.query(`/queries/order-tickets?order_id=${encodeURIComponent(order_id)}`),
    canReprint: () => ref.current?.permissions.allowed('reprint-ticket') ?? false,
    // IR-19: a 403 hides Reprint for the person it was for, not for the next one on this tablet
    session: () => ref.current?.me?.staff_id ?? null,
  };
}

const passShell: { current: Pick<Shell, 'api' | 'permissions' | 'me'> | null } = { current: null };
const PASS_TRANSPORT = passPrintTransport(passShell);

/**
 * The station commands on the staff session (03b §3.9: `run-pass`), the same shape as the KDS's (KdsApi); a lost reply
 * is sent again with the same command_id (`retrying`, 00 M19).
 */
export function staffKdsApi(api: Shell['api']): KdsApi {
  const send = retrying((type, payload, opts) => api.command(type, payload, opts));
  return {
    startItem: (p) => send('StartItem', p),
    doneItem: (p) => send('DoneItem', p),
    undoDone: (p) => send('UndoDone', p),
    giveMeMore: (p) => send('GiveMeMore', p),
    setLaneState: (p) => send('SetLaneState', p),
  };
}

/**
 * The page's senders (00 M19): one per staff api for the page's whole life, like the print transport and the Pass live,
 * so a command whose reply was lost keeps its command_id across leaving the Pass and opening it again.
 */
const senders = new WeakMap<Shell['api'], { kds: KdsApi; pass: PassApi }>();
export function sendersOf(api: Shell['api']): { kds: KdsApi; pass: PassApi } {
  let s = senders.get(api);
  if (s === undefined) {
    s = { kds: staffKdsApi(api), pass: createPassApi({ command: (type, payload, opts) => api.command(type, payload, opts), query: (path) => api.query(path) }) };
    senders.set(api, s);
  }
  return s;
}

/** QA BUG-17: a station's completion mode from the branch config (a takeover row's Start / Done); null = not known */
function modeOf(shell: Shell, station_id: string): CompletionMode {
  const st = shell.config?.snapshot?.()?.stations.find((x) => x.station_id === station_id) as { completion_mode?: unknown } | undefined;
  const m = st?.completion_mode;
  return m === 'two_tap' || m === 'single_tap' || m === 'auto_done' ? m : null;
}

/** a display tick for the Ready count-up and the Undo times (no hub read) */
const TICK_MS = 1_000;

/** K3's inline row lines and Give me more's line fade on these (display only) */
const BROWSER_TIMERS = { setTimeout: (fn: () => void, ms: number): unknown => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** ⚠️ 03b v1.0.34 KQ19-19 (QA19-19): an approved unpaid hand-over reads "Due Rs 2,923 · approved by Imran" (the name
 *  when this tablet knows it, else "· approved"), never only "customer pays at counter". */
export function dueText(due_minor: number, approved: boolean, by: string | undefined, names: { name(id: string | null): string | null }): string {
  const amount = money(due_minor);
  if (!approved) return fill(t('pass.due_amount'), { amount });
  const name = names.name(by ?? null);
  return name === null ? fill(t('pass.due_approved'), { amount }) : fill(t('pass.due_approved_by'), { amount, name });
}

export function PassScreen() {
  const shell = useShell();
  const pass = passLiveOf(shell);
  const snap = useSyncExternalStore(pass.store.subscribe, pass.store.snapshot);
  useSyncExternalStore(pass.names.subscribe, () => pass.names);
  const { kds, pass: pageApi } = sendersOf(shell.api);
  // the shell object is new on every StaffApp render (its clock tick): only the ref follows it
  useEffect(() => {
    passShell.current = shell;
  });
  // P5: a Pass command answered 404 POINT_NOT_FOUND → the point is archived (until the next catch-up)
  const [archived, setArchived] = useState(false);
  const passApi = useMemo(() => watchPoint(pageApi, () => setArchived(true)), [pageApi]);
  const me = useRef(shell.me);
  const ready = useMemo(() => createReadyActions({ api: passApi, store: pass.store, names: pass.names, me: () => me.current }), [passApi, pass]);
  const doneAt = useRef(new Map<string, number>()).current;
  const [nowMs, setNow] = useState(() => shell.clock.nowMs());
  // ⚠️ 03b v1.0.33 KQ18-5 (QA18-5): a card's message keeps the state of its lines when it was set (`at`)
  const [msgs, setMsgs] = useState<ReadonlyMap<string, { msg: CardMessage; at: string }>>(new Map());
  const shownNow = useRef<PassBag[]>([]);
  const [handed, setHanded] = useState<ReadonlyMap<string, Handed>>(new Map());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<string | null>(null);
  // ⚠️ 03b v1.0.37 KQ21-F1 (QA21 follow-up 1): the cards whose Ready to serve / Bag ready showed at the last render, and
  // when Hand over took that place (by card key). A tap on Hand over within HANDOVER_GUARD_MS (tap-rule.ts, ⚠️ 03b v1.0.43 KQ25-6: 0.8 s) of its appearing where
  // Ready was is the second tap of a double tap on Ready — ignored, as the Undo in Done's place (KQ19-10)
  const readyShown = useRef(new Set<string>());
  const handSince = useRef(new Map<string, number>());
  // ⚠️ 03b v1.0.42 KQ24-7: the earliest moment a guarded Hand over turns live (set while drawing the cards); the screen is
  // redrawn then, so the button is shown inert exactly as long as it ignores taps
  const wakeAt = useRef<number | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // ⚠️ 03b v1.0.45 KR3-8: the cards' motion memory (page life), reset by a catch-up (no motion for what is already there)
  const motion = useMemo(() => motionOf(), []);
  useEffect(() => shell.live.subscribe((msg) => msg.kind === 'catch_up' && motion.reset()), [shell.live, motion]);
  useEffect(() => {
    const at = wakeAt.current;
    if (at === null) return;
    const h = setTimeout(redraw, Math.max(0, at - shell.clock.nowMs()) + 1);
    return () => clearTimeout(h);
  });
  // 03b v1.0.10 §3.4: the order whose Ready pick sheet is open
  const [picking, setPicking] = useState<string | null>(null);
  // ⚠️ 03b v1.0.31 KQ16-1: the part hand-over waits for its confirm
  const [partAsk, setPartAsk] = useState<{ key: string; n: number; all: number; missing: string } | null>(null);
  // ⚠️ 03b v1.0.32 KQ17-2 (QA17-3): a hand over with a line whose ticket is not on paper at a printing station asks first
  const [printAsk, setPrintAsk] = useState<{ key: string; part: boolean } | null>(null);
  // ⚠️ 03b v1.0.17 §8: the bag whose Ask a manager sheet is open (its per-order breakdown)
  const [asking, setAsking] = useState<string | null>(null);
  // 02b-tk C3-4: the filter chip and, while Takeaway is on, the takeaway promises
  // ⚠️ 03b v1.0.43 KQ25-1: kept on this device with the slot map (its scope)
  const [filter, setFilterState] = useState<PassFilter>(readPassFilter);
  const listRef = useRef<HTMLDivElement>(null);
  // ⚠️ 03b v1.0.55 KR4-7, KR4-8 (QA KR-2): a new layout starts at the top of the list, else the screen can stand empty
  const toTop = () => {
    if (listRef.current !== null) listRef.current.scrollTop = 0;
  };
  const setFilter = (f: PassFilter) => {
    writePassFilter(f);
    toTop();
    setFilterState(f);
  };
  const apiRef = useRef(shell.api);
  apiRef.current = shell.api;
  const takeaway = useMemo(() => createTakeawayPromises({ live: shell.live, read: () => apiRef.current.query('/queries/open-orders?order_type=takeaway') }), [shell.live]);
  // ⚠️ 03b v1.0.21 §3.4 (owner 2026-11-28 QA-R3, BUG-5; BR-1): a boosted bag shows the counter's "Ready ~" time on
  // every filter, so the times are read while one is on the screen (All without a boosted bag still reads none)
  const anyBoosted = snap.view !== null && snap.view.orders.some((o) => o.boosted === true && o.pickup_at_ms != null);
  const readTimes = filter === 'takeaway' || anyBoosted;
  // ⚠️ 03b v1.0.22 §3.4a (owner 2026-11-29 QA-R4, R4-1): an open bag (a card with a line not handed over) holds the
  // device idle lock; the hub holds the session itself. Released when the last one leaves or the screen closes.
  const holdIdle = snap.view !== null && snap.view.orders.some((o) => o.lines.some((l) => !l.handed_over));
  useEffect(() => {
    const hold = idleHoldOf(shell.live);
    hold.set(holdIdle);
    return () => hold.set(false);
  }, [holdIdle, shell.live]);
  useEffect(() => {
    if (!readTimes) return;
    takeaway.start();
    return () => takeaway.stop();
  }, [readTimes, takeaway]);
  const promises = useSyncExternalStore(takeaway.subscribe, takeaway.promises);
  // ⚠️ 03b v1.0.20, 02b v1.0.29 §8 (owner 2026-11-28 QA-R2, BUG-12): the counter's time rule on the card
  const times = useSyncExternalStore(takeaway.subscribe, takeaway.times);
  // 02b-TK L-CLIENT-1 item 1: the customer hand-over (03b v1.0.16 §3.4)
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const bills = useMemo(
    () => createBillEligibility({ live: shell.live, read: () => apiRef.current.query('/queries/open-orders?order_type=all'), now: () => shellRef.current.clock.nowMs() }),
    [shell.live],
  );
  const billRead = useSyncExternalStore(bills.subscribe, bills.current);
  // ⚠️ 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §3.7a, OR-7; D2): the page's unpaid hand-over requests and approvals
  const unpaid = unpaidRequestsOf(shell);
  useSyncExternalStore(unpaid.subscribe, unpaid.version);
  useEffect(() => {
    if (billRead !== null) unpaid.seed([...billRead.rows].map(([order_id, r]) => ({ order_id, ...r })));
  }, [billRead, unpaid]);
  const sendRef = useRef<(h: Parameters<Parameters<typeof createHandovers>[0]['send']>[0]) => void>(() => undefined);
  const handovers = useMemo(() => createHandovers({ send: (h) => sendRef.current(h) }), []);
  useEffect(() => handovers.attach(), [handovers]);
  useSyncExternalStore(handovers.subscribe, handovers.version);
  const customer = useMemo(
    () =>
      createCustomerHandover({
        orderView: (id) => shellRef.current.orders.orderView(id),
        bills,
        handovers,
        enqueue: (payload, label) => shellRef.current.enqueue('MarkServed', payload, { label }),
        now: () => shellRef.current.clock.nowMs(),
        utcOffsetMs: shell.clock.utcOffsetMs,
        toast: (text, tone) => shellRef.current.toasts.show({ text, tone }),
        approvedDue: (order_id) => unpaid.approvedDue(order_id),
        onUnpaidRefused: (order_id) => unpaid.refused(order_id),
      }),
    [bills, handovers, shell.clock.utcOffsetMs, unpaid],
  );
  sendRef.current = (h) => void customer.send(h);
  const toastRef = useRef((text: string) => shell.toasts.show({ text, tone: 'ok' }));
  toastRef.current = (text: string) => shell.toasts.show({ text, tone: 'ok' });

  useEffect(() => {
    me.current = shell.me;
  }, [shell.me]);
  // 01d v1.3 §3.13.5 (dl cp7): `#/pass?focus=order:<id>` comes only through the URL, with no tap behind it (a tap on
  // #/pass glows the card in place, pass-place.ts). It glows that card through the tap's own arrival helper
  // (integrator ruling (a): the one glow path; it drops `focus`).
  useEffect(() => {
    const ask = () => {
      const hash = window.location.hash.replace(/^#/, '');
      const route = matchStaffRoute(hash, shell.device.type);
      if (route.name !== 'pass' || route.focus?.kind !== 'order') return;
      const id = route.focus.order_id;
      const card = pass.store.snapshot().view?.orders.find((o) => o.order_id === id);
      void glowOnArrival(hash, route.focus, passOpenedText(id, card === undefined ? '' : identifierText(card.identifier)));
    };
    ask();
    window.addEventListener('hashchange', ask);
    return () => window.removeEventListener('hashchange', ask);
  }, [pass, shell.device.type]);
  // IR-6: a newer Handover of another tablet (or a catch-up) wins over this tablet's older hand-over reply
  useEffect(
    () =>
      shell.live.subscribe((msg) => {
        if (msg.kind === 'catch_up') setHanded(new Map());
        if (msg.kind !== 'event' || msg.event.event_type !== 'Handover') return;
        const p = msg.event.payload;
        const order_id = p['order_id'];
        if (typeof order_id !== 'string') return;
        setHanded((m) => {
          const own = m.get(order_id);
          if (own === undefined || own.handover_id === p['handover_id']) return m;
          const next = new Map(m);
          next.delete(order_id);
          return next;
        });
      }),
    [shell.live],
  );
  useEffect(() => {
    setNow(shell.clock.nowMs());
    const timer = setInterval(() => {
      setNow(shell.clock.nowMs());
      pass.takeovers.prune();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [shell.clock, pass]);
  useEffect(() => {
    passShell.current = shell;
    // the same transport object every time: 03c keeps its reprinter and open command ids (register.ts); the cards
    // drawn before this ran asked 03c with no shell, so they ask again
    registerPrintSlots(PASS_TRANSPORT);
    notifySlots();
    return () => {
      passShell.current = null;
    };
    // mount only: re-registering on each new shell object would churn the slots (shell is read through the ref)
  }, []);

  useSyncExternalStore(pass.takeovers.subscribe, pass.takeovers.version);
  // Q-56: "{Station} screen is back" only when the section still held rows (else the takeover ended quietly)
  useEffect(
    () =>
      pass.takeovers.onEnded((e) => {
        if (e.rows === 0) return;
        const name = pass.store.snapshot().view?.stations.find((st) => st.station_id === e.station_id)?.name ?? '';
        toastRef.current(fill(t('pass.screen_back'), { station: name }));
      }),
    [pass],
  );

  useEffect(() => shell.live.subscribe((msg) => msg.kind === 'catch_up' && setArchived(false)), [shell.live]);

  // §3.4 Bill freshness: one open-orders read while a takeaway / parking card with the action is visible
  const canCustomer = shell.permissions.allowed('run-pass') && shell.permissions.allowed('mark-served') && shell.me !== null && !archived;
  const counterCards = snap.view === null ? [] : ordersFor(snap.view.orders, filter, promises).filter((o) => orderTypeOf(o) !== 'dine_in');
  const wantBills = canCustomer && counterCards.length > 0;
  useEffect(() => {
    if (!wantBills) return;
    bills.start();
    return () => bills.stop();
  }, [wantBills, bills]);
  // a card placed after the last read needs a read issued after it (an absent parking row)
  const newest = counterCards.reduce((n, o) => Math.max(n, o.placed_at), Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (wantBills && billRead !== null && newest > billRead.at) bills.schedule();
  }, [wantBills, billRead, newest, bills]);

  // ⚠️ 03b v1.0.17 §8 (QA design audit, frame PackerPass): the type tabs are ONE row in the top bar, with bag counts
  const allBags = snap.view === null ? [] : bagsOf([...snap.view.orders].sort((a, b) => a.placed_at - b.placed_at));
  const counts = typeCounts(allBags.map((b) => b.card));
  const countKey = PASS_FILTERS.map((f) => (f === 'all' ? allBags.length : counts[f])).join(',');
  const bar = shell.bar;
  // 24 §2, T-12: "Given out" in the head (picture 25), for who runs the Pass; off without the hub
  const [givenOut, setGivenOut] = useState(false);
  const mayRun = shell.permissions.allowed('run-pass') && shell.me !== null && !archived;
  const givenOutButton = mayRun ? (
    <button type="button" className="btn pgiven" data-given-out-open="" disabled={!shell.online} title={shell.online ? undefined : t('tb.offline')} onClick={() => setGivenOut(true)}>
      {t('tb.given_out')}
    </button>
  ) : null;
  useEffect(() => {
    if (bar === undefined) return;
    const n = countKey.split(',').map(Number);
    bar.set(
      <>
        <nav className="seg pfilter pfilter--bar" aria-label={t('pass.filter.label')}>
          {PASS_FILTERS.map((f, i) => (
            <button key={f} type="button" data-filter={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === 'takeaway' && <BagIcon />}
              {t(`pass.filter.${f}`)}
              {/* ⚠️ 03b v1.0.45 KR3-7: a count on every tab, 0 included */}
              <span className="n num">{n[i] ?? 0}</span>
            </button>
          ))}
        </nav>
        {givenOutButton}
      </>,
    );
  }, [bar, filter, countKey, mayRun, shell.online]);
  useEffect(() => (bar === undefined ? undefined : () => bar.set(null)), [bar]);

  // ⚠️ 03b v1.0.40 KQ23-15 (QA21-15, replaces the tap hold of v1.0.33 – v1.0.39): one fixed card height for the screen
  // (2 rows of 3: 6 cards at 1280 × 800), a card that leaves keeps its slot, ⚠️ 03b v1.0.42 KQ24-9: a new card takes the first
  // empty slot and only Tidy compacts (no idle compaction); a filter chip lays out at once
  // ⚠️ 03b v1.0.43 KQ25-1 (QA25-1 MAJOR): the maps live in the grid store (per point, kept on this device), never in this
  // screen: the inbox, an Answer or a reload come back to every card where it was
  const gridId = passGridId(snap.view?.point_id ?? '');
  const slots = useStableSlots(gridId);
  const onTidy = () => {
    toTop();
    tidyGrids(gridId);
  };
  // ⚠️ 03b v1.0.46 KR3-16: the area's columns now (PassGrid measures them; portrait 1)
  const [areaCols, setAreaCols] = useState(4);
  const nowFn = useCallback(() => shell.clock.nowMs(), [shell.clock]);
  const [, gridsChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onGridsChanged(gridsChanged), []);
  // ⚠️ 03b v1.0.43 KQ25-4 (QA25-4): the banners' own strip above the dock; ~~the card height is computed without it~~
  // ⚠️ 03b v1.0.44 KQ26-2 (QA26-2 MAJOR): the band is ALWAYS reserved (empty when nothing shows), so the cards' area never
  // changes height during service and the card height is that area's
  const stripRef = useRef<HTMLDivElement>(null);
  useBannerBand(stripRef, snap.view !== null);
  // ⚠️ 03b v1.0.46 KR3-20: the buzz / sound once something became late (dish, order, ready left waiting), after the draw
  // ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): and once a counter line arrived (the Pass person marks it ready) — the same
  // buzz, its once-per-second rule and its settings (`pass_vibrate`, `pass_sound`)
  useEffect(() => {
    const n = motion.takeBecameLate() + motion.takeCounterArrived();
    if (n > 0) pageBuzz.late(n, buzzSettingsOf(shell.config?.snapshot?.()?.engine_settings));
  });
  const view = snap.view;
  // ⚠️ 03b v1.0.16 §6.16 (R3-M-1), D7: point_view_refresh { view: null } — this tablet's point was retired
  if (view === null) return snap.retired ? <PointRetired /> : <Loading />;
  const allowed = shell.permissions.allowed('run-pass');
  const canRun = allowed && !archived;
  const up = shell.online;
  const orders = [...view.orders].sort((a, b) => a.placed_at - b.placed_at);
  // ⚠️ 03b v1.0.17 §3.4 (owner ruling 2026-11-28 "Pass bag = token"): one card per token, in the filter's order
  const shown = bagsOf(ordersFor(orders, filter, promises));
  // ⚠️ 03b v1.0.40 KQ23-15 (3)–(6): the slots (kept places), the strip and the takeover sections as at the last compaction
  // (5) the filter lays out at once, and so does the Takeaway promise order that the filter's own read brings a moment later
  // ⚠️ 03b v1.0.46 KR3-16 (layout (c)): each card's span (rows past one column's → 2–3 columns) and its estimated height
  // (until PassGrid measures it); a new card takes the first gap it fits (fitsGap), else the first free place
  const refundedOf = (bag: PassBag) => (snap.refunded ?? []).filter((n) => n.order_id !== undefined && bag.orders.some((x) => x.order_id === n.order_id));
  const cols = shell.portrait ? 1 : areaCols;
  const sizes = new Map<string, { span: number; est: number }>();
  for (const bag of shown) {
    const g = cardGroups(bag.card, view.stations, refundedOf(bag));
    const span = cardSpan(g.rowCount, cols);
    const parts = dishColumns(
      g.groups.map((x) => x.rows.length + x.gone.length),
      span,
    );
    const est = estimateHeight(
      parts.map((idx) => ({ headings: idx.length, rows: idx.reduce((n, i) => n + g.groups[i]!.rows.length + g.groups[i]!.gone.length, 0) })),
      { foot: true, msgs: 1 }, // ⚠️ KR3-23: the foot's and the status line's room are kept from the start
    );
    sizes.set(bag.key, { span, est });
  }
  const cardSlots = slots.arrange(
    shown.map((b) => b.key),
    undefined,
    filter === 'takeaway' && promises.size > 0 ? 'takeaway:by-promise' : filter,
    (key, gapKey) => {
      const z = sizes.get(key);
      return z !== undefined && fitsGap(slots.boxes().get(gapKey), z.span, z.est);
    },
  );
  // ⚠️ 03b v1.0.46 KR3-19: no takeover sections any more (the red strip + Start / Done on the cards)
  // ⚠️ 03b v1.0.55 KR4-7: Tidy also when the cards stand in fewer columns than there is room for (upright and back)
  const waiting = Math.max(slots.pending(), spreadable(shown.map((b) => b.key), slots.boxes(), new Map([...sizes].map(([k, z]) => [k, z.span])), cols));
  const onToast = (text: string, tone: 'ok' | 'warn' = 'ok') => shell.toasts.show({ text, tone });
  // ⚠️ 03b v1.0.45 KR3-5 c (dine-in): the branch's ready window (engine_settings.ready_window_ms, the hub default when absent)
  const win = (shell.config?.snapshot?.()?.engine_settings as { ready_window_ms?: unknown } | undefined)?.ready_window_ms;
  const readyWindowMs = typeof win === 'number' ? win : HUB_ENGINE_SETTING_DEFAULTS.ready_window_ms;
  // ⚠️ 03b v1.0.46 KR3-18: every line's fire time (the station plans every staff socket gets); its late times come with it (23 E-11a)
  const chips = allergyChips(shell.config?.snapshot?.());
  const fireAt = new Map<string, number>();
  for (const plan of pass.takeovers.plans().values()) for (const l of plan.lines) fireAt.set(l.order_item_id, l.fire_ms);
  const dueOf = (id: string) => fireAt.get(id) ?? null;
  // ⚠️ 03b v1.0.45 KR3-8: which card animates now (late / ready / new; ≤ 3 at once; none on the first catch-up)
  const counterStations = new Set(view.stations.filter((x) => x.ready_at_once === true).map((x) => x.station_id));
  const oneTap = new Set(view.stations.filter((x) => ['single_tap', 'auto_done'].includes(modeOf(shell, x.station_id) ?? '')).map((x) => x.station_id));
  const motions: ReadonlyMap<string, CardMotion> = motion.step(
    allBags.map((b) => {
      const st = bagState(b, nowMs).state;
      const pr = b.orders.reduce<number | null>((n, x) => {
        const p = promises.get(x.order_id) ?? null;
        return p === null ? n : n === null ? p : Math.max(n, p);
      }, null);
      return {
        key: b.key,
        ready: st === 'ready' || st === 'sent',
        late: cardLate(b.orders, { nowMs, state: st, promiseMs: pr, readyWindowMs, counterStations })?.kind ?? null,
        // ⚠️ KR3-18 / KR3-20: the dishes the ONE rule calls late now (they flash and buzz when they become so)
        // ⚠️ 03b v1.0.48 KQ28-6: the card's counter rows (their arrival buzzes)
        counterRows: b.orders.flatMap((x) => x.lines.filter((l) => counterStations.has(l.station_id)).map((l) => l.order_item_id)),
        back: b.orders.flatMap((x) => x.lines.flatMap((l) => (l.taken_back === undefined || l.handed_over ? [] : [`${l.order_item_id}:${l.taken_back.at}`]))),
        lateRows: b.orders.flatMap((x) =>
          x.lines.filter((l) => {
            const k = dishLate(l, { nowMs, dueAt: dueOf(l.order_item_id), counter: counterStations.has(l.station_id), oneTap: oneTap.has(l.station_id) })?.kind;
            return k === 'dish' || k === 'due_now';
          }).map((l) => l.order_item_id),
        ),
      };
    }),
    shell.clock.nowMs(),
  );
  const flashRows = motion.rows();
  shownNow.current = shown;
  wakeAt.current = null;
  /** a card's messages are kept by its bag key (the order id of a one-order card) */
  const setMsg = (key: string, msg: CardMessage | null | undefined) => {
    const bag = shownNow.current.find((b) => b.key === key);
    const at = bag === undefined ? '' : bagLinesState(bag);
    setMsgs((m) => {
      const next = new Map(m);
      if (msg == null) next.delete(key);
      else next.set(key, { msg, at });
      return next;
    });
  };
  const flag = (key: string, on: boolean) =>
    setBusy((b) => {
      const next = new Set(b);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  /** MarkReadyToServe for one order of a card (`key`: the card's bag key, for its message) */
  const markReady = async (key: string, order_id: string, order_item_ids?: string[]) => {
    if (ready.busy(order_id)) return;
    flag(key, true);
    const r = await ready.markReady(order_id, view.point_id, order_item_ids);
    flag(key, false);
    if (r.busy === true) return;
    setMsg(key, r.message ?? null);
  };
  const undoReady = async (key: string, order_id: string) => {
    const r = await ready.undoReady(order_id, view.point_id);
    if (r.busy === true) return;
    if (r.toast !== undefined) onToast(r.toast, 'warn');
    setMsg(key, r.message ?? null);
  };
  const onHanded = (key: string, order_id: string, h: Handed) => {
    // Q-55: a Ready this Handover made shows this tablet's person
    const person = me.current;
    if (person !== null) {
      pass.names.remember(person.staff_id, person.name);
      pass.store.claimHandover(h.handover_id, person.staff_id);
    }
    setHanded((m) => new Map(m).set(order_id, h));
    setMsg(key, null);
    if (h.left === 0) onToast(fill(t('pass.handed'), { name: h.name }));
  };
  // ⚠️ v1.0.17: the Hand over list is the whole bag's (its key); ⚠️ 03b v1.0.46 KR3-17: drawn inside that card
  const askBag = asking === null ? undefined : shown.find((b) => b.key === asking);
  const pickBag = picking === null ? undefined : shown.find((b) => b.key === picking);
  const tapCustomer = async (bag: PassBag, part = false, anyway = false) => {
    const o = bag.card;
    const type = orderTypeOf(o);
    if (type === 'dine_in' || busy.has(`c:${bag.key}`)) return;
    if (!anyway && o.lines.some((l) => !l.handed_over && l.stage === 'done' && notOnPaper(l))) {
      setPrintAsk({ key: bag.key, part });
      return;
    }
    flag(`c:${bag.key}`, true);
    // ⚠️ 03b v1.0.17 §3.4: one tap hands over every order of the token (each checked, one Undo, one MarkServed each)
    // ⚠️ 03b v1.0.33 KQ18-21 (QA18-21): a part hand-over's toast names the part — "Token 5 · 1 of 2 handed to customer",
    // never "Token 5 handed to customer" while the Beef Nihari stays on the Pass
    const cnt = bag.orders.map(doneCount).reduce((a, x) => ({ n: a.n + x.n, all: a.all + x.all }), { n: 0, all: 0 });
    const ident = part && cnt.n < cnt.all ? fill(t('pass.ident_part'), { identifier: customerIdent(o), n: String(cnt.n), all: String(cnt.all) }) : customerIdent(o);
    const r = await customer.tap(bag.orders, type === 'delivery' ? 'takeaway' : type, ident, part); // D-5: the counter steps as before
    flag(`c:${bag.key}`, false);
    if (r.kind === 'refused') setMsg(bag.key, { text: r.text, tone: 'warn' });
    else if (r.kind === 'offline') setMsg(bag.key, { text: t('pass.offline_counter'), tone: 'warn' });
    else if (r.kind === 'gone') setMsg(bag.key, { text: t('pass.gone'), tone: 'mute' });
    else setMsg(bag.key, null);
  };
  const lastCustomer = handovers.pending().at(-1) ?? null;
  const pendingCustomer = new Set(handovers.pending().map((h) => h.token_key));
  // 03b v1.0.10 §3.4 (STAB-2): every pending line done → one tap (per order of the bag); else the pick sheet
  // ⚠️ 03b v1.0.31 KQ16-1 (QA16-2, owner ruling 9 Dec): only when every line is done — never the "What is ready?" pick
  const tapReady = (bag: PassBag) => {
    const pending = bagPending(bag);
    if (pending.every((p) => p.lines.every((l) => l.stage === 'done'))) for (const p of pending) void markReady(bag.key, p.order.order_id);
  };


  return (
    <main className={lastCustomer !== null ? 'pass pass--undo' : 'pass'}>
      {/* the station strip only where it carries something (lanes to switch, a dark station); "no screen" is on the cards (v1.0.17 §8)
          ⚠️ 03b v1.0.40 KQ23-15 (6): it appears or leaves only when the grid compacts (it would push every card) */}
      {/* ⚠️ 03b v1.0.45 KR3-6: the station line is always there (one fixed height): the offline strip, no screen, own screens, lanes */}
      {/* ⚠️ 03b v1.0.45 KR3-12: always drawn (one fixed height), Tidy at its end only while something would move */}
      <StationStrip stations={view.stations} api={canRun ? kds : null} up={up} wrap={shell.portrait} tidy={{ n: waiting, onTidy }} more={canRun ? { api: kds, timers: BROWSER_TIMERS } : null} />
      {/* outside the StaffApp shell (no top bar slot) the tabs stay on the screen */}
      {bar === undefined && (
        <div className="seg pfilter" role="group" aria-label={t('pass.filter.label')}>
          {PASS_FILTERS.map((f) => (
            <button key={f} type="button" data-filter={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`pass.filter.${f}`)}
              <span className="n num">{f === 'all' ? allBags.length : counts[f]}</span>
            </button>
          ))}
        </div>
      )}
      {bar === undefined && givenOutButton}
      <div className="pscroll" ref={listRef}>
        {shown.length === 0 ? (
          <div className="empty empty--pass">
            <Ring size={96} pct={100} tone="ok">
              <svg className="ico ico--36" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 11h18" />
                <path d="M5 11V7a7 7 0 0 1 14 0v4" />
                <path d="M12 3v1" />
                <path d="M4 15h16" />
                <path d="M6 15v5" />
                <path d="M18 15v5" />
              </svg>
            </Ring>
            <b>{filter === 'all' ? t('pass.empty') : t(`pass.empty.${filter}`)}</b>
            <span>{t('pass.empty_sub')}</span>
          </div>
        ) : (
          <PassGrid
            reserve
            className={shell.portrait ? 'pcards pcards--1 pcards--c' : 'pcards pcards--c'}
            slots={cardSlots}
            sizes={sizes}
            store={slots}
            {...(shell.portrait ? { cols: 1 } : {})}
            now={nowFn}
            onCols={setAreaCols}
            card={(slotKey, span) => {
              const i = shown.findIndex((b) => b.key === slotKey);
              if (i < 0) return null;
              const bag = shown[i]!;
              const o = bag.card;
              const key = bag.key;
              const state = bagState(bag, nowMs).state;
              const type = orderTypeOf(o);
              const counter = type !== 'dine_in';
              // ⚠️ 12 v1.6 (QA round 2, bugs 29, 32; 12 P-2 + DR-8, 03b v1.0.49 P-2): a delivery bag keeps the takeaway bag
              // steps (Bag ready, the Pass→staff Hand over) but has no counter customer: its PAID / NOT PAID / CASH AT DOOR
              // mark (PassCard) never blocks, so no Due panel ("Pays at counter"), no Ask a manager and no "Handed to
              // customer" — the rider's dispatch serves it (K-1)
              const delivery = o.identifier.kind === 'delivery';
              // ⚠️ 03b v1.0.16 §3.4 (R3-M-5): a pickup card's Bag ready follows the whole-order summary
              const bagOk = bagPickupOk(bag, nowMs);
              const pending = bagPending(bag);
              const buttons: ReactNode[] = [];
              // ⚠️ 03b v1.0.45 KR3-4 (design `Final`, `States-round1` 4–7): ONE main button, green, only when it can act —
              // Ready to serve / Bag ready once every line is done (KQ16-1's rule; never "{n} of {all} ready" disabled), then
              // Handed to customer (counter, paid or approved) or Hand over (dine-in). An unpaid takeaway shows the Due panel
              // + Ask a manager in its place. Offline every button is off (P5). Nothing dead or greyed otherwise.
              // ⚠️ 03b v1.0.10 §3.4: Bag ready also with an open Ready while lines not in it are left
              // ⚠️ 03b v1.0.19 §8: never on a takeaway / parking bag already marked ready (`sent`)
              const bagging = canRun && bagOk && pending.length > 0 && state !== 'none' && !(counter && state === 'sent');
              const anyDone = pending.some((p) => p.lines.some((l) => l.stage === 'done'));
              const cnt = bag.orders.map(doneCount).reduce((a, x) => ({ n: a.n + x.n, all: a.all + x.all }), {
                n: 0,
                all: 0,
              });
              const allDone = cnt.n === cnt.all;
              const readyShows = bagging && anyDone && allDone;
              if (readyShows) {
                const b = busy.has(key);
                buttons.push(
                  <button key="ready" type="button" className={b ? 'btn btn--ready btn--main busy' : 'btn btn--ready btn--main'} aria-busy={b} disabled={!up} onClick={() => tapReady(bag)}>
                    {counter ? <BagIcon /> : <PassIcon name="tick" />}
                    {t(counter ? 'pass.bag_ready' : 'pass.mark_ready')}
                  </button>,
                );
              }
              // ⚠️ 03b v1.0.17 §3.4: the bag's billing — every order paid or approved; ⚠️ 02b v1.0.27: one Due per BILL
              const each =
                counter && canCustomer && !delivery
                  ? bag.orders.map((x) => ({
                      order: x,
                      e: eligibilityOf(
                        billRead,
                        {
                          order_id: x.order_id,
                          order_type: type === 'delivery' ? 'takeaway' : type, // D-5: eligibility as before
                          placed_at: x.placed_at,
                        },
                        unpaid.approvedDue(x.order_id),
                      ),
                    }))
                  : [];
              const billDue = new Map<string, number>();
              for (const { order, e } of each) if (e.state === 'due') billDue.set(billRead?.rows.get(order.order_id)?.bill?.key ?? order.order_id, e.due_minor);
              const askBills = each.length === 0 ? [] : unpaidBills(bag.orders.map((x) => x.order_id), (id) => billRead?.rows.get(id), (id) => unpaid.approvedDue(id));
              const merged: Eligibility =
                each.length === 0 || each.some((x) => x.e.state === 'unknown')
                  ? { state: 'unknown' }
                  : each.every((x) => x.e.state === 'paid')
                    ? { state: 'paid' }
                    : {
                        state: 'due',
                        due_minor: [...billDue.values()].reduce((n, d) => n + d, 0),
                        approved: askBills.length === 0,
                      };
              // a tap already in flight / its 5 s Undo: the button stays, off (it does not vanish under the finger)
              const custPending = bag.orders.some((x) => pendingCustomer.has(x.order_id)) || busy.has(`c:${key}`);
              const cust =
                canCustomer && counter && !delivery
                  ? customerButton({
                      up,
                      localDone: o.lines.every((l) => l.handed_over || l.stage === 'done'),
                      pickupOk: bagOk,
                      eligibility: merged,
                      pending: custPending,
                    })
                  : null;
              // ⚠️ KR3-4: an unpaid (not approved) takeaway — the Due panel and Ask a manager in the main button's place
              const duePanel = cust !== null && merged.state === 'due' && !merged.approved;
              // ⚠️ 03b v1.0.31 KQ16-1: the customer takes part of the bag — "Hand over 1 of 2 · Paye missing", confirmed
              if (cust !== null && !duePanel && !allDone && cnt.n > 0) {
                const names = new Map<string, number>();
                for (const x of bag.orders) for (const l of x.lines) if (!l.handed_over && l.stage !== 'done') names.set(l.item_name, (names.get(l.item_name) ?? 0) + 1);
                const missing = [...names].map(([name, n]) => (n > 1 ? piece(`${n} × ${name}`) : name)).join(', ');
                const partOk =
                  cust.enabled || (up && (merged.state === 'paid' || (merged.state === 'due' && merged.approved)) && !bag.orders.some((x) => pendingCustomer.has(x.order_id)) && !busy.has(`c:${key}`));
                if (partOk)
                  buttons.push(
                    <button key="part" type="button" className="btn btn--part btn--quiet" data-part-handover="" onClick={() => setPartAsk({ key, n: cnt.n, all: cnt.all, missing })}>
                      {fill(t('pass.part_handover'), {
                        n: String(cnt.n),
                        all: String(cnt.all),
                        missing,
                      })}
                    </button>,
                  );
              }
              const asks: AskItem[] = askBills.map((b) => ({ order_id: b.order_ids[0]!, due_minor: b.due_minor, ident: customerIdent(bag.card), addition: b.addition }));
              // the Pass→staff Hand over (§3.5), for the whole token (one Handover per order with done lines)
              const toHand = canRun && bag.orders.some((x) => doneToHand(x).length > 0);
              // ⚠️ 03b v1.0.19 §8: Handed to customer only on a bag marked ready (or all done where nobody here can bag it)
              // ⚠️ KR3-4: shown only while it can act (offline: shown off, as every button)
              if (cust !== null && !duePanel && !bagging && (state === 'sent' || state === 'ready') && (cust.enabled || !up || custPending))
                buttons.push(
                  <button key="customer" type="button" className="btn btn--customer btn--main" disabled={!cust.enabled} onClick={() => void tapCustomer(bag)}>
                    <PassIcon name="hand" />
                    {t('pass.handed_to_customer')}
                  </button>,
                );
              const handMain = toHand && !counter && !bagging;
              const handCls = handMain ? 'btn btn--hand btn--main' : counter ? 'btn btn--icon btn--hand btn--quiet pc__ib2 pc__ib2--sm' : 'btn btn--icon btn--hand pc__ib2';
              const bagDone = bag.orders.every((x) => x.lines.every((l) => l.handed_over || l.stage === 'done'));
              // ⚠️ 03b v1.0.37 KQ21-F1: Hand over just took Ready's place → its guard starts now; gone → cleared
              if (!handMain) handSince.current.delete(key);
              else if (readyShown.current.has(key) && !handSince.current.has(key)) handSince.current.set(key, shell.clock.nowMs());
              if (readyShows) readyShown.current.add(key);
              else readyShown.current.delete(key);
              // ⚠️ 03b v1.0.42 KQ24-7 / v1.0.43 KQ25-6: the one tap rule, shown disabled for exactly as long as the guard
              const since = handSince.current.get(key) ?? null;
              const handGuarded = guarded(since, shell.clock.nowMs(), 'handover');
              const end = guardEnd(since, shell.clock.nowMs(), 'handover');
              if (end !== null && (wakeAt.current === null || end < wakeAt.current)) wakeAt.current = end;
              const handBlocked = counter && state !== 'sent' && !bagDone;
              const handOff = !up || handBlocked || handGuarded;
              const tapHand = () => {
                if (handGuarded) return;
                setSheet(key);
              };
              // ⚠️ KR3-4: the counter's small staff Hand over shows only while it can act; dine-in's main one as before
              if (toHand && (handMain || !handBlocked))
                buttons.push(
                  <button key="hand" type="button" className={handCls} title={t('pass.hand_over')} disabled={handOff} onClick={tapHand}>
                    <PassIcon name="hand" />
                    {handMain ? t('pass.hand_over') : <span className="sr">{t('pass.hand_over')}</span>}
                  </button>,
                );
              // ⚠️ 03b v1.0.45 KR3-5: the card's late state, from the ONE rule (marks.ts cardLate)
              const promise = bag.orders.reduce<number | null>((n, x) => {
                const p = promises.get(x.order_id) ?? null;
                return p === null ? n : n === null ? p : Math.max(n, p);
              }, null);
              const late = cardLate(bag.orders, {
                nowMs,
                state,
                promiseMs: promise,
                readyWindowMs,
                counterStations,
              });
              // the Ready's Undo (30 s) in the status strip; ⚠️ 03b v1.0.30 KQ15-2: a part Ready reads "{n} of {all} ready"
              // ⚠️ 03b v1.0.42 KQ24-15: only a Ready with a dish of it still here (openReady)
              const opens = bag.orders.flatMap((x) => {
                const r = openReady(x);
                return r === null ? [] : [{ x, r }];
              });
              const readies = (state === 'sent' ? opens : opens.filter((y) => y.r !== 'whole')).map((y) => y.x);
              const last = readies.reduce<(typeof readies)[number] | null>((a, x) => (a === null || x.ready!.at > a.ready!.at ? x : a), null);
              const whole = last === null ? null : readyBand(last.ready!, nowMs, shell.clock.utcOffsetMs, pass.names);
              const part = state === 'sent' ? null : opens.reduce((n, y) => (y.r === 'whole' ? n : { n: n.n + y.r.n, all: n.all + y.r.all }), { n: 0, all: 0 });
              const undoable = readies.filter((x) => readyBand(x.ready!, nowMs, shell.clock.utcOffsetMs, pass.names).undoLeft !== null && !x.lines.some((l) => l.handed_over));
              const h = bag.orders.map((x) => ({ x, h: handed.get(x.order_id) })).find((y) => y.h !== undefined);
              // ⚠️ 03b v1.0.33 KQ18-5: a card's error / notice clears when its lines' state changes
              const kept = msgs.get(key);
              const msg = (kept !== undefined && kept.at === bagLinesState(bag) ? kept.msg : null) ?? (h === undefined ? null : handedLine(h.h!, h.x));
              const boostedBag = bag.orders.some((x) => x.boosted === true);
              const timeRows = filter === 'takeaway' || boostedBag ? bag.orders.flatMap((x) => { const r = times.get(x.order_id); return r === undefined ? [] : [r]; }) : [];
              const counted = timeRows.length === bag.orders.length ? counterTimeOf(timeRows) : null;
              // ⚠️ 03b v1.0.21 (QA-R3, BUG-5): off the Takeaway filter only the boosted time shows
              const counterTime = filter === 'takeaway' || counted?.kind === 'planned' ? counted : null;
              const struck =
                counterTime?.kind === 'planned' ? timeRows.reduce<number | null>((n, r) => (r.promise_ms === null ? n : n === null ? r.promise_ms : Math.max(n, r.promise_ms)), null) : null;
              const shownPromise = filter === 'takeaway' ? promise : null;
              // ⚠️ KR3-3: " · Paid" / " · Unpaid" (a takeaway once its bill read knows; a billed dine-in order "Paid")
              const paidMark: 'paid' | 'unpaid' | null = counter
                ? merged.state === 'paid'
                  ? 'paid'
                  : merged.state === 'due'
                    ? 'unpaid'
                    : bag.orders.every((x) => x.paid === true)
                      ? 'paid'
                      : null
                : o.paid === true || o.lines.some((l) => l.paid === true)
                  ? 'paid'
                  : null;
              const readyAt = state === 'sent' ? bag.orders.reduce<number | null>((n, x) => (x.ready === null ? n : n === null ? x.ready.at : Math.max(n, x.ready.at)), null) : null;
              const approvedDue = cust?.due === true && merged.state === 'due' && merged.approved;
              const footNode =
                // ⚠️ KR3-4: Bag ready (the kitchen's step) first; then, unpaid, the Due panel in the hand-over's place
                duePanel && merged.state === 'due' && !readyShows ? (
                  <div className="pc__duep" data-due="">
                    <span className="pc__duet">
                      <b>
                        <Num text={t('pass.r3.due')} slot="{amount}" value={money(merged.due_minor)} />
                      </b>
                      <small>{t('pass.r3.pays_at_counter')}</small>
                    </span>
                    {asks.length > 0 && <AskChip items={asks} onOpen={() => setAsking(key)} onChanged={() => bills.schedule()} />}
                  </div>
                ) : buttons.length > 0 ? (
                  <>
                    {buttons}
                    {late?.kind === 'waiting' && (
                      <span
                        className="pc__lt pc__lt--foot c-warn"
                        data-late-mark="waiting"
                        aria-label={fill(t('pass.r3.waiting_pass'), {
                          n: String(late.minutes),
                        })}
                      >
                        <PassIcon name="plate" />
                        <span>{fill(t('pass.r3.min'), { n: String(late.minutes) })}</span>
                      </span>
                    )}
                  </>
                ) : late?.kind === 'waiting' ? (
                  <span
                    className="pc__lt pc__lt--foot c-warn"
                    data-late-mark="waiting"
                    aria-label={fill(t('pass.r3.waiting_pass'), {
                      n: String(late.minutes),
                    })}
                  >
                    <PassIcon name="plate" />
                    <span>{fill(t('pass.r3.min'), { n: String(late.minutes) })}</span>
                  </span>
                ) : null;
              return (
                <PassCard
                  key={key}
                  order={o}
                  orders={bag.orders.map((x) => x.order_id)}
                  state={state}
                  stations={view.stations}
                  pointId={view.point_id}
                  next={filter === 'takeaway' && i === 0 && state !== 'sent'}
                  readyBy={counterTime?.at ?? shownPromise}
                  readyPlanned={counterTime?.kind === 'planned'}
                  struckPromise={struck}
                  nowMs={nowMs}
                  late={late}
                  paid={paidMark}
                  readyAt={readyAt}
                  readyTitle={whole?.text ?? null}
                  refunded={refundedOf(bag)}
                  motion={motions.get(key) ?? null}
                  span={span}
                  reprint={!archived}
                  allergyChips={chips}
                  oneTap={oneTap}
                  dueOf={dueOf}
                  flashRows={flashRows}
                  picker={
                    sheet === key ? (
                      <HandOverSheet
                        variant="card"
                        order={bag.card}
                        orders={bag.orders}
                        pointId={view.point_id}
                        api={passApi}
                        up={up}
                        onClose={() => setSheet(null)}
                        onHanded={(h, order_id) => onHanded(key, order_id, h)}
                        onGone={(m) => setMsg(key, m)}
                      />
                    ) : null
                  }
                  utcOffsetMs={shell.clock.utcOffsetMs}
                  up={up}
                  onToast={onToast}
                  canRun={canRun}
                  doneAt={doneAt}
                  foot={footNode}
                  lineActions={
                    canRun
                      ? // ⚠️ 03b v1.0.45 KR3-1: the pills rowView decided (waiting: Start + Done, any station; cooking: Done; Undo)
                        (l, parts, end) => (
                          <ScreenlessActions
                            line={l}
                            parts={parts}
                            api={kds}
                            up={up}
                            nowMs={nowMs}
                            clock={() => shell.clock.nowMs()}
                            doneAt={doneAt}
                            onMessage={(m) => setMsg(key, m)}
                            notOnPaper={notOnPaper}
                            utcOffsetMs={shell.clock.utcOffsetMs}
                            mode={modeOf(shell, l.station_id)}
                            show={end.kind === 'start' || end.kind === 'done' || end.kind === 'undo' ? end.kind : null}
                            ready={end.kind === 'done' && end.ready === true}
                          />
                        )
                      : undefined
                  }
                  band={
                    <>
                      {whole !== null && (part !== null || (canRun && undoable.length > 0 && whole.undoLeft !== null)) && (
                        <div className="pc__rdy">
                          {/* ⚠️ KR3-4: a part Ready says "{n} of {all} ready" (KQ15-2); the whole one is "Ready h:mm" in the head */}
                          {part !== null && (
                            <span>
                              {fill(t('pass.part_ready'), {
                                n: String(part.n),
                                all: String(part.all),
                              })}
                            </span>
                          )}
                          {/* B10, §3.5: Undo goes after 30 s or after any hand-over of this order here */}
                          {canRun && undoable.length > 0 && whole.undoLeft !== null && (
                            <button type="button" className="btn pl__pill btn--undo" disabled={!up} onClick={() => undoable.forEach((x) => void undoReady(key, x.order_id))}>
                              <PassIcon name="undo" />
                              {/* the word and its m:ss as two runs: in Urdu the time keeps its gap and reads left to right */}
                              <span>
                                {t('pass.undo_ready').split('{time}')[0]}
                                <span className="num" dir="ltr">
                                  {whole.undoLeft}
                                </span>
                                {t('pass.undo_ready').split('{time}')[1]}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                      {approvedDue && merged.state === 'due' && (
                        <div className="pc__msg c-mute pc__dueok">
                          <span className="pc__due">
                            {dueText(
                              merged.due_minor,
                              true,
                              bag.orders.map((x) => unpaid.approvedBy(x.order_id)).find((id) => id !== undefined),
                              pass.names,
                            )}
                          </span>
                        </div>
                      )}
                      {msg !== null && (
                        <div className={`pc__msg pc__act c-${msg.tone}`}>
                          <span>{msg.text}</span>
                        </div>
                      )}
                    </>
                  }
                />
              );
            }}
          />
        )}
      </div>
      {printAsk !== null && (
        <PassConfirm
          title={t('pass.unprinted.title')}
          body={t('pass.unprinted.body_handover')}
          confirmLabel={t('pass.unprinted.handover')}
          tone="plain"
          onCancel={() => setPrintAsk(null)}
          onConfirm={() => {
            const bag = shown.find((b) => b.key === printAsk.key);
            setPrintAsk(null);
            if (bag !== undefined) void tapCustomer(bag, printAsk.part, true);
          }}
        />
      )}
      {/* ⚠️ 03b v1.0.32 KQ17-3 (QA17-10): the staff page's own dialog (the kit's .pos-dialog is not loaded on /staff/) */}
      {partAsk !== null && (
        <PassConfirm
          title={fill(t('pass.part_handover_title'), { n: String(partAsk.n), all: String(partAsk.all) })}
          body={fill(t('pass.part_handover_body'), { missing: partAsk.missing })}
          confirmLabel={fill(t('pass.part_handover_title'), { n: String(partAsk.n), all: String(partAsk.all) })}
          onCancel={() => setPartAsk(null)}
          onConfirm={() => {
            const bag = shown.find((b) => b.key === partAsk.key);
            setPartAsk(null);
            if (bag !== undefined) void tapCustomer(bag, true);
          }}
        />
      )}
      {/* ⚠️ 03b v1.0.42 KQ24-2 (QA24-2): the bag's pickers / sheets in the page layer, never inside a card */}
      {pickBag !== undefined && (
        <CardLayer>
          <ReadySheet
            order={pickBag.card}
            pending={bagPending(pickBag).flatMap((p) => p.lines)}
            bag={orderTypeOf(pickBag.card) !== 'dine_in'}
            up={up}
            onClose={() => setPicking(null)}
            onConfirm={(ids) => {
              setPicking(null);
              // one MarkReadyToServe per order of the bag, with that order's ticked lines
              for (const p of bagPending(pickBag)) {
                const mine = p.lines.map((l) => l.order_item_id).filter((x) => ids.includes(x));
                if (mine.length > 0) void markReady(pickBag.key, p.order.order_id, mine);
              }
            }}
          />
        </CardLayer>
      )}
      {/* ⚠️ 03b v1.0.45 KR3-11: the dock's items sit in the band's end lane (pass-r3.css), so the band is the one reserved
          bottom row; KR3-12: Tidy moved to the station strip */}
      {/* ⚠️ 03b v1.0.40 KQ23-15 (6), KQ23-5: the bottom dock — reserved, fixed height, so nothing in it ever pushes or
          covers a card: Offline, the read-only / archived lines, the Refunded notice, the "handed to customer · Undo" bar,
          and Tidy (lays the grid out now; enabled while something waits) */}
      {/* ⚠️ 03b v1.0.43 KQ25-4: the alert stack, the warning row and the toast sit here (banner-strip.ts), never over a card */}
      {/* ⚠️ 03b v1.0.44 KQ26-2: always drawn, one fixed row (banner-strip.ts BAND_H): what shows in it never resizes the cards' area */}
      <div className="pbanners" ref={stripRef} data-banner-strip="" aria-hidden="true" />
      <div className="pdock" data-dock="">
        <div className="pdock__items">
          {!up && <Offline />}
          {archived ? <PointArchived /> : !allowed && <ReadOnly />}
          {/* ⚠️ 03b v1.0.29 KQ14-1, v1.0.40 KQ23-5: lines a return closed — "don't cook" / "don't serve · set aside" until OK */}
          {snap.refunded !== undefined && snap.refunded.length > 0 && <RefundedNotes notes={snap.refunded} onOk={() => pass.store.dismissRefunded()} />}
          {lastCustomer !== null && (
            <div className="tk-toast tk-toast--ok pass-undo" role="status">
              {/* ⚠️ 03b v1.0.33 KQ18-21: the text before the last " · " (a part's identifier has its own " · "), then the Undo */}
              <span>{undoParts(fill(t('pass.handed_undo'), { identifier: lastCustomer.ident }))[0]}</span>
              <button type="button" className="tk-btn" onClick={() => handovers.undo(lastCustomer.id)}>
                {undoParts(fill(t('pass.handed_undo'), { identifier: lastCustomer.ident }))[1] ?? t('t.undo')}
              </button>
            </div>
          )}
        </div>
      </div>
      {givenOut && <GivenOutSheet onClose={() => setGivenOut(false)} />}
      {askBag !== undefined && (
        <CardLayer>
          <AskSheet
            ident={customerIdent(askBag.card)}
            items={unpaidBills(askBag.orders.map((x) => x.order_id), (id) => billRead?.rows.get(id), (id) => unpaid.approvedDue(id)).map((b) => ({ order_id: b.order_ids[0]!, due_minor: b.due_minor, ident: customerIdent(askBag.card), addition: b.addition }))}
            onClose={() => setAsking(null)}
            onChanged={() => bills.schedule()}
          />
        </CardLayer>
      )}
    </main>
  );
}

/** ⚠️ 03b v1.0.30 KQ15-2: "Ready · 5:28 PM · Kashif" → "1 of 5 ready · 5:28 PM · Kashif" */
/** "{identifier} handed to customer · Undo" → [the toast's words, the Undo word]: split at the LAST " · " */
function undoParts(text: string): [string, string | undefined] {
  const i = text.lastIndexOf(' · ');
  return i < 0 ? [text, undefined] : [text.slice(0, i), text.slice(i + 3)];
}

/** the bag glyph of the Takeaway tab and Bag ready */
function BagIcon() {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 8h14l-1.2 12.5H6.2z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
    </svg>
  );
}

/** "{before}<num>{value}</num>{after}" — one number in a sentence, LTR inside Urdu */
function Num({ text, value, slot }: { text: string; value: string; slot: string }) {
  const [before, after = ''] = text.split(slot);
  return (
    <>
      {before}
      <span className="num">{value}</span>
      {after}
    </>
  );
}
