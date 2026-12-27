// 08 v1.4 Part D S2, S3, S4, S8, §3.3, §6.6, Dp-3, Dp-14, Dp-15, Dp-16, Dp-22 (D§11 step 7; 08d plan h2): the tracked
// sets, "not configured", the per-line item checks, unit resolution with the weigh rule, the piece-count rule and the
// day-set freeze helper (apps/hub/src/inventory/items.ts). Pure over the 08c CostInputs memo: 0 statements.
import { DomainError } from '@pos/domain';
import { aBranchConfig } from '@pos/events/testing';
import type { BranchConfig } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { costInputsFor } from '../../src/inventory/inputs';
import {
  checkLineItem,
  checkPieceCount,
  inventoryConfigured,
  noLongerTracked,
  requireInventory,
  cookedReachNow,
  requiredSetNow,
  resolvableUnits,
  resolveLineUnit,
  trackedSets,
  type InventoryContext,
} from '../../src/inventory/items';

const item = (id: string, kind: string, is_a_item: boolean, stock_unit = 'g', extra: Record<string, unknown> = {}) => ({
  stock_item_id: id,
  kind,
  name: `N ${id}`,
  code: null,
  stock_unit,
  cost_category: 'food',
  is_a_item,
  ...extra,
});
const rline = (id: string, qty: number, stock_unit = 'g') => ({ stock_item_id: id, stock_qty_num: String(qty), stock_qty_den: '1', stock_unit, qty_basis: 'AP' });
const batch = (id: string, owner: string, lines: unknown[]) => ({
  recipe_version_id: id,
  status: 'published',
  owner_type: 'stock_item',
  owner_id: owner,
  basis: 'per_batch',
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: '10',
  batch_stock_unit: 'piece',
  misc_allowance_bp: 0,
  published_at: 1,
  lines,
});

/**
 * beef (ingredient A, must weigh; item units "pcs" = 200 g, "tray" = 5 000 g), paye
 * (ingredient A, piece count), oil (ingredient, not A), TP1 (packet A in g, unit "pkt" = 1 000 g — as the P0.6 sheet
 * kit's TP-1), TP2 (packet, not A), PAYE_COOKED (prepared ticked, batch of 10 = 2 000 g paye), RICE_COOKED (prepared
 * ticked, uses oil only), DAL_COOKED (prepared ticked, no recipe), NAAN (prepared, not ticked, uses beef), ODD (A-item
 * with stock unit "kg" — not g / ml / piece), ODD_OFF (not ticked, stock unit "kg"), and one malformed element
 * (dropped).
 */
function inventoryKey(o: { payeTicked?: boolean; extraItems?: unknown[] } = {}): unknown {
  return {
    items: [
      item('beef', 'ingredient', true, 'g', { must_weigh_on_receipt: true }),
      item('paye', 'ingredient', o.payeTicked ?? true, 'g', { track_piece_count: true }),
      item('oil', 'ingredient', false, 'ml'),
      item('TP1', 'packet', true, 'g'),
      item('TP2', 'packet', false, 'g'),
      item('PAYE_COOKED', 'prepared', true, 'piece'),
      item('RICE_COOKED', 'prepared', true, 'piece'),
      item('DAL_COOKED', 'prepared', true, 'piece'),
      item('NAAN', 'prepared', false, 'piece'),
      item('ODD', 'ingredient', true, 'kg'),
      item('ODD_OFF', 'ingredient', false, 'kg'),
      ...(o.extraItems ?? []),
      { bad: true },
    ],
    units: [
      { stock_item_id: 'beef', unit_name: 'pcs', factor_num: '200', factor_den: '1' },
      { stock_item_id: 'beef', unit_name: 'tray', factor_num: '5000', factor_den: '1' },
      { stock_item_id: 'TP1', unit_name: 'pkt', factor_num: '1000', factor_den: '1' },
    ],
    prices: [],
    yields: [],
    recipes: [
      batch('V-PC', 'PAYE_COOKED', [rline('paye', 2_000)]),
      batch('V-RC', 'RICE_COOKED', [rline('oil', 50, 'ml')]),
      batch('V-NAAN', 'NAAN', [rline('beef', 10)]),
    ],
  };
}

const config = (inventory?: unknown): BranchConfig => ({ ...aBranchConfig(), ...(inventory === undefined ? {} : { inventory }) }) as BranchConfig;
const ctxOf = (inventory: unknown = inventoryKey()): InventoryContext => requireInventory(config(inventory));

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e;
    throw e;
  }
  throw new Error('expected a DomainError');
}

describe('[08d h2] S2 tracked sets', () => {
  it('[08d h2] A-items = is_a_item ∧ ingredient/packet; ⚠️ 08 v1.4.6 E3-1: every ticked prepared item is tracked, linked or count-only with its reason; dropped', () => {
    const sets = trackedSets(costInputsFor(config(inventoryKey())));
    expect([...sets.a_items.keys()].sort()).toEqual(['TP1', 'beef', 'paye']);
    expect([...sets.cooked.values()].map((c) => [c.item.stock_item_id, c.reach, c.count_only])).toEqual([
      ['PAYE_COOKED', { usage: ['paye'], partial: [] }, null],
      ['RICE_COOKED', null, 'uses_no_counted_ingredient'],
      ['DAL_COOKED', null, 'no_recipe'],
    ]);
    expect(cookedReachNow(sets)).toEqual([{ stock_item_id: 'PAYE_COOKED', usage: ['paye'], partial: [] }]);
    // the malformed element (08b's parse) + ODD and ODD_OFF (a stock unit not g / ml / piece: unreadable here, as-built
    // AD) — every unreadable item counts, ticked or not (pinned in its own test below)
    expect(sets.dropped).toBe(3);
    expect(sets.a_items.get('beef')!.stock_unit).toBe('g');
  });

  it('[08d h2] a cooked item whose only A-item is unticked is counted only; one memo per inputs', () => {
    const inputs = costInputsFor(config(inventoryKey({ payeTicked: false })));
    const sets = trackedSets(inputs);
    expect(sets.cooked.get('PAYE_COOKED')).toMatchObject({ reach: null, count_only: 'uses_no_counted_ingredient' });
    expect(cookedReachNow(sets)).toEqual([]);
    expect(trackedSets(inputs)).toBe(sets);
  });

  it('[08d h2] requiredSetNow is the sorted day set; noLongerTracked lists frozen ids that are no longer tracked', () => {
    const sets = ctxOf().sets;
    expect(requiredSetNow(sets)).toEqual({ a_item_ids: ['TP1', 'beef', 'paye'], cooked_item_ids: ['DAL_COOKED', 'PAYE_COOKED', 'RICE_COOKED'] });
    expect(noLongerTracked({ a_item_ids: ['beef', 'ghee'], cooked_item_ids: ['PAYE_COOKED', 'GONE_COOKED'] }, sets)).toEqual(['GONE_COOKED', 'ghee']);
  });

  it('[08d h2] S2 tracked = A-items (is_a_item ∧ ingredient / packet) ∪ tracked cooked: a ticked prepared or unticked item is not an A-item; noLongerTracked reads the union', () => {
    const sets = trackedSets(costInputsFor(config(inventoryKey())));
    // is_a_item alone does not make an A-item: ticked prepared items are cooked (or ignored), never A-items
    for (const id of ['PAYE_COOKED', 'RICE_COOKED', 'DAL_COOKED']) expect(sets.a_items.has(id)).toBe(false);
    // a frozen A-item that is now a tracked cooked item (re-kinded) is still tracked; a frozen id now unticked is not
    expect(noLongerTracked({ a_item_ids: ['PAYE_COOKED', 'TP1', 'TP2'], cooked_item_ids: ['beef', 'NAAN'] }, sets)).toEqual(['NAAN', 'TP2']);
  });

  it('[08d h2] S2 / §6.6 dropped counts every unreadable item, ticked or not (like 08b\'s element parse), never only A-items', () => {
    const base = trackedSets(costInputsFor(config(inventoryKey()))).dropped;
    const more = trackedSets(costInputsFor(config(inventoryKey({ extraItems: [item('ODD_PREP', 'prepared', true, 'plate'), item('ODD_PKT', 'packet', false, 'box')] })))).dropped;
    expect(more - base).toBe(2);
  });
});

describe('[08d h2] S2 / §3.3 not configured', () => {
  it('[08d h2] no inventory key, or a key whose items all drop → 409 INVENTORY_NOT_CONFIGURED; a key with items → configured', () => {
    expect(inventoryConfigured(null, costInputsFor(null))).toBe(false);
    const none = config();
    expect(inventoryConfigured(none, costInputsFor(none))).toBe(false);
    const empty = config({ items: [{ bad: true }], units: [], prices: [], yields: [], recipes: [] });
    expect(inventoryConfigured(empty, costInputsFor(empty))).toBe(false);
    for (const c of [null, none, empty]) expect(thrown(() => requireInventory(c)).code).toBe('INVENTORY_NOT_CONFIGURED');
    const ok = config(inventoryKey());
    expect(inventoryConfigured(ok, costInputsFor(ok))).toBe(true);
    const ctx = requireInventory(ok);
    expect(ctx.inputs).toBe(costInputsFor(ok)); // the 08c memo (Dp-22), never a parse of our own
    expect(ctx.sets.a_items.size).toBe(3);
  });
});

describe('[08d h2] S2 / S8 item checks per line kind', () => {
  const ctx = ctxOf();
  const reason = (id: string, kind: Parameters<typeof checkLineItem>[2]) => {
    const e = thrown(() => checkLineItem(ctx, id, kind));
    return [e.code, e.details];
  };

  it('[08d h2] raw lines name an A-item; cooked lines a tracked cooked item; transfers a packet A-item; counts either', () => {
    expect(checkLineItem(ctx, 'beef', 'raw')).toMatchObject({ stage: 'raw', tracked: { stock_unit: 'g', item: { stock_item_id: 'beef' } } });
    expect(checkLineItem(ctx, 'TP1', 'raw').stage).toBe('raw');
    expect(checkLineItem(ctx, 'PAYE_COOKED', 'cooked')).toMatchObject({ stage: 'cooked', tracked: { stock_unit: 'piece' } });
    expect(checkLineItem(ctx, 'TP1', 'transfer').stage).toBe('raw');
    expect(checkLineItem(ctx, 'paye', 'count').stage).toBe('raw');
    expect(checkLineItem(ctx, 'PAYE_COOKED', 'count').stage).toBe('cooked');
  });

  it('[08d h2] unknown / archived / dropped / unreadable unit → 404 STOCK_ITEM_NOT_FOUND', () => {
    for (const id of ['nope', 'ODD']) expect(reason(id, 'raw')).toEqual(['STOCK_ITEM_NOT_FOUND', { stock_item_id: id }]);
    expect(reason('nope', 'cooked')).toEqual(['STOCK_ITEM_NOT_FOUND', { stock_item_id: 'nope' }]);
  });

  it('[08d h2] 422 INVENTORY_ITEM_NOT_TRACKED reasons: not_a_item, not_cooked_item, not_packet', () => {
    // ⚠️ 08 v1.4.6 E3-2: an unticked ingredient or packet is taken on a raw line, an unticked packet on a transfer
    expect(checkLineItem(ctx, 'oil', 'raw')).toMatchObject({ stage: 'raw', tracked: { stock_unit: 'ml' } });
    expect(checkLineItem(ctx, 'TP2', 'transfer')).toMatchObject({ stage: 'raw', tracked: { stock_unit: 'g' } });
    expect(reason('PAYE_COOKED', 'raw')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'PAYE_COOKED', reason: 'not_a_item' }]);
    expect(reason('beef', 'cooked')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'beef', reason: 'not_cooked_item' }]);
    expect(checkLineItem(ctx, 'RICE_COOKED', 'cooked').stage).toBe('cooked'); // E3-1: counted only, still tracked
    expect(reason('NAAN', 'cooked')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'NAAN', reason: 'not_cooked_item' }]);
    expect(reason('beef', 'transfer')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'beef', reason: 'not_packet' }]);
    // S8 (v0.3 m-19): packets only — any non-packet on a transfer is not_packet, A-item or not
    expect(reason('oil', 'transfer')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'oil', reason: 'not_packet' }]);
    expect(reason('PAYE_COOKED', 'transfer')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'PAYE_COOKED', reason: 'not_packet' }]);
    expect(reason('oil', 'count')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'oil', reason: 'not_a_item' }]);
    expect(checkLineItem(ctx, 'DAL_COOKED', 'count').stage).toBe('cooked');
    expect(reason('NAAN', 'count')).toEqual(['INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'NAAN', reason: 'not_cooked_item' }]);
  });
});

describe('[08d h2] S3 / S4 / Dp-14 / Dp-16 units', () => {
  const ctx = ctxOf();
  const beef = checkLineItem(ctx, 'beef', 'raw').tracked;
  const paye = checkLineItem(ctx, 'paye', 'raw').tracked;
  const tp1 = checkLineItem(ctx, 'TP1', 'raw').tracked;
  const cooked = checkLineItem(ctx, 'PAYE_COOKED', 'cooked').tracked;
  const unitErr = (t: typeof beef, name: string, weigh: boolean) => {
    const e = thrown(() => resolveLineUnit(ctx, t, name, { field: 'lines.0.unit_name', weigh }));
    return [e.code, e.details];
  };

  it('[08d h2] resolves the stock unit, item units (Dp-16 adapter, names case-insensitive) and built-ins incl. lb / oz', () => {
    expect(resolveLineUnit(ctx, beef, 'g', { field: 'f' })).toEqual({ num: 1n, den: 1n });
    expect(resolveLineUnit(ctx, beef, ' KG ', { field: 'f' })).toEqual({ num: 1000n, den: 1n });
    expect(resolveLineUnit(ctx, beef, 'lb', { field: 'f' })).toEqual({ num: 45_359_237n, den: 100_000n });
    expect(resolveLineUnit(ctx, beef, 'oz', { field: 'f' })).toEqual({ num: 45_359_237n, den: 1_600_000n });
    expect(resolveLineUnit(ctx, beef, 'Pcs', { field: 'f' })).toEqual({ num: 200n, den: 1n }); // waste / count: allowed
    expect(resolveLineUnit(ctx, tp1, 'PKT', { field: 'f' })).toEqual({ num: 1000n, den: 1n });
    expect(resolveLineUnit(ctx, tp1, 'kg', { field: 'f' })).toEqual({ num: 1000n, den: 1n });
    expect(resolveLineUnit(ctx, cooked, 'darjan', { field: 'f' })).toEqual({ num: 12n, den: 1n });
  });

  it('[08d h2] a unit that does not resolve → 422 CONFIG_REFERENCE_INVALID not_convertible (field echoed)', () => {
    expect(unitErr(tp1, 'piece', false)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'not_convertible' }]);
    expect(unitErr(paye, 'box', false)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'not_convertible' }]);
  });

  it('[08d h2] Dp-14: a must-weigh g item on receipt takes g and built-ins on g only; every item unit → weigh_required', () => {
    for (const name of ['g', 'kg', 'pao', 'maund', 'lb', 'oz']) expect(() => resolveLineUnit(ctx, beef, name, { field: 'f', weigh: true })).not.toThrow();
    expect(unitErr(beef, 'pcs', true)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'weigh_required' }]);
    expect(unitErr(beef, 'tray', true)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'weigh_required' }]);
    // the flag binds receipts only (S4), and only must-weigh items
    expect(resolveLineUnit(ctx, beef, 'tray', { field: 'f', weigh: false })).toEqual({ num: 5000n, den: 1n });
    expect(resolveLineUnit(ctx, tp1, 'pkt', { field: 'f', weigh: true })).toEqual({ num: 1000n, den: 1n });
  });

  it('[08d h2] S4: a must-weigh receipt in a unit that is not a weight → weigh_required (spec edge "Paye in piece"); an unknown name stays not_convertible', () => {
    // never piece (S4): 'piece', 'darjan', 'ml', 'l' do not resolve for a g item, yet the S4 reason is weigh_required
    for (const name of ['piece', 'Darjan', 'ml', 'l']) expect(unitErr(beef, name, true)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'weigh_required' }]);
    expect(unitErr(beef, 'bori', true)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'not_convertible' }]);
    // off a receipt the 08a I5 reason stands
    expect(unitErr(beef, 'piece', false)).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'not_convertible' }]);
  });

  it('[08d h2] S4: must_weigh_on_receipt on a piece or ml item (cloud refuses it; the hub still reads it) → every receipt unit weigh_required, nothing resolves through g', () => {
    const key = inventoryKey({
      extraItems: [item('EGG', 'ingredient', true, 'piece', { must_weigh_on_receipt: true }), item('MILK', 'ingredient', true, 'ml', { must_weigh_on_receipt: true })],
    });
    const c = ctxOf(key);
    for (const [id, names] of [['EGG', ['piece', 'darjan', 'kg', 'g']], ['MILK', ['ml', 'l', 'g']]] as const) {
      const t = checkLineItem(c, id, 'raw').tracked;
      for (const name of names) {
        let got: unknown = 'resolved';
        try {
          resolveLineUnit(c, t, name, { field: 'lines.0.unit_name', weigh: true });
        } catch (e) {
          got = e instanceof DomainError ? [e.code, e.details] : e;
        }
        expect([id, name, got]).toEqual([id, name, ['CONFIG_REFERENCE_INVALID', { field: 'lines.0.unit_name', reason: 'weigh_required' }]]);
      }
      // waste / count lines (no weigh) resolve as usual
      expect(resolveLineUnit(c, t, id === 'EGG' ? 'darjan' : 'l', { field: 'f' })).toEqual({ num: id === 'EGG' ? 12n : 1000n, den: 1n });
    }
  });

  it('[08d h2] Dp-14: an item unit that shadows a built-in name (kg) on a must-weigh item → weigh_required', () => {
    const key = inventoryKey() as { units: unknown[] };
    key.units.push({ stock_item_id: 'beef', unit_name: 'kg', factor_num: '900', factor_den: '1' });
    const c = ctxOf(key);
    const t = checkLineItem(c, 'beef', 'raw').tracked;
    const e = thrown(() => resolveLineUnit(c, t, 'kg', { field: 'lines.2.unit_name', weigh: true }));
    expect([e.code, e.details]).toEqual(['CONFIG_REFERENCE_INVALID', { field: 'lines.2.unit_name', reason: 'weigh_required' }]);
  });

  it('[08d h2] §6.6 resolvable units: stock unit, item units, unshadowed built-ins on the base', () => {
    expect(resolvableUnits(ctx, beef)).toEqual([
      { unit_name: 'g', num: '1', den: '1' },
      { unit_name: 'pcs', num: '200', den: '1' },
      { unit_name: 'tray', num: '5000', den: '1' },
      { unit_name: 'kg', num: '1000', den: '1' },
      { unit_name: 'pao', num: '250', den: '1' },
      { unit_name: 'maund', num: '40000', den: '1' },
      { unit_name: 'lb', num: '45359237', den: '100000' },
      { unit_name: 'oz', num: '45359237', den: '1600000' },
    ]);
    expect(resolvableUnits(ctx, tp1)).toEqual([
      { unit_name: 'g', num: '1', den: '1' },
      { unit_name: 'pkt', num: '1000', den: '1' },
      { unit_name: 'kg', num: '1000', den: '1' },
      { unit_name: 'pao', num: '250', den: '1' },
      { unit_name: 'maund', num: '40000', den: '1' },
      { unit_name: 'lb', num: '45359237', den: '100000' },
      { unit_name: 'oz', num: '45359237', den: '1600000' },
    ]);
    expect(resolvableUnits(ctx, cooked)).toEqual([
      { unit_name: 'piece', num: '1', den: '1' },
      { unit_name: 'darjan', num: '12', den: '1' },
    ]);
  });
});

describe('[08d h2] S4 piece_count', () => {
  const ctx = ctxOf();
  it('[08d h2] required on a track_piece_count item, refused on others (400 VALIDATION_FAILED with the path)', () => {
    const paye = checkLineItem(ctx, 'paye', 'raw').tracked;
    const beef = checkLineItem(ctx, 'beef', 'raw').tracked;
    expect(() => checkPieceCount(paye, 92, 'lines.0.piece_count')).not.toThrow();
    expect(() => checkPieceCount(beef, undefined, 'lines.1.piece_count')).not.toThrow();
    const missing = thrown(() => checkPieceCount(paye, undefined, 'lines.0.piece_count'));
    expect([missing.code, missing.details]).toEqual(['VALIDATION_FAILED', { issues: [{ path: 'lines.0.piece_count', message: 'piece_count_required' }] }]);
    const refused = thrown(() => checkPieceCount(beef, 4, 'lines.1.piece_count'));
    expect([refused.code, refused.details]).toEqual(['VALIDATION_FAILED', { issues: [{ path: 'lines.1.piece_count', message: 'piece_count_not_allowed' }] }]);
  });
});
