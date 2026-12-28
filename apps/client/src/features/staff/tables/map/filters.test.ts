import { describe, expect, it } from 'vitest';
import type { MapTile, TableMapBody } from '../contracts';
import { DN_WORD, tileFace } from './FloorTile';
import {
  floorHref,
  floorOf,
  floorSections,
  freeByFloor,
  legendKey,
  myFloors,
  isMine,
  lateOfTiles,
  minutesOpen,
  tileLateMin,
  needsYou,
  oneTilePerSeating,
  primaryFirst,
  routeFloor,
  sectionsOf,
  stateCounts,
  withFloor,
  zoneAssignee,
} from './filters';

// 02a v1.1.6 §8 Table map, Q-17, Q-25: the map's pure rules.

const ALI = { staff_id: 'ST-ALI', name: 'Ali' };
const SARA = { staff_id: 'ST-SARA', name: 'Sara' };
const BILAL = { staff_id: 'ST-BILAL', name: 'Bilal' };

function tile(table_id: string, over: Partial<MapTile> = {}): MapTile {
  return {
    table_id,
    name: table_id,
    seats: 4,
    archived: false,
    state: 'FREE',
    seating_id: null,
    party_size: null,
    primary_table_id: null,
    joined_table_names: [],
    holder: null,
    assignee: null,
    lock: null,
    opened_at: null,
    bill_requested_at: null,
    live_order_count: 0,
    ...over,
  };
}

const MAP: TableMapBody = {
  as_of_seq: 1,
  floors: [
    {
      floor_id: 'F1',
      name: 'Family hall',
      archived: false,
      zones: [
        { zone_id: 'Z1', name: 'Hall', tables: [tile('T1'), tile('T2')] },
        { zone_id: null, name: null, tables: [tile('T9')] },
        { zone_id: 'Z2', name: 'Cabins', tables: [tile('T3', { holder: ALI })] },
      ],
    },
    { floor_id: 'F2', name: 'Rooftop', archived: false, zones: [{ zone_id: 'Z3', name: 'Roof', tables: [tile('R1')] }] },
    { floor_id: '', name: null, archived: true, zones: [{ zone_id: null, name: null, tables: [tile('OLD', { archived: true, state: 'ORDERED' })] }] },
  ],
};

describe('[02a §8 Table map] filters', () => {
  it('[02a §8 Table map] zones in setup order, then No zone, then Archived tables', () => {
    const s = sectionsOf(MAP, { floor_id: null, filter: 'all', staffId: 'ST-ALI' });
    expect(s.map((x) => `${x.kind}:${x.name ?? ''}:${x.tiles.map((t) => t.table_id).join(',')}`)).toEqual([
      'zone:Hall:T1,T2',
      'zone:Cabins:T3',
      'none::T9',
      'zone:Roof:R1',
      'archived::OLD',
    ]);
    // a floor filter keeps that floor's zones and still ends with the archived group (it has no floor)
    expect(sectionsOf(MAP, { floor_id: 'F2', filter: 'all', staffId: null }).map((x) => x.kind)).toEqual(['zone', 'archived']);
  });

  it("[02q §3.5 H-2] Mine shows nobody's tables on my floors, never on another floor", () => {
    const nobody = { staff_id: 'unclaimed', name: null };
    const open = { state: 'ORDERED', holder: nobody } as Partial<MapTile>;
    const map: TableMapBody = {
      as_of_seq: 1,
      floors: [
        { floor_id: 'F', name: 'F', archived: false, zones: [{ zone_id: 'Z', name: 'Z', tables: [tile('A', { holder: ALI }), tile('B', { ...open, seating_id: 'SB', primary_table_id: 'B' }), tile('C', { holder: BILAL })] }] },
        { floor_id: 'G', name: 'G', archived: false, zones: [{ zone_id: 'Y', name: 'Y', tables: [tile('D', { ...open, seating_id: 'SD', primary_table_id: 'D' })] }] },
      ],
    };
    expect(sectionsOf(map, { floor_id: null, filter: 'mine', staffId: 'ST-ALI' }).flatMap((s) => s.tiles.map((t) => t.table_id))).toEqual(['A', 'B']);
    const floor = floorSections(map, { floor_id: null, filter: 'mine', staffId: 'ST-ALI', state: null }).flatMap((s) => s.tiles.map((t) => t.table_id));
    expect(floor).toContain('B');
    expect(floor).not.toContain('D');
  });

  it('[02a §8 Table map] Mine = tables I hold or am assigned', () => {
    const mine = tile('A', { holder: ALI });
    const assigned = tile('B', { assignee: ALI, holder: BILAL });
    const other = tile('C', { holder: BILAL, assignee: SARA });
    expect([mine, assigned, other].map((t) => isMine(t, 'ST-ALI'))).toEqual([true, true, false]);
    const map: TableMapBody = { as_of_seq: 1, floors: [{ floor_id: 'F', name: 'F', archived: false, zones: [{ zone_id: 'Z', name: 'Z', tables: [mine, assigned, other, tile('D')] }] }] };
    const s = sectionsOf(map, { floor_id: null, filter: 'mine', staffId: 'ST-ALI' });
    expect(s[0]?.tiles.map((t) => t.table_id)).toEqual(['A', 'B']);
    expect(sectionsOf(map, { floor_id: null, filter: 'mine', staffId: 'ST-ALI' })).toHaveLength(1);
    // a zone with nothing of mine is left out under Mine
    expect(sectionsOf(MAP, { floor_id: null, filter: 'mine', staffId: 'ST-SARA' })).toEqual([]);
  });

  it('[02a Q-25] zone heading names an assignee only when every tile of the zone has the same assignee', () => {
    expect(zoneAssignee([tile('A', { assignee: SARA }), tile('B', { assignee: SARA })])).toEqual(SARA);
    expect(zoneAssignee([tile('A', { assignee: SARA }), tile('B', { assignee: ALI })])).toBeNull();
    expect(zoneAssignee([tile('A', { assignee: SARA }), tile('B')])).toBeNull();
    expect(zoneAssignee([])).toBeNull();
  });

  it('[02a v1.1.17 DN-42] each tile counts once, by its face: late, ready, then its state word (Bill asked by its ask; Eating · Held)', () => {
    const tiles = [
      tile('A'),
      tile('B', { state: 'ORDERED', seating_id: 'S1', late_min: 3, ready_units: 2 }),
      tile('C', { state: 'FOOD_ON_TABLE', seating_id: 'S2', ready_units: 1 }),
      tile('D', { state: 'ORDERED', seating_id: 'S3', held_only: true, held_orders: 1 }),
      tile('E', { state: 'FOOD_ON_TABLE', seating_id: 'S4', bill_requested_at: 5 }),
      tile('F', { state: 'NEEDS_CLEANING', seating_id: 'S5', bill_requested_at: 5 }),
      tile('G', { state: 'ORDERED', seating_id: 'S6' }),
    ];
    const c = stateCounts(tiles);
    expect(c).toEqual({ FREE: 1, SEATED: 0, ORDERED: 1, LATE: 1, READY: 1, FOOD_ON_TABLE: 1, BILL_REQUESTED: 1, NEEDS_CLEANING: 1 });
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(tiles.length);
    // the same bucket as the tile's face
    const KIND: Record<string, string> = { late: 'LATE', ready: 'READY', bill: 'BILL_REQUESTED', food: 'ORDERED' };
    for (const x of tiles) {
      const f = tileFace(x, 10);
      const want = KIND[f.kind] ?? (f.word === 'dn.st.paid' ? 'NEEDS_CLEANING' : Object.entries(DN_WORD).find(([, w]) => w === f.word)?.[0]);
      expect(legendKey(x)).toBe(want);
    }
  });

  // ⚠️ 02a v1.1.22 DN-69 (QA16-2 MAJOR): counter items alone never count under Food ready (T1, T4, T5, T8, T13)
  it('[02a v1.1.22 DN-69] QA16-2: a tile with only counter items ready counts under its state, never READY', () => {
    expect(legendKey(tile('C1', { state: 'ORDERED', seating_id: 'S1', counter_ready_units: 2 }))).toBe('ORDERED');
    expect(legendKey(tile('C2', { state: 'BILL_REQUESTED', seating_id: 'S2', bill_requested_at: 5, counter_ready_units: 1 }))).toBe('BILL_REQUESTED');
    expect(stateCounts([tile('C1', { state: 'ORDERED', seating_id: 'S1', counter_ready_units: 2 })]).READY).toBe(0);
  });

  it('[02a v1.1.18 DN-47] (QA12-1) the counter\'s counts read paidState: "Paid · N coming" counts under Cooking, never To clean; "Paid" under To clean; late / ready still first', () => {
    const tiles = [
      tile('P1', { state: 'NEEDS_CLEANING', seating_id: 'S1', food_pending: true, unserved_count: 1 }),
      tile('P2', { state: 'NEEDS_CLEANING', seating_id: 'S2' }),
      tile('P3', { state: 'NEEDS_CLEANING', seating_id: 'S3', food_pending: true, unserved_count: 2, ready_units: 1 }),
      tile('P4', { state: 'NEEDS_CLEANING', seating_id: 'S4', food_pending: true, unserved_count: 2, late_min: 7, late_promise_ms: 1 }),
    ];
    expect(tiles.map(legendKey)).toEqual(['ORDERED', 'NEEDS_CLEANING', 'READY', 'LATE']);
    expect(stateCounts(tiles)).toMatchObject({ ORDERED: 1, NEEDS_CLEANING: 1, READY: 1, LATE: 1 });
  });

  // ⚠️ 02a v1.1.24 DN-76 (QA17-12 MINOR): the Late / Cooking chips count from the tiles' own live late rule
  // (tileLateMin: now − late_promise_ms), never the map's older late_min — three tiles late = Late 3, at once
  it('[02a v1.1.24 DN-76] a tile turning late since the map was read: its face reads Late and the chips count it Late, not Cooking', () => {
    const now = 1_000_000;
    const tiles = [
      tile('L1', { state: 'ORDERED', seating_id: 'S1', late_min: 4, late_promise_ms: now - 4 * 60_000 }),
      tile('L2', { state: 'ORDERED', seating_id: 'S2', late_min: null, late_promise_ms: now - 2 * 60_000 }),
      tile('L3', { state: 'ORDERED', seating_id: 'S3', late_min: null, late_promise_ms: now + 5 * 60_000 }),
    ];
    expect(tiles.map((x) => tileFace(x, now).kind)).toEqual(['late', 'late', expect.not.stringMatching(/^late$/)]);
    expect(stateCounts(tiles, now)).toMatchObject({ LATE: 2, ORDERED: 1 });
  });

  // ⚠️ 02a v1.1.24 DN-77 (QA17 NIT 32): one row per table — a paid table whose food is late reads "Late 9 min" once,
  // never also "Paid · 8 coming"
  it('[02a v1.1.24 DN-77] NIT 32: T2 paid with its food late is one Needs-you row (Late); paid with food on time stays "Paid · n coming"', () => {
    const tiles = [
      tile('T2', { state: 'NEEDS_CLEANING', seating_id: 'S2', food_pending: true, unserved_count: 8, late_min: 9, late_promise_ms: 1 }),
      tile('T3', { state: 'NEEDS_CLEANING', seating_id: 'S3', food_pending: true, unserved_count: 2 }),
    ];
    const rows = needsYou({ tiles, staffId: null, role: 'manager', nowMs: 10, calls: [] });
    expect(rows.map((r) => [r.table_id, r.kind, r.food ?? false])).toEqual([
      ['T2', 'late', false],
      ['T3', 'clean', true],
    ]);
  });

  // ⚠️ 02a v1.1.30 DN-93 (QA22-5): T7 handed over at the Pass read "with you · serve now" on the tile but "paid · 3
  // coming" in Needs you. The row takes its words from the tile's face.
  it('[02a v1.1.30 DN-93] QA22-5: a paid table the Pass handed food to reads "With you · serve now" in Needs you, as its tile', () => {
    const tiles = [
      tile('T7', { state: 'NEEDS_CLEANING', seating_id: 'S7', food_pending: true, unserved_count: 3, handed_units: 3 }),
      tile('T9', { state: 'NEEDS_CLEANING', seating_id: 'S9', food_pending: true, unserved_count: 1, handed_units: 1, cooking_rounds: 1 }),
      tile('T3', { state: 'NEEDS_CLEANING', seating_id: 'S3', food_pending: true, unserved_count: 2 }),
    ];
    for (const role of ['manager', 'cashier', 'taker'] as const) {
      const rows = needsYou({ tiles, staffId: null, role, everyone: true, nowMs: 10, calls: [] });
      const byTable = new Map(rows.map((r) => [r.table_id, r]));
      expect(tileFace(tiles[0]!, 10).kind, role).toBe('with_you');
      // ⚠️ 02a v1.1.32 DN-97: its own kind, `with_you` (was a `clean` row carrying `with_you`)
      expect([byTable.get('T7')?.kind, byTable.get('T9')?.kind], role).toEqual(['with_you', 'with_you']);
      expect(byTable.get('T7')?.with_you, role).toBe(0);
      expect(byTable.get('T9')?.with_you).toBe(1);
      expect(byTable.get('T3')?.with_you).toBeUndefined();
      expect([byTable.get('T3')?.food, byTable.get('T3')?.count]).toEqual([true, 2]);
    }
  });

  it('[02a v1.1.30 DN-93] QA22-5: a paid table whose face reads Late is its Late row for every role (the cashier too), never "Paid · n coming"', () => {
    const tiles = [tile('T2', { state: 'NEEDS_CLEANING', seating_id: 'S2', food_pending: true, unserved_count: 2, late_promise_ms: 1 })];
    const rows = needsYou({ tiles, staffId: null, role: 'cashier', nowMs: 10 * 60_000, calls: [] });
    expect(rows.map((r) => [r.table_id, r.kind])).toEqual([['T2', 'late']]);
  });

  it('[02a QA19-22] a paid table with food ready is one Needs-you row (Food ready), never also "Paid · n coming"', () => {
    const tiles = [tile('Family 1', { state: 'NEEDS_CLEANING', seating_id: 'SF', food_pending: true, unserved_count: 3, ready_lines: 2 })];
    const rows = needsYou({ tiles, staffId: null, role: 'manager', nowMs: 10, calls: [] });
    expect(rows.map((r) => [r.table_id, r.kind])).toEqual([['Family 1', 'ready']]);
  });

  it('[02a v1.1.20 DN-60] (QA14-22) the Bill asked chip = Needs you\'s Bill asked rows: an asked table whose face reads Ready / Late first still counts; a joined table once; the chip\'s filter keeps it', () => {
    const tiles = [
      tile('T4', { state: 'BILL_REQUESTED', seating_id: 'S4', bill_requested_at: 5, ready_units: 2 }),
      tile('T5', { state: 'BILL_REQUESTED', seating_id: 'S5', bill_requested_at: 5, late_min: 3, late_promise_ms: 1 }),
      tile('T6', { state: 'BILL_REQUESTED', seating_id: 'S6', bill_requested_at: 5, joined_table_names: ['T6', 'T7'] }),
      tile('T7', { state: 'BILL_REQUESTED', seating_id: 'S6', bill_requested_at: 5, joined_table_names: ['T6', 'T7'] }),
      tile('T8', { state: 'NEEDS_CLEANING', seating_id: 'S8', bill_requested_at: 5 }),
    ];
    const rows = needsYou({ tiles, staffId: null, role: 'manager', nowMs: 10, calls: [] }).filter((i) => i.kind === 'bill');
    expect(rows.map((i) => i.table_id)).toEqual(['T4', 'T5', 'T6']);
    const c = stateCounts(tiles);
    expect(c.BILL_REQUESTED).toBe(rows.length);
    expect(c).toMatchObject({ READY: 1, LATE: 1 });
    const body: TableMapBody = { as_of_seq: 1, floors: [{ floor_id: 'F1', name: 'F', archived: false, zones: [{ zone_id: 'Z1', name: 'Z', tables: tiles }] }] };
    const kept = floorSections(body, { floor_id: null, filter: 'all', staffId: null, state: 'BILL_REQUESTED' }).flatMap((x) => x.tiles.map((t) => t.table_id));
    expect(kept).toEqual(expect.arrayContaining(['T4', 'T5', 'T6']));
    expect(kept).not.toContain('T8');
  });

  it('[02a §8 Table map] counts per state and minutes open from the hub clock', () => {
    const c = stateCounts([tile('A'), tile('B', { state: 'BILL_REQUESTED' }), tile('C', { state: 'BILL_REQUESTED' })]);
    expect(c.FREE).toBe(1);
    expect(c.BILL_REQUESTED).toBe(2);
    expect(c.NEEDS_CLEANING).toBe(0);
    expect(minutesOpen(tile('A', { opened_at: 1_000_000 }), 1_000_000 + 32 * 60_000 + 59_000)).toBe(32);
    expect(minutesOpen(tile('A'), 5)).toBeNull();
  });

  it('[02a v1.1.14 DN-G3] late from the hub\'s late_min for every reader (Q-17 slip rows replaced); a free tile never late', () => {
    const tiles = [
      tile('TB4', { name: 'F4', joined_table_names: ['F4', 'F5'], seating_id: 'S1', state: 'ORDERED', late_min: 6 }),
      tile('TB5', { name: 'F5', joined_table_names: ['F4', 'F5'], seating_id: 'S1', state: 'ORDERED', late_min: 6 }),
      tile('TB7', { name: 'F7', state: 'ORDERED', seating_id: 'S7', late_min: null }),
      tile('TB8', { name: 'F8', late_min: 3 }),
    ];
    expect([...lateOfTiles(tiles, 0).entries()]).toEqual([
      ['TB4', 6],
      ['TB5', 6],
    ]);
  });

  it('[02a v1.1.17 DN-35 / 03a v1.2.18 LN-6] late is live from late_promise_ms (waiterLate): not at P, 1 min at P+1 ms, 6 min at P+5:01; null → not late; a free tile never', () => {
    const P = 50_000_000;
    const t1 = tile('T1', { state: 'ORDERED', seating_id: 'S1', late_promise_ms: P, late_min: 99 });
    expect(tileLateMin(t1, P)).toBeNull();
    expect(tileLateMin(t1, P + 1)).toBe(1);
    expect(tileLateMin(t1, P + 5 * 60_000 + 1_000)).toBe(6);
    expect(tileLateMin(tile('T2', { state: 'ORDERED', late_promise_ms: null, late_min: 4 }), P)).toBeNull();
    expect(tileLateMin(tile('T3', { late_promise_ms: P }), P + 60_000)).toBeNull();
    // an older hub (no late_promise_ms) → its late_min
    expect(tileLateMin(tile('T4', { state: 'ORDERED', late_min: 4 }), P)).toBe(4);
    expect([...lateOfTiles([t1], P + 2 * 60_000).entries()]).toEqual([['T1', 2]]);
  });

  it('[02a §8 Table map] the selected floor is the hash query ?floor=', () => {
    expect(floorOf('/tables')).toBeNull();
    expect(floorOf('/tables?floor=F%201')).toBe('F 1');
    expect(floorOf('/tables/TB4?seating_id=S1')).toBeNull();
    expect(floorHref('F 1')).toBe('/tables?floor=F%201');
    expect(floorHref(null)).toBe('/tables');
  });
});

describe('[02a §8 Table map] Needs you', () => {
  const NOW = 10_000_000;
  const base = (over: Partial<Parameters<typeof needsYou>[0]> = {}) =>
    needsYou({
      tiles: [],
      staffId: 'ST-ALI',
      role: 'taker',
      nowMs: NOW,
      
      calls: [],
      ...over,
    });

  it('[02a v1.1.17 DN-35 (lane lead H-8)] the late row\'s "Food was due" is late_promise_ms, never next_promise_ms ("Food together at")', () => {
    const tiles = [tile('F4', { state: 'ORDERED', holder: ALI, seating_id: 'S4', late_promise_ms: NOW - 3 * 60_000, next_promise_ms: NOW + 10 * 60_000 })];
    const late = lateOfTiles(tiles, NOW);
    expect(late.get('F4')).toBe(3);
    const row = base({ tiles }).find((i) => i.kind === 'late')!;
    expect(row.at).toBe(NOW - 3 * 60_000);
  });

  it('[02a §8 Table map] taker: my tables with Bill asked, late food, plus someone ordering on a table of my zone', () => {
    const tiles = [
      tile('F6', { state: 'BILL_REQUESTED', holder: ALI, bill_requested_at: NOW - 4 * 60_000, seating_id: 'S6' }),
      tile('F4', { state: 'ORDERED', holder: ALI, seating_id: 'S4', late_promise_ms: NOW - 6 * 60_000 }),
      tile('F7', { state: 'SEATED', holder: BILAL, assignee: ALI, lock: { ...BILAL, mine: false }, seating_id: 'S7' }),
      tile('F8', { state: 'NEEDS_CLEANING', holder: ALI, seating_id: 'S8' }),
      tile('F20', { state: 'BILL_REQUESTED', holder: SARA, bill_requested_at: NOW - 60_000 }),
    ];
    const items = base({ tiles });
    // ⚠️ 02a-DINE DN-4 (lane U1a): sorted by urgency — late, Bill asked, someone ordering, To clean
    expect(items.map((i) => `${i.table_id}:${i.kind}`)).toEqual(['F4:late', 'F6:bill', 'F7:ordering', 'F8:clean']);
    expect(items[1]).toMatchObject({ minutes: 4, mine: true });
    expect(items[0]).toMatchObject({ minutes: 6 });
    expect(items[2]).toMatchObject({ who: 'Bilal' });
  });

  it('[02a §8 Table map] waiter (no take-order): no New order; Needs you = calls and cleaning', () => {
    const tiles = [
      tile('F6', { state: 'BILL_REQUESTED', holder: ALI, bill_requested_at: NOW - 60_000 }),
      tile('F8', { state: 'NEEDS_CLEANING' }),
      tile('F4', { state: 'ORDERED', holder: ALI }),
    ];
    const calls = [{ table_id: 'F4', requester: 'Ali', raised_at: NOW - 2 * 60_000, alert_id: 'C1' }];
    const items = base({ role: 'waiter', staffId: 'ST-RASHID', tiles, calls });
    expect(items.map((i) => `${i.table_id}:${i.kind}`)).toEqual(['F4:call', 'F8:clean']);
  });

  it('[02a §8 Table map] cashier kiosk: every Bill asked and every table to clean', () => {
    const tiles = [
      tile('F6', { state: 'BILL_REQUESTED', holder: ALI, bill_requested_at: NOW - 4 * 60_000 }),
      tile('F8', { state: 'NEEDS_CLEANING' }),
      tile('F1'),
    ];
    const items = base({ role: 'cashier', staffId: 'ST-SANA', tiles });
    expect(items.map((i) => `${i.table_id}:${i.kind}`)).toEqual(['F6:bill', 'F8:clean']);
    expect(items[0]).toMatchObject({ mine: false, who: 'Ali' });
  });
  it('[02b v1.0.41 QA7-23 R7-23] a joined table (T4 + T5) is one line per need, counted once — also once it is paid and waits for cleaning', () => {
    const joined = { joined_table_names: ['T4', 'T5'], primary_table_id: 'T4' };
    const open = [
      tile('T4', { ...joined, state: 'BILL_REQUESTED', holder: ALI, bill_requested_at: NOW - 60_000, seating_id: 'S45', late_promise_ms: NOW - 3 * 60_000 }),
      tile('T5', { ...joined, state: 'BILL_REQUESTED', holder: ALI, bill_requested_at: NOW - 60_000, seating_id: 'S45', late_promise_ms: NOW - 3 * 60_000 }),
    ];
    const items = base({ tiles: open });
    // the row ORDER is 02a-DINE DN-4's (tested there); QA7-23 only asks that each need is listed once
    expect(items.map((i) => `${i.name}:${i.kind}`).sort()).toEqual(['T4 + T5:bill', 'T4 + T5:late']);
    const paid = [tile('T4', { ...joined, state: 'NEEDS_CLEANING', holder: ALI, seating_id: null }), tile('T5', { ...joined, state: 'NEEDS_CLEANING', holder: ALI, seating_id: null })];
    expect(base({ tiles: paid }).map((i) => `${i.name}:${i.kind}`)).toEqual(['T4 + T5:clean']);
    expect(base({ role: 'cashier', tiles: paid }).map((i) => `${i.name}:${i.kind}`)).toEqual(['T4 + T5:clean']);
  });
});

// ⚠️ 02a-DINE (lane U1a): the Dine in floor's rules — DN-1 / G17 headings, DN-G15 one tile per seating, Mine with the
// free tables, the legend's state filter, the floor kept in the sheet's route, the picker's free tables.
describe('[02a-DINE U1a] floor rules', () => {
  const ME = 'ST-ALI';
  const DINE: TableMapBody = {
    as_of_seq: 1,
    floors: [
      {
        floor_id: 'G',
        name: 'Ground',
        archived: false,
        zones: [
          { zone_id: null, name: null, tables: [tile('G1', { state: 'ORDERED', seating_id: 'S1', holder: ALI, primary_table_id: 'G1', joined_table_names: ['G1'] }), tile('G2'), tile('G3', { seats: null })] },
        ],
      },
      {
        floor_id: 'F',
        name: 'Family Hall',
        archived: false,
        zones: [
          {
            zone_id: 'ZC',
            name: 'Cabins',
            tables: [
              // a merged party listed on both tables, the joined table first (D1-33)
              tile('F2', { state: 'FOOD_ON_TABLE', seating_id: 'S9', holder: BILAL, primary_table_id: 'F1', joined_table_names: ['F2', 'F1'] }),
              tile('F1', { state: 'FOOD_ON_TABLE', seating_id: 'S9', holder: BILAL, primary_table_id: 'F1', joined_table_names: ['F2', 'F1'] }),
              tile('F3', { state: 'BILL_REQUESTED', seating_id: 'S3', holder: SARA }),
            ],
          },
          { zone_id: null, name: null, tables: [tile('F5', { seats: 6 })] },
        ],
      },
      { floor_id: '', name: null, archived: true, zones: [{ zone_id: null, name: null, tables: [tile('OLD', { archived: true })] }] },
    ],
  };

  it('[02a-DINE DN-1 G17] headings are the floor name, then the zone when there is one — never "No zone"; archived last', () => {
    const s = floorSections(DINE, { floor_id: null, filter: 'all', staffId: ME, state: null });
    expect(s.map((x) => `${x.floor ?? ''}|${x.zone ?? ''}|${x.kind}`)).toEqual(['Ground||floor', 'Family Hall|Cabins|floor', 'Family Hall||floor', '||archived']);
    expect(floorSections(DINE, { floor_id: 'F', filter: 'all', staffId: ME, state: null }).map((x) => x.key)).toEqual(['F:ZC', 'F:none', 'archived']);
  });

  it('[02a-DINE DN-G15 D1-32] a merged seating is ONE tile — its primary table\'s', () => {
    expect([...oneTilePerSeating(DINE)].sort()).toEqual(['F1', 'F3', 'F5', 'G1', 'G2', 'G3', 'OLD']);
    const cabins = floorSections(DINE, { floor_id: 'F', filter: 'all', staffId: ME, state: null })[0];
    expect(cabins?.tiles.map((x) => x.table_id)).toEqual(['F1', 'F3']);
  });

  it('[02a-DINE DN-G15 D1-33] one label order everywhere: the primary table first', () => {
    const tidy = primaryFirst(DINE);
    const f2 = tidy.floors[1]?.zones[0]?.tables[0];
    expect(f2?.joined_table_names).toEqual(['F1', 'F2']);
    // nothing to change → the same object (no re-render for the readers)
    expect(primaryFirst(tidy)).toBe(tidy);
  });

  it('[02a-DINE] Mine keeps my tables and every free table; the legend keeps one state', () => {
    const mine = floorSections(DINE, { floor_id: null, filter: 'mine', staffId: ME, state: null }).flatMap((x) => x.tiles.map((t) => t.table_id));
    // ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): the free tables on my floors only — Family Hall's F5 is not on Ali's floor
    expect(mine).toEqual(['G1', 'G2', 'G3']);
    const bills = floorSections(DINE, { floor_id: null, filter: 'all', staffId: ME, state: 'BILL_REQUESTED' }).flatMap((x) => x.tiles.map((t) => t.table_id));
    expect(bills).toEqual(['F3']);
  });

  it('[02a-DINE DN-1] the floor stays in the sheet\'s route; a sheet without it says nothing', () => {
    expect(withFloor('/tables/F1?seating_id=S9', 'F')).toBe('/tables/F1?seating_id=S9&floor=F');
    expect(withFloor('/tables/G2', 'G')).toBe('/tables/G2?floor=G');
    expect(withFloor('/tables/G2', null)).toBe('/tables/G2');
    expect(routeFloor('/tables/F1?seating_id=S9&floor=F')).toBe('F');
    expect(routeFloor('/tables/F1?seating_id=S9')).toBeUndefined();
    expect(routeFloor('/tables?floor=G')).toBe('G');
    expect(routeFloor('/tables')).toBeNull();
    expect(routeFloor('/orders')).toBeUndefined();
  });

  it('[02a-DINE DN-G1] Seat a table lists the free tables by floor (archived never)', () => {
    expect(freeByFloor(DINE).map((f) => `${f.name ?? ''}:${f.tiles.map((t) => t.table_id).join(',')}`)).toEqual(['Ground:G2,G3', 'Family Hall:F5']);
  });

  it('[02a v1.1.17 DN-41] my floors: a floor with a table I hold or am assigned; none → null (every floor)', () => {
    expect([...(myFloors(DINE, ME) ?? [])]).toEqual(['G']);
    expect([...(myFloors(DINE, SARA.staff_id) ?? [])]).toEqual(['F']);
    expect(myFloors(DINE, 'ST-NOBODY')).toBeNull();
    expect(myFloors(DINE, null)).toBeNull();
    const assigned = { ...DINE, floors: DINE.floors.map((f) => (f.floor_id === 'F' ? { ...f, zones: f.zones.map((z) => (z.zone_id === null ? { ...z, tables: [tile('F5', { assignee: ALI })] } : z)) } : f)) };
    expect([...(myFloors(assigned, ME) ?? [])]).toEqual(['G', 'F']);
    expect(freeByFloor(DINE, myFloors(DINE, ME)).map((f) => f.name)).toEqual(['Ground']);
    expect(freeByFloor(DINE, null).map((f) => f.name)).toEqual(['Ground', 'Family Hall']);
    const nobody = floorSections(DINE, { floor_id: null, filter: 'mine', staffId: 'ST-NOBODY', state: null }).flatMap((x) => x.tiles.map((t) => t.table_id));
    expect(nobody).toEqual(['G2', 'G3', 'F5']);
  });

  it('[02a-DINE DN-4] Needs you: one row per seating (a merged party once), the oldest bill first', () => {
    const NOW = 10_000_000;
    const tiles = [
      tile('F1', { state: 'BILL_REQUESTED', seating_id: 'S9', holder: ALI, bill_requested_at: NOW - 2 * 60_000, joined_table_names: ['F1', 'F2'] }),
      tile('F2', { state: 'BILL_REQUESTED', seating_id: 'S9', holder: ALI, bill_requested_at: NOW - 2 * 60_000, joined_table_names: ['F1', 'F2'] }),
      tile('G4', { state: 'BILL_REQUESTED', seating_id: 'S4', holder: ALI, bill_requested_at: NOW - 9 * 60_000 }),
    ];
    const items = needsYou({ tiles, staffId: ME, role: 'taker', nowMs: NOW, calls: [] });
    expect(items.map((i) => `${i.name}:${i.minutes}`)).toEqual(['G4:9', 'F1 + F2:2']);
  });

  // ⚠️ 02a v1.1.22 DN-72 (QA16-13 MINOR): Everyone shows everyone — a taker's Needs you on Everyone lists every seating's
  // Food ready / late / Bill asked / To clean rows (with the holder's name); Mine keeps their own
  it('[02a v1.1.22 DN-72] QA16-13: a taker on Everyone sees every asked bill; on Mine only theirs', () => {
    const NOW = 10_000_000;
    const other = { staff_id: 'ST-OWAIS', name: 'Owais' };
    const tiles = [
      tile('G4', { state: 'BILL_REQUESTED', seating_id: 'S4', holder: ALI, bill_requested_at: NOW - 9 * 60_000 }),
      tile('G5', { state: 'BILL_REQUESTED', seating_id: 'S5', holder: other, bill_requested_at: NOW - 3 * 60_000 }),
    ];
    const mine = needsYou({ tiles, staffId: ME, role: 'taker', nowMs: NOW, calls: [] });
    expect(mine.filter((i) => i.kind === 'bill').map((i) => i.name)).toEqual(['G4']);
    const all = needsYou({ tiles, staffId: ME, role: 'taker', everyone: true, nowMs: NOW, calls: [] });
    expect(all.filter((i) => i.kind === 'bill').map((i) => `${i.name}:${i.who ?? ''}`)).toEqual(['G4:', 'G5:Owais']);
  });
});
