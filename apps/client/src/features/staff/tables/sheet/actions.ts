import type { TableState } from '@pos/domain';
import type { MessageKey } from '../../../../i18n';
import type { Permissions } from '../../shell/permissions';
import type { MapTile } from '../contracts';
import { isNobodys } from '../nobody';
import { paidState } from '../paid-state';

// 02a §8 Table sheet, Rules (R5), Offline; §3.15 (02-S06 frames TableSheet, …Assignee, …Other, …Waiter, …Manager,
// …Clean, …Offline). Which buttons the sheet shows for one tile, from the person's grants only (Q-15: no floor
// list; `requires_approval` = not granted). A shown button that cannot act now is `off` with the reason shown on
// tap (handoff PROMPT step 6). Offline every hub-only action is off "Needs the hub"; Ask for bill and Clean go
// through the queue (§8 Offline).

export type ActionId =
  | 'take_order'
  | 'add_items'
  | 'take_over'
  // 02q §3.5 H-2: "I'll take it" on a table of nobody
  | 'claim'
  | 'mark_clean'
  | 'bill'
  | 'call'
  | 'hand'
  | 'more'
  | 'force_move'
  | 'release_other'
  | 'release_mine'
  | 'move'
  | 'join'
  | 'split'
  | 'clean'
  // ⚠️ 02a v1.1.18 DN-48 (QA12-1 (3)): a paid seating's Add slot — the order screen, no OpenTable; its Send is a new bill
  | 'new_bill'
  // 04 v1.0.5 §8 Cancel table (row S-1): added under More by TableSheet, never by sheetModel
  | 'cancel_table';

export interface SheetAction {
  id: ActionId;
  /** why it cannot act now (shown on tap), or null */
  off: MessageKey | null;
  /** a hub-only action (wifi-off mark while offline) */
  needsHub: boolean;
  /** the primary Take order while someone else holds the lock: a tap shows TableBusy */
  busy?: boolean;
}

export type SheetTitle = { kind: 'mine' } | { kind: 'theirs'; name: string } | { kind: 'nobody' } | { kind: 'clean' } | { kind: 'free' };

export interface SheetModel {
  title: SheetTitle;
  primary: SheetAction | null;
  /** the action grid (≤ 4, More last when it has items) */
  acts: SheetAction[];
  /** under More */
  more: SheetAction[];
  /** the read-only line: someone else's table, or a waiter */
  note: 'read_only' | 'waiter' | null;
  offline: boolean;
  /** someone else's lock (the padlock line, TableBusy) */
  lockedBy: { name: string } | null;
  /** my own lock on another screen (TableBusyOwn, T15) */
  ownElsewhere: boolean;
}

/** Ask for bill and Clean are queueable (00 v1.8 H-1); everything else needs the hub. */
const QUEUEABLE: ReadonlySet<ActionId> = new Set(['bill', 'clean', 'mark_clean']);

export function sheetModel(tile: MapTile, me: string | null, perms: Permissions, online: boolean): SheetModel {
  const takeOrder = perms.allowed('take-order');
  const anywhere = perms.allowed('take-order-anywhere');
  const force = perms.allowed('force-release-table-lock');
  const cleanGrant = perms.allowed('clean-table');
  const offline = !online;

  const lock = tile.lock;
  const ownElsewhere = lock !== null && me !== null && lock.staff_id === me && !lock.mine;
  const lockedBy = lock !== null && lock.staff_id !== me ? { name: lock.name ?? '' } : null;

  const act = (id: ActionId, why: MessageKey | null = null, busy = false): SheetAction => {
    const needsHub = !QUEUEABLE.has(id);
    const off = offline && needsHub ? 'tables.toast.needs_hub' : why;
    return busy ? { id, off, needsHub, busy } : { id, off, needsHub };
  };
  const withMore = (acts: SheetAction[], more: SheetAction[]): SheetAction[] =>
    more.length === 0 ? acts : [...acts, { id: 'more', off: more.every((a) => a.off !== null) ? 'tables.toast.needs_hub' : null, needsHub: false }];
  const model = (title: SheetTitle, primary: SheetAction | null, acts: SheetAction[], more: SheetAction[], note: SheetModel['note']): SheetModel => ({
    title,
    primary,
    acts: withMore(acts, more),
    more,
    note,
    offline,
    lockedBy,
    ownElsewhere,
  });

  // a free table: open a new seating
  if (tile.seating_id === null) return model({ kind: 'free' }, takeOrder ? act('take_order') : null, [], [], takeOrder ? null : 'waiter');

  const mine = me !== null && tile.holder?.staff_id === me;
  const nobodys = isNobodys(tile);

  // ⚠️ 02a v1.1.18 DN-48 (QA12-1): paying closes the bill, never the table. The paid seating keeps the U3 sheet: Start a
  // new bill (as Add: the holder or take-order-anywhere; needs the hub — a queued SubmitOrder on a paid seating is
  // refused, §4.2) and Mark clean (the Clean slot). "Paid" (nothing coming) also puts Mark clean on top; "Paid · N
  // coming" never does (DN-47's paidState, the one rule).
  if (tile.state === 'NEEDS_CLEANING') {
    const clean = cleanGrant ? act('mark_clean') : null;
    const newBill = takeOrder && (mine || anywhere || nobodys) ? [act('new_bill', null, lockedBy !== null)] : [];
    const title: SheetTitle = tile.holder === null ? { kind: 'clean' } : nobodys ? { kind: 'nobody' } : mine ? { kind: 'mine' } : { kind: 'theirs', name: tile.holder.name ?? '' };
    return model(title, paidState(tile)?.kind === 'paid' ? clean : null, [...newBill, ...(clean === null ? [] : [clean])], [], null);
  }

  const assignee = me !== null && tile.assignee?.staff_id === me;
  const title: SheetTitle = mine ? { kind: 'mine' } : { kind: 'theirs', name: tile.holder?.name ?? '' };
  const hasOrders = tile.live_order_count > 0;

  // ⚠️ 02a v1.1.16 DN-29 (v1.1.14 DN-14): on a seated table Add stays live offline — the order screen queues its
  // SubmitOrder for this seating (02b §3.12); only on my own table (a replay never takes a lock); opening a FREE table
  // or another's table needs the hub
  const open = (): SheetAction => {
    const a = act(hasOrders && mine ? 'add_items' : 'take_order', null, lockedBy !== null);
    return offline && mine ? { ...a, off: null, needsHub: false } : a;
  };
  let primary: SheetAction | null = null;
  if (takeOrder && mine) primary = open();
  else if (takeOrder && assignee) primary = act('take_over');
  else if (takeOrder && anywhere) primary = open();

  const bill = takeOrder ? [act('bill', hasOrders ? null : 'tables.err.TABLE_NO_ORDERS')] : [];
  const call = takeOrder ? [act('call')] : [];
  const clean = cleanGrant ? [act('clean', hasOrders ? 'tables.err.TABLE_HAS_OPEN_ORDERS' : null)] : [];
  const joined = tile.joined_table_names.length > 1;
  // 02q H-2: nobody's table → take it first; Bill and Call need no holder
  if (nobodys) return model({ kind: 'nobody' }, takeOrder ? act('claim') : null, [...bill, ...call], [], takeOrder ? null : 'waiter');
  const party = [act('move', joined ? 'sheet.split_first' : null), act('join'), act('split')];

  if (mine && takeOrder) {
    const more = [...party, ...(lock?.mine === true ? [act('release_mine')] : []), ...(hasOrders ? [] : clean)];
    return model(title, primary, [...bill, ...call, act('hand')], more, null);
  }
  if (force) {
    // the manager (02-S06 TableSheetManager): release / force move first, hand over and the party moves under More
    // Hand over, Move, Join, Split register `take-order` (§6.7, §6.9–§6.11; force is their second permission, §3.15)
    const first = lockedBy !== null ? [act('release_other')] : call;
    const more = [...(takeOrder ? [act('hand'), ...party] : []), ...(hasOrders ? [] : clean)];
    return model(title, primary, [...first, act('force_move'), ...bill], more, null);
  }
  // a Take order primary (take-order-anywhere) contradicts "Only Ali or a manager can take orders"
  const note: SheetModel['note'] = !takeOrder ? 'waiter' : assignee || primary !== null ? null : 'read_only';
  return model(title, primary, [...bill, ...call, ...clean], [], note);
}

/** 02a §3.1: the CSS / string word of a state (`s-<word>`, `c-<word>`, `tables.state.<word>`). */
export const STATE_WORD: Record<TableState, 'free' | 'seated' | 'ordered' | 'eating' | 'bill' | 'clean'> = {
  FREE: 'free',
  SEATED: 'seated',
  ORDERED: 'ordered',
  FOOD_ON_TABLE: 'eating',
  BILL_REQUESTED: 'bill',
  NEEDS_CLEANING: 'clean',
};

export const stateKey = (state: TableState): MessageKey => `tables.state.${STATE_WORD[state]}`;
