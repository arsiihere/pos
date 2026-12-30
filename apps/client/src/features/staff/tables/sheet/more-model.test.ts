import { describe, expect, it } from 'vitest';
import type { Resolution } from '../../api';
import { createPermissions } from '../../shell/permissions';
import type { MapTile } from '../contracts';
import { moreRows, type MoreRow } from './more-model';

// ⚠️ 02a v1.1.16 §8 More (DN-23; review H-17): tests #124 – #126, #135 (the rows part).

const ME = 'ST-ALI';
const allow: Resolution = { grant: 'allowed', scope: 'branch' };
const perms = (...names: string[]) => createPermissions(Object.fromEntries(names.map((n) => [n, allow])));
const OWAIS = { staff_id: 'ST-OWA', name: 'Owais' };

function tile(over: Partial<MapTile> = {}): MapTile {
  return {
    table_id: 'TB5',
    name: 'G5',
    seats: 4,
    archived: false,
    state: 'ORDERED',
    seating_id: 'S5',
    party_size: 3,
    primary_table_id: 'TB5',
    joined_table_names: ['G5'],
    holder: { staff_id: ME, name: 'Ali' },
    assignee: null,
    lock: null,
    opened_at: 0,
    bill_requested_at: null,
    live_order_count: 2,
    ...over,
  };
}
const ids = (rows: MoreRow[]) => rows.map((r) => r.id);
const off = (rows: MoreRow[], id: string) => rows.find((r) => r.id === id)?.off ?? null;
const holderPerms = perms('take-order', 'clean-table');

describe('[02a v1.1.16 DN-23] More rows', () => {
  it('#124 a holder: Move · Join · Split · Give · Call a helper · Guests left · Cancel, in that order; then Let go of my lock', () => {
    const rows = moreRows({ tile: tile({ lock: { staff_id: ME, name: 'Ali', mine: true } }), me: ME, perms: holderPerms, online: true, canCancel: true });
    expect(ids(rows)).toEqual(['move', 'join', 'split', 'give', 'call', 'guests_left', 'cancel', 'release_mine']);
    expect(rows.find((r) => r.id === 'give')?.give).toBe('hand');
    // with an order: Guests left greyed "only when nothing was ordered"; Split live
    expect(off(rows, 'guests_left')).toEqual({ key: 'dn.mo.release_s' });
    expect(off(rows, 'split')).toBeNull();
    expect(off(rows, 'move')).toBeNull();
  });

  it('#125 no order: Split greyed "needs an order to split", Guests left live, no Cancel row; a joined seating: Split live, Move "split it first"', () => {
    const empty = moreRows({ tile: tile({ state: 'SEATED', live_order_count: 0 }), me: ME, perms: holderPerms, online: true, canCancel: true });
    expect(off(empty, 'split')).toEqual({ key: 'dn.mo.split_s' });
    expect(off(empty, 'guests_left')).toBeNull();
    expect(ids(empty)).not.toContain('cancel');
    const joined = moreRows({ tile: tile({ state: 'SEATED', live_order_count: 0, joined_table_names: ['G5', 'G6'] }), me: ME, perms: holderPerms, online: true, canCancel: false });
    expect(off(joined, 'split')).toBeNull();
    expect(off(joined, 'move')).toEqual({ key: 'dn.mo.split_first' });
  });

  it('#126 offline: every row greyed "Needs the hub" except Guests left (queued)', () => {
    const rows = moreRows({ tile: tile({ state: 'SEATED', live_order_count: 0 }), me: ME, perms: holderPerms, online: false, canCancel: false });
    for (const r of rows) expect(r.off).toEqual(r.id === 'guests_left' ? null : { key: 'tables.toast.needs_hub' });
    expect(ids(rows)).toEqual(['move', 'join', 'split', 'give', 'call', 'guests_left']);
  });

  it('#135 a non-holder without force-release-table-lock: no Move · Join · Split · Give · Cancel; Call and Guests left by their grants, Guests left greyed "Owais\'s table"', () => {
    const rows = moreRows({ tile: tile({ holder: OWAIS, assignee: { staff_id: ME, name: 'Ali' }, live_order_count: 0, state: 'SEATED' }), me: ME, perms: holderPerms, online: true, canCancel: true });
    expect(ids(rows)).toEqual(['call', 'guests_left']);
    expect(off(rows, 'guests_left')).toEqual({ key: 'dn.mo.theirs', name: 'Owais' });
    // a waiter (clean-table only): Guests left only
    expect(ids(moreRows({ tile: tile({ holder: OWAIS }), me: ME, perms: perms('clean-table'), online: true, canCancel: false }))).toEqual(['guests_left']);
  });

  it('a manager (force) on another\'s locked table: the party rows, Give as Force move, Cancel live, Release Owais\'s lock last', () => {
    const rows = moreRows({
      tile: tile({ holder: OWAIS, lock: { ...OWAIS, mine: false } }),
      me: ME,
      perms: perms('take-order', 'clean-table', 'force-release-table-lock'),
      online: true,
      canCancel: true,
    });
    expect(ids(rows)).toEqual(['move', 'join', 'split', 'give', 'call', 'guests_left', 'cancel', 'release_other']);
    expect(rows.find((r) => r.id === 'give')?.give).toBe('force');
    expect(off(rows, 'cancel')).toBeNull();
  });
});

describe('02q V-11, V-12: Phones at this table', () => {
  it('only where guests order from their phones, for whoever may take orders; needs the hub', () => {
    const rows = (o: object) => moreRows({ tile: tile(), me: ME, perms: holderPerms, online: true, canCancel: false, ...o });
    expect(ids(rows({}))).not.toContain('phones');
    expect(ids(rows({ phones: true }))).toEqual(['move', 'join', 'split', 'give', 'call', 'phones', 'guests_left']);
    expect(ids(rows({ phones: true, perms: perms('clean-table') }))).not.toContain('phones');
    expect(off(rows({ phones: true, online: false }), 'phones')).toEqual({ key: 'tables.toast.needs_hub' });
  });
});
