import { CancelOrderSheet } from '../../../voids/CancelOrderSheet';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { navigate, useHashRoute } from '../../../../app/router';
import { Ico, type IconName } from '../../../alerts/ui';
import { timeText } from '../../../alerts/labels';
import type { SeatingOrder } from '../../orders/contracts';
import { queueOf } from '../../orders/queue/enqueue';
import { answerWithin } from '../../orders/send/no-answer';
import { OrdersPart } from '../../orders/table-view/OrdersPart';
import { paidSentHeld, removedAtCounter } from '../../orders/table-view/held-paid';
import { useShell, type Shell } from '../../shell/hooks';
import { orderHref } from '../../shell/routes';
import type { MapTile, OpenTablePayload, SeatingRef, SeatingRound, TableMapBody } from '../contracts';
import { CallWaiter } from '../dialogs/CallWaiter';
import { Clean } from '../dialogs/Clean';
import { pendingHandovers } from '../cards/pending-handovers';
import { WaitingCard } from '../cards/WaitingCard';
import { ForceRelease } from '../dialogs/ForceRelease';
import { GiveTable } from '../dialogs/GiveTable';
import { JoinPick } from '../dialogs/JoinPick';
import { MovePick } from '../dialogs/MovePick';
import { MoveOtherOwner, otherOwnerOf, type OtherOwner } from '../dialogs/MoveOtherOwner';
import { Split } from '../dialogs/Split';
import { SeatAnyway, TableBusy, TableBusyOwn } from '../dialogs/TableBusy';
import { TakeOver } from '../dialogs/TakeOver';
import { tableErrorKey } from '../errors';
import { routeFloor, type MapAlertRow } from '../map/filters';
import { pageMapStore } from '../map/map-store';
import { holderName as holderNameOf } from '../nobody';
import { paidState } from '../paid-state';
import { faceText, tileFace, type TileFaceKind } from '../map/FloorTile';
import { billHold } from './bill-hold';
import { moreRows, type MoreRow } from './more-model';
import { MoreSheet, offText, seatingLine } from './MoreSheet';
import { QuickAdd } from './QuickAdd';
import { GuestCalls } from './GuestCalls';
import { PhonesSheet } from './PhonesSheet';
import { useTableCalls } from './table-calls';
import { SeatSheet } from './SeatSheet';
import { ApprovalCard, AtPassRow, askForBill, BillPart, LockCard, LostAsk, PromiseView, ServeBar, SlotsRow, undoAsk, useHeldAsk, useLostAsk, useServe } from './U3Parts';
import { promiseBox, serveGroups, slotsOf, type Slot } from './u3-model';
import { STATE_WORD, sheetModel, type ActionId, type SheetAction } from './actions';

/** ⚠️ 02a v1.1.29 DN-86: the header chip's tone for a face that is not a plain state word (else the state's tone) */
const FACE_TONE: Partial<Record<TileFaceKind, string>> = { late: 'danger', ready: 'ok', with_you: 'ok' };

// 02a §8 Open, Table sheet, Offline, Rules (02-S06 TableSheet*): one table's actions for the seating it shows,
// over the dimmed map (a side panel; a bottom sheet on portrait / phone). Every command sends the shown
// `seating_id` (the tile's, else the one the tap carried); `409 TABLE_SEATING_CHANGED` → "This table changed —
// refreshed" + one `table-map` read. The orders part is 02b's `OrdersPart` (27a3).
// ⚠️ 02a v1.1.15 §8 DN-22 (desk lead U3 brief): a seated seating's sheet is the U3 sheet — the promise box, the lock and
// approval cards and the rounds in the body; the footer holds the "Served all n" bar / the bill part / More's list over
// the four fixed slots Add · Serve · Bill · More (U3Parts, u3-model). The Bill slot's ask is the 5 s hold with Undo
// (§3.13 DN-19c, no confirm: QA7-20's confirm is superseded); the hold sends at once when the sheet closes.
// The sheet keeps its own copy of the map: the catch-up `tables` part, one `table-map` read on mount, and one
// debounced read on a table / order frame (the Q-5 set, Q-35 exclusions), a reconnect or the page turning visible.

export interface TableSheetProps {
  table_id: string;
  /** the tile's seating_id (from #/tables/<id>?seating_id=), null for a free table */
  seating_id: string | null;
  /** the alert store's rows, for what the guests asked for (02q B-1) */
  alertRows?: readonly MapAlertRow[];
}

/**
 * 02a §6.19 table frames (tables/audiences.ts) except TableLockTouched; 02b order frames; BillClosed (Q-5, Q-35).
 * ⚠️ 02a v1.1.9 §8 (05 row T-3 (6), (7), H2-7, H7-3): SeatingReopened and 05's BillClosedEmpty join; ⚠️ 02b v1.0.16 (05 rows Q-2, Q-4, G-26): OrdersUnbilled
 * and LineCompRemoved join, as in the map (map-store.ts) and table-view (refetch.ts) lists.
 */
const REFRESH_ON: ReadonlySet<string> = new Set([
  'TableOpened',
  'TableLocked',
  'TableLockReleased',
  'TableHolderChanged',
  'TableMoved',
  'TablesMerged',
  'SeatingSplit',
  'BillRequested',
  'TableCleaned',
  'SeatingReopened',
  'BillClosedEmpty',
  'OrderPlaced',
  'ItemAdded',
  'OrderLinesAdded',
  'ItemRemoved',
  'ItemVoided',
  'ItemServed',
  'ItemsTakenBack', // 24 §3
  'ItemReturned',
  'ItemsReleased',
  'OrderBoosted',
  'OrderCancelled',
  'OrderFoodServed',
  'OrderFoodCleared',
  'OrdersBilled',
  'OrdersUnbilled',
  'LineWeightSet',
  'LineComped',
  'LineCompRemoved',
  'OrderContactSet',
  'BillClosed',
  // ⚠️ 03b v1.0.55 KR4-2: the sheet's own copy of the tile counts a late dish too: its fire, its Start and its Done, as the map
  'FireDispatched',
  'ItemStarted',
  'BranchConfigApplied', // ⚠️ 23 v0.2 E-13: a dish's late times
  'ItemDone',
  'ItemDoneUndone',
]);
const DEBOUNCE_MS = 250;

const ICON: Partial<Record<ActionId, IconName>> = {
  bill: 'receipt',
  call: 'hand',
  hand: 'user',
  more: 'down',
  force_move: 'userlock',
  release_other: 'lock',
  release_mine: 'lock',
  move: 'repeat',
  join: 'team',
  split: 'esc',
  clean: 'checkc',
  new_bill: 'bowl',
};

function isMapBody(v: unknown): v is TableMapBody {
  return typeof v === 'object' && v !== null && typeof (v as TableMapBody).as_of_seq === 'number' && Array.isArray((v as TableMapBody).floors);
}

const tilesOf = (body: TableMapBody | null): MapTile[] => body?.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)) ?? [];

/** The sheet's map: never replaced by an older body (as_of_seq), only the newest read answers. */
function useSheetMap(shell: Shell): { body: TableMapBody | null; read: boolean; refresh: () => Promise<void>; readAt: { current: number | null } } {
  const { live, tables } = shell;
  // ⚠️ 02a v1.1.21 DN-63 (QA15-2 MAJOR): the sheet starts from the page's map (the shared map store: the latest read or
  // catch-up), never only the socket's first catch-up — offline, a table seated since the tablet connected read "Free"
  const store = pageMapStore(live);
  const [body, setBody] = useState<TableMapBody | null>(() => {
    const known = store?.current() ?? null;
    if (known !== null) return known;
    const part = live.part('tables');
    return isMapBody(part) ? part : null;
  });
  const generation = useRef(0);
  /** the sheet's own first read has answered (the tap's seating is checked against it) */
  const [read, setRead] = useState(false);
  /** ⚠️ 02a v1.1.16 DN-29: the page-clock moment of the last map read that answered (the offline "as of") */
  const readAt = useRef<number | null>(null);
  const apply = useCallback((next: TableMapBody) => setBody((cur) => (cur !== null && next.as_of_seq < cur.as_of_seq ? cur : next)), []);
  const refresh = useCallback(async () => {
    const gen = ++generation.current;
    const answer = await tables.tableMap();
    if (answer.ok) readAt.current = performance.now();
    if (gen === generation.current && answer.ok) {
      apply(answer.data);
      setRead(true);
    }
  }, [tables, apply]);
  // DN-63: a newer map the page read meanwhile (by seq) reaches the open sheet too
  useEffect(
    () =>
      store?.subscribe(() => {
        const m = store.current();
        if (m !== null) apply(m);
      }),
    [store, apply],
  );
  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        void refresh();
      }, DEBOUNCE_MS);
    };
    const off = live.subscribe((msg) => {
      if (msg.kind === 'catch_up') {
        const part = (msg.state as Record<string, unknown>)['tables'];
        if (isMapBody(part)) apply(part);
      } else if (msg.kind === 'event') {
        // ⚠️ 02a v1.1.17 DN-46 (lead 2026-12-07): the bill paid → the seating's tiles turn paid at this frame (not
        // after the re-read), and the map takes the frame's seq, so an older read never brings the unpaid sheet back.
        // ⚠️ 02a v1.1.18 DN-48: the patched tile also gets food_pending (DN-47), so it is the right paid layout at once
        const paid = msg.event.event_type === 'BillClosed' || msg.event.event_type === 'BillClosedEmpty' ? (msg.event.payload as { seating_id?: string | null }).seating_id : null;
        if (typeof paid === 'string') {
          const seq = msg.seq;
          setBody((cur) =>
            cur === null || !tilesOf(cur).some((x) => x.seating_id === paid)
              ? cur
              : {
                  ...cur,
                  as_of_seq: Math.max(cur.as_of_seq, seq),
                  floors: cur.floors.map((f) => ({
                    ...f,
                    zones: f.zones.map((z) => ({ ...z, tables: z.tables.map((x) => (x.seating_id === paid ? { ...x, state: 'NEEDS_CLEANING' as const, food_pending: (x.unserved_count ?? 0) > 0 } : x)) })),
                  })),
                },
          );
        }
        if (REFRESH_ON.has(msg.event.event_type)) later();
      } else later();
    });
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [live, refresh, apply]);
  return { body, read, refresh, readAt };
}

/** Every dialog keeps the seating it showed when it opened (T18): a change answers 409 on the hub. */
type Dialog =
  /** the seating the busy dialog opened on: the tile's on the tap path, the one the 409'd OpenTable sent; null = unknown */
  | { kind: 'busy'; name: string; seating: SeatingRef | null }
  | { kind: 'own' }
  | { kind: 'release'; name: string; seating: SeatingRef }
  | { kind: 'takeover'; name: string; seating: SeatingRef }
  /** ⚠️ 02a v1.1.16 DN-26: Give the table to… — `hand` (the holder) or `force` (a manager on another's table) */
  | { kind: 'give'; mode: 'hand' | 'force'; preset: string | null; seating: SeatingRef }
  | { kind: 'move' | 'join' | 'split'; seating: SeatingRef }
  | { kind: 'owner'; owner: OtherOwner; seating: SeatingRef }
  | { kind: 'call'; seating: SeatingRef }
  | { kind: 'clean'; seating: SeatingRef; lockedBy: string | null; unserved: boolean }
  | null;

export function TableSheet({ table_id, seating_id, alertRows = [] }: TableSheetProps) {
  const shell = useShell();
  const { tables, toasts, permissions, me, online, clock, phone, portrait } = shell;
  const { body, read, refresh, readAt } = useSheetMap(shell);
  // ⚠️ 02a v1.1.16 DN-29: the sheet opened (the "as of" when nothing else is known); the queue repaints Bill "queued"
  const openedAt = useRef(performance.now());
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const enqueueBus = shell.enqueue as Partial<Shell['enqueue']> | undefined;
  useEffect(() => (typeof enqueueBus?.subscribe === 'function' ? enqueueBus.subscribe(bump) : undefined), [enqueueBus]);
  const hash = useHashRoute();
  const [dialog, setDialog] = useState<Dialog>(null);
  // ⚠️ 02a v1.1.25 DN-78 (QA17-7): "Seat anyway" answered for this sheet
  const [seatAnyway, setSeatAnyway] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // 04 v1.0.5 §8 Cancel table (row S-1, owner Q-VU1-1 (a)): the live rounds the orders part read, and the sheet
  const [rounds, setRounds] = useState<SeatingRound[]>([]);
  /** the rounds as they were when Cancel table was tapped (the sheet works on that snapshot) */
  const [cancelRounds, setCancelRounds] = useState<SeatingRound[] | null>(null);
  // ⚠️ 02a v1.1.15 DN-22: the seating's rounds as the orders part read them (the promise box and Serve use them, no
  // second read); the footer part a slot opened; Quick add (#116) in place of the sheet
  const [orders, setOrders] = useState<SeatingOrder[]>([]);
  const [openSlot, setOpen] = useState<Exclude<Slot['id'], 'add'> | null>(null);
  const [quick, setQuick] = useState(false);
  // ⚠️ 02a v1.1.16 DN-23 (frame SheetMore): More's own sheet in place of the table sheet
  const [moreSheet, setMoreSheet] = useState(false);
  const [phonesSheet, setPhonesSheet] = useState(false); // 02q V-11, V-12
  const guestCalls = useTableCalls(table_id, alertRows); // 02q B-14
  const served = useServe();
  const [busy, setBusy] = useState(false);
  /** one command at a time: a ref, so two taps before the re-render cannot both send */
  const inflight = useRef(false);
  const warned = useRef(false);

  // 01d v1.3.3 §3.13.2 rule 6: a deep-linked sheet's close returns where the tap started (the shell decides)
  const close = () => (shell.closeRouteSheet === undefined ? navigate('/tables') : shell.closeRouteSheet('/tables'));
  const all = tilesOf(body);
  const tile = all.find((x) => x.table_id === table_id) ?? null;
  // 01d v1.3.3 §3.13.6a: scrim--route puts the sheet under the alert layer (banners, the kiosk Back chip)
  const scrim = phone || portrait ? 'scrim scrim--sheet scrim--route' : 'scrim scrim--side scrim--route';
  const shownSeating = tile?.seating_id ?? null;
  /** DN-19c: this tablet holds an ask for the shown seating (the 5 s Undo window) */
  const heldAsk = useHeldAsk(shownSeating);
  // ⚠️ 02a v1.1.15 DN-19d: an ask this tablet held when it lost power / was killed, never sent (Ask now hides it)
  const lostAsk = useLostAsk(tile);
  const [lostDone, setLostDone] = useState<string | null>(null);
  // DN-19c: the sheet closing (or the seating changing under it) sends a held ask at once — never dropped
  useEffect(() => () => billHold().flush(), [shownSeating]);
  // T18: the tap carried the tile's seating; once the sheet's own read shows another one, say so (the sheet then
  // acts on what it shows, never on the tap's old seating)
  useEffect(() => {
    if (!read || tile === null || warned.current || seating_id === null || shownSeating === seating_id) return;
    warned.current = true;
    toasts.show({ text: t('tables.changed'), tone: 'info' });
  }, [read, tile, shownSeating, seating_id, toasts]);

  if (tile === null) {
    return (
      <div className={scrim}>
        <section className="tv" role="dialog" aria-modal="true" data-route-sheet="" aria-label={t('common.loading')}>
          <div className="tv__h">
            <p className="dlg__line">{t('common.loading')}</p>
          </div>
        </section>
      </div>
    );
  }

  const base = sheetModel(tile, me?.staff_id ?? null, permissions, online);
  // 04 v1.0.5 §8 (R5): Cancel table under More for a void-item holder (any grant) while the seating has a live round
  const voidGrant = permissions.resolution('void-item').grant;
  const cancelTable: SheetAction | null =
    tile.seating_id !== null && rounds.length > 0 && (voidGrant === 'allowed' || voidGrant === 'requires_approval')
      ? { id: 'cancel_table', off: online ? null : 'tables.toast.needs_hub', needsHub: true }
      : null;
  const model =
    cancelTable === null
      ? base
      : {
          ...base,
          more: [...base.more, cancelTable],
          acts: base.acts.some((a) => a.id === 'more') ? base.acts : [...base.acts, { id: 'more' as const, off: null, needsHub: false }],
        };
  const code = tile.joined_table_names.length > 1 ? tile.joined_table_names.join(' + ') : tile.name;
  /** the seating this sheet shows (T18): always the drawn tile's (null = free → OpenTable opens a new one) */
  const seat = tile.seating_id;
  const holderName = holderNameOf(tile);
  const ref: SeatingRef | null = seat === null ? null : { table_id, seating_id: seat };
  const seatingTiles = tile.seating_id === null ? [tile] : all.filter((x) => x.seating_id === tile.seating_id);
  const seats = seatingTiles.reduce((n, x) => n + (x.seats ?? 0), 0);
  const word = STATE_WORD[tile.state];

  const toast = (key: MessageKey, tone: 'ok' | 'info' | 'warn' = 'warn') => toasts.show({ text: fill(t(key), { name: '', table: code }), tone });

  /** `sent`: the seating the refused command sent or the dialog showed (null = none) */
  function failed(error: HubError, sent: SeatingRef | null = null): void {
    if (error.kind === 'api' && error.code === 'TABLE_SEATING_CHANGED') {
      toast('tables.changed', 'info');
      void refresh();
      return;
    }
    if (error.kind === 'api' && error.code === 'TABLE_ALREADY_CLAIMED') {
      const name = error.details['name'];
      toasts.show({ text: fill(t('tables.err.TABLE_ALREADY_CLAIMED'), { name: typeof name === 'string' ? name : t('lock.someone'), table: code }), tone: 'info' });
      return;
    }
    if (error.kind === 'api' && error.code === 'TABLE_ALREADY_LOCKED') {
      const name = error.details['locked_by_name'];
      setDialog({ kind: 'busy', name: typeof name === 'string' ? name : (model.lockedBy?.name ?? ''), seating: sent });
      void refresh();
      return;
    }
    if (error.kind === 'api' && error.code === 'PERMISSION_DENIED' && error.details['reason'] === 'other_owner') {
      // 02a-D25 (Q-25): Move / Join / Split onto someone else's table or party
      const shown = sent ?? ref;
      if (shown !== null) setDialog({ kind: 'owner', seating: shown, owner: otherOwnerOf(error.details, me?.staff_id ?? null, nameOf, (id) => all.find((x) => x.table_id === id)?.name ?? id) });
      return;
    }
    toast(tableErrorKey(error));
  }

  /** a staff name from the map (holder, assignee or lock of any tile) */
  function nameOf(staff_id: string): string {
    for (const x of all) for (const p of [x.holder, x.assignee, x.lock]) if (p !== null && p.staff_id === staff_id && p.name !== null) return p.name;
    return '';
  }

  /** a dialog's command was refused: close it, then the usual handling */
  const refused = (error: HubError) => {
    const shown = dialog !== null && 'seating' in dialog ? dialog.seating : null;
    setDialog(null);
    failed(error, shown);
  };
  const done = () => {
    setDialog(null);
    void refresh();
  };
  /**
   * ⚠️ 02a v1.1.19 DN-54 (QA13-15 MINOR): this waiter's own Clean (Mark clean or Clean anyway) ends the sheet: it goes
   * back to the map — no "This table changed — refreshed" (T18 is for someone else's change) and no Seat sheet for the
   * table it just freed.
   */
  const cleaned = () => {
    warned.current = true;
    setDialog(null);
    close();
  };

  // ⚠️ 02a v1.1.19 DN-56 (QA13-8 MAJOR): a sheet command never waits on the hub forever (a stalled link held the one
  // in-flight slot, so every later Add did nothing, with no message); after SEND_ANSWER_MS it reads as no answer
  async function run<T>(send: () => Promise<{ ok: true; data: T } | { ok: false; error: HubError }>, sent: SeatingRef | null = null, noAnswer?: () => boolean): Promise<T | null> {
    if (inflight.current) return null;
    inflight.current = true;
    setBusy(true);
    const answer = await answerWithin(send());
    inflight.current = false;
    setBusy(false);
    if (answer.ok) return answer.data;
    if (answer.error.kind === 'network' && noAnswer?.() === true) return null;
    setDialog(null);
    failed(answer.error, sent);
    return null;
  }

  async function openHere(shown: string | null = seat): Promise<void> {
    // ⚠️ 02a v1.1.16 DN-29 (v1.1.14 DN-14): offline, Add on my own seated table opens the order screen without the
    // lock (OpenTable needs the hub); its Send queues the round, whose replay never takes the lock (02b §3.12)
    if (!online && shown !== null) {
      navigate(orderHref('dine_in', shown, routeFloor(hash) ?? null, table_id));
      return;
    }
    const payload: OpenTablePayload = shown === null ? { table_id } : { table_id, seating_id: shown };
    // ⚠️ 02a v1.1.19 DN-56 (QA13-8): no answer on my own seated table → the order screen opens as offline (DN-29: no
    // lock; its Send queues): "Add" always opens the menu
    const toOrder = () => {
      if (shown === null || tile?.holder?.staff_id !== me?.staff_id || tile?.seating_id !== shown) return false;
      navigate(orderHref('dine_in', shown, routeFloor(hash) ?? null, table_id));
      return true;
    };
    const opened = await run(() => tables.openTable(payload), shown === null ? null : { table_id, seating_id: shown }, toOrder);
    // ⚠️ 02a v1.1.14 §8 (DN-7): the order screen keeps the floor it came from (its Back returns there)
    // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5): the route carries the table
    if (opened !== null) navigate(orderHref('dine_in', opened.seating_id, routeFloor(hash) ?? null, table_id));
  }

  /** 02q §3.5 H-2: the sheet stays open and reads the map again: the table is mine, or somebody was faster. */
  async function claim(shown: SeatingRef): Promise<void> {
    await run(() => tables.claimTable(shown));
    void refresh();
  }

  /** TakeOverTable for the seating the dialog showed, then OpenTable for it; the sheet re-reads at once so a failed
   * open still shows the table as mine (a retry answers `changed: false`). */
  async function takeOver(shown: SeatingRef): Promise<void> {
    const changed = await run(() => tables.takeOverTable(shown));
    if (changed === null) return;
    setDialog(null);
    void refresh();
    await openHere(shown.seating_id);
  }

  /** Force release opens only on a known seating (a 409 on a tile drawn free: read the map first). */
  function openRelease(name: string, seating: SeatingRef | null): void {
    if (seating === null) {
      setDialog(null);
      toast('tables.changed', 'info');
      void refresh();
      return;
    }
    setDialog({ kind: 'release', name, seating });
  }

  async function releaseMine(): Promise<void> {
    if (ref === null) return;
    const done = await run(() => tables.releaseTableLock(ref));
    if (done === null) return;
    setMoreOpen(false);
    void refresh();
  }

  function tap(a: SheetAction): void {
    if (a.off !== null) {
      toast(a.off);
      return;
    }
    if (a.busy === true && model.lockedBy !== null) {
      setDialog({ kind: 'busy', name: model.lockedBy.name, seating: ref });
      return;
    }
    switch (a.id) {
      case 'take_order':
      case 'add_items':
        if (model.ownElsewhere) setDialog({ kind: 'own' });
        else void openHere();
        return;
      case 'claim':
        if (ref !== null) void claim(ref);
        return;
      case 'take_over':
        if (ref !== null) setDialog({ kind: 'takeover', name: holderName, seating: ref });
        return;
      case 'release_other':
        openRelease(model.lockedBy?.name ?? '', ref);
        return;
      case 'release_mine':
        void releaseMine();
        return;
      case 'more':
        setMoreOpen((v) => !v);
        return;
      case 'hand':
      case 'force_move':
      case 'move':
      case 'join':
      case 'split':
        setMoreOpen(false);
        if (ref !== null)
          setDialog(a.id === 'hand' || a.id === 'force_move' ? { kind: 'give', mode: a.id === 'hand' ? 'hand' : 'force', preset: null, seating: ref } : { kind: a.id, seating: ref });
        return;
      case 'bill':
        // ⚠️ 02a v1.1.15 §3.13 DN-19c: one tap holds the ask 5 s with Undo (no confirm, QA7-20 superseded)
        setMoreOpen(false);
        if (ref !== null) askForBill(shell, code, ref);
        return;
      case 'call':
        if (ref !== null) setDialog({ kind: 'call', seating: ref });
        return;
      case 'cancel_table':
        setMoreOpen(false);
        setCancelRounds(rounds);
        return;
      case 'new_bill':
        // ⚠️ 02a v1.1.18 DN-48 (QA12-1 (3)): the order screen for the paid seating, no OpenTable (it refuses
        // TABLE_NEEDS_CLEANING); the first Send is a live SubmitOrder with no bill_order_id → a new bill
        setOpen(null);
        if (seat !== null) navigate(orderHref('dine_in', seat, routeFloor(hash) ?? null, table_id));
        return;
      case 'clean':
      case 'mark_clean':
        setMoreOpen(false);
        if (ref !== null) setDialog({ kind: 'clean', seating: ref, lockedBy: model.lockedBy?.name ?? null, unserved: online && tile !== null && paidState(tile)?.kind === 'coming' });
        return;
    }
  }

  const label = (a: SheetAction): string => {
    switch (a.id) {
      case 'take_order':
        return a.busy === true && model.lockedBy !== null ? fill(t('sheet.take_order_busy'), { name: model.lockedBy.name }) : t('sheet.take_order');
      case 'add_items':
        return a.busy === true && model.lockedBy !== null
          ? fill(t('sheet.take_order_busy'), { name: model.lockedBy.name })
          : fill(t('sheet.add_items_round'), { n: String(tile.live_order_count + 1) });
      case 'claim':
        return t('sheet.claim');
      case 'take_over':
        return fill(t('sheet.take_over_from'), { name: tile.holder?.name ?? '' });
      case 'mark_clean':
        return t('sheet.mark_clean');
      case 'bill':
        return t('sheet.act.bill');
      case 'call':
        return t('sheet.act.call');
      case 'hand':
        return t('sheet.act.hand');
      case 'more':
        return t('sheet.act.more');
      case 'force_move':
        return t('sheet.act.force_move');
      case 'release_other':
        return fill(t('sheet.act.release_other'), { name: model.lockedBy?.name ?? '' });
      case 'release_mine':
        return t('sheet.act.release_mine');
      case 'move':
        return t('sheet.act.move');
      case 'join':
        return t('sheet.act.join');
      case 'split':
        return t('sheet.act.split');
      case 'clean':
        return t('sheet.mark_clean');
      case 'cancel_table':
        return t('void_table.menu');
      case 'new_bill':
        return t('held.new_bill');
    }
  };

  const sub = (a: SheetAction): string | null => {
    if (a.id === 'move' && a.off === 'sheet.split_first') return fill(t('sheet.split_first'), { table: code });
    if (a.id === 'cancel_table' && permissions.masked('void-item') === 'downgraded') return t('answer.confirm_on_phone');
    if (a.id === 'join') return t('sheet.join_sub');
    if (a.id === 'split') {
      // the joined tables after the primary (§3.12 detach frees a joined table, never the primary)
      const rest = seatingTiles.filter((x) => x.table_id !== tile.primary_table_id).map((x) => x.name);
      return rest.length > 0 ? fill(t('sheet.split_sub'), { table: rest.join(' + ') }) : t('sheet.split_sub_one');
    }
    return null;
  };

  const actButton = (a: SheetAction) => {
    const off = a.off !== null;
    const danger = a.id === 'release_other';
    return (
      <button
        key={a.id}
        type="button"
        className={`btn btn--act${danger ? ' btn--tone c-danger' : ''}${off ? ' off' : ''}`}
        aria-disabled={off ? 'true' : undefined}
        aria-expanded={a.id === 'more' ? moreOpen : undefined}
        onClick={() => tap(a)}
      >
        <Ico name={ICON[a.id] ?? 'chev'} />
        {label(a)}
        {/* ⚠️ 02b v1.0.41 QA7-15: the hub mark in the button's corner (pulse-02.css `.btn--act .hub`) — never a third row
            that makes the buttons taller while offline */}
        {off && a.needsHub && model.offline && <Ico name="wifioff" className="hub" />}
      </button>
    );
  };

  const primary = model.primary;
  const primaryOff = primary !== null && (primary.off !== null || primary.busy === true);
  const title =
    model.title.kind === 'mine'
      ? t('sheet.your_table')
      : model.title.kind === 'theirs'
        ? fill(t('sheet.their_table'), { name: model.title.name })
        : model.title.kind === 'nobody'
          ? t('tables.nobodys')
          : model.title.kind === 'clean'
            ? t('sheet.clean_title')
            : t('tables.state.free');
  const minutes = tile.opened_at === null ? null : Math.max(0, Math.floor((clock.nowMs() - tile.opened_at) / 60_000));

  // ⚠️ 02a v1.1.15 §8 DN-22: the U3 sheet for a seated seating. ⚠️ 02a v1.1.18 DN-48 (QA12-1): a paid seating keeps it
  // (one frame before and after payment; was: the v1.1.14 Mark-clean-only sheet, DN-46's cause)
  const u3 = tile.seating_id !== null && tile.holder !== null && tile.primary_table_id !== null;
  const paid = paidState(tile);
  // ⚠️ 02a v1.1.18 DN-48 (golden service 9): a bill part opened before Paid never stays over the paid sheet (its Bill
  // slot is greyed "Paid"); it hid the Serve bar
  const open = paid !== null && openSlot === 'bill' ? null : openSlot;
  /** ⚠️ 02a v1.1.18 DN-50 (QA12-6): a held round fired by Paid — never silent */
  const paidSent = paid === null ? null : paidSentHeld(orders);
  const removedHeld = removedAtCounter(orders); // ⚠️ 05 v1.0.72 QA14-12 (lead ruling (3)): never silent
  const now = clock.nowMs();
  const askedAt = tile.bill_requested_at ?? (heldAsk ? now : null);
  // ⚠️ 02a v1.1.31 DN-94 (QA23-1 MAJOR): ONE function for the box's lists, the Serve slot and "Served all n" — only the
  // dishes the Pass handed over (and the counter's), never a dish still at the Pass
  const groups = serveGroups(orders, tile);
  const ready = groups.serve;
  const box = u3 ? promiseBox(orders, tile, now, heldAsk ? now : null) : null;
  const face = tileFace(tile, now, clock.utcOffsetMs); // ⚠️ 02a v1.1.29 DN-86: the header chip = the tile's face
  // ⚠️ 02a v1.1.16 DN-23: More's rows (Cancel: 04 §8 S-1, a void-item grant and a live round)
  const qr = shell.config.snapshot()?.table_qr?.enabled === true; // 02q
  const more = u3 ? moreRows({ tile, me: me?.staff_id ?? null, perms: permissions, online, canCancel: cancelTable !== null, phones: qr }) : [];
  // ⚠️ 02a v1.1.16 DN-29 (frame SheetOffline): Bill "queued" once a RequestBill for this seating is in the queue
  const billQueued = shownSeating !== null && (queueOf(shell.enqueue)?.queued() ?? []).some((e) => e.command_type === 'RequestBill' && e.seating_id === shownSeating);
  const u3slots = u3 ? slotsOf({
        model,
        ready: ready.dishes,
        atPass: groups.at_pass.dishes, // ⚠️ 02a v1.1.33 DN-101: the slot counts what the box counts
        canServe: permissions.resolution('mark-served').grant !== 'denied',
        // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the held ask reads "Asking…", "asked · n min" only once the hub has it
        askedAt: tile.bill_requested_at,
        asking: heldAsk,
        now,
        billQueued,
        paid,
      }) : null;
  // ⚠️ 02a v1.1.16 DN-29 (review H-12): "as of" = the hub-clock estimate of the last moment the socket was known live —
  // the latest of the last frame / the drop seen (the live bus) and the sheet's last map read; else when the sheet opened
  const knownLive = Math.max(shell.live.liveAt?.() ?? -Infinity, readAt.current ?? -Infinity);
  const asOf = online ? null : timeText(now - Math.max(0, performance.now() - (Number.isFinite(knownLive) ? knownLive : openedAt.current)), clock.utcOffsetMs);
  const slots =
    u3slots === null
      ? null
      : {
          ...u3slots,
          // ⚠️ 02a v1.1.17 DN-40 (QA2 D2-29): the sub-line names the rows this person can use now (else the first one's reason)
          slots: u3slots.slots.map((x) =>
            x.id === 'more' ? { ...x, off: more.length === 0, sub: { kind: 'more', rows: more.filter((r) => r.off === null).map((r) => r.id), off: more[0]?.off ?? null } } : x,
          ) as typeof u3slots.slots,
        };

  function tapSlot(slot: Slot): void {
    switch (slot.id) {
      case 'add':
        setOpen(null);
        if (slot.action !== null) tap(slot.action);
        return;
      case 'serve':
        if (slot.off) return;
        // ⚠️ 02a v1.1.33 DN-101 (QA25T-8): "{n} at the Pass" shows the box's Ready at the Pass rows (their own Served)
        if (slot.sub.kind === 'serve_pass') {
          document.querySelector('[data-at-pass]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
          return;
        }
        setOpen((v) => (v === 'serve' ? null : 'serve'));
        return;
      case 'bill':
        if (slot.action === null) return;
        // a greyed Bill (no orders / needs the hub) says why; an asked one opens the part (it sends nothing more)
        if (slot.off && slot.action.off !== null) {
          toast(slot.action.off);
          return;
        }
        setOpen((v) => (v === 'bill' ? null : 'bill'));
        return;
      case 'more':
        // ⚠️ 02a v1.1.16 DN-23: More opens its own sheet in place of the table sheet
        setOpen(null);
        if (!slot.off) setMoreSheet(true);
        return;
      case 'clean':
        // ⚠️ 02a v1.1.18 DN-48: Mark clean (no clean-table grant → greyed, nothing to say)
        setOpen(null);
        if (slot.action !== null) tap(slot.action);
        return;
    }
  }

  /** ⚠️ 02a v1.1.16 DN-23: a More row — greyed says why; else the More sheet closes and the row's sheet / dialog opens */
  function tapMore(row: MoreRow): void {
    if (row.off !== null) {
      toasts.show({ text: offText(row.off), tone: 'warn' });
      return;
    }
    setMoreSheet(false);
    switch (row.id) {
      case 'move':
      case 'join':
      case 'split':
        if (ref !== null) setDialog({ kind: row.id, seating: ref });
        return;
      case 'give':
        if (ref !== null) setDialog({ kind: 'give', mode: row.give === 'force' ? 'force' : 'hand', preset: null, seating: ref });
        return;
      case 'call':
        if (ref !== null) setDialog({ kind: 'call', seating: ref });
        return;
      case 'phones':
        setPhonesSheet(true);
        return;
      case 'guests_left':
        if (ref !== null) setDialog({ kind: 'clean', seating: ref, lockedBy: model.lockedBy?.name ?? null, unserved: online && tile !== null && paidState(tile)?.kind === 'coming' });
        return;
      case 'cancel':
        setCancelRounds(rounds);
        return;
      case 'release_mine':
        void releaseMine();
        return;
      case 'release_other':
        openRelease(model.lockedBy?.name ?? '', ref);
        return;
    }
  }

  const moreList = (list: readonly SheetAction[]) =>
    list.length > 0 && (
      <div className="needs" role="group" aria-label={t('sheet.act.more')}>
        {list.map((a) => {
          const s = sub(a);
          const off = a.off !== null;
          return (
            <button
              key={a.id}
              type="button"
              className={`ny c-brand${off ? ' off' : ''}`}
              aria-disabled={off ? 'true' : undefined}
              onClick={() => {
                // a run action closes the U3 More part (as the v1.1.14 list closed); a greyed one only says why
                if (!off) setOpen(null);
                tap(a);
              }}
            >
              <span className="ny__c">
                <Ico name={ICON[a.id] ?? 'chev'} />
              </span>
              <span>
                <span className="ny__t">{label(a)}</span>
                {s !== null && <span className="ny__s">{s}</span>}
              </span>
            </button>
          );
        })}
      </div>
    );

  /* ⚠️ 02b v1.0.41 QA7-15 (R7-15): "Hub offline" stands under the buttons in a slot that keeps its height whether it
     shows or not — it comes and goes with the network and nothing moves (QA's tap on Add items hit Call waiter when it
     went away) */
  const offSlot = (
    <div className="tv__offslot" data-offslot="">
      {model.offline && !u3 && (
        <div className="msg c-warn" role="alert">
          <Ico name="wifioff" />
          <span>{t('sheet.offline')}</span>
        </div>
      )}
    </div>
  );

  // ⚠️ 02a v1.1.16 DN-24 / DN-25 (#127, #128; frames MovePick, JoinPick): the pickers in place of the table sheet
  if (dialog?.kind === 'move') {
    return (
      <MovePick
        code={code}
        seating={dialog.seating}
        guests={tile.party_size}
        body={body}
        onClose={() => setDialog(null)}
        onMoved={(to) => {
          toasts.show({ text: fill(t('tables.toast.moved'), { table: to.name }), tone: 'ok' });
          done();
        }}
        onFailed={refused}
      />
    );
  }
  // ⚠️ 02a v1.1.16 DN-26 (#129, frame GiveTable): Give the table to… in place of the table sheet
  if (dialog?.kind === 'give') {
    const give = dialog;
    return (
      <GiveTable
        code={code}
        seating={give.seating}
        mode={give.mode}
        holderName={holderName}
        preset={give.preset}
        onClose={() => setDialog(null)}
        onSent={(to) => {
          // IR-4 (Q-14): the device remembers the request for the waiting card (memory only)
          pendingHandovers.remember({ alert_id: to.alert_id, table_id: give.seating.table_id, seating_id: give.seating.seating_id, receiver_name: to.name });
          toasts.show({ text: fill(t('tables.toast.sent_to'), { name: to.name }), tone: 'ok' });
          done();
        }}
        onMoved={done}
        onFailed={refused}
      />
    );
  }
  if (dialog?.kind === 'join') {
    return <JoinPick code={code} seating={dialog.seating} body={body} onClose={() => setDialog(null)} onJoined={done} onFailed={refused} onRefresh={() => void refresh()} />;
  }

  // ⚠️ 02a v1.1.16 DN-23 (#124 – #126, frame SheetMore): More's own sheet in place of the table sheet; close → the sheet
  if (u3 && moreSheet && ref !== null) {
    return <MoreSheet code={code} line={seatingLine(tile, now)} rows={more} lockedBy={model.lockedBy?.name ?? null} onPick={tapMore} onClose={() => setMoreSheet(false)} />;
  }

  if (phonesSheet) return <PhonesSheet code={code} table_id={table_id} onClose={() => setPhonesSheet(false)} />;

  // ⚠️ 02a v1.1.15 DN-22 (#116, frame QuickAdd): Quick add in place of the sheet; Full menu = the Add slot's order screen
  if (u3 && quick && ref !== null && slots !== null) {
    const floor = body?.floors.find((f) => f.zones.some((z) => z.tables.some((x) => x.table_id === table_id))) ?? null;
    return (
      <QuickAdd
        code={code}
        floorName={floor?.name ?? null}
        guests={tile.party_size}
        billAsked={askedAt !== null}
        seating={ref}
        orders={orders}
        nextRound={tile.live_order_count + 1}
        onClose={() => setQuick(false)}
        onFullMenu={() => {
          setQuick(false);
          const add = slots.slots[0].action;
          if (add !== null) tap(add);
        }}
        onSent={() => {
          setQuick(false);
          void refresh();
        }}
      />
    );
  }

  // ⚠️ 02b v1.0.42 §8 DN-2 / 02a v1.1.14 DN-G2 (frame SeatParty): a FREE table a taker may order at opens the seat sheet
  // — the party size, then the order screen with nothing booked (no OpenTable on the tap: no ghost seating)
  if (tile.seating_id === null && primary !== null && primary.id === 'take_order' && primary.off === null) {
    // ⚠️ 02a v1.1.25 DN-78 (QA17-7): someone else's order screen is open here — asked first, Cancel the default
    const ordering = tile.ordering ?? null;
    if (ordering !== null && !ordering.mine && ordering.staff_id !== me?.staff_id && !seatAnyway)
      return <SeatAnyway code={code} name={ordering.name ?? ''} onClose={close} onSeat={() => setSeatAnyway(true)} />;
    return (
      <div className={scrim}>
        <section className="tv dn-sh" role="dialog" aria-modal="true" data-route-sheet="" aria-label={fill(t('dn.seat.title'), { c: code })}>
          <SeatSheet tile={tile} map={body} floor={routeFloor(hash) ?? null} onClose={close} onPhones={qr ? () => setPhonesSheet(true) : undefined} calls={<GuestCalls {...guestCalls} off={!online} />} />
        </section>
      </div>
    );
  }

  return (
    <>
      <div className={scrim}>
        <section
          // ⚠️ 02a v1.1.15 DN-22: the U3 sheet is a bottom sheet in portrait (frames SheetCooking … SheetBill P)
          className={u3 ? 'tv tv--u3' : 'tv'}
          role="dialog"
          aria-modal="true"
          // 01d v1.3.2 §3.13.2 rule 6 (owner Q-A (a)): a route-level screen, not a popup: a banner deep-links from it
          data-route-sheet=""
          aria-label={`${code} · ${title}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && dialog === null) close();
          }}
        >
          <div className="tv__h" {...(tile.seating_id === null ? {} : { 'data-seating': tile.seating_id })}>
            <div className="tv__hd">
              <span className={`tcode${code.includes('+') ? ' j' : ''}`} dir="ltr">
                {code}
              </span>
              <div className="tv__t">
                <h2>{title}</h2>
                <div className="tv__m">
                  {/* ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): the tile's face word — one state with the tile (tileFace, the one
                      function; "Paid · N coming" / "Paid" through DN-47's paidState inside it), + the Paid chip as the tile's */}
                  <span className={`st c-${FACE_TONE[face.kind] ?? (paid?.kind === 'coming' ? 'ordered' : word)}`} data-sheet-state={face.kind}>
                    {faceText(face)}
                  </span>
                  {face.paid === true && (
                    <span className="tk-chip tk-chip--ok" data-paid-mark="">
                      {t('dn.st.paid')}
                    </span>
                  )}
                  {/* ⚠️ 02a v1.1.20 DN-59 (QA14-20): a paid / refunded sheet never reads "Open N min" (the bill is closed) */}
                  {paid === null && minutes !== null && tile.opened_at !== null && (
                    <span className="i">
                      <Ico name="clock" />
                      <b className="num num--line">{fill(t('sheet.open_for'), { n: String(minutes) })}</b>
                      {' · '}
                      <span className="num num--line">{fill(t('sheet.since'), { time: timeText(tile.opened_at, clock.utcOffsetMs) })}</span>
                    </span>
                  )}
                  {(tile.party_size !== null || seats > 0) && (
                    <span className="i">
                      <Ico name="team" />
                      {tile.party_size !== null
                        ? fill(t('sheet.guests_seats'), { n: String(tile.party_size), m: String(seats) })
                        : fill(t('sheet.seats'), { m: String(seats) })}
                    </span>
                  )}
                  {tile.assignee !== null && tile.assignee.staff_id !== tile.holder?.staff_id && model.title.kind === 'theirs' && (
                    <span className="i">{fill(t('tables.zone.other'), { name: tile.assignee.name ?? '' })}</span>
                  )}
                  {model.lockedBy !== null && (
                    <span className="lk">
                      <Ico name="lock" />
                      {fill(t('sheet.ordering'), { name: model.lockedBy.name })}
                    </span>
                  )}
                </div>
              </div>
              {/* ⚠️ 02a v1.1.22 DN-73 (QA16-25): every offline sheet header says "as of" — a FREE tile too, never a bare "Free" */}
              {asOf !== null && (
                <span className="tk-chip tk-chip--danger dn-asof" data-as-of="">
                  {fill(t('dn.of.chip'), { t: asOf })}
                </span>
              )}
              <button type="button" className="btn btn--icon dlg__x" aria-label={t('common.close')} onClick={close}>
                <Ico name="x" />
              </button>
            </div>
            <GuestCalls {...guestCalls} off={!online} />
            {tile.seating_id !== null && <WaitingCard table_id={table_id} seating_id={tile.seating_id} table_code={code} />}
            {model.note !== null && (
              <div className="ro" role="status">
                <Ico name="info" />
                <span>{model.note === 'waiter' ? t('sheet.waiter_note') : fill(t('sheet.read_only_holder'), { name: tile.holder?.name ?? '' })}</span>
              </div>
            )}
            {primary !== null && !(u3 && (primary.id === 'take_order' || primary.id === 'add_items')) && (
              <div className="tv__main">
                <button
                  type="button"
                  className={`btn btn--primary btn--lg btn--block${primaryOff ? ' off' : ''}`}
                  aria-disabled={primaryOff ? 'true' : undefined}
                  onClick={() => tap(primary)}
                >
                  {label(primary)}
                  {primary.off !== null && primary.needsHub && model.offline && <Ico name="wifioff" />}
                </button>
              </div>
            )}
            {!u3 && model.acts.length > 0 && <div className={`tv__acts${model.acts.length === 3 ? ' tv__acts--3' : ''}`}>{model.acts.map(actButton)}</div>}
            {!u3 && moreOpen && moreList(model.more)}
            {!u3 && offSlot}
          </div>
          {lostAsk !== null && lostAsk.seating_id !== lostDone && !heldAsk && (
            <div className="tv__lost">
              <LostAsk ask={lostAsk} offset={clock.utcOffsetMs} onDone={() => setLostDone(lostAsk.seating_id)} />
            </div>
          )}
          {tile.seating_id !== null && tile.holder !== null && tile.primary_table_id !== null && (
            <div className="tv__b">
              {/* ⚠️ 02a v1.1.16 DN-29 (#133, frame SheetOffline): what waits on this tablet for this seating, what needs the hub */}
              {u3 && asOf !== null && (
                <div className="dn-lock dn-lock--danger" role="alert" data-offline-box="">
                  <div>
                    <b>{fill(t('dn.of.t'), { c: code, t: asOf })}</b>
                    <small>{fill(t('dn.of.s'), { c: code })}</small>
                  </div>
                </div>
              )}
              {u3 && model.lockedBy !== null && <LockCard name={model.lockedBy.name} />}
              {u3 && box !== null && <PromiseView box={box} pays={guestCalls.calls.find((c) => c.reason === 'bill')?.word ?? null} groups={groups} offset={clock.utcOffsetMs} onUndoAsk={() => void (shownSeating !== null && undoAsk(shownSeating))} />}
              {/* ⚠️ 02a v1.1.31 DN-96 (QA23-1 with QA16-2): the dishes still at the Pass, each with "Served (I took it)" */}
              {u3 && !groups.legacy && (
                <AtPassRow
                  group={groups.at_pass}
                  canServe={permissions.resolution('mark-served').grant !== 'denied'}
                  busy={served.busy}
                  onServe={(e) => void served.serve(code, { lines: e.lines, dishes: e.units }, () => void refresh(), fill(t('dn.prom.took_label'), { n: String(e.units), name: e.name, c: code }))}
                />
              )}
              {u3 && paidSent !== null && (
                <div className="tk-hint" role="status" data-paid-sent="">
                  {t(paidSent)}
                </div>
              )}
              {u3 && removedHeld > 0 && (
                <div className="tk-hint" role="status" data-held-removed="">
                  {fill(t(removedHeld === 1 ? 'dn.held.removed_one' : 'dn.held.removed'), { n: String(removedHeld) })}
                </div>
              )}
              {u3 && <ApprovalCard orders={orders} onChanged={() => void refresh()} />}
              <OrdersPart
                seating_id={tile.seating_id}
                table_ids={seatingTiles.map((x) => x.table_id)}
                primary_table_id={tile.primary_table_id}
                holder_staff_id={tile.holder.staff_id}
                mine={me !== null && tile.holder.staff_id === me.staff_id}
                onRounds={setRounds}
                onOrders={setOrders}
                u3={u3}
                serveOpen={u3 && open === 'serve'}
                onServeClose={() => setOpen((v) => (v === 'serve' ? null : v))}
              />
            </div>
          )}
          {u3 && ref !== null && slots !== null && (
            <div className="tv__f" data-sheet-foot="">
              {open !== 'bill' && open !== 'more' && <ServeBar code={code} ready={ready} busy={served.busy} onServe={() => void served.serve(code, ready, () => void refresh())} />}
              {open === 'bill' && <BillPart code={code} seating={ref} asked={askedAt !== null} canAsk={slots.slots[2].action !== null && slots.slots[2].action.off === null} />}
              <SlotsRow slots={slots.slots} open={open} onTap={tapSlot} onQuick={paid === null && slots.slots[0].action !== null && !slots.slots[0].off && ref !== null ? () => setQuick(true) : undefined} />
              {/* ⚠️ 02a v1.1.33 DN-101 (QA25T-11): no offline slot in the U3 foot — it never shows there (the U3 sheet
                  has its own offline box, DN-29) and its 60 px kept an empty band under the slots */}
            </div>
          )}
        </section>
      </div>
      {cancelRounds !== null && cancelRounds.length > 0 && (
        <CancelOrderSheet rounds={cancelRounds} mode="table" onClose={() => setCancelRounds(null)} onDone={() => setCancelRounds(null)} onChanged={() => {}} />
      )}
      {dialog?.kind === 'busy' && (
        <TableBusy
          code={code}
          name={dialog.name}
          canRelease={permissions.allowed('force-release-table-lock')}
          onClose={() => setDialog(null)}
          onRelease={() => openRelease(dialog.name, dialog.seating)}
        />
      )}
      {dialog?.kind === 'own' && <TableBusyOwn code={code} onClose={() => setDialog(null)} onOpenHere={() => void openHere()} />}
      {dialog?.kind === 'release' && (
        <ForceRelease
          code={code}
          name={dialog.name}
          seating={dialog.seating}
          onClose={() => setDialog(null)}
          onReleased={(released) => {
            setDialog(null);
            // §6.4 `released: false`: the lock was already gone; the re-read shows it
            if (released) toast('tables.toast.forced_released', 'ok');
            void refresh();
          }}
          onFailed={(error) => {
            setDialog(null);
            failed(error);
          }}
        />
      )}
      {dialog?.kind === 'split' && (
        <Split
          code={code}
          seating={dialog.seating}
          body={body}
          onClose={() => setDialog(null)}
          onSplit={({ to, moved }) => {
            toasts.show({
              text: moved === 0 ? fill(t('tables.toast.free'), { table: to.name }) : fill(t('tables.toast.orders_moved'), { n: String(moved), table: to.name }),
              tone: 'ok',
            });
            done();
          }}
          onFailed={refused}
        />
      )}
      {dialog?.kind === 'call' && <CallWaiter code={code} seating={dialog.seating} onClose={() => setDialog(null)} onFailed={refused} />}
      {dialog?.kind === 'clean' && (
        <Clean code={code} seating={dialog.seating} lockedBy={dialog.lockedBy} unserved={dialog.unserved} holderName={holderName} nameOf={nameOf} onClose={() => setDialog(null)} onCleaned={cleaned} onFailed={refused} />
      )}
      {dialog?.kind === 'owner' && (
        <MoveOtherOwner code={code} owner={dialog.owner} onClose={() => setDialog(null)} onHandOver={(staff_id) => setDialog({ kind: 'give', mode: 'hand', preset: staff_id, seating: dialog.seating })} />
      )}
      {dialog?.kind === 'takeover' && (
        <TakeOver code={code} name={dialog.name} busy={busy} onClose={() => setDialog(null)} onConfirm={() => void takeOver(dialog.seating)} />
      )}
    </>
  );
}
