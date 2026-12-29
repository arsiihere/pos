import type { MessageKey } from '../../../../i18n';
import type { Permissions } from '../../shell/permissions';
import { isNobodys } from '../nobody';
import type { MapTile } from '../contracts';

// ⚠️ 02a v1.1.16 §8 More (DN-23, frame SheetMore; review H-7, H-8, H-17): the rows of the More sheet, always in this
// order — Move · Join · Split · Give · Call a helper · Guests left · Cancel — then, only when they apply, Let go of the
// table (my own lock) and Release Ali's lock. A row the person's grants never allow is not drawn; a row that cannot act
// now is drawn greyed with its reason (the sub-line, said again on tap). The greying is a hint from the data the sheet
// already has; the hub still decides every row. Offline every row but Guests left is "Needs the hub".

export type MoreId = 'move' | 'join' | 'split' | 'give' | 'call' | 'phones' | 'guests_left' | 'cancel' | 'release_mine' | 'release_other';

/** why a row cannot act now: a message key, with `{name}` for "Owais's table" */
export interface MoreOff {
  key: MessageKey;
  name?: string;
}

export interface MoreRow {
  id: MoreId;
  off: MoreOff | null;
  /** Give: the holder hands over (`RequestTableHandover`); a force holder on another's table moves it (`ForceMoveTable`) */
  give?: 'hand' | 'force';
}

export interface MoreInput {
  tile: MapTile;
  me: string | null;
  perms: Permissions;
  online: boolean;
  /** 04 §8 Cancel table: a void-item grant (allowed or requires_approval) and a live round on the seating */
  canCancel: boolean;
  /** 02q V-11, V-12: guests order from their phones in this branch */
  phones?: boolean;
}

const NEEDS_HUB: MoreOff = { key: 'tables.toast.needs_hub' };

export function moreRows({ tile, me, perms, online, canCancel, phones = false }: MoreInput): MoreRow[] {
  const takeOrder = perms.allowed('take-order');
  const force = perms.allowed('force-release-table-lock');
  const mine = me !== null && tile.holder?.staff_id === me;
  const hasOrders = tile.live_order_count > 0;
  const joined = tile.joined_table_names.length > 1;
  // H-17: a person who is not the holder and has no force gets no Move · Join · Split · Give · Cancel rows
  const party = takeOrder && (mine || force);
  const lockedBy = tile.lock !== null && tile.lock.staff_id !== me;

  const rows: MoreRow[] = [];
  const row = (id: MoreId, off: MoreOff | null = null, extra: Partial<MoreRow> = {}) => rows.push({ id, off: !online && id !== 'guests_left' ? NEEDS_HUB : off, ...extra });

  if (party) {
    row('move', joined ? { key: 'dn.mo.split_first' } : null);
    row('join');
    row('split', !hasOrders && !joined ? { key: 'dn.mo.split_s' } : null);
  }
  if (takeOrder && mine) row('give', null, { give: 'hand' });
  else if (force && !mine) row('give', null, { give: 'force' });
  if (takeOrder) row('call');
  if (takeOrder && phones) row('phones');
  if (perms.allowed('clean-table')) {
    const theirs = !mine && !force && !isNobodys(tile) ? { key: 'dn.mo.theirs' as const, name: tile.holder?.name ?? '' } : null;
    row('guests_left', hasOrders ? { key: 'dn.mo.release_s' } : theirs);
  }
  // a seating with no order: nothing to cancel (Guests left frees it)
  if (canCancel && hasOrders && (mine || force)) row('cancel');
  if (tile.lock?.mine === true) row('release_mine');
  if (force && lockedBy) row('release_other');
  return rows;
}
