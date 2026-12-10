// 08 v1.4 Part C C19, test 35's `test:perf` half (08c plan Z2; board AD-38): the 03a peak day on a hub, for the 08c perf
// files only (apps/hub/test/inventory/*.perf.test.ts; never the normal gate). Not a test file: nothing here runs unless a
// perf file calls it.
//
// The data set is 03a's, not a new one: the AD-27 normal peak day of seed 7 (`generateDay(7)` from @pos/engine/sim,
// P-12; the same day as fires-tick / snapshots / submit.perf.test.ts): its 2 000 orders, their instants, types, tables,
// follow-ups and lines, its five stations with their capacities and cooks. Mapped onto the 08c kit (fixtures/bills.ts,
// over 05's / 02b's fixtures) the way 03a's hub tests map it (live-replay.property.int.test.ts `branchConfigOf`): one menu
// item per sim station (item id `PK_<station>`), each with a recipe in the applied config's `inventory` key.
//
// The day, in its own order of instants (the clock at each order's at_ms):
//  - a dine-in order that is not a follow-up seats a new seating on a table of its own (as rush-close.perf.test.ts: one
//    table per seating); the sim table's earlier seating, if any, is billed first (the table turns over). A follow-up
//    joins its sim table's current seating;
//  - each order is placed by 02b's real submit batch (appendOrder, planned by the real engine), sent to the kitchen (05's
//    sendToKitchen: FireDispatched per station) and started, done and served at once by 03b's stubbed taps (engine/fakes),
//    so the order streams carry the day's kitchen events and the engine stays at a day's size;
//  - a takeaway is billed at once; the seatings still open are billed after the last order;
//  - every bill: the real AddPayment + CloseSplit (inventory/fixtures closeBill), so 05 issues the invoices and 08c's
//    bill-close appender writes the day's `OrderCosted` (C2) and the sale_cost fold its cost rows.
import type { EngineState } from '@pos/engine';
import { generateDay, type SimDay, type SimOrder, type SimStation } from '@pos/engine/sim';
import type { BranchConfig, ConfigItem, ConfigStation } from '@pos/events';
import { expect } from 'vitest';
import { noneAdapter } from '../../../src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../../src/billing/fiscal/port';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../../src/sync/branch-config-holder';
import { appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, sendToKitchen, signIn, signInOn, STAFF, type Reply } from '../../billing/fixtures';
import { fakeDoneDrafts, fakeServedDrafts, fakeStartDrafts } from '../../engine/fakes';
import { createTestHub, seedDirectory, type TestHub } from '../../helpers/test-hub';
import { openDay } from '../../voids/fixtures';
import { closeBill, KIT_STOCK, kitMenu, type Kit } from './bills';

/** 03a AD-27: the normal peak day's seed (P-12). */
export const PEAK_SEED = 7;

/** The menu item of a sim station. */
export const peakItem = (station_id: string): string => `PK_${station_id}`;

/**
 * appendOrder's line of a peak item on `station`. A batch station's line carries its program's cook on ItemAdded, as 02
 * copies it from the config (01a §5.2a; appendOrder leaves it null).
 */
export const peakLine = (order_item_id: string, station: SimStation) => ({
  order_item_id,
  item_id: peakItem(station.station_id),
  ...(station.type === 'batch' ? { item: { program_cook_time_ms: station.cook_ms } } : {}),
});

const WEEK_MS = 7 * 24 * 3_600_000;
const PRICE: Readonly<Record<string, number>> = { tandoor: 3_000, karahi: 180_000, bbq: 90_000, degh: 60_000, tawa: 40_000 };

// ------------------------------------------------------------------------------------------------ menu and inventory

/** kitMenu() + the sim day's stations (same ids) + one priced item per station + `tables` tables PT1 … on its floor. */
export function peakMenu(day: SimDay, tables: number): BranchConfig {
  const base = kitMenu();
  const s1 = base.stations[0]!;
  const plain = base.items.find((i) => i.item_id === FX.naan)!;
  const floor = base.floors[0]!;
  const program = (station_id: string): string => `${station_id}-p`;
  return {
    ...base,
    stations: [
      ...base.stations,
      ...day.stations.map(
        (s): ConfigStation => ({
          ...s1,
          station_id: s.station_id,
          name: s.station_id,
          station_type: s.type,
          capacity: s.capacity,
          freshness_window_ms: s.freshness_window_ms,
          programs: s.type === 'batch' ? [{ program_id: program(s.station_id), name: s.station_id, cook_time_ms: s.cook_ms, is_archived: false }] : [],
        }),
      ),
    ],
    items: [
      ...base.items,
      ...day.stations.map(
        (s, i): ConfigItem => ({
          ...plain,
          item_id: peakItem(s.station_id),
          name: s.station_id,
          sort_order: 200 + i,
          station_id: s.station_id,
          cook_time_ms: s.cook_ms,
          program_id: s.type === 'batch' ? program(s.station_id) : null,
          price_minor: PRICE[s.station_id] ?? 10_000,
        }),
      ),
    ],
    floors: [
      {
        ...floor,
        tables: [...floor.tables, ...Array.from({ length: tables }, (_, i) => ({ table_id: `PT${i + 1}`, name: `PT${i + 1}`, seats: 4, sort_order: 1_000 + i, zone_id: null }))],
      },
      ...base.floors.slice(1),
    ],
  };
}

let priceSeq = 0;
const stockItem = (id: string, kind = 'ingredient') => ({ stock_item_id: id, kind, name: id, code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false });
/** `minorPerKg` minor units per kg */
const price = (id: string, minorPerKg: number) => {
  priceSeq += 1;
  return { price_id: `PP${String(priceSeq).padStart(4, '0')}`, stock_item_id: id, branch_id: null, kind: 'manual', unit_name: 'kg', stock_unit: 'g', price_minor: String(minorPerKg), stock_qty_num: '1000', stock_qty_den: '1', created_at: 1_700_000_000_000 + priceSeq, valid_until_at: null };
};
const rline = (id: string, grams: number, qty_basis = 'AP') => ({ stock_item_id: id, stock_qty_num: String(grams), stock_qty_den: '1', stock_unit: 'g', qty_basis });
const version = (id: string, owner_type: string, owner_id: string, lines: ReturnType<typeof rline>[], extra: Record<string, unknown> = {}) => ({
  recipe_version_id: id,
  status: 'published',
  owner_type,
  owner_id,
  basis: 'per_unit',
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: null,
  batch_stock_unit: null,
  misc_allowance_bp: 0,
  published_at: 1_700_000_000_000,
  lines,
  ...extra,
});

/**
 * The applied config's `inventory` key (C8): a recipe per peak item, every ingredient priced, meat on EP with a yield,
 * and a prepared masala (per_batch, 1 000 g) inside the karahi and the degh (nested explosion, R-b).
 */
export function peakInventory(): unknown {
  const ingredients = ['flour', 'ghee', 'chicken', 'beef', 'mutton', 'rice', 'onion', 'tomato', 'oil', 'spice', 'yogurt'];
  const perKg: Record<string, number> = { flour: 12_000, ghee: 90_000, chicken: 60_000, beef: 110_000, mutton: 180_000, rice: 30_000, onion: 8_000, tomato: 12_000, oil: 50_000, spice: 150_000, yogurt: 25_000 };
  return {
    items: [...ingredients.map((id) => stockItem(id)), stockItem('MASALA', 'prepared')],
    units: [],
    prices: ingredients.map((id) => price(id, perKg[id]!)),
    yields: [
      { stock_item_id: 'chicken', yield_bp: 8_000 },
      { stock_item_id: 'beef', yield_bp: 7_500 },
      { stock_item_id: 'mutton', yield_bp: 7_000 },
    ],
    recipes: [
      version('PV-TANDOOR', 'menu_item', peakItem('tandoor'), [rline('flour', 120), rline('ghee', 5)]),
      version('PV-KARAHI', 'menu_item', peakItem('karahi'), [rline('chicken', 500, 'EP'), rline('MASALA', 150), rline('oil', 40), rline('yogurt', 30)]),
      version('PV-BBQ', 'menu_item', peakItem('bbq'), [rline('beef', 250, 'EP'), rline('spice', 10), rline('oil', 10)]),
      version('PV-DEGH', 'menu_item', peakItem('degh'), [rline('rice', 150), rline('mutton', 100, 'EP'), rline('MASALA', 60), rline('ghee', 15)]),
      version('PV-TAWA', 'menu_item', peakItem('tawa'), [rline('flour', 80), rline('chicken', 100, 'EP'), rline('oil', 20)]),
      version('PV-MASALA', 'stock_item', 'MASALA', [rline('onion', 600), rline('tomato', 300), rline('oil', 100), rline('spice', 50)], {
        basis: 'per_batch',
        batch_yield_qty: '1000',
        batch_stock_unit: 'g',
      }),
    ],
  };
}

/** The applied config gains the `inventory` key (a new config object: the memo builds it on first use, C8). */
export function useInventory(inventory: unknown = peakInventory()): void {
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, inventory } as BranchConfig });
}

// ------------------------------------------------------------------------------------------------ the kit

/** billingDirectory() with every role's idle TTL at a week: the day moves the clock by hours (as live-replay). */
async function longDirectory() {
  const directory = await billingDirectory();
  for (const role of directory.roles) role.session_idle_ttl_ms = WEEK_MS;
  return directory;
}

const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};

/**
 * A billing hub (05's fiscal `none`), the clock at `at`, `menu`'s day open with KIT_STOCK, the peak inventory applied, a
 * cashier drawer shift on a kiosk and a manager shift (as startKit, with the peak menu).
 */
export async function startPeakKit(menu: BranchConfig, at: number): Promise<Kit> {
  registerFiscalAdapter(noneAdapter);
  const hub = await createTestHub();
  await seedDirectory(hub, await longDirectory());
  hub.clock.set(at);
  openDay(hub, { menu, stock: KIT_STOCK });
  useInventory();
  const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }), 'OpenShift cashier');
  const manager = signIn(hub, STAFF.manager);
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }), 'OpenShift manager');
  return { hub, cashier, manager };
}

/**
 * The kitchen at once for every line the engine holds unserved: 05's sendToKitchen (FireDispatched per station), then
 * one writer.run with each fired line's Start and Done tap and each order's Served tap (03b stubs, engine/fakes). The
 * peak menu draws no stock, so no tap has a stock effect.
 */
export function serveAll(hub: TestHub): void {
  sendToKitchen(hub);
  hub.deps.writer.run((tx) => {
    const state = tx.state as EngineState;
    const now = tx.clock.branchNow();
    const byOrder = new Map<string, string[]>();
    for (const l of Object.values(state.lines)) {
      if (l.stage !== 'added' && l.stage !== 'cooking') continue;
      if (l.fired_at === null) throw new Error(`serveAll: ${l.order_item_id} was not sent to the kitchen`);
      byOrder.set(l.order_id, [...(byOrder.get(l.order_id) ?? []), l.order_item_id]);
    }
    return tx.append(
      [...byOrder].flatMap(([order_id, ids]) => [
        ...ids.flatMap((id) => (state.lines[id]!.stage === 'added' ? fakeStartDrafts(state, id, now) : [])),
        ...ids.flatMap((id) => fakeDoneDrafts(state, id, now)),
        ...fakeServedDrafts(state, order_id, ids, now),
      ]),
    );
  });
}

// ------------------------------------------------------------------------------------------------ the day

/** Where each order goes: its seating (dine-in), whether it opens it, and the seating billed first (the table turns). */
interface Seat {
  seating_id: string | null;
  table_id: string | null;
  turns: string | null;
}

function seatingPlan(orders: readonly SimOrder[]): { seats: Seat[]; tables: number } {
  const current = new Map<string, string>();
  let tables = 0;
  const seats = orders.map((o): Seat => {
    if (o.order_type !== 'dine_in') return { seating_id: null, table_id: null, turns: null };
    const cur = current.get(o.table_key);
    if (o.follow_up && cur !== undefined) return { seating_id: cur, table_id: null, turns: null };
    tables += 1;
    const seating_id = `PS${tables}`;
    current.set(o.table_key, seating_id);
    return { seating_id, table_id: `PT${tables}`, turns: cur ?? null };
  });
  return { seats, tables };
}

export interface PeakDay {
  kit: Kit;
  day: SimDay;
  /** the day's BusinessDayOpened event id (`business_day_id`, C17) */
  business_day_id: string;
  orders: number;
  lines: number;
  bills: number;
}

/** The 03a peak day (or its first `orders` orders) on a new kit hub, every bill closed; the day still open. */
export async function loadPeakDay(o: { orders?: number } = {}): Promise<PeakDay> {
  const day = generateDay(PEAK_SEED);
  const orders = o.orders === undefined ? day.orders : day.orders.slice(0, o.orders);
  const { seats, tables } = seatingPlan(orders);
  const stations = new Map(day.stations.map((st) => [st.station_id, st]));
  const kit = await startPeakKit(peakMenu(day, tables), day.start_ms);
  const { hub } = kit;
  const business_day_id = hub.deps.db.prepare(`SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as string;
  let bills = 0;
  const bill = async (ref: { seating_id: string } | { order_id: string }): Promise<void> => {
    await closeBill(kit, ref);
    bills += 1;
  };
  for (const [i, so] of orders.entries()) {
    hub.clock.set(Math.max(hub.clock.branchNow(), so.at_ms));
    const seat = seats[i]!;
    if (seat.turns !== null) await bill({ seating_id: seat.turns });
    if (seat.table_id !== null) openSeating(hub, { table_id: seat.table_id, seating_id: seat.seating_id!, holder_staff_id: STAFF.orderTaker });
    appendOrder(hub, {
      order_type: so.order_type,
      order_id: so.order_id,
      ...(seat.seating_id === null ? {} : { seating_id: seat.seating_id }),
      placed_by: STAFF.orderTaker,
      follow_up: so.follow_up,
      lines: so.lines.map((l) => peakLine(l.order_item_id, stations.get(l.station_id)!)),
    });
    serveAll(hub);
    if (so.order_type === 'takeaway') await bill({ order_id: so.order_id });
  }
  const open = new Set(seats.map((s) => s.seating_id).filter((s): s is string => s !== null));
  for (const s of seats) if (s.turns !== null) open.delete(s.turns);
  for (const seating_id of open) await bill({ seating_id });
  return { kit, day, business_day_id, orders: orders.length, lines: orders.reduce((n, x) => n + x.lines.length, 0), bills };
}

/**
 * Before a timed CloseBusinessDay (untimed, as fixtures/bills closeBusinessDay): the clock past the day's minimum gap
 * (the peak day is 18 h long, so already past it), every open shift counted at its expected cash. The applied config
 * object is not swapped (a swap would drop the C8 memo and 05's per-config work before the timed close).
 */
export async function readyToCloseDay(kit: Kit): Promise<void> {
  const config = branchConfig()!;
  const opened = kit.hub.deps.db.prepare(`SELECT recorded_at FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).pluck().get() as number;
  const gap = config.day_min_gap_hours * 3_600_000;
  if (kit.hub.clock.branchNow() < opened + gap) kit.hub.clock.set(opened + gap);
  const open = kit.hub.deps.db.prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open' ORDER BY opened_at`).all() as Array<{ shift_id: string; staff_id: string; expected_cash_minor: number }>;
  for (const s of open) {
    const who = s.staff_id === kit.cashier.staffId ? kit.cashier : kit.manager;
    ok(await post(kit.hub, who, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }), 'CountShift');
  }
}
