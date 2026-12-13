import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { RefundedNotes } from '../kds/station/RefundedNotes';
import { t } from '../../i18n';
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
import { PassCard } from './cards/PassCard';
import { passRounds } from './cards/parts';
import { Loading, Offline } from './states/Offline';
import { PointArchived, watchPoint } from './states/PointArchived';
import { PointRetired } from './states/PointRetired';
import { ReadOnly } from './states/ReadOnly';
import { TakeoverSection } from './takeover/TakeoverSection';
import { StationStrip } from './cards/StationStrip';
import { registerPrintSlots, type PrintTransport } from '../print/register';
import { passLiveOf } from './live';
import { onGridsChanged, PASS_GRID, passGridId, pendingGrids, tidyGrids, useFixedGrid, useStableSlots } from '../kds/fixed-grid';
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
import { bagLate, bagPending, bagPickupOk, bagLinesState, bagState, bagsOf, type PassBag } from './bags';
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
  const setFilter = (f: PassFilter) => {
    writePassFilter(f);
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
  useEffect(() => {
    if (bar === undefined) return;
    const n = countKey.split(',').map(Number);
    bar.set(
      <nav className="seg pfilter pfilter--bar" aria-label={t('pass.filter.label')}>
        {PASS_FILTERS.map((f, i) => (
          <button key={f} type="button" data-filter={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'takeaway' && <BagIcon />}
            {t(`pass.filter.${f}`)}
            {f !== 'all' && (n[i] ?? 0) > 0 && <span className="n num">{n[i]}</span>}
          </button>
        ))}
      </nav>,
    );
  }, [bar, filter, countKey]);
  useEffect(() => (bar === undefined ? undefined : () => bar.set(null)), [bar]);

  // ⚠️ 03b v1.0.40 KQ23-15 (QA21-15, replaces the tap hold of v1.0.33 – v1.0.39): one fixed card height for the screen
  // (2 rows of 3: 6 cards at 1280 × 800), a card that leaves keeps its slot, ⚠️ 03b v1.0.42 KQ24-9: a new card takes the first
  // empty slot and only Tidy compacts (no idle compaction); a filter chip lays out at once
  // ⚠️ 03b v1.0.43 KQ25-1 (QA25-1 MAJOR): the maps live in the grid store (per point, kept on this device), never in this
  // screen: the inbox, an Answer or a reload come back to every card where it was
  const gridId = passGridId(snap.view?.point_id ?? '');
  const slots = useStableSlots(gridId);
  const tkSlots = useStableSlots(`${gridId}/takeovers`); // ⚠️ 03b v1.0.40 KQ23-15 (6): the takeover sections' places
  const [, gridsChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onGridsChanged(gridsChanged), []);
  // ⚠️ 03b v1.0.43 KQ25-4 (QA25-4): the banners' own strip above the dock; ~~the card height is computed without it~~
  // ⚠️ 03b v1.0.44 KQ26-2 (QA26-2 MAJOR): the band is ALWAYS reserved (empty when nothing shows), so the cards' area never
  // changes height during service and the card height is that area's
  const stripRef = useRef<HTMLDivElement>(null);
  useBannerBand(stripRef, snap.view !== null);
  const gridRef = useFixedGrid(shell.portrait ? PASS_GRID.portrait : PASS_GRID.landscape, (grid) => grid.parentElement ?? grid);
  const view = snap.view;
  // ⚠️ 03b v1.0.16 §6.16 (R3-M-1), D7: point_view_refresh { view: null } — this tablet's point was retired
  if (view === null) return snap.retired ? <PointRetired /> : <Loading />;
  const allowed = shell.permissions.allowed('run-pass');
  const canRun = allowed && !archived;
  const up = shell.online;
  const orders = [...view.orders].sort((a, b) => a.placed_at - b.placed_at);
  const rounds = passRounds(orders); // ⚠️ 03b v1.0.13 §3.4 (STAB-6): the point's round tags, oldest card first
  // ⚠️ 03b v1.0.17 §3.4 (owner ruling 2026-11-28 "Pass bag = token"): one card per token, in the filter's order
  const shown = bagsOf(ordersFor(orders, filter, promises));
  // ⚠️ 03b v1.0.40 KQ23-15 (3)–(6): the slots (kept places), the strip and the takeover sections as at the last compaction
  // (5) the filter lays out at once, and so does the Takeaway promise order that the filter's own read brings a moment later
  const cardSlots = slots.arrange(shown.map((b) => b.key), undefined, filter === 'takeaway' && promises.size > 0 ? 'takeaway:by-promise' : filter);
  const stripOn = slots.settled('strip', view.stations.some((st) => st.dark || st.lanes.lane_count > 1));
  // ⚠️ 03b v1.0.40 KQ23-15 (6): the takeover sections go under the cards: a new one shows at once (it moves no card), one
  // that ended keeps its empty place until the tidy (the sections under it stay put)
  const takeoverSlots = tkSlots.arrange([...pass.takeovers.stores().keys()]);
  // ⚠️ KQ25-1: the takeover sections' own rows count too (their grids under this point's), and Tidy lays them out as well
  const waiting = slots.pending() + tkSlots.pending() + pendingGrids(`${gridId}/takeover`);
  const onToast = (text: string, tone: 'ok' | 'warn' = 'ok') => shell.toasts.show({ text, tone });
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
  // ⚠️ v1.0.17: the Hand over sheet is the whole bag's (its key)
  const openBag = sheet === null ? undefined : shown.find((b) => b.key === sheet);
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
    const r = await customer.tap(bag.orders, type, ident, part);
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
      {stripOn && (
        <StationStrip stations={view.stations} api={canRun ? kds : null} up={up} wrap={shell.portrait} />
      )}
      {/* outside the StaffApp shell (no top bar slot) the tabs stay on the screen */}
      {bar === undefined && (
        <div className="seg pfilter" role="group" aria-label={t('pass.filter.label')}>
          {PASS_FILTERS.map((f) => (
            <button key={f} type="button" data-filter={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`pass.filter.${f}`)}
              {f !== 'all' && counts[f] > 0 && <span className="n num">{counts[f]}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="pscroll">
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
          <div className={shell.portrait ? 'pcards pcards--1 pcards--fixed' : 'pcards pcards--fixed'} ref={gridRef}>
            {cardSlots.map((slot) => {
              const i = shown.findIndex((b) => b.key === slot.key);
              // ⚠️ 03b v1.0.40 KQ23-15 (3): a card that left keeps its slot, empty and untouchable, until the grid compacts
              if (slot.gap || i < 0) return <div key={`gap:${slot.key}`} className="pc pc--gap" data-gap="" aria-hidden="true" />;
              const bag = shown[i]!;
              const o = bag.card;
              const key = bag.key;
              const state = bagState(bag, nowMs).state;
              const type = orderTypeOf(o);
              const counter = type !== 'dine_in';
              // ⚠️ 03b v1.0.16 §3.4 (R3-M-5): a pickup card's Bag ready follows the whole-order summary
              const bagOk = bagPickupOk(bag, nowMs);
              const pending = bagPending(bag);
              const buttons = [];
              // ⚠️ 03b v1.0.17 §8 (QA design review): ONE primary button per state — Bag ready / Ready to serve while
              // something is not marked ready; then Handed to customer (counter) or Hand over (dine-in). Hand over to
              // staff is otherwise a small secondary icon button (the receiver tiles sheet, for the whole token).
              // ⚠️ 03b v1.0.10 §3.4: Bag ready also with an open Ready while lines not in it are left
              // ⚠️ 03b v1.0.19 §8: never on a takeaway / parking bag already marked ready (`sent`): its primary is Handed to
              // customer, which serves every live line; a dine-in card keeps Ready to serve for lines finished later (v1.0.10)
              const bagging = canRun && bagOk && pending.length > 0 && state !== 'none' && !(counter && state === 'sent');
              // ⚠️ 03b v1.0.26 KQ2-2 (QA2 D2-4): the primary stays, but it acts only while a pending line is done (the hub
              // hands over what is done; nothing done is refused)
              const anyDone = pending.some((p) => p.lines.some((l) => l.stage === 'done'));
              // ⚠️ 03b v1.0.31 KQ16-1 (QA16-2, owner ruling 9 Dec): Ready to serve / Bag ready only when EVERY line of the
              // card is done; otherwise the button reads "{n} of {all} ready" and is off
              const cnt = bag.orders.map(doneCount).reduce((a, x) => ({ n: a.n + x.n, all: a.all + x.all }), { n: 0, all: 0 });
              const allDone = cnt.n === cnt.all;
              if (bagging) {
                const b = busy.has(key);
                buttons.push(
                  <button key="ready" type="button" className={b ? 'btn btn--ready busy' : 'btn btn--ready'} aria-busy={b} disabled={!up || !anyDone || !allDone} onClick={() => tapReady(bag)}>
                    {counter ? (
                      <BagIcon />
                    ) : (
                      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    )}
                    {allDone ? t(counter ? 'pass.bag_ready' : 'pass.mark_ready') : fill(t('pass.part_ready'), { n: String(cnt.n), all: String(cnt.all) })}
                  </button>,
                );
              }
              // ⚠️ 03b v1.0.17 §3.4: the bag's billing — every order paid or approved. ⚠️ 02b v1.0.27 (owner 2026-11-28 Q9):
              // one Due and one request per BILL — the pill totals the token's distinct unpaid bills (an order on a shared
              // bill reports the bill's due, so it is never added twice); Ask a manager asks once per unapproved bill
              const each = counter && canCustomer ? bag.orders.map((x) => ({ order: x, e: eligibilityOf(billRead, { order_id: x.order_id, order_type: type, placed_at: x.placed_at }, unpaid.approvedDue(x.order_id)) })) : [];
              const billDue = new Map<string, number>();
              for (const { order, e } of each) if (e.state === 'due') billDue.set(billRead?.rows.get(order.order_id)?.bill?.key ?? order.order_id, e.due_minor);
              const askBills = each.length === 0 ? [] : unpaidBills(bag.orders.map((x) => x.order_id), (id) => billRead?.rows.get(id), (id) => unpaid.approvedDue(id));
              const merged: Eligibility =
                each.length === 0 || each.some((x) => x.e.state === 'unknown')
                  ? { state: 'unknown' }
                  : each.every((x) => x.e.state === 'paid')
                    ? { state: 'paid' }
                    : { state: 'due', due_minor: [...billDue.values()].reduce((n, d) => n + d, 0), approved: askBills.length === 0 };
              const cust =
                canCustomer && counter
                  ? customerButton({
                      up,
                      localDone: o.lines.every((l) => l.handed_over || l.stage === 'done'),
                      pickupOk: bagOk,
                      eligibility: merged,
                      pending: bag.orders.some((x) => pendingCustomer.has(x.order_id)) || busy.has(`c:${key}`),
                    })
                  : null;
              // ⚠️ 03b v1.0.31 KQ16-1: the customer takes part of the bag — "Hand over 1 of 2 · Paye missing", confirmed
              if (cust !== null && !allDone && cnt.n > 0) {
                // ⚠️ 03b v1.0.32 KQ17-4 (QA17 NIT 31): one name per item, counted — "2 × Halwa Puri", never the name twice
                const names = new Map<string, number>();
                for (const x of bag.orders) for (const l of x.lines) if (!l.handed_over && l.stage !== 'done') names.set(l.item_name, (names.get(l.item_name) ?? 0) + 1);
                const missing = [...names].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(', ');
                const partOk = cust.enabled || (up && (merged.state === 'paid' || (merged.state === 'due' && merged.approved)) && !bag.orders.some((x) => pendingCustomer.has(x.order_id)) && !busy.has(`c:${key}`));
                buttons.push(
                  <button key="part" type="button" className="btn btn--part btn--quiet" data-part-handover="" disabled={!partOk} onClick={() => setPartAsk({ key, n: cnt.n, all: cnt.all, missing })}>
                    {fill(t('pass.part_handover'), { n: String(cnt.n), all: String(cnt.all), missing })}
                  </button>,
                );
              }
              const asks: AskItem[] = askBills.map((b) => ({ order_id: b.order_ids[0]!, due_minor: b.due_minor, ident: customerIdent(bag.card), addition: b.addition }));
              // the Pass→staff Hand over (§3.5), for the whole token (one Handover per order with done lines)
              const toHand = canRun && bag.orders.some((x) => doneToHand(x).length > 0);
              // ⚠️ 03b v1.0.19 §8: Handed to customer only on a bag marked ready (or all done where nobody here can bag it);
              // a bag still cooking — a pickup waiting for its whole order included — never shows it as its primary
              if (cust !== null && !bagging && (state === 'sent' || state === 'ready'))
                buttons.push(
                  <button key="customer" type="button" className="btn btn--customer" disabled={!cust.enabled} onClick={() => void tapCustomer(bag)}>
                    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 8h14l-1.2 12.5H6.2z" />
                      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
                      <path d="M9.5 14l2 2 3.5-3.5" />
                    </svg>
                    <span className="col">
                      {t('pass.handed_to_customer')}
                      {/* the reason of a greyed button, in it */}
                      {!cust.enabled && cust.hint !== null && <small className="pc__why">{t(cust.hint)}</small>}
                    </span>
                  </button>,
                );
              const handMain = toHand && !counter && !bagging;
              // ⚠️ 03b v1.0.21 §3.4 (owner 2026-11-28 QA-R3, UX): on a takeaway / parking bag the staff Hand over is a small
              // quiet icon beside Handed to customer, disabled until the whole bag is ready (marked ready, or every line done)
              const handCls = handMain ? 'btn btn--hand' : counter ? 'btn btn--icon btn--hand btn--quiet pc__ib2 pc__ib2--sm' : 'btn btn--icon btn--hand pc__ib2';
              const bagDone = bag.orders.every((x) => x.lines.every((l) => l.handed_over || l.stage === 'done'));
              // ⚠️ 03b v1.0.37 KQ21-F1: Hand over just took Ready's place → its guard starts now; gone → cleared
              if (!handMain) handSince.current.delete(key);
              else if (readyShown.current.has(key) && !handSince.current.has(key)) handSince.current.set(key, shell.clock.nowMs());
              if (bagging) readyShown.current.add(key);
              else readyShown.current.delete(key);
              // ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): the one tap rule (tap-rule.ts), shown disabled for exactly as long as the guard
              const since = handSince.current.get(key) ?? null;
              // ⚠️ 03b v1.0.43 KQ25-6 (QA25-6): Hand over's guard is HANDOVER_GUARD_MS (0.8 s); Undo keeps 2.5 s
              const handGuarded = guarded(since, shell.clock.nowMs(), 'handover');
              const end = guardEnd(since, shell.clock.nowMs(), 'handover');
              if (end !== null && (wakeAt.current === null || end < wakeAt.current)) wakeAt.current = end;
              const handOff = !up || (counter && state !== 'sent' && !bagDone) || handGuarded;
              const tapHand = () => {
                if (handGuarded) return;
                setSheet(key);
              };
              if (toHand)
                buttons.push(
                  <button key="hand" type="button" className={handCls} title={t('pass.hand_over')} disabled={handOff} onClick={tapHand}>
                    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="8" cy="8" r="3.5" />
                      <path d="M2.5 20a5.5 5.5 0 0 1 11 0" />
                      <path d="M15 12h6" />
                      <path d="M18.5 9l3 3-3 3" />
                    </svg>
                    {handMain ? t('pass.hand_over') : <span className="sr">{t('pass.hand_over')}</span>}
                  </button>,
                );
              // 02b-TK L-CLIENT-1 item 2 (03b v1.0.16 §3.4 Not collected, R8): amber only once the whole bag is ready
              const late = bagLate(bag, nowMs);
              // the Ready band: only when every order of the bag is marked ready (the latest Ready); Undo undoes each
              // ⚠️ 03b v1.0.30 KQ15-2 (QA15-3): a part Ready (a line not in it still cooking) shows "{n} of {all} ready",
              // never "Ready"; its Undo stays for 30 s
              // ⚠️ 03b v1.0.42 KQ24-15 (QA24-15): only a Ready with a dish of it still here (openReady, the one rule) — never a
              // hand-over time for dishes not ready
              const opens = bag.orders.flatMap((x) => { const r = openReady(x); return r === null ? [] : [{ x, r }]; });
              const readies = (state === 'sent' ? opens : opens.filter((y) => y.r !== 'whole')).map((y) => y.x);
              const last = readies.reduce<(typeof readies)[number] | null>((a, x) => (a === null || x.ready!.at > a.ready!.at ? x : a), null);
              const whole = last === null ? null : readyBand(last.ready!, nowMs, shell.clock.utcOffsetMs, pass.names);
              const part = state === 'sent' ? null : opens.reduce((n, y) => (y.r === 'whole' ? n : { n: n.n + y.r.n, all: n.all + y.r.all }), { n: 0, all: 0 });
              const band = whole === null || part === null ? whole : { ...whole, text: partText(whole.text, part) };
              const undoable = readies.filter((x) => readyBand(x.ready!, nowMs, shell.clock.utcOffsetMs, pass.names).undoLeft !== null && !x.lines.some((l) => l.handed_over));
              const h = bag.orders.map((x) => ({ x, h: handed.get(x.order_id) })).find((y) => y.h !== undefined);
              // ⚠️ 03b v1.0.33 KQ18-5 (QA18-5): a card's error / notice clears when its lines' state changes ("Not due
              // yet" stayed on T6 after every line printed, started and was done)
              const kept = msgs.get(key);
              const msg = (kept !== undefined && kept.at === bagLinesState(bag) ? kept.msg : null) ?? (h === undefined ? null : handedLine(h.h!, h.x));
              const promise = filter === 'takeaway' ? bag.orders.reduce<number | null>((n, x) => { const p = promises.get(x.order_id) ?? null; return p === null ? n : n === null ? p : Math.max(n, p); }, null) : null;
              const boostedBag = bag.orders.some((x) => x.boosted === true);
              const timeRows = filter === 'takeaway' || boostedBag ? bag.orders.flatMap((x) => { const r = times.get(x.order_id); return r === undefined ? [] : [r]; }) : [];
              const counted = timeRows.length === bag.orders.length ? counterTimeOf(timeRows) : null;
              // ⚠️ 03b v1.0.21 (QA-R3, BUG-5): off the Takeaway filter only the boosted time shows (the card's look is kept)
              const counterTime = filter === 'takeaway' || counted?.kind === 'planned' ? counted : null;
              const struck = counterTime?.kind === 'planned' ? timeRows.reduce<number | null>((n, r) => (r.promise_ms === null ? n : n === null ? r.promise_ms : Math.max(n, r.promise_ms)), null) : null;
              return (
                <PassCard
                  key={key}
                  order={o}
                  orders={bag.orders.map((x) => x.order_id)}
                  state={state}
                  stations={view.stations}
                  pointId={view.point_id}
                  rounds={rounds}
                  next={filter === 'takeaway' && i === 0 && state !== 'sent'}
                  readyBy={counterTime?.at ?? promise}
                  readyPlanned={counterTime?.kind === 'planned'}
                  struckPromise={struck}
                  nowMs={nowMs}
                  late={late}
                  utcOffsetMs={shell.clock.utcOffsetMs}
                  up={up}
                  onToast={onToast}
                  buttons={buttons}
                  lineActions={
                    canRun
                      ? // ⚠️ 03b v1.0.10 §3.4 (STAB-3): Start / Done / Undo on every station's lines (a tandoor's distributor)
                        (l, parts) => <ScreenlessActions line={l} parts={parts} api={kds} up={up} nowMs={nowMs} clock={() => shell.clock.nowMs()} doneAt={doneAt} onMessage={(m) => setMsg(key, m)} notOnPaper={notOnPaper} utcOffsetMs={shell.clock.utcOffsetMs} mode={modeOf(shell, l.station_id)} />
                      : undefined
                  }
                  band={
                    <>
                      {band !== null && (
                        <div className="pc__rdy">
                          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M5 12.5l4.5 4.5L19 7.5" />
                          </svg>
                          <span>{band.text}</span>
                          <span className="t num">{band.since}</span>
                          {/* B10, §3.5: Undo goes after 30 s or after any hand-over of this order here */}
                          {canRun && undoable.length > 0 && band.undoLeft !== null && (
                            <button type="button" className="btn" disabled={!up} onClick={() => undoable.forEach((x) => void undoReady(key, x.order_id))}>
                              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M9 14.5L4 9.5l5-5" />
                                <path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11" />
                              </svg>
                              {fill(t('pass.undo_ready'), { time: band.undoLeft })}
                            </button>
                          )}
                        </div>
                      )}
                      {msg !== null && (
                        // the card's action prompt (Done confirm, hand-over result …), apart from the Due / Ask / amber / hint lines
                        <div className={`pc__msg pc__act c-${msg.tone}`}>
                          <span>{msg.text}</span>
                        </div>
                      )}
                      {late !== null && (
                        <div className="pc__msg c-warn pc__late">
                          <span>{fill(t('pass.not_collected'), { n: String(late) })}</span>
                        </div>
                      )}
                    </>
                  }
                  due={
                    // ⚠️ 03b v1.0.17 §3.4: ONE Due pill with the token's unpaid total
                    cust?.due === true && merged.state === 'due' ? (
                      <>
                        <span className="pc__due">{dueText(merged.due_minor, merged.approved, bag.orders.map((x) => unpaid.approvedBy(x.order_id)).find((id) => id !== undefined), pass.names)}</span>
                        {asks.length > 0 && <AskChip items={asks} onOpen={() => setAsking(key)} onChanged={() => bills.schedule()} />}
                      </>
                    ) : null
                  }
                />
              );
            })}
          </div>
        )}
        {/* ⚠️ 03b v1.0.40 KQ23-15 (6): the takeover sections under the cards (fixed height each); one whose takeover ended
            keeps its empty place until the tidy */}
        {takeoverSlots.map(({ key: station_id, gap }) => {
          const store = gap ? undefined : pass.takeovers.stores().get(station_id);
          if (store === undefined) return <section key={station_id} className="tko tko--gone" aria-hidden="true" />;
          return (
          <TakeoverSection
            key={station_id}
            gridId={`${gridId}/takeover/${station_id}`}
            store={store}
            name={view.stations.find((st) => st.station_id === station_id)?.name ?? ''}
            api={kds}
            canRun={canRun}
            archived={archived || snap.archived.has(station_id)}
            up={up}
            nowMs={nowMs}
            clock={() => shell.clock.nowMs()}
            utcOffsetMs={shell.clock.utcOffsetMs}
            timers={BROWSER_TIMERS}
            onToast={onToast}
            mode={modeOf(shell, station_id)}
          />
          );
        })}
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
        <button type="button" className="btn pdock__tidy" data-tidy="" disabled={waiting === 0} onClick={() => tidyGrids(gridId)}>
          {waiting === 0 ? t('pass.tidy') : fill(t('pass.tidy_n'), { n: String(waiting) })}
        </button>
      </div>
      {openBag !== undefined && (
        <CardLayer>
          <HandOverSheet
            order={openBag.card}
            orders={openBag.orders}
            pointId={view.point_id}
            api={passApi}
            up={up}
            onClose={() => setSheet(null)}
            onHanded={(h, order_id) => onHanded(openBag.key, order_id, h)}
            onGone={(msg) => setMsg(openBag.key, msg)}
          />
        </CardLayer>
      )}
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

function partText(text: string, part: { n: number; all: number }): string {
  const head = fill(t('pass.part_ready'), { n: String(part.n), all: String(part.all) });
  const [, ...rest] = text.split(' · ');
  return [head, ...rest].join(' · ');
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
