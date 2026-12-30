import { useMemo, useState, useSyncExternalStore } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { AlertRow } from '../../../alerts/store';
import { useShell } from '../../shell/hooks';
import type { OrderViewBody } from '../../orders/contracts';
import { showEnqueued, showOrderError } from '../../orders/view/LineActions';
import type { MapTile, TableMapBody } from '../contracts';
import { sharedMapStore } from '../map/map-store';
import '../map/styles';
import { isNobodys } from '../nobody';

// ⚠️ 01d v1.3.25 DN-16 (desk lead D4; frames WaiterReady, WaiterReady Urdu, WaiterEmpty at 390×844): the waiter
// phone's Food ready. (a) A row names its table from the alert (the 03b identifier on the card, a merged seating
// "T5 + T6"; the lock's table_code when there is no card), then the dishes (Σ details.lines quantity), then whose
// table it is from this device's own table map ("your table" / "Bilal's table"; nothing when no tile has that name).
// (b) One row per open `ready_to_serve` alert of the device's alert store (no new read), oldest first; empty →
// "Nothing at the pass". (c) "I served G2 · 3 dishes" (the first row) reads 02b order-view of the alert's target
// order (1 read) and sends MarkServed for its lines at stage done, unserved, live and weighed. Nothing left → no
// command, "Already served"; 409 ITEM_WRONG_STAGE weight_pending → "Weigh first — then mark it served". Offline the
// button is off ("Needs the hub"): the read names the lines. The phone never closes the alert (03b pass_closures).

/** (b): the open ready_to_serve rows, oldest first. */
export function readyRows<R extends Pick<AlertRow, 'kind' | 'state' | 'raised_at'>>(rows: readonly R[]): R[] {
  return rows.filter((r) => r.kind === 'ready_to_serve' && r.state === 'open').sort((a, b) => a.raised_at - b.raised_at);
}

/** 01d P-1 `tableLabel`: "T12" for an all-digit name, a table name as-is. */
const label = (name: string): string => (/^[0-9]+$/.test(name) ? `T${name}` : name);

/** (a): the table the alert names ("G2", "T5 + T6"), or null. */
export function tableOf(r: AlertRow): string | null {
  const id = r.card?.details?.identifier;
  if (id !== undefined && id !== '') return id;
  const code = r.card?.table_code ?? r.lock.table_code ?? null;
  return code === null || code === '' ? null : label(code);
}

/** (a): Σ `details.lines` quantity. */
export const dishesOf = (r: AlertRow): number => (r.card?.details?.lines ?? []).reduce((n, l) => n + l.quantity, 0);

/** (a): the map tile the alert's table names (its own name, or a merged seating's joined names). */
export function tileOf(map: TableMapBody | null, table: string | null): MapTile | null {
  if (map === null || table === null) return null;
  for (const floor of map.floors)
    for (const zone of floor.zones)
      for (const tile of zone.tables) {
        const names = tile.joined_table_names.length > 0 ? tile.joined_table_names : [tile.name];
        if (tile.name === table || label(tile.name) === table || names.map(label).join(' + ') === table) return tile;
      }
  return null;
}

/** (a): "your table" / "Bilal's table" / null. */
function holderText(tile: MapTile | null, staffId: string | null): string | null {
  const holder = tile?.holder ?? null;
  if (holder === null) return null;
  if (holder.staff_id === staffId) return t('ph.yours');
  if (tile !== null && isNobodys(tile)) return t('tables.nobodys');
  return holder.name === null ? null : fill(t('ph.theirs'), { name: holder.name });
}

/**
 * ⚠️ GAPS DN-G30 (frame WaiterReady header, strings-table `ph.sub` "Owais · Ground + Family Hall"): the line under
 * "Food ready" — my name, then the floors I hold a table on, from this device's own table map (map order, " + ").
 * The client has no list of a person's assigned floors (02a / 05a send none), so the floors are the ones my open
 * tables are on; none → my name alone.
 */
export function readySub(map: TableMapBody | null, staffId: string | null, name: string): string {
  const floors: string[] = [];
  for (const floor of map?.floors ?? [])
    if (floor.name !== null && floor.zones.some((z) => z.tables.some((tile) => staffId !== null && tile.holder?.staff_id === staffId))) floors.push(floor.name);
  return floors.length === 0 ? name : fill(t('ph.sub'), { name, floors: floors.join(t('ph.floor_sep')) });
}

/** (c): the lines the Pass called — stage done, not served, live, weighed. */
export function servableIds(order: OrderViewBody): string[] {
  return order.lines.filter((l) => l.stage === 'done' && l.served_at === null && l.live_units > 0 && l.line_total_minor !== null).map((l) => l.order_item_id);
}

type Note = 'already' | 'weigh';

export function Cloche() {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 17h18" />
      <path d="M5 17a7 7 0 0 1 14 0" />
      <path d="M12 7V5" />
      <path d="M10 5h4" />
    </svg>
  );
}

export function WaiterReady({ rows }: { rows: readonly AlertRow[] }) {
  const shell = useShell();
  const store = useMemo(() => sharedMapStore(shell.tables, shell.live), [shell.tables, shell.live]);
  const map = useSyncExternalStore(store.subscribe, store.current);
  const [notes, setNotes] = useState<ReadonlyMap<string, Note>>(new Map());
  const [busy, setBusy] = useState(false);
  const staffId = shell.me?.staff_id ?? null;
  const list = readyRows(rows);

  if (list.length === 0) {
    return (
      <main className="dn-wr">
        <div className="tk-empty">
          <span className="tk-empty__ic">
            <Cloche />
          </span>
          <b>{t('ph.empty_t')}</b>
          <p>{t('ph.empty_p')}</p>
        </div>
      </main>
    );
  }

  const first = list[0]!;
  const firstTable = tableOf(first);
  const firstTile = tileOf(map, firstTable);
  const firstHolder = firstTile?.holder ?? null;
  const note = (alert_id: string, value: Note) => setNotes((cur) => new Map(cur).set(alert_id, value));

  const serve = async () => {
    const target = first.target;
    if (busy || !shell.online || target?.type !== 'order') return;
    setBusy(true);
    try {
      const read = await shell.orders.orderView(target.order_id);
      if (!read.ok) return showOrderError(shell, read.error, () => {});
      if (read.data.kind !== 'order') return shell.toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
      const order = read.data.order;
      const ids = servableIds(order);
      if (ids.length === 0) return note(first.alert_id, 'already');
      const meta = {
        label: `${t('served.title')} · ${firstTable ?? ''}`,
        ...(firstTile === null ? {} : { table_id: firstTile.table_id }),
        ...(order.seating_id === null ? {} : { seating_id: order.seating_id }),
      };
      const result = await shell.enqueue('MarkServed', { lines: [{ order_id: order.order_id, order_item_ids: ids }] }, meta);
      if (result.status === 'refused' && result.error.code === 'ITEM_WRONG_STAGE' && result.error.details['stage'] === 'weight_pending') return note(first.alert_id, 'weigh');
      showEnqueued(shell, result, 'order.toast.served', () => {});
    } finally {
      setBusy(false);
    }
  };

  const who = !shell.online
    ? t('tables.toast.needs_hub')
    : firstHolder !== null && firstHolder.staff_id !== staffId && firstHolder.name !== null && shell.me !== null
      ? fill(t('ph.who'), { holder: firstHolder.name, me: shell.me.name })
      : null;

  return (
    <main className="dn-wr">
      <div className="dn-ny__b">
        {list.map((r) => {
          const table = tableOf(r);
          const holder = holderText(tileOf(map, table), staffId);
          const n = String(dishesOf(r));
          const lines = (r.card?.details?.lines ?? []).map((l) => (l.quantity === 1 ? l.name : `${l.quantity} ${l.name}`)).join(t('ph.list_sep'));
          const state = notes.get(r.alert_id);
          return (
            <div key={r.alert_id} className="dn-nyr dn-nyr--ready" data-alert={r.alert_id}>
              <span className="dn-code dn-code--sm" dir="ltr">
                {(table ?? '').replace(/ \+ /g, '+')}
              </span>
              <span className="dn-nyr__m">
                <b>
                  <Cloche />
                  {holder === null ? fill(t('ph.dishes'), { n }) : fill(t('ph.r1'), { n, who: holder })}
                </b>
                <small>{state === 'already' ? t('ph.already') : state === 'weigh' ? t('ph.weigh_first') : fill(t('ph.at_pass'), { lines })}</small>
              </span>
            </div>
          );
        })}
      </div>
      <div className="dn-pbar dn-wr__bar">
        <button type="button" className="tk-btn tk-btn--ok tk-btn--xl tk-btn--block" disabled={!shell.online || busy} onClick={() => void serve()}>
          <Cloche />
          {fill(t('ph.serve'), { c: firstTable ?? '', n: String(dishesOf(first)) })}
        </button>
        {who !== null && <small className="muted">{who}</small>}
      </div>
    </main>
  );
}
