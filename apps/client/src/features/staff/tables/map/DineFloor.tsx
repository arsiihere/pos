import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { freeTapToast } from './free-tap';
import { navigate } from '../../../../app/router';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { useChoosing } from '../../shell/guests-now';
import { useShell } from '../../shell/hooks';
import { tableHref } from '../../shell/routes';
import type { KeptUnsent } from '../../orders/kept-unsent';
import { useDrafts } from '../../orders/drafts/drafts-context';
import { useHeldMine } from '../../orders/order-screen/held-list';
import { tableErrorKey } from '../errors';
import { queueOf } from '../../orders/queue/enqueue';
import { ROUND_REFUSED } from '../../orders/queue/queue';
import type { MapTile, TableMapBody } from '../contracts';
import {
  approvalsOf,
  callsOf,
  guestItemsOf,
  floorHref,
  floorSections,
  myFloors,
  needsYou,
  oneTilePerSeating,
  stateCounts,
  tileName,
  withFloor,
  zoneAssignee,
  type MapAlertRow,
  type MapFilter,
  type NeedsItem,
  type StateFilter,
} from './filters';
import { FloorLegend, NeedsList, NeedsStrip } from './FloorNeeds';
import { DnIco, FloorTile } from './FloorTile';
import { SeatPicker } from './SeatPicker';
import './styles';

// ⚠️ 02a-DINE (lane U1a; frames Floor P/L/ur, FloorRush P/L, FloorEmpty P/L, FloorOffline P/L, FloorKiosk K;
// CHANGES §1, DN-1 – DN-5, DN-20; GAPS DN-G1 client half, DN-G15, DN-G17, DN-G18 bills + clean): the Dine in floor
// on a tablet and the kiosk. One tree for both orientations (rotation re-lays out, never re-mounts: the floor filter
// lives in the route, the map keeps its scroll, an open sheet stays open):
// - the reserved banner row (Hub offline · Floor as of {t}); banners never push the map (QA D16, D1-30);
// - the floor bar: All floors + each floor (tables, a red count of Needs-you rows), Mine / Everyone, the density toggle;
// - the map: a heading per floor (and zone when there is one), one dn-t tile per seating;
// - landscape: the side column (Needs you, the legend as state filter, Held / Seat a table);
// - portrait: Needs you as a strip and the legend over the map, Mine / Everyone + Held + Seat a table in a bottom bar.
// "Seat a table" (a Dine-in-only profile) replaces New order: a picker of free tables that opens the table's sheet.
// The context slot names the screen: "Dine in · All floors · your N tables".

export interface DineFloorProps {
  alertRows: readonly MapAlertRow[];
  onNewOrder?: (() => void) | undefined;
  map: TableMapBody | null;
  /** the floor in the route (null = All floors) */
  selected: string | null;
}

const SECOND = 1_000;

/** ⚠️ 02a v1.1.23 DN-74: a restored unsent order the sign-in did not open (the person had already acted) —
 *  "<table>'s order isn't sent · Open"; Open goes to that order's screen (the cart is never lost) */
export function KeptNotice({ kept, onOpen }: { kept: KeptUnsent; onOpen(): void }) {
  return (
    <div className="dn-banner" role="status" data-kept-unsent={kept.table_id}>
      <DnIco name="send" />
      <span>{fill(t('dn.kept.notice'), { t: kept.table_name })}</span>
      <button type="button" className="btn" onClick={onOpen}>
        {t('dn.kept.open')}
      </button>
    </div>
  );
}

// Owner ruling 1 (U1a report): Mine by default on an order taker's one-screen Dine in tablet; Everyone on the kiosk and
// for a manager (branch-wide force release, as Open orders reads it). The device then keeps its last choice (local,
// per device: browser storage, never required).
const FILTER_KEY = 'pos.staff.dine_filter';

function storedFilter(deviceId: string): MapFilter | null {
  try {
    const v = window.localStorage.getItem(`${FILTER_KEY}.${deviceId}`);
    return v === 'mine' || v === 'all' ? v : null;
  } catch {
    return null;
  }
}

function storeFilter(deviceId: string, f: MapFilter): void {
  try {
    window.localStorage.setItem(`${FILTER_KEY}.${deviceId}`, f);
  } catch {
    /* private window: the default stays */
  }
}

export function DineFloor({ alertRows, onNewOrder, map, selected }: DineFloorProps) {
  const shell = useShell();
  const [filter, setFilterNow] = useState<MapFilter>(() => {
    const kioskDevice = shell.device.type === 'cashier_kiosk';
    const manager = shell.permissions.allowed('force-release-table-lock') && shell.permissions.scope('force-release-table-lock') === 'branch';
    const taker = shell.permissions.allowed('take-order');
    const oneScreenDine = shell.screens !== undefined && shell.screens.length === 1 && shell.screens[0] === 'dine_in';
    return storedFilter(shell.device.id) ?? (!kioskDevice && !manager && taker && oneScreenDine ? 'mine' : 'all');
  });
  const setFilter = (f: MapFilter) => {
    setFilterNow(f);
    storeFilter(shell.device.id, f);
  };
  const [state, setState] = useState<StateFilter>(null);
  const [dense, setDense] = useState(false);
  const [seating, setSeating] = useState(false);
  const pending = useSyncExternalStore(shell.enqueue.subscribe, () => shell.enqueue.pendingCount());
  // ⚠️ 02b QA19-34 (MAJOR): this person's held orders on this device — a kept dine-in order is "1 order not sent" on its
  // tile, and Held counts every held order and every refused round (QA19-33) waiting for a decision
  const drafts = useDrafts();
  const me = shell.me?.staff_id ?? null;
  const heldMine = useHeldMine(drafts, shell.device.id, me); // ⚠️ 02a v1.1.33 DN-102: one hook with the phone floor
  const refusedN = queueOf(shell.enqueue)?.log().filter((e) => e.state === 'log' && e.command_type === 'SubmitOrder' && ROUND_REFUSED.has(e.log_reason ?? '')).length ?? 0;
  // minutes on tiles move with the clock; this repaints only, it never reads (Q-5: no polling timer)
  const [, repaint] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const id = setInterval(repaint, 30 * SECOND);
    return () => clearInterval(id);
  }, []);
  // "Floor as of {t}": the hub time the map last changed (catch-up or a read)
  const asOfAt = useRef<{ map: TableMapBody | null; at: number }>({ map: null, at: 0 });
  if (asOfAt.current.map !== map) asOfAt.current = { map, at: shell.clock.nowMs() };

  const choosing = useChoosing(shell.live);
  const staffId = shell.me?.staff_id ?? null;
  const nowMs = shell.clock.nowMs();
  const kiosk = shell.device.type === 'cashier_kiosk';
  // ⚠️ 02a v1.1.14 DN-G18 "Floor now": a manager (branch-wide force release, as the Mine default reads a manager) on a
  // kiosk or on a device whose profile has `manager` sees every seating's rows plus the waiting approvals (information
  // only); anyone else on that device keeps their own rule (a waiter's calls, a taker's tables)
  const managerPerson = shell.permissions.allowed('force-release-table-lock') && shell.permissions.scope('force-release-table-lock') === 'branch';
  const floorNow = managerPerson && (kiosk || (shell.screens?.includes('manager') ?? false));
  const role = floorNow ? 'manager' : kiosk ? 'cashier' : shell.permissions.allowed('take-order') ? 'taker' : 'waiter';
  const canOrder = role !== 'waiter' && (role !== 'manager' || kiosk || shell.permissions.allowed('take-order'));
  const oneScreen = shell.screens !== undefined && shell.screens.length === 1 && shell.screens[0] === 'dine_in';
  const portrait = shell.portrait;
  const online = shell.online;
  const asOf = online ? null : timeText(asOfAt.current.at, shell.clock.utcOffsetMs);

  const floors = (map?.floors ?? []).filter((f) => !f.archived);
  const one = oneTilePerSeating(map);
  const tilesOf = (floor_id: string | null) =>
    (map?.floors ?? []).filter((f) => !f.archived && (floor_id === null || f.floor_id === floor_id)).flatMap((f) => f.zones.flatMap((z) => z.tables)).filter((x) => one.has(x.table_id));
  const scope = tilesOf(selected);
  // ⚠️ 02a v1.1.14 DN-G3: late from the hub's `late_min` for every reader (Q-17's slip rows replaced)
  const needsOf = (tiles: readonly MapTile[]) =>
    needsYou({ tiles, staffId, role, everyone: filter === 'all', nowMs, calls: callsOf(alertRows, tiles), guests: guestItemsOf(alertRows, tiles), approvals: role === 'manager' ? approvalsOf(alertRows, tiles) : [] });
  // ⚠️ 01d v1.3.36 QA23-3: a waiting approval this person answers here says "Tap to answer" (shell.answerHere)
  const items = needsOf(scope).map((i) => (i.kind === 'approval' && i.alert_id !== undefined && shell.answerHere?.can(i.alert_id) === true ? { ...i, answerable: true } : i));
  const sections = floorSections(map, { floor_id: selected, filter, staffId, state, nowMs });
  // ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): the header counts the tables I hold (not the ones only assigned to me)
  const mine = staffId === null ? 0 : scope.filter((x) => x.holder?.staff_id === staffId).length;
  const seated = scope.filter((x) => x.state !== 'FREE').length;
  const selectedName = selected === null ? t('dn.f.all') : (floors.find((f) => f.floor_id === selected)?.name ?? t('dn.f.all'));

  // the context slot: "Dine in · All floors · your 9 tables" (a taker), "· 20 tables · 13 seated" (kiosk, waiter)
  const sub = role === 'taker' ? fill(t('dn.ctx.dine_sub'), { floor: selectedName, n: String(mine) }) : fill(t('dn.ctx.kiosk_sub'), { floor: selectedName, n: String(scope.length), m: String(seated) });
  const slot = shell.contextSlot;
  useEffect(() => {
    slot?.set({ label: t('dn.ctx.dine'), token: null, name: null, sub, screen: 'dine_in' });
  }, [slot, sub]);
  useEffect(() => () => slot?.set(null), [slot]);

  const openTile = (tile: MapTile) => {
    if (tile.state === 'FREE' && !canOrder) {
      shell.toasts.show({ text: freeTapToast(tileName(tile)), tone: 'info' }); // ⚠️ 02a v1.1.36 DN-106
      return;
    }
    navigate(withFloor(tableHref(tile.table_id, tile.seating_id), selected));
  };
  const openItem = (item: NeedsItem) => {
    navigate(withFloor(tableHref(item.table_id, item.seating_id), selected));
    // ⚠️ 01d v1.3.36 QA23-3: a waiting approval on the approver's own device opens its Approve / Reject over the sheet
    if (item.kind === 'approval' && item.alert_id !== undefined) shell.answerHere?.open(item.alert_id);
  };

  /** 02q B-1. The row goes with the alert; somebody faster is as good */
  const doneGuest = (alert_id: string) => {
    void shell.tables.closeGuestCall({ alert_id }).then((r) => {
      if (!r.ok) shell.toasts.show({ text: t(tableErrorKey(r.error)), tone: 'warn' });
    });
  };

  const floorButton = (floor_id: string | null, name: string, count: number, alerts: number) => (
    <button key={floor_id ?? 'all'} type="button" className={selected === floor_id ? 'is-sel' : ''} aria-pressed={selected === floor_id} onClick={() => navigate(floorHref(floor_id))}>
      <bdi>{name}</bdi>{' '}
      <small>
        <span className="num" dir="ltr">
          {count}
        </span>
      </small>
      {alerts > 0 && <span className="tk-count num">{alerts}</span>}
    </button>
  );
  const allTiles = tilesOf(null);
  const floorBar = (
    <div className="dn-floors" role="group" aria-label={t('topbar.floor')}>
      {floorButton(null, t('dn.f.all'), allTiles.length, 0)}
      {floors.map((f) => {
        const tiles = tilesOf(f.floor_id);
        return floorButton(f.floor_id, f.name ?? '', tiles.length, selected === f.floor_id ? 0 : needsOf(tiles).length);
      })}
    </div>
  );
  const mineSeg = (
    <div className="dn-seg" role="group" aria-label={t('dn.f.mine')}>
      <button type="button" className={filter === 'mine' ? 'is-sel' : ''} aria-pressed={filter === 'mine'} onClick={() => setFilter('mine')}>
        <DnIco name="person" />
        {t('dn.f.mine')}
      </button>
      <button type="button" className={filter === 'all' ? 'is-sel' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
        {t('dn.f.everyone')}
      </button>
    </div>
  );
  const denseButton = (
    <button type="button" className={`dn-icb${dense ? ' is-sel' : ''}`} aria-pressed={dense} aria-label={t('dn.f.dense')} onClick={() => setDense(!dense)}>
      <DnIco name="dense" />
    </button>
  );

  const zones =
    map === null ? (
      <section className="dn-zone" aria-label={t('tables.loading')}>
        <div className="dn-tiles" dir="ltr">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="dn-sk" aria-hidden="true" />
          ))}
        </div>
      </section>
    ) : floors.length === 0 && allTiles.length === 0 ? (
      <div className="tk-empty">
        <b>{t('tables.empty')}</b>
        <p>{t('tables.empty_sub')}</p>
      </div>
    ) : sections.length === 0 ? (
      <div className="tk-empty">
        <b>{filter === 'mine' && state === null ? t('tables.mine_empty') : t('tables.empty_floor')}</b>
      </div>
    ) : (
      sections.map((section) => {
        const free = section.tiles.filter((x) => x.state === 'FREE').length;
        // Q-25 (owner ruling 6): the heading names the assignee only when every tile of the section has the same one
        const assignee = section.kind === 'floor' ? zoneAssignee(section.tiles) : null;
        return (
          <section key={section.key} className="dn-zone" aria-label={section.kind === 'archived' ? t('tables.archived_group') : (section.floor ?? '')}>
            <div className="dn-zone__h">
              <b>{section.kind === 'archived' ? t('tables.archived_group') : (section.floor ?? '')}</b>
              {section.zone !== null && <small>{section.zone}</small>}
              {assignee !== null && (
                <span className={`dn-zone__as${assignee.staff_id === staffId ? ' is-me' : ''}`}>
                  <span className="dn-av" aria-hidden="true">
                    {(assignee.name ?? '?').trim().charAt(0).toUpperCase()}
                  </span>
                  <bdi>{assignee.staff_id === staffId ? t('tables.zone.mine') : fill(t('tables.zone.other'), { name: assignee.name ?? '' })}</bdi>
                </span>
              )}
              <span className="end">{fill(t('dn.z.count'), { n: String(section.tiles.length), f: String(free) })}</span>
            </div>
            <div className={`dn-tiles${dense ? ' dn-tiles--dense' : ''}`} dir="ltr">
              {section.tiles.map((tile) => (
                <FloorTile
                  key={tile.table_id}
                  tile={tile}
                  staffId={staffId}
                  nowMs={nowMs}
                  utcOffsetMs={shell.clock.utcOffsetMs}
                  waiting={shell.enqueue.pendingFor(tile.table_id) > 0}
                  notSent={shell.enqueue.notSentFor?.(tile.table_id) ?? 0}
                  unsent={shell.keptUnsent?.table_id === tile.table_id}
                  ordersNotSent={shell.enqueue.ordersNotSentFor?.(tile.table_id) ?? 0}
                  held={heldMine.tables.get(tile.table_id) ?? 0}
                  callSentAt={shell.localFlags.callSentAt(tile.table_id, { seating_id: tile.seating_id, now_ms: nowMs })}
                  choosing={choosing.get(tile.table_id) ?? 0}
                  zoneAssignee={section.kind === 'floor' ? assignee : undefined}
                  onTap={openTile}
                />
              ))}
            </div>
          </section>
        );
      })
    );

  // Held, or offline "Waiting to send n" (FloorOffline); one primary action: Seat a table (Dine-in only) / New order
  const held = online ? (
    <button type="button" className="tk-btn tk-btn--lg" onClick={() => navigate('/held')}>
      <DnIco name="late" />
      {t('dn.f.held')}
      {heldMine.count + refusedN > 0 && <span className="tk-chip tk-chip--brand num">{heldMine.count + refusedN}</span>}
    </button>
  ) : (
    <button type="button" className="tk-btn tk-btn--lg" onClick={() => navigate('/queue')}>
      <DnIco name="late" />
      {t('dn.f.queue')}
      {pending > 0 && <span className="tk-chip tk-chip--warn num">{pending}</span>}
    </button>
  );
  // ⚠️ 02a v1.1.17 DN-43 (QA2 D2-27): the button's own class (dn-seatbtn); .dn-seat is the Seat sheet's
  const primary = oneScreen ? (
    <button type="button" className="tk-btn tk-btn--primary tk-btn--xl dn-seatbtn" onClick={() => setSeating(true)}>
      <DnIco name="free" />
      {t('dn.f.seat')}
    </button>
  ) : onNewOrder !== undefined ? (
    <button type="button" className="tk-btn tk-btn--primary tk-btn--xl dn-seatbtn" onClick={onNewOrder}>
      <DnIco name="free" />
      {t('order.new')}
    </button>
  ) : null;
  const openOrders = oneScreen ? null : (
    // ⚠️ 02b v1.0.45 DN-B46 (QA2 D2-19): the dine-in open orders, the Dine in tab kept (never a jump to Parking)
    <button type="button" className="tk-btn tk-btn--lg" onClick={() => navigate('/orders?type=dine_in')}>
      {t('orders.open')}
    </button>
  );
  const needsProps = { items, floorNow: kiosk || floorNow, asOf, utcOffsetMs: shell.clock.utcOffsetMs, onOpen: openItem, onDone: shell.permissions.allowed('take-order') ? doneGuest : undefined };
  // ⚠️ 02a v1.1.22 DN-72 (QA16-13): the Bill asked chip = the Bill asked rows of the list beside it (Mine or Everyone)
  const counts = stateCounts(scope, nowMs); // ⚠️ 02a v1.1.24 DN-76 (QA17-12): live, as the tiles
  if (role !== 'waiter') counts.BILL_REQUESTED = items.filter((x) => x.kind === 'bill').length;
  const legend = <FloorLegend counts={counts} state={state} onState={setState} />;

  return (
    <main className={`dn-floor${portrait ? ' dn-floor--p' : ''}${kiosk ? ' dn-floor--k' : ''}`} aria-busy={map === null}>
      <div className="dn-bannerrow">
        {shell.keptUnsent != null && <KeptNotice kept={shell.keptUnsent} onOpen={() => navigate(shell.keptUnsent!.href)} />}
        {!online && (
          <div className="dn-banner" role="status">
            <DnIco name="wifioff" />
            <span>{fill(t('dn.ban.offline'), { t: asOf ?? '' })}</span>
          </div>
        )}
      </div>
      <div className="dn-fbar">
        {floorBar}
        {(!portrait || !canOrder) && mineSeg}
        {denseButton}
      </div>
      <div className="dn-body">
        {portrait && <NeedsStrip {...needsProps} />}
        {portrait && legend}
        <div className={`dn-map${online ? '' : ' is-stale'}`}>{zones}</div>
        {!portrait && (
          <aside className="dn-side">
            <NeedsList {...needsProps} />
            {legend}
            {canOrder && (
              <div className="dn-dock">
                <div className="dn-dock__row">
                  {openOrders}
                  {held}
                </div>
                {primary}
              </div>
            )}
          </aside>
        )}
      </div>
      {portrait && canOrder && (
        <div className="dn-pbar">
          {mineSeg}
          {openOrders}
          {held}
          {primary}
        </div>
      )}
      {seating && (
        <SeatPicker
          map={map}
          floors={myFloors(map, staffId)}
          sheet={portrait}
          onClose={() => setSeating(false)}
          onPick={(tile) => {
            setSeating(false);
            navigate(withFloor(tableHref(tile.table_id, null), selected));
          }}
        />
      )}
    </main>
  );
}
