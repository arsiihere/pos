import { useRef, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import type { MapFloor, MapTile, SeatingRef, TableMapBody } from '../contracts';
import { faceText, tileFace } from '../map/FloorTile';
import { SheetFrame } from '../sheet/SheetFrame';
import { ownerTag, seatsText } from './MovePick';
import { isNobodys } from '../nobody';

// 02a §3.11, §6.10 `MergeTables { into_table_id, into_seating_id, table_id, table_seating_id }`; ⚠️ 02a v1.1.16 §8 Join
// (DN-25, frame JoinPick; review H-16): "Join to F1", "pick a table", the lead "Join a free table to F1 · same floor only";
// only the seating's primary table's floor is listed: its FREE tables ("4 seats"; the picked one "4 seats · 9 seats
// together"; an assigned one keeps the "Sara's" tag) and its other open parties (mine "yours · eating", pickable; another
// holder's "Owais · eating", greyed unless force-release-table-lock — as `403 other_owner` would answer; NEEDS_CLEANING
// parties are not listed); then "Tables on other floors can't be joined." One primary "Join F1 + F2 · 9 seats". A
// `409 MERGE_OTHER_FLOOR` the hub still gives (a stale map) → "F2 is on another floor — …" and the map is read again.

export const tileCode = (x: MapTile): string => (x.joined_table_names.length > 1 ? x.joined_table_names.join(' + ') : x.name);

const allTiles = (body: TableMapBody | null): MapTile[] => body?.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)) ?? [];

/** the floor of a table (null when it is not on the map) */
export const floorOf = (body: TableMapBody | null, table_id: string): MapFloor | null =>
  body?.floors.find((f) => f.zones.some((z) => z.tables.some((x) => x.table_id === table_id))) ?? null;

/** One tile per other open seating on the floor (its primary table's tile when listed), in map order; never one to clean. */
export function otherParties(tiles: readonly MapTile[], own_seating_id: string): MapTile[] {
  const seen = new Map<string, MapTile>();
  for (const x of tiles) {
    if (x.seating_id === null || x.seating_id === own_seating_id || x.state === 'NEEDS_CLEANING') continue;
    const had = seen.get(x.seating_id);
    if (had === undefined || (had.table_id !== had.primary_table_id && x.table_id === x.primary_table_id)) seen.set(x.seating_id, x);
  }
  return [...seen.values()];
}


export interface JoinPickProps {
  code: string;
  seating: SeatingRef;
  body: TableMapBody | null;
  onClose(): void;
  onJoined(): void;
  onFailed(error: HubError): void;
  /** read the map again (a stale map: MERGE_OTHER_FLOOR) */
  onRefresh(): void;
}

export function JoinPick({ code, seating, body, onClose, onJoined, onFailed, onRefresh }: JoinPickProps) {
  const { tables, me, permissions, clock } = useShell();
  const [picked, setPicked] = useState<MapTile | null>(null);
  const [otherFloor, setOtherFloor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** one send at a time (a ref: two taps before the re-render cannot both send) */
  const inflight = useRef(false);
  const meId = me?.staff_id ?? null;
  const force = permissions.allowed('force-release-table-lock');

  const all = allTiles(body);
  const own = all.filter((x) => x.seating_id === seating.seating_id);
  const primaryId = own[0]?.primary_table_id ?? seating.table_id;
  const floor = floorOf(body, primaryId);
  const onFloor = floor === null ? [] : floor.zones.flatMap((z) => z.tables);
  const free = onFloor.filter((x) => x.seating_id === null && x.state === 'FREE' && !x.archived);
  // 02q H-3: nobody's party is not somebody's: joining takes it
  const theirs = (x: MapTile) => !isNobodys(x) && (x.holder?.staff_id !== meId || meId === null);
  // ⚠️ 02a v1.1.17 DN-38 (QA2 D2-23): free tables first, then only the parties I hold ("your table"); another waiter's
  // party is listed only for a force-release-table-lock holder (greyed "Sara's table", still pickable)
  const parties = otherParties(onFloor, seating.seating_id).filter((x) => force || !theirs(x));
  const seatsOf = (seating_id: string | null, x: MapTile) => (seating_id === null ? (x.seats ?? 0) : all.filter((y) => y.seating_id === seating_id).reduce((n, y) => n + (y.seats ?? 0), 0));
  const ownSeats = own.reduce((n, y) => n + (y.seats ?? 0), 0);
  const together = picked === null ? null : ownSeats + seatsOf(picked.seating_id, picked);

  async function join(): Promise<void> {
    if (picked === null || inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const answer = await tables.mergeTables({ into_table_id: seating.table_id, into_seating_id: seating.seating_id, table_id: picked.table_id, table_seating_id: picked.seating_id });
    inflight.current = false;
    setBusy(false);
    if (answer.ok) return onJoined();
    const e = answer.error;
    if (e.kind === 'api' && e.code === 'MERGE_OTHER_FLOOR') {
      setOtherFloor(tileCode(picked));
      setPicked(null);
      onRefresh();
      return;
    }
    onFailed(e);
  }

  const pick = (x: MapTile) => {
    setOtherFloor(null);
    setPicked(x);
  };

  return (
    <SheetFrame
      frame="JoinPick"
      code={code}
      title={fill(t('dn.jn.title'), { c: code })}
      sub={t('dn.mv.sub')}
      onClose={onClose}
      foot={
        <button type="button" className="tk-btn tk-btn--primary tk-btn--xl tk-btn--block" disabled={picked === null || busy} onClick={() => void join()}>
          <Ico name="team" />
          {picked === null || together === null ? t('join.go') : fill(t('dn.jn.go'), { c: code, t: tileCode(picked), n: String(together) })}
        </button>
      }
    >
      {otherFloor !== null && (
        <div className="msg c-danger" role="alert">
          <span>{fill(t('dn.jn.other_floor_err'), { t: otherFloor })}</span>
        </div>
      )}
      <p className="muted dn-pick__lead">{fill(t('dn.jn.lead'), { c: code })}</p>
      {floor !== null && <div className="dn-pick__f">{floor.name}</div>}
      <div className="dn-pickt">
        {free.map((x) => {
          const sel = picked?.table_id === x.table_id;
          const owner = ownerTag(x, meId);
          const seats = x.seats === null ? null : sel && together !== null ? `${seatsText(x.seats)} · ${fill(t('dn.jn.total'), { n: String(together) })}` : seatsText(x.seats);
          return (
            <button key={x.table_id} type="button" className={sel ? 'is-sel' : ''} aria-pressed={sel} onClick={() => pick(x)}>
              <b dir="ltr">{x.name}</b>
              {seats !== null && <small>{seats}</small>}
              {owner !== null && <small className="own">{owner}</small>}
            </button>
          );
        })}
        {parties.map((x) => {
          const sel = picked?.table_id === x.table_id;
          const other = theirs(x);
          const who = isNobodys(x) ? t('tables.nobodys') : !other ? t('dn.jn.yours') : x.holder?.name === undefined || x.holder.name === null ? null : fill(t('dn.jn.theirs'), { name: x.holder.name });
          // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): the party's state is its tile's own word (one state: never "cooking"
          // beside a tile that says Food ready), lower case in the line
          const word = faceText(tileFace(x, clock.nowMs(), clock.utcOffsetMs)).toLowerCase(); // ⚠️ 02a v1.1.32 DN-97: with its values
          const line = [who, word].filter((b): b is string => b !== null && b !== '').join(' · ');
          return (
            <button
              key={x.table_id}
              type="button"
              className={sel ? 'is-sel' : other ? 'is-theirs' : ''}
              aria-pressed={sel}
              onClick={() => pick(x)}
            >
              <b dir="ltr">{tileCode(x)}</b>
              <small>{line}</small>
            </button>
          );
        })}
      </div>
      <div className="tk-hint">{t('dn.jn.other_floor')}</div>
    </SheetFrame>
  );
}
