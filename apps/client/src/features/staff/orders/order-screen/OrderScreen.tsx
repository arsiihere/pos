import { inAvailabilityWindows, localTimeOfDayMs, PICKUP_MIN_LEAD_MS, type Unit, UNCLAIMED_HOLDER } from '@pos/domain';
import { markBusy } from '../../../../app/new-version';
import { configForType, type BranchConfig, type ConfigItem } from '@pos/events';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { navigate } from '../../../../app/router';
import { language, t } from '../../../../i18n';
import { addingBanner } from './adding-banner';
import { tokenLabel } from '../../../../i18n/token-label';
import { errorKey, fill } from '../../../../i18n/en';
import { Ico, Ring } from '../../../alerts/ui';
import { timeText } from '../../../alerts/labels';
import { useShell, type Shell } from '../../shell/hooks';
import { freeOrderHref, orderHref, tableHref } from '../../shell/routes';
import { tableErrorKey } from '../../tables/errors';
import { floorHref } from '../../tables/map/filters';
import { keptIsOnHub, sendOpenTable, type KeptCheck, type OpenTableDeps, type OpenTableInflight } from '../send/open-table';
import { answerWithin, SEND_ANSWER_MS } from '../send/no-answer';
import { sendDeliveryDirect } from '../delivery/intake/send-direct';
import { LockBanner } from '../../tables/lock/LockBanner';
import { useTableLock } from '../../tables/lock/useTableLock';
import { useTableOrdering } from '../../tables/lock/useTableOrdering';
import { OfflineBar } from '../../tables/offline/OfflineBar';
import type { SeatingRef, TableMapBody } from '../../tables/contracts';
import { pageMapStore } from '../../tables/map/map-store';
import type { LiveBus } from '../../shell/live';
import { storedReadyOf, type Draft, type EtaDraft, type EtaPreviewBody, type OrderType, type OrdersCatchUp, type ServeMode, type SubmitOrderPayload, type SubmitResult, type ZoneStockBody } from '../contracts';
import { createAvailability, dealAvailability, itemAvailability, type ItemAvailability } from '../live/availability';
import { createStockMirror } from '../live/stock-mirror';
import { newUlid } from '../../../../app/ulid';
import {
  EMPTY_CART,
  MAX_LINE_QTY,
  MAX_NOTICE_MS,
  addLine,
  mergeInto,
  clampPieces,
  qtyOver,
  addTap,
  replaceLine,
  cartCount,
  cartTotal,
  deliveryDue,
  groupCart,
  kitchenUnits,
  zoneCovered,
  lineProblems,
  readyBy,
  removeLine,
  serveState,
  setUnits,
  splitAfterKarahi,
  markNotSent,
  toEtaDraft,
  toggleAfterKarahi,
  plainOf,
  unitsOf,
  withFreshKeys,
  type Cart as CartModel,
  type CartLine as CartLineModel,
  type DraftTarget,
} from './cart';
import { Cart, CartList, SendBar } from './Cart';
import { TypePrices, typePricesText } from './TypePrices';
import { cartSumOf, sayPricesChanged } from '../send/prices-changed';
import { hasKitchenLine } from './kitchen-line';
import { notSentWhy, type LineView } from './CartLine';
import { MenuPills, MenuRail, type RailCategory } from './MenuRail';
import { MenuTiles, TilePlaceholder, itemSub, offToast, variantsSub, type TakeawayTileActions, type TileModel } from './MenuTiles';
import { groupsOf } from '../sheets/preselect';
import { DealSheet } from '../sheets/DealSheet';
import { NoteSheet, ORDER_NOTE_MAX } from '../sheets/NoteSheet';
import { OptionsSheet } from '../sheets/OptionsSheet';
import { createPreview, type PreviewState } from './preview';
import { DayNotStarted, startDayMode } from './DayNotStarted';
import { createDayWatch, onDayStartedHere } from './day-open';
import { phoneBad } from './contact';
import { DeliveryPanel } from '../delivery/intake/DeliveryPanel';
import { PausedAreasFeed } from '../delivery/intake/PausedAreas';
import { useCashPermit, useDeliveryCard } from '../delivery/intake/use-intake';
import { shortDate } from '../delivery/shared/format';
import { chargeOf, DELIVERY_START, deliveryMissing, notPrintable, payFirstOf, tenderProblem, type CartDelivery } from '../delivery/shared/intake-model';
import { CustomerRow } from './CustomerRow';
import { PastOrders } from './PastOrders';
import { PickupRow } from './PickupRow';
import { pickupPassed, type PickupBounds } from './pickup';
import { LeaveGuard, useLeaveGuard } from './LeaveGuard';
import { OrderRefused } from './OrderRefused';
import { money } from '../money';
import { createDisplayPublisher, idleDisplay, paidDisplay, payDisplay, type DisplayMessage } from '../customer-display/channel';
import { NewOrderSheet, startOrder } from '../new-order/NewOrderSheet';
import { SendDialog, type SendView } from '../send/SendDialog';
import { onOpenSeating, withLines } from '../send/depends-refused';
import { announceCompIt, chainedHeldPayload, freezeSubmit, heldPayload, refusalText, sendHeldLines, sendOrder, sentToastText, timeUpdated, toCart, zoneEmpty } from '../send/send';
import { tokenBookOf } from '../takeaway/book';
import { setCurrentTakeawayDraft } from '../takeaway/current-draft';
import { heldForTable, heldOnDevice } from './held-list';
import { nameWithDay, QueueRail, type RailVariant } from '../takeaway/QueueRail';
import { billsOf, type QueueToken } from '../takeaway/queue-model';
import { queueOf } from '../queue/enqueue';
import { paidRefusals, refusedRounds, seatingOf } from '../queue/QueuedPaidNotice';
import { DraftStoreContext, useDrafts } from '../drafts/drafts-context';
export { DraftStoreContext, useDrafts };
import { createHandovers } from '../takeaway/handover';
import { allLiveReady, liveLines, TokenView } from '../takeaway/TokenView';
import { candidatesOf, checkHandover, gateOf, lineIds, type Gate } from '../unpaid/candidate';
import { unpaidRequestsOf } from '../unpaid/requests';
import { PayPanel, takeResumePay, type PayTarget } from '../takeaway/PayPanel';
import { CartCheckBill, SentTokenPrint } from '../takeaway/CheckBill';
import { followSlip, printPayLaterSlip, slipMissed, slipMissesOf } from '../takeaway/slips';
import { followKitchen } from '../../../print/follow';
import { servedPayload } from '../actions/MarkServedSheet';
import { orderErrorKey, showEnqueued } from '../view/LineActions';
import { groupParts, type GroupedLine } from '../view/parts';
import { servable } from '../view/stage';
import { takeawayContext, type ContextSlotValue } from '../../shell/context-slot';
import { keyEntries, keyMatches, MAX_KEY_QTY, parseKeyQuery, type KeyEntry } from './keyboard';
import { DELIVERY_RUSH_KEY, readRushOverride, rushOn, toggledOverride, writeRushOverride } from '../takeaway/rush';
import { deltaText } from './delta';
import { DrinksFirst, ServeChoice } from './ServeChoice';

// 02b §8 Ordering screen (02-S05 Order, OrderEmpty, OrderLoading, OrderKiosk, OrderPortrait, OrderUrdu; 02-S10 phone
// Menu / Cart tabs + sticky Send; 02-B03 draft back, B04 offline, B05 / B07 line problems), 02a §8 Order screen (the
// table lock). #/order/<type>/<id>: dine_in → id = seating_id; takeaway / parking → the new order's draft id.
// The screen keeps the cart (cart.ts) as a device draft per (device, person) (#35: it survives reload and comes back
// after sign-in), shows live times from eta-preview (preview.ts), stock / hours / slow chips from the device stock
// mirror (26a, Q-22), and mounts 02a's lock hook + banner for a dine-in seating (Send follows `canSend`).
// The sheets (options, deal, weight, notes: 26c) and Send / Hold / Held (26d) attach to `sheet` and `onSend`.

export interface OrderScreenProps {
  order_type: OrderType;
  id: string;
  /** 02b-TK C2-1 (CHANGES §1): the Takeaway tab (`#/takeaway`, TakeawayHome) — the screen stays after Hold with a
   *  fresh cart on a new current draft; its route is the tab's */
  home?: boolean;
  /** ⚠️ 02b v1.0.42 §8 DN-2 (02a v1.1.14 DN-G2): a FREE table's first order — `id` is the table_id; the first Send
   *  carries `open_table` (online only); nothing is booked before it */
  free?: { guests: number; guest_visit?: string };
  /** ⚠️ 02a v1.1.14 §8 (DN-7): the floor the screen came from — Back returns to it */
  floor?: string;
  /** ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5 / D2-25): a dine-in route's table (`?table=`) — the screen names it, and offers
   *  its current seating, even when the route's seating is gone */
  table?: string;
}

/** What a tile tap or Edit asks the sheets (26c) to open. */
export type SheetRequest =
  /** `qty`: ⚠️ 05 v1.0.72 QA14-1 — the keyboard's typed quantity ("4n"); the sheet starts at it */
  | { kind: 'item'; item_id: string; from_zone: boolean; qty?: number }
  /** `item_id`: 02b-TK A2 item 3 — the variant tapped on the tile, chosen in the sheet */
  | { kind: 'variants'; variant_group_id: string; item_id?: string }
  | { kind: 'deal'; deal_id: string; qty?: number }
  | { kind: 'edit'; key: string }
  | { kind: 'order_note' };

function useVersion(subscribe: (l: () => void) => () => void): number {
  const [v, setV] = useState(0);
  useEffect(() => subscribe(() => setV((x) => x + 1)), [subscribe]);
  return v;
}

/** 02a §6 table-map: `joined_table_names` holds every table of the seating, itself included ("F4 + F5"); one table → its name. */
function tableCode(tile: { name: string; joined_table_names: readonly string[] }): string {
  return tile.joined_table_names.length > 1 ? tile.joined_table_names.join(' + ') : tile.name;
}

/** A cart with nothing to keep: no lines, no takeaway / parking details, not a queue-log copy, not an addition. */
function blank(c: CartModel): boolean {
  // ⚠️ 12 v1.6 (QA R3-21): an addition's draft (the board drawer's Add items: `{ lines: [], adds_to }`) is kept — it was
  // read as blank, never restored and removed, so the screen opened a blank new delivery
  return c.lines.length === 0 && c.takeaway === undefined && c.parking === undefined && c.from_entry_id === undefined && c.order_note === undefined && c.adds_to === undefined;
}

/** A tile tap adds a line straight away only for a plain piece item; anything with a choice opens a sheet (26c). */
function needsSheet(item: ConfigItem, unit: Unit | null): boolean {
  return item.modifier_group_ids.length > 0 || item.requires_weighing || unit !== 'piece' || item.variant_group_id !== null;
}

/**
 * 02b-TK A2 item 3 (frame TileStates "half/full on tile"; 01c §3.4.6): a variant tapped on its tile is added at once
 * unless it needs a choice — a required group, a default option (the sheet shows the defaults), a weight or a
 * non-piece unit: then its sheet opens with that variant chosen.
 */
function variantNeedsSheet(config: BranchConfig, item: ConfigItem, unit: Unit | null): boolean {
  if (item.requires_weighing || unit !== 'piece') return true;
  return groupsOf(config, item).some((g) => g.min_choices > 0 || g.options.some((o) => o.is_default));
}

/** The sheet's item / deal is still on the menu (an edited line still in the cart and on the menu). */
function sheetTargetPresent(sheet: SheetRequest, config: BranchConfig, cart: CartModel): boolean {
  const item = (id: string | undefined) => id !== undefined && config.items.some((i) => i.item_id === id);
  const deal = (id: string | undefined) => id !== undefined && config.deals.some((d) => d.deal_id === id);
  switch (sheet.kind) {
    case 'item':
      return item(sheet.item_id);
    case 'variants':
      return config.items.some((i) => i.variant_group_id === sheet.variant_group_id);
    case 'deal':
      return deal(sheet.deal_id);
    case 'edit': {
      const line = cart.lines.find((l) => l.key === sheet.key);
      return line !== undefined && (line.deal_id !== undefined ? deal(line.deal_id) : item(line.item_id));
    }
    case 'order_note':
      return true;
  }
}

/** 02b-TK A2 item 2: a key typed here is text for that field (name, phone, a note…), never a shortcut or the search. */
function editable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'submit', 'reset'].includes(target.type);
}

/** The variant group tile: orderable when any variant is; else the first variant's state. */
/** L-CLIENT-6a item 9: the sent toast's Print again — `PrintTakeawaySlip { reason: 'reprint' }` (03c §3.11). */
async function reprintSlip(shell: Shell, order_id: string): Promise<void> {
  const answer = await shell.api.command<{ printed: boolean; skipped: string | null }>('PrintTakeawaySlip', { order_id, reason: 'reprint' });
  if (!answer.ok) return shell.toasts.show({ text: answer.error.kind === 'api' ? t(errorKey(answer.error.code)) : t('tables.toast.needs_hub'), tone: 'warn' });
  if (answer.data.printed) {
    slipMissesOf(shell).clear([order_id]);
    return shell.toasts.show({ text: t('takeaway.slip.printing'), tone: 'ok' });
  }
  shell.toasts.show({ text: t(answer.data.skipped === 'setting_off' ? 'takeaway.slip.off' : 'takeaway.slip.no_printer'), tone: 'warn' });
}

/** L-CLIENT-6a item 9: how long "Your unsent order is back" stays (a toast's 4 s and a little more to read it). */
const DRAFT_BACK_MS = 6_000;

function bestOf(states: ItemAvailability[]): ItemAvailability {
  return states.find((s) => s.orderable) ?? states[0]!;
}

function zoneCounts(part: unknown): ZoneStockBody[] {
  const zs = (part as Partial<OrdersCatchUp> | undefined)?.zone_stock;
  return Array.isArray(zs) ? zs : [];
}

/** the lock banners that only say the lock went (not a holder change or a force move) */
const RELEASED: ReadonlySet<string> = new Set(['released_by', 'released_ttl', 'other_device']);

export function OrderScreen({ order_type, id, home = false, free, floor, table }: OrderScreenProps) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const drafts = useDrafts();
  const lang = language();
  const ur = lang === 'ur';

  // ------------------------------------------------------------------------------------- live inputs
  const configVersion = useVersion(shell.config.subscribe);
  // 20 §4: the menu with this order type's prices; every tile, sheet and sum of this screen reads it
  const menuNow = shell.config.snapshot();
  const config: BranchConfig | null = menuNow === null ? null : configForType(menuNow, order_type);
  const mirror = useMemo(() => createStockMirror({ live: shell.live, snapshot: () => shellRef.current.config.snapshot(), hubNow: () => shellRef.current.clock.nowMs() }), [shell.live]);
  const availability = useMemo(
    () =>
      createAvailability({
        live: shell.live,
        config: shell.config,
        stock: mirror,
        clock: () => shellRef.current.clock,
        // 02b v1.0.19 §8 (STAB-4): the tiles' station wait follows the kitchen, not only the catch-up
        fetchStationsLive: () => shellRef.current.orders.stationsLive?.() ?? Promise.resolve({ ok: false, error: { kind: 'network' } } as const),
        // 02b-tk C3-3: the tile estimate reads this order type's home station and padding
        orderType: order_type,
      }),
    [shell.live, shell.config, mirror, order_type],
  );
  useEffect(() => () => {
    availability.dispose();
    mirror.dispose();
  }, [availability, mirror]);
  useVersion(availability.subscribe);
  const preview = useMemo(() => createPreview({ etaPreview: (d) => shellRef.current.orders.etaPreview(d), live: shell.live, online: () => shellRef.current.online }), [shell.live]);
  useEffect(() => () => preview.dispose(), [preview]);
  useVersion(preview.subscribe);
  const pv: PreviewState = preview.state();
  // 02b-TK C1-1: no business day open (catch-up `stock`, BusinessDay* frames), known before the first item
  const dayWatch = useMemo(() => createDayWatch(shell.live), [shell.live]);
  useEffect(() => () => dayWatch.dispose(), [dayWatch]);
  useVersion(dayWatch.subscribe);
  // a reply's times stand only while the hub is reachable: offline they read "—" at once (the reconnect refetches)
  // ⚠️ 02b v1.0.30 QK-4 (BUG-17): while only the pickup is refused, the cart keeps its last ready times (never "—")
  const lastOkBody = useRef<EtaPreviewBody | null>(null);
  if (pv.kind === 'ok') lastOkBody.current = pv.body;
  else if (pv.kind !== 'pickup_invalid') lastOkBody.current = null;
  const body = !shell.online ? null : pv.kind === 'ok' ? pv.body : pv.kind === 'pickup_invalid' ? lastOkBody.current : null;
  // ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §6.14 pickup_bounds, §8): the last range the hub sent (Time… keeps it
  // while a later preview is refused or pending)
  const pickupBounds = useRef<PickupBounds | null>(null);
  if (pv.kind === 'ok' && pv.body.pickup_bounds != null) pickupBounds.current = pv.body.pickup_bounds;
  const pickupProblem = pv.kind === 'pickup_invalid' && shell.online ? pv.problem : null;
  // 01c V20: the day-frozen sale unit (the mirror's BusinessDay), the config's until the mirror is seeded
  const unitOf = (item_id: string) => mirror.saleUnit(item_id);

  // zone counts (02b §8 Zone items, §3.10): catch-up `orders.zone_stock`, ZoneStock* frames, a zone-served ItemAdded
  // (−), and an ItemRemoved of a zone-served line (+, always; the line's zone and item from the catch-up or its ItemAdded)
  const [zones, setZones] = useState<ZoneStockBody[]>(() => zoneCounts(shell.live.part('orders')));
  const zoneLines = useRef(new Map<string, { zone_id: string; item_id: string; live: number }>());
  useEffect(() => {
    const seedLines = (part: unknown) => {
      zoneLines.current = new Map();
      for (const o of (part as Partial<OrdersCatchUp> | undefined)?.orders ?? [])
        for (const l of o.lines)
          if (l.served_from_zone_id !== null && l.item_id !== null && l.live_units > 0) zoneLines.current.set(l.order_item_id, { zone_id: l.served_from_zone_id, item_id: l.item_id, live: l.live_units });
    };
    seedLines(shell.live.part('orders'));
    return shell.live.subscribe((m) => {
      if (m.kind === 'catch_up') {
        setZones(zoneCounts(m.state['orders']));
        seedLines(m.state['orders']);
      }
      if (m.kind !== 'event') return;
      const p = m.event.payload as { zone_id?: string; item_id?: string; on_hand?: number; quantity?: number; units?: number; order_item_id?: string; served_from_zone_id?: string | null };
      const bump = (zone_id: string, item_id: string, f: (n: number) => number) =>
        setZones((zs) => zs.map((z) => (z.zone_id !== zone_id ? z : { ...z, items: z.items.map((i) => (i.item_id === item_id ? { ...i, on_hand: f(i.on_hand) } : i)) })));
      const type = m.event.event_type;
      if (type === 'ZoneStockSet' && p.zone_id !== undefined && p.item_id !== undefined && typeof p.on_hand === 'number') {
        const on_hand = p.on_hand;
        bump(p.zone_id, p.item_id, () => on_hand);
      }
      if (type === 'ZoneStockAdded' && p.zone_id !== undefined && p.item_id !== undefined && typeof p.quantity === 'number') {
        const q = p.quantity;
        bump(p.zone_id, p.item_id, (n) => n + q);
      }
      if (type === 'ItemAdded' && typeof p.served_from_zone_id === 'string' && p.item_id !== undefined && typeof p.quantity === 'number' && p.order_item_id !== undefined) {
        const q = p.quantity;
        zoneLines.current.set(p.order_item_id, { zone_id: p.served_from_zone_id, item_id: p.item_id, live: q });
        bump(p.served_from_zone_id, p.item_id, (n) => Math.max(0, n - q));
      }
      if (type === 'ItemRemoved' && p.order_item_id !== undefined) {
        const zl = zoneLines.current.get(p.order_item_id);
        if (zl === undefined) return;
        const n = Math.min(p.units ?? zl.live, zl.live);
        zl.live -= n;
        if (n > 0) bump(zl.zone_id, zl.item_id, (x) => x + n);
      }
    });
  }, [shell.live]);

  // ------------------------------------------------------------------------------------ the seating
  // ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1): `bill_order_id` = an order of the open bill on this screen (the bill the round is for)
  // ⚠️ 02a v1.1.14 §8 (DN-7): `floor_name` / `guests` for the bar's sub-line
  const [seat, setSeat] = useState<{ ref: SeatingRef; zone_id: string | null; round: number; name: string; paid?: boolean; bill_order_id?: string; floor_name?: string | null; guests?: number | null; seats?: number | null } | null>(null);
  // dine-in: the seating on the current map; not found (moved, closed) → "This table changed — refreshed", one more
  // read, then Send stays off with a message (Global constraints, TABLE_SEATING_CHANGED rule)
  const [seatMissing, setSeatMissing] = useState(false);
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5 / D2-25; hostile H-9): the route's table as the map has it now — its name, and its
  // open seating (another than the route's) the cart can go to; null = the route named no table, or it is not on the map
  const [changedAt, setChangedAt] = useState<{ table_id: string; name: string; open: string | null } | null>(null);
  // a Send refused with TABLE_SEATING_CHANGED reads the map once more (its toast is shown by Send)
  const [seatReload, setSeatReload] = useState(0);
  // ⚠️ 02b v1.0.42 §8 DN-2 (02a v1.1.14 DN-G2, DN-6): a FREE table's screen — the table on the map (still free, else
  // who seated it first), its floor and the guest count; the round is the 1st; no seating, no lock until the first Send
  const freeT = order_type === 'dine_in' && free !== undefined;
  /** 02q H-5: the cart is on its way to another seating */
  const opening = useRef(false);
  const [freeInfo, setFreeInfo] = useState<{ floor_name: string | null; taken: { who: string | null; holder: string | null; seating_id: string | null; guest: { name: string | null; items: number } | null } | null } | null>(null);
  // ⚠️ 02b v1.0.62 DN-B84 (QA25T-5 MAJOR): read again on every offline → online change, so Send turns on by itself when
  // the hub is back (and "taken" shows if someone seated it meanwhile); offline, the page's last map names the table
  const online = shell.online;
  useEffect(() => {
    if (!freeT) return;
    let live = true;
    void shellRef.current.tables.tableMap().then((map) => {
      if (!live) return;
      const known = map.ok ? map.data : (pageMapStore(shellRef.current.live)?.current() ?? lastMap(shellRef.current.live));
      if (known === null) return;
      for (const fl of known.floors)
        for (const zone of fl.zones)
          for (const tile of zone.tables) {
            if (tile.table_id !== id) continue;
            setSeat({ ref: { table_id: id, seating_id: '' }, zone_id: zone.zone_id, round: 1, name: tile.name, floor_name: fl.name, guests: free!.guests, seats: tile.seats });
            setFreeInfo({ floor_name: fl.name, taken:
                tile.seating_id === null
                  ? null
                  : { who: tile.holder?.name ?? null, holder: tile.holder?.staff_id ?? null, seating_id: tile.state === 'NEEDS_CLEANING' ? null : tile.seating_id, guest: tile.guest === undefined ? null : { name: tile.guest.name, items: tile.guest.items } },
            });
            return;
          }
      if (map.ok) setSeatMissing(true);
    });
    return () => {
      live = false;
    };
  }, [freeT, id, seatReload, online]);
  useEffect(() => {
    if (order_type !== 'dine_in' || freeT) return;
    let live = true;
    const find = async (): Promise<boolean> => {
      const [map, orders] = await Promise.all([shellRef.current.tables.tableMap(), shellRef.current.orders.seatingOrders(id)]);
      if (!live) return false;
      // ⚠️ 02b v1.0.51 DN-B58 (QA16-7 MAJOR): the hub cannot be reached — the map the page last had (the shared map store,
      // else the socket's catch-up) says where the seating is; a failed read is never "This table changed"
      const known = map.ok ? map.data : (pageMapStore(shellRef.current.live)?.current() ?? lastMap(shellRef.current.live));
      if (known === null) return !map.ok;
      const tiles = known.floors.flatMap((fl) => fl.zones.flatMap((zone) => zone.tables.map((tile) => ({ fl, zone, tile }))));
      const ofSeating = tiles.filter((x) => x.tile.seating_id === id);
      // ⚠️ 02b v1.0.45 DN-B42 (hostile H-9): the seating's primary tile; else the route's table; else any of its tables —
      // a split can take the seating's primary table away (its primary_table_id then names a table no longer in it), and
      // that seating is still open: never "table changed" for it
      const found =
        ofSeating.find((x) => x.tile.primary_table_id === null || x.tile.primary_table_id === x.tile.table_id) ?? ofSeating.find((x) => x.tile.table_id === table) ?? ofSeating[0];
      if (found !== undefined) {
        const { fl, zone, tile } = found;
        // ⚠️ 02a v1.1.24 DN-75 (QA17-11 MINOR): a joined seating's seats are every joined table's (as the sheet's)
        const seatsOf = (all: Array<{ seats: number | null }>) => (all.every((x) => x.seats === null) ? null : all.reduce((n, x) => n + (x.seats ?? 0), 0));
        // ⚠️ 02b v1.0.38 S6b: the table's bill was paid (every live order billed) — a restored round is never added to it
        const live = orders.ok ? orders.data.orders.filter((o) => !o.cancelled) : [];
        const open = live.find((o) => !o.billed);
        setSeat({ ref: { table_id: tile.table_id, seating_id: id }, zone_id: zone.zone_id, round: (orders.ok ? orders.data.orders.length : tile.live_order_count) + 1, name: tableCode(tile), floor_name: fl.name, guests: tile.party_size, seats: seatsOf(ofSeating.map((x) => x.tile)), paid: live.length > 0 && live.every((o) => o.billed), ...(open === undefined ? {} : { bill_order_id: open.order_id }) });
        return true;
      }
      // ⚠️ 02b v1.0.51 DN-B58: offline, a seating not on the last known map is not known to have changed
      if (!map.ok) return true;
      // ⚠️ 02b v1.0.45 DN-B42: the route's table now — named in the message; its open seating offered ("Open T1's order")
      const at = table === undefined ? undefined : tiles.find((x) => x.tile.table_id === table)?.tile;
      setChangedAt(at === undefined ? null : { table_id: at.table_id, name: tableCode(at), open: at.seating_id !== null && at.seating_id !== id && at.state !== 'NEEDS_CLEANING' ? at.seating_id : null });
      return false;
    };
    void (async () => {
      if (seatReload > 0) {
        setSeat(null);
        if (!(await find()) && live) setSeatMissing(true);
        return;
      }
      if (await find()) return;
      if (!live) return;
      shellRef.current.toasts.show({ text: t('tables.changed'), tone: 'info' });
      if (!(await find()) && live) setSeatMissing(true);
    })();
    return () => {
      live = false;
    };
  }, [order_type, id, seatReload, freeT, table]);
  // ⚠️ 02b v1.0.48 DN-B54 (QA14-26): the seating a free table's first Send opened (its OpenTable took the lock for this
  // device) — the lock hook holds it from then on and releases it when the screen closes, so "<name> ordering" goes
  const [freeSeated, setFreeSeated] = useState<{ table_id: string; seating_id: string } | null>(null);
  const lock = useTableLock(order_type === 'dine_in' ? (freeT ? freeSeated : (seat?.ref ?? null)) : null);
  // ⚠️ 02a v1.1.25 DN-78 (QA17-7): "<name> ordering" on the free table until this screen closes or its first Send seats it
  useTableOrdering(freeT && freeSeated === null && freeInfo?.taken == null ? id : null);
  const target: DraftTarget | null =
    order_type !== 'dine_in'
      ? { order_type }
      : seat === null
        ? null
        : freeT
          ? { order_type, open_table: { table_id: id, party_size: free!.guests, ...(free!.guest_visit === undefined ? {} : { guest_visit: free!.guest_visit }) } }
          : { order_type, table_id: seat.ref.table_id, seating_id: id };

  // ----------------------------------------------------------------------------------------- the cart
  const [cart, setCart] = useState<CartModel>(EMPTY_CART);
  const cartRef = useRef(cart);
  cartRef.current = cart;
  // ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22): a cart with lines is no safe moment for the new-version reload
  const cartBusy = cart.lines.length > 0;
  useEffect(() => {
    markBusy('order-cart', cartBusy);
    return () => markBusy('order-cart', false);
  }, [cartBusy]);
  const [restored, setRestored] = useState(false);
  const [back, setBack] = useState<number | null>(null);
  // ⚠️ 02b v1.0.38 S6b: a draft restored on this device (an old held round) — checked against the table's paid bill
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [paidNoticeOff, setPaidNoticeOff] = useState(false);
  // ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1): the hub refused this round — the bill it was for was paid meanwhile
  const [paidRefused, setPaidRefused] = useState(false);
  // ⚠️ 02b v1.0.40 S6b-6 (R6-2): a round of THIS seating queued offline and refused on sync comes back here — its lines
  // into the cart with the same notice (the shell's notice stays out of this screen); never dropped silently
  const adopted = useRef<string | null>(null);
  useEffect(() => {
    const q = queueOf(shell.enqueue);
    if (q === null || order_type !== 'dine_in') return;
    const check = () => {
      const e = paidRefusals(q.log()).find((x) => seatingOf(x) === id);
      if (e === undefined || adopted.current === e.entry_id) return;
      const back = toCart({ copy_of: e.payload }, newUlid);
      if (back === null || back.lines.length === 0) return;
      adopted.current = e.entry_id;
      setCart((c) => ({ ...c, lines: [...back.lines, ...c.lines] }));
      setPaidRefused(true);
    };
    check();
    return q.subscribe(check);
  }, [id, order_type]); // the shell's queue is one per page
  // ⚠️ 02b v1.0.44 DN-B34: a naan round of THIS seating that left the queue unsent (its karahi round was not sent) comes
  // back into this cart, "not sent · the karahi round was not sent" (the cart's save keeps it in the device draft)
  useEffect(() => {
    if (order_type !== 'dine_in' || freeT) return;
    return onOpenSeating(id, (lines) => setCart((c) => ({ ...c, lines: withLines(c.lines, lines) })));
  }, [id, order_type, freeT]);
  // L-CLIENT-6a item 9: "Your unsent order is back" goes by itself, as a toast does (OK still closes it at once)
  useEffect(() => {
    if (back === null) return;
    const timer = setTimeout(() => setBack(null), DRAFT_BACK_MS);
    return () => clearTimeout(timer);
  }, [back]);
  // one draft per (device, person, order): a dine-in seating's own, or the new order's draft id (the route's)
  const draftId = useRef<string>(id);
  const staffId = shell.me?.staff_id ?? null;
  const deviceId = shell.device.id;
  // this screen's route: the Takeaway tab's, or #/order/<type>/<id>
  // ⚠️ 02a v1.1.14 §8 (DN-6, DN-7): a dine-in route keeps its free-table query and the floor it came from
  // ⚠️ 02b v1.0.45 DN-B42: a seating no longer on the map keeps its table (the route's), so the held draft is named
  const seatTable = seat?.ref.table_id ?? changedAt?.table_id ?? (order_type === 'dine_in' && !freeT ? (table ?? null) : null);
  const seatName = seat?.name ?? changedAt?.name ?? null;
  // ⚠️ 02a v1.1.14 §8 (DN-7): dine-in Back goes to the floor it came from (`?floor=` kept), never the table sheet
  // ⚠️ 12 v1.4 §8: a delivery goes back to the Delivery screen (05a S-1 route)
  const backTo = order_type === 'dine_in' ? floorHref(floor ?? null) : order_type === 'takeaway' ? '/takeaway' : order_type === 'delivery' ? '/delivery' : '/orders';
  const here = home ? '/takeaway' : freeT ? freeOrderHref(id, free!.guests, floor, free!.guest_visit) : orderHref(order_type, id, floor, order_type === 'dine_in' ? table : undefined);
  // ⚠️ 02b v1.0.42 §3.12 DN-2 ([H-1]): the free table's first Send in flight (stored with the draft before it is sent)
  const [inflight, setInflight] = useState<OpenTableInflight | null>(null);
  // ⚠️ 02a v1.1.14 §8 (DN-10): the OrderRefused dialog closed for this lock change
  const [refusedOff, setRefusedOff] = useState<object | null>(null);
  const inflightRef = useRef(inflight);
  /** ⚠️ 12 v1.6 (QA) R3-10: a delivery Send the hub did not answer — resent with the same ids while the cart is unchanged */
  const deliveryInflight = useRef<{ cart: CartModel; command_id: string; payload: SubmitOrderPayload } | null>(null);
  // ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21): the must-pay-first delivery on the pay panel — its cart (back as a
  // draft if the cashier cancels it), the sent payload (its lines) and the cancel's command id (a lost reply resends it)
  const payFirstSent = useRef<{ cart: CartModel; payload: SubmitOrderPayload; ident: string; command_id: string } | null>(null);
  inflightRef.current = inflight;
  /** ⚠️ 02b v1.0.47 DN-B51 (QA13-2): in-flight ids restored from the draft (a reload while unsure) — re-checked once */
  const keptInflight = useRef(false);
  const sendFreeRef = useRef<(() => Promise<void>) | null>(null);
  /** ⚠️ 02b v1.0.48 DN-B53 (QA14-7): the restored in-flight send's read-only check (is it on the hub already?) */
  const keptOnHubRef = useRef<((kept: OpenTableInflight) => Promise<KeptCheck>) | null>(null);
  /** ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR): a restored in-flight send waits for a tap — "1 order not sent · Send / Discard" */
  const [unsentBack, setUnsentBack] = useState(false);
  /** hostile H-4: what the read said — Discard only once the hub answered "not there" */
  const [keptCheck, setKeptCheck] = useState<KeptCheck | 'checking'>('checking');
  /** ⚠️ 02b v1.0.47 DN-B51: the queued entry this screen's Send left, for the dialog's Send again (a hook: above the
   * screen's loading return) */
  const queuedSend = useRef<{ entry_id: string; cart: CartModel } | null>(null);
  /** #35: the cart takes no change while it is sent — or while a free table's first Send waits for the hub ([H-1]) */
  /** ⚠️ 05a v1.0.12 OT-1: the profile's only screen is Dine in — no takeaway or parking anywhere */
  const dineOnlyDevice = shell.screens !== undefined && shell.screens.length === 1 && shell.screens[0] === 'dine_in';
  const cartFrozen = () => sending.current || inflightRef.current !== null;
  const total = config === null ? null : cartTotal(config, cart, unitOf);
  const totalRef = useRef(total);
  totalRef.current = total;
  /** 20 P-11: kept with the draft, so a cart opened again knows what it said */
  const draftSum = (): Pick<Draft, 'food_minor'> => (totalRef.current === null ? {} : { food_minor: totalRef.current });
  /** 20 P-11: the same lines at another sum → the prices changed under this cart: said once */
  const saidSum = useRef<{ lines: CartModel['lines']; total: number } | null>(null);
  useEffect(() => {
    if (total === null) return;
    const was = saidSum.current;
    saidSum.current = { lines: cart.lines, total };
    if (was !== null && was.lines === cart.lines && was.total !== total && !sending.current) shellRef.current.toasts.show({ text: t('cart.prices_changed'), tone: 'warn' });
  }, [cart.lines, total]);
  /** the draft's place: a seating's own, a free table's (no seating), or none */
  const draftKeys = (): Pick<Draft, 'seating_id' | 'table_id' | 'table_name' | 'free_table' | 'party_size'> =>
    order_type !== 'dine_in'
      ? {}
      : freeT
        ? { table_id: id, free_table: true, party_size: free!.guests, ...(seatName === null ? {} : { table_name: seatName }) }
        : // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): the draft keeps its table and the table's name (the Held list names it)
          { seating_id: id, ...(seatTable === null ? {} : { table_id: seatTable }), ...(seatName === null ? {} : { table_name: seatName }) };
  // 02b-TK C2-1: the Takeaway tab's next customer starts on a new current draft (current-draft.ts)
  const nextDraft = () => {
    draftId.current = newUlid();
    setCurrentTakeawayDraft(deviceId, staffId, draftId.current);
  };
  // #35: the stored draft is read once per (person, order): the effect's deps are strings, so a re-render with a new
  // `me` object (the shell builds one on every render) reads nothing; a StrictMode remount reads again, which is
  // harmless. It never lands over lines typed meanwhile, and a store that cannot be read still saves.
  /** Hold / Send: the screen is leaving with its draft written; no save may undo that */
  const leaving = useRef(false);
  /** ⚠️ 02a v1.1.16 DN-26: the table went to someone else — this cart is kept as a held device draft */
  const lostTable = useRef(false);
  useEffect(() => {
    if (staffId === null) return;
    setRestored(false);
    let live = true;
    const done = (d: Draft | undefined, heldHere = false) => {
      if (!live) return;
      // 02b-TK C1-5: this route's draft was held (auto-hold at sign out / idle lock): it stays in Held, and the
      // screen starts the next order on a new draft id (its own route), so an empty cart never removes the held one
      if (d === undefined && heldHere && order_type !== 'dine_in') {
        if (home) nextDraft();
        else {
          draftId.current = newUlid();
          navigate(orderHref(order_type, draftId.current));
        }
        setRestored(true);
        return;
      }
      draftId.current = d?.draft_id ?? (order_type === 'dine_in' ? newUlid() : id);
      if (d?.inflight !== undefined) {
        setInflight(d.inflight);
        keptInflight.current = true; // ⚠️ 02b v1.0.48 DN-B53: read once the screen is ready; sent only by a tap
        setKeptCheck('checking');
        setUnsentBack(true);
      }
      // IR-7 / IR-8: a queue-log copy ({ copy_of, from_entry_id }) becomes a cart with fresh ids
      const stored = d === undefined ? null : toCart(d.cart, newUlid);
      const isCopy = d !== undefined && !Array.isArray((d.cart as { lines?: unknown } | null)?.lines);
      // typed before the read answered: keep it (it is saved next), no banner
      if (stored !== null && !blank(stored) && cartRef.current.lines.length === 0) {
        if (d?.food_minor !== undefined) saidSum.current = { lines: stored.lines, total: d.food_minor };
        setCart({ ...stored, ...cartRef.current, lines: stored.lines });
        // E-7 / Q-7 "Send it as a new item": the item comes with its options sheet open (nothing ticked for it)
        const pickLine = stored.lines.find((l) => l.pick_options === true);
        if (pickLine !== undefined) setSheet({ kind: 'edit', key: pickLine.key });
        else if (stored.lines.length > 0 && !isCopy) setBack(d!.updated_at);
        if (stored.lines.length > 0) setRestoredDraft(true);
      }
      setRestored(true);
    };
    drafts
      .list(deviceId, staffId)
      .then((list) =>
        done(
          list.find(
            (x) =>
              !x.held &&
              (order_type !== 'dine_in'
                ? x.draft_id === id
                : x.order_type === 'dine_in' && (freeT ? x.free_table === true && x.table_id === id : x.free_table !== true && x.seating_id === id)),
          ),
          list.some((x) => x.held && x.draft_id === id),
        ),
      )
      .catch(() => done(undefined));
    return () => {
      live = false;
    };
  }, [drafts, deviceId, staffId, id, order_type, home, freeT]);
  // 02b-TK C1-5 (02b §8 Held, Device idle lock; shell.me.signout_sub "Unsent orders are held first"): sign out, Switch
  // user and the idle lock take the person away from this screen without asking — their unsent takeaway is held. They
  // leave the route as it is; a navigation (the guard's choices, a deep link that returns, 01d #105) does not hold.
  const restoredRef = useRef(restored);
  restoredRef.current = restored;
  // ⚠️ 02b v1.0.62 DN-B83 (QA25T-2 MAJOR): dine-in too (was takeaway only) — the held cart keeps its table (free table
  // or seating), so the floor's "{n} held", Held and Open orders show it. Parking keeps its own flow. The route and the
  // table keys are read when the screen goes (refs): a table read landing mid-screen re-runs nothing
  const hereRef = useRef(here);
  hereRef.current = here;
  const draftKeysRef = useRef(draftKeys);
  draftKeysRef.current = draftKeys;
  useEffect(() => {
    if (staffId === null || order_type === 'parking') return;
    const sid = staffId;
    // ⚠️ owner ruling R-3 (QA R3-11): a language switch remounts the shell (StaffApp's key={lang}) on this same route —
    // that is no leaving: hold nothing, the draft (saved below as not held) opens again in the new language
    const langAtMount = language();
    return () => {
      if (language() !== langAtMount) return;
      if (leaving.current || sending.current || !restoredRef.current || cartRef.current.lines.length === 0) return;
      if (window.location.hash.replace(/^#/, '') !== hereRef.current) return;
      if (inflightRef.current !== null) return; // DN-B53: a first Send in flight keeps its own flow
      void drafts
        .put({ draft_id: draftId.current, device_id: deviceId, staff_id: sid, order_type, ...draftKeysRef.current(), cart: cartRef.current, ...draftSum(), updated_at: Math.floor(shellRef.current.clock.nowMs()), held: true })
        .catch(() => undefined);
    };
  }, [staffId, drafts, deviceId, order_type, id]);
  useEffect(() => {
    if (!restored || staffId === null || leaving.current) return;
    const saved = blank(cart) && inflight === null ? drafts.remove(draftId.current) : drafts.put({
      draft_id: draftId.current,
      device_id: deviceId,
      staff_id: staffId,
      order_type,
      ...draftKeys(),
      cart,
      ...draftSum(),
      updated_at: Math.floor(shellRef.current.clock.nowMs()),
      // ⚠️ 02a v1.1.16 DN-26: once the table went to someone else the cart stays a held device draft
      held: lostTable.current,
      ...(inflight === null ? {} : { inflight }),
    });
    // a failed write keeps the cart on screen; the next change writes again
    saved.catch(() => undefined);
  }, [cart, total, restored, drafts, staffId, id, order_type, seatTable, seatName, deviceId, inflight]);
  // ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR, lead ruling 2026-12-08; was 02b v1.0.47 DN-B51: re-sent by its ids at once): a
  // free table's first Send kept across a reload (the cart with its command id) is never sent without a tap. Once the
  // screen can reach the hub it is READ (no command): already on the table's seating → its stored answer by the same id
  // (D32, nothing new reaches the kitchen) and Sent; otherwise "1 order not sent · Send / Discard" stays up.
  const canAutoCheck = freeT && restored && inflight !== null && shell.online && seat !== null;
  // hostile H-4: "Checking…" until the read answers; no answer → "Not sure it was sent" (Check again / Send), never "not sent"
  const checkKept = async (): Promise<KeptCheck | null> => {
    const kept = inflightRef.current;
    if (kept === null || keptOnHubRef.current === null) return null;
    setKeptCheck('checking');
    const said = await keptOnHubRef.current(kept);
    if (inflightRef.current?.command_id !== kept.command_id) return null;
    setKeptCheck(said);
    if (said === 'on_hub') void sendFreeRef.current?.();
    return said;
  };
  const checkKeptRef = useRef(checkKept);
  checkKeptRef.current = checkKept;
  useEffect(() => {
    if (!canAutoCheck || !keptInflight.current) return;
    keptInflight.current = false;
    void checkKeptRef.current();
  }, [canAutoCheck]);
  // ⚠️ 02a v1.1.16 §8 (DN-26, #130; review H-15, H-18): the table went to someone else (a TableHolderChanged frame, or a
  // catch_up after a gap — the lock hook folds both into this banner) while this cart has lines → the cart is a held
  // device draft for that seating at once, before any tap; OrderRefused then only chooses what next. Listed on this
  // tablet (Held), never a hub round
  const lostTo = order_type === 'dine_in' && lock.banner?.kind === 'holder_changed' ? lock.banner : null;
  useEffect(() => {
    if (lostTo === null || staffId === null || !restored || leaving.current || cartRef.current.lines.length === 0) return;
    lostTable.current = true;
    void drafts
      .put({
        draft_id: draftId.current,
        device_id: deviceId,
        staff_id: staffId,
        order_type,
        ...draftKeys(),
        cart: cartRef.current,
        ...draftSum(),
        updated_at: Math.floor(shellRef.current.clock.nowMs()),
        held: true,
        ...(inflightRef.current === null ? {} : { inflight: inflightRef.current }),
      })
      .catch(() => undefined);
  }, [lostTo, restored]); // once per holder change; the cart is read through its ref

  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5): "Table changed" — the cart is kept as a held device draft named with its table at
  // once ("Your cart is kept in Held"); the screen stays, with Back to the floor (and the table's current order)
  const dineMissing = order_type === 'dine_in' && !freeT && seatMissing;
  useEffect(() => {
    if (!dineMissing || staffId === null || !restored || leaving.current || cartRef.current.lines.length === 0) return;
    lostTable.current = true;
    void drafts
      .put({
        draft_id: draftId.current,
        device_id: deviceId,
        staff_id: staffId,
        order_type,
        ...draftKeys(),
        cart: cartRef.current,
        ...draftSum(),
        updated_at: Math.floor(shellRef.current.clock.nowMs()),
        held: true,
      })
      .catch(() => undefined);
  }, [dineMissing, restored, changedAt]); // once per state; the cart is read through its ref

  // the draft as JSON: a new preview only when what it sends changed (target is rebuilt each render)
  // ⚠️ 02b v1.0.42 DN-G7 (§8): the "Food together" promise covers the round only — never the After-karahi lines
  const roundNow = splitAfterKarahi(cart).now;
  const draftJson = target === null || roundNow.lines.length === 0 ? null : JSON.stringify(toEtaDraft(roundNow, target));
  useEffect(() => {
    preview.set(draftJson === null ? null : (JSON.parse(draftJson) as EtaDraft));
  }, [preview, draftJson]);

  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  // a menu change (BranchConfigApplied) that removed the open sheet's item or deal closes it: "pick again"
  useEffect(() => {
    const c = shellRef.current.config.snapshot();
    if (sheet === null || c === null || sheetTargetPresent(sheet, c, cartRef.current)) return;
    setSheet(null);
    shellRef.current.toasts.show({ text: t('sheet.changed'), tone: 'warn' });
  }, [sheet, configVersion]);
  const [send, setSend] = useState<SendView | null>(null);
  const [newOrder, setNewOrder] = useState<'takeaway' | 'parking' | null>(null);
  // #36 day not started: Send answered BUSINESS_DAY_NOT_OPEN; the next BusinessDayOpened lets Send try again
  const [dayClosed, setDayClosed] = useState(false);
  // a BusinessDayOpened frame, or a catch-up after a reconnect (a frame may have been missed), lets Send try again
  useEffect(() => shell.live.subscribe((m) => ((m.kind === 'event' && m.event.event_type === 'BusinessDayOpened') || m.kind === 'catch_up' ? setDayClosed(false) : undefined)), [shell.live]);
  // ⚠️ 02b v1.0.41 QA7-9 (R7-9): and Start day answered yes on this page — live, no reload
  useEffect(() => onDayStartedHere(() => setDayClosed(false)), []);
  // 02b-TK C1-1 (02b §6.14, §8; audit #1): Send refused, eta-preview answered BUSINESS_DAY_NOT_OPEN, or the socket
  // says no day is open: the cart shows "Times show after Start day" and the day block instead of Send
  const dayNotOpen = dayClosed || pv.kind === 'day_not_open' || dayWatch.state() === 'closed';
  /** #35: one Send at a time — a ref, so two taps inside one render cannot both enqueue */
  const sending = useRef(false);
  // 02b-TK C1-5 (frame LeaveGuard): leaving the takeaway screen with an unsent cart asks first
  // ⚠️ 02a v1.1.14 §8 (DN-9): and the dine-in screen with unsent lines ("Keep it for G5")
  const guard = useLeaveGuard(here, () => order_type !== 'parking' && cartRef.current.lines.length > 0 && !sending.current && !leaving.current);
  const [openKey, setOpenKey] = useState<string | null>(null);
  // ⚠️ 02b v1.0.34 QR4-2 (owner 2026-11-29 QA-R4, BUG-2): the line a clamp at 99 just hit says "Max 99" for 3 s
  const [maxKey, setMaxKey] = useState<string | null>(null);
  const maxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteMax = (key: string | undefined) => {
    if (key === undefined) return;
    if (maxTimer.current !== null) clearTimeout(maxTimer.current);
    setMaxKey(key);
    maxTimer.current = setTimeout(() => {
      maxTimer.current = null;
      setMaxKey(null);
    }, MAX_NOTICE_MS);
  };
  useEffect(() => () => void (maxTimer.current !== null && clearTimeout(maxTimer.current)), []);
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // 02b-TK A2 item 2 (frame KeyboardMode): the search's chosen suggestion, the search field, this screen's root
  const [sel, setSel] = useState(0);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const keysRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  const [tab, setTab] = useState<'menu' | 'cart' | 'queue'>('menu');
  // 02b-TK C2-1: the takeaway queue rail (its book of tokens, names and phones from this device's frames, R3).
  // BUG-5 (02b v1.0.30 §8): the page's book (one per live bus, emptied at sign-out), never one per mount
  const book = useMemo(() => (order_type === 'takeaway' ? tokenBookOf(shell.live) : null), [shell.live, order_type]);
  // ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20): delivery = the takeaway screen — its layout (no category rail, the section
  // chips, the fixed panes), the keyboard search and its keys (F4 Hold, F8 Send & pay, F9 Send), the tk tiles and
  // sheets; only the token book, the pay resume, the customer display, the top-bar slot, rush and the background send
  // stay takeaway's (the decision per gate is in the spec note)
  const tkScreen = order_type === 'takeaway' || order_type === 'delivery';
  const sentWho = useRef<string | null>(null);
  // ⚠️ 12 v1.6 §8 (QA item 8, DR-5): the paused areas (Q1), read on the delivery arm only
  const [pausedAreas, setPausedAreas] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [heldCount, setHeldCount] = useState(0);
  // a Hold that stays on the screen (the Takeaway tab) counts again
  const [heldTick, setHeldTick] = useState(0);
  useEffect(() => {
    if (order_type !== 'takeaway' || staffId === null) return;
    let live = true;
    // 02b-TK C2-5: the counter's held drafts (everyone's on this device, R3)
    void heldOnDevice(drafts, deviceId, staffId)
      .then((all) => live && setHeldCount(all.length))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [drafts, deviceId, staffId, order_type, restored, heldTick]);
  // 02b-TK C2-2: the token view drawer over the menu and the cart (the cart is kept)
  const [openToken, setOpenToken] = useState<QueueToken | null>(null);
  // 02b-TK C3-1: the pay panel over the cart (Send & pay, or Take payment of a token)
  // ⚠️ 02b-TK L-CLIENT-4 item 2 (03c v1.0.16 §8): `send_and_pay` = the panel Send & pay opened (closed unpaid → the slip)
  // ⚠️ 05 v1.0.81 QA21-16: back from "Open my shift" on the pay panel → that token's payment again
  const [pay, setPay] = useState<(PayTarget & { send_and_pay?: true; must_pay?: true }) | null>(() => (order_type === 'takeaway' ? takeResumePay() : null));
  const mirrorCart = order_type === 'takeaway' && shell.device.type === 'cashier_kiosk';
  const ready = readyBy(body);
  // ⚠️ 05 v1.0.60 QA7-2 (R7-2, lead ruling; replaces 02b §8/O17's cart mirror): the customer display shows only the bill
  // the pay panel is taking money for (the method picked, the hub's due at it, a wallet's QR), "Thank you · Rs X" after
  // Paid, else idle — never the cart being built, its lines or a ready time
  const [paidShown, setPaidShown] = useState<{ order_id: string | null; amount_minor: number; mode_name?: string | null } | null>(null);
  const payModeRef = useRef<string | null>(null); // ⚠️ 05 v1.0.73 QA15-9: the method last shown, named on the thanks
  const [payShown, setPayShown] = useState<DisplayMessage | null>(null);
  const displayMessage: DisplayMessage =
    pay === null ? idleDisplay(lang) : paidShown !== null && paidShown.order_id === pay.order_id ? paidDisplay(paidShown.amount_minor, lang, paidShown.mode_name) : (payShown ?? idleDisplay(lang));
  const publisher = useRef<ReturnType<typeof createDisplayPublisher> | null>(null);
  useEffect(() => {
    if (!mirrorCart) return;
    const feed = createDisplayPublisher(lang);
    publisher.current = feed;
    const clear = () => feed.publish(idleDisplay(lang));
    window.addEventListener('pagehide', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
      publisher.current = null;
      feed.close();
    };
  }, [mirrorCart, lang]);
  useEffect(() => publisher.current?.publish(displayMessage), [displayMessage]);
  const payToken = (q: QueueToken) => {
    setOpenToken(null);
    setPay({ order_id: q.newest_order_id, ident: q.token === null ? null : String(q.token), from_date: q.from_date ?? null, name: q.customer_name, promise_ms: q.promise_ms });
  };
  // 02b-TK C3-1 (frame HomeKiosk keys): F8 Send & pay, F9 Send · pay later — only on the bare screen (no sheet, drawer
  // or panel over it)
  const sendKeys = useRef<((pay: boolean) => void) | null>(null);
  // 02b-TK C3-2: the newest order of the token an addition is for (its bill is the one to print; 05 #44e)
  const addingNewest = useRef<{ root: string; newest: string } | null>(null);
  // ⚠️ 02b-TK L-CLIENT-6b item 4 (frame TokenAddItems): who the token is, its bill state and its Ready by when Add items began
  const addingInfo = useRef<{ root: string; name: string | null; paid: boolean; promise_ms: number | null } | null>(null);
  useEffect(() => {
    if (!tkScreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F8' && e.key !== 'F9') return keysRef.current?.(e);
      e.preventDefault();
      sendKeys.current?.(e.key === 'F8');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [tkScreen]);
  // hand-overs wait UNDO_MS before MarkServed is sent (frame HandoverUndo); the page hiding or the screen closing sends them
  const handovers = useMemo(
    () =>
      createHandovers({
        send: (h) => {
          const s = shellRef.current;
          void s.enqueue('MarkServed', h.payload, { label: `${t('served.title')} · ${h.ident}` }).then((r) => {
            // ⚠️ 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §6.4, §3.7a; D2): the hub refused an unpaid hand-over → Ask a manager
            if (r.status === 'refused' && r.error.status === 403 && r.error.details['reason'] === 'unpaid_handover_approval_required') {
              const order_id = r.error.details['order_id'];
              if (typeof order_id === 'string') unpaidRequestsOf(s).refused(order_id);
              return s.toasts.show({ text: t('unpaid.refused'), tone: 'warn' });
            }
            showEnqueued(s, r, 'order.toast.served', () => {});
          });
        },
      }),
    [],
  );
  useEffect(() => handovers.attach(), [handovers]);
  useSyncExternalStore(handovers.subscribe, handovers.version);
  // ⚠️ 02b v1.0.25 §6.4 (R3-M-4): a counter hand-over is a staff customer hand-over (takeaway): `customer_handover: true`
  const handOver = (q: QueueToken, lines: readonly GroupedLine[]) => {
    if (lines.length === 0) return;
    handovers.start({ id: newUlid(), token_key: q.key, ident: q.token === null ? '—' : nameWithDay(String(q.token), q.from_date), payload: { ...servedPayload(lines), customer_handover: true } });
    setOpenToken(null);
  };
  /** §8 OR-7: line ids already waiting in an Undo window (a second tap cannot take an order's last line) */
  const reservedIds = (): ReadonlySet<string> => new Set(handovers.pending().flatMap((h) => h.payload.lines.flatMap((l) => l.order_item_ids)));
  // the ready tile's one tap: the token's lines from order-view; every live one ready (a line not yet sent to the
  // kitchen counts too, owner ruling 2026-11-24 #1) → its servable lines handed over (R2: paid only); else the view
  const handOverTile = async (q: QueueToken) => {
    if (!shellRef.current.permissions.allowed('mark-served')) return setOpenToken(q);
    const views = await Promise.all(q.order_ids.map((oid) => shellRef.current.orders.orderView(oid)));
    const lines = views.flatMap((v) => (v.ok && v.data.kind === 'order' ? groupParts(v.data.order.lines) : []));
    if (!allLiveReady(lines)) return setOpenToken(q);
    // ⚠️ 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §3.7a, §8 OR-7; D2): the shared check at the tap — blocked (Due,
    // unapproved, or unknown billing) → the token view, which offers Take payment and Ask a manager
    const approved = unpaidRequestsOf(shellRef.current).approvedDue;
    // the order-view just read is fresher than the rail's row: a billed order is free (as the token view's gate), so a
    // payment the rail has not re-read yet never sends a paid token to the drawer
    const billed = new Set(views.flatMap((v) => (v.ok && v.data.kind === 'order' && v.data.order.billed ? [v.data.order.order_id] : [])));
    const gate = (order_id: string): Gate => (billed.has(order_id) ? { kind: 'free' } : gateOf(billsOf(q).find((b) => b.order_id === order_id), { approvedDue: approved(order_id) }));
    const give = lines.filter(servable);
    if (!checkHandover(candidatesOf(q.order_ids, liveLines(lines), gate), lineIds(give), reservedIds()).ok) return setOpenToken(q);
    handOver(q, give);
  };
  // 02b-TK C2-3 (02b §3.2 step 2; 05 #44a): Add items starts an addition to the token's root on an empty cart (a cart
  // with lines is another customer's: it is sent or held first)
  const addTo = (q: QueueToken) => {
    if (sending.current) return;
    if (cartRef.current.lines.length > 0) return shellRef.current.toasts.show({ text: t('c.add_busy'), tone: 'warn' });
    // ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §3.1 m-8, §8): the addition carries its own pickup — pre-filled with the
    // root's (effective) one only while it is ≥ hub now + PICKUP_MIN_LEAD_MS, so the pre-fill never fails too_early
    const rootPickup = q.effective_pickup_at_ms ?? null;
    const prefill = rootPickup !== null && rootPickup >= shellRef.current.clock.nowMs() + PICKUP_MIN_LEAD_MS ? { pickup: { chip: 'time' as const, at_ms: rootPickup } } : {};
    setCart((c) => ({ ...c, adds_to: { order_id: q.order_ids[0]!, token: q.token, ...(q.from_date == null ? {} : { from_date: q.from_date }) }, ...prefill }));
    addingNewest.current = { root: q.order_ids[0]!, newest: q.newest_order_id };
    addingInfo.current = { root: q.order_ids[0]!, name: q.customer_name, paid: q.paid, promise_ms: q.promise_ms };
    setOpenToken(null);
    setTab('menu');
  };
  // 02b-TK A2 item 4 (frame HomeRush; R9 UI only): rush mode at RUSH_OPEN_ORDERS open tokens (the rail's count) or by
  // the shell's pill (a manual override kept on this device); dense tiles, the folded customer row, the compact queue
  const [openCount, setOpenCount] = useState(0);
  const [rushManual, setRushManual] = useState<boolean | null>(() => (order_type === 'takeaway' ? readRushOverride() : null));
  const rush = order_type === 'takeaway' && rushOn(openCount, rushManual);
  const rushCount = useRef(openCount);
  rushCount.current = openCount;
  useEffect(() => {
    if (book === null) return;
    shellRef.current.rush?.set({
      on: rush,
      count: openCount,
      toggle: () =>
        setRushManual((manual) => {
          const next = toggledOverride(rushCount.current, manual);
          writeRushOverride(next);
          return next;
        }),
    });
  }, [book, rush, openCount]);
  useEffect(() => () => shellRef.current.rush?.set(null), []);
  const dense = rush && !shell.phone && !shell.portrait;
  const pendingKeys = new Set(handovers.pending().map((h) => h.token_key));
  const lastHandover = handovers.pending().at(-1) ?? null;
  const railVariant: RailVariant = shell.phone || shell.portrait ? 'tab' : shell.device.type === 'cashier_kiosk' ? 'column' : 'strip';
  const tabletTakeaway = book !== null && railVariant === 'strip';
  const queueRail = (variant: RailVariant) =>
    book === null ? null : (
      <QueueRail
        variant={variant}
        book={book}
        selected={openToken?.key ?? null}
        onOpen={setOpenToken}
        heldCount={heldCount}
        onHandOver={shell.permissions.allowed('mark-served') ? (q) => void handOverTile(q) : undefined}
        onPay={shell.online && shell.permissions.allowed('take-payment') ? payToken : undefined}
        hidden={pendingKeys}
        onCount={setOpenCount}
        onGone={(key) => setOpenToken((t) => (t?.key === key ? null : t))}
        onFollow={(q) => setOpenToken((t) => (t?.key === q.key ? q : t))}
        compact={dense}
      />
    );
  const tokenView =
    openToken === null || book === null ? null : (
      <TokenView token={openToken} book={book} reserved={reservedIds()} onClose={() => setOpenToken(null)} onHandOver={(lines) => handOver(openToken, lines)} onAddItems={() => addTo(openToken)} onPay={() => payToken(openToken)} />
    );
  // ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21): "Yes, cancel order" on a must-pay-first panel — the unpaid cancel (12
  // D-5: nothing cooked → 02b RemoveItems of every line; the hub takes the charge line with the last one and cancels the
  // order, so its kitchen ticket goes at once), then the cart back as a draft with new ids. A refusal → its reason.
  const cancelPayFirst = async (): Promise<string | null> => {
    const s = payFirstSent.current;
    if (s === null) return t('send.failed');
    const answer = await shellRef.current.api.command(
      'RemoveItems',
      { order_id: s.payload.order_id, lines: s.payload.lines.map((l) => ({ order_item_id: l.order_item_id })), reason: { reason_code: 'other', note: 'Not paid (pay first) — cancelled at the pay panel' } },
      { commandId: s.command_id },
    );
    if (!answer.ok) {
      if (answer.error.kind === 'api') payFirstSent.current = { ...s, command_id: newUlid() };
      return t(orderErrorKey(answer.error));
    }
    payFirstSent.current = null;
    setPay(null);
    const back = withFreshKeys(s.cart, newUlid);
    setCart((c) => (c.lines.length === 0 ? back : { ...back, lines: [...back.lines, ...c.lines] }));
    shellRef.current.toasts.show({ text: fill(t('p.cancelled'), { d: s.ident }), tone: 'info' });
    return null;
  };
  const payView = (fixed: boolean) =>
    pay === null ? null : (
      <PayPanel
        key={pay.order_id ?? 'sending'}
        target={pay}
        fixed={fixed}
        mustPay={pay.must_pay === true ? { cancel: cancelPayFirst } : undefined}
        onLater={({ unpaid }) => {
          // ⚠️ 02b-TK L-CLIENT-4 item 2 (03c v1.0.16 §3.11 trigger 2, §8; 02b v1.0.25 §3.2 step 10a): a Send & pay
          // panel closed with the bill still open → the token slip (`pay_later`), once; Take payment of a token does not
          if (unpaid && pay.send_and_pay === true && pay.order_id !== null) printPayLaterSlip(shellRef.current, pay.order_id);
          setPay(null);
        }}
        onDone={() => {
          setPaidShown(null);
          setPay(null);
        }}
        onClosed={(_payment, totalMinor) => {
          // ⚠️ 12 v1.6 (QA R3-07, owner D-23): the payment sent the held pay-first order to the kitchen — now "D8 sent"
          if (pay.must_pay === true && payFirstSent.current !== null) {
            shellRef.current.toasts.show({ text: fill(t('dl.sent'), { d: payFirstSent.current.ident }), tone: 'ok' });
            payFirstSent.current = null;
          }
          setPaidShown({ order_id: pay.order_id, amount_minor: totalMinor, mode_name: payModeRef.current });
        }}
        onPaying={(m) => (m !== null && (payModeRef.current = m.mode.name), setPayShown(m === null ? null : payDisplay({ name: m.mode.name, qr: (m.mode as { qr?: { url: string } | null }).qr ?? null }, m.amount_minor, lang)))}
      />
    );
  const undoToast =
    lastHandover === null ? null : (
      <div className="tk-toast tk-toast--ok tk-toast--bottom" role="status">
        <span>
          <b dir={lastHandover.ident.includes(' ') ? 'auto' : 'ltr'}>{lastHandover.ident}</b> {t('t.collected')}
        </span>
        <button type="button" className="tk-btn" onClick={() => handovers.undo(lastHandover.id)}>
          {t('t.undo')}
        </button>
      </div>
    );

  // 02b-TK A2 item 1 (frames ShellAnatomy, TokenReady, PayCard; MAPPING TK-SH01; R3): this screen fills the top bar's
  // context slot — the pay panel, the open token view, an addition or the new cart — and clears it when it goes
  const seeContact = shell.permissions.allowed('view-customer-contact');
  const slotJson =
    order_type !== 'takeaway'
      ? null
      : JSON.stringify(
          takeawayContext({
            adding: cart.adds_to === undefined ? null : { token: cart.adds_to.token },
            token: openToken === null ? null : { token: openToken.token, name: openToken.customer_name, paid: openToken.paid },
            paying: pay === null ? null : { ident: pay.ident, name: pay.name },
            cartName: cart.takeaway?.customer_name ?? null,
            seeContact,
          }),
        );
  useEffect(() => {
    if (slotJson !== null) shellRef.current.contextSlot?.set(JSON.parse(slotJson) as ReturnType<typeof takeawayContext>);
  }, [slotJson]);
  // ⚠️ 02a v1.1.14 §8 (DN-7, frame OrderNew): a dine-in screen fills the slot — "G5 · Table G5", "Ground · 6 guests ·
  // Bilal" — with "‹ Floor" (Back to the floor it came from; the leave guard asks first)
  const dineFloorName = seat?.floor_name ?? null;
  const guests = seat?.guests ?? null;
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5): the dine-in slot is never empty — "Table T1" (the route's table) or "Table
  // changed", always with "‹ Floor"
  const dineSlotJson =
    order_type !== 'dine_in'
      ? null
      : seat === null
        ? JSON.stringify({
            label: seatName !== null ? fill(t('dn.ctx.table'), { c: seatName }) : seatMissing ? t('dn.ctx.changed') : t('common.loading'),
            token: null,
            name: null,
            sub: seatMissing && seatName !== null ? t('dn.ctx.changed') : null,
            screen: 'dine_in',
            ...(seatName === null ? {} : { code: seatName }),
            back_to: { route: backTo, label: t('dn.back.floor') },
          })
        : JSON.stringify({
          label: fill(t('dn.ctx.table'), { c: seat.name }),
          token: null,
          name: null,
          // ⚠️ 02a v1.1.21 DN-66 (QA15 NIT): more guests than seats warns here too ("11 guests · 10 seats"), never silent
          sub: [dineFloorName, guests === null ? null : seat.seats != null && guests > seat.seats ? `⚠ ${fill(t('dn.seat.big_none'), { g: String(guests), n: String(seat.seats) })}` : fill(t('dn.seat.guests'), { g: String(guests) }), shell.me?.name ?? null].filter((x) => x !== null).join(' · ') || null,
          screen: 'dine_in',
          code: seat.name,
          back_to: { route: backTo, label: t('dn.back.floor') },
        });
  // ⚠️ QA19-34 / QA19-5: these hooks run before the `config === null` early return (React: the same hooks every render)
  const [heldHere, setHeldHere] = useState<Draft | null>(null);
  const hereTable = order_type !== 'dine_in' ? null : freeT ? id : (seat?.ref.table_id ?? null);
  useEffect(() => {
    if (hereTable === null || staffId === null) return;
    let live = true;
    void heldOnDevice(drafts, deviceId, staffId)
      .then((list) => live && setHeldHere(heldForTable(list, staffId, hereTable)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [hereTable, staffId, deviceId, drafts]);
  const sendKind = send?.kind === 'queued' && send.logged !== true ? 'queued' : null;
  useEffect(() => {
    const q = queueOf(shellRef.current.enqueue);
    const was = queuedSend.current;
    if (sendKind === null || q === null || was === null) return;
    const offSent = q.onSent((n) => {
      if (n.entry.entry_id !== was.entry_id || queuedSend.current !== was) return;
      queuedSend.current = null;
      setSend({ kind: 'sent', result: n.result as SubmitResult | undefined, cart: was.cart, updated: null, zone_empty: [] });
    });
    const offLog = q.subscribe(() => {
      const e = q.log().find((x) => x.entry_id === was.entry_id);
      if (e === undefined || queuedSend.current !== was) return;
      queuedSend.current = null;
      setSend(refusedRounds([e]).length > 0 ? null : { kind: 'queued', logged: true });
    });
    return () => {
      offSent();
      offLog();
    };
  }, [sendKind]);
  useEffect(() => {
    if (dineSlotJson !== null) shellRef.current.contextSlot?.set(JSON.parse(dineSlotJson) as ContextSlotValue);
  }, [dineSlotJson]);
  useEffect(() => () => shellRef.current.contextSlot?.set(null), []);

  // (before the config-loading return: hooks run in the same order every render)
  // ⚠️ 12 v1.4 §8 "Delivery — New order": the caller's 13 card by the typed phone and my cash-once permit (#7)
  // ⚠️ 12 v1.6 §8 (QA item 9): the card stays read while adding to one of the caller's open deliveries (its name)
  const deliveryCard = useDeliveryCard(shell, order_type === 'delivery' ? cart.delivery?.phone : undefined);
  const deliveryWho = (() => {
    const typed = cart.delivery?.customer_name?.trim() ?? '';
    if (typed !== '') return typed;
    return deliveryCard.kind === 'card' ? deliveryCard.card.name : null;
  })();
  const setDelivery = (next: CartDelivery) => {
    if (sending.current) return; // the cart is frozen while it is sent
    setCart((c) => ({ ...c, delivery: next }));
  };
  // ⚠️ 12 v1.6 #7 (owner 12-Q51): the manager's card shows the cart total with the delivery charge
  const permitAbout = () => {
    const items = total ?? 0;
    const charge = config?.delivery != null ? (chargeOf(config.delivery, cart.delivery?.area_id, items) ?? 0) : 0;
    return { amount: items + charge };
  };
  const permit = useCashPermit(shell, order_type === 'delivery' ? cart.delivery : undefined, deliveryCard.kind === 'card' && deliveryCard.card.blacklist.blacklisted ? deliveryCard.card.customer_id : null, setDelivery, permitAbout);
  if (config === null) {
    return (
      <div className="osc" dir={ur ? 'rtl' : 'ltr'}>
        <div className="empty">{t('common.loading')}</div>
      </div>
    );
  }
  const inputs = availability.inputs();
  const avail = (item_id: string): ItemAvailability =>
    inputs === null ? { state: { kind: 'ok' }, orderable: true, cap: null } : itemAvailability(item_id, inputs);
  const capOf = (item_id: string) => avail(item_id).cap;
  const zone = seat?.zone_id == null ? null : (zones.find((z) => z.zone_id === seat.zone_id) ?? null);
  const zoneItem = (item_id: string) => zone?.items.find((i) => i.item_id === item_id) ?? null;
  // §3.2 step 5 / §3.10: the from_zone lines the zone count covers skip the kitchen's stock (cap, sold out)
  const covered = zoneCovered(cart, (item_id) => zoneItem(item_id)?.on_hand ?? null);
  /** The stock cap left for a line: the item's cap minus the other kitchen lines of it (covered lines don't count). */
  const lineCap = (key: string, item_id: string): number | null => {
    if (covered.has(key)) return null;
    const cap = capOf(item_id);
    return cap === null ? null : Math.max(0, cap - kitchenUnits(cart, item_id, covered, key));
  };
  /** A zone item with units at the counter: Off and hours still apply (step 4), the kitchen's stock does not. */
  const zoneAvail = (a: ItemAvailability, on_hand: number): ItemAvailability =>
    on_hand > 0 && (a.orderable || a.state.kind === 'sold_out' || a.state.kind === 'not_counted') ? { state: { kind: 'ok' }, orderable: true, cap: null } : a;

  // ------------------------------------------------------------------------------------- menu tiles
  const categories = [...config.categories].sort((a, b) => a.sort_order - b.sort_order);
  const rail: RailCategory[] = categories.map((c) => {
    const items = config.items.filter((i) => i.category_id === c.category_id);
    const groups = new Set(items.flatMap((i) => (i.variant_group_id === null ? [] : [i.variant_group_id])));
    const closed = inputs === null || inAvailabilityWindows(c.availability_windows, localTimeOfDayMs(inputs.nowMs, inputs.utcOffsetMs)) ? null : c.availability_windows;
    return { category_id: c.category_id, name: c.name, items: items.filter((i) => i.variant_group_id === null).length + groups.size, deals: config.deals.filter((d) => d.category_id === c.category_id).length, closed };
  });
  const current = category ?? rail[0]?.category_id ?? null;
  // 02b-TK A2 item 2 (frame KeyboardMode): on takeaway a number prefix is the quantity ("4n"); the rest also finds by
  // word starts and initials (keyboard.ts); the tiles show every match
  const keyQuery = tkScreen ? parseKeyQuery(query) : { qty: null, term: query.trim().toLowerCase() };
  const q = keyQuery.term;
  const keyed = !tkScreen || q === '' ? null : keyMatches(keyEntries(config), q);
  const keyedIds = new Set(keyed?.map((e) => e.id) ?? []);
  const inView = (category_id: string, name: string, id?: string) =>
    q === '' ? category_id === current : name.toLowerCase().includes(q) || (id !== undefined && keyedIds.has(id));
  /** 02b-TK A2 item 3 (frame TileStates "Tandoor paused"): the paused station's name */
  const stationName = (a: ItemAvailability): string | null => (a.state.kind !== 'paused' ? null : (config.stations.find((st) => st.station_id === (a.state as { station_id: string }).station_id)?.name ?? null));
  const tiles: TileModel[] = [];
  // L-CLIENT-6a (frame HomeKiosk): the takeaway tile's placeholder follows its category
  const catOf = (category_id: string) => {
    const index = categories.findIndex((c) => c.category_id === category_id);
    return index < 0 ? null : { name: categories[index]!.name, index };
  };
  const seenGroups = new Set<string>();
  for (const item of [...config.items].sort((a, b) => a.sort_order - b.sort_order)) {
    if (item.variant_group_id !== null) {
      if (seenGroups.has(item.variant_group_id)) continue;
      seenGroups.add(item.variant_group_id);
      const vg = config.variant_groups.find((v) => v.variant_group_id === item.variant_group_id);
      const variants = config.items.filter((i) => i.variant_group_id === item.variant_group_id);
      const name = vg?.name ?? item.name;
      if (!inView(item.category_id, name) && !variants.some((v) => keyedIds.has(v.item_id))) continue;
      const groupAvail = bestOf(variants.map((v) => avail(v.item_id)));
      tiles.push({
        id: item.variant_group_id,
        kind: 'variants',
        name,
        sub: variantsSub(config, item.variant_group_id),
        price_minor: Math.min(...variants.map((v) => v.price_minor)),
        from: variants.length > 1,
        per: null,
        availability: groupAvail,
        zone: null,
        in_cart: variants.reduce((n, v) => n + unitsOf(cart, v.item_id), 0),
        category: catOf(item.category_id),
        // 02b-TK A2 item 3: Half / Full on the tile (takeaway)
        ...(!tkScreen
          ? {}
          : {
              variants: [...variants].sort((a, b) => a.sort_order - b.sort_order).map((v) => ({ item_id: v.item_id, name: v.variant_name ?? v.name, price_minor: v.price_minor, availability: avail(v.item_id) })),
              station_name: stationName(groupAvail),
            }),
      });
      continue;
    }
    if (!inView(item.category_id, item.name, item.item_id)) continue;
    const z = zoneItem(item.item_id);
    tiles.push({
      id: item.item_id,
      kind: 'item',
      name: item.name,
      sub: itemSub(item, unitOf(item.item_id)),
      price_minor: item.price_minor,
      from: false,
      per: unitOf(item.item_id) === 'g' ? 'kg' : unitOf(item.item_id) === 'ml' ? 'l' : null,
      availability: z === null ? avail(item.item_id) : zoneAvail(avail(item.item_id), z.on_hand),
      zone: z === null ? null : { on_hand: z.on_hand, zone_name: zone?.name ?? null },
      in_cart: unitsOf(cart, item.item_id),
      station_name: stationName(avail(item.item_id)),
      category: catOf(item.category_id),
    });
  }
  for (const deal of [...config.deals].sort((a, b) => a.sort_order - b.sort_order)) {
    if (!inView(deal.category_id, deal.name, deal.deal_id)) continue;
    tiles.push({
      id: deal.deal_id,
      kind: 'deal',
      name: deal.name,
      sub: deal.description,
      price_minor: deal.price_minor,
      from: false,
      per: null,
      availability: inputs === null ? { state: { kind: 'ok' }, orderable: true, cap: null } : dealAvailability(deal.deal_id, inputs),
      zone: null,
      in_cart: cart.lines.filter((l) => l.deal_id === deal.deal_id).reduce((n, l) => n + (l.quantity ?? 0), 0),
      category: catOf(deal.category_id),
    });
  }
  const newKey = () => newUlid();
  const onTap = (tile: TileModel) => {
    if (cartFrozen()) return; // #35: the cart is frozen while it is sent (a ref: a same-tick tap is refused too)
    if (tile.kind === 'deal') return setSheet({ kind: 'deal', deal_id: tile.id });
    if (tile.kind === 'variants') return setSheet({ kind: 'variants', variant_group_id: tile.id });
    const item = config.items.find((i) => i.item_id === tile.id)!;
    const from_zone = tile.zone !== null;
    if (needsSheet(item, unitOf(item.item_id))) return setSheet({ kind: 'item', item_id: item.item_id, from_zone });
    const next = addTap(cart, item.item_id, newKey, { from_zone });
    // QR4-2: the plain line is at 99 already
    if (next === cart) return noteMax(cart.lines.find((l) => l.item_id === item.item_id && l.quantity === MAX_LINE_QTY)?.key);
    // #36: "Only n left" caps the kitchen's units (O15); units the zone covers are not the kitchen's
    const cap = capOf(item.item_id);
    if (cap !== null && kitchenUnits(next, item.item_id, zoneCovered(next, (id) => zoneItem(id)?.on_hand ?? null)) > cap) return;
    setCart(next);
  };
  // 02b-TK A2 item 3 (frame TileStates): Half / Full on the tile, and an off tile's tap says why (never silent)
  const tk: TakeawayTileActions | undefined =
    !tkScreen
      ? undefined
      : {
          onOff: (name, state, station) => shell.toasts.show({ text: offToast(name, state, station), tone: 'warn' }),
          onVariant: (tile, item_id) => {
            if (cartFrozen()) return;
            const item = config.items.find((i) => i.item_id === item_id);
            if (item === undefined) return;
            if (variantNeedsSheet(config, item, unitOf(item_id))) return setSheet({ kind: 'variants', variant_group_id: tile.id, item_id });
            const next = addTap(cart, item_id, newKey);
            if (next === cart) return noteMax(cart.lines.find((l) => l.item_id === item_id && l.quantity === MAX_LINE_QTY)?.key);
            const cap = capOf(item_id);
            if (cap !== null && kitchenUnits(next, item_id, zoneCovered(next, () => null)) > cap) return;
            setCart(next);
          },
        };

  // ------------------------------------------------------------------------------------------- cart view
  const problems = lineProblems(cart, body, capOf, covered);
  const moved = pv.kind === 'ok' ? pv.moved : new Set<string>();
  // 02b-TK A2 item 5a (frame CartTimeDelta): the line that moved Ready by later says why (takeaway)
  const delta = tkScreen && pv.kind === 'ok' && body !== null ? pv.delta : null;
  const groups = groupCart(cart, body).map((group) => ({
    group,
    lines: group.lines.map(
      (s): LineView => {
        const cap = s.line.item_id === undefined ? null : lineCap(s.line.key, s.line.item_id);
        return {
          line: s.line,
          eta_ms: s.eta_ms,
          moved: moved.has(s.line.key),
          zone_name: s.line.from_zone === true && group.kind === 'counter' ? (zone?.name ?? null) : null,
          problem: problems.get(s.line.key) ?? null,
          open: openKey === s.line.key,
          cap,
          ...(maxKey === s.line.key ? { maxed: true } : {}),
          ...(s.parts === undefined ? {} : { parts: s.parts }),
          ...(delta === null || delta.key !== s.line.key ? {} : { delta: deltaText(config, s.line, delta.ms, order_type, (id) => inputs?.stationBand?.(id) ?? null) }),
        };
      },
    ),
  }));
  const actions = {
    toggle: (key: string) => (sending.current ? undefined : setOpenKey((k) => (k === key ? null : key))),
    setUnits: (key: string, units: number) => {
      if (cartFrozen()) return; // the cart is frozen while it is sent
      const line = cart.lines.find((l) => l.key === key);
      const cap = line?.item_id === undefined ? null : lineCap(key, line.item_id);
      // QR4-2: over 99 → 99 and "Max 99" by the line
      if (qtyOver(units) && (cap === null || cap >= MAX_LINE_QTY)) noteMax(key);
      setCart((c) => setUnits(c, key, units, cap === null ? null : Math.max(1, cap)));
    },
    remove: (key: string) => (cartFrozen() ? undefined : setCart((c) => removeLine(c, key))),
    edit: (key: string) => (cartFrozen() ? undefined : setSheet({ kind: 'edit', key })),
    // ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): a dine-in line's "After karahi" chip
    ...(order_type === 'dine_in' ? { afterKarahi: (key: string) => (cartFrozen() ? undefined : setCart((c) => toggleAfterKarahi(c, key))) } : {}),
  };
  const utcOffsetMs = shell.clock.utcOffsetMs;
  const count = cartCount(cart, unitOf);
  // dine-in: Send waits for the seating on the map, and follows the table lock; 02b-TK C1-2: a typed takeaway phone
  // the hub would refuse waits to be fixed or cleared (R1: the phone stays optional)
  const deliveryPayFirst = order_type === 'delivery' && deliveryCard.kind === 'card' && payFirstOf(cart.delivery ?? DELIVERY_START, deliveryCard.card.blacklist.blacklisted);
  const contactBad = order_type === 'takeaway' && phoneBad(cart.takeaway?.phone);
  // ⚠️ 12 v1.4 §8 "Delivery — New order": a delivery root needs its phone, area and address; a delivery is never
  // queued (02b Q-1 (l); owner 2026-12-20: no offline delivery), so Send waits for the hub
  // ⚠️ 12 v1.5 DR-10, DR-3: and while a typed text can't be printed or the tender is below the amount due
  const deliveryCharge = order_type === 'delivery' && cart.adds_to === undefined && config?.delivery != null ? chargeOf(config.delivery, cart.delivery?.area_id, total ?? 0) : null;
  // ⚠️ 12 DR-3 (02q QA P1-18): what the rider is paid — with the tax, the bill's own number
  const deliveryDueNow = order_type === 'delivery' ? deliveryDue(config, cart, unitOf, deliveryCharge, new Date(shell.clock.nowMs() + utcOffsetMs).toISOString().slice(0, 10)) : null;
  // ⚠️ 12 v1.6 (QA) R3-10 (owner 2026-12-21: no offline delivery): "hub live" is the pill's Live — the socket up AND the
  // hub answering reads; the socket alone stayed up while every request failed ("Reconnecting…") and Send went on
  const hubLive = shell.online && shell.readsOk !== false;
  const deliveryBlocked =
    order_type === 'delivery' &&
    (!hubLive ||
      (cart.adds_to === undefined &&
        (deliveryMissing(cart.delivery ?? DELIVERY_START) !== null ||
          (cart.delivery?.area_id !== undefined && pausedAreas.has(cart.delivery.area_id)) || notPrintable(cart.delivery ?? DELIVERY_START) !== null || tenderProblem(cart.delivery ?? DELIVERY_START, deliveryDueNow?.due_minor ?? 0) !== null)));
  // ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §3.2 step 2b, §8): a pickup the hub refused waits to be changed
  // ⚠️ 02b v1.0.42 DN-2 (D1-42): a FREE table's first Send needs the hub (it opens the table); a table seated meanwhile by
  // someone else stops it — unless our own Send is in flight (its retry returns our order, D32)
  const freeTaken = freeT && freeInfo?.taken != null && inflight === null;
  // 02q H-5: a guest's order opened this table while the waiter was still choosing: his cart can go there too
  const joinable = !freeTaken || freeInfo?.taken?.seating_id == null || freeInfo.taken.guest === null ? null : freeInfo.taken;
  const mayJoin = joinable !== null && (joinable.holder === staffId || joinable.holder === UNCLAIMED_HOLDER || shell.permissions.allowed('take-order-anywhere'));
  // ⚠️ 02b v1.0.42 DN-G7: a FREE table has no bill to hold naan on — its first Send needs a round besides the naan
  const canSend = (order_type !== 'dine_in' || (seat !== null && (freeT ? shell.online && !freeTaken && (inflight !== null || roundNow.lines.length > 0) : lock.canSend))) && !contactBad && !deliveryBlocked && !((order_type === 'takeaway' || order_type === 'delivery') && cart.pickup !== undefined && (pickupProblem !== null || pickupPassed(cart.pickup, shell.clock.nowMs())));
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5): "T1 changed — joined, split or moved. Your cart is kept in Held."
  const blocked =
    dineMissing
      ? seatName !== null
        ? fill(t(cart.lines.length > 0 ? 'dn.changed.kept' : 'dn.changed'), { c: seatName })
        : cart.lines.length > 0
          ? t('dn.changed.kept_anon')
          : t('order.seating_missing')
      : order_type === 'dine_in' && seatMissing
      ? t('order.seating_missing')
      : freeTaken
        ? joinable !== null
          ? fill(t(mayJoin ? 'dn.send.guest' : 'dn.send.guest_other'), { who: (mayJoin ? joinable.guest!.name : joinable.who) ?? t('dn.send.a_guest'), n: String(mayJoin ? joinable.guest!.items : count), c: seat?.name ?? '' })
          : freeInfo!.taken!.who === null
          ? fill(t('dn.send.taken_anon'), { c: seat?.name ?? '' })
          : fill(t('dn.send.taken'), { who: freeInfo!.taken!.who, c: seat?.name ?? '' })
        : freeT && !shell.online && seat !== null
          ? fill(t('dn.send.needs_hub'), { c: seat.name })
          : null;
  // 02b-TK C3-1 (frames HomeKiosk, HomeOffline): a takeaway of a take-payment holder sends and pays, or pays later; an
  // addition to a token keeps its one "Add to token 53" (it is paid from the token view)
  // ⚠️ 12 v1.4 §8: a Pay-first delivery goes to the pay panel at Send (Send & pay), as takeaway
  const canPay = (order_type === 'takeaway' || (order_type === 'delivery' && (cart.delivery?.pay_plan === 'prepaid' || deliveryPayFirst))) && cart.adds_to === undefined && shell.permissions.allowed('take-payment');
  /**
   * ⚠️ 02b v1.0.47 DN-B51: one more drain of the queue: `sent` = the entry left it accepted, `logged` = the hub refused it
   * (the queue log says why), `queued` = still no answer
   */
  const recheckQueued = async (entry_id: string): Promise<'sent' | 'logged' | 'queued'> => {
    const q = queueOf(shellRef.current.enqueue);
    if (q === null) return 'queued';
    await q.drain().catch(() => undefined);
    if (q.log().some((e) => e.entry_id === entry_id)) return 'logged';
    return q.queued().some((e) => e.entry_id === entry_id) ? 'queued' : 'sent';
  };
  const sendQueuedAgain = async () => {
    const was = queuedSend.current;
    if (was === null) return;
    setSend({ kind: 'checking', sub: seat?.name ?? '' });
    const now = await recheckQueued(was.entry_id);
    if (now === 'queued') return setSend({ kind: 'queued' });
    queuedSend.current = null;
    // a refusal on the re-check: the queue log has it ("In the log"), Send again would never send it
    setSend(now === 'sent' ? { kind: 'sent', result: undefined, cart: was.cart, updated: null, zone_empty: [] } : { kind: 'queued', logged: true });
  };
  // ⚠️ 02b QA19-34 (MAJOR): an order this person kept for this table ("Keep it for T8", a held dine-in draft) is offered
  // when the table is opened again — "1 order not sent · Resume / Discard" — never an empty order with no hint
  const resumeHeld = async () => {
    const d = heldHere;
    if (d === null || cartFrozen()) return;
    const back = toCart(d.cart, newUlid);
    setHeldHere(null);
    if (back !== null) {
      const lines = [...cartRef.current.lines, ...back.lines];
      // 20 P-11: what the two carts said together; another sum now is told
      if (d.food_minor !== undefined && totalRef.current !== null) saidSum.current = { lines, total: totalRef.current + d.food_minor };
      setCart((c) => ({ ...c, lines }));
    }
    await drafts.remove(d.draft_id).catch(() => undefined);
  };
  const discardHeld = async () => {
    const d = heldHere;
    if (d === null) return;
    setHeldHere(null);
    await drafts.remove(d.draft_id).catch(() => undefined);
  };
  // ⚠️ 02b QA19-5 (MAJOR): "Not sent yet" follows the queued send's real result while it is open — the replay accepted
  // on reconnect → "Sent" (the hub's times); refused → the queue log ("In the log"), or for a paid / cleared table the
  // refused round's card (QA19-33: it comes back into this cart, or the shell's card) — never a stale "Not sent yet"
  // 26d: Send freezes the cart (#35), enqueues it first (stored before the first send, 25b), then the queue submits
  const onSend = async (opts: { pay?: boolean; newBill?: boolean; cart?: CartModel } = {}) => {
    // ⚠️ 02b QA19-29: "Your unsent order is back" goes once that order is sent (Send tapped)
    setBack(null);
    if (freeT) return sendFree();
    const whole = opts.cart ?? cart;
    // the button's state is not the only guard: lock, line problems and the day are checked here too
    // ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): a Send waiting for its answer has its own
    // dialog / toast, an empty cart has nothing to send; any other refusal here (a key, the buttons are off) says why
    if (sending.current || whole.lines.length === 0) return;
    if (target === null || !canSend || problems.size > 0 || dayNotOpen) return shellRef.current.toasts.show({ text: t('send.not_ready'), tone: 'warn' });
    // ⚠️ 02b v1.0.42 DN-G7 (§3.12): the After-karahi lines go as a held round chained after this one; only naan → held now
    const { now: round, after } = order_type === 'dine_in' ? splitAfterKarahi(whole) : { now: whole, after: [] as CartLineModel[] };
    if (round.lines.length === 0) return void holdLines(after, seat?.bill_order_id);
    // 02b-TK C3-1 (05 B12): money is never queued — Send & pay only for a take-payment holder while the hub is live
    const andPay = opts.pay === true && canPay && shellRef.current.online;
    sending.current = true;
    // ⚠️ 12 v1.6 §8 (QA items 4, 9 / bug 23): the sent dialog names the caller — typed, or the known customer's card
    sentWho.current = order_type === 'delivery' ? deliveryWho : null;
    // ⚠️ 12 v1.6 (QA R3-07 reopened): a caller who must pay first (R-2 `cod_blacklisted`, no permit) is sent as pay first —
    // the hub refuses a blacklisted COD without a permit (409 DELIVERY_PREPAID_ONLY)
    const frozen = deliveryPayFirst && round.delivery !== undefined && round.delivery.pay_plan === 'cod' ? { ...round, delivery: { ...round.delivery, pay_plan: 'prepaid' as const } } : round;
    const before = body;
    // ⚠️ 02b-TK L-CLIENT-3 item 2 (02b v1.0.25 §3.2 step 2b; 03c v1.0.16 §3.11, §8 Q-TK-4): every takeaway Send that is
    // not Send & pay is pay later (an addition, a Send without take-payment, offline): it asks for the token slip
    // ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1): the round is for the bill on this screen; only "Start a new bill" leaves it out
    const billSeen = opts.newBill === true ? undefined : seat?.bill_order_id;
    // ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21, part A): money first — a must-pay-first caller's Send & pay goes HELD
    // (the hub keeps it from the kitchen until the payment closes its bill)
    const sendHeld = andPay && deliveryPayFirst && whole.adds_to === undefined;
    let payload = freezeSubmit(frozen, target, newUlid(), { print_slip: order_type === 'takeaway' && !andPay, ...(billSeen === undefined ? {} : { bill_order_id: billSeen }), ...(sendHeld ? { hold: true } : {}) });
    const shownName = railVariant === 'column' || seeContact ? payload.takeaway?.customer_name : undefined;
    const title = order_type === 'dine_in' ? (seat?.name ?? null) : null;
    const label =
      order_type === 'dine_in'
        ? fill(t('send.label_table'), { table: title ?? '' })
        : order_type === 'takeaway'
          ? t('order.takeaway') + (shownName === undefined ? '' : ` · ${shownName}`)
          : order_type === 'delivery'
            ? t('order.delivery') + (payload.delivery?.customer_name === undefined ? '' : ` · ${payload.delivery.customer_name}`)
          : `${t('order.parking')} · ${frozen.parking?.car_number ?? ''}`;
    // 02b-TK C1-3 (02b §6.1, §3.12; frames SentToast, SentQueued; audit #7, #27): a takeaway sends in the background —
    // no dialog, a fresh cart at once (it takes no tap until the queue answered, #35), a toast with the token after;
    // a refusal brings the frozen cart back. Dine-in and parking keep the Send dialog.
    const background = order_type === 'takeaway';
    const restore = () => {
      if (andPay) setPay(null);
      if (background) setCart(frozen);
    };
    // 02b-TK C3-1 (frame PayCash): the pay panel opens at once over the fresh cart; its bill is read once the order is in
    if (andPay) setPay({ order_id: null, ident: null, name: shownName ?? null, promise_ms: null, send_and_pay: true });
    if (background) setCart(EMPTY_CART);
    // ⚠️ 02b v1.0.62 DN-B86 (QA25T-18): the send dialog says "New bill" as the cart header does
    else setSend({ kind: 'sending', sub: [title, order_type === 'dine_in' && seat?.paid === true ? t('cart.title_new_bill') : null, fill(t('cart.items'), { n: String(count) })].filter((x) => x !== null).join(' · ') });
    // 20 P-12: what this cart says now, for the hub's answer
    const place = order_type === 'parking' ? (frozen.parking?.car_number ?? t('order.parking')) : order_type === 'dine_in' ? (title ?? '') : t(order_type === 'delivery' ? 'order.delivery' : 'order.takeaway');
    const sumOf = (of: CartModel) => cartSumOf(config, of, unitOf, place);
    let outcome: Awaited<ReturnType<typeof sendOrder>>;
    // ⚠️ 02b v1.0.47 DN-B51 (QA13-2 MAJOR): no answer yet after half the window → "Not sure it was sent · Checking…"
    const unsure = background ? undefined : setTimeout(() => setSend((v) => (v?.kind === 'sending' ? { kind: 'checking', sub: v.sub } : v)), SEND_ANSWER_MS / 2);
    try {
      if (order_type === 'delivery') {
        // ⚠️ 12 v1.6 (QA) R3-10 (owner 2026-12-21: no offline delivery; 12 Q-1 (l) refuses a queued one on replay): a
        // delivery never goes into the queue. It goes to the hub directly, kept in flight as a FREE table's first Send
        // (DN-2): an unchanged cart resends the same command id and payload (the hub's stored 2xx if the first one
        // committed: never a second D-number); no answer twice → "Not sent", the cart stays.
        const kept = deliveryInflight.current?.cart === whole ? deliveryInflight.current : null;
        const sentNow = kept?.payload ?? payload;
        deliveryInflight.current = { cart: whole, command_id: kept?.command_id ?? newUlid(), payload: sentNow };
        const direct = await sendDeliveryDirect((p, o) => answerWithin(shellRef.current.orders.submitOrder(p, o)), sentNow, deliveryInflight.current.command_id, () => setSend((v) => (v?.kind === 'sending' ? { kind: 'checking', sub: v.sub } : v)));
        if (direct.kind === 'no_answer') {
          clearTimeout(unsure);
          sending.current = false;
          setSend(null);
          restore();
          shellRef.current.toasts.show({ text: t('dl.not_sent_no_answer'), tone: 'warn' });
          return;
        }
        deliveryInflight.current = null;
        payload = sentNow;
        outcome = direct;
        if (direct.kind === 'sent') sayPricesChanged(shellRef.current.toasts, sumOf(frozen), direct.result); // not through the queue
      } else outcome = await sendOrder(shellRef.current.enqueue, payload, label, undefined, sumOf(frozen));
      // ⚠️ 02b v1.0.47 DN-B51: queued while the hub looked live (it did not answer): ask it again now by the same command
      // id (the queue's replay, M19 — a committed first send answers its stored 2xx), then Sent or "Not sent · Send again"
      if (!background && outcome.kind === 'queued' && outcome.logged !== true && shellRef.current.online) {
        setSend((v) => (v?.kind === 'sending' || v?.kind === 'checking' ? { kind: 'checking', sub: v.sub } : v));
        const now = await recheckQueued(outcome.entry_id);
        if (now === 'sent') outcome = { kind: 'sent', result: undefined };
        else if (now === 'logged') outcome = { ...outcome, logged: true };
      }
    } catch {
      // the queue never rejects by contract; if it does, "Sending…" does not stay up — the cart is kept
      clearTimeout(unsure);
      sending.current = false;
      setSend(null);
      restore();
      shellRef.current.toasts.show({ text: t('send.failed'), tone: 'warn' });
      return;
    }
    clearTimeout(unsure);
    if (background && (outcome.kind === 'sent' || outcome.kind === 'queued')) {
      sending.current = false;
      if (outcome.kind === 'sent') {
        announceCompIt(payload, frozen);
        const r = outcome.result;
        const counterOnly = config !== null && !hasKitchenLine(config, payload.lines); // ⚠️ 05 v1.0.81 QA21-11
        if (andPay) {
          // ⚠️ 05 v1.0.56 L1 (R5-54): the pay panel and the customer display show the ready time the hub stored at
          // accept (the token slip's), never the preview's estimate frozen at Send
          // ⚠️ 05 v1.0.81 QA21-11: counter items only (ready at once) → no promised time on the panel
          const ready = r === undefined || counterOnly ? null : storedReadyOf(r);
          setPay({ order_id: payload.order_id, ident: r?.token == null ? null : String(r.token), name: shownName ?? null, promise_ms: ready, send_and_pay: true });
        }
        const moved = r === undefined ? null : timeUpdated(config, frozen, before, r);
        // ⚠️ 02b-TK L-CLIENT-3 item 2 (03c v1.0.16 §3.11 Result, §8; frame SentToast "slip printing"): the result's
        // slip, briefly; a miss marks the token "Slip not printed — Print slip" (setting_off / slip_held: nothing)
        const slip = r?.slip ?? null;
        if (slipMissed(slip)) slipMissesOf(shellRef.current).mark(payload.order_id);
        // ⚠️ 05 v1.0.65 QA10-9 (R10-9): "Slip printing" is followed by its final state (printed / not printed · printer)
        if (slip?.printed === true) {
          const sentOrder = payload.order_id;
          followSlip(shellRef.current, slip.job_id, () => slipMissesOf(shellRef.current).mark(sentOrder), () => void reprintSlip(shellRef.current, sentOrder));
        }
        // ⚠️ 05 v1.0.68 QA11-2 (R11-2, a regression of R10-2): the token's KITCHEN ticket ends the toast too — "Not
        // printed · <printer>" while it waits (the KDS card's rule, order-view's not_printed_on), "Printed" once on paper
        // ⚠️ 05 v1.0.74 QA16-24 (MINOR): a token of counter items only (Kheer, Chai: a "Ready at once" station) has no kitchen
        // ticket to follow — never "Not printed · Kitchen printer" for it
        if (r?.token != null && hasKitchenLine(config, payload.lines)) {
          const kitchenOf = payload.order_id;
          followKitchen(shellRef.current, kitchenOf, tokenLabel(r.token), async () => {
            const v = await shellRef.current.orders.orderView(kitchenOf);
            return v.ok && v.data.kind === 'order' ? v.data.order : null;
          }, { lineIds: payload.lines.map((l) => l.order_item_id) });
        }
        const slipText = slip?.printed === true ? t('takeaway.slip.printing') : slipMissed(slip) ? t('takeaway.slip.not_printed') : null;
        const sub = [moved === null ? null : fill(t('send.time_updated'), { item: moved.name, time: timeText(moved.eta_ms, shellRef.current.clock.utcOffsetMs) }), slipText].filter((x) => x !== null).join(' · ');
        // L-CLIENT-6a item 9 (frame SentToast): the token big at the toast's start; a pay-later token whose slip went to
        // the printer offers Print again (03c §3.11 reprint, as the token view's Print token)
        const sentId = payload.order_id;
        const reprint = !andPay && r?.token != null && slip !== null && (slip.printed || slipMissed(slip));
        shellRef.current.toasts.show({
          text: sentToastText(r, shownName, shellRef.current.clock.utcOffsetMs, counterOnly),
          ...(sub === '' ? {} : { sub }),
          tone: 'ok',
          ...(r?.token == null ? {} : { token: String(r.token) }),
          ...(reprint ? { action: { label: t('t.print'), run: () => void reprintSlip(shellRef.current, sentId) } } : {}),
        });
      } else {
        // queued (the hub is not answering): no payment now — the order stays Due (05 B12)
        if (andPay) setPay(null);
        announceCompIt(payload, frozen, { queued: true });
        shellRef.current.toasts.show(outcome.logged === true ? { text: t('queue.in_log'), tone: 'warn' } : { text: t('t.queued'), tone: 'info' });
      }
      return;
    }
    // ⚠️ 02b v1.0.42 DN-G7 (§3.12, [H-3]): (1) accepted (a 2xx — our own ORDER_ITEM_ID_IN_USE included — or queued, the
    // held round then queued right behind it) → (2) the After-karahi lines, held; refused → they come back "not sent"
    // ⚠️ 02b v1.0.44 DN-B34: (1) answered `queued` → (2) is linked to its entry (`depends_on`): sent only once (1) is accepted
    const chain = async (seating_id: string | null | undefined, depends_on?: string): Promise<CartModel> => {
      if (after.length === 0) return EMPTY_CART;
      const held = await sendHeldLines(shellRef.current.enqueue, chainedHeldPayload(payload, payload.seating_id ?? seating_id ?? undefined, after, newUlid()), heldLabel(), after, depends_on, sumOf({ lines: after }));
      if (held.kind !== 'not_sent') return EMPTY_CART;
      shellRef.current.toasts.show({ text: fill(t('dn.c.not_sent'), { why: notSentWhy(config, held.lines[0]!.not_sent!) }), tone: 'warn' });
      return { lines: held.lines };
    };
    // ⚠️ 12 v1.6 (QA) bug 11: a pay-first delivery's Send & pay (the only dialog-path Send & pay, canPay) — sent → the
    // Take payment panel gets the order at once (it waited on "Sending to the kitchen…" for an id set on the takeaway
    // path only) and no Sent dialog covers it (its Done left the screen, no money taken); queued → no payment now
    if (andPay && outcome.kind === 'sent') {
      announceCompIt(payload, frozen);
      const r = outcome.result;
      sending.current = false;
      setSend(null);
      setCart(EMPTY_CART);
      const mustPay = deliveryPayFirst && payload.adds_to_order_id === undefined; // ⚠️ 12 v1.6 (QA R3-07, owner D-23)
      payFirstSent.current = mustPay ? { cart: whole, payload, ident: r?.delivery?.token_label ?? t('order.delivery'), command_id: newUlid() } : null;
      setPay({ order_id: payload.order_id, ident: r?.delivery?.token_label ?? null, name: payload.delivery?.customer_name ?? null, promise_ms: r === undefined ? null : storedReadyOf(r), send_and_pay: true, ...(mustPay ? { must_pay: true as const } : {}) }); // ⚠️ 12 v1.6 (QA) R3-07 (4): the food's ready time (the panel says "ready"), not the door time
      // ⚠️ 12 v1.6 (QA R3-07, owner D-23): a held pay-first order is not sent yet — "D8 sent" once the payment closes
      if (!mustPay) shellRef.current.toasts.show({ text: fill(t('dl.sent'), { d: r?.delivery?.token_label ?? t('order.delivery') }), tone: 'ok' });
      return;
    }
    if (andPay && outcome.kind === 'queued') setPay(null);
    if (outcome.kind === 'sent') {
      announceCompIt(payload, frozen);
      const r = outcome.result;
      const rest = await chain(r?.seating_id);
      // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-32): the Sent dialog lists the naan round held with it (not when it came back)
      setSend({
        kind: 'sent',
        result: r,
        cart: frozen,
        updated: r === undefined ? null : timeUpdated(config, frozen, before, r),
        zone_empty: r === undefined ? [] : zoneEmpty(config, frozen, r),
        ...(after.length > 0 && rest.lines.length === 0 ? { held: { lines: after, after: true } } : {}),
      });
      setCart(rest);
    } else if (outcome.kind === 'queued') {
      // lane T (27a2): a queued comp-it round is announced too; the prompt waits for its ItemAdded frame
      announceCompIt(payload, frozen, { queued: true });
      const rest = await chain(undefined, outcome.entry_id);
      // ⚠️ 02b v1.0.47 DN-B51: "Not sent yet" offers Send again (the queued entry, the same command id)
      queuedSend.current = outcome.logged === true ? null : { entry_id: outcome.entry_id, cart: frozen };
      setSend(outcome.logged === true ? { kind: 'queued', logged: true } : { kind: 'queued' });
      setCart(rest);
    } else if (outcome.kind === 'day_not_open') {
      sending.current = false;
      setSend(null);
      restore();
      setDayClosed(true);
    } else {
      // refused: the cart is kept; the reason by its code
      sending.current = false;
      setSend(null);
      restore();
      // ⚠️ 05 v1.0.54 R5-1: the bill was paid meanwhile — "This bill was paid — round not added" + Discard / Start a new bill
      if (outcome.kind === 'refused' && outcome.error.code === 'BILL_NOT_OPEN' && outcome.error.details['state'] === 'closed') {
        setPaidRefused(true);
        return;
      }
      shellRef.current.toasts.show({ text: refusalText(config, outcome, shellRef.current.clock.utcOffsetMs), tone: 'warn' });
      if (outcome.kind === 'refused' && outcome.error.code === 'TABLE_SEATING_CHANGED') setSeatReload((n) => n + 1);
      // a line refusal: the preview runs again so the line shows its problem (B05 / B07)
      else if (target !== null) preview.set(toEtaDraft(frozen, target));
    }
  };
  const heldLabel = () => `${t('held.round')} · ${seat?.name ?? ''}`;
  // ⚠️ 02b v1.0.42 DN-G7 (§3.12): a held round of these lines on the bill (Hold again; a Send with only After-karahi
  // lines): held → out of the cart; refused → they stay, "not sent · <reason>"
  const holdLines = async (lines: CartLineModel[], bill_order_id: string | undefined) => {
    if (sending.current || target === null || lines.length === 0) return;
    sending.current = true;
    const held = await sendHeldLines(shellRef.current.enqueue, heldPayload(lines, target, newUlid(), bill_order_id), heldLabel(), lines, undefined, cartSumOf(config, { lines }, unitOf, seat?.name ?? ''));
    sending.current = false;
    const keys = new Map((held.kind === 'not_sent' ? held.lines : lines).map((l) => [l.key, l]));
    setCart((c) => ({ ...c, lines: held.kind === 'not_sent' ? c.lines.map((l) => keys.get(l.key) ?? l) : c.lines.filter((l) => !keys.has(l.key)) }));
    if (held.kind === 'not_sent') shellRef.current.toasts.show({ text: fill(t('dn.c.not_sent'), { why: notSentWhy(config, held.lines[0]!.not_sent!) }), tone: 'warn' });
    else shellRef.current.toasts.show(held.kind === 'sent' ? { text: t('held.on_bill'), tone: 'ok' } : { text: t('held.queued'), tone: 'info' });
  };
  const notSentLines = cart.lines.filter((l) => l.not_sent !== undefined);
  const notSentBill = seat?.bill_order_id ?? notSentLines.find((l) => l.not_sent?.bill_order_id !== undefined)?.not_sent?.bill_order_id;
  const notSent =
    order_type !== 'dine_in' || notSentLines.length === 0
      ? undefined
      : {
          // Hold again only while the seating has an open bill
          canHold: !freeT && seat?.paid !== true && notSentBill !== undefined && !notSentLines.some((l) => l.not_sent?.code === 'BILL_NOT_OPEN'),
          onDiscard: () => (cartFrozen() ? undefined : setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.not_sent === undefined) }))),
          onHold: () => void holdLines(notSentLines, notSentBill),
          // Send now: a plain round, after the confirm — never un-held without that tap
          onSendNow: () => {
            if (cartFrozen()) return;
            const next = { ...cart, lines: cart.lines.map((l) => (l.not_sent === undefined ? l : plainOf(l))) };
            setCart(next);
            void onSend({ cart: next });
          },
        };
  // ⚠️ 02b v1.0.42 §3.12, §8 DN-2 (02a v1.1.14 DN-G2; [H-1], D1-42): the FREE table's first Send — SubmitOrder
  // { open_table } online only; its command_id and frozen payload are stored with the draft before it is sent and resent
  // unchanged until the hub answers (never queued, never a second round or seating); then the screen is the seating's
  /** the free table's reads (no command): its seating now, and that seating's order ids */
  const freeReads = (): Pick<OpenTableDeps, 'seatingOf' | 'ordersOf'> => {
    const sh = shellRef.current;
    return {
      seatingOf: async (table_id) => {
        const map = await answerWithin(sh.tables.tableMap()); // ⚠️ DN-B51: never an endless "Checking…"
        const tile = map.ok ? map.data.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.table_id === table_id) : undefined;
        const g = tile === undefined || tile.state === 'NEEDS_CLEANING' ? undefined : tile.guest;
        return {
          seating_id: tile?.seating_id ?? null,
          holder: tile?.holder?.name ?? null,
          ...(g === undefined || tile?.holder == null ? {} : { guest: { holder_id: tile.holder.staff_id, name: g.name, items: g.items } }),
        };
      },
      ordersOf: async (seating_id) => {
        const r = await answerWithin(sh.orders.seatingOrders(seating_id));
        return r.ok ? r.data.orders.map((o) => o.order_id) : [];
      },
    };
  };
  // hostile H-4: the kept send's check reads THROW on no answer (freeReads reads one as "nothing there")
  keptOnHubRef.current = (kept) => {
    const sh = shellRef.current;
    return keptIsOnHub(
      {
        seatingOf: async (table_id) => {
          const map = await answerWithin(sh.tables.tableMap());
          if (!map.ok) throw new Error('no answer');
          const tile = map.data.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.table_id === table_id);
          return { seating_id: tile?.seating_id ?? null, holder: tile?.holder?.name ?? null };
        },
        ordersOf: async (seating_id) => {
          const r = await answerWithin(sh.orders.seatingOrders(seating_id));
          if (!r.ok) throw new Error('no answer');
          return r.data.orders.map((o) => o.order_id);
        },
      },
      kept,
    );
  };
  const sendFree = async () => {
    setBack(null); // ⚠️ 02b QA19-29
    const kept = inflightRef.current;
    if (sending.current || target === null || seat === null || (kept === null && (roundNow.lines.length === 0 || !canSend || problems.size > 0)) || dayNotOpen) return;
    sending.current = true;
    setUnsentBack(false); // hostile H-6: the banner goes only once the send really starts
    const frozen = cart;
    // ⚠️ 02b v1.0.42 DN-G7 (§3.12): the table opens with the round; the After-karahi lines follow as a held round on the
    // new seating once it is accepted (the stored in-flight payload is the round alone)
    const after = splitAfterKarahi(frozen).after;
    let first = kept?.payload ?? null;
    const before = body;
    const name = seat.name;
    const sub = [name, fill(t('cart.items'), { n: String(count) })].join(' · ');
    setSend({ kind: 'sending', sub });
    const sh = shellRef.current;
    const outcome = await sendOpenTable(
      {
        online: () => shellRef.current.online,
        newCommandId: newUlid,
        persist: async (x) => {
          inflightRef.current = x;
          setInflight(x);
          if (staffId === null) return;
          await drafts.put({ draft_id: draftId.current, device_id: deviceId, staff_id: staffId, order_type, ...draftKeys(), cart: frozen, ...draftSum(), updated_at: Math.floor(sh.clock.nowMs()), held: false, ...(x === null ? {} : { inflight: x }) });
        },
        // ⚠️ 02b v1.0.47 DN-B51 (QA13-2): each send waits ≤ SEND_ANSWER_MS for the hub, then reads as no answer
        submit: (payload, o) => answerWithin(sh.orders.submitOrder(payload, o)),
        onUnsure: () => setSend({ kind: 'checking', sub }),
        ...freeReads(),
      },
      kept,
      () => (first = freezeSubmit(splitAfterKarahi(frozen).now, target, newUlid())),
      cartSumOf(config, splitAfterKarahi(frozen).now, unitOf, name),
    ).catch(() => null);
    sending.current = false;
    if (outcome !== null && outcome.kind === 'needs_hub' && outcome.tried === true) {
      // ⚠️ 02b v1.0.47 DN-B51 (QA13-2): sent, re-checked, no answer — "Not sent · Send again" on top (never under an
      // overlay); the cart stays frozen with its ids, Send again resends exactly them
      setSend({ kind: 'not_sent', sub });
      return;
    }
    if (outcome === null || outcome.kind === 'needs_hub') {
      // the hub did not answer: the cart stays frozen with its ids — "Send again" resends exactly them
      setSend(null);
      sh.toasts.show({ text: fill(t('dn.send.needs_hub'), { c: name }), sub: t('dn.send.needs_hub_p'), tone: 'warn' });
      return;
    }
    if (outcome.kind === 'sent') {
      const r = outcome.result;
      sayPricesChanged(sh.toasts, outcome.cart_sum, r); // 20 P-12: not through the queue
      leaving.current = true;
      sending.current = true; // the sent dialog: no edit of this cart
      setSend({ kind: 'sent', result: r, cart: frozen, updated: r === undefined ? null : timeUpdated(config, frozen, before, r), zone_empty: r === undefined ? [] : zoneEmpty(config, frozen, r) });
      setCart(EMPTY_CART);
      const seating = outcome.seating_id ?? undefined;
      if (seating !== undefined && freeT) setFreeSeated({ table_id: id, seating_id: seating }); // ⚠️ DN-B54 (QA14-26)
      const held =
        after.length === 0 || first === null
          ? null
          : seating === undefined
            ? { kind: 'not_sent' as const, lines: markNotSent(after, { code: 'TABLE_SEATING_CHANGED', bill_order_id: first.order_id }) }
            : await sendHeldLines(sh.enqueue, chainedHeldPayload(first, seating, after, newUlid()), `${t('held.round')} · ${name}`, after, undefined, cartSumOf(config, { lines: after }, unitOf, name));
      await drafts.remove(draftId.current).catch(() => undefined);
      // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-32): once the naan round is held, the Sent dialog lists it
      if (held !== null && held.kind !== 'not_sent') setSend((v) => (v !== null && v.kind === 'sent' ? { ...v, held: { lines: after, after: true } } : v));
      if (held?.kind === 'not_sent') {
        // its lines wait on the seating's own draft (the seating's order screen), "not sent"
        sh.toasts.show({ text: fill(t('dn.c.not_sent'), { why: notSentWhy(config, held.lines[0]!.not_sent!) }), tone: 'warn' });
        if (staffId !== null)
          await drafts
            .put({
              draft_id: seating === undefined ? draftId.current : newUlid(),
              device_id: deviceId,
              staff_id: staffId,
              order_type,
              ...(seating === undefined ? draftKeys() : { seating_id: seating, table_id: id }),
              cart: { lines: held.lines },
              updated_at: Math.floor(sh.clock.nowMs()),
              held: false,
            })
            .catch(() => undefined);
      }
      return;
    }
    setSend(null);
    if (outcome.kind === 'day_not_open') return setDayClosed(true);
    if (outcome.kind === 'taken') {
      const g = outcome.guest;
      setFreeInfo((f) => ({ floor_name: f?.floor_name ?? null, taken: { who: outcome.holder, holder: g?.holder_id ?? null, seating_id: g?.seating_id ?? null, guest: g ?? null } }));
      setSeatReload((n) => n + 1); // 02q H-5: whose it is, and a guest's order there
      if (g !== undefined) return; // 02q H-5: the guest sent first; the line at the cart says it, nobody "just seated" it
      sh.toasts.show({ text: outcome.holder === null ? fill(t('dn.send.taken_anon'), { c: name }) : fill(t('dn.send.taken'), { who: outcome.holder, c: name }), sub: t('dn.send.taken_p'), tone: 'warn' });
      return;
    }
    const code = outcome.error.code;
    if (code === 'TABLE_NEEDS_CLEANING') return sh.toasts.show({ text: fill(t('dn.send.cleaning'), { c: name }), sub: t('dn.send.taken_p'), tone: 'warn' });
    sh.toasts.show({ text: refusalText(config, outcome, sh.clock.utcOffsetMs), tone: 'warn' });
    preview.set(toEtaDraft(splitAfterKarahi(frozen).now, target));
  };
  sendFreeRef.current = sendFree;
  sendKeys.current = (andPay: boolean) => {
    if (sheet !== null || openToken !== null || pay !== null || send !== null || guard.pending !== null) return;
    // ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): a key the screen will not send by says why
    if (andPay && !canPay) return shell.toasts.show({ text: t(order_type === 'delivery' ? 'send.key_pay_first_only' : 'send.key_no_pay'), tone: 'warn' });
    if (andPay && !shell.online) return shell.toasts.show({ text: t('c.queued_pay'), tone: 'warn' });
    // ⚠️ 12 v1.6 (QA) R3-07 (3): a blacklisted delivery pays first — F9 (Send · pay later) sends nothing (the hub refuses
    // it, 409 DELIVERY_PREPAID_ONLY) and says so (R3-22 (2): it said nothing)
    if (!andPay && deliveryPayFirst) return shell.toasts.show({ text: t(errorKey('DELIVERY_PREPAID_ONLY')), tone: 'warn' });
    // ⚠️ 02b v1.0.34 QR4-10 (owner 2026-11-29 QA-R4, cash desk B12): a keyboard Send leaves the search empty and
    // unfocused, so the next "/" focuses it again (never typed into it)
    setQuery('');
    setSel(0);
    if (document.activeElement === searchRef.current) searchRef.current?.blur();
    void onSend({ pay: andPay });
  };
  // 02b-TK C2-1: a takeaway goes back to the Takeaway tab (the order screen with a fresh cart), not the open-orders list
  const goBack = () => navigate(backTo);
  // Hold (02-S08): the draft stays on this device, held for this person; the screen goes back — on the Takeaway tab it
  // stays, with a fresh cart on a new draft (02b-TK C2-1)
  const onHold = async (to?: string, onDevice = false) => {
    if (sending.current || staffId === null || cart.lines.length === 0) return;
    // ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): a round for an EXISTING open bill (a table with orders, a parking
    // car) is held on the hub — on the bill, counted, not sent to the kitchen; queued like any command when offline. A
    // table with no bill yet (and a takeaway) stays a device draft below.
    if (!onDevice && target !== null && !dayNotOpen && ((order_type === 'dine_in' && !freeT && seat !== null && seat.round > 1) || order_type === 'parking')) {
      const done = await holdOnBill(to);
      if (done) return;
    }
    leaving.current = true;
    await drafts
      .put({
        draft_id: draftId.current,
        device_id: deviceId,
        staff_id: staffId,
        order_type,
        ...draftKeys(),
        cart,
        ...draftSum(),
        updated_at: Math.floor(shellRef.current.clock.nowMs()),
        held: true,
        ...(inflightRef.current === null ? {} : { inflight: inflightRef.current }),
      })
      .catch(() => undefined);
    if (to === undefined && home) {
      nextDraft();
      setCart(EMPTY_CART);
      setBack(null);
      leaving.current = false;
      setHeldTick((n) => n + 1);
      return;
    }
    if (to === undefined) goBack();
    else navigate(to);
  };
  /** ⚠️ 02b v1.0.38 S6b: SubmitOrder { hold } — true when the round is handled (held, queued, or refused on a paid bill);
   *  false = no bill on the hub yet (state none): the caller keeps it as a device draft */
  const holdOnBill = async (to?: string): Promise<boolean> => {
    if (target === null) return false;
    sending.current = true;
    const frozen = cart;
    const payload = freezeSubmit(frozen, target, newUlid(), { hold: true, ...(seat?.bill_order_id === undefined ? {} : { bill_order_id: seat.bill_order_id }) });
    const label = `${t('held.round')} · ${order_type === 'dine_in' ? (seat?.name ?? '') : (frozen.parking?.car_number ?? '')}`;
    const outcome = await sendOrder(shellRef.current.enqueue, payload, label, undefined, cartSumOf(config, frozen, unitOf, order_type === 'dine_in' ? (seat?.name ?? '') : (frozen.parking?.car_number ?? ''))).catch(() => null);
    sending.current = false;
    if (outcome === null) {
      shellRef.current.toasts.show({ text: t('send.failed'), tone: 'warn' });
      return true;
    }
    if (outcome.kind === 'refused' && outcome.error.code === 'BILL_NOT_OPEN' && outcome.error.details['state'] === 'none') return false;
    if (outcome.kind === 'refused' && outcome.error.code === 'BILL_NOT_OPEN') {
      // the bill was paid: never a round on it, never a second bill — the cart stays for a normal Send or Throw away
      shellRef.current.toasts.show({ text: t('held.bill_paid'), tone: 'warn' });
      setPaidRefused(true); // ⚠️ 05 v1.0.54 R5-1: Discard / Start a new bill
      return true;
    }
    if (outcome.kind === 'refused' || outcome.kind === 'needs_hub' || outcome.kind === 'day_not_open') {
      shellRef.current.toasts.show({ text: outcome.kind === 'refused' ? refusalText(config, outcome, shellRef.current.clock.utcOffsetMs) : t('send.failed'), tone: 'warn' });
      return true;
    }
    leaving.current = true;
    await drafts.remove(draftId.current).catch(() => undefined);
    setCart(EMPTY_CART);
    shellRef.current.toasts.show(outcome.kind === 'sent' ? { text: t('held.on_bill'), tone: 'ok' } : { text: t('held.queued'), tone: 'info' });
    if (to === undefined) goBack();
    else navigate(to);
    return true;
  };
  // the leave guard's Throw away: the draft goes, then the person goes where they were going
  // ⚠️ 02b v1.0.40 S6b-6 (R6-2): once the waiter chose on this screen, the round's queue-log copy (a refused replay of
  // this seating) is settled too — never a second notice for the same round
  const settleQueued = () => {
    const q = queueOf(shellRef.current.enqueue);
    if (q === null || order_type !== 'dine_in') return;
    for (const e of paidRefusals(q.log())) if (seatingOf(e) === id) void q.discard(e.entry_id).catch(() => undefined);
  };
  const onDiscard = async (to: string) => {
    if (cartFrozen()) return;
    leaving.current = true;
    setCart(EMPTY_CART);
    await drafts.remove(draftId.current).catch(() => undefined);
    navigate(to);
  };
  // ⚠️ 02b v1.0.48 DN-B53 (QA14-7): Discard drops the kept send (its ids and the cart; nothing is sent) and goes back
  const discardKept = async () => {
    // hostile H-4: read again first — on the hub meanwhile → Sent (its stored answer), no answer → "Not sure", kept
    if ((await checkKept()) !== 'not_sent') return;
    inflightRef.current = null;
    setInflight(null);
    setUnsentBack(false);
    void onDiscard(backTo);
  };
  // ⚠️ 02a v1.1.14 §8 (DN-10, frame OrderRefused): the table was given to someone else while this cart has lines — the
  // dialog in place of the banner; Keep as held keeps it on this tablet (a device hold: never a round on their bill)
  const holderChanged = lostTo;
  const refusedOpen = holderChanged !== null && cart.lines.length > 0 && refusedOff !== holderChanged;
  const refusedView = !refusedOpen ? null : (
    <OrderRefused
      table={seat?.name ?? holderChanged.table}
      who={holderChanged.holder_name}
      items={count}
      canSend={holderChanged.can_send}
      sheet={shell.phone || shell.portrait}
      onClose={() => setRefusedOff(holderChanged)}
      onKeep={() => {
        setRefusedOff(holderChanged);
        void onHold(backTo, true);
      }}
      onSendTo={() => {
        setRefusedOff(holderChanged);
        void onSend();
      }}
    />
  );
  const leaveView =
    guard.pending === null ? null : (
      <LeaveGuard
        items={String(count)}
        money={total === null ? '—' : money(total)}
        sheet={shell.phone || shell.portrait}
        {...(order_type !== 'dine_in' || seat === null
          ? {}
          : {
              text: {
                title: fill(t('dn.l.title'), { c: seat.name }),
                body: fill(t(freeT ? 'dn.l.body' : 'dn.l.body_seated'), { n: String(count), m: total === null ? '—' : money(total) }),
                hold: fill(t('dn.l.hold'), { c: seat.name }),
                stay: t('dn.l.stay'),
                discard: t('dn.l.discard'),
              },
            })}
        onStay={guard.clear}
        onHold={() => {
          const to = guard.pending!;
          guard.clear();
          // 02b-TK A2 item 2: F2 on the Takeaway tab asked with this route: Hold it = Hold (a fresh cart here)
          void onHold(to === here ? undefined : to);
        }}
        onDiscard={() => {
          const to = guard.pending!;
          guard.clear();
          if (to === here) return void (sending.current ? undefined : setCart(EMPTY_CART));
          void onDiscard(to);
        }}
      />
    );
  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5 / D2-25; hostile H-9): "Table changed" never dead-ends — Back to the floor (the cart
  // stays in Held), and when the route's table has an open seating now, "Open T1's order" takes the cart there
  const backToFloor = () => (cart.lines.length > 0 ? void onHold(backTo, true) : navigate(backTo));
  const openCurrent = async (to: { table_id: string; name: string; open: string | null } | null = changedAt) => {
    if (opening.current) return; // a second tap would add the lines twice
    opening.current = true;
    try {
      await carryTo(to);
    } finally {
      opening.current = false;
    }
  };
  const carryTo = async (to: { table_id: string; name: string; open: string | null } | null) => {
    if (to === null || to.open === null || staffId === null || cartFrozen()) return;
    let seating = to.open;
    if (shellRef.current.online) {
      const opened = await shellRef.current.tables.openTable({ table_id: to.table_id, seating_id: to.open });
      if (!opened.ok) return void shellRef.current.toasts.show({ text: t(tableErrorKey(opened.error)), tone: 'warn' });
      seating = opened.data.seating_id;
    }
    leaving.current = true;
    const lines = cartRef.current.lines;
    if (lines.length > 0) {
      const now = Math.floor(shellRef.current.clock.nowMs());
      // one open draft per seating: lines already started there get these added (as Resume does)
      const all = await drafts.list(deviceId, staffId).catch(() => [] as Draft[]);
      const other = all.find((x) => !x.held && x.order_type === 'dine_in' && x.free_table !== true && x.seating_id === seating && x.draft_id !== draftId.current);
      const into = other === undefined ? null : toCart(other.cart, newUlid);
      if (other !== undefined && into !== null) {
        const { food_minor: said, ...kin } = other;
        const mine = totalRef.current;
        const kept = await drafts.put({ ...kin, ...(said === undefined || mine === null ? {} : { food_minor: said + mine }), cart: { ...into, lines: [...into.lines, ...lines] }, updated_at: now }).then(
          () => true,
          () => false,
        );
        if (!kept) {
          // the cart stays where it is
          leaving.current = false;
          return void shellRef.current.toasts.show({ text: t('errors.UNKNOWN'), tone: 'warn' });
        }
        await drafts.remove(draftId.current).catch(() => undefined);
      } else
        await drafts
          .put({ draft_id: draftId.current, device_id: deviceId, staff_id: staffId, order_type: 'dine_in', seating_id: seating, table_id: to.table_id, table_name: to.name, cart: cartRef.current, ...draftSum(), updated_at: now, held: false })
          .catch(() => undefined);
    }
    navigate(orderHref('dine_in', seating, floor ?? null, to.table_id));
  };
  // QA P4-30: while "1 order not sent" waits for Resume or Discard the cart is empty: "Add to it" would leave that order behind
  const joinActs = !mayJoin || heldHere !== null ? null : (
    <span className="cart__acts" data-guest-table="">
      <button type="button" className="btn btn--primary" data-add-to-guests="" onClick={() => void openCurrent({ table_id: id, name: seat?.name ?? '', open: joinable!.seating_id })}>
        {t('dn.send.guest_add')}
      </button>
    </span>
  );
  const changedActs = !dineMissing ? joinActs : (
    <span className="cart__acts" data-table-changed="">
      {changedAt !== null && changedAt.open !== null && (
        <button type="button" className="btn" data-open-current="" onClick={() => void openCurrent()}>
          {fill(t('dn.changed.open'), { c: changedAt.name })}
        </button>
      )}
      <button type="button" className="btn btn--primary" data-back-floor="" onClick={backToFloor}>
        {t('dn.changed.back')}
      </button>
    </span>
  );
  const compItLine = cart.lines.find((l) => l.comp_it === true);
  const compItInfo = () => fill(t('compit.cart_info'), { item: config.items.find((i) => i.item_id === compItLine?.item_id)?.name ?? '', table: seat?.name ?? '' });
  // 02b-TK C2-3 (frame TokenAddItems): adding to a sent token says so and its primary is "Add to token 53"
  // ⚠️ 12 v1.6 §8 (QA item 9): adding to an open delivery says which one — its D-label, the caller, the door time
  const addingTo = tkScreen ? (cart.adds_to ?? null) : null;
  const addingToken = addingTo === null ? '' : addingTo.token === null ? '—' : order_type === 'delivery' ? `D${addingTo.token}` : nameWithDay(String(addingTo.token), addingTo.from_date);
  const addingOpen = addingTo === null || deliveryCard.kind !== 'card' ? undefined : deliveryCard.card.open_deliveries?.find((o) => o.order_id === addingTo.order_id);
  // ⚠️ L-CLIENT-6b item 4 (frame TokenAddItems "Add to token 53 · Rs 390"): the amount on the primary
  // ⚠️ 02a v1.1.14 §8 (DN-7): the dine-in Send names the table ("Send to G5"); a free table's Send in flight is "Send again"
  const primary =
    addingTo !== null
      ? `${order_type === 'delivery' ? fill(t('dl.qa.add_to'), { d: addingToken }) : `${t('c.add_to')} ${addingToken}`}${total !== null && cart.lines.length > 0 ? ` · ${money(total)}` : ''}`
      : order_type !== 'dine_in' || seat === null
        ? undefined
        : inflight !== null
          ? t('dn.send.retry')
          : fill(t('dn.c.send_to'), { c: seat.name });
  const adding = addingTo !== null && addingInfo.current?.root === addingTo.order_id ? addingInfo.current : null;
  // 02b-TK C3-2 (05 §6.3; R6): the cart of an addition prints the sent token's check bill (a restored draft: its root's)
  const checkOrder = addingTo === null ? null : addingNewest.current?.root === addingTo.order_id ? addingNewest.current.newest : addingTo.order_id;
  // ⚠️ 02b-TK L-CLIENT-3 item 1 (05 v1.0.35 §6.3a, §8; 02b v1.0.25 §8 OR-5 / R6; D9; 05 #60h): a takeaway / parking cart
  // with unsent lines → PrintCartCheckBill { draft } (an addition: `adds_to_order_id`, the root as Send names it); greyed
  // on a parking cart without its car number (R2-m-7). An addition cart before any line keeps the sent token's action:
  // Print check bill while money is due, Print receipt again once paid (SentTokenPrint).
  const checkBill =
    order_type !== 'dine_in' && cart.lines.length > 0 && target !== null ? (
      shell.permissions.allowed('take-order') ? (
        <CartCheckBill
          draft={{ ...toEtaDraft(cart, target), ...(addingTo === null ? {} : { adds_to_order_id: addingTo.order_id }) }}
          names={{ items: config.items, deals: config.deals, lines: cart.lines }}
          off={order_type === 'parking' && (cart.parking?.car_number ?? '') === ''}
          onLine={(key) => setOpenKey(key)}
        />
      ) : undefined
    ) : checkOrder !== null && cart.lines.length === 0 ? (
      <SentTokenPrint key={checkOrder} order_id={checkOrder} />
    ) : undefined;
  const setServe = (mode: ServeMode) => (cartFrozen() ? undefined : setCart((c) => ({ ...c, serve_mode: mode })));
  // 02b-TK A2 item 5b: the lines ready now — a ready item, or a stock item served at once (stock_time_ms 0, in stock:
  // the tile's "Now", 02b-tk C3-3) — named in cart order; null unless the order also has a kitchen line
  const readyNowNames = (() => {
    const isNow = (item_id: string | undefined) => {
      const item = item_id === undefined ? undefined : config.items.find((i) => i.item_id === item_id);
      if (item === undefined) return false;
      const left = inputs?.stock.available(item.item_id) ?? null;
      return item.is_ready_item || (item.stock_time_ms === 0 && left !== null && left >= 1);
    };
    const now = cart.lines.filter((l) => l.deal_id === undefined && isNow(l.item_id));
    if (now.length === 0 || now.length === cart.lines.length) return null;
    return [...new Set(now.map((l) => config.items.find((i) => i.item_id === l.item_id)!.name))];
  })();
  const cartProps = {
    primary,
    config,
    utcOffsetMs,
    round: order_type === 'dine_in' ? (seat?.round ?? null) : null,
    newBill: order_type === 'dine_in' && seat?.paid === true, // ⚠️ 02b v1.0.62 DN-B86: the paid seating's next round
    count,
    groups,
    total_minor: total,
    typePrices: typePricesText(menuNow, order_type),
    ready_by: ready,
    // ⚠️ 02b-TK L-CLIENT-5 item 1 (frame PickupLater `.tk-readyby--later`): a pickup's Ready by is "Kitchen times it for"
    readyLater: order_type === 'takeaway' && cart.pickup !== undefined,
    offline: !shell.online,
    note: cart.order_note,
    // ⚠️ 02b v1.0.26 §8 (owner 2026-11-28, QA BUG-5; 03a v1.2.12 PK-2): the kitchen cannot make the asked pickup — say
    // so before Send; the order keeps the asked pickup (PQ-1)
    // ⚠️ 02b v1.0.33 QR3-5 (QA-R3): an invalid pickup (Send waits) never reads "Times will be set when sent"
    pickupBad: order_type === 'takeaway' && cart.pickup !== undefined && (pickupProblem !== null || pickupPassed(cart.pickup, shell.clock.nowMs())),
    pickupLate: order_type === 'takeaway' && cart.pickup !== undefined && ready !== null && ready > cart.pickup.at_ms ? { can_ms: ready, asked_ms: cart.pickup.at_ms } : null,
    problems: problems.size,
    canSend,
    blocked,
    blockedActs: changedActs,
    unitOf,
    actions,
    onNote: () => (cartFrozen() ? undefined : setSheet({ kind: 'order_note' })),
    onHold: () => void onHold(),
    onSend: () => void onSend(),
    pay: canPay ? { online: shell.online, onSendPay: () => void onSend({ pay: true }), payOnly: deliveryPayFirst } : undefined,
    checkBill,
    holdKey: tkScreen && shell.device.type === 'cashier_kiosk' && !shell.phone && !shell.portrait,
    // 02b-TK A2 item 3 (frame HomeRush): ×2 ×4 ×6 ×8 on the open line
    // ⚠️ 02a v1.1.14 §8 (DN-7): and on the dine-in cart
    qchips: order_type !== 'parking',
    day: dayNotOpen ? <DayNotStarted mode={startDayMode(shell.permissions)} /> : null,
    info: cart.lines.find((l) => l.comp_it === true) === undefined ? null : compItInfo(),
    // ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): the naan note; a refused held round's Discard / Hold again / Send now
    afterNote: order_type === 'dine_in' && cart.lines.some((l) => l.after_karahi === true && l.not_sent === undefined),
    notSent,
    // 02b v1.0.21 §8 (STAB-5, owner option C): the order switch; a line override in its edit sheet wins. 02b-TK A2
    // item 5b (frame ServeChoice): a takeaway asks the plain question instead, and only when something is ready now
    // and something comes from the kitchen
    // ⚠️ 02a v1.1.14 §8 (DN-7): a dine-in cart asks one plain "Drinks first?" in place of the switch
    serve: order_type !== 'parking' ? undefined : { state: serveState(cart, config), onSet: setServe },
    serveChoice:
      readyNowNames === null || order_type === 'parking' ? null : order_type === 'dine_in' ? (
        <DrinksFirst ready_by={ready} utcOffsetMs={utcOffsetMs} state={serveState(cart, config)} onSet={setServe} />
      ) : (
        <ServeChoice now={readyNowNames} ready_by={ready} utcOffsetMs={utcOffsetMs} state={serveState(cart, config)} onSet={setServe} />
      ),
  };
  const deliveryCfg = order_type === 'delivery' ? (config?.delivery ?? null) : null;
  // ⚠️ 12 v1.5 DR-14 + read-back: the kitchen part (eta-preview's ready − now), the area's ride, the door time (asked, or
  // soonest = ready + ride)
  const rideMs = deliveryCfg?.areas.find((a) => a.area_id === cart.delivery?.area_id)?.travel_ms ?? null;
  const nowMs = shell.clock.nowMs();
  const deliveryPromise =
    rideMs === null ? null : { kitchen_ms: ready === null ? null : Math.max(0, ready - nowMs), ride_ms: rideMs, door_ms: cart.pickup?.at_ms ?? (ready === null ? null : ready + rideMs) };
  // ⚠️ 12 v1.5 DR-11 (12-Q40 (1)): the caller's waiting delivery takes this cart's items as an addition (#1
  // adds_to_order_id; its own delivery block is not sent)
  const addToDelivery = (order_id: string) => {
    if (sending.current) return;
    const od = deliveryCard.kind === 'card' ? deliveryCard.card.open_deliveries?.find((o) => o.order_id === order_id) : undefined;
    const token = od === undefined ? null : Number(/^D(\d+)/.exec(od.token_label)?.[1] ?? NaN);
    setCart((c) => ({ ...c, adds_to: { order_id, token: token === null || Number.isNaN(token) ? null : token } }));
  };
  // ⚠️ 12 v1.6 §8 (QA, owner 2026-12-20; frames OrderRegular, OrderReadBack): on the kiosk the address part is a
  // column of its own beside the menu (with Ordered before), once the phone is typed; the cart keeps the caller, the pay
  // plan, the read-back and the total with Send
  const addressColumn = order_type === 'delivery' && railVariant === 'column' && cart.adds_to === undefined;
  // ⚠️ 12 v1.6 §8 (QA item 2): the read-back names every line with its quantity
  const readBackLines = cart.lines.map((l) => {
    if (l.deal_id !== undefined) return { qty: l.quantity ?? 1, name: config.deals.find((x) => x.deal_id === l.deal_id)?.name ?? '' };
    const item = config.items.find((i) => i.item_id === l.item_id);
    const v = item?.variant_name ?? null;
    return { qty: l.quantity, name: item === undefined ? '' : v !== null && !item.name.includes(v) ? `${item.name} ${v}` : item.name, ...(item === undefined ? {} : { sale_unit: item.sale_unit }) };
  });
  const deliveryPanelOf = (part: 'all' | 'address' | 'order') =>
    deliveryCfg === null ? null : (
        <DeliveryPanel
          part={part}
          paused={pausedAreas}
          lines={readBackLines}
          value={cart.delivery ?? DELIVERY_START}
          cfg={deliveryCfg}
          card={deliveryCard}
          items_minor={total ?? 0}
          due_minor={deliveryDueNow?.due_minor}
          utcOffsetMs={utcOffsetMs}
          dateText={(ms) => shortDate(ms, utcOffsetMs)}
          disabled={sending.current}
          onChange={setDelivery}
          onAskCash={permit.ask === undefined ? undefined : () => void permit.ask?.()}
          onTakeBack={permit.takeBack === undefined ? undefined : () => void permit.takeBack?.()}
          onAddTo={(order_id) => addToDelivery(order_id)}
          promise={deliveryPromise}
          rush={readRushOverride(DELIVERY_RUSH_KEY) === true}
          timeText={(ms) => timeText(ms, utcOffsetMs)}
        />
    );
  const deliveryPanel =
    order_type !== 'delivery' || deliveryCfg === null || cart.adds_to !== undefined ? null : (
      <>
        {deliveryPanelOf(addressColumn ? 'order' : 'all')}
        {!hubLive && (
          <p className="fld__e" role="status" data-delivery-offline="">
            {t('dl.offline')}
          </p>
        )}
      </>
    );
  // ⚠️ 12 v1.5 DR-12 + 02b v1.0.25 §6.18b: Repeat an old order — the visit's on-menu lines into the cart (today's prices)
  const pastOrders = (phone: string | undefined) =>
    config === null ? null : (
      <PastOrders
        phone={phone}
        api={shell.api}
        allowed={shell.permissions.allowed('view-customer-contact')}
        config={config}
        disabled={sending.current}
        dateText={(ms) => shortDate(ms, utcOffsetMs)}
        newKey={newUlid}
        onRepeat={(lines) => {
          if (cartFrozen()) return;
          const isPiece = (id: string) => unitOf(id) === 'piece';
          setCart((c) => clampPieces(lines.reduce((acc, l) => addLine(acc, l, isPiece), c), unitOf));
        }}
      />
    );
  const customer =
    order_type === 'delivery' ? (
      <>
        {deliveryPanel}
        {cart.adds_to === undefined && !addressColumn && pastOrders(cart.delivery?.phone)}
        {/* ⚠️ 12 v1.4 §8 "deliver at": the takeaway time row; its time is the door time (deliver_at_ms) */}
        {cart.adds_to === undefined && (
          <PickupRow
            value={cart.pickup}
            nowMs={() => shellRef.current.clock.nowMs()}
            utcOffsetMs={utcOffsetMs}
            bounds={null}
            problem={null}
            disabled={sending.current}
            title="dl.deliver_at"
            nowLabel="dl.soonest"
            onChange={(next) => {
              if (sending.current) return;
              setCart((c) => {
                const { pickup: _drop, ...rest } = c;
                void _drop;
                return next === undefined ? rest : { ...rest, pickup: next };
              });
            }}
          />
        )}
      </>
    ) : order_type !== 'takeaway' ? null : (
      <>
        {/* ⚠️ L-CLIENT-6b item 4 (frame TokenAddItems): an addition goes on the token's customer — no empty name / phone */}
        {addingTo === null && <CustomerRow
          value={cart.takeaway}
          disabled={sending.current}
          compact={dense}
          onChange={(next) => {
            if (sending.current) return; // the cart is frozen while it is sent
            setCart((c) => {
              const { takeaway: _drop, ...rest } = c;
              void _drop;
              return next === undefined ? rest : { ...rest, takeaway: next };
            });
          }}
        />}
        {addingTo === null && pastOrders(cart.takeaway?.phone)}
        {/* ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §8 Phone and pickup, R4; frame PickupLater): Now / +15 / +30 / +45 / Time… */}
        <PickupRow
          value={cart.pickup}
          nowMs={() => shellRef.current.clock.nowMs()}
          utcOffsetMs={utcOffsetMs}
          bounds={pickupBounds.current}
          problem={cart.pickup === undefined ? null : pickupProblem}
          disabled={sending.current}
          onChange={(next) => {
            if (sending.current) return;
            setCart((c) => {
              const { pickup: _drop, ...rest } = c;
              void _drop;
              return next === undefined ? rest : { ...rest, pickup: next };
            });
          }}
        />
      </>
    );
  const keepDraft = () => navigate(backTo);

  // ------------------------------------------------------------------------- 02b-TK A2 item 2: keyboard speed mode
  // (frame KeyboardMode; MAPPING TK-S02): "/" focuses the search, typing on the bare screen goes to it (never from the
  // name / phone field or any other field), a number prefix is the quantity ("4n" Enter = 4 naan), ↑ / ↓ choose, Enter
  // adds, Esc clears the search; Esc on the screen closes the token view; F2 new takeaway, F4 Hold. F8 / F9 above.
  const kiosk = shell.device.type === 'cashier_kiosk' && !shell.phone && !shell.portrait;
  const orderable = (e: KeyEntry) => (e.kind === 'deal' ? inputs === null || dealAvailability(e.id, inputs).orderable : avail(e.id).orderable);
  const suggestions = keyed === null ? [] : keyed.filter(orderable).slice(0, 3);
  const qty = keyQuery.qty ?? 1;
  const chosen = Math.min(sel, Math.max(0, suggestions.length - 1));
  const addKey = (e: KeyEntry) => {
    setQuery('');
    setSel(0);
    if (sending.current) return;
    // ⚠️ 05 v1.0.72 QA14-1: a sheet opened from "4n" starts at the typed quantity (Enter, Enter adds 4), never at 1
    const typed = keyQuery.qty === null ? {} : { qty };
    if (e.kind === 'deal') return setSheet({ kind: 'deal', deal_id: e.id, ...typed });
    const item = config.items.find((i) => i.item_id === e.id);
    if (item === undefined) return;
    // the variant is already chosen by the search: a sheet only for options, weight or a non-piece unit
    if (item.modifier_group_ids.length > 0 || item.requires_weighing || unitOf(item.item_id) !== 'piece') return setSheet({ kind: 'item', item_id: item.item_id, from_zone: false, ...typed });
    // QR4-2: the typed quantity over 99, or a merge that meets 99, says "Max 99" by the line
    let hit = keyQuery.over === true;
    let next = cart;
    const cap = capOf(item.item_id);
    for (let n = 0; n < qty; n += 1) {
      const more = addTap(next, item.item_id, newKey);
      if (more === next) {
        hit = true;
        break;
      }
      if (cap !== null && kitchenUnits(more, item.item_id, zoneCovered(more, () => null)) > cap) break;
      next = more;
    }
    setCart(next);
    if (hit) noteMax(next.lines.find((l) => l.item_id === item.item_id && l.quantity === MAX_LINE_QTY && l.options.length === 0)?.key);
  };
  const overlay = sheet !== null || pay !== null || send !== null || guard.pending !== null || newOrder !== null || refusedOpen;
  const newTakeaway = () => {
    if (!home) return navigate('/takeaway'); // the leave guard asks on the way if the cart has lines
    setOpenToken(null);
    if (cart.lines.length > 0) return guard.ask(here);
    if (cart.adds_to !== undefined) setCart(EMPTY_CART);
    searchRef.current?.focus();
  };
  keysRef.current = (e: KeyboardEvent) => {
    // ⚠️ 05 v1.0.81 QA21-33: Ctrl+A on the screen (no field, no layer over it) selects the search's text, never the page
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.defaultPrevented && e.key.toLowerCase() === 'a' && tkScreen) {
      const at = e.target instanceof Element ? e.target : null;
      if (!editable(at) && !overlay && searchRef.current !== null && (at === null || at === document.body || (rootRef.current?.contains(at) ?? false))) {
        e.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const target = e.target instanceof Element ? e.target : null;
    // another layer (a dialog, a menu, the lock) or another part of the page owns this key
    if (target?.closest('[role="dialog"]:not(.tk-drawer), [role="menu"], [role="alertdialog"], .idle') != null) return;
    // ⚠️ 02b v1.0.30 QK-5 (BUG-21): "/" focuses the search from anywhere on the page that is not a field (a top-bar
    // tab just clicked, a rail row), the token drawer open or not; other keys only on the screen itself
    // ⚠️ 02b v1.0.41 QA7-6b (lead R7-6, supersedes v1.0.33 QR3-4): never from a text box — the phone field and a
    // quantity box type their "/" like any other field
    // ⚠️ 02b v1.0.34 QR4-10 (B12): and in the empty search itself ("/" is never an item's first letter)
    if (e.key === '/' && (!editable(target) || (target !== null && target === searchRef.current && searchRef.current.value === '')) && !overlay && searchRef.current !== null) {
      e.preventDefault();
      return searchRef.current.focus();
    }
    if (target !== null && target !== document.body && !(rootRef.current?.contains(target) ?? false)) return;
    if (e.key === 'Escape') {
      if (target === searchRef.current || openToken === null || overlay) return;
      e.preventDefault();
      return setOpenToken(null);
    }
    if (e.key === 'F3' && order_type === 'delivery') {
      e.preventDefault();
      return overlay ? undefined : navigate(backTo);
    }
    if (e.key === 'F4' || e.key === 'F2') {
      e.preventDefault();
      if (overlay) return;
      if (e.key === 'F2' && order_type === 'delivery') return;
      // ⚠️ 05a v1.0.12 OT-1 (02a-DINE U2): a dine-in-only device starts no takeaway
      if (e.key === 'F2') return dineOnlyDevice ? undefined : newTakeaway();
      if (openToken === null && cart.lines.length > 0) void onHold();
      return;
    }
    if (editable(target) || overlay || openToken !== null || searchRef.current === null) return;
    if (e.key === '/') {
      e.preventDefault();
      return searchRef.current.focus();
    }
    if ([...e.key].length !== 1 || e.key === ' ') return;
    e.preventDefault();
    searchRef.current.focus();
    setQuery((v) => v + e.key);
    setSel(0);
  };
  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!tkScreen) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSel(Math.max(0, Math.min(suggestions.length - 1, chosen + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      const pick = suggestions[chosen];
      if (pick === undefined) return;
      e.preventDefault();
      addKey(pick);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setQuery('');
      setSel(0);
      e.currentTarget.blur();
    }
  };
  const kbd = (k: string) => (
    <span className="tk-kbd" dir="ltr">
      {k}
    </span>
  );
  const menu = (
    <section className="menu">
      <div className="tk-ksearch">
        <label className="search" role="search">
          <Ico name="search" /> {/* ⚠️ 02b QA19-27: never an eye */}
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder={t(tkScreen ? 'm.search' : 'menu.search')}
            aria-label={t(tkScreen ? 'm.search' : 'menu.search')}
            onChange={(e) => {
              setQuery(e.target.value);
              setSel(0);
            }}
            onKeyDown={onSearchKey}
          />
          {tkScreen && kiosk && kbd('/')}
        </label>
        {/* ⚠️ 02b v1.0.30 QK-7, v1.0.33 QR3-4 (BUG-24): "999n" adds 99 and says so — for any quantity over 99 ("999" with
            no suggestion yet too), outside the suggestion list */}
        {keyQuery.over === true && (
          <div className="tk-hint c-warn tk-maxq" role="status" data-max-qty="">
            {fill(t('m.max_qty'), { n: String(MAX_KEY_QTY) })}
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="tk-sugg" role="listbox" aria-label={t('m.search')}>
            {suggestions.map((e, i) => (
              <div
                key={e.id}
                role="option"
                aria-selected={i === chosen}
                className={i === chosen ? 'tk-sugg__r is-sel' : 'tk-sugg__r'}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  addKey(e);
                }}
              >
                {/* L-CLIENT-6a (frame KeyboardMode): each suggestion with its tile's placeholder */}
                <TilePlaceholder category={catOf(e.kind === 'deal' ? (config.deals.find((d) => d.deal_id === e.id)?.category_id ?? '') : (config.items.find((i) => i.item_id === e.id)?.category_id ?? ''))} />
                <b>
                  <span className="num" dir="ltr">
                    {qty}×
                  </span>{' '}
                  {e.name}
                </b>
                <span className="muted" dir="ltr">
                  {money(e.price_minor * qty)}
                </span>
                {kbd(i === chosen ? 'Enter' : '↓')}
              </div>
            ))}
            <div className="tk-hint">
              {kbd('4n')} = {t('m.hint_qty')} · {kbd('hk')} = {t('m.hint_initials')} · {kbd('Enter')} {t('m.hint_add')} · {kbd('Esc')} {t('m.hint_clear')}
            </div>
          </div>
        )}
      </div>
      {/* L-CLIENT-6a item 2 (frames HomeKiosk, HomeRush): the takeaway's sections are a chip row on every device */}
      {(tkScreen || shell.phone || shell.portrait) && <MenuPills categories={rail} current={current} onPick={setCategory} />}
      <MenuTiles
        tiles={tiles}
        onTap={onTap}
        tk={tk}
        rush={dense}
        wait={tkScreen ? (shell.online ? 'live' : 'offline') : undefined}
      />
      {tkScreen && kiosk && (
        <div className="tk-hint">
          {/* ⚠️ 12 v1.6 §8 (QA): a delivery has no F2 (a new delivery starts from the board); F3 opens the board */}
          {kbd('/')} {t('m.keys')}: {kbd('4n')} {kbd('Enter')} · {order_type === 'delivery' ? <>{kbd('F3')} {t('dl.qa.board')}</> : <>{kbd('F2')} {t('ctx.new')}</>} ·{' '}
          {/* ⚠️ 12 v1.6 (QA R3-07 (2)): the hints say what the keys do — a pay-first delivery that must pay (R3-07 (3)) F8
              only; cash at the door F9 Send (F8 Send & pay is pay-first only, §8 canPay) */}
          {canPay && (
            <>
              {kbd('F8')} {t('c.send_pay')} · {!deliveryPayFirst && <>{kbd('F9')} {t('c.send_later')} · </>}
              {deliveryPayFirst && ' '}
            </>
          )}
          {!canPay && order_type === 'delivery' && (
            <>
              {kbd('F9')} {t('cart.send_short')} ·{' '}
            </>
          )}
          {kbd('Esc')} {t('shell.back')}
        </div>
      )}
    </section>
  );
  // ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): an old local round for a table whose bill is now paid is never
  // attached: the order taker discards it or starts a new bill (a normal Send)
  // ⚠️ 05 v1.0.54 R5-1: also after the hub refused a Send / Hold because the bill was paid meanwhile
  const paidNotice = cart.lines.length > 0 && (paidRefused || (order_type === 'dine_in' && restoredDraft && seat?.paid === true && !paidNoticeOff));
  // hostile H-4: offline the read cannot run — "Not sure it was sent" (Send = the same ids, D32; no Discard)
  const keptShown: KeptCheck | 'checking' = !shell.online && keptCheck === 'checking' ? 'unsure' : keptCheck;
  const banners = (
    <>
      {!shell.online && <OfflineBar variant="order" freeTable={freeT} />}
      {/* ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR): a send kept after "Not sent" waits for a tap — never sent by reopening */}
      {unsentBack && inflight !== null && send === null && (
        <div className="tk-banner tk-banner--warn" role="alert" data-unsent={keptShown}>
          <Ico name="warn" />
          <span className="grow">
            {t(keptShown === 'not_sent' ? 'dn.send.unsent_back' : keptShown === 'unsure' ? 'dn.send.unsent_unsure' : 'dn.send.unsent_checking')}
          </span>
          {keptShown === 'not_sent' && (
            <button type="button" className="btn btn--lg" onClick={() => void discardKept()}>
              {t('held.discard')}
            </button>
          )}
          {keptShown === 'unsure' && shell.online && (
            <button type="button" className="btn btn--lg" onClick={() => void checkKept()}>
              {t('dn.send.unsent_retry')}
            </button>
          )}
          {keptShown !== 'checking' && (
            <button type="button" className="btn btn--lg btn--pri" onClick={() => void sendFree()}>
              {t('dn.send.unsent_send')}
            </button>
          )}
        </div>
      )}
      {heldHere !== null && (
        <div className="tk-banner tk-banner--warn" role="alert" data-held-here={heldHere.draft_id}>
          <Ico name="warn" />
          <span className="grow">{t('dn.send.unsent_back')}</span>
          <button type="button" className="btn btn--lg" onClick={() => void discardHeld()}>
            {t('held.discard')}
          </button>
          <button type="button" className="btn btn--lg btn--pri" onClick={() => void resumeHeld()}>
            {t('held.resume')}
          </button>
        </div>
      )}
      {paidNotice && (
        <div className="tk-banner tk-banner--warn" role="alert" data-held-paid>
          <Ico name="warn" />
          <span className="grow">{t('held.bill_paid')}</span>
          <button type="button" className="btn btn--lg" onClick={() => (settleQueued(), void onDiscard(seat === null ? '/tables' : tableHref(seat.ref.table_id, id)))}>
            {t('held.discard')}
          </button>
          <button
            type="button"
            className="btn btn--lg btn--pri"
            onClick={() => {
              setPaidNoticeOff(true);
              // ⚠️ 05 v1.0.54 R5-1: after a refusal "Start a new bill" sends this round as a new bill — the only way one is made
              if (paidRefused) {
                setPaidRefused(false);
                settleQueued(); // ⚠️ 02b v1.0.40 S6b-6
                void onSend({ newBill: true });
              }
            }}
          >
            {t('held.new_bill')}
          </button>
        </div>
      )}
      {/* ⚠️ 05 v1.0.54 R5-1 (QA5-1): the hub releases the lock on Paid; while "This bill was paid" shows, its floating
          release banner ("Keep as draft") is not drawn over the notice's Discard / Start a new bill.
          ⚠️ 02b QA19-5: nor with nothing in the cart (a queued round sent on reconnect): "kept as a draft" would be false */}
      {order_type === 'dine_in' && !refusedOpen && !(paidNotice && lock.banner !== null && RELEASED.has(lock.banner.kind)) && !(cart.lines.length === 0 && lock.banner !== null && (lock.banner.kind === 'released_by' || lock.banner.kind === 'released_ttl')) && <LockBanner state={lock.banner} onKeepDraft={keepDraft} />}
      {addingTo !== null && (
        <div className="tk-banner tk-banner--adding" role="status">
          <Ico name="repeat" />
          <span>
            {addingBanner(order_type)} <b dir={addingTo.from_date === undefined ? 'ltr' : 'auto'}>{addingToken}</b>
            {adding?.name != null && seeContact && (
              <>
                {' · '}
                <b>
                  <bdi>{adding.name}</bdi>
                </b>
              </>
            )}
            {adding !== null && <> · {t(adding.paid ? 'q.paid' : 'q.due')}</>}
            {order_type === 'delivery' && deliveryWho !== null && (
              <>
                {' · '}
                <b data-adding-who="">
                  <bdi>{deliveryWho}</bdi>
                </b>
              </>
            )}
            {order_type === 'delivery' && addingOpen !== undefined && <> · {fill(t('dl.v15.door_by'), { time: timeText(addingOpen.promised_at, utcOffsetMs) })}</>}
            {/* frame TokenAddItems "Ready by #53: 1:31 PM → 1:33 PM": the token's time before and with these items */}
            {adding?.promise_ms != null && ready !== null && ready > adding.promise_ms && (
              <small className="tk-banner__delta">
                {fill(t('c.add_delta'), { token: tokenLabel(addingToken) })}{' '}
                <span dir="ltr" className="num">
                  {timeText(adding.promise_ms, utcOffsetMs)} → {timeText(ready, utcOffsetMs)}
                </span>
              </small>
            )}
          </span>
          <button
            type="button"
            className="tk-btn"
            onClick={() =>
              setCart((c) => {
                const { adds_to: _drop, ...rest } = c;
                void _drop;
                return rest;
              })
            }
          >
            {t('common.cancel')}
          </button>
        </div>
      )}
    </>
  );
  // 26c: the sheet a tile, Edit or Order note asked for
  const closeSheet = () => setSheet(null);
  const onAdd = (line: CartModel['lines'][number]) => {
    // ⚠️ 02b v1.0.48 DN-B55 (QA14 NIT): a new piece line the same as one in the cart is one more on that line
    const isPiece = (id: string) => unitOf(id) === 'piece';
    const into = cart.lines.some((l) => l.key === line.key) ? undefined : mergeInto(cart, line, isPiece);
    // QR4-2: a sheet's piece line or deal holds at most 99 (hostile H-12: a merged line counts its sum)
    const units = line.quantity === null ? null : line.quantity + (into?.quantity ?? 0);
    if (units !== null && qtyOver(units) && (line.deal_id !== undefined || (line.item_id !== undefined && isPiece(line.item_id)))) noteMax(into?.key ?? line.key);
    setCart((c) => clampPieces(c.lines.some((l) => l.key === line.key) ? replaceLine(c, line) : addLine(c, line, isPiece), unitOf));
    setSheet(null);
  };
  const sheetAsBottom = shell.phone || shell.portrait;
  let sheetView: ReactNode = null;
  if (sheet !== null && sheetTargetPresent(sheet, config, cart)) {
    const editing = sheet.kind === 'edit' ? (cart.lines.find((l) => l.key === sheet.key) ?? null) : null;
    const variantsOf = (item_id: string) => {
      const item = config.items.find((i) => i.item_id === item_id);
      if (item?.variant_group_id == null) return [item_id];
      return config.items.filter((i) => i.variant_group_id === item.variant_group_id).sort((a, b) => a.sort_order - b.sort_order).map((i) => i.item_id);
    };
    // 02b-TK C1-4: an edited line's sheet offers Remove (Save changes is the sheets' primary)
    const onRemove = editing === null ? {} : { onRemove: () => (setCart((c) => removeLine(c, editing.key)), setSheet(null)) };
    // ⚠️ 02b-TK L-CLIENT-6b item 3: the takeaway screen's sheets as the frames draw them (ItemSheet, DealSheet)
    const common = { config, inputs, dayOpen: !dayNotOpen, unitOf, sheet: sheetAsBottom, newKey, onAdd, onClose: closeSheet, ...onRemove, ...(tkScreen ? { look: 'tk' as const } : {}) };
    // O15: what is left for this line once the cart's other lines of the item are counted
    const sheetCap = (item_id: string) => {
      const cap = capOf(item_id);
      if (cap === null) return null;
      const mine = editing?.item_id === item_id ? (editing.quantity ?? 0) : 0;
      return Math.max(0, cap - (unitsOf(cart, item_id) - mine));
    };
    if (sheet.kind === 'order_note')
      sheetView = (
        <NoteSheet
          title={t('note.order_title')}
          max={ORDER_NOTE_MAX}
          initial={cart.order_note}
          sheet={sheetAsBottom}
          onSave={(note) => {
            setCart((c) => {
              const { order_note: _drop, ...rest } = c;
              void _drop;
              return note === undefined ? rest : { ...rest, order_note: note };
            });
            setSheet(null);
          }}
          onClose={closeSheet}
        />
      );
    else if (sheet.kind === 'deal' || editing?.deal_id !== undefined)
      sheetView = <DealSheet {...common} deal_id={sheet.kind === 'deal' ? sheet.deal_id : editing!.deal_id!} initial={editing} {...(sheet.kind === 'deal' && sheet.qty !== undefined ? { start_qty: sheet.qty } : {})} onNotice={(text) => shell.toasts.show({ text, tone: 'warn' })} />;
    else if (sheet.kind === 'variants')
      sheetView = (
        <OptionsSheet
          {...common}
          item_ids={config.items.filter((i) => i.variant_group_id === sheet.variant_group_id).sort((a, b) => a.sort_order - b.sort_order).map((i) => i.item_id)}
          initial={null}
          {...(sheet.item_id === undefined ? {} : { start_item_id: sheet.item_id })}
          capOf={sheetCap}
        />
      );
    else if (sheet.kind === 'item') sheetView = <OptionsSheet {...common} item_ids={[sheet.item_id]} initial={null} from_zone={sheet.from_zone} {...(sheet.qty === undefined ? {} : { start_qty: sheet.qty })} capOf={sheetCap} />;
    else if (editing?.item_id !== undefined) sheetView = <OptionsSheet {...common} item_ids={variantsOf(editing.item_id)} initial={editing} capOf={sheetCap} />;
  }

  const sendView =
    send === null ? null : (
      <SendDialog
        view={send}
        {...(order_type === 'delivery' ? { who: sentWho.current } : {})}
        config={config}
        order_type={order_type}
        utcOffsetMs={utcOffsetMs}
        title={order_type === 'dine_in' ? (seat?.name ?? null) : null}
        sheet={shell.phone || shell.portrait}
        onDone={() => {
          if (send.kind === 'sending' || send.kind === 'checking') return;
          leaving.current = true;
          sending.current = false;
          setSend(null);
          goBack();
        }}
        onNew={() => {
          sending.current = false;
          setSend(null);
          // ⚠️ 12 v1.4 §8: New delivery opens a fresh delivery draft at once (its details are typed on this screen)
          if (order_type === 'delivery') {
            if (staffId === null) return;
            void startOrder({ drafts, device_id: deviceId, staff_id: staffId, order_type: 'delivery', details: { delivery: DELIVERY_START }, nowMs: Math.floor(shellRef.current.clock.nowMs()) }).then((href) => {
              leaving.current = true;
              navigate(href);
            });
            return;
          }
          setNewOrder(order_type === 'parking' ? 'parking' : 'takeaway');
        }}
        // ⚠️ 02b v1.0.47 DN-B51 (QA13-2): Send again — the free table's kept ids, or the queued entry (same command id)
        onSendAgain={() => {
          if (send.kind === 'not_sent') {
            setSend(null);
            void sendFree();
          } else if (send.kind === 'queued') void sendQueuedAgain();
        }}
        onKeep={() => setSend(null)}
      />
    );
  const newOrderView = newOrder === null ? null : <NewOrderSheet initial={newOrder} onClose={() => setNewOrder(null)} />;

  const draftBack =
    back === null ? null : (
      <div className="abns">
        <div className="abn abn--info c-info" role="alert">
          <Ring size={56} pct={null} tone="info">
            <Ico name="info" />
          </Ring>
          <div className="ac__body">
            <div className="ac__title">
              <b>{t('draft.back')}</b>
            </div>
            <div className="ac__det">{fill(t('draft.kept_since'), { time: timeText(back, utcOffsetMs) })}</div>
          </div>
          <button type="button" className="btn btn--tone c-info" onClick={() => setBack(null)}>
            {t('draft.ok')}
          </button>
        </div>
      </div>
    );

  if (shell.phone || shell.portrait) {
    return (
      <div className={tkScreen ? 'col grow order order--phone order--tk-phone' : 'col grow order order--phone'} dir={ur ? 'rtl' : 'ltr'} ref={rootRef}>
        {order_type === 'delivery' && <PausedAreasFeed onChange={setPausedAreas} />}
        {banners}
        <div className="ptabs">
          <button type="button" aria-pressed={tab === 'menu'} onClick={() => setTab('menu')}>
            {t('order.tab.menu')}
          </button>
          <button type="button" aria-pressed={tab === 'cart'} onClick={() => setTab('cart')}>
            {t('order.tab.cart')} <span className="n num">{count}</span>
          </button>
          {book !== null && (
            <button type="button" aria-pressed={tab === 'queue'} onClick={() => setTab('queue')}>
              {t('q.tab')}
            </button>
          )}
        </div>
        {blocked !== null && (
          <div className="msg cart__msg c-warn" role="alert">
            <Ico name="warn" />
            <span>{blocked}</span>
            {changedActs}
          </div>
        )}
        {cartProps.info !== null && (
          <div className="msg cart__msg c-info" role="status">
            <Ico name="info" />
            <span>{cartProps.info}</span>
          </div>
        )}
        <div className="ph-body">
          {tab === 'queue' && book !== null ? (
            queueRail(railVariant)
          ) : tab === 'menu' ? (
            menu
          ) : (
            <>
              {customer}
              {/* ⚠️ 02b v1.0.62 DN-B86 (QA25T-18): the phone / portrait cart (no header) says "New bill · Round n" too */}
              {cartProps.newBill && cartProps.round !== null && (
                <div className="msg cart__msg c-info" role="status" data-new-bill="">
                  <Ico name="info" />
                  <span>{`${t('cart.title_new_bill')} · ${fill(t('order.round'), { n: String(cartProps.round) })}`}</span>
                </div>
              )}
              <TypePrices text={cartProps.typePrices} />
              <CartList config={config} unitOf={unitOf} utcOffsetMs={utcOffsetMs} groups={groups} actions={actions} qchips={order_type !== 'parking'} phoneTakeaway={book !== null} notSent={notSent} asked={order_type === 'dine_in' && cartProps.serveChoice != null} />
              {/* ⚠️ 02a v1.1.14 §8 (DN-7, frame OrderCart P): the dine-in cart sheet asks "Drinks first?" and shows its note (D1-18) */}
              {order_type === 'dine_in' && cart.lines.length > 0 && cartProps.serveChoice}
              {order_type === 'dine_in' && cart.order_note !== undefined && (
                <div className="tk-note tk-note--set" data-note="">
                  <Ico name="note" />
                  <span className="tk-note__t" dir="auto">
                    {cart.order_note}
                  </span>
                </div>
              )}
              {checkBill}
            </>
          )}
        </div>
        {cartProps.day}
        {!dayNotOpen && tab !== 'queue' && <SendBar phoneTakeaway={book !== null} count={count} total_minor={order_type === 'delivery' && cart.adds_to === undefined ? (deliveryDueNow?.due_minor ?? null) : total} ready_by={ready} utcOffsetMs={utcOffsetMs} problems={problems.size} canSend={canSend} primary={primary} pay={cartProps.pay} onSend={() => void onSend()} {...(book === null ? { onHold: cartProps.onHold } : {})} />}
        {draftBack}
        {sheetView}
        {sendView}
        {newOrderView}
        {leaveView}
        {refusedView}
        {tokenView}
        {payView(true)}
        {undoToast}
      </div>
    );
  }
  return (
    <div className="col grow order" dir={ur ? 'rtl' : 'ltr'} ref={rootRef}>
      {order_type === 'delivery' && <PausedAreasFeed onChange={setPausedAreas} />}
      {banners}
      <div className={['osc', tkScreen && 'osc--tk', order_type === 'delivery' && 'osc--dl', dense && 'osc--rush', tabletTakeaway && 'osc--tk-tablet'].filter(Boolean).join(' ')}>
        {/* 02b-TK C2-1 (frames HomeKiosk, QueueTablet): kiosk queue rail | menu | cart; a tablet's ready strip over the menu */}
        {railVariant === 'column' && queueRail('column')}
        {addressColumn && cart.delivery?.phone !== undefined && (
          <aside className="tk-q dl-addr" data-address-column="">
            <div className="tk-q__scroll">
              {deliveryPanelOf('address')}
              {pastOrders(cart.delivery.phone)}
            </div>
          </aside>
        )}
        {!tkScreen && <MenuRail categories={rail} current={current} onPick={setCategory} />}
        {tabletTakeaway ? (
          <div className="tk-mid">
            {queueRail('strip')}
            {menu}
          </div>
        ) : (
          menu
        )}
        <Cart {...cartProps} customer={customer} overlay={payView(false)} itemsLabel={tkScreen} {...(order_type === 'delivery' && cart.adds_to === undefined ? { deliveryLine: { charge_minor: deliveryCharge, due: deliveryDueNow } } : {})} />
      </div>
      {draftBack}
      {sheetView}
      {sendView}
      {newOrderView}
      {leaveView}
      {refusedView}
      {tokenView}
      {undoToast}
    </div>
  );
}

/** ⚠️ 02b v1.0.51 DN-B58 (QA16-7): the socket's last `tables` catch-up part, when it is a map */
function lastMap(live: LiveBus): TableMapBody | null {
  const part = live.part('tables') as Partial<TableMapBody> | undefined;
  return part !== undefined && part !== null && Array.isArray(part.floors) ? (part as TableMapBody) : null;
}
