import type { DailySheetItem } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { HubResult } from '../../api/hub-admin';
import { setLanguage } from '../../i18n';
import { en } from '../../i18n/en';
import { handleBack } from '../native/back-key';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { LiveMessage } from '../staff/shell/live';
import type { InventoryApi } from './api';
import { InventoryScreen } from './InventoryScreen';
import { closeResult, fakeCloseHub, fifteenSheets, sheetDetail, sheetItem } from './close/test-fixtures';
import { ALLOW, DAY_ID, dayView, fakeHub, KEEPER, lost, MANAGER, ok, refused, setValue, shellFor, isOrders, NO_ORDERS } from './test-fixtures';

// 08 v1.4.4 §8.3 (08e S-1a), tests #38 – #41: the approved design's behaviour (docs/design/08e/).

let m: Mounted | null = null;
let listeners: ((x: LiveMessage) => void)[] = [];
beforeEach(() => {
  window.localStorage.clear();
  listeners = [];
});
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  window.localStorage.clear();
});

const live = { part: () => null as unknown, subscribe: (f: (x: LiveMessage) => void) => (listeners.push(f), () => (listeners = listeners.filter((x) => x !== f))) };
function shell(perms: Record<string, Resolution> = KEEPER, over: Record<string, unknown> = {}): Shell {
  return { ...shellFor(perms), live, ...over } as unknown as Shell;
}
async function render(api: InventoryApi, s: Shell = shell()) {
  m ??= mount();
  m.render(
    <ShellContext.Provider value={s}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  await flush();
}
const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const field = (name: string) => m!.container.querySelector<HTMLInputElement>(`[name="${name}"]`);
const off = (sel: string) => ($(sel) as HTMLButtonElement).disabled;
const press = (label: string, within = '') => {
  const b = $$(`${within} button`).find((x) => (x.textContent ?? '').trim() === label);
  expect(b, `button "${label}"`).toBeDefined();
  m!.click(b);
};
const pick = (i: number, id: string) => {
  act(() => field(`search.${i}`)!.focus());
  m!.click($(`[data-picker="${i}"] [data-pick="${id}"]`));
};
const picks = (i: number) => $$(`[data-picker="${i}"] [data-pick]`).map((x) => x.dataset['pick']);
const back = () => act(() => void handleBack(document, () => false));
const status = (id: string) => $(`[data-item="${id}"] .inv__counted`)!.textContent;

/** a hub call answered by hand */
function held() {
  let answer: (r: HubResult<unknown>) => void = () => {};
  const p = new Promise<HubResult<unknown>>((r) => (answer = r));
  return { p: p as never, answer: async (r: HubResult<unknown>) => (answer(r), await flush()) };
}

describe('[08e #38] pages, drafts, picker (S1a-3 – S1a-5, S1a-7)', () => {
  it('[08e #38; S1a-5] search by a part of the name or the code; nothing found; an item on another line is not listed; Change; the search row stays last', async () => {
    await render(fakeHub().api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    setValue(field('search.0'), 'EE');
    expect(picks(0)).toEqual(['BEEF']);
    setValue(field('search.0'), 'tp-1');
    expect(picks(0)).toEqual(['TP1']);
    setValue(field('search.0'), 'zzz');
    expect(m!.text()).toContain('No item found');
    setValue(field('search.0'), '');
    pick(0, 'BEEF');
    expect(document.activeElement).toBe(field('qty.0'));
    expect((field('unit.0') as unknown as HTMLSelectElement).value).toBe('kg');
    act(() => field('search.1')!.focus());
    expect(picks(1)).toEqual(['PAYE', 'TP1']);
    press('Change', '[data-picker="0"]');
    expect(document.activeElement).toBe(field('search.0'));
  });

  it('[08e #38; S1a-4] a blank row is not sent; text typed in the search and not picked stops the save', async () => {
    const hub = fakeHub();
    await render(hub.api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '2');
    setValue(field('search.1'), 'pay');
    press('Save');
    await flush();
    expect(hub.sent('receive')).toEqual([]);
    expect(m!.text()).toContain('Pick the item from the list, or clear the search');
    setValue(field('search.1'), '');
    press('Save');
    await flush();
    expect(hub.sent('receive')).toEqual([{ expected_open_day_id: DAY_ID, lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 2, qty_den: 1 }] }]);
  });

  it('[08e #38; S1a-4; §3.3] 20 items at most: no more search row, no Add item, a line says so', async () => {
    const base = dayView().a_items[1]!;
    const a_items = Array.from({ length: 22 }, (_, i) => ({ ...base, stock_item_id: `I${i}`, name: `I${i}` }));
    await render(fakeHub({ day: [ok(dayView({ a_items }))] }).api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    for (let i = 0; i < 20; i += 1) pick(i, `I${i}`);
    expect($$('[data-line]')).toHaveLength(20);
    expect($('.inv-ft__add')).toBeNull();
    expect(m!.text()).toContain('20 items at most in one entry');
  });

  it('[08e #38; S1a-4] Android Back and "‹ Inventory" keep what was typed, one draft per action; Cancel drops it', async () => {
    await render(fakeHub().api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '7');
    back();
    expect($('.inv-form')).toBeNull();
    press('Waste');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    expect(field('qty.0')).toBeNull();
    press('Inventory', '.inv-bar');
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    expect(field('qty.0')!.value).toBe('7');
    press('Cancel');
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    expect(field('qty.0')).toBeNull();
  });

  it('[08e #38; S1a-4] Undo keeps one draft per entry: another entry never opens with this one\'s note', async () => {
    const view = dayView({
      my_entries: [
        { event_id: 'E1', type: 'GoodsReceived', summary: 'Paye 1000 g', reversible: true },
        { event_id: 'E2', type: 'WasteRecorded', summary: 'Beef 500 g', reversible: true },
      ],
    });
    const hub = fakeHub({ day: [ok(view)] });
    await render(hub.api);
    const undo = (n: number) => m!.click($$('.inv__undo')[n]!);
    undo(1);
    setValue(field('undo-note'), 'for E1');
    back();
    expect($('[role="dialog"]')).toBeNull();
    undo(0);
    expect(field('undo-note')!.value).toBe('');
    back();
    undo(1);
    expect(field('undo-note')!.value).toBe('for E1');
    press('Undo', '[role="dialog"]');
    await flush();
    expect(hub.sent('reverse')).toEqual([{ event_id: 'E1', note: 'for E1' }]);
  });

  it('[08e #38; S1a-3; S1a-7] "N of M counted": 0 is counted, a typed number and "not counted" are not; Save counts is off at 0 and shows how many', async () => {
    const v = dayView();
    const zero = { qty_stock_units: 0, is_estimated: false, counted_by_name: 'Bilal', counted_at: 0 };
    v.a_items[0] = { ...v.a_items[0]!, count: zero };
    v.a_items[2] = { ...v.a_items[2]!, count: { ...zero, qty_stock_units: null } };
    await render(fakeHub({ day: [ok(v)] }).api);
    expect($('.inv__progress')!.textContent).toBe('3 of 4 counted');
    expect(status('TP1')).toBe('Not counted');
    expect(off('.inv__save')).toBe(true);
    expect(field('count.BEEF')!.placeholder).toBe('1.2 kg');
    setValue(field('count.TP1'), '5');
    expect(status('TP1')).toBe('typed, not saved');
    expect($('.inv__progress')!.textContent).toBe('3 of 4 counted');
    expect($('.inv__save')!.textContent).toBe('Save counts (1)');
    expect(off('.inv__save')).toBe(false);
  });

  it('[08e #38; S1a-7; S1a-8] a bad number names its item and marks its row; a number changed while its save ran stays typed', async () => {
    const h = held();
    const hub = fakeHub();
    await render({ ...hub.api, count: () => h.p });
    setValue(field('count.PAYE'), '1');
    setValue(field('count.BEEF'), 'abc');
    m!.click($('.inv__save'));
    expect($('.inv__savebar')!.textContent).toContain('Beef: enter a number');
    expect(field('count.BEEF')!.getAttribute('aria-invalid')).toBe('true');
    setValue(field('count.BEEF'), '2');
    m!.click($('.inv__save'));
    setValue(field('count.BEEF'), '3');
    await h.answer(ok({ business_day_id: 'D', counts: [] }));
    expect(field('count.PAYE')!.value).toBe('');
    expect(field('count.BEEF')!.value).toBe('3');
  });

  const bad = () => $$('[aria-invalid="true"]').map((x) => x.getAttribute('name'));
  const line = () => $('.inv-ft')!.textContent;
  it('[08e #38; S1a-8; QA P1-04, P1-06] Receive: a bad number marks its own box and names the item; the line and the mark go when that box changes, not when another does', async () => {
    const hub = fakeHub();
    await render(hub.api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    pick(1, 'TP1');
    for (const [q0, q1, price, box, text] of [
      ['abc', '5', '', 'qty.0', 'Beef: enter a number'],
      ['2', '0', '', 'qty.1', 'TP-1: quantity must be more than 0'],
      ['2', '5', '0', 'price.1', 'TP-1: price must be more than 0'],
      ['2', '5', 'x', 'price.1', 'TP-1: enter a number'],
    ] as const) {
      setValue(field('qty.0'), q0);
      setValue(field('qty.1'), q1);
      setValue(field('price.1'), price);
      press('Save');
      expect(line()).toContain(text);
      expect(bad()).toEqual([box]);
      setValue(field('price.0'), field('price.0')!.value === '7' ? '8' : '7');
      expect(line(), 'another box changed').toContain(text);
      setValue(field(box), '3');
      expect(line()).not.toContain(text);
      expect(bad()).toEqual([]);
    }
    expect(hub.calls.filter((c) => c.m === 'receive')).toEqual([]);
  });

  it('[08e #38; S1a-8; QA P1-35] every refused Save counts brings the marked box into view, the same box again too', async () => {
    await render(fakeHub().api);
    setValue(field('count.BEEF'), 'abc');
    let seen = 0;
    field('count.BEEF')!.scrollIntoView = () => void (seen += 1);
    for (const times of [1, 2]) {
      m!.click($('.inv__save'));
      await flush();
      expect(seen).toBe(times);
    }
    // typing elsewhere moves nothing
    setValue(field('count.PAYE'), '2');
    expect(seen).toBe(2);
  });

  it('[08e #38; S1a-8; QA P1-18] Undo without its reason: the line says what to do and the box is marked, until it is typed', async () => {
    await render(fakeHub().api);
    m!.click($('.inv__undo'));
    m!.click(document.querySelector('.inv-dlg .btn--primary'));
    await flush();
    expect(document.querySelector('.inv-dlg .inv__msg, .inv-dlg .msg.c-danger')!.textContent).toBe('Write why');
    expect(field('undo-note')!.getAttribute('aria-invalid')).toBe('true');
    setValue(field('undo-note'), 'typed wrong');
    expect(document.querySelector('.inv-dlg .msg.c-danger')).toBeNull();
    expect(field('undo-note')!.getAttribute('aria-invalid')).toBeNull();
  });

  it('[08e #38; S1a-4; S1a-8; QA P1-04, P1-06] text in the search not picked marks the search, picking clears the line; missing pieces mark their box', async () => {
    await render(fakeHub().api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    setValue(field('search.0'), 'zzz');
    press('Save');
    expect(line()).toContain('Pick the item from the list');
    expect(bad()).toEqual(['search.0']);
    setValue(field('search.0'), 'pay');
    pick(0, 'PAYE');
    expect(line()).not.toContain('Pick the item from the list');
    setValue(field('qty.0'), '4');
    press('Save');
    expect(line()).toContain('Enter the number of pieces too');
    expect(bad()).toEqual(['pieces.0']);
  });

  it('[08e #38; S1a-8; QA P1-04, P1-06] the same on Transfer in, Waste, the Undo correction and the count', async () => {
    await render(fakeHub().api);
    press('Transfer in');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'TP1');
    setValue(field('qty.0'), '-1');
    press('Save');
    expect(line()).toContain('TP-1: enter a number');
    expect(bad()).toEqual(['qty.0']);
    press('Cancel');
    press('Waste');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '0');
    press('Save');
    expect(line()).toContain('Beef: quantity must be more than 0');
    expect(bad()).toEqual(['qty.0']);
    setValue(field('qty.0'), '1');
    press('Save');
    expect(line(), 'QA P1-07: no reason yet').toContain('Pick a reason');
    expect($$('.inv-chips.is-bad').length).toBe(1);
    press('Spoiled');
    expect(line()).not.toContain('Pick a reason');
    expect($$('.inv-chips.is-bad').length).toBe(0);
    press('Cancel');
    // Undo with the correction
    m!.click($('.inv__undo'));
    press('Undo', '[role="dialog"]');
    expect($('.inv-dlg__f')!.textContent).toContain('Write why');
    setValue(field('undo-note'), 'typed wrong');
    expect($('.inv-dlg__f')!.textContent).not.toContain('Write why');
    // ⚠️ Changed by 08 v1.4.8 E5-18: a receipt's correction is a page, filled with the receipt
    press(en['inventory.undo.correct'], '[role="dialog"]');
    await flush();
    setValue(field('qty.0'), 'abc');
    press('Save');
    expect(line()).toContain('Paye: enter a number');
    expect(bad()).toEqual(['qty.0']);
    press('Cancel');
    // the count: the line goes with the mark
    setValue(field('count.BEEF'), 'abc');
    m!.click($('.inv__save'));
    expect($('.inv__savebar')!.textContent).toContain('Beef: enter a number');
    setValue(field('count.BEEF'), '2');
    expect($('.inv__savebar')!.textContent).not.toContain('Beef: enter a number');
  });

  it('[08e #38; S1a-3] last night\'s day: "Count again" opens that day\'s count at the item; "Back to today" reads the default day again', async () => {
    const LAST = { business_day_id: 'PREV', business_date: '2026-12-08' };
    const closed = dayView({ business_day_id: 'PREV', business_date: '2026-12-08', day_state: 'closed' });
    const hub = fakeHub({ day: [ok(dayView({ closable_day: LAST })), ok(closed), ok(dayView({ closable_day: LAST }))] });
    await render(hub.api, shell(MANAGER));
    press('Close sheet 8 Dec');
    await flush();
    expect($('.inv-bar h1')!.textContent).toBe('Close sheet · 8 Dec');
    press('Count again');
    expect($('.inv__day')!.textContent).toBe('Night count · 8 Dec · closed');
    expect(document.activeElement).toBe(field('count.BEEF'));
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    expect($('.inv-bar')!.textContent).not.toContain('8 Dec'); // S14: a move is booked on the open day
    press('Inventory', '.inv-bar');
    press('Back to today');
    await flush();
    expect(hub.sent('day')).toEqual([null, 'PREV', null, null]); // the third: the form's open day (S1b-9)
    expect($('.inv__day')!.textContent).toBe('Night count · 9 Dec');
  });

  it('[08e #38; S1a-4; Dp-4] an unfinished leftover pair is the only prompt that opens; an unsent one is kept per item', async () => {
    const c = dayView().cooked_items[0]!;
    const view = dayView({ day_state: 'closed', cooked_items: [c, { ...c, stock_item_id: 'SOUP', name: 'Soup' }] });
    const hub = fakeHub({ day: [ok(view)], waste: [lost, ok({ waste_id: 'W', qty_stock_units: 2, unit_cost: null })] });
    await render(hub.api, shell(MANAGER));
    m!.click($('.inv__closeopen'));
    const open = (id: string) => m!.click($(`[data-leftover="${id}"] button`));
    open('SOUP');
    setValue(field('leftover-qty'), '1');
    back();
    open('PAYE-COOKED');
    expect(field('leftover-qty')!.value).toBe('');
    setValue(field('leftover-qty'), '2');
    press('Spoiled');
    press('Save waste and recount');
    await flush();
    back();
    open('SOUP');
    expect($('[role="dialog"] h2')!.textContent).toContain('PAYE-COOKED');
    press('Save waste and recount');
    await flush();
    expect(new Set(hub.ids('waste')).size).toBe(1);
    open('SOUP');
    expect(field('leftover-qty')!.value).toBe('1');
  });
});

describe('[08e #39] sending and the hub away (S1a-8, S1a-9)', () => {
  it('[08e #39; S1a-8; S1a-4] while a send runs: "Saving…", every send button, Cancel, Back and the fields are off', async () => {
    const h = held();
    await render({ ...fakeHub().api, receive: () => h.p });
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '2');
    press('Save');
    expect($('.inv-ft__s')!.textContent).toBe('Saving…');
    expect([off('.inv-ft__s'), off('.inv-ft__c'), off('.inv-bar__back')]).toEqual([true, true, true]);
    expect(field('qty.0')!.matches(':disabled')).toBe(true);
    back();
    expect($('.inv-form')).not.toBeNull();
    await h.answer(ok({ grn_id: 'G', lines: [] }));
    expect($('.inv-form')).toBeNull();
    expect(m!.text()).toContain('Saved');
  });

  it('[08e #39; S1a-4] a success after the person left the screen removes the stored draft, also on a screen opened again meanwhile', async () => {
    for (const reopened of [false, true]) {
      const h = held();
      await render({ ...fakeHub().api, receive: () => h.p });
      press('Receive');
      await flush(); // the open day is read first (08 v1.4.5 S1b-9)
      pick(0, 'BEEF');
      setValue(field('qty.0'), '2');
      press('Save');
      m!.unmount();
      m = null;
      if (reopened) await render(fakeHub().api);
      await h.answer(ok({ grn_id: 'G', lines: [] }));
      if (!reopened) await render(fakeHub().api);
      expect($('.inv-form')).toBeNull();
      press('Receive');
      await flush(); // the open day is read first (08 v1.4.5 S1b-9)
      expect(field('qty.0')).toBeNull();
      press('Cancel');
      m!.unmount();
      m = null;
    }
  });

  it('[08e #39; S1a-9] the hub away: send buttons off with the line, on the page and in a dialog; typing goes on', async () => {
    const api = fakeHub().api;
    for (const away of [{ online: false }, { readsOk: false }]) {
      await render(api, shell(KEEPER, away));
      expect(m!.text()).toContain("Can't reach the hub. Save is off; what you typed stays here.");
      setValue(field('count.BEEF'), '2');
      expect(off('.inv__save')).toBe(true);
      m!.click($('.inv__undo'));
      expect($('[role="dialog"]')!.textContent).toContain("Can't reach the hub.");
      expect(off('[role="dialog"] .btn--primary')).toBe(true);
      press('Cancel', '[role="dialog"]');
    }
  });

  // ⚠️ Changed by 08 v1.4.5 (S1b-6 – S1b-9), the next five: an unanswered send is the card's, not the form's; no kept
  // command_id is found by content and no form says "second entry" any more. The rest of the card: Entry.test.tsx.
  const beefWaste = async (qty = '0.3') => {
    press('Waste');
    await flush();
    pick(0, 'BEEF');
    setValue(field('qty.0'), qty);
    press('Spoiled');
    press('Save');
    await flush();
    await flush();
  };
  const card = () => $('[data-entry]')?.textContent ?? null;

  it('[08e #39; S1a-9; S1b-8] a lost reply that turned the reads off: "Try again" stays on (the same command), the others are off; offline it is off too', async () => {
    const hub = fakeHub({ waste: [lost, ok({ waste_id: 'W', qty_stock_units: 300, unit_cost: null })] });
    await render(hub.api);
    await beefWaste();
    const again = () => ($$('[data-entry] button').find((b) => b.textContent === 'Try again') as HTMLButtonElement).disabled;
    await render(hub.api, shell(KEEPER, { readsOk: false }));
    expect(again()).toBe(false);
    setValue(field('count.BEEF'), '2');
    expect(off('.inv__save')).toBe(true);
    await render(hub.api, shell(KEEPER, { online: false }));
    expect(again()).toBe(true);
    await render(hub.api, shell(KEEPER, { readsOk: false }));
    press('Try again');
    await flush();
    expect(new Set(hub.ids('waste')).size).toBe(1);
    expect(card()).toBeNull();
  });

  it('[08e #39; S1b-8; QA P1-14] after a lost reply the form is gone and its own button opens nothing: no second entry can be typed', async () => {
    await render(fakeHub({ waste: [lost] }).api);
    await beefWaste();
    expect($('.inv-form')).toBeNull();
    expect(card()).not.toContain('Finish the entry above first.');
    press('Waste');
    expect($('.inv-form')).toBeNull();
    expect(card()).toContain('Finish the entry above first.');
  });

  it('[08e #39; S1a-9, S1b-8; QA P1-14] a lost reply → exactly one more day read: the stored entry is listed; that read failing too → no further read', async () => {
    const entry = { ...dayView().my_entries[0]!, event_id: 'E-NEW', summary: 'Beef 300 g', type: 'WasteRecorded' as const };
    const after = dayView({ my_entries: [...dayView().my_entries, entry as never] });
    for (const second of [ok(after), lost]) {
      const hub = fakeHub({ day: [ok(dayView()), ok(dayView()), second], waste: [lost] });
      await render(hub.api);
      await beefWaste();
      expect(hub.sent('day')).toEqual([null, null, DAY_ID]); // the page, the form's open day, the card's
      expect($('.inv__mine')!.textContent!.includes('Beef 300 g')).toBe(second !== lost);
      expect(card()).toContain('Waste · Beef 0.3 kg · Bilal');
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
    const hub = fakeHub({ count: [lost] });
    await render(hub.api);
    setValue(field('count.BEEF'), '2');
    m!.click($('.inv__save'));
    await flush();
    await flush();
    expect(hub.sent('day')).toHaveLength(2);
    expect(field('count.BEEF')!.value).toBe('2');
  });

  it('[08e #39; S1a-4, S1b-6, S1b-12; QA P1-21] the card outlives a page and a restart; a form v1.4.4 sent without an answer says so until it is changed; its old command ids go', async () => {
    await render(fakeHub({ waste: [lost] }).api);
    await beefWaste();
    press('Receive');
    await flush();
    expect(card()).toContain('Not confirmed yet');
    press('Cancel');
    m!.unmount();
    m = null;
    await render(fakeHub().api);
    expect(card()).toContain('Not confirmed yet');
    press('Try again');
    await flush();
    // the upgrade
    m!.unmount();
    m = null;
    const form = { kind: 'waste', stage: 'raw', line: { stock_item_id: 'BEEF', unit: 'kg', qty: '0.3', pieces: '', price: '' }, reason: 'spoiled', note: '' };
    const at = `pos.inventory.draft.B1.${DAY_ID}.S-BILAL`;
    window.localStorage.setItem(at, JSON.stringify({ counts: {}, form: { ...form, sent: JSON.stringify(form) }, undo: null, kept: {} }));
    window.localStorage.setItem(`${at}.pending`, '{"waste:{}":"OLD"}');
    window.localStorage.setItem(`${at}.close.pending`, '{"waste:{}":"KEPT"}');
    const hub = fakeHub();
    await render(hub.api);
    await flush();
    const line = () => $('.inv-ft .inv__msg')?.textContent ?? null;
    expect(line()).toBe('This may already be saved. Look in the entries first.');
    expect(window.localStorage.getItem(`${at}.pending`)).toBeNull();
    expect(window.localStorage.getItem(`${at}.close.pending`)).toBe('{"waste:{}":"KEPT"}');
    setValue(field('qty.0'), '0.4');
    expect(line()).toBeNull();
    press('Save');
    await flush();
    expect(hub.ids('waste')).toHaveLength(1);
    expect(hub.ids('waste')[0]).not.toBe('OLD');
  });

  it('[08e #39; S1b-8; QA P1-29] while an entry waits an Undo cannot be sent, so it never drops a waiting command; settled, the same form is a new command', async () => {
    const hub = fakeHub({ waste: [lost, ok({ waste_id: 'W', qty_stock_units: 300, unit_cost: null })] });
    await render(hub.api);
    await beefWaste();
    m!.click($('.inv__undo'));
    setValue(field('undo-note'), 'twice');
    expect(off('.inv-dlg .btn--primary')).toBe(true);
    expect($('.inv-dlg')!.textContent).toContain('Finish the entry above first.');
    press('Cancel', '.inv-dlg');
    press('Try again');
    await flush();
    await beefWaste();
    const ids = hub.ids('waste');
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('[08e #38; S1a-7, S1a-8; QA P1-31] "Saved" of a count goes with the next change in a count row, and does not come along to Close sheet and back', async () => {
    const view = dayView({ day_state: 'closed' });
    await render(fakeHub({ day: [ok(view)] }).api, shell(MANAGER));
    const save = async () => {
      setValue(field('count.BEEF'), '2');
      m!.click($('.inv__save'));
      await flush();
      expect($('.inv__savebar .inv__msg')?.textContent).toBe('Saved');
    };
    await save();
    setValue(field('count.BEEF'), '3');
    expect($('.inv__savebar .inv__msg')).toBeNull();
    await save();
    m!.click($('.inv__closeopen'));
    await flush();
    press('Inventory', '.inv-bar');
    await flush();
    expect($('.inv__savebar .inv__msg')).toBeNull();
  });

  it('[08e #38; S1a-7; QA P1-20] Estimated changed on a saved count without a number: the row says it is not saved and what to do', async () => {
    const view = dayView();
    const a = view.a_items.map((x) => (x.stock_item_id === 'BEEF' ? { ...x, count: { qty_stock_units: 3100, is_estimated: true, counted_by_name: 'Hamza', counted_at: 0 } } : x));
    await render(fakeHub({ day: [ok(dayView({ a_items: a as never }))] }).api);
    const state = () => $('[data-item="BEEF"] .inv__counted')!.textContent;
    const tick = () => $('[data-item="BEEF"] .inv-tog')!;
    expect(state()).toContain('saved by Hamza');
    m!.click(tick());
    expect(state()).toBe('Type the number again to change this');
    expect(off('.inv__save')).toBe(true);
    m!.click(tick());
    expect(state()).toContain('saved by Hamza');
    // another unit alone is no change of the tick; a number typed and taken away again neither
    setValue(field('count-unit.BEEF'), 'g');
    expect(tick().getAttribute('aria-checked')).toBe('true');
    setValue(field('count.BEEF'), '3');
    setValue(field('count.BEEF'), '');
    expect(tick().getAttribute('aria-checked')).toBe('true');
    expect(state()).toContain('saved by Hamza');
  });

  it('[08e #39; S1a-9] the day is read once more on `reconnect`, never when `readsOk` changes', async () => {
    const hub = fakeHub();
    await render(hub.api, shell(KEEPER, { readsOk: false }));
    await render(hub.api, shell(KEEPER, { readsOk: true }));
    expect(hub.sent('day')).toHaveLength(1);
    act(() => listeners.forEach((f) => f({ kind: 'reconnect' })));
    await flush();
    expect(hub.sent('day')).toHaveLength(2);
  });

  it('[08e #39; S1a-9, S1a-2; QA P1-26] `BusinessDayOpened` while no day is shown → one read and the day appears; with a day shown → no read', async () => {
    const hub = fakeHub({ day: [refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null }), ok(dayView())] });
    await render(hub.api);
    expect(m!.text()).toContain('Start the day first');
    const event = (event_type: string) => act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type, payload: {} } } as never)));
    event('OrderPlaced');
    await flush();
    expect(hub.sent('day')).toHaveLength(1);
    event('BusinessDayOpened');
    await flush();
    expect(hub.sent('day')).toHaveLength(2);
    expect(m!.text()).not.toContain('Start the day first');
    expect($('.inv__count')).not.toBeNull();
    event('BusinessDayOpened');
    await flush();
    expect(hub.sent('day')).toHaveLength(2);
  });

  it('[08e #39; S1a-9, S1a-2; QA P3-03] `BusinessDayClosed` while an open day is shown → one read by its id: "closed" and "Close sheet" come, what is typed stays; a failed read keeps the day', async () => {
    const event = (event_type: string) => act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type, payload: {} } } as never)));
    const hub = fakeHub({ day: [ok(dayView()), lost, ok(dayView({ day_state: 'closed' }))] });
    await render(hub.api, shell(MANAGER));
    setValue(field('count.PAYE'), '7');
    expect($('.inv__closeopen')).toBeNull();
    event('BusinessDayClosed');
    await flush();
    expect(hub.sent('day')).toEqual([null, DAY_ID]);
    expect($('.inv__day')!.textContent, 'the read failed: the shown day stays').toBe('Night count · 9 Dec');
    expect(field('count.PAYE')!.value).toBe('7');
    event('BusinessDayClosed');
    await flush();
    expect(hub.sent('day')).toEqual([null, DAY_ID, DAY_ID]);
    expect($('.inv__day')!.textContent).toBe('Night count · 9 Dec · closed');
    expect($('.inv__closeopen')).not.toBeNull();
    expect(field('count.PAYE')!.value).toBe('7');
    // a closed day is shown now: the event does not read it again
    event('BusinessDayClosed');
    await flush();
    expect(hub.sent('day').filter((x) => x === DAY_ID)).toHaveLength(2);
  });

  it('[08e #39; S1a-9, S14; QA P3-03] a page left open since last night\'s sheet was closed on it: tonight\'s close brings "Close sheet" too', async () => {
    const event = (event_type: string) => act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type, payload: {} } } as never)));
    const last = dayView({ day_state: 'closed', business_day_id: closeResult().business_day_id });
    const sheeted = { ...last, sheet: { event_id: 'EV-SHEET', flag_summary: closeResult().flag_summary, out_of_date: false } };
    const today = (over: object = {}) => dayView({ business_day_id: 'TODAY', business_date: '2026-12-10', closable_day: null, ...over });
    const hub = fakeHub({ day: [ok(last), ok(sheeted), ok(today()), ok(today({ day_state: 'closed' }))] });
    const close = fakeCloseHub({ close: [ok(closeResult())] });
    const api = {
      query: (path: string) => (isOrders(path) ? NO_ORDERS : path.startsWith('/queries/daily-sheet?') ? close.api.sheet('x') : close.api.sheets()),
      command: (_t: string, p: never, o: { commandId: string }) => close.api.close(p, o.commandId),
    };
    await render(hub.api, shell(MANAGER, { api }));
    m!.click($('.inv__closeopen'));
    m!.click($('.inv__closebtn'));
    await flush();
    m!.click($('.inv-bar__back'));
    await flush();
    expect($('.inv__day')!.textContent).toBe('Night count · 10 Dec');
    expect($('.inv__closeopen')).toBeNull();
    event('BusinessDayClosed');
    await flush();
    expect($('.inv__day')!.textContent).toBe('Night count · 10 Dec · closed');
    expect($('.inv__closeopen')!.textContent).toBe('Close sheet 10 Dec');
    expect($('.inv__closecard')!.textContent).not.toContain('Close the business day first');
  });

  it('[08e #39; S1a-9; QA P3-03] a form open when its day closes stays with what is typed in it', async () => {
    const event = (event_type: string) => act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type, payload: {} } } as never)));
    const hub = fakeHub({ day: [ok(dayView()), ok(dayView()), ok(dayView({ day_state: 'closed' }))] });
    await render(hub.api, shell(MANAGER));
    m!.click($('.inv-act.is-main'));
    await flush();
    const before = hub.sent('day').length;
    setValue(field('search.0'), 'pa');
    event('BusinessDayClosed');
    await flush();
    expect(hub.sent('day').slice(before)).toEqual([DAY_ID]);
    expect(field('search.0')!.value).toBe('pa');
  });

  it('[08e #38; S1a-3, S1a-9; QA P1-34] "‹ Inventory" with no day at the hub says "Start the day first", and the next day comes by itself; a failed read keeps the day', async () => {
    const closedDay = dayView({ day_state: 'closed' });
    const none = refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null });
    const hub = fakeHub({ day: [ok(closedDay), lost, none, ok(dayView())] });
    await render(hub.api, shell(MANAGER));
    const goHome = async () => {
      m!.click($('.inv__closeopen'));
      await flush();
      m!.click($('.inv-bar__back'));
      await flush();
    };
    await goHome();
    expect($('.inv__count')).not.toBeNull();
    await goHome();
    expect(hub.sent('day')).toEqual([null, null, null]);
    expect(m!.text()).toContain('Start the day first');
    expect($('.inv__count')).toBeNull();
    act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type: 'BusinessDayOpened', payload: {} } } as never)));
    await flush();
    expect(hub.sent('day')).toEqual([null, null, null, null]);
    expect($('.inv__count')).not.toBeNull();
  });

  it('[08e #38; S1a-7, S14, Dp-7; QA P1-34] a day with a sheet takes no counts: its counts are shown, no box, no Save, no "Enter last night\'s count"', async () => {
    const sheet = { event_id: 'S', flag_summary: { over: 0, under: 0, unreliable: 0, ok: 1 }, out_of_date: false };
    await render(fakeHub({ day: [ok(dayView({ day_state: 'closed', sheet }))] }).api, shell(MANAGER));
    expect($('.inv__sheeted')).not.toBeNull();
    expect($$('.inv-cr').length).toBeGreaterThan(0);
    expect($$('.inv__count input, .inv__save')).toHaveLength(0);
    expect(m!.text()).not.toContain("Enter last night's count");
  });

  it('[08e #38; S1a-7, S1a-8, S14; QA P1-36] the sheet closed on another device while a count is typed: the refusal is said where Save was, the row shows the hub\'s count', async () => {
    const sheet = { event_id: 'S', flag_summary: { over: 0, under: 0, unreliable: 0, ok: 1 }, out_of_date: false };
    const hub = fakeHub({ day: [ok(dayView()), ok(dayView({ day_state: 'closed', sheet }))], count: [refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { reason: 'has_sheet' })] });
    await render(hub.api);
    setValue(field('count.BEEF'), '7');
    m!.click($('.inv__save'));
    await flush();
    expect($('.inv__save')).toBeNull();
    expect($('.inv__savebar')!.textContent).toBe('This day cannot take this entry');
    expect(status('BEEF')).toContain('1.2 kg');
    expect(status('BEEF')).toContain('Bilal');
    expect(status('PAYE')).toBe('Not counted');
  });

  it('[08e #38; S1a-3; QA P1-33] a closed day shown by itself has "Back to today" as soon as a day is open, also when it opened before the page did; no read by itself', async () => {
    const closedDay = dayView({ day_state: 'closed', business_day_id: 'LAST' });
    const back = () => $('.inv-bar__back');
    const hub = fakeHub({ day: [ok(closedDay), ok(dayView())] });
    await render(hub.api);
    expect(back()).toBeNull();
    expect($('.inv__late')).toBeNull();
    const event = (event_type: string) => act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type, payload: {} } } as never)));
    event('BusinessDayOpened');
    await flush();
    expect(hub.sent('day')).toHaveLength(1);
    expect(back()!.textContent).toBe('Back to today');
    // E3-15 (QA P3-04): and the count is an estimate from now on, said before the first number is typed
    expect($('.inv__late')!.textContent).toBe('A new day has started, so this count is taken as an estimate. Next time count before Start day.');
    expect(m!.text()).not.toContain("Enter last night's count");
    m!.click(back());
    await flush();
    expect(hub.sent('day').at(-1)).toBeNull();
    expect(back()).toBeNull();
    m!.unmount();
    m = null;
    // the day was open already (the catch-up says so); closed → no link
    for (const [closed_at, link] of [[null, true], [5, false]] as const) {
      const part = (name: string) => (name === 'stock' ? { business_day: { id: 'NEW', closed_at } } : null);
      await render(fakeHub({ day: [ok(closedDay)] }).api, shell(KEEPER, { live: { ...live, part } as never }));
      expect(back() !== null).toBe(link);
      m!.unmount();
      m = null;
    }
  });
});

describe('[08e #40] the closed sheet (S1a-10, S1a-11)', () => {
  const bad = (id: string, over: Partial<DailySheetItem> = {}) => sheetItem({ stock_item_id: id, flag: 'unreliable', unreliable_reasons: ['coverage'], ...over });
  async function closed(items: DailySheetItem[], sheet: HubResult<unknown> = ok({ ...sheetDetail(), sheet: { ...sheetDetail().sheet, business_day_id: closeResult().business_day_id, coverage_bp: 9_499 } })) {
    const close = fakeCloseHub({ close: [ok({ ...closeResult(), items })], sheet: [sheet] });
    const api = {
      query: (path: string) => (isOrders(path) ? NO_ORDERS : path.startsWith('/queries/daily-sheet?') ? close.api.sheet('x') : close.api.sheets()),
      command: (_t: string, p: never, o: { commandId: string }) => close.api.close(p, o.commandId),
    };
    await render(fakeHub({ day: [ok(dayView({ day_state: 'closed' }))] }).api, shell(MANAGER, { api }));
    m!.click($('.inv__closeopen'));
    m!.click($('.inv__closebtn'));
    await flush();
    return close;
  }
  const words = (id: string) => $(`[data-sheet-item="${id}"] .inv__words`)!.textContent;

  it('[08e #40; S1a-10] the difference in words with its value; the first item is open, another opens on a tap', async () => {
    await closed([
      sheetItem({ variance_qty: 600, variance_value_minor: '96000' }),
      sheetItem({ stock_item_id: 'BEEF', variance_qty: -600, variance_value_minor: '-96000', flag: 'under' }),
      sheetItem({ stock_item_id: 'TP1', variance_qty: 0, variance_value_minor: '0', flag: 'ok' }),
      sheetItem({ stock_item_id: 'X1', variance_qty: null, variance_bp: null, variance_value_minor: null, opening: null }),
      sheetItem({ stock_item_id: 'X2', variance_qty: 2, stock_unit: 'piece', unit_cost_source: null, variance_value_minor: null }),
    ]);
    expect(['PAYE', 'BEEF', 'TP1', 'X1', 'X2'].map(words)).toEqual([
      '0.6 kg more used than the recipes say, Rs 960',
      '0.6 kg less used than the recipes say, Rs 960',
      'Used exactly what the recipes say',
      'No difference yet',
      '2 pieces more used than the recipes say, no cost',
    ]);
    const open = () => $$('.inv-sr__d').map((x) => !x.hidden);
    expect(open()).toEqual([true, false, false, false, false]);
    m!.click($('[data-sheet-item="BEEF"] .inv__name'));
    expect(open()).toEqual([true, true, false, false, false]);
  });

  it('[08e #40; S1a-10; QA P1-16] "Unreliable" is no warning: its chip and tile are neutral, as in the picture', async () => {
    await closed([bad('PAYE'), sheetItem({ stock_item_id: 'BEEF', flag: 'over' })]);
    expect($('[data-sheet-item="PAYE"] .inv__flag')!.className).toBe('st inv__flag c-mute');
    expect($('[data-tile="unreliable"]')!.className).toBe('inv__tile c-mute');
    expect($('[data-sheet-item="BEEF"] .inv__flag')!.className).toBe('st inv__flag c-danger');
  });

  it('[08e #40; S1a-11] a reason every row carries is said once; coverage rounded down from the detail; a row\'s own reason stays', async () => {
    const close = await closed([bad('PAYE'), bad('BEEF', { unreliable_reasons: ['coverage', 'estimated', 'sales_after_count'], sold_after_count_qty: 100 })]);
    expect(close.calls.filter((c) => c.m === 'sheet')).toHaveLength(1);
    expect($$('[data-shared]').map((x) => x.textContent)).toEqual(['Recipes cover 94 % of sales. 95 % is needed. Add missing recipes and missing prices.']);
    expect($('[data-sheet-item="PAYE"] .inv__flag')).toBeNull();
    expect($$('[data-sheet-item="BEEF"] .inv__reason').map((x) => x.textContent)).toEqual(['Count estimated', '0.1 kg was used after the count.' /* 08 v1.4.6 E3-18 */]);
    expect($('.inv-bar__r')!.textContent).toBe('closed by Imran at 9:00 AM');
  });

  it('[08e #40; S1a-11] the detail not read: the text without the number; one row reliable, or one item: nothing is moved', async () => {
    await closed([bad('PAYE'), bad('BEEF')], lost);
    expect($('[data-shared]')!.textContent).toBe('Recipes cover too few of the sales. 95 % is needed. Add missing recipes and missing prices.');
    expect($('.inv-bar__r')!.textContent).toBe('Sheet closed');
    for (const items of [[bad('PAYE'), sheetItem({ stock_item_id: 'BEEF' })], [bad('PAYE')]]) {
      m!.unmount();
      m = null;
      await closed(items);
      expect($('[data-shared]')).toBeNull();
      expect($('[data-sheet-item="PAYE"] .inv__reason')!.textContent).toBe('Some sales could not be costed');
    }
  });
});

describe('[08e #44] owner decisions of QA round 1 (S1a-15)', () => {
  const eggs = { ...dayView().a_items[2]!, stock_item_id: 'EGGS', name: 'Eggs', code: null, stock_unit: 'piece', units: [{ unit_name: 'piece', num: '1', den: '1' }, { unit_name: 'dozen', num: '12', den: '1' }] } as never;
  const withEggs = () => dayView({ a_items: [...dayView().a_items, eggs] });
  const bad = () => $$('[aria-invalid="true"]').map((x) => (x as HTMLInputElement).name);
  const save = async (within = '.inv-form') => (press(within === '.inv-form' ? 'Save' : 'Undo', within), await flush());
  const line = () => $('.inv-ft')?.textContent ?? '';
  const NONE = refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null });

  it('[08e #44; S1a-15 D-1] thousands commas in a quantity, a count and a number of pieces are the plain number; "1,5" is refused', async () => {
    const hub = fakeHub();
    await render(hub.api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'PAYE');
    setValue(field('qty.0'), '1,250.5');
    setValue(field('pieces.0'), '1,000');
    await save();
    setValue(field('count.BEEF'), '1,5');
    m!.click($('.inv__save'));
    expect($('.inv__savebar')!.textContent).toContain('Beef: enter a number');
    setValue(field('count.BEEF'), '1,20,000');
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('receive')).toEqual([{ expected_open_day_id: DAY_ID, lines: [{ stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 12505, qty_den: 10, piece_count: 1000 }] }]);
    expect(hub.sent('count')).toMatchObject([{ entries: [{ stock_item_id: 'BEEF', qty: { qty_num: 120000, qty_den: 1 } }] }]);
  });

  it('[08e #44; S1a-15 D-3] waste for "Other" needs a note: none or only spaces is refused at its box, on Waste and in the Undo correction', async () => {
    const hub = fakeHub();
    await render(hub.api);
    press('Waste');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '1');
    press('Other');
    for (const note of ['', '   ']) {
      setValue(field('note'), note);
      await save();
      expect(line()).toContain('Write why');
      expect(bad()).toEqual(['note']);
    }
    // another reason needs none: the line goes with it
    press('Spoiled');
    expect(line()).not.toContain('Write why');
    press('Other');
    setValue(field('note'), 'fell down');
    expect(bad()).toEqual([]);
    await save();
    expect(hub.sent('waste')).toEqual([{ expected_open_day_id: DAY_ID, stage: 'raw', stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 1, qty_den: 1, reason: 'other', note: 'fell down' }]);
    m!.unmount();
    m = null;
    const undo = fakeHub({ day: [ok(dayView({ my_entries: [{ event_id: 'EV-W', type: 'WasteRecorded', summary: 'Beef 500 g', reversible: true }] }))] });
    await render(undo.api);
    m!.click($('.inv__undo'));
    setValue(field('undo-note'), 'typed wrong');
    press(en['inventory.undo.correct'], '[role="dialog"]');
    pick(0, 'BEEF');
    setValue(field('qty.0'), '1');
    press('Other', '[role="dialog"]');
    await save('[role="dialog"]');
    expect($('.inv-dlg__f')!.textContent).toContain('Write why');
    expect(bad()).toEqual(['note']);
    expect(undo.sent('reverse')).toEqual([]);
    setValue(field('note'), 'fell down');
    await save('[role="dialog"]');
    expect(undo.sent('reverse')).toMatchObject([{ note: 'typed wrong', replacement: { reason: 'other', note: 'fell down' } }]);
  });

  it('[08e #44; S1a-15 D-6] an item kept in pieces takes whole pieces only, by its unit; g and ml items are not touched', async () => {
    const hub = fakeHub({ day: [ok(withEggs())] });
    await render(hub.api);
    press('Receive');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '0.5');
    pick(1, 'EGGS');
    setValue(field('qty.1'), '2.5');
    await save();
    expect(line()).toContain('Eggs: whole pieces only');
    expect(bad()).toEqual(['qty.1']);
    expect(hub.sent('receive')).toEqual([]);
    // 0.5 dozen = 6 pieces, sent as typed; 0.3 dozen = 3.6
    setValue(field('unit.1'), 'dozen');
    setValue(field('qty.1'), '0.3');
    await save();
    expect(line()).toContain('Eggs: whole pieces only');
    setValue(field('qty.1'), '0.5');
    await save();
    expect(hub.sent('receive')).toEqual([
      {
        expected_open_day_id: DAY_ID,
        lines: [
          { stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 5, qty_den: 10 },
          { stock_item_id: 'EGGS', unit_name: 'dozen', qty_num: 5, qty_den: 10 },
        ],
      },
    ]);
    // Transfer in, Waste of a prepared item (only its stock unit), the Undo correction
    press('Transfer in');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'EGGS');
    setValue(field('unit.0'), 'piece');
    setValue(field('qty.0'), '2.5');
    await save();
    expect(line()).toContain('Eggs: whole pieces only');
    press('Cancel');
    press('Waste');
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    press('Prepared', '.inv-form');
    pick(0, 'PAYE-COOKED');
    setValue(field('qty.0'), '2.5');
    press('Spoiled');
    await save();
    expect(line()).toContain('PAYE-COOKED: whole pieces only');
    press('Cancel');
    m!.click($('.inv__undo'));
    setValue(field('undo-note'), 'typed wrong');
    // ⚠️ Changed by 08 v1.4.8 E5-18: a receipt's correction is a page; its search row comes after the receipt's own
    press(en['inventory.undo.correct'], '[role="dialog"]');
    await flush();
    pick(1, 'EGGS');
    setValue(field('unit.1'), 'piece');
    setValue(field('qty.1'), '2.5');
    await save();
    expect(line()).toContain('Eggs: whole pieces only');
    expect([hub.sent('transfer'), hub.sent('waste'), hub.sent('reverse')]).toEqual([[], [], []]);
  });

  it('[08e #44; S1a-15 D-6] the count: one row that is not whole pieces is named among good ones and nothing is sent', async () => {
    const hub = fakeHub({ day: [ok(withEggs())] });
    await render(hub.api);
    setValue(field('count.BEEF'), '1.5');
    for (const [id, name] of [['EGGS', 'Eggs'], ['PAYE-COOKED', 'PAYE-COOKED']] as const) {
      setValue(field(`count.${id}`), '2.5');
      m!.click($('.inv__save'));
      await flush();
      expect($('.inv__savebar')!.textContent).toContain(`${name}: whole pieces only`);
      expect(bad()).toEqual([`count.${id}`]);
      setValue(field(`count.${id}`), '2.0');
    }
    expect(hub.sent('count')).toEqual([]);
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('count')).toHaveLength(1);
  });

  it('[08e #44; S1a-15 D-4] with no day to show the Daily sheets open for the people who may see them; the list stays when a day opens', async () => {
    const close = fakeCloseHub();
    const api = { query: (path: string) => (isOrders(path) ? NO_ORDERS : path.startsWith('/queries/daily-sheet?') ? close.api.sheet('BD-2026-12-08') : close.api.sheets()) };
    await render(fakeHub({ day: [NONE] }).api, shell(KEEPER, { api }));
    expect(m!.text()).toContain('Start the day first');
    expect($('.inv__sheets')).toBeNull();
    for (const perms of [MANAGER, { 'view-reports': ALLOW }]) {
      m!.unmount();
      m = null;
      const hub = fakeHub({ day: [NONE, ok(dayView())] });
      await render(hub.api, shell(perms, { api }));
      expect(m!.text()).toContain('Start the day first');
      // no day: nothing to close
      expect($('.inv__closecard')).toBeNull();
      m!.click($('.inv__showsheets'));
      await flush();
      expect($$('.inv__sheet')).toHaveLength(14);
      expect(m!.text()).not.toContain('Start the day first');
      m!.click($('.inv__sheetbtn'));
      await flush();
      expect($('.inv__detail [data-sheet-item="PAYE"]')).not.toBeNull();
      back();
      act(() => listeners.forEach((f) => f({ kind: 'event', seq: 1, event: { event_type: 'BusinessDayOpened', payload: {} } } as never)));
      await flush();
      expect($$('.inv__sheet')).toHaveLength(14);
      back();
      expect($('.inv__count')).not.toBeNull();
    }
    // the hub away is not "no day": no sheet can be read either
    m!.unmount();
    m = null;
    await render(fakeHub({ day: [lost] }).api, shell(MANAGER, { api }));
    expect($('.inv__sheets')).toBeNull();
  });

  it('[08e #44; S1a-15 D-2] "Large quantity — sure?" names the item, first in its line; in Urdu too', async () => {
    const big = refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'BEEF', qty_stock_units: 5_000_000, max_seen: 40_000 });
    for (const [lang, text] of [['en', 'Beef: 5,000 kg is more than 5 × the largest seen so far (40 kg).'], ['ur', '\u2068Beef\u2069: \u20685,000 kg\u2069 اب تک']] as const) {
      setLanguage(lang);
      await render(fakeHub({ count: [big] }).api);
      setValue(field('count.BEEF'), '5000');
      m!.click($('.inv__save'));
      await flush();
      expect($('[role="dialog"] .msg')!.textContent!.startsWith(text)).toBe(true);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  const noOpening = (id: string) => sheetItem({ stock_item_id: id, flag: 'unreliable', opening: null, unreliable_reasons: ['baseline'] });
  const today = { ...fifteenSheets().sheets[0]!, business_day_id: closeResult().business_day_id, business_date: '2026-12-09' };
  const list = (n: number, at: number) => ok({ sheets: [...fifteenSheets().sheets.slice(0, at), at === 0 ? today : { ...today, business_date: '2026-11-01' }, ...fifteenSheets().sheets.slice(at, n - 1)] });
  const FIRST = 'First sheet: there is no opening count yet. The next sheet shows the difference.';
  const MISSED = 'The last night has no sheet, so there is no opening count. The next sheet shows the difference.';
  const UNKNOWN = 'There is no opening count for this day. The next sheet shows the difference.';

  it('[08e #44; S1a-15 D-7] a shared "no opening": "First sheet" only for the real first one; the list is read once after the close', async () => {
    for (const [sheets, text] of [
      [ok({ sheets: [today] }), FIRST],
      [list(2, 0), MISSED],
      [list(14, 0), MISSED],
      [list(14, 13), UNKNOWN],
      [ok({ sheets: fifteenSheets().sheets.slice(0, 3) }), UNKNOWN],
      [lost, UNKNOWN],
    ] as const) {
      const close = fakeCloseHub({ close: [ok({ ...closeResult(), items: [noOpening('PAYE'), noOpening('BEEF')] })], sheets: [sheets] });
      const api = { query: (path: string) => (isOrders(path) ? NO_ORDERS : close.api.sheets()), command: (_t: string, p: never, o: { commandId: string }) => close.api.close(p, o.commandId) };
      await render(fakeHub({ day: [ok(dayView({ day_state: 'closed' }))] }).api, shell(MANAGER, { api }));
      m!.click($('.inv__closeopen'));
      m!.click($('.inv__closebtn'));
      await flush();
      expect($$('[data-shared]').map((x) => x.textContent)).toEqual([text]);
      expect(close.calls.filter((c) => c.m !== 'close').map((c) => c.m)).toEqual(['sheets']);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('[08e #44; S1a-15 D-7, D-5] a past sheet knows it from the list that is there; a single row says "No opening count yet"; "Used" names transfer in', async () => {
    const days = fifteenSheets().sheets.slice(0, 3);
    const detail = (id: string, items: DailySheetItem[]) => ok({ ...sheetDetail(id), sheet: { ...sheetDetail(id).sheet, items } });
    const both = [noOpening('PAYE'), noOpening('BEEF')];
    const close = fakeCloseHub({ sheets: [ok({ sheets: days })], sheet: [detail(days[1]!.business_day_id, both), detail(days[2]!.business_day_id, both), detail(days[0]!.business_day_id, [noOpening('PAYE'), sheetItem({ stock_item_id: 'BEEF' })])] });
    const api = { query: (path: string) => (isOrders(path) ? NO_ORDERS : path.startsWith('/queries/daily-sheet?') ? close.api.sheet('x') : close.api.sheets()) };
    await render(fakeHub().api, shell(MANAGER, { api }));
    m!.click($('.inv__showsheets'));
    await flush();
    for (const [i, text] of [[1, MISSED], [2, FIRST]] as const) {
      m!.click($$('.inv__sheetbtn')[i]!);
      await flush();
      expect($$('[data-shared]').map((x) => x.textContent)).toEqual([text]);
      back();
    }
    m!.click($$('.inv__sheetbtn')[0]!);
    await flush();
    expect($('[data-shared]')).toBeNull();
    expect($('[data-sheet-item="PAYE"] .inv__reason')!.textContent).toBe('No opening count yet');
    expect($('.inv__sum .inv-info')!.textContent).toContain('= opening + received + transfer in − waste − closing.');
    expect(close.calls.filter((c) => c.m === 'sheets')).toHaveLength(1);
  });
});

// the rest of #41 (no old-kit class) reads the source files: apps/client/test/inventory-kit.test.ts (node env)
describe('[08e #41] stock link, words (S1a-1, S1a-12, S1a-14)', () => {
  it('[08e #41; S1a-12] Live stock only with manage-stock at branch scope, whatever else the person holds; also when the day cannot be read', async () => {
    const shown = async (perms: Record<string, Resolution>, api = fakeHub().api) => {
      m?.unmount();
      m = null;
      await render(api, shell(perms));
      return $('.inv__stock') !== null;
    };
    expect(await shown(KEEPER)).toBe(false);
    expect(await shown({ ...KEEPER, 'manage-stock': ALLOW })).toBe(true);
    expect(await shown({ ...KEEPER, 'manage-stock': ALLOW, 'open-business-day': ALLOW })).toBe(true);
    expect(await shown({ ...KEEPER, 'manage-stock': { grant: 'allowed', scope: 'own' } as unknown as Resolution })).toBe(false);
    expect(await shown({ 'manage-stock': ALLOW }, fakeHub({ day: [lost] }).api)).toBe(true);
  });

  it('[08e #41; S1a-14; S1a-2] the English texts say "Prepared", never "cooked", and name no role; no word blames a person', () => {
    const texts = Object.entries(en).filter(([k]) => k.startsWith('inventory.'));
    expect(texts.length).toBeGreaterThan(150);
    for (const [k, v] of texts) expect(v, k).not.toMatch(/cooked|manager|theft|stolen|steal/i);
  });
});
