import { Fragment, useRef, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import type { MapFloor, MapTile, SeatingRef, TableMapBody } from '../contracts';
import { SheetFrame } from '../sheet/SheetFrame';

// 02a §3.10, §6.9; ⚠️ 02a v1.1.16 §8 Move (DN-24, frame MovePick; review H-6): "Move G4 to…", "pick a table"; the lead
// "Free tables · 6 guests need 6 seats" (no party size → "Free tables"); the FREE, non-archived tables grouped by floor
// (the 01a order), each "F5 · 6 seats"; fewer seats than the party → "4 seats · too small" in the muted colour, still
// pickable (a hint only: MoveTable takes any FREE table); an assigned table keeps the "Sara's" tag. One primary "Move to
// F5" (disabled until a pick) → MoveTable without a reason (optional, §6.9). Refusals go to the sheet (other_owner →
// MoveOtherOwner, Q-25; the rest their §9 text).

/** FREE, non-archived tiles of the configured floors, by floor (an archived table is only shown while seated).
 *  ⚠️ 02a v1.1.17 DN-39 (QA2 D2-24): `floor_id` set → that floor only (Move and Split are same floor only, like Join). */
export function freeTilesByFloor(body: TableMapBody | null, floor_id: string | null = null): Array<{ floor: MapFloor; tiles: MapTile[] }> {
  return (body?.floors ?? [])
    .filter((f) => !f.archived && (floor_id === null || f.floor_id === floor_id))
    .map((floor) => ({ floor, tiles: floor.zones.flatMap((z) => z.tables).filter((x) => x.seating_id === null && x.state === 'FREE' && !x.archived) }))
    .filter((g) => g.tiles.length > 0);
}

/** ⚠️ 02a v1.1.17 DN-39 (QA2 D2-24): the floor of the seating's primary table (its route table when the map has no
 *  primary tile); null when neither is on the map */
export function partyFloorId(body: TableMapBody | null, seating: SeatingRef): string | null {
  const floors = body?.floors ?? [];
  const tiles = floors.flatMap((f) => f.zones.flatMap((z) => z.tables.map((x) => ({ f, x }))));
  const own = tiles.filter(({ x }) => x.seating_id === seating.seating_id);
  const hit = own.find(({ x }) => x.table_id === x.primary_table_id) ?? tiles.find(({ x }) => x.table_id === seating.table_id) ?? own[0];
  return hit?.f.floor_id ?? null;
}

/** A free mini tile (the Split target list): name, seats, the owner tag when its assignee is someone else. */
export function MiniTile({ tile, me, pressed, onPick }: { tile: MapTile; me: string | null; pressed: boolean; onPick(): void }) {
  const owner = ownerTag(tile, me);
  return (
    <button type="button" className="mt" aria-pressed={pressed} onClick={onPick}>
      <b dir="ltr">{tile.name}</b>
      {tile.seats !== null && <small className="num">{tile.seats}</small>}
      {owner !== null && <span className="own">{owner}</span>}
    </button>
  );
}

/** "Sara's": a table assigned to someone else (a hand-over will be needed, R23) */
export const ownerTag = (tile: MapTile, me: string | null): string | null =>
  tile.assignee !== null && tile.assignee.staff_id !== me ? fill(t('move.tag_owner'), { name: tile.assignee.name ?? '' }) : null;

export const seatsText = (n: number): string => fill(t('dn.mv.seats'), { n: String(n) });

export interface MovePickProps {
  code: string;
  seating: SeatingRef;
  /** the party size the seating was opened with (null = not known) */
  guests: number | null;
  body: TableMapBody | null;
  onClose(): void;
  onMoved(to: MapTile): void;
  onFailed(error: HubError, to: MapTile): void;
}

export function MovePick({ code, seating, guests, body, onClose, onMoved, onFailed }: MovePickProps) {
  const { tables, me } = useShell();
  const [to, setTo] = useState<MapTile | null>(null);
  const [busy, setBusy] = useState(false);
  /** one send at a time (a ref: two taps before the re-render cannot both send) */
  const inflight = useRef(false);

  async function move(): Promise<void> {
    if (to === null || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const answer = await tables.moveTable({ from_table_id: seating.table_id, seating_id: seating.seating_id, to_table_id: to.table_id });
    inflight.current = false;
    setBusy(false);
    if (answer.ok) onMoved(to);
    else onFailed(answer.error, to);
  }

  const lead = guests === null ? t('dn.mv.lead_free') : fill(t('dn.mv.lead'), { g: String(guests) });
  const groups = freeTilesByFloor(body, partyFloorId(body, seating));
  return (
    <SheetFrame
      frame="MovePick"
      code={code}
      title={fill(t('dn.mv.title'), { c: code })}
      sub={t('dn.mv.sub')}
      onClose={onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--primary tk-btn--xl tk-btn--block" disabled={to === null || busy} onClick={() => void move()}>
          <Ico name="repeat" />
          {fill(t('dn.mv.go'), { t: to?.name ?? '…' })}
        </button>
      }
    >
      <p className="muted dn-pick__lead">{lead}</p>
      {groups.length === 0 && <p className="dn-pick__none">{t('dn.seat.none')}</p>}
      {groups.map(({ floor, tiles }) => (
        <Fragment key={floor.floor_id}>
          <div className="dn-pick__f">{floor.name}</div>
          <div className="dn-pickt">
            {tiles.map((x) => {
              const small = guests !== null && x.seats !== null && x.seats < guests;
              const owner = ownerTag(x, me?.staff_id ?? null);
              const sel = to?.table_id === x.table_id;
              return (
                <button key={x.table_id} type="button" className={`${sel ? 'is-sel' : ''}${small ? ' is-small' : ''}`} aria-pressed={sel} onClick={() => setTo(x)}>
                  <b dir="ltr">{x.name}</b>
                  {x.seats !== null && <small>{small ? `${seatsText(x.seats)} · ${t('dn.mv.small')}` : seatsText(x.seats)}</small>}
                  {owner !== null && <small className="own">{owner}</small>}
                </button>
              );
            })}
          </div>
        </Fragment>
      ))}
    </SheetFrame>
  );
}
