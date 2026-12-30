import type { BranchConfig, CloseDailySheetPayload, CloseDailySheetResult, InventoryDayResponse, InventoryReplacement, PriceReceiptPayload, PriceReceiptRequest, PriceReceiptResult, PurchaseOrderWire, PurchaseOpenDetails, ReceiptWire, ReceiveGoodsRequest, ReceiveGoodsResult, ReceiveTransferRequest, RecordCountRequest, RecordWasteRequest, ReverseInventoryEntryRequest, TodaysCostWire } from '@pos/events';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { shortDate } from '../../i18n/token-label';
import { newUlid } from '../../app/ulid';
import { timeText } from '../alerts/labels';
import { Ico } from '../alerts/ui';
import { money } from '../staff/orders/money';
import { createDayWatch } from '../staff/orders/order-screen/day-open';
import { START_DAY_HREF } from '../staff/orders/order-screen/DayNotStarted';
import { useShell } from '../staff/shell/hooks';
import { inventoryApi, type InventoryApi } from './api';
import { afterChange, goodsOfReceipt, isOut, lineQty } from './bill';
import { bare, billsKey, draftKey, EMPTY_BILLS, EMPTY_DRAFT, isApart, keptKey, lastUnit, loadBills, loadDraft, rememberUnit, saveBills, saveDraft, type ApartForm, type BillForm, type BillsDraft, type CountDraft, type Draft, type FormDay, type Line, type MoveForm, type OpenForm, type PriceForm, type ReceiveForm, type UndoForm } from './draft';
import { DeliveriesPage, DeliveriesRow, DL_START, type DlPlace } from './Deliveries';
import { adviceFor, countsNotSaved, endEntry, entryDay, ENTRY_CHANGED, ENTRY_SAVED, isLastNight, isMove, isStuck, loadEntry, loadRefused, OLD_MS, outcomeOf, saveEntry, saveRefused, type Entry, type Outcome, type Refused } from './entry';
import { adviceText, Bold, ENTRY_LABEL, lineText, NewDayLine, RefusedCard, WaitingCard } from './EntryCard';
import { buildLines, buildPrice, buildReceive, buildReplacement, buildWaste, CHUNK, cookedItems, EMPTY_LINE, isEmptyMove, newMove, priceNeedsNote, rawItems, receiptText, unpricedNames, valueAt, withReceipt, type FormItem } from './forms';
import { holdButtons, holdTaps } from '../purchase/useMoved';
import { OrderOfDelivery, OrderPick, OrderRates, ReceiveOrder, WhichOrder } from './ReceiveOrder';
import { pickedOf, leftOf, withOrders, atOrderRates } from './order-goods';
import { AddItem, BillLine, GoodsFields, MoveFields } from './MoveFields';
import { PaidSoFar, SettleField, SupplierField } from './SupplierFields';
import { day as billDay, named, rs } from '../suppliers/format';
import { FormsCard } from '../forms/FormsCard';
import { NewSupplier } from '../suppliers/SuppliersScreen';
import { AskDialog, EntryFirst, EntrySlot, Field, Fields, FormDialog, HubAway, Info, LargeDialog, Page, SendButton, StateLine, Summary, Toggle, keepFocus, useCanSend, useClearOfBar } from './parts';
import { costLabel, costValue, entryParts, errorText, fillLine, firstUnit, isolated, itemText, perWords, qtyText, readQty } from './qty';
import { closeApi } from './close/api';
import { useHashRoute } from '../../app/router';
import { CloseSection, type CloseAnswer, type ClosePage } from './close/CloseSection';
import { useDayRead } from './use-day-read';
import { OneThing } from '../purchase/OneThing';
import { OrderGoods } from '../purchase/OrderGoods';
import { OrderRow, type OrdersSeen } from '../purchase/OrderRow';
import { usePurchaseReads } from '../purchase/api';
import { amount, at as clockAt, countUnit, joined, num, plainAmount, po } from '../purchase/words';
import { DRAFT_CHANGED, useStoredDraft } from './use-stored-draft';

// 08 v1.4 Part D §8.1 (device screen "Inventory", 05a screen key `inventory`, D-1; works in the 05b staff tablet), S9,
// S10, S11, S14, S18, S19, §6.1–§6.6 with the v1.0.1 patch: Dp-4 / §6.3 (only the Close screen sends `business_day_id`
// on a cooked waste and pairs it with a recount; here a waste is one RecordWaste on the open day), Dp-6 / Dp-21 (count
// help texts), Dp-12 (a count always sends `business_day_id`). §6 command_id idempotency. Owner
// rulings G-6 / G-7 / G-10: every number and cost is the hub's (§6.6), never summed or converted here; the screen
// refuses nothing the hub allows — actions are only hidden per permission (S15), and the hub answers the rest.
// ⚠️ 08 v1.4.4 §8.3 (08e S-1a): the design, in the Pulse staff kit (S1a-1 – S1a-14); requests and rules unchanged.
// ⚠️ 08 v1.4.5 §8.4 (08e S-1b): every send is one stored entry (./entry.ts) with its own command_id; without an answer a
// card on top of every page settles it ("Try again" is the same command; a count is only checked), and a move names the
// open day it was typed for.
// ⚠️ 08 v1.4.6 §8.5 E3-15, E3-16 (08e S-2, S-3): prepared items that are only counted, and every item received.
// ⚠️ 08 v1.4.8 §8.7 E5-13 – E5-20 (08e S-5, S-7): the bill of a delivery, now or late; its forms (./forms.ts, ./MoveFields.tsx)
// and Deliveries (./Deliveries.tsx) stand with no day open too.
// Commands are not queueable (§6): typed, unsent values stay in a local draft per (branch, business_day_id, staff).

type AItem = InventoryDayResponse['a_items'][number];
type CookedItem = InventoryDayResponse['cooked_items'][number];
/** the line beside the pressed button; with `at`, only while that box still holds `was` (S1a-8, QA P1-06) */
type FormMsg = { text: string; at: string | null; was: string | null; tone?: 'warn' };
/** a question the hub or the form asks before a send; yes = the same send with the answer in it */
type Ask = { yes: () => void } & (
  | { k: 'qty'; stock_item_id: string; qty_stock_units: number; max_seen: number }
  | { k: 'price'; stock_item_id: string; per: TodaysCostWire['display_per']; ref: { kind: string; display_per: TodaysCostWire['display_per']; business_date?: string } }
  | { k: 'bill'; items: string; bill: string }
  | { k: 'gone'; what: string[] }
  /** ⚠️ 14 v0.3 P-15, P-16 */
  | { k: 'same'; date: string; amount_minor: number }
  | { k: 'sent_back'; amount_minor: number }
  /** ⚠️ 15 v0.3 O-23 */
  | { k: 'order'; orders: PurchaseOrderWire[]; today: string; pick: (o: PurchaseOrderWire | null) => void }
);

/**
 * S8 (packets only come by transfer): the items the branch config snapshot the shell already holds names as not a
 * packet (01a A-3 `inventory.items[].kind`). No kinds in the snapshot (none read yet, an older cloud) → an empty set:
 * every A-item is listed and the hub answers `not_packet`.
 */
function notPackets(snapshot: BranchConfig | null): ReadonlySet<string> {
  const inv = snapshot?.inventory;
  const items = inv !== null && typeof inv === 'object' ? (inv as { items?: unknown }).items : undefined;
  const out = new Set<string>();
  if (!Array.isArray(items)) return out;
  for (const x of items as unknown[]) {
    if (x === null || typeof x !== 'object') continue;
    const { stock_item_id: id, kind } = x as { stock_item_id?: unknown; kind?: unknown };
    if (typeof id === 'string' && typeof kind === 'string' && kind !== 'packet') out.add(id);
  }
  return out;
}

const MOVE_OF_ENTRY: Record<string, MoveForm['kind']> = { GoodsReceived: 'receive', StockTransferReceived: 'transfer', WasteRecorded: 'waste' };

/** S1a-3 / S1a-7: the hub holds a number for the item (0 is counted; "not counted" is not) */
const isCounted = (x: { count: AItem['count'] }): boolean => x.count !== null && x.count.qty_stock_units !== null;

/** S1a-3: the entries shown before "Show all" */
const ENTRIES_FIRST = 3;

const without = (kept: Draft['kept'], k: string): Draft['kept'] => Object.fromEntries(Object.entries(kept).filter(([x]) => x !== k));
/** nothing stands open over the count; what was typed is kept (S1a-4) */
function putAway(d: Draft): Draft {
  const kept = d.form === null ? d.kept : stash(d.kept, d.form);
  return d.form === null && d.undo === null ? d : { ...d, form: null, undo: null, kept: d.undo === null ? kept : stash(kept, d.undo) };
}
/** S1a-4: Back keeps the form. A refused one can come back beside another kept one of its kind: neither is dropped */
function stash(kept: Draft['kept'], f: OpenForm): Draft['kept'] {
  const k = keptKey(f);
  if (f.kind !== 'undo' && isEmptyMove(f as MoveForm)) return kept;
  const before = kept[k];
  return { ...kept, ...(before !== undefined && f.kind !== 'undo' && { [`${k}+`]: before }), [k]: f };
}
/** S1a-4: what Back kept for this action opens again; nothing kept → a new form, which takes the open day (S1b-9) */
function takeMove(d: Draft, kind: MoveForm['kind']): Draft {
  const at = [kind, `${kind}+`].find((k) => d.kept[k] !== undefined && !isEmptyMove(d.kept[k] as MoveForm));
  return at === undefined ? { ...d, form: newMove(kind) } : { ...d, form: d.kept[at] as MoveForm, kept: without(d.kept, at) };
}

/** ⚠️ 15 v0.3 O-29: the order a delivery is stored with */
const orderOf = (r: ReceiptWire | undefined): string => {
  const [o, after] = [r?.purchase?.orders ?? [], r?.purchase?.after ?? null];
  return o.length > 0 ? joined(o.map((x) => po('recv.opt', { no: num(x.order_no) }))) : after !== null ? po('recv.opt_after', { no: num(after.order_no) }) : po('recv.none');
};

/** S1b-9: the open day as last read. `closable` = the closed day that can still be counted (the hub's) */
type OpenDay = { k: 'unread' | 'lost' } | { k: 'none'; closable: string | null; last: string | null } | ({ k: 'day'; closable: string | null } & FormDay);

/** what a payload confirms, in the words of ./forms.ts */
function confirmedIn(payload: unknown, receipt?: ReceiptWire): Set<string> {
  type L = { stock_item_id?: string; line_no?: number; confirm_large?: true; confirm_large_price?: true; price_total_minor?: string | null };
  const p = payload as L & { lines?: L[]; replacement?: unknown; confirm_bill_difference?: true; confirm_price_removed?: true; confirm_same?: true; bill_total_minor?: string | null };
  if (p.replacement !== undefined) return confirmedIn(p.replacement);
  const out = new Set<string>();
  for (const l of [...(p.lines ?? []), p]) {
    const id = l.stock_item_id ?? receipt?.lines.find((x) => x.line_no === l.line_no)?.stock_item_id;
    if (l.confirm_large === true) out.add(id!);
    if (l.confirm_large_price === true) out.add(`price:${id}`);
    if (l.price_total_minor === null) out.add('removed');
  }
  if (p.confirm_bill_difference === true) out.add('bill');
  if (p.confirm_same === true) out.add('same');
  if (p.confirm_price_removed === true || p.bill_total_minor === null) out.add('removed');
  return out;
}
/** S1a-4 for the forms of no day: Back keeps them */
const keepBill = (d: BillsDraft, f: ApartForm): BillsDraft['kept'] => ({ ...d.kept, [keptKey(f)]: f });
/** the receipt's amounts, nothing typed yet */
const freshPrice = (r: ReceiptWire): PriceForm => ({ kind: 'price', receipt: r, goods: { kind: 'receive', ...goodsOfReceipt(r) }, note: '' });
const omit = <T,>(kept: Record<string, T>, k: string): Record<string, T> => Object.fromEntries(Object.entries(kept).filter(([x]) => x !== k));

type Asked = { id: string | null; page: 'count' | 'close' } | { id: null; page: 'waste' | 'deliveries'; /** a delivery to open */ receipt: string | null; /** P-41: to look at, no form */ look: boolean };
/** `#/inventory?day=…&page=count|close`; ⚠️ 14 v0.3 P-9, P-16: `page=waste&reason=sent_back`, `page=deliveries&receipt=…[&look=1]` */
function askedOf(route: string): Asked | null {
  const q = new URLSearchParams(route.split('?')[1] ?? '');
  const page = q.get('page');
  if (page === 'waste' || page === 'deliveries') return { id: null, page, receipt: q.get('receipt'), look: q.get('look') === '1' };
  return page === 'count' || page === 'close' ? { id: q.get('day'), page } : null;
}

/** 14 P-16 "Take the goods out of the stock": the Waste form with its reason */
const sentBack = (d: Draft): Draft => {
  if (d.form?.kind !== 'waste') return d;
  return { ...d, form: { ...d.form, stage: 'raw', line: d.form.stage === 'raw' ? d.form.line : EMPTY_LINE, reason: 'sent_back' } };
};

type Load = { status: 'loading' } | { status: 'error'; error: HubError } | { status: 'ready'; view: InventoryDayResponse };

export function InventoryScreen({ api: given }: { api?: InventoryApi }) {
  const shell = useShell();
  const api = useMemo(() => given ?? inventoryApi(shell.api), [given, shell.api]);
  const perm = shell.permissions;
  const canReceive = perm.allowed('receive-stock');
  const canWaste = perm.allowed('record-waste');
  const mayCount = perm.allowed('count-inventory');
  const staffId = shell.me?.staff_id ?? '';
  const offset = shell.clock.utcOffsetMs;

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  // ⚠️ 08 v1.4.7 E4-8a: the day and page a reminder's button asked for, kept until the hub answers for that day
  const route = useHashRoute();
  const [asked, setAsked] = useState<Asked | null>(() => askedOf(route));
  const askedNow = useRef(asked);
  askedNow.current = asked;
  const dayId = useRef<string | null>(asked?.id ?? null);
  const alive = useRef(true);
  const readNo = useRef(0);
  const [open, setOpen] = useState<OpenDay>({ k: 'unread' });
  /** what a day read says of the open day: an open one is it; the hub's default day closed, or none → none is open */
  const learn = useCallback((id: string | null, r: HubResult<InventoryDayResponse>) => {
    if (r.ok && r.data.day_state === 'open') setOpen({ k: 'day', id: r.data.business_day_id, date: r.data.business_date, closable: r.data.closable_day?.business_day_id ?? null });
    else if (id === null && r.ok) setOpen({ k: 'none', closable: r.data.business_day_id, last: r.data.business_date });
    else if (id === null && !r.ok && r.error.kind === 'api' && r.error.status >= 400 && r.error.status < 500) setOpen({ k: 'none', closable: null, last: null });
    else if (id === null) setOpen((o) => (o.k === 'unread' ? { k: 'lost' } : o));
  }, []);
  /** reads the shown day, or the day `id` (null = the hub's default); false = not read (`keep`: the shown day stays) */
  const read = useCallback(
    async (id: string | null = dayId.current, keep = false): Promise<boolean> => {
      const mine = (readNo.current += 1);
      const r = await api.day(id);
      // a later read answers for this one
      if (!alive.current || mine !== readNo.current) return r.ok;
      learn(id, r);
      if (r.ok) {
        dayId.current = r.data.business_day_id;
        setLoad({ status: 'ready', view: r.data });
      } else if (id === null && r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_FOUND') {
        // S1a-3 (QA P1-34): the hub has no day to show, so none is shown ("Start the day first")
        dayId.current = null;
        setLoad({ status: 'error', error: r.error });
      } else if (!keep && !(r.error.kind === 'network' && r.error.aborted === true)) setLoad((prev) => (prev.status === 'ready' && r.error.kind === 'network' ? prev : { status: 'error', error: r.error }));
      return r.ok;
    },
    [api, learn],
  );
  const openNo = useRef(0);
  const ordersSeen = useRef<OrdersSeen | null>(null);
  /** S1b-9: the open day read on its own; the shown page never moves by it */
  const readOpen = useCallback(async () => {
    const mine = (openNo.current += 1);
    const r = await api.day(null);
    if (!alive.current || mine !== openNo.current) return;
    learn(null, r);
    // the shown day, read again: its last deliveries are the form's grey rates (E5-13, QA P5-09)
    if (r.ok && r.data.business_day_id === dayId.current) setLoad({ status: 'ready', view: r.data });
  }, [api, learn]);
  useEffect(() => {
    alive.current = true;
    void read();
    // §6: the screen refetches inventory-day on focus (no WS message)
    const again = () => void read();
    window.addEventListener('focus', again);
    window.addEventListener(DRAFT_CHANGED, again);
    return () => {
      alive.current = false;
      window.removeEventListener('focus', again);
      window.removeEventListener(DRAFT_CHANGED, again);
    };
  }, [read]);
  // S1a-9: the hub is back (00 CR-6) → the day is read again by itself
  const live = shell.live as typeof shell.live | undefined;
  useEffect(() => live?.subscribe((m) => m.kind === 'reconnect' && void read()), [live, read]);
  // S1a-9 (QA P1-26): no day to show and one opens, here or on another device → it is read once
  const noDay = load.status !== 'ready';
  useEffect(() => (noDay ? live?.subscribe((m) => m.kind === 'event' && m.event.event_type === 'BusinessDayOpened' && void read(askedNow.current === null ? null : undefined)) : undefined), [live, read, noDay]);

  // S1a-9 (QA P3-03): the open day on the page closes, here or on another device → it is read once, by its id
  const openShown = load.status === 'ready' && load.view.day_state === 'open';
  useEffect(() => (openShown ? live?.subscribe((m) => m.kind === 'event' && m.event.event_type === 'BusinessDayClosed' && void read(dayId.current, true)) : undefined), [live, read, openShown]);

  // S1a-3 (QA P1-33): is a day open, from what the staff socket carries (no read): then a closed day has its way back
  const [dayOpen, setDayOpen] = useState(false);
  useEffect(() => {
    if (live === undefined) return;
    const watch = createDayWatch(live);
    const now = () => setDayOpen(watch.state() === 'open');
    now();
    const off = watch.subscribe(now);
    return () => {
      off();
      watch.dispose();
    };
  }, [live]);

  const view = load.status === 'ready' ? load.view : null;
  const key = view === null ? null : draftKey(shell.meta.branchId, view.business_day_id, staffId);
  const [draft, setDraft] = useStoredDraft<Draft>(key, EMPTY_DRAFT, loadDraft, saveDraft);

  const [weeklyToo, setWeeklyToo] = useState<readonly string[]>([]);
  const orderReads = usePurchaseReads();
  const [goodsPage, setGoodsPage] = useState<'order' | 'one' | 'orders' | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean; at: 'top' | 'count' } | null>(null);
  const [formMsgNow, setFormMsg] = useState<FormMsg | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  /** ⚠️ 14 v0.3 P-19 "New supplier: Ali" */
  const [newSupplier, setNewSupplier] = useState<{ name: string; done: (s: { supplier_id: string; name: string }) => void } | null>(null);
  const [bills, setBills] = useStoredDraft<BillsDraft>(billsKey(shell.meta.branchId, staffId), EMPTY_BILLS, loadBills, saveBills);
  // ⚠️ 08 v1.4.8 E5-16: the page of the deliveries; `dlTick`: one was saved, priced or undone here
  const [dlOpen, setDlOpen] = useState(false);
  const [dlTick, setDlTick] = useState(0);
  const dlPlace = useRef<DlPlace>(DL_START);

  // ------------------------------------------------------------------------------- 08 v1.4.5 §8.4: the stored entry
  const branchId = shell.meta.branchId;
  const readRef = useRef(read);
  readRef.current = read;
  /** the page of a send is gone, or another person has it: its answer is not this page's to act on */
  const who = useRef(staffId);
  who.current = staffId;
  const [entry, setEntry] = useState<Entry | null>(() => loadEntry(branchId));
  const [notice, setNotice] = useState<Refused | null>(() => loadRefused(branchId));
  useEffect(() => {
    const again = () => {
      setEntry(loadEntry(branchId));
      setNotice(loadRefused(branchId));
    };
    again();
    window.addEventListener(ENTRY_CHANGED, again);
    window.addEventListener('storage', again);
    // S1b-7: the first answer came after its own page had gone: this one says it
    const saved = (x: Event) => {
      setEntryMsg({ text: fill(t('inventory.entry.saved'), { line: (x as CustomEvent<string>).detail }), tone: 'ok' });
      setDlTick((n) => n + 1);
      void readRef.current();
    };
    window.addEventListener(ENTRY_SAVED, saved);
    return () => {
      window.removeEventListener(ENTRY_SAVED, saved);
      window.removeEventListener(ENTRY_CHANGED, again);
      window.removeEventListener('storage', again);
    };
  }, [branchId]);
  /** S1b-6: the tap locks the form, before any render */
  const sending = useRef(false);
  /** the form of a first send: out of its slot, on the screen until the answer */
  const [sendingForm, setSendingForm] = useState<OpenForm | null>(null);
  /** the entry's own first send runs here: no card yet */
  const [firstId, setFirstId] = useState<string | null>(null);
  const waiting = entry !== null && entry.command_id !== firstId ? entry : null;
  /** what the card's last try said; the result of an entry the card settled */
  const [entryNote, setEntryNote] = useState<{ of: string; text: string | null } | null>(null);
  const [entryMsg, setEntryMsg] = useState<{ text: string; tone: 'ok' | 'danger' } | null>(null);
  const [nudge, setNudge] = useState(false);
  const [closeAnswer, setCloseAnswer] = useState<CloseAnswer | null>(null);
  const [entryTick, setEntryTick] = useState(0);
  const [noticeTick, setNoticeTick] = useState(0);
  // S1a-8: which button is sending ("Saving…"); every send button is off meanwhile
  const [busyAt, setBusyAt] = useState<'form' | 'count' | 'close' | 'entry' | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [allEntries, setAllEntries] = useState(false);
  const busy = busyAt !== null || closeBusy;
  const canSendNow = useCanSend();
  // S1a-7: the item whose typed number is not one; the items whose other figures are open
  const [badRow, setBadRow] = useState<string | null>(null);
  const [figsOf, setFigsOf] = useState<ReadonlySet<string>>(new Set());
  const [closePage, setClosePage] = useState<ClosePage>(null);
  // S1a-3: an earlier day opened from the open one: its head has "‹ Back to today"
  const [away, setAway] = useState(false);
  const [scroller, clearOfBar] = useClearOfBar();
  const [focusItem, setFocusItem] = useState<string | null>(null);
  useEffect(() => {
    if (focusItem === null || closePage !== null) return;
    setFocusItem(null);
    const el = document.getElementsByName(`count.${focusItem}`)[0];
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus();
  }, [focusItem, closePage]);
  // E5-15: "Change it" → the rate box, once the question is gone
  const [focusBox, setFocusBox] = useState<string | null>(null);
  useEffect(() => {
    if (focusBox === null) return;
    setFocusBox(null);
    document.getElementsByName(focusBox)[0]?.focus();
  }, [focusBox]);
  // S1a-8 (QA P1-19): "Saved" is seen: a line at the page's top comes into view when it is said
  const topText = msg !== null && msg.at === 'top' ? msg : null;
  useEffect(() => {
    if (topText !== null) document.querySelector('.inv .inv__top')?.scrollIntoView?.({ block: 'center' });
  }, [topText]);
  // S1b-8: the card, and what it settled, come into view; also when the waiting kind's own button is tapped
  const waitingId = waiting?.command_id ?? null;
  const noticeId = notice?.command_id ?? null;
  useEffect(() => {
    if (waitingId !== null || noticeId !== null || entryMsg !== null) document.querySelector('.inv .inv-slot')?.scrollIntoView?.({ block: 'center' });
  }, [waitingId, noticeId, entryMsg, nudge]);
  useEffect(() => {
    setNudge(false);
  }, [waitingId]);

  // S1b-9: the open day, read when a form opens and again while a form or a card needs it
  const formOpen = draft.form !== null;
  useEffect(() => {
    if (!formOpen) return;
    setOpen({ k: 'unread' });
    void readOpen();
  }, [formOpen, readOpen]);
  const needOpen = formOpen || waitingId !== null || noticeId !== null;
  useEffect(() => {
    if (!needOpen) return;
    const again = () => {
      void readOpen();
      setEntryTick((x) => x + 1);
      setNoticeTick((x) => x + 1);
    };
    window.addEventListener('focus', again);
    const off = live?.subscribe((m) => {
      if (m.kind !== 'reconnect' && !(m.kind === 'event' && m.event.event_type === 'BusinessDayOpened')) return;
      again();
    });
    return () => {
      window.removeEventListener('focus', again);
      off?.();
    };
  }, [needOpen, live, readOpen]);
  // Dp-21 (QA P2-06): a closed day's count left open while days go by: is it still last night's?
  const closedShown = view !== null && view.day_state === 'closed';
  useEffect(() => {
    if (!closedShown || needOpen) return;
    const again = () => void readOpen();
    window.addEventListener('focus', again);
    const off = live?.subscribe((m) => {
      if (m.kind === 'reconnect' || (m.kind === 'event' && m.event.event_type === 'BusinessDayClosed')) again(); // a day that opens changes no "last night"
    });
    return () => {
      window.removeEventListener('focus', again);
      off?.();
    };
  }, [closedShown, needOpen, live, readOpen]);
  const readsOk = shell.readsOk !== false;
  const openLost = formOpen && open.k === 'lost';
  const wasOk = useRef(readsOk);
  useEffect(() => {
    if (readsOk && !wasOk.current && openLost) void readOpen();
    wasOk.current = readsOk;
  }, [readsOk, openLost, readOpen]);
  // a form with no day takes the first day that opens
  const openId = open.k === 'day' ? open.id : null;
  const openDate = open.k === 'day' ? open.date : null;
  const dayless = draft.form !== null && draft.form.day === null;
  useEffect(() => {
    if (dayless && openId !== null && openDate !== null) setDraft((d) => (d.form === null || d.form.day !== null ? d : { ...d, form: { ...d.form, day: { id: openId, date: openDate } } }));
    // `setDraft` is new on every render and writes the same slot
  }, [dayless, openId, openDate]);
  // S1b-12: a v1.4.4 draft's own kept command ids are of no use any more
  useEffect(() => {
    if (key === null) return;
    try {
      window.localStorage.removeItem(`${key}.pending`);
    } catch {
      /* a private window */
    }
  }, [key]);

  // E5-16: the deliveries without an amount, read with the day; a failed read = the row without a number
  const [missing, setMissing] = useState<{ total: number; receipts: ReceiptWire[] } | null>(null);
  const loaded = load.status;
  const closing = closePage !== null;
  useEffect(() => {
    if (loaded === 'loading') return;
    let on = true;
    const next = async (cursor: string | null, before: ReceiptWire[]): Promise<void> => {
      const r = await api.receipts({ show: 'missing', limit: 50, ...(cursor !== null && { cursor }) });
      if (!on) return;
      if (!r.ok) return before.length === 0 ? setMissing(null) : undefined;
      const receipts = [...before, ...r.data.receipts];
      setMissing({ total: r.data.total, receipts });
      // E5-19: Close names tonight's deliveries, wherever they stand in the list
      if (closing && r.data.next_cursor !== null) await next(r.data.next_cursor, receipts);
    };
    void next(null, []);
    return () => {
      on = false;
    };
  }, [api, view, loaded, dlTick, closing]);

  /** a day read beside the shown one: the same day → the page shows it too (S1a-9, one read) */
  const seen = (x: InventoryDayResponse) => {
    learn(x.business_day_id, { ok: true, data: x });
    if (x.business_day_id === dayId.current) setLoad({ status: 'ready', view: x });
  };
  const waitingDay = useDayRead(api, waiting === null ? null : entryDay(waiting).id, entryTick, seen, null); // its list is "checked" by its own read only
  const noticeDay = useDayRead(api, notice === null ? null : notice.day.id, noticeTick, seen, view);
  const formDay: FormDay | null = draft.form === null ? null : draft.form.day === undefined ? (view === null ? null : { id: view.business_day_id, date: view.business_date }) : draft.form.day;
  const formOver = formDay !== null && openId !== null && openId !== formDay.id;
  const formOverDay = useDayRead(api, formOver ? formDay.id : null, noticeTick, seen, view);

  // S1a-8 (QA P1-15, P1-17): the box a refused Save marked comes into view, clear of the buttons (its scroll margin: the CSS)
  const refusedAt = formMsgNow !== null && formMsgNow.at !== null ? formMsgNow : null;
  // QA P1-35: each refusal of the count is a new line, so the same row comes into view again
  const refusedCount = badRow !== null && msg !== null && msg.at === 'count' && msg.error ? msg : null;
  useEffect(() => {
    if (refusedAt !== null || refusedCount !== null) document.querySelector(':is(.inv-dlg, .inv) :is([aria-invalid="true"], .inv-chips.is-bad)')?.scrollIntoView?.({ block: 'start' });
  }, [refusedAt, refusedCount]);

  /**
   * G-18 (a) / Dp-21: open another day by its id (the hub's `closable_day`: last night's day, still without a sheet);
   * the screen then shows that day, so its counts carry that `business_day_id` (Dp-12).
   */
  const openDay = async (id: string): Promise<boolean> => {
    setMsg(null);
    // S1b-9, S1b-10: a move form left open on that day cannot be sent any more and must not cover its count
    if (id !== dayId.current) patchDraft(draftKey(branchId, id, staffId), putAway);
    if (!(await read(id, true))) {
      setMsg({ text: t('inventory.hub_down'), error: true, at: 'top' });
      return false;
    }
    setAway(true);
    return true;
  };
  // E4-8a: a button tapped while this screen is open
  useEffect(() => {
    const a = askedOf(route);
    if (a === null || a === askedNow.current || JSON.stringify(a) === JSON.stringify(askedNow.current)) return;
    setAsked(a);
    dayId.current = a.id;
    setLoad({ status: 'loading' });
    void read();
  }, [route, read]);
  // E4-8a: the hub answered: that day and page, or its default day when it refuses the id or the day has a sheet by now
  useEffect(() => {
    if (asked === null || load.status === 'loading') return;
    const refused = load.status === 'error' && load.error.kind === 'api' && (load.error.status === 404 || load.error.status === 400);
    if (load.status === 'error' && !refused) return;
    setAsked(null);
    window.history.replaceState(null, '', '#/inventory');
    if (asked.page === 'deliveries') return void openDeliveries(asked.receipt, asked.look);
    if (asked.page === 'waste') {
      setClosePage(null);
      setDlOpen(false);
      if (load.status === 'ready' && canWaste) setDraft((d) => sentBack(takeMove(putAway(d), 'waste')));
      return;
    }
    if (load.status === 'error' || load.view.sheet !== null) {
      if (asked.id === null) return;
      dayId.current = null; // the default from here on, also when this read is lost
      void read(null);
      return;
    }
    // a form left open must not cover the count; what was typed is kept (S1a-4)
    setDraft(putAway);
    setClosePage(asked.page === 'close' && perm.allowed('close-daily-sheet') && load.view.day_state === 'closed' ? 'close' : null);
  }, [asked, load]);
  /** S1a-3: back to the hub's default day (today); the shown day stays only when the read got no answer */
  const home = () => {
    setClosePage(null);
    setDlOpen(false);
    setAway(false);
    setMsg(null);
    void read(null, true);
  };

  /** what is typed, wherever it is stored: the shown slot, or another day's or person's */
  const keyNow = useRef(key);
  keyNow.current = key;
  const patchDraft = (at: string, fn: (d: Draft) => Draft) => {
    if (at === keyNow.current) return setDraft(fn);
    saveDraft(at, fn(loadDraft(at)));
  };
  const openAgain = (f: OpenForm) => (d: Draft): Draft =>
    f.kind === 'undo' ? { ...d, undo: f, kept: d.undo === null ? d.kept : stash(d.kept, d.undo) } : { ...d, form: f as MoveForm, kept: d.form === null ? d.kept : stash(d.kept, d.form) };

  /** the same for the forms of no day */
  const patchBills = (staff: string, fn: (d: BillsDraft) => BillsDraft) => {
    if (staff === staffId) return setBills(fn);
    const at = billsKey(branchId, staff);
    saveBills(at, fn(loadBills(at)));
  };
  /** a form goes back to where it came from; what stands there is kept */
  const putBack = (f: OpenForm, staff: string, at: string) => {
    if (!isApart(f)) return patchDraft(at, openAgain(f));
    patchBills(staff, (d) =>
      f.kind === 'undo' ? { ...d, undo: f, kept: d.undo === null ? d.kept : keepBill(d, d.undo) } : { ...d, form: f as PriceForm | BillForm, kept: d.form === null ? d.kept : keepBill(d, d.form) },
    );
  };

  const callOf = (e: Entry): Promise<HubResult<unknown>> => {
    const [p, id] = [e.payload, e.command_id];
    if (e.cmd === 'receive') return api.receive(p as ReceiveGoodsRequest, id);
    if (e.cmd === 'transfer') return api.transfer(p as ReceiveTransferRequest, id);
    if (e.cmd === 'waste') return api.waste(p as RecordWasteRequest, id);
    if (e.cmd === 'reverse') return api.reverse(p as ReverseInventoryEntryRequest, id);
    if (e.cmd === 'count') return api.count(p as RecordCountRequest, id);
    if (e.cmd === 'price') return api.price(p as PriceReceiptRequest, id);
    if (e.cmd === 'bill') return api.receive(p as ReceiveGoodsRequest, id);
    return closeApi(shell.api).close(p as CloseDailySheetPayload, id);
  };
  const left = () => !alive.current || who.current !== staffId;
  type NewEntry = Pick<Entry, 'cmd' | 'payload' | 'items' | 'day'> & { open?: FormDay; form?: OpenForm; counts?: Entry['draft']['counts']; before?: Entry['draft']['before'] };
  /**
   * S1b-6: stored, then sent. null = nothing was sent (a send runs, or an entry of another page waits). An answer ends
   * the stored entry only when it is its own; "kept" leaves it, and the card shows.
   */
  async function sendNew(x: NewEntry): Promise<Outcome | null> {
    if (sending.current || left() || loadEntry(branchId) !== null) return null;
    sending.current = true;
    const e: Entry = {
      command_id: newUlid(),
      cmd: x.cmd,
      payload: x.payload,
      day: x.day,
      open: x.open ?? null,
      staff_id: staffId,
      name: shell.me?.name ?? '',
      at: shell.clock.nowMs(),
      items: x.items,
      draft: { key: draftKey(branchId, x.day.id, staffId), form: x.form ?? null, counts: x.counts ?? {}, before: x.before ?? {} },
      tries: 0,
    };
    setEntryMsg(null);
    setMsg(null); // S1a-8 (QA P2-11): it speaks of the send before
    setFirstId(e.command_id);
    saveEntry(branchId, e);
    if (x.form !== undefined) {
      const f = x.form;
      setSendingForm(f);
      if (isApart(f)) patchBills(staffId, (d) => (f.kind === 'undo' ? { ...d, undo: null } : { ...d, form: null }));
      else patchDraft(e.draft.key, (d) => (f.kind === 'undo' ? { ...d, undo: null } : { ...d, form: null }));
    }
    setBusyAt(x.cmd === 'count' ? 'count' : x.cmd === 'close' ? 'close' : 'form');
    const o = outcomeOf(await callOf(e));
    const gone = left();
    // S1b-7: a refusal nobody is there to read keeps the entry: "Try again" on the card gets it again, and says why
    const mine = o.k === 'kept' || (gone && o.k === 'refused') || endEntry(branchId, e.command_id);
    if (o.k === 'saved' && mine) billSaved(e);
    done();
    if (x.form !== undefined && !gone && o.k === 'saved') holdButtons();
    setSendingForm(null);
    setFirstId(null);
    if (gone) {
      if (o.k === 'saved' && mine) {
        if (e.cmd === 'count') emptySent(e.draft.key, e.draft.counts);
        window.dispatchEvent(new CustomEvent(ENTRY_SAVED, { detail: lineText(e) }));
      }
      return null;
    }
    if (o.k === 'kept') {
      setEntryNote({ of: e.command_id, text: keptText(o) });
      return o;
    }
    // settled meanwhile on a screen opened again: that one has said it
    if (!mine) return null;
    if (o.k === 'refused') refusedEntry(e, o.error);
    return o;
  }
  /** E5-20: the refused delivery's bill is saved: its card ends, and the form kept for a second try */
  const billSaved = (e: Entry) => {
    const f = e.draft.form;
    if (f?.kind !== 'bill') return;
    const r = loadRefused(branchId);
    if (r?.command_id === f.of) {
      saveRefused(branchId, null);
      const same = (x: OpenForm | undefined) => x?.kind === 'receive' && JSON.stringify(x.lines) === JSON.stringify(r.form?.lines);
      patchDraft(draftKey(branchId, r.day.id, r.staff_id), (d) => ({ ...d, kept: Object.fromEntries(Object.entries(d.kept).filter(([, x]) => !same(x))) }));
    }
    patchBills(e.staff_id, (d) => ({ ...d, kept: omit(d.kept, keptKey(f)) }));
  };
  /** what "Saved" says of a late amount, or of a bill alone (E5-17, E5-20) */
  const savedText = (e: Entry, data: unknown): string => {
    if (e.cmd === 'bill') return fill(t('inventory.bill_only.saved'), { date: shortDate(e.day.date) });
    if (e.cmd !== 'price') return fill(t('inventory.entry.saved'), { line: lineText(e) });
    if (data === null) return t('inventory.saved');
    const f = e.draft.form as PriceForm;
    const moved = (data as PriceReceiptResult).items.filter((x) => x.after !== null && JSON.stringify(x.before) !== JSON.stringify(x.after));
    if (moved.length === 0) return t('inventory.price.no_change');
    return `${t('inventory.saved').replace(/[.۔]$/, '')}. ${moved.map((x) => fillLine(t('inventory.price.now'), { name: f.receipt.lines.find((l) => l.stock_item_id === x.stock_item_id)?.name ?? x.stock_item_id, cost: costValue(x.after) })).join(' ')}`;
  };
  const keptText = (o: Outcome): string | null => {
    if (o.k !== 'kept') return null;
    if (o.error.kind === 'signed_out' || (o.error.kind === 'api' && o.error.status === 401)) return t('inventory.entry.signed_out');
    return o.error.kind === 'api' && o.error.status === 403 ? t('inventory.entry.denied') : null;
  };

  /** S1b-7, S1b-10: the hub has not stored it; the form goes back, or its day is over */
  function refusedEntry(e: Entry, error: Extract<HubError, { kind: 'api' }>): void {
    const f = e.draft.form;
    const over = isMove(e.cmd) && (error.code === 'BUSINESS_DAY_NOT_OPEN' || (error.code === 'INVENTORY_DAY_NOT_ALLOWED' && error.details['reason'] === 'other_day_open'));
    if (over && isMove(e.cmd)) {
      const of = entryDay(e);
      if (f !== null) patchDraft(draftKey(branchId, of.id, e.staff_id), (d) => ({ ...d, kept: stash(d.kept, { ...f, day: of }) }));
      saveRefused(branchId, { command_id: e.command_id, cmd: e.cmd, day: of, closed: error.code === 'BUSINESS_DAY_NOT_OPEN', staff_id: e.staff_id, name: e.name, at: e.at, items: e.items, ...(f?.kind === 'receive' && { form: f }) });
      return void readOpen();
    }
    // S19 (QA P2-07): undone meanwhile on another device: the list still shows it
    if (error.code === 'INVENTORY_ENTRY_REVERSED') void read();
    if (f?.kind === 'price') setDlTick((x) => x + 1);
    const mine = e.staff_id === staffId && (keyNow.current !== null || (f !== null && isApart(f)));
    if (!mine || (f === null && e.cmd !== 'close')) {
      // where its person comes in: a move's own day, else the day it was typed on
      if (f !== null) putBack(f, e.staff_id, isMove(e.cmd) ? draftKey(branchId, entryDay(e).id, e.staff_id) : e.draft.key);
      if (e.cmd === 'count') return; // its own line is at the count
      const why = (error.code === 'INVENTORY_LARGE_QUANTITY' ? t('inventory.large.title') : refusalText(f, error)).replace(/[.۔]$/, '');
      return setEntryMsg({ text: fill(t('inventory.entry.back_to'), { line: lineText(e), why, name: isolated(e.name) }), tone: 'danger' });
    }
    if (f === null) return;
    if (!isApart(f)) {
      setClosePage(null);
      setDlOpen(false);
    }
    // E5-18: a receipt's correction from before v1.4.8 does not know its receipt: the Undo opens again without it
    if (f.kind === 'undo' && f.correct?.kind === 'receive' && f.receipt === undefined) {
      putBack({ ...f, correct: null }, staffId, keyNow.current ?? '');
      return setFormMsg({ text: refusalText(f, error), at: null, was: null });
    }
    putBack(f, staffId, keyNow.current ?? '');
    const receipt = f.kind === 'price' || f.kind === 'undo' ? f.receipt : undefined;
    const again = (word: string) => () => {
      // 14 P-16 is asked here, before the first send
      const confirm = new Set([...confirmedIn(e.payload, receipt), 'sent_back', word]);
      if (f.kind === 'undo') void submit.current.undo(f, confirm);
      else if (f.kind === 'price') void submit.current.price(f, confirm);
      else if (f.kind === 'bill') void submit.current.bill(f, confirm);
      else void submit.current.move(f, confirm);
    };
    const d = error.details;
    const id = String(d['stock_item_id']);
    if (error.code === 'INVENTORY_LARGE_QUANTITY') return askLarge(error, again(id));
    // E5-15, E5-14: the hub's questions about the money
    if (error.code === 'INVENTORY_LARGE_PRICE') return setAsk({ k: 'price', stock_item_id: id, per: d['display_per'] as TodaysCostWire['display_per'], ref: d['reference'] as Extract<Ask, { k: 'price' }>['ref'], yes: again(`price:${id}`) });
    if (error.code === 'INVENTORY_BILL_MISMATCH') return setAsk({ k: 'bill', items: money(Number(d['items_total_minor'])), bill: money(Number(d['bill_total_minor'])), yes: again('bill') });
    // ⚠️ 15 v0.3 O-22, O-23
    if (error.code === 'PURCHASE_ORDER_CHANGED') return void ordersAgain(f);
    if (error.code === 'PURCHASE_ORDER_OPEN' && (f.kind === 'receive' || f.kind === 'bill')) return void askOrder(f, new Set([...confirmedIn(e.payload), 'sent_back']), (d['orders'] as PurchaseOpenDetails['orders']).map((o) => o.order_id));
    if (error.code === 'SUPPLIER_BILL_SAME') return setAsk({ k: 'same', date: String(d['date']), amount_minor: Number(d['amount_minor']), yes: again('same') });
    const named = f.kind === 'bill' && d['reason'] === 'item_not_counted' && Array.isArray(d['stock_item_ids']) ? `has:${d['stock_item_ids'].join(',')}` : null;
    setFormMsg({ text: refusalText(f, error), at: named, was: named === null ? null : valueAt(f, named) });
    if (error.code === 'INVENTORY_PRICE_CHANGED' && receipt !== undefined) void readAgain(f as PriceForm | UndoForm, receipt);
  }
  /** a refused form's line; E5-20 names what that night's count does not hold */
  const refusalText = (f: OpenForm | null, error: Extract<HubError, { kind: 'api' }>): string => {
    const ids = error.details['stock_item_ids'];
    if (f?.kind !== 'bill' || error.details['reason'] !== 'item_not_counted' || !Array.isArray(ids)) return errorText(error);
    return fill(t(ids.length === 1 ? 'inventory.bill_only.not_counted_one' : 'inventory.bill_only.not_counted'), { names: ids.map((x) => isolated(f.items.find((i) => i.stock_item_id === x)?.name ?? String(x))).join(', '), date: shortDate(f.night.date) });
  };
  /** `INVENTORY_PRICE_CHANGED`: the receipt as it is now; what was typed stays where nothing changed (E5-17) */
  async function readAgain(f: PriceForm | UndoForm, was: ReceiptWire): Promise<void> {
    const r = await api.receipts({ event_id: was.event_id });
    const now = r.ok ? r.data.receipts[0] : undefined;
    if (left() || now === undefined) return;
    if (f.kind === 'price') return setBills((d) => (d.form?.kind === 'price' && d.form.receipt.event_id === was.event_id ? { ...d, form: { ...d.form, receipt: now, goods: afterChange(d.form.goods, was, now) } } : d));
    editUndo(f, (u) => (u.event_id === f.event_id && u.correct?.kind === 'receive' ? { ...u, receipt: now, correct: afterChange(u.correct, was, now) } : u));
  }
  /** ⚠️ 15 v0.3: the goods of an open form, in the slot it stands in */
  const goodsIn = (f: OpenForm): ReceiveForm | null => (f.kind === 'receive' ? f : f.kind === 'bill' || f.kind === 'price' ? f.goods : f.kind === 'undo' && f.correct?.kind === 'receive' ? f.correct : null);
  const patchGoods = (f: OpenForm, fn: (g: ReceiveForm) => ReceiveForm) => {
    if (f.kind === 'undo') editUndo(f, (u) => (u.correct?.kind === 'receive' ? { ...u, correct: fn(u.correct) } : u));
    else if (f.kind === 'bill') setBills((d) => (d.form?.kind === 'bill' ? { ...d, form: { ...d.form, goods: fn(d.form.goods) } } : d));
    else setDraft((d) => (d.form?.kind === 'receive' ? { ...d, form: fn(d.form) } : d));
  };
  /** O-22: somebody was first: the orders as they are now; what was written stays, and what happened is said */
  async function ordersAgain(f: OpenForm): Promise<void> {
    const had = goodsIn(f)?.orders ?? [];
    const got = await Promise.all(had.map((o) => orderReads.order(o.order_id)));
    if (left()) return;
    const lost = got.find((r) => !r.ok);
    if (lost !== undefined && !lost.ok) return setFormMsg({ text: errorText(lost.error), at: null, was: null });
    const now = got.flatMap((r) => (r.ok ? [r.data] : []));
    const said = now.map((r, i) => {
      if (r.order.last_seq === had[i]!.seen_seq) return null;
      const no = num(r.order.order_no);
      const came = (id: string) => (r.order.lines.find((l) => l.order_line_id === id)?.arrived ?? 0) - (had[i]!.lines.find((l) => l.order_line_id === id)?.arrived ?? 0);
      const d = r.deliveries.at(-1);
      if (d === undefined || !r.order.lines.some((l) => came(l.order_line_id) > 0)) return po('recv.changed', { no });
      const lines = d.lines.filter((l) => l.order_line_id !== null);
      const name = (id: string) => r.order.lines.find((l) => l.stock_item_id === id)?.name ?? '';
      const qty = joined(lines.map((l) => (r.order.lines.length > 1 ? `${named(name(l.stock_item_id))} ` : '') + amount(l.qty, l.stock_unit)));
      return po('recv.wrote', { name: d.by_name === null ? po('somebody') : named(d.by_name), qty, no, time: clockAt(d.at, shell.clock.utcOffsetMs) });
    });
    // an order that waits for approval now takes no goods
    const orders = now.filter((r) => r.order.state !== 'waiting').map((r) => pickedOf(r.order));
    patchGoods(f, (g) => ({ ...g, orders: orders.length === 0 ? undefined : orders, ...(orders.length === 0 && { rest: undefined, billing: undefined }) }));
    setFormMsg({ text: [...said.filter((x) => x !== null), po('recv.yours')].join(' '), at: null, was: null, tone: 'warn' });
  }
  /** O-23: "Is this order 41?" Yes with something of it left → its rest is shown first, else it is saved */
  async function askOrder(f: MoveForm & { kind: 'receive' } | BillForm, confirm: Set<string>, ids: readonly string[]): Promise<void> {
    const got = await Promise.all(ids.map((id) => orderReads.order(id)));
    if (left()) return;
    const orders = got.flatMap((r) => (r.ok ? [r.data.order] : []));
    if (orders.length < ids.length) return setFormMsg({ text: t('errors.PURCHASE_ORDER_OPEN'), at: null, was: null });
    const items = f.kind === 'bill' ? f.items : raw;
    const pick = (o: PurchaseOrderWire | null) => {
      setAsk(null);
      holdTaps();
      const goods = goodsIn(f)!;
      const next: ReceiveForm = o === null ? { ...goods, separate: true } : withOrders(goods, [pickedOf(o)], items, unitFor(items), 'none');
      patchGoods(f, () => next);
      if (f.kind === 'bill') return void submit.current.bill({ ...f, goods: next }, confirm);
      if (o === null || (leftOf(next, items)?.items.length ?? 1) === 0) void submit.current.move({ ...next, day: f.day ?? null }, confirm);
    };
    setAsk({ k: 'order', orders, today: got[0]!.ok ? got[0]!.data.today : '', pick, yes: () => {} });
  }
  /** O-18: "It came": Receive with the order; what is typed for another delivery is never dropped for it */
  async function cameFor(order_id: string): Promise<void> {
    if (waiting?.cmd === 'receive') return setNudge(true);
    setFormMsg(null);
    setMsg(null);
    setEntryMsg(null);
    setBusyAt('form');
    const [r, s] = await Promise.all([orderReads.order(order_id), api.suppliers()]);
    setBusyAt(null);
    if (left()) return;
    setGoodsPage(null);
    if (!r.ok) return setMsg({ text: errorText(r.error), error: true, at: 'top' });
    const o = r.data.order;
    const open = takeMove(draft, 'receive').form as ReceiveForm;
    const other = !isEmptyMove(open) && !(open.orders ?? []).some((x) => x.order_id === order_id);
    const daily = s.ok && s.data.suppliers.find((x) => x.supplier_id === o.supplier_id)?.cadence === 'daily';
    setDraft((d) => {
      const at = takeMove(d, 'receive');
      if (!isEmptyMove(at.form!)) return at;
      return { ...at, form: withOrders({ ...(newMove('receive') as ReceiveForm), supplier: o.supplier_name ?? '', supplier_id: o.supplier_id, daily }, [pickedOf(o)], raw, unitFor(raw), prefilled ? 'filled' : 'write') };
    });
    if (other) setFormMsg({ text: po('recv.first'), at: null, was: null, tone: 'warn' });
  }
  /** O-18a: the branch fills the ordered weight in */
  const prefilled = shell.config.snapshot()?.engine_settings?.receive_prefilled === true;
  /** the open Undo, in the slot it stands in */
  const editUndo = (of: UndoForm, fn: (u: UndoForm) => UndoForm) => {
    if (of.apart === true) setBills((d) => (d.undo === null ? d : { ...d, undo: fn(d.undo) }));
    else setDraft((d) => (d.undo === null ? d : { ...d, undo: fn(d.undo) }));
  };
  const askLarge = (error: Extract<HubError, { kind: 'api' }>, yes: () => void) =>
    setAsk({ k: 'qty', stock_item_id: String(error.details['stock_item_id']), qty_stock_units: Number(error.details['qty_stock_units']), max_seen: Number(error.details['max_seen']), yes });
  /** the forms' own submits, which need the shown day */
  type Submit<F> = (f: F, confirm: Set<string>) => Promise<void>;
  const submit = useRef<{ move: Submit<MoveForm>; undo: Submit<UndoForm>; price: Submit<PriceForm>; bill: Submit<BillForm> }>({ move: async () => {}, undo: async () => {}, price: async () => {}, bill: async () => {} });

  const stuck = (e: Entry, error: HubError) => {
    if (isStuck(error) && loadEntry(branchId)?.command_id === e.command_id) saveEntry(branchId, { ...e, tries: e.tries + 1 });
    setEntryNote({ of: e.command_id, text: keptText({ k: 'kept', error }) });
    setEntryTick((x) => x + 1);
  };
  /** S1b-8: the stored payload under the stored id, by anyone signed in; S1b-11: a count is only looked up */
  async function tryAgain(e: Entry): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    setNudge(false);
    setEntryMsg(null);
    setBusyAt('entry');
    if (e.cmd === 'count') {
      const r = await api.day(e.day.id);
      done();
      if (left()) return;
      if (!r.ok && !(r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_FOUND')) return stuck(e, r.error);
      if (r.ok) seen(r.data);
      return countSettled(e, r.ok ? countsNotSaved(e, r.data) : e.items.map((x) => x.id), r.ok && r.data.sheet !== null);
    }
    const o = outcomeOf(await callOf(e));
    done();
    if (o.k === 'kept') return stuck(e, o.error);
    if (left() && o.k === 'refused') return; // the card is still there
    if (!endEntry(branchId, e.command_id)) return; // settled meanwhile by another tap
    if (o.k === 'saved') billSaved(e);
    if (left()) return void window.dispatchEvent(new CustomEvent(ENTRY_SAVED, { detail: lineText(e) }));
    // the close page and the sheet stand on their own day; that day not readable → the line alone says it
    if (e.cmd === 'close' && perm.allowed('close-daily-sheet') && (e.day.id === dayId.current || (await read(e.day.id, true)))) {
      return setCloseAnswer({ day: e.day.id, outcome: o as Outcome<CloseDailySheetResult> });
    }
    if (o.k === 'refused' && e.cmd === 'close') return setEntryMsg({ text: `${lineText(e)}: ${t('inventory.entry.not_saved')} · ${errorText(o.error)}`, tone: 'danger' });
    if (o.k === 'refused') return refusedEntry(e, o.error);
    setEntryMsg({ text: savedText(e, o.k === 'saved' ? o.data : null), tone: 'ok' });
    setDlTick((x) => x + 1);
    void read();
    if (e.cmd === 'receive' || e.cmd === 'bill') void payMarked(e.payload as ReceiveGoodsRequest, e.staff_id === staffId ? o.data : null);
  }
  const done = () => {
    sending.current = false;
    setBusyAt(null);
  };
  /** S1b-11: an answer about a lost count empties what was sent, never what was typed after it */
  function countSettled(e: Entry, not: readonly string[], sheeted: boolean): void {
    if (!endEntry(branchId, e.command_id)) return;
    emptySent(e.draft.key, e.draft.counts);
    const names = e.items.filter((x) => not.includes(x.id)).map((x) => isolated(x.name)).join(', ');
    setEntryMsg(not.length === 0 ? { text: fill(t('inventory.entry.saved'), { line: lineText(e) }), tone: 'ok' } : { text: fill(t(sheeted ? 'inventory.entry.count_sheeted' : 'inventory.entry.count_again'), { names }), tone: 'danger' });
    setNoticeTick((x) => x + 1);
  }
  const emptySent = (at: string, sent: Draft['counts']) => {
    const same = (a: CountDraft, b: CountDraft | undefined) => b !== undefined && a.text === b.text && a.unit === b.unit && a.estimated === b.estimated;
    patchDraft(at, (d) => ({ ...d, counts: Object.fromEntries(Object.entries(d.counts).filter(([id, c]) => !same(c, sent[id]))) }));
  };
  // S1b-8a: the entry's own day is not known here (another hub's data): it is not saved
  const gone = waiting !== null && waitingDay.k === 'gone' && waiting.cmd !== 'count' ? waiting : null;
  useEffect(() => {
    if (gone === null || !endEntry(branchId, gone.command_id)) return;
    if (gone.cmd === 'close') return setEntryMsg({ text: `${lineText(gone)}: ${t('inventory.err.day_not_found')}`, tone: 'danger' });
    refusedEntry(gone, { kind: 'api', status: 404, code: 'BUSINESS_DAY_NOT_FOUND', details: {} });
    // once per entry
  }, [gone?.command_id, branchId]);

  const takesCounts = (x: InventoryDayResponse): boolean => mayCount && x.sheet === null && x.day_state === 'closed' && (open.k === 'day' || open.k === 'none' ? open.closable === x.business_day_id : true);
  const adviceOn = (d: typeof noticeDay, items: Entry['items']) => adviceFor(d.k === 'ok' ? d.view : null, items, d.k === 'ok' && takesCounts(d.view));
  const today: FormDay | null = open.k === 'day' ? open : null;
  const lastDay = open.k === 'none' ? open.last : null;
  const waitingOver = waiting !== null && isMove(waiting.cmd) && (openId !== null ? openId !== entryDay(waiting).id : waitingDay.k === 'ok' && waitingDay.view.day_state === 'closed');
  /** E5-20: the refused delivery's bill alone: its goods were in that night's count */
  const openBill = (r: Refused, items: FormItem[]) => {
    if (waiting?.cmd === 'bill') return setNudge(true);
    setFormMsg(null);
    setEntryMsg(null);
    const goods = { ...r.form! };
    delete goods.day;
    delete goods.sent;
    delete goods.billing;
    goods.lines = goods.lines.filter((l) => !isOut(l)); // ⚠️ 15 v0.3: its bill holds what came
    const f: BillForm = { kind: 'bill', of: r.command_id, night: r.day, items, goods };
    // S1a-4: what is open under the card is kept, and the bill stands in front of it
    if (undo !== null) leaveUndo(undo, true);
    setBills((d) => {
      const kept = d.form === null ? d.kept : keepBill(d, d.form);
      return { ...d, form: (kept[keptKey(f)] as BillForm | undefined) ?? f, kept: omit(kept, keptKey(f)) };
    });
  };
  const billOf = bills.form?.kind === 'bill' ? bills.form.of : sendingForm?.kind === 'bill' ? sendingForm.of : null;
  const slot = {
    waiting: waiting !== null,
    card:
      waiting === null && notice === null && entryMsg === null ? null : (
        <>
          {entryMsg !== null && <StateLine className="inv__settled" tone={entryMsg.tone} text={entryMsg.text} />}
          {waiting !== null && (
            <WaitingCard
              e={waiting}
              day={waitingDay}
              offset={offset}
              old={shell.clock.nowMs() - waiting.at > OLD_MS}
              mayLook={perm.allowed('close-daily-sheet') || waiting.staff_id === staffId}
              advice={waitingOver && isMove(waiting.cmd) ? adviceText(adviceOn(waitingDay, waiting.items), waiting.cmd, entryDay(waiting).date, today?.date ?? null, lastDay, true) : null}
              note={entryNote !== null && entryNote.of === waiting.command_id ? entryNote.text : null}
              nudge={nudge}
              running={busyAt === 'entry'}
              onTry={() => void tryAgain(waiting)}
              onChecked={() => {
                endEntry(branchId, waiting.command_id);
                // S1b-11: an old number is never saved again as a new count
                emptySent(waiting.draft.key, waiting.draft.counts);
                void read();
              }}
            />
          )}
          {notice !== null && notice.command_id !== billOf && (
            <RefusedCard
              r={notice}
              advice={adviceOn(noticeDay, notice.items)}
              today={today}
              lastDay={lastDay}
              loading={noticeDay.k === 'loading'}
              offset={offset}
              onCount={() => {
                leaveMove(true);
                setBills((d) => (d.form === null ? d : { ...d, form: null, kept: keepBill(d, d.form) }));
                setClosePage(null);
                setDlOpen(false);
                // the card's first item with no count: into view, ready to type (QA P2-10)
                const items = noticeDay.k === 'ok' ? [...noticeDay.view.a_items, ...noticeDay.view.cooked_items] : [];
                const next = notice.items.find((x) => items.some((i) => i.stock_item_id === x.id && !isCounted(i)));
                void openDay(notice.day.id).then((ok) => ok && next !== undefined && setFocusItem(next.id));
              }}
              onBill={notice.cmd === 'receive' && notice.form !== undefined && canReceive && noticeDay.k === 'ok' ? () => openBill(notice, rawItems(noticeDay.view)) : null}
              onOk={() => saveRefused(branchId, null)}
            />
          )}
        </>
      ),
  };
  /** S1a-4: Back keeps what was typed for the same action, Cancel drops it */
  const leaveMove = (keep: boolean) => {
    setFormMsg(null);
    setDraft((d) => (d.form === null ? d : { ...d, form: null, kept: keep ? stash(d.kept, d.form) : d.kept }));
  };
  const leaveUndo = (of: UndoForm, keep: boolean) => {
    setFormMsg(null);
    if (of.apart === true) setBills((d) => (d.undo === null ? d : { ...d, undo: null, kept: keep ? keepBill(d, d.undo) : d.kept }));
    else setDraft((d) => (d.undo === null ? d : { ...d, undo: null, kept: keep ? stash(d.kept, d.undo) : d.kept }));
  };
  const leaveBill = (keep: boolean) => {
    setFormMsg(null);
    setBills((d) => (d.form === null ? d : { ...d, form: null, kept: keep && !(d.form.kind === 'price' && JSON.stringify(d.form) === JSON.stringify(freshPrice(d.form.receipt))) ? keepBill(d, d.form) : d.kept }));
  };

  // ------------------------------------------------ 08 v1.4.8 §8.7: what stands with no day open too (E5-16 – E5-20)
  /** S1a-7 (QA P5-12): the page under one of these, by its name; undefined = Inventory */
  const under = dlOpen ? t('inventory.dl.title') : closePage === 'close' ? t('inventory.close.title') : closePage !== null ? t('inventory.sheets.title') : undefined;
  const raw = view === null ? [] : rawItems(view);
  const known: readonly { stock_item_id: string; name: string; stock_unit: string }[] = view === null ? [] : [...raw, ...view.cooked_items];
  /** S1a-5: the last unit used on this device, else kg / l, else the stock unit */
  const unitFor = (items: readonly Pick<FormItem, 'stock_item_id' | 'stock_unit' | 'units'>[]) => (id: string): string => {
    const item = items.find((x) => x.stock_item_id === id);
    if (item === undefined) return '';
    const names = item.units.map((u) => u.unit_name);
    const last = lastUnit(shell.device.id, id);
    return last !== null && names.includes(last) ? last : firstUnit(item.stock_unit, names);
  };
  /** the entry's items for its card: as typed */
  const itemsOf = (lines: readonly Line[], items: readonly { stock_item_id: string; name: string }[]): Entry['items'] =>
    lines.filter((l) => l.stock_item_id !== '' && !isOut(l)).map((l) => ({ id: l.stock_item_id, name: items.find((x) => x.stock_item_id === l.stock_item_id)?.name ?? '', ...lineQty(l) }));
  /** S1a-8: refused here, before any send: the line is about one box and goes when that box changes */
  const refuse = (f: OpenForm, e: { error: string; at: string }) => setFormMsg({ text: e.error, at: e.at, was: valueAt(f, e.at) });
  /** E5-17, E5-18: stored amounts this send takes away are asked first */
  const askGone = (gone: string[], confirm: Set<string>, again: (c: Set<string>) => void): boolean => {
    if (gone.length === 0 || confirm.has('removed')) return false;
    setAsk({ k: 'gone', what: gone, yes: () => again(new Set([...confirm, 'removed'])) });
    return true;
  };

  async function submitUndo(f: UndoForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const note = f.note.trim();
    if (note === '') return refuse(f, { error: t('inventory.undo.note_missing'), at: 'undo-note' });
    let replacement: InventoryReplacement | undefined;
    if (f.correct !== null) {
      const c = f.correct;
      const b = buildReplacement(f, c.kind === 'waste' && c.stage === 'cooked' ? cookedItems(view!) : f.receipt !== undefined && c.kind === 'receive' ? withReceipt(raw, f.receipt) : raw, confirm);
      if (!b.ok) return refuse(f, b);
      if (askGone(b.payload.gone, confirm, (x) => void submit.current.undo(f, x))) return;
      if (b.payload.sent_back > 0 && !confirm.has('sent_back')) return setAsk({ k: 'sent_back', amount_minor: b.payload.sent_back, yes: () => void submit.current.undo(f, new Set([...confirm, 'sent_back'])) });
      replacement = b.payload.replacement;
    }
    const payload: ReverseInventoryEntryRequest = { event_id: f.event_id, note: f.note, ...(replacement !== undefined && { replacement }) };
    const items = [{ id: f.event_id, name: entryParts(f.summary, known.map((x) => x.name)).text, qty: '' }];
    const day = f.apart === true ? { id: f.receipt!.business_day_id, date: f.receipt!.business_date } : { id: view!.business_day_id, date: view!.business_date };
    const o = await sendNew({ cmd: 'reverse', payload, items, day, form: { ...f, sent: undefined } });
    if (o?.k !== 'saved') return;
    if (f.apart === true) setEntryMsg({ text: t('inventory.saved'), tone: 'ok' });
    else setMsg({ text: t('inventory.saved'), error: false, at: 'top' });
    setDlTick((x) => x + 1);
    void read();
  }
  async function submitPrice(f: PriceForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const b = buildPrice(f, confirm);
    if (!b.ok) return refuse(f, b);
    if (askGone(b.payload.gone, confirm, (x) => void submit.current.price(f, x))) return;
    if (b.payload.sent_back > 0 && !confirm.has('sent_back')) return setAsk({ k: 'sent_back', amount_minor: b.payload.sent_back, yes: () => void submit.current.price(f, new Set([...confirm, 'sent_back'])) });
    const payload: PriceReceiptPayload = b.payload.price;
    const r = f.receipt;
    const items = r.lines.map((l) => ({ id: l.stock_item_id, name: l.name, qty: qtyText(l.qty_stock_units, l.stock_unit) }));
    const o = await sendNew({ cmd: 'price', payload, items, day: { id: r.business_day_id, date: r.business_date }, form: f });
    if (o?.k !== 'saved') return;
    setEntryMsg({ text: savedText({ cmd: 'price', draft: { form: f } } as Entry, o.data), tone: 'ok' });
    setDlTick((x) => x + 1);
    void read();
  }
  async function submitBill(f: BillForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const g = buildReceive(f.goods, f.items, confirm);
    if (!g.ok) return refuse(f, g);
    const payload: ReceiveGoodsRequest = { ...g.payload, counted_day_id: f.night.id };
    const o = await sendNew({ cmd: 'bill', payload, items: itemsOf(f.goods.lines, f.items), day: f.night, form: f });
    if (o?.k !== 'saved') return;
    setEntryMsg({ text: savedText({ cmd: 'bill', day: f.night } as Entry, null), tone: 'ok' });
    setDlTick((x) => x + 1);
    void read();
    void payMarked(payload, o.data);
  }
  submit.current = { ...submit.current, undo: submitUndo, price: submitPrice, bill: submitBill };

  /**
   * ⚠️ 14 v0.3 P-19 "Pay from the counter": the delivery is saved and its bill marked; with the right for petty cash the
   * same tap pays what is open of it, from the person's own shift (the hub says when there is none). Whatever does not
   * come through leaves the mark, and the Cash desk pays.
   */
  async function payMarked(p: ReceiveGoodsRequest, data: unknown): Promise<void> {
    if (p.settle !== 'counter') return;
    const add = (text: string) => {
      if (left()) return;
      const plus = (was: string) => `${was.replace(/[.۔]$/, '')}. ${text}`;
      setMsg((m) => (m === null || m.error || m.at !== 'top' ? m : { ...m, text: plus(m.text) }));
      setEntryMsg((m) => (m === null || m.tone !== 'ok' ? m : { ...m, text: plus(m.text) }));
    };
    const { bill_id, open_minor } = (data as ReceiveGoodsResult | null) ?? {};
    if (open_minor === 0) return add(t('kh.recv.advance_pays'));
    if (bill_id === undefined || !perm.allowed('record-petty-cash')) return add(t('kh.recv.marked'));
    const list = await api.toPay();
    const s = list.ok ? list.data.suppliers.find((x) => x.bills.some((b) => b.bill_id === bill_id)) : undefined;
    const bill = s?.bills.find((b) => b.bill_id === bill_id);
    if (s === undefined || bill === undefined || bill.open_minor <= 0 || s.waiting !== null || left()) return add(t('kh.recv.marked'));
    const r = await api.pay({ supplier_id: s.supplier_id, amount_minor: bill.open_minor, bill_ids: [bill_id], seen_seq: s.seen_seq }, newUlid());
    if (r.ok) return add(fill(t(r.data.pending === undefined ? 'kh.pay.saved' : 'kh.pay.sent'), { amount: rs(bill.open_minor), name: named(s.name) }));
    add(t(r.error.kind === 'api' ? 'kh.recv.marked' : 'kh.recv.check'));
  }
  /** ⚠️ 14 v0.3 P-9, P-16: from a supplier's page: the deliveries, with that one's form when there is something to do */
  async function openDeliveries(receipt: string | null, look: boolean): Promise<void> {
    setDraft(putAway);
    setClosePage(null);
    dlPlace.current = { show: 'all', rows: 50, at: receipt };
    setDlOpen(true);
    if (receipt === null || look) return;
    const got = await api.receipts({ event_id: receipt });
    const r = got.ok ? got.data.receipts[0] : undefined;
    if (r === undefined || left()) return;
    if (r.amount_minor === null && canReceive) openPrice(r);
    else if (r.reversible) openReceiptUndo(r);
  }

  const openPrice = (r: ReceiptWire) => {
    if (waiting?.cmd === 'price') return setNudge(true);
    setFormMsg(null);
    setEntryMsg(null);
    setBills((d) => {
      const k = `price:${r.event_id}`;
      const kept = d.kept[k] as PriceForm | undefined;
      return { ...d, form: kept === undefined ? freshPrice(r) : { ...kept, receipt: r, goods: afterChange(kept.goods, kept.receipt, r) }, kept: omit(d.kept, k) };
    });
  };
  /** E5-21: a delivery or a transfer is corrected by who may receive; its Undo alone by who may undo */
  const mayCorrect = (type: string): boolean => MOVE_OF_ENTRY[type] === 'waste' || (canReceive && MOVE_OF_ENTRY[type] !== undefined);
  const keptUndo = (f: OpenForm | undefined): UndoForm | undefined => {
    const u = f as UndoForm | undefined;
    return u === undefined || mayCorrect(u.entry_type) ? u : { ...u, correct: null };
  };
  const openReceiptUndo = (r: ReceiptWire) => {
    if (waiting?.cmd === 'reverse' && (waiting.payload as ReverseInventoryEntryRequest).event_id === r.event_id) return setNudge(true);
    setFormMsg(null);
    setEntryMsg(null);
    setBills((d) => {
      const k = `undo:${r.event_id}`;
      return { ...d, undo: keptUndo(d.kept[k]) ?? { kind: 'undo', event_id: r.event_id, entry_type: 'GoodsReceived', summary: receiptText(r), note: '', correct: null, receipt: r, apart: true }, kept: omit(d.kept, k) };
    });
  };
  /** S19; E5-18: a receipt's correction opens as a page, filled with the receipt as it is now */
  async function openCorrect(f: UndoForm): Promise<void> {
    const kind = MOVE_OF_ENTRY[f.entry_type]!;
    if (kind !== 'receive') return editUndo(f, (u) => ({ ...u, correct: newMove(kind) }));
    if (f.note.trim() === '') return refuse(f, { error: t('inventory.undo.note_missing'), at: 'undo-note' });
    setFormMsg(null);
    setBusyAt('form');
    const r = await api.receipts({ event_id: f.event_id });
    setBusyAt(null);
    if (left()) return;
    const now = r.ok ? r.data.receipts[0] : undefined;
    if (now === undefined) return setFormMsg({ text: t('inventory.correct.unread'), at: null, was: null });
    const goods = goodsOfReceipt(now);
    editUndo(f, (u) => (u.event_id === f.event_id ? { ...u, receipt: now, correct: { kind: 'receive', ...goods, lines: goods.lines.length < CHUNK ? [...goods.lines, EMPTY_LINE] : goods.lines } } : u));
  }

  const form = sendingForm !== null && (sendingForm.kind === 'receive' || sendingForm.kind === 'transfer' || sendingForm.kind === 'waste') ? sendingForm : draft.form;
  const bill = sendingForm !== null && (sendingForm.kind === 'price' || sendingForm.kind === 'bill') ? sendingForm : bills.form;
  const undoAt = sendingForm !== null && sendingForm.kind === 'undo' ? sendingForm : (draft.undo ?? bills.undo);
  // a correction kept by an older version has no receipt to be measured against: it opens again, filled
  const undo = undoAt !== null && undoAt.correct?.kind === 'receive' && undoAt.receipt === undefined ? { ...undoAt, correct: null } : undoAt;
  const onTop = undo ?? bill ?? form;
  const shown = formMsgNow !== null && (formMsgNow.at === null || valueAt(onTop, formMsgNow.at) === formMsgNow.was) ? formMsgNow : null;
  // S1b-12: v1.4.4 sent this same form and got no answer
  const oldSent = (f: OpenForm | null) => f !== null && f.sent !== undefined && f.sent === bare(f);
  const formTone = shown?.tone ?? 'danger';
  const formMsg = shown?.text ?? (oldSent(onTop) ? t('inventory.entry.old_sent') : null);
  const badBox = shown?.at === 'amounts' ? 'price.0' : (shown?.at ?? null);

  /** the foot of a delivery's form: its line, Cancel, Save (E5-14) */
  const goodsFoot = (f: OpenForm, goods: ReceiveForm, items: readonly FormItem[], add: boolean, change: (g: ReceiveForm) => void, cancel: () => void, save: () => void) => (
    <div className="inv-ft" onMouseDown={keepFocus}>
      {onTop === f && formMsg !== null && <StateLine tone={formTone} text={formMsg} />}
      {!canSendNow && <HubAway />}
      <BillLine goods={goods} items={items} busy={busy} onChange={change} />
      <EntryFirst />
      <div className="inv-ft__b">
        {add && goods.lines.length < CHUNK && <AddItem busy={busy} />}
        <button type="button" className="btn inv-ft__c" disabled={busy} onClick={cancel}>
          {t('common.cancel')}
        </button>
        <SendButton className="inv-ft__s" label={t('inventory.save')} busy={busy} running={busyAt === 'form'} onClick={save} />
      </div>
    </div>
  );
  const correcting = undo !== null && undo.correct?.kind === 'receive' ? { u: undo, goods: undo.correct, items: withReceipt(raw, undo.receipt!) } : null;
  const supplierField = (goods: ReceiveForm, bad: string | null, onChange: (f: ReceiveForm) => void) => <SupplierField api={api} goods={goods} bad={bad} onNew={(name, done) => setNewSupplier({ name, done })} onChange={(f) => onChange(f.supplier_id === goods.supplier_id ? f : { ...f, orders: undefined, separate: undefined, rest: undefined })} />;
  const setCorrect = (correct: ReceiveForm) => correcting !== null && editUndo(correcting.u, (u) => ({ ...u, correct }));
  const hadSupplier = correcting?.u.receipt?.bill?.supplier_id ?? null;
  const correctPage = correcting !== null && (
    <Page key="correct" title={t('inventory.undo.correct')} onBack={() => leaveUndo(correcting.u, true)} backLabel={under} busy={busy}>
      <div className="inv-pg inv-pg--one">
        <section className="inv-card inv-form">
          <p className="inv-info inv-form__info">{t('inventory.correct.hint')}</p>
          <Fields busy={busy}>
            <GoodsFields
              goods={correcting.goods}
              items={correcting.items}
              bad={badBox}
              defaultUnit={unitFor(correcting.items)}
              head={
                <>
                  {supplierField(correcting.goods, badBox, setCorrect)}
                  {hadSupplier !== null && correcting.goods.supplier_id !== undefined && correcting.goods.supplier_id !== hadSupplier && <PaidSoFar api={api} event_id={correcting.u.event_id} receipt={correcting.u.receipt} moved />}
                  <OrderOfDelivery
                    goods={correcting.goods}
                    had={orderOf(correcting.u.receipt)}
                    stays={correcting.goods.supplier_id === (hadSupplier ?? undefined)}
                    onChange={setCorrect}
                  />
                </>
              }
              settle={hadSupplier === null && <SettleField goods={correcting.goods} items={correcting.items} only={['later', 'petty_cash']} bad={badBox} onChange={setCorrect} />}
              onChange={(correct) => editUndo(correcting.u, (u) => ({ ...u, correct }))} />
          </Fields>
          {goodsFoot(correcting.u, correcting.goods, correcting.items, true, (correct) => editUndo(correcting.u, (u) => ({ ...u, correct })), () => leaveUndo(correcting.u, false), () => void submitUndo(correcting.u, new Set()))}
        </section>
      </div>
    </Page>
  );
  const billItems = bill === null ? [] : bill.kind === 'bill' ? bill.items : withReceipt([], bill.receipt);
  const setGoods = (goods: ReceiveForm) => setBills((d) => (d.form === null ? d : { ...d, form: { ...d.form, goods } }));
  const missingOne = bill?.kind === 'price' && bill.receipt.lines.every((l) => l.price_total_minor !== null);
  const billPage = bill !== null && (
    <Page key={bill.kind} title={bill.kind === 'bill' ? t('inventory.action.receive') : t(missingOne ? 'inventory.dl.change' : 'inventory.dl.add')} onBack={() => leaveBill(true)} backLabel={under} busy={busy} right={bill.kind === 'bill' ? <span>{fill(t('inventory.entry.for_day'), { date: shortDate(bill.night.date) })}</span> : undefined}>
      <div className="inv-pg inv-pg--one">
        <section className="inv-card inv-form">
          {bill.kind === 'bill' ? (
            <p className="inv-warn inv-form__info" role="status">
              {fill(t('inventory.bill_only.head'), { date: shortDate(bill.night.date) })}
            </p>
          ) : (
            <>
              <h2>
                {fill(t('inventory.price.of'), { date: shortDate(bill.receipt.business_date) })}
                {bill.receipt.supplier !== null && (
                  <>
                    {' · '}
                    <bdi>{bill.receipt.supplier}</bdi>
                  </>
                )}
              </h2>
              <p className="inv-hint inv-form__info">
                {t('inventory.price.fixed')}
                {(open.k === 'none' || (openId !== null && openId !== bill.receipt.business_day_id)) && ` ${t('inventory.price.sheets')}`}
              </p>
            </>
          )}
          <Fields busy={busy}>
            <GoodsFields
              head={bill.kind === 'bill' && supplierField(bill.goods, onTop === bill ? badBox : null, setGoods)}
              settle={bill.kind === 'bill' && <SettleField goods={bill.goods} items={billItems} bad={onTop === bill ? badBox : null} onChange={setGoods} />}
              goods={bill.goods} items={billItems} bad={onTop === bill ? badBox : null} fixed={bill.kind === 'price'} defaultUnit={unitFor(billItems)} onChange={setGoods} />
            {bill.kind === 'price' && (bill.receipt.purchase?.orders ?? []).length > 0 && <OrderRates key={bill.receipt.event_id} orders={bill.receipt.purchase!.orders} goods={bill.goods} items={billItems} />}
            {bill.kind === 'price' && priceNeedsNote(bill) && (
              <Field label={t('inventory.undo.note')}>
                <input className="inp" name="price-note" aria-invalid={(onTop === bill && badBox === 'price-note') || undefined} maxLength={200} value={bill.note} onChange={(e) => setBills((d) => (d.form?.kind === 'price' ? { ...d, form: { ...d.form, note: e.target.value } } : d))} />
              </Field>
            )}
          </Fields>
          {goodsFoot(bill, bill.goods, billItems, bill.kind === 'bill', setGoods, () => leaveBill(false), () => void (bill.kind === 'bill' ? submitBill(bill, new Set()) : submitPrice(bill, new Set())))}
        </section>
      </div>
    </Page>
  );
  // ⚠️ 15 v0.3 §8 S-1, S-4: the orders, a page of their own; they need no open day (O-16)
  const canOrder = perm.allowed('order-stock');
  const goods = goodsPage !== null && (goodsPage === 'one' ? <OneThing onBack={() => setGoodsPage(null)} /> : <OrderGoods key={goodsPage} start={goodsPage} onBack={() => setGoodsPage(null)} onCame={canReceive ? (id) => void cameFor(id) : null} />);
  const orderRow = (canOrder || canReceive) && (
    <OrderRow
      canOrder={canOrder}
      filled={prefilled}
      onMoved={() => void read(undefined, true)}
      seen={ordersSeen}
      onCame={canReceive && view !== null ? (id) => void cameFor(id) : null}
      onOpen={(p) => {
        setMsg(null);
        setEntryMsg(null);
        setGoodsPage(p);
      }}
    />
  );
  const deliveries = goods !== false ? goods : dlOpen && (
    <DeliveriesPage
      api={api}
      place={dlPlace}
      tick={dlTick}
      missing={missing?.total ?? null}
      mayPrice={canReceive}
      busy={busy}
      onBack={() => {
        setEntryMsg(null);
        setDlOpen(false);
      }}
      onPrice={openPrice}
      onUndo={openReceiptUndo}
    />
  );
  const dlRow = (
    <DeliveriesRow
      missing={missing?.total ?? null}
      onOpen={() => {
        setMsg(null);
        setEntryMsg(null);
        dlPlace.current = DL_START;
        setDlOpen(true);
      }}
    />
  );
  /** the page over the day's own; the Receive form stands between the two */
  const over = correctPage !== false ? correctPage : billPage;
  const undoNames = [...known.map((x) => x.name), ...(undo?.receipt?.lines.map((l) => l.name) ?? [])];
  const nameIn = (id: string): string => (correcting?.items ?? (bill !== null ? billItems : known)).find((x) => x.stock_item_id === id)?.name ?? known.find((x) => x.stock_item_id === id)?.name ?? id;
  const unitIn = (id: string): string => (correcting?.items ?? (bill !== null ? billItems : known)).find((x) => x.stock_item_id === id)?.stock_unit ?? '';
  /** S1b-9: a move's "Yes" waits for the open day as its Save does */
  const yesOff = onTop !== null && onTop === form && (openId === null || formDay === null || formOver);
  const answer = (go: boolean) => {
    const yes = ask!.yes;
    setAsk(null);
    if (go) yes();
  };
  const dialogs = (
    <>
      {undo !== null && correcting === null && (
        <FormDialog
          title={t('inventory.action.undo')}
          onClose={() => leaveUndo(undo, true)}
          onCancel={() => leaveUndo(undo, false)}
          error={formMsg}
          cancel={t('common.cancel')}
          busy={busy}
          submit={<SendButton label={t('inventory.undo.confirm')} busy={busy} running={busyAt === 'form'} onClick={() => void submitUndo(undo, new Set())} />}
        >
          <p className="inv__summary">
            <Summary text={entryParts(undo.summary, undoNames).text} names={undoNames} />
          </p>
          <Field label={t('inventory.undo.note')}>
            <input className="inp" name="undo-note" aria-invalid={badBox === 'undo-note' || undefined} maxLength={200} value={undo.note} onChange={(e) => editUndo(undo, (u) => ({ ...u, note: e.target.value }))} />
          </Field>
          {undo.entry_type === 'GoodsReceived' && <PaidSoFar api={api} event_id={undo.event_id} receipt={undo.receipt} />}
          {undo.correct !== null ? (
            <>
              <MoveFields form={undo.correct} bad={badBox} raw={raw} cooked={view === null ? [] : cookedItems(view)} notPacket={notPackets(shell.config.snapshot())} defaultUnit={unitFor(view === null ? raw : [...raw, ...cookedItems(view)])} onChange={(correct) => editUndo(undo, (u) => ({ ...u, correct }))} />
              {undo.correct.kind === 'waste' && <Info text={t('inventory.waste.cooked_hint')} />}
            </>
          ) : (
            mayCorrect(undo.entry_type) && (
              <button type="button" className="btn" onClick={() => void openCorrect(undo)}>
                {t('inventory.undo.correct')}
              </button>
            )
          )}
        </FormDialog>
      )}
      {ask?.k === 'qty' && <LargeDialog name={nameIn(ask.stock_item_id)} qty={qtyText(ask.qty_stock_units, unitIn(ask.stock_item_id))} max={qtyText(ask.max_seen, unitIn(ask.stock_item_id))} disabled={yesOff} onCancel={() => answer(false)} onConfirm={() => answer(true)} />}
      {ask?.k === 'price' && (
        <AskDialog
          title={fill(t('inventory.price.sure'), perWords(ask.per))}
          text={fillLine(t(ask.ref.kind === 'last_delivery' ? 'inventory.price.was_last' : 'inventory.price.was_set'), { name: nameIn(ask.stock_item_id), ...perWords(ask.ref.display_per), date: ask.ref.business_date === undefined ? '' : shortDate(ask.ref.business_date) })}
          yes={fill(t('inventory.price.yes'), perWords(ask.per))}
          back={t('inventory.price.fix')}
          disabled={yesOff}
          onYes={() => answer(true)}
          onBack={() => {
            const goods = onTop?.kind === 'undo' ? onTop.correct : onTop?.kind === 'price' || onTop?.kind === 'bill' ? onTop.goods : onTop;
            const i = goods?.kind === 'receive' ? goods.lines.findIndex((l) => l.stock_item_id === ask.stock_item_id) : -1;
            answer(false);
            setFocusBox(`rate.${i}`);
          }}
        />
      )}
      {ask?.k === 'bill' && <AskDialog title={fill(t('inventory.bill.ask_title'), { items: ask.items, bill: ask.bill })} yes={t('inventory.bill.ask_yes')} back={t('inventory.go_back')} disabled={yesOff} onYes={() => answer(true)} onBack={() => answer(false)} />}
      {ask?.k === 'same' && <AskDialog title={fill(t('kh.same.there'), { amount: rs(ask.amount_minor), day: billDay(ask.date) })} text={t('kh.same.again')} yes={t('kh.same.yes')} back={t('kh.no')} disabled={yesOff} onYes={() => answer(true)} onBack={() => answer(false)} />}
      {ask?.k === 'sent_back' && <AskDialog title={fill(t('kh.recv.sent_back'), { amount: rs(ask.amount_minor) })} text={t('kh.recv.sent_back_sure')} yes={t('kh.reduce.yes')} back={t('inventory.go_back')} onYes={() => answer(true)} onBack={() => answer(false)} />}
      {ask?.k === 'order' && <WhichOrder orders={ask.orders} today={ask.today} off={ask !== null && yesOff} onPick={ask.pick} onClose={() => setAsk(null)} />}
      {newSupplier !== null && (
        <NewSupplier
          start={newSupplier.name}
          onClose={() => setNewSupplier(null)}
          onDone={(s) => {
            setNewSupplier(null);
            newSupplier.done(s);
          }}
        />
      )}
      {ask?.k === 'gone' && <AskDialog title={fill(t('inventory.gone.title'), { what: ask.what.join(', ') })} yes={t('inventory.gone.yes')} back={t('inventory.go_back')} onYes={() => answer(true)} onBack={() => answer(false)} />}
    </>
  );


  // S1a-12: the hub's stock page, for the people `startDayMode` gives it to
  const stockLink =
    perm.allowed('manage-stock') && perm.scope('manage-stock') === 'branch' ? (
      <a className="inv__stock" href={START_DAY_HREF}>
        {t('inventory.stock_link')}
        <Ico name="chev" />
      </a>
    ) : null;

  // 17 v0.4 C-25 (d): in every state of this page, with its own read
  const formsCard = (
    <div className="inv-full tf-slot" key="forms">
      <FormsCard from="inventory" />
    </div>
  );
  if (load.status === 'loading')
    return (
      <EntrySlot.Provider value={slot}>
        <Page title={t('inventory.title')}>
          <div className="inv-pg">{formsCard}</div>
          <p className="inv-hint inv-pad" role="status">
            {t('inventory.loading')}
          </p>
        </Page>
      </EntrySlot.Provider>
    );
  if (load.status === 'error') {
    const e = load.error;
    const none = e.kind === 'api' && e.code === 'BUSINESS_DAY_NOT_FOUND' && e.details['business_day_id'] == null;
    const text = e.kind === 'network' ? t('inventory.hub_down') : none ? t('inventory.start_day') : errorText(e);
    // S1a-15 D-4: with no day to show the past sheets still open; one that is open stays, whatever the next day read says
    const covered = over !== false || deliveries !== false;
    const sheets = closePage === 'list' || closePage === 'detail' ? closePage : null;
    // the same places as below: the section keeps its list when a day opens meanwhile
    return (
      <EntrySlot.Provider value={slot}>
        <div className="inv-scroll" ref={scroller} onFocus={clearOfBar} onInput={clearOfBar}>
          {over !== false ? over : deliveries}
          {covered || sheets !== null ? null : (
            <Page title={t('inventory.title')} right={stockLink}>
              <div className="inv-pg inv-pg--one">
                {formsCard}
                <StateLine tone="warn" text={text} />
                <button type="button" className="btn btn--primary btn--lg" onClick={() => void read()}>
                  {t('inventory.retry')}
                </button>
                {none && dlRow}
                {none && orderRow}
              </div>
            </Page>
          )}
          <CloseSection view={null} inventory={api} page={!covered && (none || sheets !== null) ? sheets : 'hidden'} onPage={setClosePage} onHome={home} onChanged={() => void read()} onOpenDay={openDay} onCount={null} closing={false} onClose={() => Promise.resolve(null)} />
        </div>
        {dialogs}
      </EntrySlot.Provider>
    );
  }
  const v = load.view;
  const dayIdNow = v.business_day_id;
  // S14, Dp-7: a day with a sheet takes no counts (QA P1-34)
  const canCount = mayCount && v.sheet === null;
  // G-18 (a): on the open day, the latest closed day still without a sheet (the hub's; null when none)
  const lastNight = v.day_state === 'open' ? v.closable_day : null;
  /** Dp-21: the shown closed day is the last one before today, as the hub names it (not read → as it was opened) */
  const ofLastNight = open.k === 'day' ? v.business_day_id === open.closable || isLastNight(v.business_date, open.date, null) : open.k !== 'none' || v.business_date === open.last;

  /** ⚠️ 15 v0.3 O-2 (picture 54): counted once a week: on its day, with a number of this day or typed, or picked here; outside "N of M" and the sheet */
  const weekly = v.weekly_items.map((w) => ({ ...w, moves_after_count: false }));
  const defaultUnit = (id: string): string => unitFor(raw)(id) || unitFor(weekly)(id) || (v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '');
  const notPacket = notPackets(shell.config.snapshot());

  /** what is counted: N of M, the count's rows; the count's items */
  const everyItem = [...v.a_items, ...v.cooked_items];
  const dow = new Date(`${v.business_date}T00:00:00Z`).getUTCDay() || 7;
  const weeklyNow = weekly.filter((w) => w.count_weekday === dow || w.count !== null || weeklyToo.includes(w.stock_item_id) || (draft.counts[w.stock_item_id]?.text ?? '') !== '');
  const weeklyRest = weekly.filter((w) => !weeklyNow.includes(w));
  const shownDay: FormDay = { id: dayIdNow, date: v.business_date };
  /**
   * S14: a move (receive, transfer, waste) always lands on the open day. Shown the open day → read it again; shown a
   * closed day → read the hub's default day (the open day) so the entry shows in "My entries", and say so.
   */
  const moved = (unpriced: readonly string[] = [], after?: number) => {
    const here = v.day_state === 'open';
    // E5-14: what came without a confirmed rate is said, and where to add it
    const plainly = t(here ? 'inventory.saved' : 'inventory.saved_open_day');
    // ⚠️ 15 v0.3 O-20: the order made of goods nobody ordered; written on another day than the one shown, that is said first
    const said = after === undefined ? plainly : here ? po('recv.saved_after', { no: num(after) }).replace(/[.۔]$/, '') : `${plainly}. ${po('recv.opt_after', { no: num(after) })}`;
    setMsg({ text: unpriced.length === 0 ? said : `${said}. ${fill(t('inventory.saved_unpriced'), { names: unpriced.map(isolated).join(', ') })}`, error: false, at: 'top' });
    setDlTick((x) => x + 1);
    if (!here) setAway(false);
    void read(here ? undefined : null);
  };

  const nameOf = (id: string): string => known.find((x) => x.stock_item_id === id)?.name ?? '';
  async function submitMove(f: MoveForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    setMsg(null);
    if (formDay === null || openId === null || openId !== formDay.id) return;
    const day = { day: shownDay, open: formDay, form: { ...f, day: formDay, sent: undefined } };
    const lines = f.kind === 'waste' ? [f.line] : f.lines;
    let payload: ReceiveGoodsRequest | ReceiveTransferRequest | RecordWasteRequest;
    if (f.kind === 'waste') {
      // §6.3 / Dp-4: no `business_day_id` here (only the Close screen sends it): the open day, raw or cooked
      const w = buildWaste(f, f.stage === 'cooked' ? cookedItems(v) : raw, confirm);
      if (!w.ok) return refuse(f, w);
      payload = { ...w.payload, expected_open_day_id: formDay.id };
    } else {
      const b = f.kind === 'receive' ? buildReceive(f, atOrderRates(raw, f.orders), confirm) : buildLines(f.lines, raw, false, confirm);
      if (!b.ok) return refuse(f, b);
      payload = f.kind === 'receive' ? { ...(b.payload as ReceiveGoodsRequest), expected_open_day_id: formDay.id } : { from_label: (f as Extract<MoveForm, { kind: 'transfer' }>).from, lines: b.payload as ReceiveTransferRequest['lines'], expected_open_day_id: formDay.id };
    }
    const o = await sendNew({ cmd: f.kind, payload, items: itemsOf(lines, known), ...day });
    if (o?.k !== 'saved') return;
    if (f.kind !== 'waste' || f.stage === 'raw') for (const l of lines) rememberUnit(shell.device.id, l.stock_item_id, l.unit);
    moved(f.kind === 'receive' ? unpricedNames((payload as ReceiveGoodsRequest).lines, raw) : [], f.kind === 'receive' ? (o.data as ReceiveGoodsResult).after_order_no : undefined);
    if (f.kind === 'receive') void payMarked(payload as ReceiveGoodsRequest, o.data);
  }

  submit.current.move = submitMove;

  // S9 / Dp-12: the typed counts (blank = not sent), in the screen's order, always with the day the screen shows
  async function saveCounts(): Promise<void> {
    setMsg(null);
    setBadRow(null);
    const rows = [...v.a_items, ...v.cooked_items, ...weekly].map((x) => ({ id: x.stock_item_id, name: x.name, unit: x.stock_unit, item: x }));
    const entries: RecordCountRequest['entries'] = [];
    for (const r of rows) {
      const c = draft.counts[r.id];
      if (c === undefined || c.text.trim() === '') continue;
      const unit = c.unit || r.unit;
      const read = readQty(c.text, r.item, unit, true);
      if (!read.ok) {
        setBadRow(r.id);
        return setMsg({ text: fillLine(t(read.why), { name: r.name }), error: true, at: 'count' });
      }
      entries.push({ stock_item_id: r.id, qty: { unit_name: unit, ...read.q }, is_estimated: c.estimated });
    }
    if (entries.length === 0) return;
    await sendCounts(entries, new Set(), draft.counts);
  }

  /** S1b-6: each group of 1 … 20 (§3.3) is an entry of its own; the numbers stay typed until its answer; "sure?" (S19) re-sends from the refused chunk on, never a saved chunk */
  async function sendCounts(entries: RecordCountRequest['entries'], confirm: ReadonlySet<string>, typedThen: Draft['counts']): Promise<void> {
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK).map((e) => (confirm.has(e.stock_item_id) ? { ...e, confirm_large: true as const } : e));
      const payload: RecordCountRequest = { business_day_id: dayIdNow, entries: chunk };
      const ids = chunk.map((e) => e.stock_item_id);
      const sent = Object.fromEntries(ids.flatMap((id) => (typedThen[id] === undefined ? [] : [[id, typedThen[id]] as const])));
      const before = Object.fromEntries(ids.map((id) => [id, [...everyItem, ...weekly].find((x) => x.stock_item_id === id)?.count?.counted_at ?? null]));
      const o = await sendNew({ cmd: 'count', payload, day: shownDay, items: ids.map((id) => ({ id, name: nameOf(id), qty: '' })), counts: sent, before });
      if (o === null || o.k === 'kept') return; // the groups after it were not sent; their numbers stay typed
      if (o.k === 'refused') {
        if (o.error.code === 'INVENTORY_LARGE_QUANTITY') return askLarge(o.error, () => void sendCounts(entries.slice(i), new Set([...confirm, String(o.error.details['stock_item_id'])]), typedThen));
        setMsg({ text: errorText(o.error), error: true, at: 'count' });
        return void read();
      }
      for (const e of chunk) if (e.qty !== null) rememberUnit(shell.device.id, e.stock_item_id, e.qty.unit_name);
      emptySent(draftKey(branchId, dayIdNow, staffId), sent); // S1a-7: a number changed while its save ran stays typed
      setNoticeTick((x) => x + 1);
    }
    setMsg({ text: t('inventory.saved'), error: false, at: 'count' });
    void read();
  }

  const notSaved = (x: typeof msg) => (x !== null && x.at === 'count' && !x.error ? null : x);
  const setCount = (id: string, unit: string, patch: Partial<CountDraft>, was = false) => {
    if (badRow === id) {
      setBadRow(null);
      setMsg(null);
    } else setMsg(notSaved); // S1a-8 (QA P1-31): "Saved" speaks of what is on the screen
    setDraft((d) => ({ ...d, counts: { ...d.counts, [id]: { ...(d.counts[id] ?? { text: '', unit, estimated: was }), ...patch } } }));
  };
  const typed = [...everyItem, ...weekly].filter((x) => (draft.counts[x.stock_item_id]?.text ?? '').trim() !== '').length;
  const counted = everyItem.filter(isCounted).length;

  /** S1a-7: one item of the count; `units` null = a prepared item, in its own unit only (S10) */
  const countRow = (x: AItem | CookedItem | (typeof weekly)[number], units: readonly string[] | null, figs: ReactNode, countOnly: CookedItem['count_only'] = null, last: string | null = null) => {
    const id = x.stock_item_id;
    // a day that takes no counts shows the hub's, never what was typed before its sheet (QA P1-36)
    const c = canCount ? draft.counts[id] : undefined;
    const text = c?.text ?? '';
    const unit = c?.unit ?? defaultUnit(id);
    const isTyped = text.trim() !== '';
    const saved = isCounted(x) ? x.count : null;
    const qty = saved === null ? '' : plainAmount(saved.qty_stock_units!, x.stock_unit);
    const open = figsOf.has(id);
    const wasEstimated = saved?.is_estimated === true;
    const shown = c === undefined ? wasEstimated : c.estimated;
    // S1a-7 (QA P1-20): the tick belongs to a count; changed alone it is not saved, and the old number is no new count
    const retype = saved !== null && !isTyped && shown !== wasEstimated;
    return (
      <li key={id} className={`inv-cr${canCount ? '' : ' is-read'}`} data-item={id}>
        <button
          type="button"
          className="inv__name"
          aria-expanded={open}
          onClick={() =>
            setFigsOf((s) => {
              const next = new Set(s);
              if (!next.delete(id)) next.add(id);
              return next;
            })
          }
        >
          <span dir="auto">{x.name}</span>
          <Ico name="down" />
        </button>
        <div className="inv-cr__by">
          {last !== null && <span className="inv-wk__last">{last}</span>}
          {countOnly !== null && <span className="inv__only">{t('inventory.count_only')}</span>}
          <span className={`inv__counted${(saved === null && !isTyped) || retype ? ' is-open' : ''}`}>
            {isTyped ? (
              t('inventory.count.typed')
            ) : retype ? (
              t('inventory.count.retype')
            ) : saved === null ? (
              t('inventory.not_counted')
            ) : (
              <>
                {/* the empty field shows the saved number as its hint; read out here */}
                <span className={canCount ? 'inv-vh' : undefined}>
                  {qty}
                  {saved.is_estimated && ` · ${t('inventory.estimated')}`}
                  {saved.counted_by_name !== null && ' · '}
                </span>
                {saved.counted_by_name !== null && fillLine(t('inventory.counted_by'), { name: saved.counted_by_name, time: timeText(saved.counted_at, offset) })}
              </>
            )}
          </span>
          {x.moves_after_count && <span className="st c-warn inv__after">{t('inventory.after_count')}</span>}
        </div>
        {canCount && (
          <>
            <input
              className={`inp inv-cr__q${saved === null && !isTyped ? ' is-open' : ''}${badRow === id ? ' is-bad' : ''}`}
              name={`count.${id}`}
              inputMode="decimal"
              autoComplete="off"
              aria-label={`${t('inventory.count')}: ${x.name}`}
              aria-invalid={badRow === id || undefined}
              placeholder={qty}
              value={text}
              onChange={(e) => setCount(id, unit, { text: e.target.value, ...(e.target.value === '' && saved !== null && { estimated: wasEstimated }) })}
            />
            {units !== null ? (
              <select className="inp inv-cr__u" name={`count-unit.${id}`} aria-label={`${t('inventory.f.unit')}: ${x.name}`} value={unit} onChange={(e) => setCount(id, unit, { unit: e.target.value }, wasEstimated)}>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {countUnit(u)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inp inv-cr__u">{countUnit(x.stock_unit)}</span>
            )}
            <button type="button" className="inp inv__zero" onClick={() => setCount(id, unit, { text: '0' })}>
              {t('inventory.count.zero')}
            </button>
            <Toggle checked={shown} label={t('inventory.estimated')} onChange={(estimated) => setCount(id, unit, { estimated })} />
          </>
        )}
        <div className="inv__figs" hidden={!open}>
          {countOnly !== null && <p className="inv-hint inv__onlywhy">{t(`inventory.count_only.${countOnly}`)}</p>}
          {figs}
        </div>
      </li>
    );
  };
  const figure = (cls: string, label: string, value: string) => (
    <span className={`inv__fig ${cls}`}>
      <small>{label}</small>
      <b>{value}</b>
    </span>
  );

  const openMove = (kind: MoveForm['kind']) => {
    // S1b-8: the waiting entry's own kind: its place must stay free
    if (waiting?.cmd === kind) return setNudge(true);
    setFormMsg(null);
    setMsg(null);
    setEntryMsg(null);
    setDraft((d) => takeMove(d, kind));
  };
  const openUndo = (e: InventoryDayResponse['my_entries'][number]) => {
    if (waiting?.cmd === 'reverse' && (waiting.payload as ReverseInventoryEntryRequest).event_id === e.event_id) return setNudge(true);
    setFormMsg(null);
    setEntryMsg(null);
    setDraft((d) => ({ ...d, kept: without(d.kept, `undo:${e.event_id}`), undo: keptUndo(d.kept[`undo:${e.event_id}`]) ?? { kind: 'undo', event_id: e.event_id, entry_type: e.type, summary: e.summary, note: '', correct: null } }));
  };

  const names = known.map((x) => x.name);
  const day = shortDate(v.business_date);
  // S1a-3: the newest first; the hub sends them in the order they were recorded
  const entries = [...v.my_entries].reverse();
  const entriesCard = (
    <section className="inv-card inv__mine">
      <h2>{v.day_state === 'open' ? t('inventory.my_entries') : fill(t('inventory.entries.day'), { date: day })}</h2>
      {entries.length === 0 && <p className="inv-hint">{t('inventory.entries.none')}</p>}
      <ul className="inv__entries">
        {(allEntries ? entries : entries.slice(0, ENTRIES_FIRST)).map((e) => {
          const p = entryParts(e.summary, names);
          return (
            <li key={e.event_id} className="inv__entry">
              <span className="inv__etext">
                <b className="inv__summary">
                  <Summary text={p.text} names={names} />
                </b>
                <small>
                  {t(ENTRY_LABEL[e.type] ?? 'inventory.count')} · <span className="inv__who">{p.who ?? shell.me?.name}</span>
                </small>
              </span>
              {e.reversible && (
                <button type="button" className="inv-sbtn inv__undo" disabled={busy} onClick={() => openUndo(e)}>
                  {t('inventory.undo.confirm')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {entries.length > ENTRIES_FIRST && (
        <button type="button" className="inv-link inv__all" aria-expanded={allEntries} onClick={() => setAllEntries((x) => !x)}>
          {allEntries ? t('inventory.entries.fewer') : fill(t('inventory.entries.all'), { n: String(entries.length) })}
        </button>
      )}
    </section>
  );
  const topMsg = msg !== null && msg.at === 'top' && <StateLine className="inv__top" tone={msg.error ? 'danger' : 'ok'} text={msg.text} />;

  const action = (kind: MoveForm['kind']) => (
    <button key={kind} type="button" className={`inv-act${kind === 'receive' ? ' is-main' : ''}`} onClick={() => openMove(kind)}>
      {t(`inventory.action.${kind}`)}
    </button>
  );
  const setForm = (f: MoveForm) => setDraft((d) => ({ ...d, form: f }));
  const headDay = form === null ? null : form.day === undefined ? shownDay : form.day;
  const formItems = form === null ? [] : itemsOf(form.kind === 'waste' ? [form.line] : form.lines, known);
  // E3-15: a new day started since this one closed: known from the read, or from the staff socket since (QA P3-04)
  const late = v.next_day_open || (v.day_state === 'closed' && dayOpen);
  // a key each: React would else keep one Page for both, scrolled where the form was (QA P1-19)
  const main = (
    <Page
      key="inventory"
      title={t('inventory.title')}
      busy={busy}
      {...((away || dayOpen) && v.day_state === 'closed' ? { onBack: home, backLabel: t('inventory.back_today') } : {})}
      right={
        <>
          <span className={`inv-pill inv__progress${counted === everyItem.length ? ' is-all' : ''}`}>{fill(t('inventory.counted_of'), { n: String(counted), m: String(everyItem.length) })}</span>
          {stockLink}
        </>
      }
    >
      <div className="inv-pg">
        {topMsg !== false && <div className="inv-full">{topMsg}</div>}
        {formsCard}
        {!canSendNow && (
          <div className="inv-full">
            <HubAway />
          </div>
        )}
        {v.dropped > 0 && <StateLine tone="warn" text={t('inventory.dropped')} className="inv__dropped inv-full" />}
        {(canReceive || canWaste) && (
          <div className="inv-acts inv-full">
            {canReceive && action('receive')}
            {canReceive && action('transfer')}
            {canWaste && action('waste')}
          </div>
        )}
        {dlRow}
        {orderRow}

        <section className="inv-card inv__count">
          <h2 className="inv__day">{fill(t(v.day_state === 'open' ? 'inventory.count.night' : 'inventory.count.night_closed'), { date: day })}</h2>
          {v.sheet !== null && <p className="inv-hint inv__sheeted">{t('inventory.sheet_closed')}</p>}
          {canCount && late && (
            <p className="inv-warn inv__late" role="status">
              <span>
                <Bold text={t('inventory.count.late')} />
              </span>
            </p>
          )}
          {canCount && v.day_state === 'closed' && !late && <p className="inv-hint inv-hint--b">{ofLastNight ? t('inventory.count.help_last_night') : fill(t('inventory.count.help_day'), { date: day })}</p>}
          {mayCount && lastNight !== null && (
            <button type="button" className="inv-sbtn inv__lastnight" disabled={busy} onClick={() => void openDay(lastNight.business_day_id)}>
              {fill(t('inventory.count.last_night_day'), { date: shortDate(lastNight.business_date) })}
            </button>
          )}
          <h3>{t('inventory.a_items')}</h3>
          <ul className="inv-crs">
            {v.a_items.map((a) =>
              countRow(
                a,
                a.units.map((u) => u.unit_name),
                <>
                  {figure('inv__received', t('inventory.received'), a.received_pieces > 0 ? `${qtyText(a.received, a.stock_unit)} · ${fill(t('inventory.pieces'), { n: a.received_pieces.toLocaleString('en-US') })}` : qtyText(a.received, a.stock_unit))}
                  {figure('inv__transfer', t('inventory.transfer_in'), qtyText(a.transfer_in, a.stock_unit))}
                  {figure('inv__waste', t('inventory.waste'), qtyText(a.user_waste_raw, a.stock_unit))}
                  <span className="inv__fig inv__cost">
                    <small>{costLabel(a.todays_cost)}</small>
                    <b dir="ltr">{costValue(a.todays_cost)}</b>
                  </span>
                </>,
              ),
            )}
          </ul>
          {v.cooked_items.length > 0 && <h3>{t('inventory.cooked_items')}</h3>}
          <ul className="inv-crs">{v.cooked_items.map((c) => countRow(c, null, figure('inv__waste', t('inventory.waste'), qtyText(c.user_waste, c.stock_unit)), c.count_only))}</ul>
          {(weeklyNow.length > 0 || (canCount && weeklyRest.length > 0)) && (
            <div className="inv-wk">
              {weeklyNow.length > 0 && (
                <>
                  <h3>{t('inventory.weekly.title')}</h3>
                  <ul className="inv-crs">
                    {weeklyNow.map((w) =>
                      countRow(
                        w,
                        w.units.map((u) => u.unit_name),
                        null,
                        null,
                        w.last_count === null ? (w.count === null ? t('inventory.weekly.never') : null) : fill(t('inventory.weekly.last'), { day: shortDate(w.last_count.business_date), qty: plainAmount(w.last_count.qty_stock_units, w.stock_unit) }),
                      ),
                    )}
                  </ul>
                  {canCount && <p className="inv-hint">{t('inventory.weekly.skip')}</p>}
                </>
              )}
              {canCount && weeklyRest.length > 0 && (
                <select className="inp inv-wk__more" name="weekly-more" aria-label={t('inventory.weekly.another')} value="" onChange={(e) => setWeeklyToo((x) => [...x, e.target.value])}>
                  <option value="">{t('inventory.weekly.another')}</option>
                  {weeklyRest.map((w) => (
                    <option key={w.stock_item_id} value={w.stock_item_id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {/* S1a-8 (QA P1-36): the refusal stays where Save was, also when the day read after it takes no counts */}
          {!canCount && msg !== null && msg.at === 'count' && msg.error && (
            <div className="inv__savebar">
              <StateLine tone="danger" text={msg.text} />
            </div>
          )}
          {canCount && (
            <div className="inv__savebar" onMouseDown={keepFocus}>
              {msg !== null && msg.at === 'count' && <StateLine tone={msg.error ? 'danger' : 'ok'} text={msg.text} />}
              {!canSendNow && typed > 0 && <HubAway />}
              <EntryFirst />
              <SendButton
                className="inv__save"
                label={typed === 0 ? t('inventory.count.save') : fill(t('inventory.count.save_n'), { n: String(typed) })}
                busy={busy}
                running={busyAt === 'count'}
                disabled={typed === 0}
                onClick={() => void saveCounts()}
              />
            </div>
          )}
        </section>

        <div className="inv-col">
          {entriesCard}
          {canCount && (
            <section className="inv-card inv__help">
              <h2>{t('inventory.count.help_title')}</h2>
              <ol>
                <li>{t('inventory.count.help_total')}</li>
                <li>{t('inventory.count.help_once')}</li>
                <li>{t('inventory.count.help_zero')}</li>
                <li>{t('inventory.count.help_guess')}</li>
                <li>{t('inventory.count.help_throw')}</li>
              </ol>
            </section>
          )}
        </div>
      </div>
    </Page>
  );
  const formSay = form !== null && (
    <>
      {formMsg !== null && onTop === form && <StateLine tone={formTone} text={formMsg} />}
      {!canSendNow ? <HubAway /> : open.k === 'lost' && <HubAway onRetry={() => (setOpen({ k: 'unread' }), void readOpen())} />}
      {open.k === 'none' && <StateLine tone="warn" text={t('inventory.start_day')} />}
      {formOver && today !== null && sendingForm === null && (
        <NewDayLine
          day={formDay}
          cmd={form.kind}
          advice={formOverDay.k === 'loading' ? null : adviceOn(formOverDay, formItems)}
          today={today}
          onToday={() => {
            leaveMove(true);
            home();
          }}
        />
      )}
    </>
  );
  const saveOff = sendingForm === null && (openId === null || formDay === null || formOver);
  const formPage = form !== null && (
    <Page key={form.kind} title={t(`inventory.action.${form.kind}`)} onBack={() => leaveMove(true)} busy={busy} right={headDay === null ? undefined : <span>{fill(t('inventory.entry.for_day'), { date: shortDate(headDay.date) })}</span>}>
      <div className={`inv-pg${form.kind !== 'receive' ? '' : (form.orders ?? []).length === 0 ? ' inv-pg--one' : ` inv-pg--one inv-pg--order${form.billing === true ? ' has-bill' : ''}`}`}>
        {form.kind === 'receive' && (form.orders ?? []).length > 0 ? (
          <ReceiveOrder
            key={form.orders!.map((o) => o.order_id).join()}
            goods={form}
            items={raw}
            bad={onTop === form ? badBox : null}
            day={(formDay ?? shownDay).date}
            filled={prefilled}
            busy={busy}
            running={busyAt === 'form'}
            off={saveOff}
            unitFor={unitFor(raw)}
            say={
              <>
                {formSay}
                <EntryFirst />
              </>
            }
            settle={<SettleField goods={form} items={atOrderRates(raw, form.orders)} bad={onTop === form ? badBox : null} onChange={setForm} />}
            onChange={setForm}
            onRefuse={(e) => refuse(form, e)}
            onSave={(f) => void submitMove(f, new Set())}
            onCancel={() => leaveMove(false)}
            onGone={() => {
              leaveMove(false);
              setMsg({ text: t('inventory.saved'), error: false, at: 'top' });
            }}
          />
        ) : (
        <section className="inv-card inv-form">
          <Fields busy={busy}>
            <MoveFields
              head={
                form.kind === 'receive' && (
                  <>
                    {supplierField(form, onTop === form ? badBox : null, setForm)}
                    {form.supplier_id !== undefined && <OrderPick goods={form} items={raw} unitFor={unitFor(raw)} filled={prefilled} onChange={setForm} />}
                  </>
                )
              }
              settle={form.kind === 'receive' && <SettleField goods={form} items={raw} bad={onTop === form ? badBox : null} onChange={setForm} />}
              form={form} bad={onTop === form ? badBox : null} raw={raw} cooked={cookedItems(v)} notPacket={notPacket} defaultUnit={defaultUnit} onChange={setForm} />
          </Fields>
          <div className="inv-ft" onMouseDown={keepFocus}>
            {formSay}
            {form.kind === 'receive' && <BillLine goods={form} items={raw} busy={busy} onChange={setForm} />}
            <EntryFirst />
            <div className="inv-ft__b">
              {form.kind !== 'waste' && form.lines.length < CHUNK && <AddItem busy={busy} />}
              <button type="button" className="btn inv-ft__c" disabled={busy} onClick={() => leaveMove(false)}>
                {t('common.cancel')}
              </button>
              <SendButton className="inv-ft__s" label={t('inventory.save')} busy={busy} running={busyAt === 'form'} disabled={saveOff} onClick={() => void submitMove(form, new Set())} />
            </div>
          </div>
        </section>
        )}
        {form.kind !== 'receive' && (
          <div className="inv-col">
            {topMsg}
            {entriesCard}
            {form.kind === 'waste' && <Info text={t('inventory.waste.cooked_hint')} />}
          </div>
        )}
      </div>
    </Page>
  );

  // over the day's page: a receipt's own page, the form, the deliveries (E5-16)
  const top = over !== false ? over : formPage !== false ? formPage : deliveries;
  const coveredHere = top !== false;
  // E5-19: tonight's ingredients that came without an amount
  const bare1 = (missing?.receipts ?? []).flatMap((r) => {
    const lines = r.lines.filter((l) => l.price_total_minor === null && v.a_items.some((a) => a.stock_item_id === l.stock_item_id));
    return lines.length === 0 ? [] : [{ r, text: lines.map((l) => `${itemText(l.name, qtyText(l.qty_stock_units, l.stock_unit))} (${shortDate(r.business_date)})`).join(', ') }];
  });
  const noBill = bare1.length === 0 ? null : { items: bare1.map((x) => x.text).join(', '), onAdd: canReceive ? () => openPrice(bare1[0]!.r) : null };

  return (
    <EntrySlot.Provider value={slot}>
      {/* S1a-3, S1a-7 (QA P1-02): the one box that scrolls */}
      <div className="inv-scroll" ref={scroller} onFocus={clearOfBar} onInput={clearOfBar}>
        {top}
        {!coveredHere && closePage === null && main}
        <CloseSection
          view={v}
          inventory={api}
          page={coveredHere ? 'hidden' : closePage}
          noBill={noBill}
          onPage={(p) => (setClosePage(p), setMsg(notSaved), setEntryMsg(null))}
          onHome={home}
          onChanged={() => void read()}
          onOpenDay={openDay}
          onCount={canCount ? (id) => (setClosePage(null), setFocusItem(id)) : null}
          busy={busyAt !== null}
          onBusy={setCloseBusy}
          closing={busyAt === 'close'}
          onClose={(p) => sendNew({ cmd: 'close', payload: p, items: [], day: shownDay }) as Promise<Outcome<CloseDailySheetResult> | null>}
          answer={closeAnswer}
        />
      </div>
      {dialogs}
    </EntrySlot.Provider>
  );
}
