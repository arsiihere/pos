import { useEffect, useMemo, useReducer, useRef, useSyncExternalStore } from 'react';
import { freeTapToast } from './free-tap';
import { navigate, useHashRoute } from '../../../../app/router';
import { t } from '../../../../i18n';
import type { AlertRow } from '../../../alerts/store';
import { useChoosing } from '../../shell/guests-now';
import { useShell } from '../../shell/hooks';
import { matchStaffRoute, tableHref } from '../../shell/routes';
import type { MapTile } from '../contracts';
import {
  floorHref,
  lateOfTiles,
  routeFloor,
  sectionsOf,
  tileName,
  zoneAssignee,
  type MapAlertRow,
  type MapFilter,
} from './filters';
import { sharedMapStore } from './map-store';
import { useHeldMine } from '../../orders/order-screen/held-list';
import { useDrafts } from '../../orders/drafts/drafts-context';
import { DineFloor } from './DineFloor';
import { MapIco, Tile } from './Tile';
import { Zone } from './Zone';
import { Cloche, readyRows } from '../waiter/WaiterReady';
import { sweepPendingAsks } from '../sheet/pending-ask';

// 02a §8 Table map (02-S03; frames TableMap, Mine, Loading, Empty, Portrait, Kiosk, Phone, Urdu, Waiter): zones →
// tiles, All / Mine, Needs you with the legend, Open orders / Held, one New order. A tile tap opens #/tables/<table_id>
// with the tile's seating_id. Shown from the catch-up and the debounced `table-map` reads of map-store.ts.
// ⚠️ 02a-DINE (lane U1a): on a tablet and the kiosk this is the Dine in floor (DineFloor.tsx); the phone view below.

export interface TableMapProps {
  /**
   * The alert store's rows (kinds `slip_warning`, `call_waiter`): the late flag and the waiter's calls (Q-17, Q-12).
   * The shell does not pass them yet (STOP in the PR); until it does the map shows neither.
   */
  alertRows?: readonly (AlertRow | MapAlertRow)[];
  /** opens 02b's New order sheet (26d) */
  onNewOrder?: () => void;
}

const NONE: readonly MapAlertRow[] = [];
const SECOND = 1_000;

/** Re-renders when any of the given stores change. */
function useChanged(...subscribes: Array<(listener: () => void) => () => void>): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const offs = subscribes.map((s) => s(bump));
    return () => offs.forEach((off) => off());
    // the subscribe functions are stable per shell
  }, subscribes);
}

export function TableMap({ alertRows = NONE, onNewOrder }: TableMapProps = {}) {
  const shell = useShell();
  const drafts = useDrafts();
  const store = useMemo(() => sharedMapStore(shell.tables, shell.live), [shell.tables, shell.live]);
  const map = useSyncExternalStore(store.subscribe, store.current);
  // ⚠️ 02a v1.1.15 §3.13 DN-19d: on app start (the floor's first map) a left-behind bill ask whose seating is closed or
  // already asked is deleted; a live one waits for its table's sheet ("Bill not asked yet"), never sent by itself
  const swept = useRef(false);
  useEffect(() => {
    if (map === null || swept.current) return;
    swept.current = true;
    void sweepPendingAsks(map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables))).catch(() => undefined);
  }, [map]);
  const route = useHashRoute();
    const lastFloor = useRef<string | null>(null);
  // ⚠️ 02a-DINE DN-1 (lane U1a): the floor's sheet keeps `&floor=` in its route; a deep link's sheet says nothing
  const inRoute = routeFloor(route);
  if (inRoute !== undefined) lastFloor.current = inRoute;
  // 01d v1.3 §3.13.5 (m7), 02a v1.1.7 §8: a deep link to a table shows the floor that holds its tile, as if picked by
  // the floor control (and it stays picked once `focus` is dropped). A tile in the archived group has no floor: the
  // map keeps its floor (the phone its first one) and the sheet header glows instead (table-place.ts, G-4).
  const deep = matchStaffRoute(route, shell.device.type);
  if (deep.name === 'table' && deep.focus !== null && map !== null) {
    const holder = map.floors.find((f) => !f.archived && f.zones.some((z) => z.tables.some((x) => x.table_id === deep.table_id)));
    if (holder !== undefined && (lastFloor.current !== null || shell.phone)) lastFloor.current = holder.floor_id;
  }
  const selected = lastFloor.current;
  useChanged(shell.enqueue.subscribe, shell.localFlags.subscribe);
  const [filter, setFilter] = useReducer((_: MapFilter, next: MapFilter) => next, 'all' as MapFilter);
  // minutes on tiles move with the clock; this repaints only, it never reads (Q-5: no polling timer)
  const [, repaint] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const id = setInterval(repaint, 30 * SECOND);
    return () => clearInterval(id);
  }, []);

  const rows = alertRows as readonly MapAlertRow[];
  const choosing = useChoosing(shell.live);
  // ⚠️ 02a-DINE (lane U1a): a tablet and the kiosk show the Dine in floor (DineFloor.tsx); the phone keeps its view
  // ⚠️ 02a v1.1.33 DN-102 (QA25T-10): the phone floor's "{n} held" — the one hook DineFloor reads (it reads its own)
  const heldMine = useHeldMine(drafts, shell.device.id, shell.phone ? (shell.me?.staff_id ?? null) : null);
  if (!shell.phone) return <DineFloor alertRows={rows} onNewOrder={onNewOrder} map={map} selected={selected} />;

  const staffId = shell.me?.staff_id ?? null;
  const nowMs = shell.clock.nowMs();
  const role = shell.device.type === 'cashier_kiosk' ? 'cashier' : shell.permissions.allowed('take-order') ? 'taker' : 'waiter';
  const canOrder = role !== 'waiter';

  const floors = (map?.floors ?? []).filter((f) => !f.archived);
  const phoneFloor = selected ?? floors[0]?.floor_id ?? null;
  const sections = sectionsOf(map, { floor_id: phoneFloor, filter, staffId });
  const scope = sectionsOf(map, { floor_id: phoneFloor, filter: 'all', staffId });
  const allTiles = scope.flatMap((s) => s.tiles);
  // ⚠️ 02a v1.1.14 DN-G3: late from the hub's `late_min` for every reader (Q-17's slip rows replaced)
  const late: ReadonlyMap<string, number | null> = lateOfTiles(allTiles, nowMs); // ⚠️ 02a v1.1.17 DN-35: live
  const readyCount = readyRows(rows).length;
  const mineCount = sectionsOf(map, { floor_id: phoneFloor, filter: 'mine', staffId }).flatMap((s) => s.tiles).length; // the chip counts what it shows

  const openTile = (tile: MapTile) => {
    if (tile.state === 'FREE' && !canOrder) {
      shell.toasts.show({ text: freeTapToast(tileName(tile)), tone: 'info' }); // ⚠️ 02a v1.1.36 DN-106
      return;
    }
    navigate(tableHref(tile.table_id, tile.seating_id));
  };
  const queueOf = (tile: MapTile) => shell.enqueue.pendingFor(tile.table_id) > 0;
  const zones =
    map === null ? (
      <Skeleton />
    ) : allTiles.length === 0 && floors.length === 0 ? (
      <div className="empty">
        <b>{t('tables.empty')}</b>
        <span>{t('tables.empty_sub')}</span>
      </div>
    ) : sections.length === 0 ? (
      <div className="empty">
        <b>{filter === 'mine' ? t('tables.mine_empty') : t('tables.empty_floor')}</b>
      </div>
    ) : (
      sections.map((section) => (
        <Zone key={section.key} section={section} assignee={section.kind === 'zone' ? zoneAssignee(section.tiles) : null} staffId={staffId}>
          {section.tiles.map((tile) => (
            <Tile
              key={tile.table_id}
              tile={tile}
              staffId={staffId}
              nowMs={nowMs}
              utcOffsetMs={shell.clock.utcOffsetMs}
              late={late.get(tile.table_id)}
              zoneAssignee={section.kind === 'zone' ? zoneAssignee(section.tiles) : null}
              waiting={queueOf(tile)}
              held={heldMine.tables.get(tile.table_id) ?? 0}
              callSentAt={shell.localFlags.callSentAt(tile.table_id, { seating_id: tile.seating_id, now_ms: nowMs })}
              choosing={choosing.get(tile.table_id) ?? 0}
              onTap={openTile}
            />
          ))}
        </Zone>
      ))
    );

  return (
      <>
        <div className="ph-body">
          <div className="chipsx">
            {floors.map((f) => (
              <button key={f.floor_id} type="button" className="chip" aria-pressed={f.floor_id === phoneFloor} onClick={() => navigate(floorHref(f.floor_id))}>
                {f.name ?? ''} <small>{f.zones.reduce((n, z) => n + z.tables.length, 0)}</small>
              </button>
            ))}
          </div>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={filter === 'mine'} onClick={() => setFilter(filter === 'mine' ? 'all' : 'mine')}>
              <MapIco name="user" />
              {t('tables.filter.mine')} {mineCount > 0 && <small>{mineCount}</small>}
            </button>
            {/* ⚠️ 01d v1.3.25 DN-16 (b): a phone reaches its Food ready list (#/ready) from the map */}
            {shell.device.type === 'phone' && (
              <button type="button" className="chip" data-ready="" onClick={() => navigate('/ready')}>
                <Cloche />
                {t('ph.title')} {readyCount > 0 && <small>{readyCount}</small>}
              </button>
            )}
            {/* ⚠️ 02b v1.0.45 DN-B46 (QA2 D2-19): the dine-in open orders, the Dine in tab kept */}
            {canOrder && (
              <button type="button" className="chip" onClick={() => navigate('/orders?type=dine_in')}>
                <MapIco name="bag" />
                {t('orders.open')}
              </button>
            )}
          </div>
          <div className={`zones${shell.online ? '' : ' stale'}`}>{zones}</div>
        </div>
        {canOrder && onNewOrder !== undefined && (
          <div className="phbar">
            <button type="button" className="btn btn--primary btn--lg" onClick={onNewOrder}>
              <MapIco name="plus" />
              {t('order.new')}
            </button>
          </div>
        )}
      </>
    );
}

/** 02-S03 Loading: skeleton tiles until the first catch-up. */
function Skeleton() {
  return (
    <section className="zone" aria-label={t('tables.loading')}>
      <div className="zone__h">
        <span className="sk" />
      </div>
      <div className="tiles" dir="ltr">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="tt" aria-hidden="true">
            <span className="sk" />
            <span className="sk" />
            <span className="sk" />
          </div>
        ))}
      </div>
    </section>
  );
}
