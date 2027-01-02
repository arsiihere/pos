import { lineTotalMinor, optionChargeMinor, orderLineTotalMinor } from '@pos/domain';
import { configForType, type BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import type { EtaPreviewBody } from '../contracts';
import { addLine, mergeInto, addTap, cartCount, clampPieces, MAX_LINE_QTY, qtyOver, cartLineMoney, cartTotal, configUnits, groupCart, lineProblems, readyBy, removeLine, serveState, setUnits, toEtaDraft, toSubmitLines, zoneCovered, type Cart, type CartLine, type UnitOf } from './cart';

// I1 Half Rs 1,200 (piece); I2 Mutton by weight (g, Rs 3,800 / kg); I4 Naan (linked from option OPN); plain option OPX
// "less oil" +Rs 40; deal D1 = 1 karahi (I1 or I3 +Rs 300) + 2 naan.
function cfg(): BranchConfig {
  const base = aBranchConfig();
  const item = (id: string, o: Record<string, unknown>) => ({ ...base.items.find((i) => i.item_id === 'I2')!, item_id: id, ...o });
  return {
    ...base,
    items: [
      ...base.items.map((i) => (i.item_id === 'I2' ? { ...i, sale_unit: 'g' as const, price_minor: 380_000, requires_weighing: true } : i)),
      item('I4', { name: 'Naan', price_minor: 4_000 }),
    ],
    modifier_groups: [
      {
        modifier_group_id: 'G1',
        name: 'Extras',
        min_choices: 0,
        max_choices: 3,
        sort_order: 1,
        has_plain_options: true,
        options: [
          { option_id: 'OPX', name: 'Less oil', price_minor: 4_000, max_quantity: 2, is_default: false, linked_item_id: null, sort_order: 1 },
          { option_id: 'OPN', name: 'Extra naan', price_minor: 4_000, max_quantity: 4, is_default: false, linked_item_id: 'I4', sort_order: 2 },
        ],
      },
    ],
    deals: [
      {
        deal_id: 'D1',
        category_id: 'C1',
        name: 'Family deal',
        description: null,
        sort_order: 1,
        price_minor: 250_000,
        tax_class_id: null,
        availability_windows: [],
        parts: [
          { deal_part_id: 'P1', quantity: 1, sort_order: 1, choices: [{ item_id: 'I1', extra_price_minor: 0, sort_order: 1 }, { item_id: 'I3', extra_price_minor: 30_000, sort_order: 2 }] },
          { deal_part_id: 'P2', quantity: 2, sort_order: 2, choices: [{ item_id: 'I4', extra_price_minor: 0, sort_order: 1 }] },
        ],
      },
    ],
  };
}

let n = 0;
const key = () => `K${++n}`;

describe('[02b §8 Ordering screen] cart', () => {
  // 02b v1.0.21 §3.2 / §8 (STAB-5 owner option C, test 44): the serve choice at send
  it('[02b #44] serveState: the switch when set, else the lines\' menu modes (equal → that mode, else mixed); draft and submit carry both values', () => {
    const base = aBranchConfig();
    const [a, b] = base.items;
    const config = { ...base, items: base.items.map((i) => (i.item_id === b!.item_id ? { ...i, serve_mode: a!.serve_mode === 'sync' ? ('immediate' as const) : ('sync' as const) } : i)) };
    const one: Cart = { lines: [{ key: 'A', item_id: a!.item_id, quantity: 1, options: [] }] };
    expect(serveState(one, config)).toBe(a!.serve_mode);
    const mixed: Cart = { lines: [...one.lines, { key: 'B', item_id: b!.item_id, quantity: 1, options: [] }] };
    expect(serveState(mixed, config)).toBe('mixed');
    expect(serveState({ ...mixed, serve_mode: 'immediate' }, config)).toBe('immediate');
    const chosen: Cart = { lines: [{ key: 'A', item_id: a!.item_id, quantity: 2, options: [], serve_mode: 'sync' }], serve_mode: 'immediate' };
    const draft = toEtaDraft(chosen, { order_type: 'takeaway' });
    expect(draft.serve_mode).toBe('immediate');
    expect(draft.lines[0]!.serve_mode).toBe('sync');
    expect(toSubmitLines(chosen)[0]!.serve_mode).toBe('sync');
    expect(toEtaDraft(one, { order_type: 'takeaway' }).serve_mode).toBeUndefined();
  });

  // 02b v1.0.21 §8 (STAB-5, test 41): a split line's parts come back with `part`; the row shows each distinct time with its count
  it('[02b #41] parts with different times → parts [{ n: 4, eta }, { n: 1, eta }], the row time = the last part; same times → no parts', () => {
    const cart: Cart = { lines: [{ key: 'K', item_id: 'I1', quantity: 5, options: [] }, { key: 'S', item_id: 'I1', quantity: 2, options: [] }] };
    const part = (k: string, i: number, eta: number) => ({ key: k, part: i, eta_ms: eta, from_stock: false, zone_served: false });
    const preview: EtaPreviewBody = {
      as_of_seq: 1,
      groups: [{ promise_ms: 2_500_000, keys: ['K', 'S'] }],
      lines: [part('K', 1, 1_200_000), part('K', 2, 1_200_000), part('K', 3, 1_200_000), part('K', 4, 1_200_000), part('K', 5, 2_400_000), part('S', 1, 900_000), part('S', 2, 900_000)],
    };
    const [group] = groupCart(cart, preview);
    const k = group!.lines.find((l) => l.line.key === 'K')!;
    expect(k.eta_ms).toBe(2_400_000);
    expect(k.parts).toEqual([{ n: 4, eta_ms: 1_200_000 }, { n: 1, eta_ms: 2_400_000 }]);
    expect(group!.lines.find((l) => l.line.key === 'S')!.parts).toBeUndefined();
  });

  // ⚠️ 02b v1.0.26 CT-3 (owner 2026-11-28, QA BUG-7): one clock — the customer time ready_ms (kitchen + padding)
  it('[02b #98, BUG-7] naan ×16 on two loads (kitchen 1:16 / 1:19, padding 3 min) → parts "4 ~1:19 · 12 ~1:22", badge 1:22, All ready by 1:22 — they agree', () => {
    const M = 60_000;
    const t = (h: number, min: number) => (h * 60 + min) * M;
    const cart: Cart = { lines: [{ key: 'N', item_id: 'I1', quantity: 16, options: [] }] };
    const part = (i: number, eta: number) => ({ key: 'N', part: i, eta_ms: eta, ready_ms: eta + 3 * M, from_stock: false, zone_served: false });
    const preview: EtaPreviewBody = {
      as_of_seq: 1,
      groups: [{ promise_ms: t(13, 22), keys: ['N'] }],
      lines: Array.from({ length: 16 }, (_, i) => part(i + 1, i < 4 ? t(13, 16) : t(13, 19))),
    };
    const [group] = groupCart(cart, preview);
    const n = group!.lines[0]!;
    expect(n.parts).toEqual([{ n: 4, eta_ms: t(13, 19) }, { n: 12, eta_ms: t(13, 22) }]);
    expect(n.eta_ms).toBe(t(13, 22));
    expect(readyBy(preview)).toBe(t(13, 22));
    expect(Math.max(...n.parts!.map((p) => p.eta_ms))).toBe(n.eta_ms);
  });

  it('[02b #97, BUG-7] a one-line cart: the badge = All ready by = its ready_ms; an older hub without ready_ms falls back to eta_ms', () => {
    const cart: Cart = { lines: [{ key: 'A', item_id: 'I1', quantity: 1, options: [] }] };
    const preview: EtaPreviewBody = { as_of_seq: 1, groups: [{ promise_ms: 1_180_000, keys: ['A'] }], lines: [{ key: 'A', eta_ms: 1_000_000, ready_ms: 1_180_000, from_stock: false, zone_served: false }] };
    expect(groupCart(cart, preview)[0]!.lines[0]!.eta_ms).toBe(1_180_000);
    expect(readyBy(preview)).toBe(1_180_000);
    const old: EtaPreviewBody = { ...preview, lines: [{ key: 'A', eta_ms: 1_000_000, from_stock: false, zone_served: false }] };
    expect(groupCart(cart, old)[0]!.lines[0]!.eta_ms).toBe(1_000_000);
  });

  it('[02b #36] cart sorted by ETA, grouped by promise ("Food together · 8:27 PM"); counter lines "From the counter · Now"', () => {
    const cart: Cart = { lines: ['A', 'B', 'C', 'D', 'E'].map((k) => ({ key: k, item_id: 'I1', quantity: 1, options: [] })) };
    const preview: EtaPreviewBody = {
      as_of_seq: 1,
      groups: [
        { promise_ms: 2_000_000, keys: ['A', 'C'] },
        { promise_ms: 1_000_000, keys: ['D'] },
      ],
      lines: [
        { key: 'A', eta_ms: 1_900_000, from_stock: false, zone_served: false },
        { key: 'B', eta_ms: null, from_stock: false, zone_served: true },
        { key: 'C', eta_ms: 1_500_000, from_stock: true, zone_served: false },
        { key: 'D', eta_ms: 900_000, from_stock: false, zone_served: false },
      ],
    };
    const groups = groupCart(cart, preview);
    expect(groups.map((g) => [g.kind, g.kind === 'promise' ? g.promise_ms : null, g.lines.map((l) => l.line.key).join('')])).toEqual([
      ['counter', null, 'B'],
      ['promise', 1_000_000, 'D'],
      ['promise', 2_000_000, 'CA'], // by time, not cart order
      ['pending', null, 'E'], // added after the reply
    ]);
    // no preview: one pending group in cart order
    expect(groupCart(cart, null)).toEqual([{ kind: 'pending', lines: cart.lines.map((line) => ({ line, eta_ms: null, refused: null })) }]);
    expect(groupCart({ lines: [] }, null)).toEqual([]);
  });

  it('[02b §8 Ordering screen] cart total = Σ orderLineTotalMinor (options, deal allocation) from @pos/domain', () => {
    const config = cfg();
    const karahi = { key: 'L1', item_id: 'I1', quantity: 2, options: [{ option_id: 'OPX', quantity: 1 }, { option_id: 'OPN', quantity: 2, order_item_id: 'L1c' }] };
    const mutton = { key: 'L2', item_id: 'I2', quantity: 1_250, options: [{ option_id: 'OPN', quantity: 3, order_item_id: 'L2c' }] };
    const pending = { key: 'L3', item_id: 'I2', quantity: null, options: [] };
    const deal = {
      key: 'L4',
      deal_id: 'D1',
      quantity: 2,
      options: [],
      deal_choices: [
        { deal_part_id: 'P1', item_id: 'I3', order_item_id: 'L4a', options: [{ option_id: 'OPX', quantity: 1 }] },
        { deal_part_id: 'P2', item_id: 'I4', order_item_id: 'L4b' },
      ],
    };
    // the hub's buildSubmit numbers, from @pos/domain:
    const karahiHub =
      orderLineTotalMinor({ line_kind: 'item', price_minor: 120_000, quantity: 2, sale_unit: 'piece', option_charges_minor: [optionChargeMinor(4_000, 1, 2, 'piece')] })! +
      orderLineTotalMinor({ line_kind: 'option_child', price_minor: 4_000, quantity: 4, option_charges_minor: [] })!; // 2 naan × 2 karahi
    const muttonHub =
      orderLineTotalMinor({ line_kind: 'item', price_minor: 380_000, quantity: 1_250, sale_unit: 'g', option_charges_minor: [] })! +
      orderLineTotalMinor({ line_kind: 'option_child', price_minor: 4_000, quantity: 3, option_charges_minor: [] })!; // g parent: option qty
    const dealHub = orderLineTotalMinor({
      line_kind: 'deal',
      price_minor: 250_000,
      quantity: 2,
      parts: [
        { sale_unit: 'piece', quantity: 1, extra_price_minor: 30_000, option_charges_minor: [optionChargeMinor(4_000, 1, 2, 'piece')] },
        { sale_unit: 'piece', quantity: 2, extra_price_minor: 0, option_charges_minor: [] },
      ],
    })!;
    const units = configUnits(config);
    const ok = (minor: number) => ({ kind: 'ok', minor });
    expect(cartLineMoney(config, karahi, units)).toEqual(ok(karahiHub));
    expect(karahiHub).toBe(240_000 + 8_000 + 16_000);
    expect(cartLineMoney(config, mutton, units)).toEqual(ok(muttonHub));
    expect(muttonHub).toBe(lineTotalMinor(380_000, 1_250, 'g') + 12_000);
    expect(cartLineMoney(config, pending, units)).toEqual({ kind: 'pending', minor: 0 });
    expect(cartLineMoney(config, deal, units)).toEqual(ok(dealHub));
    // the deal by the hub's rules, by hand (build-submit.ts :330-340, B2): 2 × Rs 2,500 + the Full extra Rs 300 × part
    // qty 1 × 2 deals + "less oil" Rs 40 × 1 per piece of the part (part qty 1 × deal qty 2) = 500 000 + 60 000 + 8 000
    expect(dealHub).toBe(568_000);
    expect(cartTotal(config, { lines: [karahi, mutton, pending, deal] }, units)).toBe(karahiHub + muttonHub + dealHub);
  });

  it.each([['dine_in', 10], ['takeaway', 20], ['delivery', 30], ['parking', 40]] as const)('[20 §8] %s: the sum of one cart with a plain and a linked extra, a deal with a surcharge and a weight, as the hub reckons it', (type, up) => {
    const p = (menu: number) => (menu * (100 + up)) / 100;
    const menu = cfg();
    const config = configForType({ ...menu, type_prices: { [type]: { items: { I1: p(120_000), I2: p(380_000), I4: p(4_000) }, options: { OPX: p(4_000), OPN: p(4_000) }, deals: { D1: p(250_000) }, surcharges: { P1: { I3: p(30_000) } } } } }, type);
    const lines = [
      { key: 'L1', item_id: 'I1', quantity: 2, options: [{ option_id: 'OPX', quantity: 1 }, { option_id: 'OPN', quantity: 2, order_item_id: 'c' }] },
      { key: 'L2', item_id: 'I2', quantity: 1_250, options: [] },
      { key: 'L3', item_id: 'I2', quantity: null, options: [] },
      { key: 'L4', deal_id: 'D1', quantity: 2, options: [], deal_choices: [{ deal_part_id: 'P1', item_id: 'I3', order_item_id: 'a', options: [{ option_id: 'OPX', quantity: 1 }] }, { deal_part_id: 'P2', item_id: 'I4', order_item_id: 'b' }] },
    ];
    // menu prices: 2 x 1,200 + 2 x 40 + 4 naan at 40; 1.25 kg at 3,800; 2 deals at 2,500 + 2 x 300 + 2 x 40
    expect(cartTotal(config, { lines }, configUnits(config))).toBe(p(240_000 + 8_000 + 16_000 + 475_000 + 500_000 + 60_000 + 8_000));
    expect(cartTotal(configForType({ ...menu, type_prices: {} }, type), { lines }, configUnits(menu))).toBe(1_307_000);
  });

  it('[02b §3.6] a "Weigh later" line: the parent waits for its weight, its linked children are billed now', () => {
    const config = cfg();
    // Mutton (g) weighed later with 3 extra naan: hub build-submit.ts :214 childQuantity(3, 0, 'g') = 3 (a g parent
    // takes the option qty), :233 the child's line_total = 3 × Rs 40; :247 the parent's orderLineTotalMinor = null.
    const later = { key: 'W1', item_id: 'I2', quantity: null, options: [{ option_id: 'OPN', quantity: 3, order_item_id: 'W1c' }] };
    const HUB_CHILDREN = 12_000;
    expect(cartLineMoney(config, later, configUnits(config))).toEqual({ kind: 'pending', minor: HUB_CHILDREN });
    expect(cartTotal(config, { lines: [later] }, configUnits(config))).toBe(HUB_CHILDREN);
    expect(cartCount({ lines: [later] }, configUnits(config))).toBe(1);
  });

  it('[02b §8 Ordering screen] money uses the day-frozen sale unit (01c V20), as the hub does', () => {
    const config = cfg();
    // I1 is sold by the piece in the config, but the open day froze it in g (BusinessDayOpened.draws): hub
    // build-submit.ts :145-147 unitOf = ctx.draws(item).sale_unit, :247-253 orderLineTotalMinor(…, sale_unit: unitOf)
    // → lineTotalMinor(120 000, 750, 'g') = 120 000 × 750 / 1 000 = 90 000 (whole rupees, S59).
    const dayUnits: UnitOf = (id) => (id === 'I1' ? 'g' : configUnits(config)(id));
    const line = { key: 'D1', item_id: 'I1', quantity: 750, options: [] };
    const HUB_DAY = 90_000;
    expect(cartLineMoney(config, line, dayUnits)).toEqual({ kind: 'ok', minor: HUB_DAY });
    expect(cartLineMoney(config, line, configUnits(config))).toEqual({ kind: 'ok', minor: 120_000 * 750 }); // the config's unit would bill 750 pieces
    expect(cartCount({ lines: [line] }, dayUnits)).toBe(1);
  });

  it('[02b §8 Ordering screen] missing menu data shows "—", never a lower price', () => {
    const config = cfg();
    const units = configUnits(config);
    const unknown = { kind: 'unknown' };
    expect(cartLineMoney(config, { key: 'X', item_id: 'GONE', quantity: 1, options: [] }, units)).toEqual(unknown);
    expect(cartLineMoney(config, { key: 'X', item_id: 'I1', quantity: 1, options: [{ option_id: 'GONE', quantity: 1 }] }, units)).toEqual(unknown);
    expect(cartLineMoney(config, { key: 'X', deal_id: 'D1', quantity: 1, options: [], deal_choices: [{ deal_part_id: 'P1', item_id: 'I1', order_item_id: 'a' }] }, units)).toEqual(unknown); // P2 not chosen
    expect(cartLineMoney(config, { key: 'X', deal_id: 'D1', quantity: 1, options: [], deal_choices: [{ deal_part_id: 'P1', item_id: 'I2', order_item_id: 'a' }, { deal_part_id: 'P2', item_id: 'I4', order_item_id: 'b' }] }, units)).toEqual(unknown); // I2 not a choice of P1
    expect(cartLineMoney(config, { key: 'X', item_id: 'I1', quantity: null, options: [] }, units)).toEqual(unknown); // a piece line has a quantity
    expect(cartTotal(config, { lines: [{ key: 'A', item_id: 'I1', quantity: 1, options: [] }, { key: 'X', item_id: 'GONE', quantity: 1, options: [] }] }, units)).toBeNull();
  });

  it('[02b §8 Zone items] zone tile "Raita · 6 here"; a tap adds or increments one from_zone line', () => {
    let cart: Cart = { lines: [] };
    cart = addTap(cart, 'I4', key, { from_zone: true });
    cart = addTap(cart, 'I4', key, { from_zone: true });
    cart = addTap(cart, 'I4', key); // a kitchen line stays its own line
    expect(cart.lines.map((l) => [l.item_id, l.quantity, l.from_zone === true])).toEqual([
      ['I4', 2, true],
      ['I4', 1, false],
    ]);
    const draft = toEtaDraft(cart, { order_type: 'dine_in', table_id: 'T1', seating_id: 'S1' });
    expect(draft.lines[0]).toEqual({ key: cart.lines[0]!.key, item_id: 'I4', quantity: 2, from_zone: true });
    expect(toSubmitLines(cart)[0]).toEqual({ order_item_id: cart.lines[0]!.key, item_id: 'I4', quantity: 2, from_zone: true });
  });

  it('[02b §8 Ordering screen] stepper capped (O15), remove; a sold_out line over the count is a line problem', () => {
    let cart: Cart = { lines: [] };
    cart = addTap(cart, 'I1', key);
    const k = cart.lines[0]!.key;
    cart = setUnits(cart, k, 5, 2);
    expect(cart.lines[0]!.quantity).toBe(2);
    cart = setUnits(cart, k, 0);
    expect(cart.lines[0]!.quantity).toBe(1);
    cart = setUnits(cart, k, 4);
    expect(lineProblems(cart, null, (id) => (id === 'I1' ? 2 : null)).get(k)).toEqual({ kind: 'only_left', n: 2 });
    const refused: EtaPreviewBody = { as_of_seq: 1, groups: [], lines: [{ key: k, eta_ms: null, from_stock: false, zone_served: false, refused: { code: 'STATION_PAUSED', details: {} } }] };
    expect(lineProblems(cart, refused, () => null).get(k)).toEqual({ kind: 'station_paused' });
    expect(removeLine(cart, k).lines).toEqual([]);
  });

  // ⚠️ 02b v1.0.34 QR4-2 (owner 2026-11-29 QA-R4, BUG-2): a line's quantity is 1–99 everywhere
  it('[02b v1.0.34 QR4-2; QA-R4 BUG-2] a line holds at most 99: a merge at 99 stays 99, setUnits(150) → 99, a sheet piece line of 150 → 99 (a weighed one keeps its grams); qtyOver tells a clamp', () => {
    let cart: Cart = { lines: [] };
    cart = addTap(cart, 'I1', key);
    const k = cart.lines[0]!.key;
    cart = setUnits(cart, k, 99);
    expect(cart.lines[0]!.quantity).toBe(MAX_LINE_QTY);
    const same = addTap(cart, 'I1', key);
    expect(same.lines[0]!.quantity).toBe(99);
    expect(same.lines).toHaveLength(1);
    expect(setUnits(cart, k, 150).lines[0]!.quantity).toBe(99);
    expect(qtyOver(150)).toBe(true);
    expect(qtyOver(99)).toBe(false);
    const sheet = clampPieces({ lines: [{ key: 'S', item_id: 'I1', quantity: 150, options: [] }, { key: 'W', item_id: 'IW', quantity: 750, options: [] }] }, (id) => (id === 'IW' ? 'g' : 'piece'));
    expect(sheet.lines.map((l) => l.quantity)).toEqual([99, 750]);
  });

  it('[02b §3.10] zone-covered from_zone lines (whole, in line order) are never a kitchen stock problem', () => {
    const cart: Cart = {
      lines: [
        { key: 'Z1', item_id: 'I4', quantity: 4, options: [], from_zone: true },
        { key: 'Z2', item_id: 'I4', quantity: 3, options: [], from_zone: true }, // 4 + 3 > 6: not covered, a kitchen line
        { key: 'Z3', item_id: 'I4', quantity: 2, options: [], from_zone: true }, // the 2 left cover it
      ],
    };
    const covered = zoneCovered(cart, (id) => (id === 'I4' ? 6 : null));
    expect([...covered]).toEqual(['Z1', 'Z3']);
    expect(lineProblems(cart, null, () => 0, covered)).toEqual(new Map([['Z2', { kind: 'sold_out' }]]));
  });
});

// ⚠️ 02b v1.0.48 DN-B55 (QA14 NIT): the same item added twice in one cart is one line
describe('[02b v1.0.48 DN-B55] addLine merges the same piece line', () => {
  const piece = (id: string) => id !== 'FISH';
  const naan = (key: string, quantity: number, over: Partial<CartLine> = {}): CartLine => ({ key, item_id: 'NAAN', quantity, options: [], ...over });
  it('Naan 1, then Naan 3 from the sheet → one line of 4 (the first line\'s key); options compared with their per-unit quantity', () => {
    const c = addLine(addLine({ lines: [] } as unknown as Cart, naan('A', 1), piece), naan('B', 3), piece);
    expect(c.lines).toEqual([naan('A', 4)]);
    const opt = [{ option_id: 'BUTTER', quantity: 1 }];
    const d = addLine({ lines: [naan('A', 1, { options: opt })] } as unknown as Cart, naan('B', 2, { options: [{ option_id: 'BUTTER', quantity: 1 }] }), piece);
    expect(d.lines.map((l) => [l.key, l.quantity])).toEqual([['A', 3]]);
  });
  it('[hostile H-12] mergeInto names the line a new one adds onto (the screen checks the 99 cap on the sum)', () => {
    const base = { lines: [naan('A', 60)] } as unknown as Cart;
    expect(mergeInto(base, naan('B', 50), piece)?.key).toBe('A');
    expect(mergeInto(base, naan('B', 50, { kitchen_note: 'x' }), piece)).toBeUndefined();
  });
  it('different options, note or serve choice, a zone / After karahi / Sent again line, a weighed item, or no isPiece → a new line', () => {
    const base = { lines: [naan('A', 1)] } as unknown as Cart;
    for (const other of [
      naan('B', 1, { options: [{ option_id: 'BUTTER', quantity: 1 }] }),
      naan('B', 1, { kitchen_note: 'well done' }),
      naan('B', 1, { serve_mode: 'immediate' as CartLine['serve_mode'] }),
      naan('B', 1, { from_zone: true }),
      naan('B', 1, { after_karahi: true }),
      naan('B', 1, { comp_it: true }),
    ])
      expect(addLine(base, other, piece).lines).toHaveLength(2);
    expect(addLine({ lines: [{ key: 'F', item_id: 'FISH', quantity: 500, options: [] }] } as unknown as Cart, { key: 'G', item_id: 'FISH', quantity: 700, options: [] }, piece).lines).toHaveLength(2);
    expect(addLine(base, naan('B', 1)).lines).toHaveLength(2);
  });
});
