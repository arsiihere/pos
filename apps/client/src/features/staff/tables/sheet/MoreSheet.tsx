import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { Ico, type IconName } from '../../../alerts/ui';
import type { MapTile } from '../contracts';
import type { MoreId, MoreOff, MoreRow } from './more-model';
import { SheetFrame } from './SheetFrame';

// ⚠️ 02a v1.1.16 §8 More (DN-23, frame SheetMore): More's own sheet, in place of the table sheet — "More for G5", the
// seating's line ("3 guests · seated 4 min · no order yet" / "· 2 orders"), close (back to the table sheet). Each row:
// an icon, a name and a sub-line; a greyed row's sub-line is its reason and a tap says why (nothing moves under a finger).

const ICON: Record<MoreId, IconName> = {
  move: 'repeat',
  join: 'team',
  split: 'esc',
  give: 'user',
  call: 'hand',
  phones: 'team',
  guests_left: 'checkc',
  cancel: 'x',
  release_mine: 'lock',
  release_other: 'lock',
};

const NAME: Record<MoreId, MessageKey> = {
  move: 'dn.mo.move',
  join: 'dn.mo.join',
  split: 'dn.mo.split',
  give: 'dn.mo.give',
  call: 'dn.mo.call',
  phones: 'dn.mo.phones',
  guests_left: 'dn.mo.release',
  cancel: 'dn.mo.cancel',
  release_mine: 'dn.mo.let_go',
  release_other: 'dn.mo.release_other',
};

const SUB: Partial<Record<MoreId, MessageKey>> = {
  move: 'dn.mo.move_s',
  join: 'dn.mo.join_s',
  split: 'dn.mo.split_live',
  give: 'dn.mo.give_s',
  call: 'dn.mo.call_s',
  phones: 'dn.mo.phones_s',
  guests_left: 'dn.mo.release_s',
  cancel: 'dn.mo.cancel_s',
};

/** a greyed row's reason ("Needs the hub", "Owais's table") */
export const offText = (off: MoreOff): string => fill(t(off.key), { name: off.name ?? '' });

/** "3 guests · seated 4 min · no order yet" / "· 2 orders" */
export function seatingLine(tile: MapTile, now: number): string {
  const bits: string[] = [];
  if (tile.party_size !== null) bits.push(fill(t('dn.seat.guests'), { g: String(tile.party_size) }));
  if (tile.opened_at !== null) bits.push(fill(t('dn.mo.seated'), { m: String(Math.max(0, Math.floor((now - tile.opened_at) / 60_000))) }));
  bits.push(tile.live_order_count > 0 ? fill(t('dn.mo.orders'), { n: String(tile.live_order_count) }) : t('dn.mo.no_order'));
  return bits.join(' · ');
}

export interface MoreSheetProps {
  code: string;
  line: string;
  rows: readonly MoreRow[];
  /** Release {name}'s lock */
  lockedBy: string | null;
  onPick(row: MoreRow): void;
  onClose(): void;
}

export function MoreSheet({ code, line, rows, lockedBy, onPick, onClose }: MoreSheetProps) {
  return (
    <SheetFrame frame="SheetMore" code={code} title={fill(t('dn.mo.title'), { c: code })} sub={line} onClose={onClose}>
      <div className="dn-more" role="group" aria-label={t('dn.sl.more')}>
        {rows.map((r) => {
          const sub = r.off !== null ? offText(r.off) : SUB[r.id] === undefined ? null : t(SUB[r.id] as MessageKey);
          const danger = r.id === 'cancel';
          return (
            <button
              key={r.id}
              type="button"
              className={`tk-mi${danger ? ' tk-mi--danger' : ''}`}
              data-more={r.id}
              aria-disabled={r.off !== null ? 'true' : undefined}
              onClick={() => onPick(r)}
            >
              <span>
                <Ico name={ICON[r.id]} />
              </span>
              <span className="grow">
                <b>{r.id === 'release_other' ? fill(t(NAME[r.id]), { name: lockedBy ?? '' }) : t(NAME[r.id])}</b>
                {sub !== null && <small>{sub}</small>}
              </span>
              <Ico name="chev" />
            </button>
          );
        })}
      </div>
    </SheetFrame>
  );
}
