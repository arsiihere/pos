import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '../../../../app/router';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import { useShell, type Shell } from '../../shell/hooks';
import type { LiveBus, LiveMessage } from '../../shell/live';
import { tableHref } from '../../shell/routes';
import type { CatchUpOrder, OpenOrder, OrdersCatchUp } from '../contracts';
import { OpenOrdersRow, type RowFacts } from './OpenOrdersRow';
import { useDrafts } from '../drafts/drafts-context';
import { heldDineHref, heldDineMine, useHeldMine } from '../order-screen/held-list';
import { toCart } from '../send/send';
import { cartCount } from '../order-screen/cart';
import { createStockMirror } from '../live/stock-mirror';
import { newUlid } from '../../../../app/ulid';
import type { Draft } from '../contracts';
import { NewOrderSheet } from '../new-order/NewOrderSheet';

// 02b v1.0.11 §8 Open orders, §6.16 (inventory 02-S07; frames OpenOrdersKiosk, OpenOrdersAbandoned, OpenOrdersPhone),
// #/orders: takeaway by token, parking by plate; Ready n/m; "from <date>"; by promise. The Abandoned tab is for
// managers (branch-scope force-release-table-lock; a caller outside it asking `abandoned` is a 403, §6.16).
// Q-6: refetched once (debounced) on any order frame, stage frames included; no Refresh line, "Updated {time}" only
// while offline. Q-9: who placed it and a dine-in row's table come from the hub row (H4) or, until it lands, from
// the catch-up `placed_by` id + staff-roster and the map tile; the customer's name only from what the kiosk / the
// placer receives (catch-up, OrderContactSet).

export const REFETCH_MS = 250;

/**
 * Order frames (02b §6.19) plus the kitchen stage frames Q-6 registers for staff sockets: each refreshes open views.
 * ⚠️ 02b v1.0.16 (05 row Q-2, G-26): OrdersUnbilled joins (a reopened bill's order is open again). LineCompRemoved is
 * left out as LineComped is (a comp changes no open-orders row); 05's OrdersCarriedOver too (it changes no row; the
 * close that keeps the order open changes nothing either).
 */
const ORDER_FRAMES = new Set([
  'OrderPlaced',
  'ItemAdded',
  'OrderLinesAdded',
  'ItemRemoved',
  'ItemVoided',
  'ItemServed',
  'ItemReturned',
  'ItemsReleased',
  'OrderBoosted',
  'OrderCancelled',
  'OrderLinesMoved', // 21 §4
  'OrderEmptied',
  'OrderFoodServed',
  'OrderFoodCleared',
  'OrdersBilled',
  'OrdersUnbilled',
  'OpenOrderBillChanged', // 02b v1.0.25 §6.19 (R3-M-8): a takeaway / parking due or approval changed (ids only)
  'UnpaidHandoverApproved', // 02b v1.0.25 §6.19 (OR-7, R3-M-8; D2): a manager approved one named order's unpaid hand-over
  'LineWeightSet',
  'ItemStarted',
  'BranchConfigApplied', // ⚠️ 23 v0.2 E-13: a dish's late times
  'ItemDone',
  'ItemDoneUndone',
  'FireDispatched',
]);

/** Q-5 / Q-6: one `refetch()` per burst of order frames, a catch-up, a reconnect or the page becoming visible. */
export function useLiveRefetch(live: LiveBus, refetch: () => void, frames: ReadonlySet<string> = ORDER_FRAMES): void {
  const ref = useRef(refetch);
  ref.current = refetch;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        ref.current();
      }, REFETCH_MS);
    };
    const off = live.subscribe((m: LiveMessage) => {
      if (m.kind === 'event' ? frames.has(m.event.event_type) : true) later();
    });
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [live, frames]);
}

type Filter = 'all' | 'takeaway' | 'parking' | 'abandoned';

const byPromise = (a: OpenOrder, b: OpenOrder) => (a.promise_ms ?? Infinity) - (b.promise_ms ?? Infinity) || a.placed_at - b.placed_at;

function isManager(shell: Shell): boolean {
  return shell.permissions.allowed('force-release-table-lock') && shell.permissions.scope('force-release-table-lock') === 'branch';
}

/**
 * ⚠️ 05 v1.0.68 QA11 NIT: the last list this device read (kept for the page's life, keyed by the manager scope and by the list) — an
 * offline tablet opening Orders shows the last known orders with "Updated <time>", never an empty list
 */
let lastKnown: { manager: boolean; dineOnly: boolean; rows: OpenOrder[]; at: number } | null = null;

/** The open-orders list with its filter (#/orders; the takeaway rail's All orders, 02b-TK C2-1). */
export function OpenOrdersCard({ type, onNewCar }: { type?: 'dine_in'; onNewCar?: () => void } = {}) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const manager = isManager(shell);
  // ⚠️ 02a-DINE DN-G1 client half (lane U1a; CHANGES O-1): on a Dine-in-only device Open orders lists dine-in rows only
  // (no Takeaway / Parking tab or row); elsewhere it stays the takeaway / parking list
  // ⚠️ 02b v1.0.45 DN-B46 (QA2 D2-19): the Dine in floor's Open orders (`/orders?type=dine_in`) is the same dine-in list
  const dineOnly = type === 'dine_in' || (shell.screens !== undefined && shell.screens.length === 1 && shell.screens[0] === 'dine_in');
  const [filter, setFilter] = useState<Filter>('all');
  const known = lastKnown !== null && lastKnown.manager === manager && lastKnown.dineOnly === dineOnly ? lastKnown : null;
  const [rows, setRows] = useState<OpenOrder[] | null>(known?.rows ?? null);
  const [failed, setFailed] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(known?.at ?? null);
  const [contacts, setContacts] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [placers, setPlacers] = useState<ReadonlyMap<string, string>>(new Map());
  const [roster, setRoster] = useState<ReadonlyMap<string, string>>(new Map());
  // ⚠️ 02a v1.1.33 DN-102 (QA25T-10): this person's held dine-in drafts on this device are open orders too (listed first)
  const drafts = useDrafts();
  const heldMine = useHeldMine(drafts, shell.device.id, shell.me?.staff_id ?? null);
  const heldRows = heldDineMine(heldMine.list, shell.me?.staff_id ?? null);
  const mirror = useMemo(() => createStockMirror({ live: shell.live, snapshot: () => shell.config.snapshot(), hubNow: () => shell.clock.nowMs() }), [shell.live, shell.config, shell.clock]);
  useEffect(() => () => mirror.dispose(), [mirror]);
  const [tableNames, setTableNames] = useState<{ byId: ReadonlyMap<string, string>; bySeating: ReadonlyMap<string, { name: string; table_id: string; primary: boolean }> } | null>(null);

  // customer names and the catch-up's placer ids: what this device was sent (kiosk and placer only, O17)
  useEffect(() => {
    const seed = (part: unknown) => {
      const orders: CatchUpOrder[] = (part as Partial<OrdersCatchUp> | undefined)?.orders ?? [];
      setContacts((c) => new Map([...c, ...orders.filter((o) => o.customer_name !== undefined).map((o) => [o.order_id, o.customer_name ?? null] as const)]));
      setPlacers((p) => new Map([...p, ...orders.map((o) => [o.order_id, o.placed_by] as const)]));
    };
    seed(shell.live.part('orders'));
    return shell.live.subscribe((m) => {
      if (m.kind === 'catch_up') seed(m.state['orders']);
      if (m.kind === 'event' && m.event.event_type === 'OrderContactSet') {
        const p = m.event.payload as { order_id?: string; customer_name?: string | null };
        if (typeof p.order_id === 'string') setContacts((c) => new Map(c).set(p.order_id as string, p.customer_name ?? null));
      }
    });
  }, [shell.live]);

  // each read replaces the list; a reply older than the last request is dropped
  const request = useRef(0);
  const load = useCallback(async () => {
    const mine = ++request.current;
    const answer = await shellRef.current.orders.openOrders({ order_type: dineOnly ? 'dine_in' : 'all', abandoned: manager }); // ⚠️ 02b v1.0.72 OO-1
    if (mine !== request.current) return;
    if (!answer.ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setRows(answer.data.orders);
    const at = shellRef.current.clock.nowMs();
    setLoadedAt(at);
    lastKnown = { manager, dineOnly, rows: answer.data.orders, at };
  }, [manager, dineOnly]);
  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefetch(shell.live, () => void load());

  // names the hub row does not carry yet (H4 absent): the roster once, the map once for a dine-in row
  const needRoster = (rows ?? []).some((r) => r.placed_by?.name === undefined || r.placed_by.name === null);
  useEffect(() => {
    if (!needRoster || roster.size > 0) return;
    let live = true;
    void shellRef.current.api.roster().then((a) => {
      if (live && a.ok) setRoster(new Map(a.data.staff.map((s) => [s.staff_id, s.display_name])));
    });
    return () => {
      live = false;
    };
  }, [needRoster, roster.size]);
  const needTables = (rows ?? []).some((r) => r.order_type === 'dine_in');
  useEffect(() => {
    if (!needTables || tableNames !== null) return;
    let live = true;
    void shellRef.current.tables.tableMap().then((a) => {
      if (!live || !a.ok) return;
      const byId = new Map<string, string>();
      const bySeating = new Map<string, { name: string; table_id: string; primary: boolean }>();
      for (const f of a.data.floors)
        for (const z of f.zones)
          for (const tile of z.tables) {
            byId.set(tile.table_id, tile.name);
            if (tile.seating_id === null) continue;
            // ⚠️ 02b v1.0.45 DN-B45 (QA2 D2-0c): a seating is named by its primary tile — "T5 + T6" for a merged table
            const primary = tile.primary_table_id === undefined || tile.primary_table_id === null || tile.primary_table_id === tile.table_id;
            const joined = tile.joined_table_names ?? [];
            if (primary || !bySeating.has(tile.seating_id) || !bySeating.get(tile.seating_id)!.primary)
              bySeating.set(tile.seating_id, { name: joined.length > 1 ? joined.join(' + ') : tile.name, table_id: tile.table_id, primary });
          }
      setTableNames({ byId, bySeating });
    });
    return () => {
      live = false;
    };
  }, [needTables, tableNames]);

  // ⚠️ 02b v1.0.45 DN-B45 (QA2 D2-0c): a merged table appears once — dine-in rows one per seating (`table_key`), the row
  // of its earliest promise standing for it
  const perSeating = (list: OpenOrder[]): OpenOrder[] => {
    const seen = new Set<string>();
    return [...list].sort(byPromise).filter((r) => {
      if (r.order_type !== 'dine_in') return true;
      if (seen.has(r.table_key)) return false;
      seen.add(r.table_key);
      return true;
    });
  };
  const counts = useMemo(() => {
    const base = (rows ?? []).filter((r) => !dineOnly || r.order_type === 'dine_in');
    const own = perSeating(base).filter((r) => (dineOnly ? true : r.order_type !== 'dine_in'));
    return {
      all: own.length,
      takeaway: own.filter((r) => r.order_type === 'takeaway').length,
      parking: own.filter((r) => r.order_type === 'parking').length,
      abandoned: base.filter((r) => r.abandoned).length,
    };
  }, [rows, dineOnly]);
  const shown = useMemo(() => {
    const list = (rows ?? []).filter((r) => !dineOnly || r.order_type === 'dine_in');
    // the Abandoned tab stays one row per order (each untapped order is its own decision)
    const pick =
      filter === 'abandoned'
        ? list.filter((r) => r.abandoned)
        : dineOnly
          ? perSeating(list)
          : list.filter((r) => r.order_type !== 'dine_in' && (filter === 'all' || r.order_type === filter));
    return [...pick].sort(byPromise);
  }, [rows, filter, dineOnly]);
  // a manager who loses the grant while on the tab falls back to All
  const active: Filter = filter === 'abandoned' && !manager ? 'all' : filter;

  const abandonMs = shell.config.config()?.order_abandon_ms ?? null;
  const tapHours = abandonMs === null ? null : Math.max(1, Math.floor(abandonMs / 3_600_000));
  const seatingOf = (r: OpenOrder) => r.table_key.replace(/^dine_in:/, '');
  const tableOf = (r: OpenOrder): { name: string | null; table_id: string | null } => {
    // ⚠️ 02b v1.0.45 DN-B45: the seating's name on the map now ("T5 + T6"), else the row's own table
    const tile = tableNames?.bySeating.get(seatingOf(r));
    if (tile !== undefined) return { name: tile.name, table_id: typeof r.table_id === 'string' ? r.table_id : tile.table_id };
    if (typeof r.table_id === 'string') return { name: tableNames?.byId.get(r.table_id) ?? null, table_id: r.table_id };
    return { name: null, table_id: null };
  };
  const factsOf = (r: OpenOrder): RowFacts => {
    const placerId = r.placed_by?.staff_id ?? placers.get(r.order_id);
    return {
      customer: contacts.get(r.order_id) ?? null,
      placer: r.placed_by?.name ?? (placerId === undefined ? null : (roster.get(placerId) ?? null)),
      table: tableOf(r).name,
      tapHours: r.abandoned ? tapHours : null,
    };
  };
  const open = (r: OpenOrder) => {
    if (r.order_type !== 'dine_in') return navigate(`/orders/${encodeURIComponent(r.order_id)}`);
    const { table_id } = tableOf(r);
    navigate(table_id === null ? '/tables' : tableHref(table_id, seatingOf(r)));
  };

  const tabs: Array<{ id: Filter; label: string; n: number }> = [
    { id: 'all', label: t('orders.filter_all'), n: counts.all },
    ...(dineOnly
      ? []
      : [
          { id: 'takeaway' as const, label: t('order.takeaway'), n: counts.takeaway },
          { id: 'parking' as const, label: t('order.parking'), n: counts.parking },
        ]),
    ...(manager ? [{ id: 'abandoned' as const, label: t('orders.abandoned'), n: counts.abandoned }] : []),
  ];
  const list = (
    <>
      {rows === null && !failed && <p className="muted">{t('common.loading')}</p>}
      {failed && (shell.online || rows === null) && (
        <div className="msg c-danger" role="alert">
          <Ico name="warn" />
          <span>{t('orders.load_failed')}</span>
          <button type="button" className="btn" onClick={() => void load()}>
            {t('orders.retry')}
          </button>
        </div>
      )}
      {(active === 'all' || dineOnly) && heldRows.map((d) => <HeldRow key={d.draft_id} d={d} name={d.table_name ?? (d.table_id === undefined ? null : (tableNames?.byId.get(d.table_id) ?? null))} units={(id) => mirror.saleUnit(id)} />)}
      {rows !== null && shown.length === 0 && heldRows.length === 0 && <p className="muted">{t('orders.empty')}</p>}
      {shown.map((r) => (
        <OpenOrdersRow key={r.order_id} order={r} facts={factsOf(r)} utcOffsetMs={shell.clock.utcOffsetMs} onOpen={() => open(r)} />
      ))}
    </>
  );
  // ⚠️ 02b v1.0.66 QA28-1 (QA27 #29): the Parking screen starts a parking order itself ("New car order"), as the
  // Dine in floor's New order does; never only through Dine in › New order › Parking
  const newCar =
    onNewCar === undefined || dineOnly ? null : (
      <button type="button" className="tk-btn tk-btn--primary" data-new-car="" onClick={onNewCar}>
        {t('orders.new_car')}
      </button>
    );
  const offline = !shell.online && loadedAt !== null ? <span className="muted">{fill(t('tv.updated'), { time: timeText(loadedAt, shell.clock.utcOffsetMs) })}</span> : null;

  if (shell.phone)
    return (
      <>
        <div className="chipsx">
          {tabs.map((x) => (
            <button key={x.id} type="button" className="chip" aria-pressed={active === x.id} onClick={() => setFilter(x.id)}>
              {x.label} <small>{x.n}</small>
            </button>
          ))}
        </div>
        {newCar}
        {offline}
        {list}
      </>
    );
  return (
    <section className="lcard">
      <div className="lcard__h">
        <h2>{t('orders.open')}</h2>
        <span className="end">
          {newCar}
          {offline}
          <div className="on-light">
            <div className="seg" role="group" aria-label={t('orders.open')}>
              {tabs.map((x) => (
                <button key={x.id} type="button" aria-pressed={active === x.id} onClick={() => setFilter(x.id)}>
                  {x.label} <span className="n num">{x.n}</span>
                </button>
              ))}
            </div>
          </div>
        </span>
      </div>
      <div className="lcard__b">{list}</div>
    </section>
  );
}

/** ⚠️ 02a v1.1.33 DN-102 (QA25T-10): a held dine-in draft's row — "T3 · Held · not sent · 2 items"; a tap opens the
 *  table's order screen with its "1 order not sent · Resume" bar */
function HeldRow({ d, name, units }: { d: Draft; name: string | null; units: (item_id: string) => ReturnType<ReturnType<typeof createStockMirror>['saleUnit']> }) {
  const cart = toCart(d.cart, newUlid);
  const n = cart === null ? 0 : cartCount(cart, units);
  return (
    <button type="button" className="ql ql--held" data-held-row={d.draft_id} onClick={() => navigate(heldDineHref(d))}>
      <span className="ql__ic" aria-hidden="true">
        <Ico name="clock" />
      </span>
      <div>
        <b dir="auto">{fill(t('orders.held_row'), { table: name ?? t('held.dine_in') })}</b>
        <small>{fill(t('cart.items'), { n: String(n) })}</small>
      </div>
    </button>
  );
}

/** #/orders: the list on its own (tablet, phone Orders tab). */
export function OpenOrders({ type }: { type?: 'dine_in' } = {}) {
  const shell = useShell();
  const [newCar, setNewCar] = useState(false);
  const card = type === undefined ? <OpenOrdersCard {...(parkingStartable(shell.screens) ? { onNewCar: () => setNewCar(true) } : {})} /> : <OpenOrdersCard type={type} />;
  const sheet = newCar ? <NewOrderSheet initial="parking" onClose={() => setNewCar(false)} /> : null;
  if (shell.phone)
    return (
      <div className="ph-body">
        {card}
        {sheet}
      </div>
    );
  return (
    <main className="map map--one">
      {card}
      {sheet}
    </main>
  );
}

/** ⚠️ 02b v1.0.66 QA28-1: the Parking screen's list offers New car order when the device's profile has the Parking
 *  screen (no profile: the hardware's offered set stands in, as for the tabs; `#/orders` itself needs take-order). */
export function parkingStartable(screens: readonly string[] | undefined): boolean {
  return screens === undefined || screens.includes('parking');
}
