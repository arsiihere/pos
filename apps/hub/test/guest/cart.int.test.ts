import type { EngineState } from '@pos/engine';
import { SnapshotTableQrSchema, tableQrOf, type BranchConfig } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GuestCarts, type CartOp } from '../../src/guest/cart';
import { kitchenNoteOf, kitchenUnits, priceLine, submitLines, type CartLine, type LineContext } from '../../src/guest/cart-lines';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';

// 02q §3.3 (T-4, T-24 rows for the cart): one cart, many phones.

let hub: TestHub;
let carts: GuestCarts;
let n = 0;
const V = 'V1';

function menu(): BranchConfig {
  const base = fixtureMenu();
  return {
    ...base,
    stations: base.stations.map((s) => (s.station_id === FX.station ? { ...s, station_type: 'slot' as const } : s)),
    table_qr: SnapshotTableQrSchema.parse({ enabled: true, note_chips: [{ chip_id: 'C_SPICY', en: 'Less spicy', ur: 'کم مرچ', allergy: false }, { chip_id: 'C_NUTS', en: 'No nuts', ur: 'بغیر گری', allergy: true }] }),
  };
}
beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub);
  openDay(hub, { menu: menu() });
  db().prepare(`INSERT INTO qr_visits (visit_id, table_id, state, created_at, last_active_at) VALUES ('V1', 'T2', 'CHOOSING', 1, 1), ('V2', 'T1', 'CHOOSING', 1, 1)`).run();
  carts = new GuestCarts(db());
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});
const db = () => hub.deps.db;
const ctx = (): LineContext => ({ config: branchConfig()!, state: hub.deps.state.get() as EngineState, table_id: 'T2' });
const op = (o: Record<string, unknown>): CartOp => ({ ...(o['kind'] === 'add' ? { options: [], deal_choices: [], chips: [], note: '' } : {}), ...o }) as CartOp;
const tap = (member: string, o: Record<string, unknown>, op_id = `op-${(n += 1)}`, visit = V) => carts.apply(visit, member, op_id, op(o), ctx(), hub.deps.ids, hub.clock.branchNow());
const add = (member: string, item_id: string, o: Record<string, unknown> = {}) => tap(member, { kind: 'add', item_id, ...o });
const lines = (visit = V): readonly CartLine[] => carts.linesOf(visit);
const brief = (visit = V) => lines(visit).map((l) => [l.item_id ?? l.deal_id, l.quantity ?? `${l.wanted_g} g`, l.by]);
const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
  return 'ok';
};

describe('02q C-2: taps', () => {
  it('two phones each tap + once: one line of 2, and who added what', () => {
    add('ALI', FX.naan);
    add('SARA', FX.naan);
    add('ALI', FX.naan, { quantity: 3 });
    expect(brief()).toEqual([[FX.naan, 5, 'ALI']]);
    expect(lines()[0]!.units).toEqual([{ member_id: 'ALI', units: 1 }, { member_id: 'SARA', units: 1 }, { member_id: 'ALI', units: 3 }]);
    expect(lines()[0]!.last).toEqual({ by: 'ALI', what: 'quantity' });
  });

  it('the same op_id twice changes nothing', () => {
    expect(tap('ALI', { kind: 'add', item_id: FX.naan }, 'same')).toBe(true);
    expect(tap('ALI', { kind: 'add', item_id: FX.naan }, 'same')).toBe(false);
    expect(brief()).toEqual([[FX.naan, 1, 'ALI']]);
  });

  it('another option or note is another line; a note changed to an existing one joins the two', () => {
    add('ALI', FX.piece);
    add('ALI', FX.piece, { options: [{ option_id: FX.option, quantity: 1 }] });
    add('SARA', FX.piece, { chips: ['C_SPICY'] });
    expect(lines()).toHaveLength(3);
    tap('SARA', { kind: 'set_note', line_id: lines()[2]!.line_id, chips: [], note: '' });
    expect(brief()).toEqual([[FX.piece, 2, 'ALI'], [FX.piece, 1, 'ALI']]);
  });

  it('a minus takes the last added unit (§3.8)', () => {
    add('ALI', FX.naan, { quantity: 2 });
    add('SARA', FX.naan, { quantity: 2 });
    tap('ALI', { kind: 'step', line_id: lines()[0]!.line_id, by: -3 });
    expect(lines()[0]).toMatchObject({ quantity: 1, units: [{ member_id: 'ALI', units: 1 }] });
  });

  it('R3-3: + on a line somebody has just removed brings it back with 1; − and remove are fine; an unknown line → QR_LINE_GONE', () => {
    add('ALI', FX.naan, { quantity: 4 });
    const { line_id } = lines()[0]!;
    tap('SARA', { kind: 'remove', line_id });
    expect(codeOf(() => tap('ALI', { kind: 'remove', line_id }))).toBe('ok');
    tap('ALI', { kind: 'step', line_id, by: -1 });
    expect(brief()).toEqual([]);
    tap('ALI', { kind: 'step', line_id, by: 1 });
    tap('SARA', { kind: 'step', line_id, by: 1 });
    expect(brief()).toEqual([[FX.naan, 2, 'ALI']]);
    expect(codeOf(() => tap('ALI', { kind: 'step', line_id: 'NEVER', by: 1 }))).toBe('QR_LINE_GONE');
  });

  it('two phones press + on the same line at the same moment: both count', () => {
    add('ALI', FX.naan, { quantity: 2 });
    const { line_id } = lines()[0]!;
    tap('ALI', { kind: 'step', line_id, by: 1 });
    tap('SARA', { kind: 'step', line_id, by: 1 });
    expect(brief()).toEqual([[FX.naan, 4, 'ALI']]);
    expect(codeOf(() => tap('ALI', { kind: 'step', line_id, by: 96 }))).toBe('QR_CART_FULL');
  });

  it('a dish that left the menu: fewer, then none; not more', () => {
    add('ALI', FX.naan, { quantity: 3 });
    const { line_id } = lines()[0]!;
    const config = branchConfig()!;
    swapBranchConfig({ config: { ...config, items: config.items.filter((i) => i.item_id !== FX.naan) }, snapshotHash: 'k'.repeat(64), configVersion: 2, snapshotSchemaVersion: 4, appliedAt: 0 });
    expect(codeOf(() => tap('ALI', { kind: 'step', line_id, by: 1 }))).toBe('MENU_ITEM_NOT_FOUND');
    add('SARA', FX.ready); // the others go on
    tap('ALI', { kind: 'step', line_id, by: -1 });
    expect(brief()).toEqual([[FX.naan, 2, 'ALI'], [FX.ready, 1, 'SARA']]);
    tap('ALI', { kind: 'step', line_id, by: -2 });
    expect(brief()).toEqual([[FX.ready, 1, 'SARA']]);
  });

  it('a weighed dish: always its own line, a weight and no quantity', () => {
    add('ALI', FX.gram, { wanted_g: 1000 });
    add('ALI', FX.gram, { wanted_g: 1000 });
    expect(brief()).toEqual([[FX.gram, '1000 g', 'ALI'], [FX.gram, '1000 g', 'ALI']]);
    tap('ALI', { kind: 'set_weight', line_id: lines()[1]!.line_id, wanted_g: 2000 });
    expect(lines()[1]!.wanted_g).toBe(2000);
    expect(codeOf(() => add('ALI', FX.gram))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => add('ALI', FX.naan, { wanted_g: 500 }))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => tap('ALI', { kind: 'step', line_id: lines()[0]!.line_id, by: 1 }))).toBe('VALIDATION_FAILED');
  });

  it('what the kitchen could not cook never gets in: an unknown dish, option, deal choice or note', () => {
    expect(codeOf(() => add('ALI', 'I_NOPE'))).toBe('MENU_ITEM_NOT_FOUND');
    expect(codeOf(() => add('ALI', FX.naan, { options: [{ option_id: FX.option, quantity: 1 }] }))).toBe('OPTION_CHOICE_INVALID');
    expect(codeOf(() => add('ALI', FX.piece, { options: [{ option_id: FX.option, quantity: 2 }] }))).toBe('OPTION_CHOICE_INVALID');
    expect(codeOf(() => tap('ALI', { kind: 'add', deal_id: FX.deal }))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => add('ALI', FX.naan, { chips: ['C_NONE'] }))).toBe('VALIDATION_FAILED');
    expect(lines()).toHaveLength(0);
  });

  it('chips and note together: 80 characters, 81 not', () => {
    const left = 80 - 'Less spicy, '.length;
    add('ALI', FX.naan, { chips: ['C_SPICY'], note: 'x'.repeat(left) });
    expect(kitchenNoteOf(branchConfig()!, lines()[0]!)).toHaveLength(80);
    expect(codeOf(() => add('ALI', FX.naan, { chips: ['C_SPICY'], note: 'x'.repeat(left + 1) }))).toBe('VALIDATION_FAILED');
  });
});

describe('02q C-3: how much fits', () => {
  it('99 of a dish, not 100; 40 lines, not 41', () => {
    add('ALI', FX.ready, { quantity: 99 });
    expect(codeOf(() => add('SARA', FX.ready))).toBe('QR_CART_FULL');
    for (let i = 1; i < 40; i++) add('ALI', FX.naan, { note: `n${i}` });
    expect(lines()).toHaveLength(40);
    expect(codeOf(() => add('ALI', FX.naan, { note: 'one more' }))).toBe('QR_CART_FULL');
    expect(lines()).toHaveLength(40);
  });

  it('200 kitchen units, not 201, as the writer splits them; a deal counts itself and its parts (K-13)', () => {
    add('ALI', FX.naan, { quantity: 99 });
    add('ALI', FX.naan, { quantity: 99, note: 'b' });
    expect(kitchenUnits(ctx(), lines())).toBe(198);
    const deal = { kind: 'add', deal_id: FX.deal, deal_choices: [{ deal_part_id: FX.dealParts[0], item_id: FX.piece, options: [] }, { deal_part_id: FX.dealParts[1], item_id: FX.naan, options: [] }] };
    expect(codeOf(() => tap('ALI', deal))).toBe('QR_CART_FULL'); // 198 + 3
    add('ALI', FX.naan, { note: 'c', quantity: 2 });
    expect(kitchenUnits(ctx(), lines())).toBe(200);
    expect(codeOf(() => add('ALI', FX.naan, { note: 'd' }))).toBe('QR_CART_FULL');
  });
});

describe('02q: prices and the lines for the kitchen are the staff’s own', () => {
  it('name, options and price of a dish, a deal and a weighed dish', () => {
    add('ALI', FX.piece, { quantity: 2, options: [{ option_id: FX.option, quantity: 1 }] });
    tap('ALI', { kind: 'add', deal_id: FX.deal, deal_choices: [{ deal_part_id: FX.dealParts[1], item_id: FX.naan, options: [] }, { deal_part_id: FX.dealParts[0], item_id: FX.piece, options: [] }] });
    add('ALI', FX.gram, { wanted_g: 500 });
    const karahi = branchConfig()!.items.find((i) => i.item_id === FX.piece)!.price_minor;
    const [a, b, c] = lines().map((l) => priceLine(ctx(), l));
    expect(a).toEqual({ name: 'Chicken Karahi', options: ['Raita'], price_minor: 2 * (karahi + 10_000) });
    expect(b).toMatchObject({ name: 'Karahi combo', price_minor: 120_000 });
    expect(c).toMatchObject({ name: 'Fish', price_minor: null });
    expect(submitLines(branchConfig()!, lines())[0]).toMatchObject({ item_id: FX.piece, quantity: 2, options: [{ option_id: FX.option, quantity: 1, order_item_id: expect.any(String) as string }] });
  });

  it('a dish out of its hours stays in the cart with its price (C-5: it is marked, not dropped)', () => {
    add('ALI', FX.naan);
    const config = branchConfig()!;
    const closed = { ...config, items: config.items.map((i) => (i.item_id === FX.naan ? { ...i, availability_windows: [{ start_ms: 0, end_ms: 1 }] } : i)) } as BranchConfig;
    expect(priceLine({ ...ctx(), config: closed }, lines()[0]!).price_minor).toBe(3_000);
  });
});

describe('02q C-1: the cart outlives a restart', () => {
  it('written when changed, read back; a send that was waiting comes back into the cart', () => {
    add('ALI', FX.naan, { quantity: 2 });
    expect(carts.hasChanges()).toBe(true);
    expect(carts.flush(db(), 5)).toEqual([V]);
    expect(carts.flush(db(), 6), 'not saved until the commit').toEqual([V]);
    carts.saved([V]);
    expect(carts.flush(db(), 7)).toEqual([]);
    expect(new GuestCarts(db()).linesOf(V)).toEqual(lines());
    const json = JSON.parse(db().prepare('SELECT cart_json FROM qr_carts').pluck().get() as string) as { lines: CartLine[] };
    db().prepare('UPDATE qr_carts SET cart_json = ?').run(JSON.stringify({ lines: [], pending: [{ send_id: 'S1', lines: json.lines }] }));
    const again = new GuestCarts(db());
    expect(again.linesOf(V)).toEqual(lines());
    expect(again.locked(V)).toBe(false);
  });
});

describe('02q V-1b: a phone takes its own lines along', () => {
  it('only the lines it added, under its new self; the rest stays', () => {
    add('ALI', FX.naan, { quantity: 2 });
    add('SARA', FX.piece);
    carts.bring({ visit_id: V, member_id: 'ALI' }, { visit_id: 'V2', member_id: 'ALI2' }, ctx());
    expect(brief()).toEqual([[FX.piece, 1, 'SARA']]);
    expect(brief('V2')).toEqual([[FX.naan, 2, 'ALI2']]);
    expect(lines('V2')[0]!.units).toEqual([{ member_id: 'ALI2', units: 2 }]);
  });

  it('as many as fit; the others stay where they were (B-5)', () => {
    add('ALI', FX.naan, { quantity: 10 });
    for (const note of ['a', 'b']) tap('SARA', { kind: 'add', item_id: FX.naan, quantity: 97, note }, undefined, 'V2');
    carts.bring({ visit_id: V, member_id: 'ALI' }, { visit_id: 'V2', member_id: 'ALI2' }, ctx());
    expect(lines('V2')).toHaveLength(2);
    expect(brief()).toEqual([[FX.naan, 10, 'ALI']]);
  });
});

describe('02q T-4: six phones, 100 taps in random order, with repeats', () => {
  it.each([1, 2, 3, 4, 5])('one cart, and the counts add up (seed %i)', (seed) => {
    let s = seed * 7919;
    const rnd = (k: number) => (s = (s * 48271) % 2147483647) % k;
    const members = ['A', 'B', 'C', 'D', 'E', 'F'];
    const sent: Array<[string, Record<string, unknown>, string]> = [];
    for (let i = 0; i < 100; i++) {
      const m = members[rnd(6)]!;
      const some = lines()[rnd(Math.max(1, lines().length))];
      const o: Record<string, unknown> =
        some === undefined || rnd(3) > 0
          ? { kind: 'add', item_id: [FX.naan, FX.piece, FX.ready][rnd(3)], quantity: 1 + rnd(2), chips: rnd(4) === 0 ? ['C_SPICY'] : [] }
          : rnd(3) === 0
            ? { kind: 'remove', line_id: some.line_id }
            : { kind: 'step', line_id: some.line_id, by: rnd(6) - 3 };
      const before = JSON.stringify(lines());
      const id = `t4-${seed}-${i}`;
      try {
        tap(m, o, id);
        sent.push([m, o, id]);
      } catch {
        expect(JSON.stringify(lines())).toBe(before); // a refused tap changes nothing
      }
      const again = sent[rnd(Math.max(1, sent.length))];
      if (again !== undefined && rnd(3) === 0) {
        const now = JSON.stringify(lines());
        tap(...again);
        expect(JSON.stringify(lines())).toBe(now); // nor does a repeated one
      }
      for (const l of lines()) expect(l.units.reduce((a, u) => a + u.units, 0)).toBe(l.quantity);
      expect(new Set(lines().map((l) => JSON.stringify([l.item_id, l.chips]))).size).toBe(lines().length);
    }
  });
});

describe('02q §5.3: settings', () => {
  it('a snapshot without the key is off, with the defaults of a new branch', () => {
    expect(tableQrOf({})).toMatchObject({ enabled: false, template: 'bands', confirm_popup: true, choosing_timeout_min: 15, show_item_time: false, show_promise: false, show_status: true, show_bill: true });
  });
});
