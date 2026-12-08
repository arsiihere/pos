import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, type Mounted } from '../../../../../test/dom';
import { forgetTakeawayDrafts } from './current-draft';
import { screenHarness } from './screen-harness';

// 02b-TK A2 item 2 (frame KeyboardMode; MAPPING TK-S02; CHANGES §3 Menu): the keyboard speed mode of the takeaway
// screen — "/" focuses the item search; a number prefix adds that many ("4n" Enter = 4 naan); initials find a
// variant ("hk" = half karahi); F2 new takeaway, F4 Hold, Esc back (closes the drawer, else leaves the search); the
// shortcut hint row on the kiosk; typing while the name or phone field has focus goes to that field, never to the
// search; F8 / F9 keep sending (02b-TK C3-1).

vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: (p: string) => nav.to.push(p) }));

const type = (el: Element | null, value: string) => {
  const input = el as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  act(() => void input.dispatchEvent(new Event('input', { bubbles: true })));
};
const press = (el: Element | Document, key: string): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => void el.dispatchEvent(e));
  return e;
};
const search = (m: Mounted) => m.container.querySelector<HTMLInputElement>('.menu input[type="search"]')!;
const cartLines = (m: Mounted) => [...m.container.querySelectorAll('.cart .ln')];
/** the harness's Naan sits in Sides, not the first category */
const naan = (m: Mounted) => {
  m.click(m.button('Sides', m.container.querySelector('.pills')!));
  m.click(m.container.querySelector('.mi[aria-label="Naan"]'));
};
const sugg = (m: Mounted) => [...m.container.querySelectorAll('.tk-sugg [role="option"]')];

beforeEach(() => {
  forgetTakeawayDrafts();
  window.history.replaceState(null, '', '#/takeaway');
});
afterEach(() => {
  document.body.innerHTML = '';
  nav.to = [];
  window.history.replaceState(null, '', '#');
});

// ⚠️ 05 v1.0.72 QA14-1 (BLOCKER): every quick-quantity path keeps the typed quantity — "4n" on an item that opens a
// sheet (a modifier group) opens it at Qty 4 and Rs 4 × price, and Enter, Enter adds 4 (never 1).
describe('[05 v1.0.72 QA14-1] the typed quantity survives the options sheet', () => {
  it('"4n" on an item with a modifier group: the sheet opens at Qty 4 and Rs 4 × price; Enter, Enter adds 4', async () => {
    const butter = { modifier_group_id: 'G9', name: 'Butter', min_choices: 0, max_choices: 1, sort_order: 1, has_plain_options: true, options: [{ option_id: 'OP9', name: 'Butter', price_minor: 0, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: 1 }] };
    const h = screenHarness({ config: (c) => ({ ...c, modifier_groups: [...c.modifier_groups, butter], items: c.items.map((i) => (i.item_id === 'I5' ? { ...i, modifier_group_ids: ['G9'] } : i)) }) });
    const m = h.render();
    await flush();
    search(m).focus();
    type(search(m), '4n');
    expect(sugg(m)[0]?.textContent).toContain('Rs 160');
    press(search(m), 'Enter');
    await flush();
    const dlg = m.container.querySelector('[role="dialog"]')!;
    expect(dlg).not.toBeNull();
    expect(dlg.querySelector('.tk-step output')?.textContent).toBe('4');
    expect(dlg.querySelector('.tk-sheet__go')?.textContent).toContain('Rs 160');
    press(document.activeElement ?? dlg, 'Enter');
    await flush();
    expect(m.container.querySelector('[role="dialog"]')).toBeNull();
    expect(cartLines(m)).toHaveLength(1);
    expect(cartLines(m)[0]!.querySelector('.step output')?.textContent).toBe('4');
    expect(cartLines(m)[0]!.querySelector('.ln__p')?.textContent).toBe('Rs 160');
    m.unmount();
  });
});
