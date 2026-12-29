import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { screenOfPath, SCREEN_ROUTE } from '../staff/shell/screens';
import type { InventoryApi } from './api';
import { InventoryScreen } from './InventoryScreen';
import { ALLOW, DAY_ID, dayView, fakeHub, KEEPER, lost, MANAGER, managerDayView, ok, refused, setValue, shellFor } from './test-fixtures';

// 08 v1.4 Part D §8.1, S18, test #34 (with the v1.0.1 patch Dp-4, Dp-6, Dp-12, Dp-21; §6 command_id idempotency): the device Inventory screen.
// A component test over the shared wires (packages/events inventory/wire.ts) with a fake hub; the hub's numbers are
// shown as sent (G-7 / G-10), a packet's cost is "Menu cost" (G-6).

let m: Mounted | null = null;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  window.localStorage.clear();
});

async function render(api: InventoryApi, shell: Shell = shellFor()) {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  await flush();
  return m;
}

const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const row = (id: string) => $(`[data-item="${id}"]`);
const has = (label: string) => m!.buttons().some((b) => (b.textContent ?? '').trim() === label);
/** ⚠️ 08 v1.4.4 S1a-5: an item is picked from the search list */
const pick = (i: number, id: string) => {
  act(() => m!.container.querySelector<HTMLInputElement>(`[name="search.${i}"]`)!.focus());
  m!.click($(`[data-picker="${i}"] [data-pick="${id}"]`));
};
const listed = (i: number) => {
  act(() => m!.container.querySelector<HTMLInputElement>(`[name="search.${i}"]`)!.focus());
  return [...m!.container.querySelectorAll(`[data-picker="${i}"] [data-pick]`)].map((e) => e.getAttribute('data-pick'));
};
/** ⚠️ 08 v1.4.4 S1a-3: a form is a page of its own */
const FORM = '.inv-form';
const field = <T extends Element = HTMLInputElement>(name: string) => m!.container.querySelector<T & Element>(`[name="${name}"]`);

describe('[08d #34] Inventory screen (D§8.1)', () => {
  it('[08d #34] actions per permission: Receive / Transfer in with receive-stock, Waste with record-waste, counts with count-inventory', async () => {
    const hub = fakeHub();
    await render(hub.api, shellFor({ 'receive-stock': ALLOW }));
    expect(has('Receive')).toBe(true);
    expect(has('Transfer in')).toBe(true);
    expect(has('Waste')).toBe(false);
    expect(field('count.PAYE')).toBeNull();
    expect(has('Save counts')).toBe(false);
    m!.unmount();

    await render(fakeHub().api, shellFor({ 'record-waste': ALLOW, 'count-inventory': ALLOW }));
    expect(has('Receive')).toBe(false);
    expect(has('Transfer in')).toBe(false);
    expect(has('Waste')).toBe(true);
    expect(field('count.PAYE')).not.toBeNull();
    expect(has('Save counts')).toBe(true);
  });

  it('[08d #34] the day is read once, then by its id; the header names the day', async () => {
    const hub = fakeHub();
    await render(hub.api);
    expect(hub.sent('day')).toEqual([null]);
    expect($('.inv__day')?.textContent).toBe('Night count · 9 Dec');
  });

  it('[08d #34; S18; G-6] labels: Today\'s cost (mwa), Menu cost (packet), No cost yet; the hub\'s received / pieces / transfer / waste; counted by X at hh:mm; no engine level', async () => {
    await render(fakeHub().api);
    expect(row('PAYE')!.querySelector('.inv__cost')!.textContent).toBe("Today's costRs 1,800 / kg");
    expect(row('TP1')!.querySelector('.inv__cost')!.textContent).toBe('Menu costRs 3,000 / kg');
    expect(row('BEEF')!.querySelector('.inv__cost')!.textContent).toBe("Today's costNo cost yet");
    expect(row('PAYE')!.querySelector('.inv__received')!.textContent).toBe('Received18.5 kg · 92 pcs');
    expect(row('TP1')!.querySelector('.inv__transfer')!.textContent).toBe('Transfer in2.4 kg');
    expect(row('BEEF')!.querySelector('.inv__waste')!.textContent).toBe('Waste500 g');
    expect(row('BEEF')!.querySelector('.inv__counted')!.textContent).toBe('1.2 kg · Estimated · saved by Bilal 9:10 PM');
    expect(row('BEEF')!.querySelector('.inv__after')!.textContent).toBe('After count — recount?');
    expect(row('PAYE')!.querySelector('.inv__counted')!.textContent).toBe('Not counted');
    expect(m!.text()).not.toMatch(/level|in stock/i);
  });

  it('[08d #34; S10] cooked items in their own unit, below the A-items', async () => {
    await render(fakeHub().api);
    const cooked = row('PAYE-COOKED')!;
    expect(cooked.querySelector('.inv__name')!.textContent).toBe('PAYE-COOKED');
    expect(cooked.querySelector('.inv-cr__u')!.textContent).toBe('pcs');
    expect(cooked.querySelector('.inv__counted')!.textContent).toBe('14 pieces · saved by Bilal 9:40 PM');
    const order = [...m!.container.querySelectorAll('[data-item]')].map((e) => e.getAttribute('data-item'));
    expect(order).toEqual(['PAYE', 'BEEF', 'TP1', 'PAYE-COOKED']);
  });

  it('[08d #34; S9; Dp-6; Dp-12] count blank by default with a "0" chip, never 0; help texts; Save sends business_day_id and the entered unit', async () => {
    const hub = fakeHub();
    await render(hub.api);
    expect(m!.text()).toContain('Everything, everywhere: one total per item');
    // 08 v1.4.6 E3-15: how to count, in five lines
    expect([...m!.container.querySelectorAll('.inv__help li')].map((x) => x.textContent)).toEqual([
      'Everything, everywhere: one total per item',
      'Count all in one go, after the last dish has left the kitchen',
      'Nothing left? Type 0, do not leave it empty',
      'Tick Estimated only if you guessed',
      'Food you will throw away: enter it as waste, do not count it',
    ]);
    expect(m!.text()).not.toContain("Enter last night's count"); // an open day: tonight's count
    expect(field('count.PAYE')!.value).toBe('');
    expect(field('count.BEEF')!.value).toBe(''); // a stored count never prefills the field
    m!.click(m!.button('0', row('PAYE')!));
    expect(field('count.PAYE')!.value).toBe('0');
    setValue(field('count.PAYE-COOKED'), '12');
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('count')).toEqual([
      {
        business_day_id: DAY_ID,
        entries: [
          { stock_item_id: 'PAYE', qty: { unit_name: 'kg', qty_num: 0, qty_den: 1 }, is_estimated: false },
          { stock_item_id: 'PAYE-COOKED', qty: { unit_name: 'piece', qty_num: 12, qty_den: 1 }, is_estimated: false },
        ],
      },
    ]);
    // the screen reads the same day again after its own command (§6: no WS message)
    expect(hub.sent('day')).toEqual([null, DAY_ID]);
    expect(field('count.PAYE')!.value).toBe('');
  });

  it('[08d #34; Dp-21] a closed day: "Enter last night\'s count"; Estimated toggle and a unit pick on an A-item', async () => {
    const hub = fakeHub({ day: [ok(dayView({ day_state: 'closed' }))] });
    await render(hub.api);
    expect($('.inv__day')?.textContent).toBe('Night count · 9 Dec · closed');
    expect(m!.text()).toContain("Enter last night's count");
    expect(m!.text()).toContain('Tick Estimated only if you guessed'); // 08 v1.4.6 E3-15
    setValue(field('count.BEEF'), '1.25');
    setValue(field<HTMLSelectElement>('count-unit.BEEF'), 'kg');
    m!.click(row('BEEF')!.querySelector('[role="switch"]'));
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('count')).toEqual([
      { business_day_id: DAY_ID, entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 125, qty_den: 100 }, is_estimated: true }] },
    ]);
  });

  it('[08d #34; Dp-21; Dp-12; G-18 (a)] an open day with closable_day: "Count last night\'s day" loads that day by id; its counts carry that business_day_id', async () => {
    const last = { business_day_id: 'DAY-PREV', business_date: '2026-12-08' };
    const hub = fakeHub({ day: [ok(dayView({ closable_day: last })), ok(dayView({ business_day_id: 'DAY-PREV', business_date: '2026-12-08', day_state: 'closed', closable_day: null }))] });
    await render(hub.api);
    m!.click(m!.button("Count last night's day (8 Dec)"));
    await flush();
    expect(hub.sent('day')).toEqual([null, 'DAY-PREV']);
    expect($('.inv__day')?.textContent).toBe('Night count · 8 Dec · closed');
    expect(m!.text()).toContain("Enter last night's count");
    expect(has("Count last night's day (8 Dec)")).toBe(false);
    setValue(field('count.BEEF'), '900');
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('count')).toEqual([{ business_day_id: 'DAY-PREV', entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 900, qty_den: 1 }, is_estimated: false }] }]);
  });

  it('[08d #34; G-18 (a)] no "Count last night\'s day" without count-inventory, without closable_day, or on a closed day', async () => {
    const last = { business_day_id: 'DAY-PREV', business_date: '2026-12-08' };
    await render(fakeHub({ day: [ok(dayView({ closable_day: last }))] }).api, shellFor({ 'receive-stock': ALLOW }));
    expect(m!.text()).not.toContain("Count last night's day");
    m!.unmount();
    await render(fakeHub().api);
    expect(m!.text()).not.toContain("Count last night's day");
    m!.unmount();
    await render(fakeHub({ day: [ok(dayView({ day_state: 'closed', closable_day: last }))] }).api);
    expect(m!.text()).not.toContain("Count last night's day");
  });

  it('[08d #34; §6] a local draft per (branch, business_day_id, staff) survives a sign-out; another person does not see it', async () => {
    await render(fakeHub().api);
    setValue(field('count.BEEF'), '1200');
    m!.unmount(); // signed out: the screen goes
    await render(fakeHub().api);
    expect(field('count.BEEF')!.value).toBe('1200');
    m!.unmount();
    await render(fakeHub().api, shellFor(KEEPER, 'S-IMRAN'));
    expect(field('count.BEEF')!.value).toBe('');
  });

  it('[08d #34; S4] paye receive asks kg + pieces (weight unit first), pieces required; optional price and supplier; sent as typed', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'PAYE');
    expect(field<HTMLSelectElement>('unit.0')!.value).toBe('kg');
    expect(field('pieces.0')).not.toBeNull();
    setValue(field('qty.0'), '18.5');
    setValue(field('price.0'), '33,300');
    setValue(field('supplier'), 'Haj');
    m!.click($('[data-pick="HAJI"]')); // 14 v0.3 P-19: from the list
    // S4: track_piece_count ⇒ piece_count required on the line: asked here, nothing sent without it
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.sent('receive')).toEqual([]);
    expect($(`${FORM} .inv__msg`)!.textContent).toBe('Enter the number of pieces too');
    setValue(field('pieces.0'), '92');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.sent('receive')).toEqual([
      { expected_open_day_id: DAY_ID, supplier_id: 'HAJI', settle: 'later', lines: [{ stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 185, qty_den: 10, piece_count: 92, price_total_minor: '3330000' }] },
    ]);
    expect($(FORM)).toBeNull();
    // beef has no piece count
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    expect(field('pieces.0')).toBeNull();
  });

  // ⚠️ Changed by 08 v1.4.5 S1b-10: the day closed meanwhile: "It was not saved", the form waits in its day's drafts
  it('[08d #34; S14] 409 BUSINESS_DAY_NOT_OPEN: "It was not saved", the day is closed; the form and its values stay in the drafts of that day', async () => {
    const hub = fakeHub({ receive: [refused(409, 'BUSINESS_DAY_NOT_OPEN')] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect($(FORM)).toBeNull();
    expect($('[data-refused]')!.textContent).toContain('It was not savedReceive · Beef 12 kg · Bilal');
    m!.click(m!.button('Receive'));
    await flush();
    expect(field('qty.0')!.value).toBe('12');
  });

  it('[08d #34; S14] no countable day (404 BUSINESS_DAY_NOT_FOUND) → "Start the day first"; 409 INVENTORY_NOT_CONFIGURED → "Inventory not set up"', async () => {
    await render(fakeHub({ day: [refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null })] }).api);
    expect(m!.text()).toContain('Start the day first');
    m!.unmount();
    await render(fakeHub({ day: [refused(409, 'INVENTORY_NOT_CONFIGURED')] }).api);
    expect(m!.text()).toContain('Inventory not set up');
  });

  it('[08d #34; S19] a large quantity asks "sure?" and sends again with confirm_large on that line', async () => {
    const hub = fakeHub({ receive: [refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'BEEF', qty_stock_units: 18_500_000, max_seen: 20_000 }), ok({ grn_id: 'G2', lines: [] })] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field<HTMLSelectElement>('unit.0'), 'kg');
    setValue(field('qty.0'), '18500');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(m!.text()).toContain('Large quantity — sure?');
    expect(m!.text()).toContain('18,500 kg is more than 5 × the largest seen so far (20 kg).');
    m!.click(m!.button('Yes, save it'));
    await flush();
    expect(hub.sent('receive')).toEqual([
      { expected_open_day_id: DAY_ID, lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 18500, qty_den: 1 }] },
      { expected_open_day_id: DAY_ID, lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 18500, qty_den: 1, confirm_large: true }] },
    ]);
    // a changed payload is a new command: its own command_id
    const [first, second] = hub.ids('receive');
    expect(first).not.toBe(second);
  });

  it('[08d #34; S8] Transfer in lists the packets the branch config names (its inventory item kinds) and sends from_label', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Transfer in'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    expect(listed(0)).toEqual(['TP1']);
    pick(0, 'TP1');
    setValue(field('qty.0'), '2400');
    setValue(field('from'), 'CK');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.sent('transfer')).toEqual([{ expected_open_day_id: DAY_ID, from_label: 'CK', lines: [{ stock_item_id: 'TP1', unit_name: 'g', qty_num: 2400, qty_den: 1 }] }]);
  });

  it('[08d #34; S8] no item kinds in the config yet: every A-item is listed; the hub\'s not_packet reads "Only packets come by transfer"', async () => {
    const hub = fakeHub({ transfer: [refused(422, 'INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'BEEF', reason: 'not_packet' })] });
    await render(hub.api, shellFor(KEEPER, 'S-BILAL', null));
    m!.click(m!.button('Transfer in'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    expect(listed(0)).toEqual(['PAYE', 'BEEF', 'TP1']);
    pick(0, 'BEEF');
    setValue(field('qty.0'), '500');
    setValue(field('from'), 'CK');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect($(`${FORM} .inv__msg`)!.textContent).toBe('Only packets come by transfer');
  });

  it('[08d #34; S11] raw waste: reason chips, note; the cooked hint on cooked waste', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Waste'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '500');
    m!.click(m!.button('Spoiled', $(FORM)!));
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.sent('waste')).toEqual([{ expected_open_day_id: DAY_ID, stage: 'raw', stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 500, qty_den: 1, reason: 'spoiled' }]);
    m!.click(m!.button('Waste'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    m!.click(m!.button('Prepared', $(FORM)!));
    expect(m!.text()).toContain('Prepared: voided plates are counted automatically. Do not enter them here.');
  });

  it('[08d #34; §6.3; Dp-4] a cooked waste here is one RecordWaste on the open day: no business_day_id, no recount (only the Close screen pairs them)', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Waste'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    m!.click(m!.button('Prepared', $(FORM)!));
    pick(0, 'PAYE-COOKED');
    expect(field('recount')).toBeNull();
    setValue(field('qty.0'), '6');
    m!.click(m!.button('Burnt', $(FORM)!));
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.calls.filter((c) => c.m !== 'day' && c.m !== 'receipts').map((c) => ({ m: c.m, arg: c.arg }))).toEqual([
      { m: 'waste', arg: { expected_open_day_id: DAY_ID, stage: 'cooked', stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 6, qty_den: 1, reason: 'burnt' } },
    ]);
  });

  it('[08d #34; S19] Undo on own entries the hub marks reversible (store keeper); a note is required; the replacement form', async () => {
    const hub = fakeHub();
    await render(hub.api);
    const mine = [...m!.container.querySelectorAll('.inv__entry')];
    expect(mine.map((e) => e.querySelector('.inv__summary')!.textContent)).toEqual(['PAYE-COOKED 14 pieces', 'Paye 18.5 kg']); // S1a-3: the newest first
    expect(mine[1]!.querySelector('button')?.textContent).toBe('Undo');
    expect(mine[0]!.querySelector('button')).toBeNull(); // a count is recounted, never undone
    m!.click(mine[1]!.querySelector('button'));
    m!.click(m!.button('Undo', $('[role="dialog"] .acts')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([]); // the note is required (1 … 200)
    setValue(field('undo-note'), 'typed kg for g');
    // ⚠️ Changed by 08 v1.4.8 E5-18: a receipt's correction is a page, filled with the receipt
    m!.click(m!.button('Enter the correct amount'));
    await flush();
    expect([field('qty.0')!.value, field('pieces.0')!.value]).toEqual(['19', '90']);
    setValue(field('qty.0'), '18.5');
    setValue(field('pieces.0'), '92');
    m!.click(m!.button('Save'));
    await flush();
    expect(hub.sent('reverse')).toEqual([
      { event_id: 'EV-GRN', note: 'typed kg for g', replacement: { lines: [{ stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 185, qty_den: 10, piece_count: 92, from_line_no: 1 }], seen_price_event_id: null } },
    ]);
  });

  it('[08d #34; S19; G-15 (a)] the screen lists the entries the hub sends (a manager\'s view: other people\'s too) and offers Undo where the hub marks them reversible', async () => {
    const hub = fakeHub({ day: [ok(managerDayView())] });
    await render(hub.api, shellFor(MANAGER, 'S-IMRAN'));
    expect(m!.container.querySelectorAll('.inv__entry')).toHaveLength(3); // S1a-3: the last three first
    m!.click(m!.button('Show all 4'));
    const entries = [...m!.container.querySelectorAll('.inv__entry')];
    expect(entries.map((e) => [e.querySelector('.inv__summary')!.textContent, e.querySelector('.inv__who')!.textContent, e.querySelector('button')?.textContent ?? null])).toEqual([
      ['TP-1 2.4 kg', 'Imran', 'Undo'],
      ['PAYE-COOKED 14 pieces', 'Bilal', null], // a count is recounted, never undone
      ['Beef 500 g', 'Bilal', 'Undo'],
      ['Paye 18.5 kg', 'Bilal', 'Undo'],
    ]);
    // Undo on Bilal's waste sends that event
    m!.click(entries[2]!.querySelector('button'));
    setValue(field('undo-note'), 'wrong item');
    m!.click(m!.button('Undo', $('[role="dialog"] .acts')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([{ event_id: 'EV-WST', note: 'wrong item' }]);
  });

  it('[08d #34; S19] Undo a waste, "Enter the correct amount" as a cooked waste: no recount field, the replacement is the waste alone', async () => {
    const hub = fakeHub({ day: [ok(managerDayView())] });
    await render(hub.api, shellFor(MANAGER, 'S-IMRAN'));
    m!.click([...m!.container.querySelectorAll('.inv__entry')][2]!.querySelector('button'));
    setValue(field('undo-note'), 'was cooked');
    m!.click(m!.button('Enter the correct amount'));
    m!.click(m!.button('Prepared', $('[role="dialog"]')!));
    pick(0, 'PAYE-COOKED');
    expect(field('recount')).toBeNull();
    setValue(field('qty.0'), '6');
    m!.click(m!.button('Burnt', $('[role="dialog"]')!));
    m!.click(m!.button('Undo', $('[role="dialog"] .acts')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([
      { event_id: 'EV-WST', note: 'was cooked', replacement: { stage: 'cooked', stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 6, qty_den: 1, reason: 'burnt' } },
    ]);
    expect(hub.sent('count')).toEqual([]);
  });

  // ⚠️ Changed by 08 v1.4.5 S1b-6 – S1b-8: the form closes, the card's "Try again" is the retry
  it('[08d #34; §6; §6.1] a lost reply: "Not confirmed yet"; "Try again" (also after a remount) sends the same command_id; the next one is new', async () => {
    const hub = fakeHub({ receive: [lost, lost, ok({ grn_id: 'G1', lines: [] }), ok({ grn_id: 'G2', lines: [] })] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect($(FORM)).toBeNull();
    expect($('[data-entry]')!.textContent).toContain('Not confirmed yet');
    m!.click(m!.button('Try again'));
    await flush();
    m!.unmount(); // the app restarts: the entry is on the device
    await render(hub.api);
    expect($('[data-entry]')!.textContent).toContain('Beef 12 kg');
    m!.click(m!.button('Try again'));
    await flush();
    expect($('[data-entry]')).toBeNull();
    const ids = hub.ids('receive');
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
    // the answer cleared it: the next receipt (same payload, a new submission) is a new command
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.ids('receive')[3]).not.toBe(ids[0]);
  });

  it('[08d #34; §6] signed out: the line asks to sign in again (not the network text)', async () => {
    const hub = fakeHub({ receive: [{ ok: false, error: { kind: 'signed_out' } }] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    // ⚠️ Changed by 08 v1.4.5 S1b-7, S1b-8: the entry waits, the card says it
    expect($('[data-entry] .inv-un__n')!.textContent).toBe('Sign in again, then try again.');
  });

  it('[08d #34; S14; Dp-12] a move saved while the screen shows a closed day lands on the open day: the screen reads the open day', async () => {
    const hub = fakeHub({ day: [ok(dayView({ day_state: 'closed' })), ok(dayView({ business_day_id: 'DAY-2', business_date: '2026-12-10' }))] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    await flush(); // the open day is read first (08 v1.4.5 S1b-9)
    pick(0, 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $(FORM)!));
    await flush();
    expect(hub.sent('day')).toEqual([null, null, null]); // the page, the form's open day (S1b-9), the page after the save
    expect($('.inv__day')?.textContent).toBe('Night count · 10 Dec');
    expect(m!.text()).toContain('Saved on the open day');
    // counts keep naming the day the screen shows (Dp-12)
    setValue(field('count.BEEF'), '5');
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('count')).toEqual([{ business_day_id: 'DAY-2', entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 5, qty_den: 1 }, is_estimated: false }] }]);
  });

  it('[08d #34; S19] a large count asks "sure?" and sends again with confirm_large on that entry', async () => {
    const hub = fakeHub({ count: [refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'BEEF', qty_stock_units: 900_000, max_seen: 20_000 }), ok({ business_day_id: DAY_ID, counts: [] })] });
    await render(hub.api);
    setValue(field('count.BEEF'), '900000');
    m!.click($('.inv__save'));
    await flush();
    expect(m!.text()).toContain('Large quantity — sure?');
    m!.click(m!.button('Yes, save it'));
    await flush();
    expect(hub.sent('count')).toEqual([
      { business_day_id: DAY_ID, entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 900000, qty_den: 1 }, is_estimated: false }] },
      { business_day_id: DAY_ID, entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 900000, qty_den: 1 }, is_estimated: false, confirm_large: true }] },
    ]);
  });

  it('[08d #34; §3.3; S19] counts sent in chunks of 20: "sure?" on the second chunk re-sends only that chunk', async () => {
    const base = dayView().a_items[1]!;
    const items = Array.from({ length: 21 }, (_, i) => ({ ...base, stock_item_id: `I${i}`, name: `I${i}`, count: null, moves_after_count: false }));
    const hub = fakeHub({
      day: [ok(dayView({ a_items: items, cooked_items: [] }))],
      count: [ok({ business_day_id: DAY_ID, counts: [] }), refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'I20', qty_stock_units: 900_000, max_seen: 20_000 }), ok({ business_day_id: DAY_ID, counts: [] })],
    });
    await render(hub.api);
    for (const it of items) setValue(field(`count.${it.stock_item_id}`), it.stock_item_id === 'I20' ? '900000' : '1');
    m!.click($('.inv__save'));
    await flush();
    m!.click(m!.button('Yes, save it'));
    await flush();
    const sent = hub.sent('count') as { entries: { stock_item_id: string; confirm_large?: true }[] }[];
    expect(sent.map((c) => c.entries.map((e) => e.stock_item_id + (e.confirm_large === true ? '!' : '')))).toEqual([items.slice(0, 20).map((x) => x.stock_item_id), ['I20'], ['I20!']]);
  });

  it('[08d #34; S19] no Undo without reverse-inventory-entry (the hub marks nothing reversible)', async () => {
    const view = dayView();
    const hub = fakeHub({ day: [ok({ ...view, my_entries: view.my_entries.map((e) => ({ ...e, reversible: false })) })] });
    await render(hub.api, shellFor({ 'receive-stock': ALLOW } as Record<string, Resolution>));
    expect(has('Undo')).toBe(false);
  });

  it('[08d u1; 05a D-1] screen key inventory: the route /inventory belongs to the inventory tab', () => {
    expect(SCREEN_ROUTE.inventory).toBe('/inventory');
    expect(screenOfPath('/inventory')).toBe('inventory');
  });
});
