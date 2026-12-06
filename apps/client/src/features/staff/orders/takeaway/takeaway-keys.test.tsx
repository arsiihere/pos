import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, type Mounted } from '../../../../../test/dom';
import { forgetTakeawayDrafts } from './current-draft';
import { screenHarness } from './screen-harness';
import { aRow } from './test-fixtures';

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

describe('[02b-TK TK-S02] keyboard speed mode on the takeaway screen', () => {
  it('[frame KeyboardMode] "/" focuses the item search (its placeholder "Type item — e.g. 4 naan"); "/" in the name field stays text', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    expect(search(m).placeholder).toBe('Type item — e.g. 4 naan');
    const e = press(document.body, '/');
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(search(m));
    const name = m.container.querySelector<HTMLInputElement>('.cust input[name="customer_name"]')!;
    name.focus();
    expect(press(name, '/').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(name);
    m.unmount();
  });

  it('[BUG-21; 02b v1.0.30 QK-5] "/" focuses the search with focus on a top-bar tab (outside the screen)', async () => {
    const h = screenHarness({ rows: [aRow({ order_id: 'O48', token: 48 })] });
    const m = h.render();
    await flush();
    const tab = document.createElement('button');
    tab.textContent = 'Takeaway';
    document.body.appendChild(tab);
    tab.focus();
    expect(press(tab, '/').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(search(m));
    search(m).blur();
    // letters typed on a control outside the screen are not taken
    tab.focus();
    expect(press(tab, 'n').defaultPrevented).toBe(false);
    m.unmount();
  });

  it('[BUG-24; 02b v1.0.30 QK-7] "999n" adds at most 99 and the search says "Max 99"', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    type(search(m), '999n');
    await flush();
    expect(m.container.querySelector('.tk-ksearch')?.textContent).toContain('Max 99');
    expect(sugg(m)[0]?.textContent).toContain('99×');
    type(search(m), '4n');
    await flush();
    expect(m.container.querySelector('.tk-ksearch')?.textContent).not.toContain('Max 99');
    m.unmount();
  });

  it('[frame KeyboardMode] "4n": the suggestions "4× Naan" (Enter) with the price × 4 and the hint; Enter adds 4 naan and clears the search', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    search(m).focus();
    type(search(m), '4n');
    const rows = sugg(m);
    expect(rows[0]?.textContent).toContain('4×');
    expect(rows[0]?.textContent).toContain('Naan');
    expect(rows[0]?.textContent).toContain('Rs 160');
    expect(rows[0]?.getAttribute('aria-selected')).toBe('true');
    expect(m.container.querySelector('.tk-sugg .tk-hint')?.textContent).toContain('half karahi');
    press(search(m), 'Enter');
    await flush();
    expect(cartLines(m)).toHaveLength(1);
    expect(cartLines(m)[0]!.textContent).toContain('Naan');
    expect(cartLines(m)[0]!.textContent).toContain('4');
    expect(search(m).value).toBe('');
    expect(sugg(m)).toHaveLength(0);
    m.unmount();
  });

  it('[frame KeyboardMode "hk = half karahi"] initials pick the variant; ↓ moves the choice; Enter adds it without a sheet', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    search(m).focus();
    type(search(m), 'k');
    // "k" starts Karahi in three names: ↓ moves to the second
    expect(sugg(m).length).toBeGreaterThan(1);
    press(search(m), 'ArrowDown');
    expect(sugg(m)[1]!.getAttribute('aria-selected')).toBe('true');
    press(search(m), 'ArrowUp');
    expect(sugg(m)[0]!.getAttribute('aria-selected')).toBe('true');
    type(search(m), 'hk');
    expect(sugg(m)[0]!.textContent).toContain('Chicken Karahi — Half');
    press(search(m), 'Enter');
    await flush();
    expect(m.container.querySelector('[role="dialog"]')).toBeNull();
    expect(cartLines(m)[0]!.textContent).toContain('Half');
    m.unmount();
  });

  // ⚠️ 02b v1.0.41 QA7-6b (lead R7-6, supersedes v1.0.33 QR3-4): no shortcut key fires while a text box has focus —
  // "/" in the phone field (or a quantity box) is a typed character, never the item search
  it('[R7-6; 02b v1.0.41 QA7-6b] "0300/123" in the phone field stays in the field; the search does not open', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    const phone = m.container.querySelector<HTMLInputElement>('.cust input[name="phone"]')!;
    phone.focus();
    let typed = '';
    for (const c of '0300/123') {
      expect(press(phone, c).defaultPrevented).toBe(false);
      typed += c;
      type(phone, typed);
      expect(document.activeElement).toBe(phone);
    }
    expect(phone.value).toBe('0300/123');
    expect(search(m).value).toBe('');
    expect(m.container.querySelector('.tk-sugg')).toBeNull();
    // the quantity box too: "/" stays there
    naan(m);
    m.click(m.container.querySelector('.cart output.step__n'));
    const qty = m.container.querySelector<HTMLInputElement>('.cart input[inputmode="numeric"]')!;
    qty.focus();
    expect(press(qty, '/').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(qty);
    // off any field, "/" still goes to the search (QK-5)
    phone.blur();
    expect(press(document.body, '/').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(search(m));
    m.unmount();
  });

  // ⚠️ 02b v1.0.33 QR3-4 (QA-R3, BUG-24 leftover): "Max 99" shows for any quantity over 99 — "999" before a name too,
  // with no suggestion yet — outside the suggestion list (never scrolled away with it)
  it('[BUG-24; 02b v1.0.33 QR3-4] "999" and "999n" show "Max 99" outside the suggestion list', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    type(search(m), '999');
    await flush();
    const hint = () => m.container.querySelector('.tk-ksearch [data-max-qty]');
    expect(hint()?.textContent).toContain('Max 99');
    type(search(m), '999n');
    await flush();
    expect(hint()?.textContent).toContain('Max 99');
    expect(hint()?.closest('[role="listbox"]')).toBeNull();
    m.unmount();
  });

  // ⚠️ 02b v1.0.33 QR3-5 (owner 2026-11-28 QA-R3, UX): the cart line's quantity box takes typed digits (1–99, within the
  // line's cap); letters are dropped; an emptied box goes back to the line's quantity when left
  it('[QA-R3; 02b v1.0.33 QR3-5] the cart quantity box takes typed digits', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    naan(m);
    await flush();
    const n = () => m.container.querySelector<HTMLElement>('.cart .ln .step .step__n')!;
    expect(n().textContent).toBe('1');
    m.click(n());
    await flush();
    const box = () => m.container.querySelector<HTMLInputElement>('.cart .ln .step input')!;
    expect(box().getAttribute('inputmode')).toBe('numeric');
    expect(document.activeElement).toBe(box());
    type(box(), '12');
    await flush();
    expect(m.container.querySelector('.cart .ln')?.textContent).toContain('480'); // 12 × Rs 40
    type(box(), '12a');
    await flush();
    expect(box().value).toBe('12');
    act(() => box().blur());
    await flush();
    expect(n().textContent).toBe('12');
    m.unmount();
  });

  // ⚠️ 02b v1.0.34 QR4-2 (owner 2026-11-29 QA-R4, BUG-2): 1–99 everywhere; a clamp says "Max 99" by the line for 3 s
  it('[QA-R4 BUG-2; 02b v1.0.34 QR4-2] "999n" twice stays 99; typed "150" → 99; "Max 99" by the line for 3 s; + is off at 99', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const h = screenHarness();
      const m = h.render();
      await flush();
      const n = () => m.container.querySelector<HTMLElement>('.cart .ln .step .step__n')!;
      const lineMax = () => m.container.querySelector('.cart .ln [data-line-max]');
      for (let i = 0; i < 2; i++) {
        type(search(m), '999n');
        await flush();
        press(search(m), 'Enter');
        await flush();
      }
      expect(cartLines(m)).toHaveLength(1);
      expect(n().textContent).toBe('99');
      expect(lineMax()?.textContent).toBe('Max 99');
      expect(m.container.querySelector<HTMLButtonElement>('.cart .ln .step button[aria-label="One more"]')?.disabled ?? m.container.querySelectorAll<HTMLButtonElement>('.cart .ln .step button')[1]!.disabled).toBe(true);
      act(() => void vi.advanceTimersByTime(2_900));
      expect(lineMax()).not.toBeNull();
      act(() => void vi.advanceTimersByTime(100));
      expect(lineMax()).toBeNull();
      // the typed box: three digits, over 99 → 99 and the notice again
      m.click(n());
      await flush();
      const box = () => m.container.querySelector<HTMLInputElement>('.cart .ln .step input')!;
      type(box(), '15');
      await flush();
      type(box(), '150');
      await flush();
      act(() => box().blur());
      await flush();
      expect(n().textContent).toBe('99');
      expect(lineMax()?.textContent).toBe('Max 99');
      m.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('typing on the bare screen goes to the search; typing in the phone field goes to the phone, never to the search', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    const e = press(document.body, '4');
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(search(m));
    expect(search(m).value).toBe('4');
    type(search(m), '');
    const phone = m.container.querySelector<HTMLInputElement>('.cust input[name="phone"]')!;
    phone.focus();
    for (const d of '0300') expect(press(phone, d).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(phone);
    expect(search(m).value).toBe('');
    m.unmount();
  });

  it('Esc leaves the search (cleared); with the token view open, Esc closes it', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    search(m).focus();
    type(search(m), 'naan');
    press(search(m), 'Escape');
    expect(search(m).value).toBe('');
    expect(document.activeElement).not.toBe(search(m));
    m.click(m.container.querySelector('.tk-rt__open'));
    await flush();
    expect(m.container.querySelector('.tk-drawer')).not.toBeNull();
    press(document.body, 'Escape');
    expect(m.container.querySelector('.tk-drawer')).toBeNull();
    m.unmount();
  });

  it('[frame HomeKiosk "Hold F4"] F4 holds the cart: the draft is held, the Takeaway tab gets a fresh cart', async () => {
    const h = screenHarness();
    const m = h.renderHome();
    await flush(6);
    naan(m);
    expect(cartLines(m)).toHaveLength(1);
    expect(m.button('Hold').textContent).toContain('F4');
    press(document.body, 'F4');
    await flush(6);
    expect(cartLines(m)).toHaveLength(0);
    const held = (await h.drafts.list('DV1', 'sana')).filter((d) => d.held);
    expect(held).toHaveLength(1);
    m.unmount();
  });

  it('[frame KeyboardMode "F2 New takeaway"] F2 with an unsent cart asks first (Hold it / Throw away / Stay here); Hold it gives a fresh cart; F2 on an empty cart focuses the search', async () => {
    const h = screenHarness();
    const m = h.renderHome();
    await flush(6);
    press(document.body, 'F2');
    expect(document.activeElement).toBe(search(m));
    (document.activeElement as HTMLElement).blur();
    naan(m);
    press(document.body, 'F2');
    await flush();
    const dlg = document.querySelector('[role="dialog"]');
    expect(dlg?.textContent).toContain('This order isn’t sent');
    m.click(m.button('Hold it'));
    await flush(6);
    expect(cartLines(m)).toHaveLength(0);
    expect((await h.drafts.list('DV1', 'sana')).filter((d) => d.held)).toHaveLength(1);
    // a takeaway opened on its own route: F2 goes to the Takeaway tab (the leave guard asks there)
    m.unmount();
    const h2 = screenHarness();
    const m2 = h2.render();
    await flush();
    press(document.body, 'F2');
    expect(nav.to).toContain('/takeaway');
    m2.unmount();
  });

  it('[frame KeyboardMode] the shortcut hint row on the kiosk (/, 4n Enter, F2 New takeaway, F8 Send & pay, F9 Send · pay later, Esc Back); none on a tablet', async () => {
    const h = screenHarness();
    const m = h.render();
    await flush();
    const hint = m.container.querySelector('.menu > .tk-hint')!;
    expect(hint.textContent).toBe('/ Keys: 4n Enter · F2 New takeaway · F8 Send & pay · F9 Send · pay later · Esc Back');
    expect([...hint.querySelectorAll('.tk-kbd')].map((k) => k.getAttribute('dir'))).toEqual(['ltr', 'ltr', 'ltr', 'ltr', 'ltr', 'ltr', 'ltr']);
    m.unmount();
    const t = screenHarness({ device: 'tablet' }).render();
    await flush();
    expect(t.container.querySelector('.tk-hint')).toBeNull();
    t.unmount();
  });

  it('[02b-TK C3-1] F9 still sends (pay later) with the search in use', async () => {
    const h = screenHarness({ answer: () => ({ status: 'sent', result: { order_id: 'O1', token: 57, groups: [], lines: [] } }) });
    const m = h.render();
    await flush();
    naan(m);
    search(m).focus();
    press(search(m), 'F9');
    await flush(6);
    expect(h.sent.map((s) => s.type)).toContain('SubmitOrder');
    m.unmount();
  });

  for (const key of ['F9', 'F8'] as const) {
    it(`[02b v1.0.35 DO-1, DO-T1] B8: ${key} from the phone field sends the typed phone and name in SubmitOrder`, async () => {
      const h = screenHarness({ answer: () => ({ status: 'sent', result: { order_id: 'O1', token: 57, groups: [], lines: [] } }) });
      const m = h.render();
      await flush();
      naan(m);
      type(m.container.querySelector('.cust input[name="customer_name"]'), 'Ali');
      const phone = m.container.querySelector<HTMLInputElement>('.cust input[name="phone"]')!;
      phone.focus();
      type(phone, '+92 300 1234567');
      press(phone, key);
      await flush(6);
      const submit = h.sent.find((s) => s.type === 'SubmitOrder');
      expect((submit?.payload as { takeaway?: unknown } | undefined)?.takeaway).toMatchObject({ customer_name: 'Ali', phone: '923001234567' });
      m.unmount();
    });
  }

  // ⚠️ 02b v1.0.34 QR4-10 (owner 2026-11-29 QA-R4, cash desk B12): after a keyboard Send the search is cleared and left,
  // so the next "/" focuses it again (was: "/" typed into the search, "/3n/1 tikka…", nothing sent)
  it('[QA-R4 B12; 02b v1.0.34 QR4-10] after F9 the search is empty and blurred; the next "/" focuses it and types nothing', async () => {
    const h = screenHarness({ answer: () => ({ status: 'sent', result: { order_id: 'O1', token: 57, groups: [], lines: [] } }) });
    const m = h.render();
    await flush();
    press(document.body, '/');
    type(search(m), '2n');
    press(search(m), 'Enter');
    expect(cartLines(m)).toHaveLength(1);
    press(search(m), 'F9');
    await flush(6);
    expect(h.sent.map((s) => s.type)).toContain('SubmitOrder');
    expect(search(m).value).toBe('');
    expect(document.activeElement).not.toBe(search(m));
    const e = press(document.activeElement ?? document.body, '/');
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(search(m));
    // "/" with the focus already in an empty search types nothing either
    expect(press(search(m), '/').defaultPrevented).toBe(true);
    m.unmount();
  });
});
