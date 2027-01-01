import { piece } from '../../i18n';
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { tokenLabel } from '../../i18n/token-label';
import { CALL_KIND, CallCard } from '../staff/tables/cards/CallCard';
import { HANDOVER_KIND, pendingHandovers } from '../staff/tables/cards/pending-handovers';
import { forceMoveNotice, handoverCards } from '../staff/tables/cards/ResultBanner';
import { ShellContext } from '../staff/shell/hooks';
import { tokenBookOf, type TokenBook } from '../staff/orders/takeaway/book';
import type { AlertRow } from './store';
import { amountText, FromLine, Ico, Tags, WaitRing, chipOf, detailLine, tableOf, toneOf, type RowLike } from './ui';
import { lateNow } from './kitchen-line';
import { handoverDetailsText, lateDishText, titleText } from './labels';
import { GiveBackMethod } from './request-facts';
import { counterReady03b, escalatedWho03b } from './labels-03b';
import { oneNoApprover } from './one-state';

// 01d §8.1 B01 (frames BannerUrgent, BannerStack, BannerResult, BannerKiosk, BannerPhone, BannerPortrait, DQ1, DQ3):
// floating cards at the top-end under the top bar, at most 2 (newest on top), then the maroon "{n} more new ·
// Open inbox" bar. Open is the tinted button, so the screen keeps one primary. No close and no snooze: the store
// hides action banners after 6 s and info after 4 s; urgent stays until opened or seen.
// 02 kinds (23b): a handover reads "3 orders · Rs 14,250" (02a-C02); a call is the call card (Q-12, 02a-C05); a
// zone stock alert opens its row on #/zones through the general tap rule (02b-C05; 01d v1.3 §3.13.7); a request_result is reported to the pending-handover store (Q-14),
// and one it shows as a handover result is not shown again here. The handover cards (results, the force-move
// notice; staff/tables/cards/ResultBanner.tsx) share this one stack and its limit of 2, in the store's order; a
// card never takes an urgent row's slot, and a hidden card is not counted in "{n} more new" (no Inbox row).
// They follow the stack's phone / wide variant and never show on lock text (signed in, staff shell only).

export const MAX_BANNERS = 2;

/** ⚠️ 14 v0.3 P-24: with what the hub's requests-to-answer row says now (whose money it is) */
export type StackRow = AlertRow & Pick<RowLike, 'money'>;

/**
 * ⚠️ 01d v1.3.29 #134 (QA18-1 MAJOR, lead 10 Dec): on a phone (the manager's floor and every phone screen) the stack
 * shows ONE card — the most urgent (urgent > action > info, newest first); the rest count into "{n} more new" (→ Inbox).
 * For 1 s after a tap anywhere on the page the stack keeps exactly the cards it showed at the tap (no new card, no swap,
 * no reorder): a new arrival counts into "{n} more new" until then, so Open hits what the finger aimed at. The "more"
 * bar's room is kept under the card while one shows (an empty bar is invisible), so a first "1 more new" moves nothing.
 */
export const TAP_HOLD_MS = 1_000;

/** ⚠️ 01d v1.3.38 QA25-3: the stack card's key (its top request's id after it), in the tap hold's keys */
const STACK_KEY = 'req:';

const RANK: Record<string, number> = { urgent: 0, action: 1 };
const byUrgency = (a: AlertRow, b: AlertRow) =>
  (RANK[a.family] ?? 2) - (RANK[b.family] ?? 2) || b.raised_at - a.raised_at || (a.alert_id < b.alert_id ? 1 : -1);

const SLIP_KIND = 'slip_warning';
const NO_BOOK = { subscribe: () => () => {}, version: () => 0 };

/**
 * ⚠️ 02b v1.0.33 QR3-5 (owner 2026-11-28 QA-R3, UX): a "Running late" banner names the order, how late and what — its
 * table, or for a takeaway (no table) its token from this device's book by the alert's order target ("#57"); then
 * "about N min late" and the late items ("Naan ×2 · Chicken Karahi ×1") from the card's `details`. Null for other kinds.
 */
export function slipFacts(row: AlertRow, book: Pick<TokenBook, 'get'> | null): { label: string | null; det: string | null } | null {
  if (row.kind !== SLIP_KIND) return null;
  const order_id = row.target?.type === 'order' ? row.target.order_id : null;
  const token = order_id === null || book === null ? null : (book.get(order_id)?.token ?? null);
  const d = row.card?.details ?? null;
  const label = token === null ? null : tokenLabel(token);
  const late = lateDishText(d); // ⚠️ 03b v1.0.55 KR4-5: the dish, its minutes and its station
  if (late !== null) return { label, det: late };
  const parts: string[] = [];
  if (d?.minutes_late != null && d.minutes_late > 0) parts.push(fill(t('alerts.slip_late'), { n: String(d.minutes_late) }));
  // ⚠️ 02b v1.0.34 QR4-7 (owner 2026-11-29 QA-R4, UX-8): grouped by name, the count first — "4× Naan"
  if (d?.lines != null && d.lines.length > 0) {
    const byName = new Map<string, number>();
    for (const l of d.lines) byName.set(l.name, (byName.get(l.name) ?? 0) + l.quantity);
    parts.push([...byName].map(([name, n]) => piece(`${n}× ${name}`)).join(' · '));
  }
  return { label, det: parts.length === 0 ? null : parts.join(' · ') };
}

/**
 * ⚠️ 01d v1.3.11 §8.1 B01 (owner 2026-11-29 QA-R4, UX-8): on the takeaway screen the stack never covers the menu tiles —
 * while it shows, the menu leaves room under its tiles as deep as the stack reaches into it (its box measured on every
 * render and resize), so the tile area ends above the stack.
 * ⚠️ 01d v1.3.27 #132 (board G-6, lead 9 Dec): the room is the same whatever room is set now — the menu is measured
 * WITHOUT it, in the same synchronous pass that writes it (no paint in between). It used to subtract the room it had set
 * from a menu of fixed height, so each write fed back through the resize observer: room on, room off, every other frame
 * (tiles under the banner ~half the time until the banner hid itself).
 */
/**
 * ⚠️ 01d v1.3.28 #133 (QA17 G-6 follow-up): the same room on the dine floor and the dine order screen — the stack sits in
 * the right-hand column (CSS, pulse-dine.css) and that column's content starts below it (room at its top).
 */
const ROOMS: ReadonlyArray<{ sel: string; edge: 'top' | 'bottom'; order?: true }> = [
  { sel: '.osc--tk .menu', edge: 'bottom' },
  { sel: 'main.dn-floor:not(.dn-floor--p) .dn-side', edge: 'top' },
  { sel: '.osc:not(.osc--tk) > .cart', edge: 'top', order: true },
  // ~~⚠️ 03b v1.0.34 KQ19-9 (QA19-9): the Pass — the stack at its bottom, room under the cards~~ ⚠️ 03b v1.0.43 KQ25-4
  // (QA25-4): withdrawn — the stack still covered the bottom row until scrolled; on the Pass it sits in its own strip above
  // the dock (pass/banner-strip.ts), outside the cards' area
];

/**
 * ⚠️ 01d v1.3.28 #133 (6) (QA-R3 takeaway check, lead 9 Dec): the takeaway stack sits at the screen's bottom and its menu
 * leaves room under the tiles (#132); above the tiles the item search and the category chips stay clear. Two cards and
 * the "more" bar on a short tablet menu (a warning strip above it) reach the chips — then one card fewer is shown and
 * the hidden one counts into "{n} more new" (the Inbox lists it). Measured in the commit, before the frame paints.
 */
const TK_GUARDS = ['.osc--tk .tk-ksearch .search', '.osc--tk .menu .pills'];

function tooTall(stack: HTMLElement): boolean {
  const a = stack.getBoundingClientRect();
  for (const sel of TK_GUARDS) {
    const g = document.querySelector(sel);
    if (g === null) continue;
    const b = g.getBoundingClientRect();
    if (b.width > 0 && a.left < b.right && a.right > b.left && a.top < b.bottom + 8 && a.bottom > b.top) return true;
  }
  return false;
}

/**
 * ⚠️ 01d v1.3.41 QA26-3: the fixed room a column keeps at its top for the stack — `cap` cards at their fixed height
 * (`--abn-fixed-h`, the kit's one value, also the phone band's), the gaps and the "more" bar (`--abn-more-h`), and 8 px
 * under it. Read from the column's computed style (the language may make the card taller); never from what shows now.
 */
export function topRoomPx(column: Element, cap: number): number {
  const css = getComputedStyle(column);
  const card = parseFloat(css.getPropertyValue('--abn-fixed-h')) || 136;
  const more = parseFloat(css.getPropertyValue('--abn-more-h')) || 48;
  return 12 + cap * card + cap * 10 + more + 8; // the stack's 10 px gaps (pulse-staff .abns)
}

/** ⚠️ 01d v1.3.41 QA26-3: with `room` above it the column still ends inside its container (a cart that cannot shrink
 *  would push the screen past the window: then no room, the stack overlays); measured with the room on, then restored */
function fitsWithRoom(col: HTMLElement, room: number): boolean {
  const parent = col.parentElement;
  if (parent === null) return true;
  const before = col.style.marginTop;
  col.style.marginTop = `${room}px`;
  const fits = col.getBoundingClientRect().bottom <= parent.getBoundingClientRect().bottom + 0.5 && parent.scrollHeight <= parent.clientHeight + 0.5;
  col.style.marginTop = before;
  return fits;
}

/** ⚠️ 01d v1.3.41 QA26-3: the column height a top room must leave below it (else the stack overlays, no room) */
export const TOP_ROOM_LEFT_PX = 120;

/** ⚠️ 01d v1.3.51 AR-1 (QA S-7): what the dine-in order needs under a top room — its head, its foot and one dish with its
 *  group's heading (the same 120 px). Read from the head and the foot only, never from a card or a dish: the panel does not
 *  move when a card comes or a line is opened */
function orderNeedsPx(cart: Element): number {
  const tall = (sel: string) => cart.querySelector(sel)?.getBoundingClientRect().height ?? 0;
  return tall(':scope > .cart__head') + tall(':scope > .cart__foot') + TOP_ROOM_LEFT_PX;
}

function useMenuRoom(stack: { current: HTMLDivElement | null }, on: boolean, shown: string, onTooTall: () => void, cap: number = MAX_BANNERS, topOn: boolean = on): void {
  // the screen under the stack (floor → order screen while a banner shows): its targets are found again
  const route = typeof window === 'undefined' ? '' : window.location.hash.split('?')[0];
  const refit = useRef<() => void>(() => undefined);
  // ⚠️ 01d v1.3.28 #133: a strip above the screen (the shell's warning row) in or out moves the column under the stack in
  // the same commit as this one — measured again on every commit (a few rects), never a frame later by the observer
  useLayoutEffect(() => refit.current());
  useLayoutEffect(() => {
    const rooms = ROOMS.flatMap(({ sel, edge, order }) => {
      const el = document.querySelector<HTMLElement>(sel);
      // ⚠️ 01d v1.3.39 (integ QA25, QA25-3 × 02a DN-100): a top room is a MARGIN — outside the column's own scroller (the
      // floor's side column scrolls since 02a v1.1.33), so nothing scrolls up under the card and the card never moves
      return el === null ? [] : [{ el, prop: edge === 'bottom' ? ('paddingBottom' as const) : ('marginTop' as const), edge, order }];
    });
    if (rooms.length === 0) return;
    const fit = () => {
      const el = stack.current;
      const shows = on && el !== null && el.childElementCount > 0;
      // measured with no room (restored below before anything paints), so the answer never depends on the last one
      for (const r of rooms) if (r.edge === 'bottom') r.el.style[r.prop] = '';
      if (el !== null) el.style.top = '';
      for (const r of rooms) {
        let want = 0;
        if (r.edge === 'top') {
          // ⚠️ Changed by 01d v1.3.41 QA26-3 (was: a top room only while the stack showed — "Floor now" and the cart moved
          // down 312 px when a card came, and back up when it went): the room at a column's top is ALWAYS kept while the
          // stack can show here, one fixed height (`topRoomPx`: its cards at their fixed height, the "more" bar), and the
          // stack sits in it — nothing in the column moves when a card comes or goes
          if (topOn) {
            const parent = (el?.offsetParent ?? document.body).getBoundingClientRect();
            const b = r.el.getBoundingClientRect();
            const margin = parseFloat(r.el.style.marginTop || '0') || 0;
            if (el !== null) {
              el.style.top = `${Math.round(b.top - margin - parent.top + 12)}px`;
              el.setAttribute('data-room-top', '');
            }
            // a short window (the 1000 × 528 tablet) keeps its rows: the room only where the column keeps TOP_ROOM_LEFT_PX
            // under it, else none — the stack overlays the column's top; either way nothing moves when a card comes
            const room = topRoomPx(r.el, cap);
            want = window.innerHeight - (b.top - margin) >= room + (r.order === true ? orderNeedsPx(r.el) : TOP_ROOM_LEFT_PX) && fitsWithRoom(r.el, room) ? room : 0;
          } else if (el !== null) el.removeAttribute('data-room-top');
        } else if (shows) {
          const b = r.el.getBoundingClientRect();
          const a = el.getBoundingClientRect();
          const across = a.left < b.right && a.right > b.left;
          if (r.edge === 'bottom') {
            const into = b.bottom - a.top;
            if (across && into > 0 && a.top > b.top) want = Math.ceil(into) + 8;
          }
        }
        const next = want === 0 ? '' : `${want}px`;
        if (r.el.style[r.prop] !== next) r.el.style[r.prop] = next;
        // ⚠️ 01d v1.3.39: marked while the room is on — the column keeps its rows usable (CSS: its list is never squeezed
        // to a sliver under the card; the column scrolls as one box instead)
        r.el.toggleAttribute('data-banner-room', want > 0);
        if (shows && r.edge === 'bottom' && tooTall(el)) onTooTall();
      }
    };
    fit();
    refit.current = fit;
    // follows the stack's and the targets' sizes (a banner in or out, a resize); not every render (the clock ticks)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    if (ro !== null) {
      if (stack.current !== null) ro.observe(stack.current);
      for (const r of rooms) {
        ro.observe(r.el);
        const foot = r.order === true ? r.el.querySelector(':scope > .cart__foot') : null; // it grows with "Drinks first?"
        if (foot !== null) ro.observe(foot);
      }
    }
    window.addEventListener('resize', fit);
    return () => {
      refit.current = () => undefined;
      ro?.disconnect();
      window.removeEventListener('resize', fit);
      for (const r of rooms) {
        r.el.style[r.prop] = '';
        r.el.removeAttribute('data-banner-room');
      }
      if (stack.current !== null) stack.current.style.top = '';
    };
    // onTooTall is the render's own (it reads that render's cap): taken fresh through the refit on every commit
  }, [on, stack, shown, route, onTooTall, cap, topOn]);
}

export function Banners({
  banners,
  nowMs,
  lockOnly,
  variant = 'side',
  counterScreens = [],
  single = false,
  requests = [],
  onOpen,
  onOpenInbox,
}: {
  banners: readonly AlertRow[];
  nowMs: number;
  /** F01: lock text only (an always-on screen, or nobody signed in) */
  lockOnly: boolean;
  /** ⚠️ 05 v1.0.51 QE-1: `sheet` = every card, in the cashier desk's strip sheet (no limit, no "more" bar, no float) */
  variant?: 'side' | 'wide' | 'phone' | 'sheet';
  /** 02b-TK L-CLIENT-1 item 2 (03b v1.0.16 §3.5 R8): the device profile's screens; `takeaway` / `parking` = a counter */
  counterScreens?: readonly string[];
  /** ⚠️ 01d v1.3.29 #134 (QA18-1): a phone — one card, held still for TAP_HOLD_MS after a tap */
  single?: boolean;
  /** ⚠️ 01d v1.3.38 QA25-3: the open requests this device can act on, newest first (`requestStack`) — ONE stack card */
  requests?: readonly StackRow[];
  onOpen: (row: AlertRow) => void;
  onOpenInbox: () => void;
}) {
  const stackRef = useRef<HTMLDivElement | null>(null);
  // ⚠️ 01d v1.3.29 #134: the keys the stack showed at the last commit, and the hold a tap starts (until, keys at the tap)
  const lastShown = useRef<string[]>([]);
  const hold = useRef<{ until: number; keys: string[]; waiting: number | null } | null>(null);
  // ⚠️ 01d v1.3.38 QA25-3: the stack's "+{n} waiting" shown at the last commit (held, like the keys, through a tap)
  const lastWaiting = useRef<number | null>(null);
  const [, setHoldTick] = useState(0);
  useEffect(() => {
    if (!single) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onDown = () => {
      hold.current = { until: performance.now() + TAP_HOLD_MS, keys: lastShown.current, waiting: lastWaiting.current };
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        hold.current = null;
        setHoldTick((n) => n + 1);
      }, TAP_HOLD_MS);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      if (timer !== null) clearTimeout(timer);
      hold.current = null;
    };
  }, [single]);
  useSyncExternalStore(pendingHandovers.subscribe, pendingHandovers.version);
  useSyncExternalStore(forceMoveNotice.subscribe, forceMoveNotice.get);
  const shell = useContext(ShellContext);
  const staffShell = shell !== null;
  // ⚠️ 02b v1.0.33 QR3-5: the token of a takeaway "Running late" banner (the page's one book per live bus)
  const book = shell?.live != null ? tokenBookOf(shell.live) : null;
  useSyncExternalStore((book ?? NO_BOOK).subscribe, (book ?? NO_BOOK).version);
  const results = banners
    .filter((b) => b.kind === 'request_result')
    .map((b) => `${b.alert_id}\u0000${(b.card ?? b.lock).table_code ?? ''}\u0000${b.raised_at}`)
    .join('\u0001');
  useEffect(() => {
    for (const r of results === '' ? [] : results.split('\u0001')) {
      const [id, code, at] = r.split('\u0000');
      void pendingHandovers.resultSeen(id!, code === '' || code === undefined ? null : code, at === undefined ? null : Number(at));
    }
  }, [results]);
  // ⚠️ 01d v1.3.38 QA25-3: the requests are the stack's — never a card of their own in the list below
  const stackIds = new Set(lockOnly || variant === 'sheet' ? [] : requests.map((r) => r.alert_id));
  // ⚠️ 01d v1.3.42 QA28-5 (QA27 #22): one "No one can approve requests" card, never 3–4 stacked (one-state.ts)
  const shown = oneNoApprover(banners).filter((b) => !stackIds.has(b.alert_id) && !(b.kind === 'request_result' && pendingHandovers.isHandoverResult(b.alert_id)));
  // ⚠️ 01d v1.3.11 §8.1 B01 (owner 2026-11-29 QA-R4, UX-8): one Running late banner at a time (the first in the store's
  // order, the newest); the others wait in the Inbox and count into "{n} more new"
  const firstSlip = shown.find((b) => b.kind === SLIP_KIND);
  const listed = variant === 'sheet' ? shown : shown.filter((b) => b.kind !== SLIP_KIND || b === firstSlip);
  const slipsHidden = shown.length - listed.length;
  const cards = staffShell && !lockOnly ? handoverCards() : [];
  // ⚠️ 01d v1.3.28 #133: the room follows what the stack SHOWS (a banner in, out, or replaced), measured in the commit
  // that draws it — never only by the observer (it runs after the frame's first rAF)
  // ⚠️ 01d v1.3.38 QA25-3: the stack's top — the newest request, or within TAP_HOLD_MS of a tap the one shown at the tap
  // (while it is still open), so Open hits the request the finger aimed at
  const stackList = stackIds.size === 0 ? [] : requests;
  const heldTop = single || stackList.length > 0 ? (hold.current !== null && performance.now() < hold.current.until ? hold.current.keys.find((k) => k.startsWith(STACK_KEY)) : undefined) : undefined;
  const stackTop = stackList.length === 0 ? null : (stackList.find((r) => heldTop === `${STACK_KEY}${r.alert_id}`) ?? stackList[0]!);
  const shownKey = `${stackTop === null ? '' : `${stackTop.alert_id}+${stackList.length}|`}${listed.map((b) => b.alert_id).join(',')}|${cards.length}`;
  // ⚠️ 01d v1.3.28 #133 (6): how many cards fit above the takeaway chips, for this set of cards (a new set starts at 2)
  const [fit, setFit] = useState<{ key: string; cap: number }>({ key: '', cap: MAX_BANNERS });
  const cap = single ? 1 : fit.key === shownKey ? fit.cap : MAX_BANNERS;
  const onTooTall = useCallback(() => {
    if (cap > 1) setFit({ key: shownKey, cap: cap - 1 });
  }, [cap, shownKey]);
  // ⚠️ 01d v1.3.41 QA26-3: the top room is sized for the most cards this stack may show (1 on a phone / tablet, else 2)
  useMenuRoom(stackRef, variant !== 'phone' && variant !== 'sheet' && !lockOnly, shownKey, onTooTall, single ? 1 : MAX_BANNERS, variant === 'side' && !lockOnly); // the side stack sits over those columns (pulse-dine.css)
  if (listed.length === 0 && cards.length === 0 && stackTop === null) {
    lastShown.current = [];
    lastWaiting.current = null;
    return null;
  }
  // 01d §8.1 B01 (DQ3): the store's order is the banner order (newest on top; a reminder or escalation moves a row
  // back up) and is kept exactly. A handover card (newest first) takes a free slot, or the slot of an older
  // non-urgent row; never a slot an urgent row holds. It sits above the shown rows older than it.
  // ⚠️ 01d v1.3.38 QA25-3: the stack card takes one slot (the first); the other cards share the rest
  const max = variant === 'sheet' ? Number.POSITIVE_INFINITY : Math.max(0, cap - (stackTop === null ? 0 : 1));
  // ⚠️ 01d v1.3.28 #133 (6) (lead 9 Dec): when not every row fits, the ones shown are the most urgent, newest first
  // (urgent, then action, then the rest — as the Inbox's Open card ranks them); a hidden row is never more urgent than a
  // shown one. They are then drawn in the store's order (DQ3).
  const chosen = listed.length <= max ? null : new Set([...listed].sort(byUrgency).slice(0, max));
  const base = chosen === null ? listed : listed.filter((b) => chosen.has(b));
  const taken = new Set<string>();
  const won: typeof cards = [];
  let free = max - base.length;
  for (const c of [...cards].reverse().sort((a, b) => b.at - a.at)) {
    if (free > 0) {
      free -= 1;
      won.push(c);
      continue;
    }
    const older = [...base].reverse().find((b) => b.family !== 'urgent' && !taken.has(b.alert_id) && b.raised_at < c.at);
    if (older === undefined) continue;
    taken.add(older.alert_id);
    won.push(c);
  }
  const rows = base.filter((b) => !taken.has(b.alert_id));
  type Item = { row: AlertRow; node?: undefined; stack?: undefined } | { row?: undefined; key: string; node: ReactNode; stack?: StackRow };
  const visible: Item[] = [];
  const left = [...won];
  for (const b of rows) {
    while (left.length > 0 && left[0]!.at > b.raised_at) {
      const c = left.shift()!;
      visible.push({ key: c.key, node: c.node });
    }
    visible.push({ row: b });
  }
  for (const c of left) visible.push({ key: c.key, node: c.node });
  if (stackTop !== null) visible.unshift({ key: `${STACK_KEY}${stackTop.alert_id}`, node: null, stack: stackTop });
  // ⚠️ 01d v1.3.29 #134 (QA18-1): within TAP_HOLD_MS of a tap the stack shows the cards it showed at the tap (those still
  // open), in the same order; anything else waits in "{n} more new"
  const keyOf = (i: Item) => (i.row !== undefined ? i.row.alert_id : i.key);
  const held = single && hold.current !== null && performance.now() < hold.current.until ? hold.current.keys : null;
  let drawn = visible;
  if (held !== null) {
    const byKey = new Map<string, Item>();
    for (const b of listed) byKey.set(b.alert_id, { row: b });
    for (const c of cards) byKey.set(c.key, { key: c.key, node: c.node });
    if (stackTop !== null) byKey.set(`${STACK_KEY}${stackTop.alert_id}`, { key: `${STACK_KEY}${stackTop.alert_id}`, node: null, stack: stackTop });
    drawn = held.map((k) => byKey.get(k)).filter((i): i is Item => i !== undefined);
    // a stack that arrives during the hold shows when it ends (like any new card, #134)
  }
  lastShown.current = drawn.map(keyOf);
  // ⚠️ 01d v1.3.38 QA25-3: within the hold the stack keeps the count it showed at the tap (a "+1 waiting" line that
  // appears would push an in-flow card's page under the finger); the new count shows when the hold ends
  const heldWaiting = held !== null && hold.current !== null && hold.current.waiting !== null && drawn.some((i) => i.stack !== undefined && `${STACK_KEY}${i.stack.alert_id}` === heldTop) ? hold.current.waiting : null;
  const waitingNow = stackTop === null ? null : (heldWaiting ?? stackList.length - 1);
  lastWaiting.current = waitingNow;
  const drawnRows = drawn.filter((i) => i.row !== undefined).length;
  // only rows the Inbox lists count into "{n} more new" (displaced and later rows); a hidden handover card waits
  const more = listed.length - drawnRows + slipsHidden;

  const rowNode = (b: StackRow, waiting: number | null = null): ReactNode => {
    const row = lateNow(lockOnly ? { ...b, card: undefined } : b, nowMs);
    if (row.kind === CALL_KIND) return <CallCard key={b.alert_id} row={row} onOpen={() => onOpen(b)} />;
    const tone = toneOf(row);
    const slip = lockOnly ? null : slipFacts(row, book);

    const det = row.kind === HANDOVER_KIND ? handoverDetailsText(row.card?.details) : slip !== null ? (slip.det === null ? null : <bdi>{slip.det}</bdi>) : row.card !== undefined && row.money?.supplier !== undefined ? <bdi>{[row.money.supplier.name, ...(row.card.details?.amount === undefined ? [] : [amountText(row.card.details.amount)])].join(' · ')}</bdi> : detailLine(row.card, true);
    // 01d v1.3 §3.13.7: the zone banner's special navigate('/zones') is replaced by the general tap rule (onOpen),
    // which lands on its row (#/zones?focus=item:…)
    const open = () => onOpen(b);
    const who03b = escalatedWho03b(row, nowMs);
    // 02b-TK L-CLIENT-1 item 2 (03b v1.0.16 §3.5 R8): the order-level counter Ready on a counter device; amber from 1×
    const counter = counterReady03b(row, counterScreens, nowMs);
    // 01d v1.3.25 DN-16a: a Ready titled "G2 · 3 dishes" carries no chip; the counter card keeps its own title and chip
    const table = (counter === null ? chipOf(row) : tableOf(row)) ?? slip?.label ?? null;
    const cls = counter === null ? `abn c-${tone}` : `abn abn--counter c-${counter.late ? 'warn' : tone}`;
    return (
      <div
        key={b.alert_id}
        className={`${cls}${row.family === 'info' ? ' abn--info' : ''}${row.kind === 'guest_call' ? ' abn--guest' : ''}${row.kind === 'served_card' ? ' abn--served' : ''}${waiting === null ? '' : ` abn--stack${waiting > 0 ? ' abn--stack-more' : ''}`}`}
        role="alert"
        data-alert={b.alert_id}
        data-family={row.family}
        {...(waiting === null ? {} : { 'data-request-stack': '' })}
      >
        <WaitRing row={row} nowMs={nowMs} size={56} />
        <div className="ac__body">
          <Tags row={row} />
          <div className="ac__title">
            {table !== null && <span className="tcode tcode--sm">{table}</span>}
            <b>{counter?.title ?? titleText(row)}</b>
          </div>
          {/* IR-22 (frame PassEscalated): an escalated Ready's who line reads "Pass · nobody came for 2 min" */}
          {counter?.line != null ? (
            <div className="ac__who">{counter.line}</div>
          ) : who03b === null || counter !== null ? (
            <FromLine row={row} utcOffsetMs={0} time={false} />
          ) : (
            <div className="ac__who">{who03b}</div>
          )}
          {det !== null && <div className="ac__det">{det}{!lockOnly && <GiveBackMethod row={b} />}</div>}
          {/* ⚠️ 01d v1.3.38 QA25-3: the older requests under this one */}
          {waiting !== null && waiting > 0 && (
            <div className="abn__waiting" data-stack-waiting="">
              {fill(t('alerts.stack_waiting'), { n: String(waiting) })}
            </div>
          )}
        </div>
        <button type="button" className={`btn btn--tone c-${counter?.late === true ? 'warn' : tone}`} onClick={open}>
          {t('alerts.open')}
          <Ico name="chev" />
        </button>
      </div>
    );
  };

  return (
    <div ref={stackRef} className={`abns${variant === 'side' ? '' : ` abns--${variant}`}`}>
      {drawn.map((i) => (i.row !== undefined ? rowNode(i.row) : i.stack !== undefined ? rowNode(i.stack, waitingNow ?? 0) : <Fragment key={i.key}>{i.node}</Fragment>))}
      {/* ⚠️ 01d v1.3.29 #134: on a phone the bar's room stays while a card shows (invisible, untouchable when empty) */}
      {more === 0 && single && drawn.length > 0 && (
        <div className="abn__more abn__more--room" aria-hidden="true">
          {fill(t('alerts.more_new'), { n: '0' })}
          <button type="button" className="btn" tabIndex={-1}>
            <Ico name="tray" />
            {t('alerts.open_inbox')}
          </button>
        </div>
      )}
      {more > 0 && (
        // ⚠️ 01d v1.3.28 #133 (6): the whole bar opens the Inbox (the full list): nothing hidden is lost
        <div className="abn__more" data-more-new="" onClick={(e) => {
          if (!(e.target as HTMLElement).closest('button')) onOpenInbox();
        }}>
          {fill(t('alerts.more_new'), { n: String(more) })}
          <button type="button" className="btn" onClick={onOpenInbox}>
            <Ico name="tray" />
            {t('alerts.open_inbox')}
          </button>
        </div>
      )}
    </div>
  );
}
