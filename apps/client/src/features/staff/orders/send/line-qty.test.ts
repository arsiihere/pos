// ⚠️ 02b v1.0.64 DN-B91 (07 QA4: a 0.7 kg line read "700×" after Send): the Send dialog's sent and held lines take the one
// quantity text (`lineQtyText`) — the cart line and the tablet line row use the same function.
import { lineQtyText } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import { weightText } from '../view/LineRow';
import { nameOf } from './SendDialog';

function cfg(): BranchConfig {
  const base = aBranchConfig();
  return { ...base, items: base.items.map((i) => (i.item_id === 'I2' ? { ...i, name: 'Mutton', sale_unit: 'g' as const } : i.item_id === 'I1' ? { ...i, name: 'Karahi', sale_unit: 'piece' as const } : i)) };
}

describe('[02b v1.0.64 DN-B91] the Send dialog\'s quantity text', () => {
  it('a weighed 700 g line → "0.7 kg" (never "700×"), held "0.7 kg Mutton"; a piece line "2×"; shown = the line row\'s weight', () => {
    const config = cfg();
    const cart = { lines: [{ key: 'M', item_id: 'I2', quantity: 700, options: [] }, { key: 'K', item_id: 'I1', quantity: 2, options: [] }] };
    expect(nameOf(config, cart, 'M')).toEqual({ q: '0.7 kg', name: 'Mutton', held: '0.7 kg' });
    expect(nameOf(config, cart, 'K')).toEqual({ q: '2×', name: 'Karahi', held: '2' });
    expect(nameOf(config, cart, 'M').q).toBe(weightText(700, 'g'));
    expect(weightText(700, 'g')).toBe(lineQtyText({ sale_unit: 'g', quantity: 700, units: 1 }));
  });
});
