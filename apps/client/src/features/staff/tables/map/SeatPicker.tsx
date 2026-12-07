import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { CloseX, Dialog } from '../../../alerts/ui';
import type { MapTile, TableMapBody } from '../contracts';
import { freeByFloor } from './filters';

// ⚠️ 02a-DINE DN-G1 client half (lane U1a; CHANGES §1 "One primary action: Seat a table"): on a Dine-in-only tablet
// "Seat a table" replaces New order. It lists the free tables by floor with their seats; a tap opens that table's
// existing sheet (the same as tapping the free tile). It sends nothing: no OpenTable here (ghost seating is U2,
// DN-G2).

// ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): `floors` = the floors offered (my floors); null = every floor.
export function SeatPicker({ map, floors: only = null, sheet, onPick, onClose }: { map: TableMapBody | null; floors?: ReadonlySet<string> | null; sheet: boolean; onPick(tile: MapTile): void; onClose(): void }) {
  const floors = freeByFloor(map, only);
  return (
    <Dialog sheet={sheet} labelledBy="dn-seat-t" onClose={onClose}>
      <div className="dlg__h">
        <div className="dlg__t">
          <h2 id="dn-seat-t">{t('dn.f.seat')}</h2>
          <div className="ac__who">{t('dn.seat.pick')}</div>
        </div>
        <CloseX onClose={onClose} />
      </div>
      <div className="dn-pick">
        {floors.length === 0 && <p className="dn-pick__none">{t('dn.seat.none')}</p>}
        {floors.map((f) => (
          <section key={f.floor_id} aria-label={f.name ?? ''}>
            <div className="dn-pick__f">{f.name ?? ''}</div>
            <div className="dn-pickt" dir="ltr">
              {f.tiles.map((tile) => (
                <button key={tile.table_id} type="button" aria-label={`${tile.name}, ${tile.seats === null ? t('dn.st.free') : fill(t('dn.t.seats'), { n: String(tile.seats) })}`} onClick={() => onPick(tile)}>
                  <b>{tile.name}</b>
                  {tile.seats !== null && <small>{fill(t('dn.t.seats'), { n: String(tile.seats) })}</small>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
