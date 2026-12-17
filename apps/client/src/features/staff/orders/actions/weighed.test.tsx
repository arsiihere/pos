import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { configUnits, type CartLine } from '../order-screen/cart';
import { OptionsSheet } from '../sheets/OptionsSheet';
import { lineWeighable, weighedWhenServed, weightStartMode } from './weighed';

// ⚠️ 02b v1.0.66 QA28-7 (QA27 #45): a weighed fish behaves the same on the waiter tablet and the counter and follows
// the owner's "Weighed when served" switch (01c `requires_weighing`): one function per value (weighed.ts).

let m: Mounted | undefined;
afterEach(() => m?.unmount());

function cfg(weighedWhenServedOn: boolean): BranchConfig {
  const base = aBranchConfig();
  const fish = { ...base.items.find((i) => i.item_id === 'I2')!, item_id: 'FISH', name: 'Fish', sale_unit: 'g' as const, requires_weighing: weighedWhenServedOn, price_minor: 280_000, modifier_group_ids: [], variant_group_id: null };
  return { ...base, items: [...base.items, fish] } as BranchConfig;
}

const line = (over: Record<string, unknown> = {}) =>
  ({ line_kind: 'item', sale_unit: 'g', return_of: null, live_units: 1, comped_units: 0, removed_units: 0, voided_units: 0, quantity: null, item_id: 'FISH', ...over }) as Parameters<typeof lineWeighable>[0];

describe('[02b v1.0.66 QA28-7] weighed items: one rule on the waiter and the counter', () => {
  it('weightStartMode: a new "weighed when served" line starts on later; without the switch, now; an edited line keeps its own', () => {
    expect(weightStartMode(true, null)).toBe('later');
    expect(weightStartMode(false, null)).toBe('now');
    expect(weightStartMode(true, { quantity: null })).toBe('later');
    expect(weightStartMode(true, { quantity: 1250 })).toBe('now');
    expect(weightStartMode(false, { quantity: null })).toBe('now');
  });

  it('weighedWhenServed / lineWeighable read the switch (a pending weight is one); a billed, comped or piece line is not weighable', () => {
    expect(weighedWhenServed(line(), cfg(false))).toBe(true); // pending
    expect(weighedWhenServed(line({ quantity: 1000 }), cfg(true))).toBe(true);
    expect(weighedWhenServed(line({ quantity: 1000 }), cfg(false))).toBe(false);
    expect(lineWeighable(line(), { billed: false }, cfg(true))).toBe(true);
    expect(lineWeighable(line(), { billed: true }, cfg(true))).toBe(false);
    expect(lineWeighable(line({ comped_units: 1 }), { billed: false }, cfg(true))).toBe(false);
    expect(lineWeighable(line({ sale_unit: 'piece' }), { billed: false }, cfg(true))).toBe(false);
    expect(lineWeighable(line({ quantity: 1000 }), { billed: false }, cfg(false))).toBe(false);
  });

  it.each([
    ['the waiter (dine-in sheet)', undefined],
    ['the counter (takeaway sheet)', 'tk' as const],
  ])('shown = done on %s: the switch on adds the fish pending; the switch off asks the weight now', (_who, look) => {
    for (const on of [true, false]) {
      const config = cfg(on);
      const added: CartLine[] = [];
      m = mount();
      m.render(
        <OptionsSheet
          config={config}
          unitOf={configUnits(config)}
          inputs={null}
          item_ids={['FISH']}
          initial={null}
          capOf={() => null}
          sheet={false}
          newKey={() => 'K1'}
          onAdd={(l) => added.push(l)}
          onClose={() => {}}
          {...(look === undefined ? {} : { look })}
        />,
      );
      const go = look === 'tk' ? m.container.querySelector<HTMLButtonElement>('.tk-sheet__go')! : m.button('Add to order');
      // the counter's button says it is off with aria-disabled (its tap is ignored), the waiter's with disabled
      const off = () => go.hasAttribute('disabled') || go.getAttribute('aria-disabled') === 'true';
      if (on) {
        expect(off()).toBe(false);
        m.click(go);
        expect(added).toEqual([expect.objectContaining({ item_id: 'FISH', quantity: null })]);
      } else {
        // no "later" without the switch, and nothing typed yet
        expect(m.text()).not.toContain('Weigh later');
        expect(off()).toBe(true);
        m.click(go);
        expect(added).toEqual([]);
      }
      m.unmount();
      m = undefined;
    }
  });
});
