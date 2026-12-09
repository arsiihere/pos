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
    expect($('.inv__day')?.textContent).toBe('Business day 2026-12-09 · open');
  });

  it('[08d #34; S18; G-6] labels: Today\'s cost (mwa), Menu cost (packet), No cost yet; the hub\'s received / pieces / transfer / waste; counted by X at hh:mm; no engine level', async () => {
    await render(fakeHub().api);
    expect(row('PAYE')!.querySelector('.inv__cost')!.textContent).toBe("Today's costRs 1,800 / kg");
    expect(row('TP1')!.querySelector('.inv__cost')!.textContent).toBe('Menu costRs 3,000 / kg');
    expect(row('BEEF')!.querySelector('.inv__cost')!.textContent).toBe("Today's costNo cost yet");
    expect(row('PAYE')!.querySelector('.inv__received')!.textContent).toBe('Received18,500 g · 92 pcs');
    expect(row('TP1')!.querySelector('.inv__transfer')!.textContent).toBe('Transfer in2,400 g');
    expect(row('BEEF')!.querySelector('.inv__waste')!.textContent).toBe('Waste500 g');
    expect(row('BEEF')!.querySelector('.inv__counted')!.textContent).toBe('1,200 g · Estimated · counted by Bilal at 9:10 PM');
    expect(row('BEEF')!.querySelector('.inv__after')!.textContent).toBe('After count — recount?');
    expect(row('PAYE')!.querySelector('.inv__counted')!.textContent).toBe('Not counted');
    expect(m!.text()).toContain('Raita: uses no A-item');
    expect(m!.text()).not.toMatch(/level|in stock/i);
  });

  it('[08d #34; S10] cooked items in their own unit, below the A-items', async () => {
    await render(fakeHub().api);
    const cooked = row('PAYE-COOKED')!;
    expect(cooked.querySelector('.inv__name')!.textContent).toBe('PAYE-COOKED — pieces');
    expect(cooked.querySelector('.inv__counted')!.textContent).toBe('14 pieces · counted by Bilal at 9:40 PM');
    const order = [...m!.container.querySelectorAll('[data-item]')].map((e) => e.getAttribute('data-item'));
    expect(order).toEqual(['PAYE', 'BEEF', 'TP1', 'PAYE-COOKED']);
  });

  it('[08d #34; S9; Dp-6; Dp-12] count blank by default with a "0" chip, never 0; help texts; Save sends business_day_id and the entered unit', async () => {
    const hub = fakeHub();
    await render(hub.api);
    expect(m!.text()).toContain('Count everything, everywhere — one total');
    expect(m!.text()).toContain('Count only what you keep');
    expect(m!.text()).not.toContain("Enter last night's count"); // an open day: tonight's count
    expect(field('count.PAYE')!.value).toBe('');
    expect(field('count.BEEF')!.value).toBe(''); // a stored count never prefills the field
    m!.click(m!.button('0', row('PAYE')!));
    expect(field('count.PAYE')!.value).toBe('0');
    setValue(field('count.PAYE-COOKED'), '12');
    m!.click(m!.button('Save counts'));
    await flush();
    expect(hub.sent('count')).toEqual([
      {
        business_day_id: DAY_ID,
        entries: [
          { stock_item_id: 'PAYE', qty: { unit_name: 'g', qty_num: 0, qty_den: 1 }, is_estimated: false },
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
    expect($('.inv__day')?.textContent).toBe('Business day 2026-12-09 · closed');
    expect(m!.text()).toContain("Enter last night's count");
    expect(m!.text()).toContain('Counted this morning? Tick Estimated');
    setValue(field('count.BEEF'), '1.25');
    setValue(field<HTMLSelectElement>('count-unit.BEEF'), 'kg');
    m!.click(row('BEEF')!.querySelector('[role="switch"]'));
    m!.click(m!.button('Save counts'));
    await flush();
    expect(hub.sent('count')).toEqual([
      { business_day_id: DAY_ID, entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'kg', qty_num: 125, qty_den: 100 }, is_estimated: true }] },
    ]);
  });

  it('[08d #34; Dp-21; Dp-12; G-18 (a)] an open day with closable_day: "Count last night\'s day" loads that day by id; its counts carry that business_day_id', async () => {
    const last = { business_day_id: 'DAY-PREV', business_date: '2026-12-08' };
    const hub = fakeHub({ day: [ok(dayView({ closable_day: last })), ok(dayView({ business_day_id: 'DAY-PREV', business_date: '2026-12-08', day_state: 'closed', closable_day: null }))] });
    await render(hub.api);
    m!.click(m!.button("Count last night's day (2026-12-08)"));
    await flush();
    expect(hub.sent('day')).toEqual([null, 'DAY-PREV']);
    expect($('.inv__day')?.textContent).toBe('Business day 2026-12-08 · closed');
    expect(m!.text()).toContain("Enter last night's count");
    expect(has("Count last night's day (2026-12-08)")).toBe(false);
    setValue(field('count.BEEF'), '900');
    m!.click(m!.button('Save counts'));
    await flush();
    expect(hub.sent('count')).toEqual([{ business_day_id: 'DAY-PREV', entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'g', qty_num: 900, qty_den: 1 }, is_estimated: false }] }]);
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
    setValue(field<HTMLSelectElement>('item.0'), 'PAYE');
    expect(field<HTMLSelectElement>('unit.0')!.value).toBe('kg');
    expect(field('pieces.0')).not.toBeNull();
    setValue(field('qty.0'), '18.5');
    setValue(field('price.0'), '33,300');
    setValue(field('supplier'), 'Haji');
    // S4: track_piece_count ⇒ piece_count required on the line: asked here, nothing sent without it
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.sent('receive')).toEqual([]);
    expect($('[role="dialog"] .inv__msg')!.textContent).toBe('Enter the number of pieces too');
    setValue(field('pieces.0'), '92');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.sent('receive')).toEqual([
      { supplier_name_freetext: 'Haji', lines: [{ stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 185, qty_den: 10, piece_count: 92, price_total_minor: '3330000' }] },
    ]);
    expect($('[role="dialog"]')).toBeNull();
    // beef has no piece count
    m!.click(m!.button('Receive'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    expect(field('pieces.0')).toBeNull();
  });

  it('[08d #34; S14] "Start the day first" on 409 BUSINESS_DAY_NOT_OPEN; the form and its values stay', async () => {
    const hub = fakeHub({ receive: [refused(409, 'BUSINESS_DAY_NOT_OPEN')] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect($('[role="dialog"] .inv__msg')!.textContent).toBe('Start the day first');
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
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field<HTMLSelectElement>('unit.0'), 'kg');
    setValue(field('qty.0'), '18500');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(m!.text()).toContain('Large quantity — sure?');
    expect(m!.text()).toContain('18,500,000 g is more than 5 × the largest seen so far (20,000 g).');
    m!.click(m!.button('Yes, save it'));
    await flush();
    expect(hub.sent('receive')).toEqual([
      { lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 18500, qty_den: 1 }] },
      { lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 18500, qty_den: 1, confirm_large: true }] },
    ]);
    // a changed payload is a new command: its own command_id
    const [first, second] = hub.ids('receive');
    expect(first).not.toBe(second);
  });

  it('[08d #34; S8] Transfer in lists the packets the branch config names (its inventory item kinds) and sends from_label', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Transfer in'));
    const options = [...field<HTMLSelectElement>('item.0')!.options].map((o) => o.value).filter((v) => v !== '');
    expect(options).toEqual(['TP1']);
    setValue(field<HTMLSelectElement>('item.0'), 'TP1');
    setValue(field('qty.0'), '2400');
    setValue(field('from'), 'CK');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.sent('transfer')).toEqual([{ from_label: 'CK', lines: [{ stock_item_id: 'TP1', unit_name: 'g', qty_num: 2400, qty_den: 1 }] }]);
  });

  it('[08d #34; S8] no item kinds in the config yet: every A-item is listed; the hub\'s not_packet reads "Only packets come by transfer"', async () => {
    const hub = fakeHub({ transfer: [refused(422, 'INVENTORY_ITEM_NOT_TRACKED', { stock_item_id: 'BEEF', reason: 'not_packet' })] });
    await render(hub.api, shellFor(KEEPER, 'S-BILAL', null));
    m!.click(m!.button('Transfer in'));
    const options = [...field<HTMLSelectElement>('item.0')!.options].map((o) => o.value).filter((v) => v !== '');
    expect(options).toEqual(['PAYE', 'BEEF', 'TP1']);
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '500');
    setValue(field('from'), 'CK');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect($('[role="dialog"] .inv__msg')!.textContent).toBe('Only packets come by transfer');
  });

  it('[08d #34; S11] raw waste: reason chips, note; the cooked hint on cooked waste', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Waste'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '500');
    m!.click(m!.button('Spoiled', $('[role="dialog"]')!));
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.sent('waste')).toEqual([{ stage: 'raw', stock_item_id: 'BEEF', unit_name: 'g', qty_num: 500, qty_den: 1, reason: 'spoiled' }]);
    m!.click(m!.button('Waste'));
    m!.click(m!.button('Cooked', $('[role="dialog"]')!));
    expect($('[role="dialog"]')!.textContent).toContain('Voided plates are counted automatically — do not enter them here');
  });

  it('[08d #34; §6.3; Dp-4] a cooked waste here is one RecordWaste on the open day: no business_day_id, no recount (only the Close screen pairs them)', async () => {
    const hub = fakeHub();
    await render(hub.api);
    m!.click(m!.button('Waste'));
    m!.click(m!.button('Cooked', $('[role="dialog"]')!));
    setValue(field<HTMLSelectElement>('item.0'), 'PAYE-COOKED');
    expect(field('recount')).toBeNull();
    setValue(field('qty.0'), '6');
    m!.click(m!.button('Burnt', $('[role="dialog"]')!));
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.calls.filter((c) => c.m !== 'day').map((c) => ({ m: c.m, arg: c.arg }))).toEqual([
      { m: 'waste', arg: { stage: 'cooked', stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 6, qty_den: 1, reason: 'burnt' } },
    ]);
  });

  it('[08d #34; S19] Undo on own entries the hub marks reversible (store keeper); a note is required; the replacement form', async () => {
    const hub = fakeHub();
    await render(hub.api);
    const mine = [...m!.container.querySelectorAll('.inv__entry')];
    expect(mine.map((e) => e.querySelector('.inv__summary')!.textContent)).toEqual(['Paye 18500 g', 'PAYE-COOKED 14 piece']);
    expect(mine[0]!.querySelector('button')?.textContent).toBe('Undo entry');
    expect(mine[1]!.querySelector('button')).toBeNull(); // a count is recounted, never undone
    m!.click(mine[0]!.querySelector('button'));
    m!.click(m!.button('Undo', $('[role="dialog"]')!.querySelector('.pos-dialog__footer')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([]); // the note is required (1 … 200)
    setValue(field('undo-note'), 'typed kg for g');
    m!.click(m!.button('Enter the correct amount'));
    setValue(field<HTMLSelectElement>('item.0'), 'PAYE');
    setValue(field('qty.0'), '18.5');
    setValue(field('pieces.0'), '92');
    m!.click(m!.button('Undo', $('[role="dialog"]')!.querySelector('.pos-dialog__footer')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([
      { event_id: 'EV-GRN', note: 'typed kg for g', replacement: { lines: [{ stock_item_id: 'PAYE', unit_name: 'kg', qty_num: 185, qty_den: 10, piece_count: 92 }] } },
    ]);
  });

  it('[08d #34; S19; G-15 (a)] the screen lists the entries the hub sends (a manager\'s view: other people\'s too) and offers Undo where the hub marks them reversible', async () => {
    const hub = fakeHub({ day: [ok(managerDayView())] });
    await render(hub.api, shellFor(MANAGER, 'S-IMRAN'));
    const entries = [...m!.container.querySelectorAll('.inv__entry')];
    expect(entries.map((e) => [e.querySelector('.inv__summary')!.textContent, e.querySelector('button')?.textContent ?? null])).toEqual([
      ['Bilal: Paye 18500 g', 'Undo entry'],
      ['Bilal: Beef 500 g', 'Undo entry'],
      ['Bilal: PAYE-COOKED 14 piece', null], // a count is recounted, never undone
      ['TP-1 2400 g', 'Undo entry'],
    ]);
    // Undo on Bilal's waste sends that event
    m!.click(entries[1]!.querySelector('button'));
    setValue(field('undo-note'), 'wrong item');
    m!.click(m!.button('Undo', $('[role="dialog"]')!.querySelector('.pos-dialog__footer')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([{ event_id: 'EV-WST', note: 'wrong item' }]);
  });

  it('[08d #34; S19] Undo a waste, "Enter the correct amount" as a cooked waste: no recount field, the replacement is the waste alone', async () => {
    const hub = fakeHub({ day: [ok(managerDayView())] });
    await render(hub.api, shellFor(MANAGER, 'S-IMRAN'));
    m!.click([...m!.container.querySelectorAll('.inv__entry')][1]!.querySelector('button'));
    setValue(field('undo-note'), 'was cooked');
    m!.click(m!.button('Enter the correct amount'));
    m!.click(m!.button('Cooked', $('[role="dialog"]')!));
    setValue(field<HTMLSelectElement>('item.0'), 'PAYE-COOKED');
    expect(field('recount')).toBeNull();
    setValue(field('qty.0'), '6');
    m!.click(m!.button('Burnt', $('[role="dialog"]')!));
    m!.click(m!.button('Undo', $('[role="dialog"]')!.querySelector('.pos-dialog__footer')!));
    await flush();
    expect(hub.sent('reverse')).toEqual([
      { event_id: 'EV-WST', note: 'was cooked', replacement: { stage: 'cooked', stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 6, qty_den: 1, reason: 'burnt' } },
    ]);
    expect(hub.sent('count')).toEqual([]);
  });

  it('[08d #34; §6; §6.1] a lost reply: "may not have gone through"; the retry (also after a remount) sends the same command_id; a new payload gets a new one', async () => {
    const hub = fakeHub({ receive: [lost, lost, ok({ grn_id: 'G1', lines: [] }), ok({ grn_id: 'G2', lines: [] })] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect($('[role="dialog"] .inv__msg')!.textContent).toBe('The save may not have gone through — check the connection and try again (trying again is safe)');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    m!.unmount(); // the app restarts: the form and its pending command_id are on the device
    await render(hub.api);
    expect(field('qty.0')!.value).toBe('12');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect($('[role="dialog"]')).toBeNull();
    const ids = hub.ids('receive');
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
    // the answer cleared it: the next receipt (same payload, a new submission) is a new command
    m!.click(m!.button('Receive'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.ids('receive')[3]).not.toBe(ids[0]);
  });

  it('[08d #34; §6] signed out: the line asks to sign in again (not the network text)', async () => {
    const hub = fakeHub({ receive: [{ ok: false, error: { kind: 'signed_out' } }] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect($('[role="dialog"] .inv__msg')!.textContent).toBe('You were signed out — sign in again, then save');
  });

  it('[08d #34; S14; Dp-12] a move saved while the screen shows a closed day lands on the open day: the screen reads the open day', async () => {
    const hub = fakeHub({ day: [ok(dayView({ day_state: 'closed' })), ok(dayView({ business_day_id: 'DAY-2', business_date: '2026-12-10' }))] });
    await render(hub.api);
    m!.click(m!.button('Receive'));
    setValue(field<HTMLSelectElement>('item.0'), 'BEEF');
    setValue(field('qty.0'), '12');
    m!.click(m!.button('Save', $('[role="dialog"]')!));
    await flush();
    expect(hub.sent('day')).toEqual([null, null]);
    expect($('.inv__day')?.textContent).toBe('Business day 2026-12-10 · open');
    expect(m!.text()).toContain('Saved on the open day');
    // counts keep naming the day the screen shows (Dp-12)
    setValue(field('count.BEEF'), '5');
    m!.click(m!.button('Save counts'));
    await flush();
    expect(hub.sent('count')).toEqual([{ business_day_id: 'DAY-2', entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'g', qty_num: 5, qty_den: 1 }, is_estimated: false }] }]);
  });

  it('[08d #34; S19] a large count asks "sure?" and sends again with confirm_large on that entry', async () => {
    const hub = fakeHub({ count: [refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'BEEF', qty_stock_units: 900_000, max_seen: 20_000 }), ok({ business_day_id: DAY_ID, counts: [] })] });
    await render(hub.api);
    setValue(field('count.BEEF'), '900000');
    m!.click(m!.button('Save counts'));
    await flush();
    expect(m!.text()).toContain('Large quantity — sure?');
    m!.click(m!.button('Yes, save it'));
    await flush();
    expect(hub.sent('count')).toEqual([
      { business_day_id: DAY_ID, entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'g', qty_num: 900000, qty_den: 1 }, is_estimated: false }] },
      { business_day_id: DAY_ID, entries: [{ stock_item_id: 'BEEF', qty: { unit_name: 'g', qty_num: 900000, qty_den: 1 }, is_estimated: false, confirm_large: true }] },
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
    m!.click(m!.button('Save counts'));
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
    expect(has('Undo entry')).toBe(false);
  });

  it('[08d u1; 05a D-1] screen key inventory: the route /inventory belongs to the inventory tab', () => {
    expect(SCREEN_ROUTE.inventory).toBe('/inventory');
    expect(screenOfPath('/inventory')).toBe('inventory');
  });
});
