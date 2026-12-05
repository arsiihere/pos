import type { EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import { append, appendOrder, fireLines } from '../../../hub/test/kds/fixtures';
import { FX } from '../../../hub/test/orders/fixtures';
import { raiseVoid } from '../../../hub/test/voids/fixtures';
import { FLOOR, type Scene, type Seeder } from './dine-demo';

// ⚠️ 02a-DINE lane U1b (02a v1.1.14 §6.17 DN-3 / DN-G3, DN-G15, DN-G17, DN-G18; 01d v1.3.25 DN-16a): the Floor frames'
// tables with real orders, so every tile number comes from the hub: G1 cooking (Food 9:1x PM, next_promise_ms), G2
// Food ready · 3 (03b MarkReadyToServe → ready_lines), G4 / F4 / R5 Bill asked, G5 seated, G6 / R1 eating, G7 to clean,
// F1 + F2 eating with the naan held after the karahi (held_orders), F3 / R3 late (late_min), R2 cooking, and Bilal's
// void on G1 waiting for the manager (FloorKiosk "Floor now" approvals). Minutes before the frame's 9:04 PM.

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
const engine = (s: Seeder) => s.hub.deps.state.get() as EngineState;

/** FireDispatched → ItemStarted → (ItemDone) for the lines not yet that far (03b's own events, source tap). */
function cook(s: Seeder, order_id: string, ids: string[], to: 'cooking' | 'done'): void {
  const lines = () => engine(s).lines;
  const unfired = ids.filter((id) => lines()[id]?.fired_at === null);
  for (const station of new Set(unfired.map((id) => lines()[id]!.station_id))) fireLines(s.hub, station, unfired.filter((id) => lines()[id]!.station_id === station));
  const added = ids.filter((id) => lines()[id]?.stage === 'added');
  if (added.length > 0) append(s.hub, added.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: s.hub.clock.branchNow() + 1_000, source: 'tap' })));
  const cooking = to === 'done' ? ids.filter((id) => lines()[id]?.stage === 'cooking') : [];
  if (cooking.length > 0) append(s.hub, cooking.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: s.hub.clock.branchNow() + 1_000, source: 'tap' })));
}

/** Cooked, served and the round's OrderFoodServed (what MarkServed appends with the last line, 02b); every line of the
 *  round, the unit lines a quantity split into included ("F1-R-p2"). */
function eaten(s: Seeder, order_id: string, by: string): void {
  const ids = [...engine(s).orders[order_id]!.line_ids];
  cook(s, order_id, ids, 'done');
  append(s.hub, [on(order_id, 'ItemServed', { order_item_ids: ids, source: 'tap' })], { actor: by });
  append(s.hub, [on(order_id, 'OrderFoodServed', { order_id })], { actor: by });
}

const seat = (s: Seeder, table: string, holder: string, party: number) =>
  s.event('table', table, 'TableOpened', { table_id: table, seating_id: `seat-${table}`, holder_staff_id: holder, party_size: party }, holder);
const bill = (s: Seeder, table: string, holder: string) => s.event('table', table, 'BillRequested', { seating_id: `seat-${table}`, table_id: table, by_staff_id: holder }, holder);

type L = [id: string, item: string, qty?: number];
const order = (s: Seeder, table: string, order_id: string, by: string, lines: L[]) =>
  appendOrder(s.hub, { order_type: 'dine_in', seating_id: `seat-${table}`, order_id, placed_by: by, lines: lines.map(([order_item_id, item_id, quantity]) => ({ order_item_id, item_id, ...(quantity === undefined ? {} : { quantity }) })) });

/** A roomier kitchen than the fixture's 4 slots, so each round's promise is its own cook time, not a queue. */
const roomy = (m: BranchConfig): BranchConfig => ({ ...m, stations: m.stations.map((st) => ({ ...st, capacity: 40 })) });

export const TILES: Scene = {
  floors: FLOOR.floors,
  seats: [],
  u3: true,
  menu: roomy,
  seed: async (s) => {
    const { piece: KARAHI, naan: NAAN, optionItem: RAITA, ready: WATER } = FX;
    s.at(62);
    seat(s, 'G4', 'S_BILAL', 6);
    seat(s, 'G7', 'S_OWAIS', 2);
    seat(s, 'R5', 'S_OWAIS', 3);
    s.at(56);
    order(s, 'G4', 'o-G4', 'S_BILAL', [['G4-K', KARAHI], ['G4-N', NAAN, 6]]);
    order(s, 'G7', 'o-G7', 'S_OWAIS', [['G7-N', NAAN, 2]]);
    order(s, 'R5', 'o-R5', 'S_OWAIS', [['R5-K', KARAHI], ['R5-N', NAAN, 3]]);
    s.at(52);
    seat(s, 'F4', 'S_BILAL', 4);
    s.at(48);
    order(s, 'F4', 'o-F4', 'S_BILAL', [['F4-K', KARAHI], ['F4-N', NAAN, 4]]);
    s.at(40);
    eaten(s, 'o-G4', 'S_BILAL');
    eaten(s, 'o-G7', 'S_OWAIS');
    eaten(s, 'o-R5', 'S_OWAIS');
    s.at(36);
    seat(s, 'G6', 'S_OWAIS', 4);
    s.at(34);
    seat(s, 'F3', 'S_BILAL', 5);
    eaten(s, 'o-F4', 'S_BILAL');
    s.at(31);
    order(s, 'G6', 'o-G6', 'S_OWAIS', [['G6-K', KARAHI], ['G6-R', RAITA]]);
    s.at(30);
    seat(s, 'R3', 'S_OWAIS', 4);
    s.at(29);
    order(s, 'F3', 'o-F3', 'S_BILAL', [['F3-K', KARAHI], ['F3-R', RAITA]]);
    s.at(27);
    order(s, 'R3', 'o-R3', 'S_OWAIS', [['R3-K', KARAHI]]);
    s.at(25);
    cook(s, 'o-F3', ['F3-K'], 'cooking');
    seat(s, 'R1', 'S_OWAIS', 6);
    s.at(24);
    seat(s, 'F1', 'S_BILAL', 8);
    s.event('table', 'F1', 'TablesMerged', { into_seating_id: 'seat-F1', into_table_id: 'F1', table_ids: ['F2'], absorbed_seating_id: null, order_ids: [], by_staff_id: 'S_BILAL' }, 'S_BILAL');
    cook(s, 'o-R3', ['R3-K'], 'cooking');
    s.at(22);
    seat(s, 'G1', 'S_BILAL', 4);
    order(s, 'R1', 'o-R1', 'S_OWAIS', [['R1-K', KARAHI], ['R1-N', NAAN, 4]]);
    // F1 + F2: the karahi round, then the naan chained after it as a held round (DN-G7) — real commands on Bilal's tablet
    const bilal = s.as('S_BILAL', { name: 'Tablet 1' });
    const f1 = { order_type: 'dine_in', table_id: 'F1', seating_id: 'seat-F1' };
    await s.command(bilal, 'SubmitOrder', { ...f1, order_id: 'o-F1-1', lines: [{ order_item_id: 'F1-K', item_id: KARAHI, quantity: 1 }, { order_item_id: 'F1-R', item_id: RAITA, quantity: 2 }] });
    s.hub.clock.advance(20_000);
    await s.command(bilal, 'SubmitOrder', { ...f1, order_id: 'o-F1-2', hold: true, bill_order_id: 'o-F1-1', lines: [{ order_item_id: 'F1-N', item_id: NAAN, quantity: 8 }] });
    await s.command(bilal, 'ReleaseTableLock', { table_id: 'F1', seating_id: 'seat-F1' });
    s.at(19);
    seat(s, 'G2', 'S_BILAL', 2);
    s.at(17);
    order(s, 'G2', 'o-G2', 'S_BILAL', [['G2-K', KARAHI], ['G2-N', NAAN, 2]]);
    s.at(14);
    seat(s, 'R2', 'S_OWAIS', 2);
    eaten(s, 'o-G6', 'S_OWAIS');
    s.at(12);
    eaten(s, 'o-F1-1', 'S_BILAL');
    s.at(11);
    bill(s, 'R5', 'S_OWAIS');
    s.at(8);
    eaten(s, 'o-R1', 'S_OWAIS');
    s.at(6);
    bill(s, 'G4', 'S_BILAL');
    s.at(6);
    // G1: ordered 6 min ago and cooking at once, so it lands inside its promise (on time: "Food 9:1x PM", not late)
    order(s, 'G1', 'o-G1', 'S_BILAL', [['G1-K', KARAHI], ['G1-R', RAITA], ['G1-N', NAAN, 4], ['G1-S', WATER, 1]]);
    order(s, 'R2', 'o-R2', 'S_OWAIS', [['R2-K', KARAHI], ['R2-N', NAAN, 2]]);
    s.at(5);
    cook(s, 'o-G1', ['G1-K', 'G1-R'], 'cooking');
    cook(s, 'o-R2', ['R2-K'], 'cooking');
    s.at(4);
    seat(s, 'G5', 'S_BILAL', 3);
    s.at(3);
    // G1: Bilal asks to void the water; it waits for a manager (FloorKiosk "Void waiting for you")
    raiseVoid(s.hub, { requester: s.as('S_BILAL'), order_id: 'o-G1', order_item_id: 'G1-S', units: 1 });
    s.at(2);
    bill(s, 'F4', 'S_BILAL');
    s.event('table', 'G7', 'BillClosed', { seating_id: 'seat-G7' }, 'S_OWAIS');
    cook(s, 'o-G2', ['G2-K', 'G2-N'], 'done');
    // the Pass calls G2 ready (03b MarkReadyToServe): ready_lines = 3, the toast "G2 · 3 dishes"
    await s.command(s.as('S_MGR', { point_id: 'P1', name: 'Pass' }), 'MarkReadyToServe', { order_id: 'o-G2', point_id: 'P1' });
  },
};
