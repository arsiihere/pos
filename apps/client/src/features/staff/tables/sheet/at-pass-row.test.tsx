import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import type { DishEntry, DishGroup } from './u3-model';
import { AtPassRow } from './U3Parts';

// ⚠️ 02a v1.1.31 DN-96 (QA23-1 with QA16-2: bulk vs deliberate): "Ready at the Pass" — one row per dish with its own
// "Served (I took it)"; the tap hands back exactly that dish's entry (shown = sent)

let m: Mounted;
afterEach(() => m.unmount());

const group: DishGroup = {
  names: '1 × Mutton Karahi — Half, 2 × Naan',
  dishes: 3,
  ids: ['k', 'n'],
  entries: [
    { name: 'Mutton Karahi — Half', units: 1, lines: [{ order_id: 'R2', order_item_ids: ['k'] }] },
    { name: 'Naan', units: 2, lines: [{ order_id: 'R2', order_item_ids: ['n'] }] },
  ],
};

describe('[02a v1.1.31 DN-96, QA23-1] Ready at the Pass', () => {
  it('lists each dish with its units and its own button; the tap sends that dish only', () => {
    m = mount();
    const sent: DishEntry[] = [];
    m.render(<AtPassRow group={group} canServe busy={false} onServe={(e) => void sent.push(e)} />);
    const row = m.container.querySelector<HTMLElement>('[data-at-pass]')!;
    expect(row.textContent).toContain('Ready at the Pass');
    const karahi = m.container.querySelector<HTMLElement>('[data-at-pass-dish="Mutton Karahi — Half"]')!;
    expect(karahi.textContent).toContain('1 × Mutton Karahi — Half');
    expect(karahi.querySelector('[data-served-took]')!.textContent).toBe('Served (I took it)');
    m.click(karahi.querySelector<HTMLElement>('[data-served-took]'));
    expect(sent).toEqual([group.entries[0]]);
    // shown = sent: the units on the row are the units of what the tap sends
    expect(sent[0]!.units).toBe(Number(/^(\d+) ×/.exec(karahi.textContent ?? '')![1]));
  });

  it('nothing at the Pass → no row; no mark-served right → the dishes, no button', () => {
    m = mount();
    m.render(<AtPassRow group={{ ...group, entries: [] }} canServe busy={false} onServe={() => undefined} />);
    expect(m.container.querySelector('[data-at-pass]')).toBeNull();
    m.render(<AtPassRow group={group} canServe={false} busy={false} onServe={() => undefined} />);
    expect(m.container.querySelector('[data-served-took]')).toBeNull();
  });
});
