import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { compUnits, type LedgerLine, removeUnits, uncompUnits, voidUnits } from '../../../src/orders/ledger';
import { swapBranchConfig } from '../../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../../helpers/test-hub';
import { appendOrder, type FixtureLine, FX, openDay, openSeating, setZoneStock } from '../fixtures';
import { lineRow, movedEv, type MovedLine, put } from './moves';

// 21 §8, plan A2 task 3: random days on which dishes go from order to order, also in parts. After every change no piece and
// no rupee has appeared or is lost (a line with a new price is worth its pieces at that price); at the end the tables built again from the events are the live ones.
let hub: TestHub;
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

interface L {
  order_item_id: string;
  order_id: string;
  parent: string | null;
  root: string;
  line_kind: string;
  live: number;
  money: number;
  zone: 0 | 1;
  units: number;
  comped_units: number;
  refundable_minor: number;
}
const LINES = `SELECT order_item_id, order_id, parent_order_item_id AS parent, COALESCE(parent_order_item_id, order_item_id) AS root, line_kind, units - removed_units - voided_units AS live,
  refundable_minor - comp_minor - comp_voided_minor - removed_minor - refund_minor AS money, served_from_zone_id IS NOT NULL AS zone, units, comped_units, refundable_minor FROM order_lines ORDER BY order_item_id`;
const TABLES = ['orders', 'order_lines', 'zone_stock', 'seatings', 'seating_orders', 'seating_tables', 'bills', 'bill_splits', 'bill_split_lines', 'delivery_orders', 'delivery_keys'];

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seen = { divided: 0, priced: 0 };

describe('[21 §8] random days with changes', () => {
  afterAll(() => expect(Math.min(seen.divided, seen.priced)).toBeGreaterThan(5));
  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('seed %i: pieces, money and rebuild', { timeout: 60_000 }, async (seed) => {
    const rnd = mulberry(seed);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
    hub = await createTestHub();
    const db = hub.deps.db;
    openDay(hub, { stock: { [FX.stock]: 1_000_000 } });
    setZoneStock(hub, FX.zone, FX.zoneItem, 500);
    openSeating(hub, { table_id: FX.zoneTable, seating_id: 'S1' });
    openSeating(hub, { table_id: FX.table, seating_id: 'S2' });
    put(hub, 'B1', 'BillOpened', { bill_id: 'B1', scope: 'seating', seating_id: 'S1', bill_key: null, order_type: 'dine_in', prices_include_tax: false, rounding: { step_minor: null, mode: 'nearest', applies_to: 'all' } }, 'bill');
    const lines = () => db.prepare(LINES).all() as L[];
    const sum = (ls: readonly L[]) => [ls.reduce((a, l) => a + l.live, 0), ls.reduce((a, l) => a + l.money, 0)];
    let n = 0;
    let moves = 0;
    let divided = 0;
    let priced = 0;
    const ledger = (id: string) => lineRow(hub, id) as unknown as LedgerLine;
    for (let step = 0; step < 60; step += 1) {
      const all = lines();
      const open = all.filter((l) => l.live > 0);
      const dice = rnd();
      if (dice < 0.3 || open.length === 0) {
        n += 1;
        const ls: FixtureLine[] = [{ order_item_id: `L${n}a`, item_id: pick([FX.naan, FX.piece]) }];
        const table = rnd() < 0.6;
        if (rnd() < 0.4) ls.push({ order_item_id: `L${n}r`, option_id: FX.option, parent_order_item_id: `L${n}a` });
        if (rnd() < 0.3) ls.push({ order_item_id: `L${n}d`, deal_id: FX.deal }, { order_item_id: `L${n}d1`, deal_part_id: FX.dealParts[0], parent_order_item_id: `L${n}d` }, { order_item_id: `L${n}d2`, deal_part_id: FX.dealParts[1], parent_order_item_id: `L${n}d` });
        if (table && rnd() < 0.6) ls.push({ order_item_id: `L${n}c`, item_id: FX.zoneItem, quantity: 2 + Math.floor(rnd() * 5), from_zone: true });
        appendOrder(hub, table ? { order_type: 'dine_in', seating_id: 'S1', lines: ls } : { order_type: 'takeaway', lines: ls });
      } else if (dice < 0.4) {
        const l = pick(open.filter((x) => x.parent === null));
        for (const x of open.filter((y) => y.root === l.root)) {
          removeUnits(ledger(x.order_item_id), x.live); // the ledger can still take all of it out
          put(hub, x.order_id, 'ItemRemoved', x.zone === 1 && rnd() < 0.7 ? { order_item_id: x.order_item_id, units: 1 } : { order_item_id: x.order_item_id });
        }
      } else if (dice < 0.5) {
        const l = pick(open.filter((x) => x.line_kind === 'item'));
        put(hub, l.order_id, 'ItemServed', { order_item_ids: [l.order_item_id], source: 'tap' });
      } else if (dice < 0.64) {
        // the counter's lines of many pieces: given free, taken back, voided
        const zone = open.filter((x) => x.zone === 1);
        if (zone.length === 0) continue;
        const l = pick(zone);
        const own = ledger(l.order_item_id);
        const what = rnd();
        if (what < 0.5 && l.comped_units < l.live) {
          const units = 1 + Math.floor(rnd() * (l.live - l.comped_units));
          put(hub, l.order_id, 'LineComped', { order_item_id: l.order_item_id, units, value_minor: compUnits(own, units).value_minor, reason_code: 'quality', note: null, requester_staff_id: 'S_CASH', alert_id: null, approver_staff_id: null });
        } else if (what < 0.7 && l.comped_units > 0) {
          put(hub, l.order_id, 'LineCompRemoved', { order_item_id: l.order_item_id, units: 1, comp_minor: uncompUnits(own, 1).comp_minor, reason_code: 'other', has_note: false, note_id: null, requester_staff_id: 'S_CASH', approver_staff_id: null, alert_id: null });
        } else {
          const v = voidUnits(own, 1);
          put(hub, l.order_id, 'ItemVoided', { order_item_id: l.order_item_id, units: 1, refund_minor: v.refund_minor, comp_voided_minor: v.comp_voided_minor, disposition: 'wastage' });
        }
      } else if (dice < 0.68) {
        const s1 = open.filter((x) => x.parent === null && (db.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').pluck().get(x.order_id) as string | undefined) === 'S1');
        if (s1.length < 2) continue;
        const half = Math.ceil(s1.length / 2);
        const split = (split_no: number, part: readonly L[]) => ({ split_no, lines: part.map((x) => ({ order_item_id: x.order_item_id, order_id: x.order_id, units: x.live })), share_minor: null });
        put(hub, 'B1', 'BillSplitsSet', { bill_id: 'B1', mode: 'items', splits: [split(1, s1.slice(0, half)), split(2, s1.slice(half))] }, 'bill');
      } else {
        const from = pick(open).order_id;
        const roots = [...new Set(open.filter((x) => x.order_id === from && x.parent === null).map((x) => x.root))];
        const going = roots.filter(() => rnd() < 0.6);
        if (going.length === 0) continue;
        moves += 1;
        const to = `M${moves}`;
        const some = all.filter((x) => x.order_id === from && going.includes(x.root));
        const units = (id: string) => db.prepare('SELECT units FROM order_lines WHERE order_item_id = ?').pluck().get(id) as number;
        const shares = new Map<string, number>();
        const price = (x: L, id: string, n: number): Pick<MovedLine, 'price'> => {
          if (x.zone === 0 || x.live === x.comped_units || rnd() < 0.5) return {};
          priced += 1;
          const share = 1_000 + Math.floor(rnd() * 30_000);
          shares.set(id, share);
          return { price: { price_minor: share, extra_price_minor: null, allocated_price_minor: null, options: [], line_total_minor: share * n } };
        };
        const parts = some.map((x) => {
          const id = x.order_item_id;
          if (x.zone === 0 || x.live < 2 || rnd() < 0.4) return { order_item_id: id, ...price(x, id, units(id)) };
          divided += 1;
          const n = 1 + Math.floor(rnd() * (x.live - 1));
          return { order_item_id: id, from_units: units(id), units: n, new_order_item_id: `${id}/${moves}`, ...price(x, `${id}/${moves}`, n) };
        });
        const kind = pick(['S1', 'S2', 'takeaway', 'delivery', 'parking']);
        const order =
          kind === 'S1' || kind === 'S2'
            ? { order_type: 'dine_in' as const, table_key: `dine_in:${kind}`, bill_key: `dine_in:${kind}`, token: null }
            : kind === 'parking'
              ? { order_type: 'parking' as const, table_key: 'parking:LEB7', bill_key: 'parking:LEB7:D', token: null, parking: { car_number: 'LEB7' } }
              : { order_type: kind as 'takeaway' | 'delivery', table_key: `${kind}:${to}`, bill_key: `${kind}:${to}`, token: 500 + moves };
        const paid = (ls: readonly L[]) => ls.reduce((a, l) => a + l.live - l.comped_units, 0);
        put(hub, to, 'OrderLinesMoved', movedEv(hub, from, to, parts, { order }));
        const after = lines();
        const why = `seed ${seed} step ${step}: ${from} → ${to}`;
        expect([sum(after)[0], paid(after)], why).toEqual([sum(all)[0], paid(all)]);
        for (const [id, share] of shares) {
          const l = after.find((x) => x.order_item_id === id)!;
          expect(l.money, `${why}: ${id}`).toBe((l.live - l.comped_units) * share);
        }
        // the old money stays with every piece that has no new price (a family = a line and the parts that came off it)
        const family = (id: string) => id.split('/')[0]!;
        const newPrice = new Set([...shares.keys()].map(family));
        const old = (ls: readonly L[]) => sum(ls.filter((l) => !newPrice.has(family(l.order_item_id))))[1];
        expect(old(after), why).toBe(old(all));
        expect(after.every((l) => l.live >= 0 && l.money >= 0), why).toBe(true);
        // what was not chosen stands where it stood
        const gone = new Set(some.map((x) => x.order_item_id));
        expect(after.filter((l) => !gone.has(l.order_item_id) && !l.order_item_id.endsWith(`/${moves}`)), why).toEqual(all.filter((l) => !gone.has(l.order_item_id)));
        if (!after.some((l) => l.order_id === from && l.live > 0)) put(hub, from, 'OrderEmptied', { order_id: from, moved_to_order_id: to, change_id: `C${moves}` });
        // an open plan names only dishes that are on the bill, with no more pieces than they have
        expect(db.prepare("SELECT s.order_item_id FROM bill_split_lines s JOIN order_lines l ON l.order_item_id = s.order_item_id WHERE l.order_id <> s.order_id OR s.units > l.units - l.removed_units - l.voided_units").all(), why).toEqual([]);
        // the kitchen's order of a dish is the bill's
        for (const e of Object.values(hub.deps.state.get().lines)) expect(after.find((l) => l.order_item_id === e.order_item_id)!.order_id, why).toBe(e.order_id);
      }
    }
    expect(moves).toBeGreaterThan(5);
    seen.divided += divided;
    seen.priced += priced;
    const dump = () => Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
    const live = dump();
    db.prepare("DELETE FROM projection_checkpoints WHERE projection IN ('orders', 'tables', 'billing', 'delivery')").run();
    hub.deps.projections.catchUp(db, 'branch-1');
    expect(dump()).toEqual(live);
  });
});
