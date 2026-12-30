import type { DailySheetItem, InventoryDayResponse, UncalculatedEntry } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { InventoryApi } from './api';
import { closeResult, fakeCloseHub, sheetDetail, sheetItem } from './close/test-fixtures';
import { leftOutText, openingText, wordsOf } from './close/figures';
import { InventoryScreen } from './InventoryScreen';
import { DAY_ID, dayView, fakeHub, KEEPER, MANAGER, NOW, ok, setValue, shellFor, lastTime, isOrders, NO_ORDERS } from './test-fixtures';

// 08 v1.4.6 §8.5 (08e S-2, S-3, S-9), test #63: any item, on the screens (docs/design/08e/phase-3/).

let m: Mounted | null = null;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  window.localStorage.clear();
});

async function render(api: InventoryApi, perms: Record<string, Resolution> = KEEPER, over: Record<string, unknown> = {}) {
  m?.unmount();
  m = mount();
  m.render(
    <ShellContext.Provider value={{ ...shellFor(perms), ...over } as unknown as Shell}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  await flush();
}
const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const field = (name: string) => m!.container.querySelector<HTMLInputElement>(`[name="${name}"]`);
const press = (label: string) => {
  const b = $$('button').find((x) => (x.textContent ?? '').trim() === label);
  expect(b, `button "${label}"`).toBeDefined();
  m!.click(b);
};
const pick = (i: number, id: string) => {
  act(() => field(`search.${i}`)!.focus());
  m!.click($(`[data-picker="${i}"] [data-pick="${id}"]`));
};

type Other = InventoryDayResponse['other_items'][number];
const other = (over: Partial<Other>): Other => ({
  stock_item_id: 'FLOUR',
  name: 'Flour',
  code: null,
  kind: 'ingredient',
  stock_unit: 'g',
  units: [
    { unit_name: 'g', num: '1', den: '1' },
    { unit_name: 'kg', num: '1000', den: '1' },
  ],
  must_weigh_on_receipt: false,
  track_piece_count: false,
  received: 0,
  received_pieces: 0,
  transfer_in: 0,
  user_waste_raw: 0,
  last_delivery: lastTime(1_500, 10_000, 'kg', '2026-12-20'),
  ...over,
});
const OTHERS = [other({}), other({ stock_item_id: 'NAPKINS', name: 'Paper napkins', stock_unit: 'piece', units: [{ unit_name: 'piece', num: '1', den: '1' }], last_delivery: null }), other({ stock_item_id: 'CUPS', name: 'Cup packet', kind: 'packet', last_delivery: null })];
type Cooked = InventoryDayResponse['cooked_items'][number];
const sauce = (over: Partial<Cooked> = {}): Cooked => ({ stock_item_id: 'SAUCE', name: 'Green sauce', stock_unit: 'g', count_only: 'no_recipe', user_waste: 0, count: null, moves_after_count: false, ...over });
const view = (over: Partial<InventoryDayResponse> = {}) => dayView({ other_items: OTHERS, cooked_items: [...dayView().cooked_items, sauce()], ...over });
const count = { qty_stock_units: 5, is_estimated: false, counted_by_name: 'Bilal', counted_at: NOW };

describe('[08 #63] the count (E3-15)', () => {
  it('[08 #63; E3-15] a count-only item has its tag, why when opened, and is in N of M; a linked one has no tag', async () => {
    for (const [why, text] of [
      ['no_recipe', 'It has no recipe.'],
      ['recipe_incomplete', 'Its recipe is not complete.'],
      ['uses_no_counted_ingredient', 'Nothing in its recipe is counted daily.'],
    ] as const) {
      await render(fakeHub({ day: [ok(view({ cooked_items: [...dayView().cooked_items, sauce({ count_only: why })] }))] }).api);
      expect($$('.inv__only').map((x) => x.textContent)).toEqual(['Counted, no shortage calculation']);
      expect($('[data-item="SAUCE"] .inv__only')).not.toBeNull();
      expect($('.inv__progress')!.textContent).toBe('2 of 5 counted');
      expect($('[data-item="SAUCE"] .inv__figs')!.hidden).toBe(true);
      m!.click($('[data-item="SAUCE"] .inv__name'));
      expect($('[data-item="SAUCE"] .inv__figs')!.hidden).toBe(false);
      expect($('[data-item="SAUCE"] .inv__onlywhy')!.textContent).toBe(text);
    }
    expect($('[data-item="FLOUR"]'), 'never in the count list').toBeNull();
  });

  it('[08 #63; E3-15] it is counted as any item: saved in its unit', async () => {
    const hub = fakeHub({ day: [ok(view())] });
    await render(hub.api);
    setValue(field('count.SAUCE'), '3000');
    m!.click($('.inv__save'));
    await flush();
    expect(hub.sent('count')).toEqual([{ business_day_id: DAY_ID, entries: [{ stock_item_id: 'SAUCE', qty: { unit_name: 'g', qty_num: 3000, qty_den: 1 }, is_estimated: false }] }]);
  });

  it('[08 #63; E3-15] a closed day after which a new one started: the count is an estimate, said in place of "last night\'s count"', async () => {
    await render(fakeHub({ day: [ok(view({ day_state: 'closed', next_day_open: true }))] }).api);
    expect($('.inv__late')!.textContent).toBe('A new day has started, so this count is taken as an estimate. Next time count before Start day.');
    expect(m!.text()).not.toContain("Enter last night's count");
    await render(fakeHub({ day: [ok(view({ day_state: 'closed' }))] }).api);
    expect($('.inv__late')).toBeNull();
    expect(m!.text()).toContain("Enter last night's count");
  });
});

describe('[08 #63] Receive, Transfer in, Waste (E3-16)', () => {
  const list = (i: number) => $$(`[data-picker="${i}"] .inv-pick__l > li`).map((x) => x.textContent);

  it('[08 #63; E3-16] the counted items first, then "Not counted daily"; one search; a picked one shows its last delivery', async () => {
    const hub = fakeHub({ day: [ok(view())] });
    await render(hub.api);
    press('Receive');
    await flush();
    act(() => field('search.0')!.focus());
    expect(list(0)).toEqual(['Paye', 'Beef', 'TP-1', 'Not counted daily', 'FlourLast delivery Rs 150/kg', 'Paper napkins', 'Cup packet']);
    expect($('[data-picker="0"] .inv-pick__l small .inv-price')!.textContent, 'QA P3-02: the price stays in one piece').toBe('Rs 150/kg');
    setValue(field('search.0'), 'pa');
    expect(list(0)).toEqual(['Paye', 'Not counted daily', 'Paper napkins', 'Cup packet']);
    setValue(field('search.0'), 'paye');
    expect(list(0)).toEqual(['Paye']);
    setValue(field('search.0'), 'flo');
    pick(0, 'FLOUR');
    expect($('[data-line="0"] .inv-rr__last')!.textContent).toBe('Last time: Rs 150/kg, 20 Dec');
    expect($('.inv-rr__last .inv-price')!.textContent).toBe('Rs 150/kg');
    expect((field('unit.0') as unknown as HTMLSelectElement).value).toBe('kg');
    setValue(field('qty.0'), '10');
    setValue(field('price.0'), '1,600');
    pick(1, 'NAPKINS');
    expect($('[data-line="1"] .inv-rr__last'), 'no delivery yet: nothing').toBeNull();
    setValue(field('qty.1'), '2.5');
    press('Save');
    await flush();
    expect(m!.text()).toContain('Paper napkins: whole pieces only');
    setValue(field('qty.1'), '200');
    pick(2, 'BEEF');
    expect($('[data-line="2"] .inv-rr__last'), 'a counted item with no delivery yet: nothing').toBeNull();
    setValue(field('qty.2'), '3');
    press('Save');
    await flush();
    expect(hub.sent('receive')).toEqual([
      {
        expected_open_day_id: DAY_ID,
        lines: [
          { stock_item_id: 'FLOUR', unit_name: 'kg', qty_num: 10, qty_den: 1, price_total_minor: '160000' },
          { stock_item_id: 'NAPKINS', unit_name: 'piece', qty_num: 200, qty_den: 1 },
          { stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 3, qty_den: 1 },
        ],
      },
    ]);
  });

  it('[08e; S1a-8, §3.3 (QA P3-01)] a number the hub cannot take is refused at its own box, by the name of its item, and nothing is sent', async () => {
    const hub = fakeHub({ day: [ok(view())] });
    await render(hub.api);
    press('Receive');
    await flush();
    pick(0, 'NAPKINS');
    setValue(field('qty.0')!, '50');
    pick(1, 'FLOUR');
    const refused = async (box: string, text: string, line: string) => {
      const before = field(box)!.value;
      setValue(field(box)!, text);
      press('Save');
      await flush();
      expect(m!.text()).toContain(line);
      expect($$('[aria-invalid="true"]').map((x) => x.getAttribute('name'))).toEqual([box]);
      setValue(field(box)!, before);
    };
    setValue(field('qty.1')!, '10');
    await refused('qty.0', '9999999999', 'Paper napkins: this number is too large');
    await refused('qty.1', '1000000.5', 'Flour: this number is too large'); // kg: more than 10⁹ g
    await refused('qty.1', '99999999999999999999', 'Flour: this number is too large');
    await refused('qty.1', '0.0004', 'Flour: quantity must be more than 0'); // no whole gram
    await refused('price.1', '100000001', 'Flour: this number is too large');
    expect(hub.sent('receive')).toEqual([]);
    press('Cancel');
    setValue(field('count.PAYE')!, '9999999999');
    m!.click($('.inv__save')!);
    await flush();
    expect($('.inv__savebar')!.textContent).toContain('this number is too large');
    expect(hub.sent('count')).toEqual([]);
  });

  it('[08 #63; E3-16] raw waste lists them, prepared waste does not; its entry reads in kg', async () => {
    const hub = fakeHub({ day: [ok(view({ my_entries: [{ event_id: 'E1', type: 'GoodsReceived', summary: 'Flour 10000 g', reversible: true }] }))] });
    await render(hub.api);
    expect($('.inv__summary')!.textContent).toBe('Flour 10 kg');
    press('Waste');
    await flush();
    act(() => field('search.0')!.focus());
    expect(list(0)).toContain('Not counted daily');
    press('Prepared');
    act(() => field('search.0')!.focus());
    expect(list(0)).toEqual(['PAYE-COOKED', 'Green sauce']);
  });

  it('[08 #63; E3-16; S8] Transfer in lists the packets of both groups only', async () => {
    const kinds = { inventory: { items: [...['PAYE', 'BEEF', 'FLOUR', 'NAPKINS'].map((x) => ({ stock_item_id: x, kind: 'ingredient' })), ...['TP1', 'CUPS'].map((x) => ({ stock_item_id: x, kind: 'packet' }))] } };
    await render(fakeHub({ day: [ok(view())] }).api, KEEPER, { config: { snapshot: () => kinds } });
    press('Transfer in');
    await flush();
    act(() => field('search.0')!.focus());
    expect(list(0)).toEqual(['TP-1', 'Not counted daily', 'Cup packet']);
  });

  const refusedCard = async (items: { id: string; name: string; qty: string }[], today: InventoryDayResponse | null, counted = true) => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify({ command_id: 'E', cmd: 'receive', day: { id: DAY_ID, date: '2026-12-09' }, closed: false, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items }));
    const last = view({ day_state: 'closed' });
    const then = counted ? { ...last, a_items: last.a_items.map((a) => ({ ...a, count: a.count ?? count })) } : last;
    const day = (id: string | null) => Promise.resolve(ok(id === null ? (today ?? then) : then));
    await render({ ...fakeHub().api, day });
    return $('.inv-un__a')!.textContent;
  };
  const next = () => view({ business_day_id: '01JDAY0000000000000000000E', business_date: '2026-12-10', closable_day: { business_day_id: DAY_ID, business_date: '2026-12-09' } });
  const FLOUR = { id: 'FLOUR', name: 'Flour', qty: '10 kg' };
  const BEEF = { id: 'BEEF', name: 'Beef', qty: '2 kg' };

  it('[08 #63; E3-16; S1b-10] the advice: only items that are not counted → "Enter it again"; a mixed entry names them beside the advice for the counted ones', async () => {
    expect(await refusedCard([FLOUR], next())).toBe('Enter it again today.');
    expect(await refusedCard([FLOUR], null)).toBe('Enter it again when the new day starts.');
    expect(await refusedCard([BEEF, FLOUR], next())).toBe("Enter it today only if it was not in last night's count. Flour: enter it again today.");
    expect(await refusedCard([{ id: 'PAYE', name: 'Paye', qty: '2 kg' }, FLOUR], next(), false)).toBe('Count last night first. Flour: enter it again today.');
  });

  it('[08 #63; E3-16; S1b-8] the unconfirmed card reads the received total of an item that is not counted', async () => {
    window.localStorage.setItem('pos.inventory.entry.B1', JSON.stringify({ command_id: 'E', cmd: 'receive', payload: { lines: [] }, day: { id: DAY_ID, date: '2026-12-09' }, open: { id: DAY_ID, date: '2026-12-09' }, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [FLOUR], draft: { key: 'k', form: null, counts: {}, before: {} }, tries: 0 }));
    await render(fakeHub({ day: [ok(view({ other_items: [other({ received: 10_000 })] }))] }).api);
    expect($('.inv-un__t')!.textContent).toBe('Flour received on 9 Dec, as the hub has it: 10 kg');
  });
});

describe('[08 #63] the Close sheet page (E3-17)', () => {
  const open = async (v: InventoryDayResponse) => {
    await render(fakeHub({ day: [ok(v)] }).api, MANAGER);
    m!.click($('.inv__closeopen'));
  };
  const closedDay = (cooked: Cooked[]) => view({ day_state: 'closed', a_items: view().a_items.map((a, i) => ({ ...a, moves_after_count: false, count: i === 0 ? null : count })), cooked_items: cooked });

  it('[08 #63; E3-17] two lists: what the sheet needs, and what it can close without; "Count" goes to the item', async () => {
    await open(closedDay([sauce()]));
    expect($('.inv__missingnames')!.textContent).toBe('Not counted yet: Paye.');
    expect($('.inv__notneeded b')!.textContent).toBe('Not counted, the sheet can still close: Green sauce.');
    expect($('.inv__notneeded p')!.textContent).toBe('It has no recipe, so it is in no calculation.');
    expect($('.inv__progress')!.textContent).toBe('2 of 4 counted');
    m!.click($('.inv__notneeded button'));
    await flush();
    expect(document.activeElement?.getAttribute('name')).toBe('count.SAUCE');
  });

  it('[08 #63; E3-17] several: named together; counted: no second list', async () => {
    await open(closedDay([sauce(), sauce({ stock_item_id: 'S2', name: 'Red sauce', count_only: 'recipe_incomplete' })]));
    expect($('.inv__notneeded')!.textContent).toContain('Green sauce, Red sauce.They are in no calculation.');
    await open(closedDay([sauce({ count })]));
    expect($('.inv__notneeded')).toBeNull();
    expect($('.inv__progress')!.textContent).toBe('3 of 4 counted');
  });
});

describe('[08 #63] the closed sheet (E3-18, E3-19)', () => {
  const high = (over: Partial<NonNullable<DailySheetItem['high']>> = {}): NonNullable<DailySheetItem['high']> => ({ opening: 20_000, actual_usage: 28_000, variance_qty: 5_000, variance_bp: 2_173, variance_value_minor: '350000', variance_flag: 'over', ...over });
  /** 15 – 20 kg opening: 0 – 5 kg more used, Rs 0 – 3,500 */
  const range = (over: Partial<DailySheetItem> = {}) =>
    sheetItem({ opening: 15_000, actual_usage: 23_000, variance_qty: 0, variance_bp: 0, variance_value_minor: '0', variance_flag: 'ok', flag: 'unreliable', used_after_count_qty: 0, opening_used_after_qty: 5_000, opening_doubt: ['used_after_count'], high: high(), ...over });
  const bothOver = { variance_qty: 1_000, variance_value_minor: '70000', variance_flag: 'over', opening_doubt: undefined, flag: 'over', high: high({ variance_qty: 6_000, variance_value_minor: '420000' }) } as const;
  const bothUnder = { variance_qty: -6_000, variance_value_minor: '-420000', variance_flag: 'under', opening_doubt: undefined, flag: 'under', high: high({ variance_qty: -1_000, variance_value_minor: '-70000', variance_flag: 'under' }) } as const;

  const WORDS: [string, Partial<DailySheetItem>, string, string][] = [
    ['high above 0', {}, 'Up to 5 kg more used than the recipes say, Rs 3,500', 'ریسیپیوں سے 5 کلو تک زیادہ استعمال ہوا، Rs 3,500'],
    ['high 0 or less', { variance_qty: -5_000, variance_value_minor: '-350000', variance_flag: 'under', high: high({ variance_qty: 0, variance_value_minor: '0', variance_flag: 'ok' }) }, 'Up to 5 kg less used than the recipes say, Rs 3,500', 'ریسیپیوں سے 5 کلو تک کم استعمال ہوا، Rs 3,500'],
    ['both over', bothOver, 'At least 1 kg more used than the recipes say, Rs 700', 'ریسیپیوں سے کم از کم 1 کلو زیادہ استعمال ہوا، Rs 700'],
    ['both under', bothUnder, 'At least 1 kg less used than the recipes say, Rs 700', 'ریسیپیوں سے کم از کم 1 کلو کم استعمال ہوا، Rs 700'],
    ['both over, the last count estimated', { ...bothOver, opening_doubt: ['estimated'] }, 'About 1 kg more used than the recipes say, Rs 700', 'ریسیپیوں سے تقریباً 1 کلو زیادہ استعمال ہوا، Rs 700'],
    ['both 0', { high: high({ variance_qty: 0, variance_value_minor: '0', variance_flag: 'ok' }) }, 'Used exactly what the recipes say', 'بالکل ریسیپیوں کے مطابق استعمال ہوا'],
    ['an open opening', { opening_open: true }, 'About 5 kg more used than the recipes say, Rs 3,500', 'ریسیپیوں سے تقریباً 5 کلو زیادہ استعمال ہوا، Rs 3,500'],
    ['the closing was not complete', { opening_doubt: ['used_after_count', 'incomplete_closing'] }, 'About 5 kg more used than the recipes say, Rs 3,500', 'ریسیپیوں سے تقریباً 5 کلو زیادہ استعمال ہوا، Rs 3,500'],
    ['a doubt, no range', { high: undefined, opening_used_after_qty: undefined, opening_doubt: ['estimated'], variance_qty: -1_200, variance_value_minor: '-108000' }, 'About 1.2 kg less used than the recipes say, Rs 1,080', 'ریسیپیوں سے تقریباً 1.2 کلو کم استعمال ہوا، Rs 1,080'],
    ['no range, no doubt', { high: undefined, opening_used_after_qty: undefined, opening_doubt: undefined, variance_qty: 600, variance_value_minor: '96000', unreliable_reasons: ['estimated'] }, '0.6 kg more used than the recipes say, Rs 960', 'ریسیپیوں سے 0.6 کلو زیادہ استعمال ہوا، Rs 960'],
    ['no cost', { unit_cost_source: null, variance_value_minor: null, high: high({ variance_value_minor: null }) }, 'Up to 5 kg more used than the recipes say, no cost', 'ریسیپیوں سے 5 کلو تک زیادہ استعمال ہوا، لاگت نہیں'],
  ];
  it.each(WORDS)('[08 #63; E3-18] the words: %s', (_name, over, en, ur) => {
    expect(wordsOf(range(over))).toBe(en);
    setLanguage('ur');
    expect(wordsOf(range(over))).toBe(ur);
  });
  it.each(['estimated', 'sales_after_count', 'moves_after_count', 'cooked_partial', 'cooked_excluded', 'usage_partial', 'coverage'] as const)('[08 #63; E3-18] the row\'s own `%s` makes a range "About"; no cost and no opening do not', (r) => {
    expect(wordsOf(range({ unreliable_reasons: [r] }))).toBe('About 5 kg more used than the recipes say, Rs 3,500');
    expect(wordsOf(range({ unreliable_reasons: ['no_cost'] }))).toMatch(/^Up to/);
  });
  it('[08 #63; E3-18] one unit for both ends, two when they differ; an old row as before', () => {
    expect(openingText(range())).toBe('15 – 20 kg');
    expect(openingText(range({ opening: 50 }))).toBe('50 g – 20 kg');
    expect(openingText(range({ opening: 0 }))).toBe('0 – 20 kg');
    expect(openingText(sheetItem())).toBe('2 kg');
  });

  async function closed(items: DailySheetItem[], uncalculated?: UncalculatedEntry[]) {
    const close = fakeCloseHub({ close: [ok({ ...closeResult(), items, ...(uncalculated !== undefined && { uncalculated }) })], sheet: [ok(sheetDetail())] });
    const api = { query: (path: string) => (isOrders(path) ? NO_ORDERS : path.startsWith('/queries/daily-sheet?') ? close.api.sheet('x') : close.api.sheets()), command: (_t: string, p: never, o: { commandId: string }) => close.api.close(p, o.commandId) };
    await render(fakeHub({ day: [ok(dayView({ day_state: 'closed' }))] }).api, MANAGER, { api });
    m!.click($('.inv__closeopen'));
    m!.click($('.inv__closebtn'));
    await flush();
  }
  const cell = (id: string, cls: string) => $(`[data-sheet-item="${id}"] .${cls} b`)!.textContent;
  const why = (id: string) => $$(`[data-sheet-item="${id}"] .inv__reason`).map((x) => x.textContent);
  const row = (id: string, over: Partial<DailySheetItem> = {}) => sheetItem({ stock_item_id: id, flag: 'unreliable', ...over });

  it('[08 #63; E3-18] both ends in the figures, the percent left out; the opening\'s line, with a doubt or without', async () => {
    await closed([range(), range({ stock_item_id: 'BEEF', ...bothOver }), range({ stock_item_id: 'TP1', opening_open: true, high: undefined, opening_used_after_qty: undefined })]);
    expect(cell('PAYE', 'inv__opening')).toBe('15 – 20 kg');
    expect(cell('PAYE', 'inv__actual')).toBe('23 – 28 kg');
    expect(cell('PAYE', 'inv__variance')).toBe('0 – +5 kg');
    expect(cell('PAYE', 'inv__vflag')).toBe('OK – Over');
    expect(cell('PAYE', 'inv__value')).toBe("Rs 0 – 3,500 at today's cost");
    expect(cell('BEEF', 'inv__vflag')).toBe('Over');
    expect(why('PAYE')).toEqual(['5 kg was used after the last count, so the opening is not certain.']);
    expect(why('BEEF')).toEqual(['5 kg was used after the last count, so the opening is not certain.']);
    expect(why('TP1')).toEqual(['Some was used after the last count, so the opening is not certain.']);
  });

  it('[08 #63; E3-18] each new cause on its row: the opening\'s doubts, a changed recipe, a late count, used after the count', async () => {
    await closed([
      row('PAYE', { opening_doubt: ['estimated', 'incomplete_closing'] }),
      row('BEEF', { unreliable_reasons: ['baseline'], baseline_cause: 'link_changed', opening: null }),
      row('TP1', { unreliable_reasons: ['estimated', 'cooked_excluded'], late_count: true }),
      row('X1', { unreliable_reasons: ['sales_after_count'], used_after_count_qty: 1_500, sold_after_count_qty: 1_000 }),
      row('X2', { unreliable_reasons: ['sales_after_count'], used_after_count_qty: 0, used_after_open: true }),
      row('X3', { unreliable_reasons: ['sales_after_count'], used_after_count_qty: 0 }),
    ]);
    expect(why('PAYE')).toEqual(['The last count was an estimate.', "The last sheet's closing was not complete."]);
    expect(why('BEEF')).toEqual(['A recipe, or what is counted daily, changed, so there is no difference today. The next sheet shows it.']);
    expect(why('TP1')).toEqual(['Counted after the new day started.', 'The recipe of a prepared item was removed or changed today, or the item is no longer counted.']);
    expect(why('X1')).toEqual(['1.5 kg was used after the count.']);
    for (const id of ['X2', 'X3']) expect(why(id), id).toEqual(['Some was used after the count.']);
    expect($('[data-shared]')).toBeNull();
  });

  it('[08 #63; E3-18; S1a-11] said once above: a doubt, a late count, a changed recipe of every row; never "used after the last count", nor two different causes', async () => {
    const shared = () => $$('[data-shared]').map((x) => x.textContent);
    await closed([row('PAYE', { opening_doubt: ['estimated'] }), row('BEEF', { opening_doubt: ['estimated', 'used_after_count'], opening_used_after_qty: 200 })]);
    expect(shared()).toEqual(['The last count was an estimate.']);
    expect($('[data-sheet-item="PAYE"] .inv__flag')).toBeNull();
    expect(why('PAYE')).toEqual([]);
    expect(why('BEEF')).toEqual(['0.2 kg was used after the last count, so the opening is not certain.']);
    expect($('[data-sheet-item="BEEF"] .inv__flag')!.textContent).toBe('Unreliable');
    const link = { unreliable_reasons: ['baseline'], baseline_cause: 'link_changed', opening: null } as const;
    await closed([row('PAYE', { ...link, unreliable_reasons: ['baseline'] }), row('BEEF', { ...link, unreliable_reasons: ['baseline'] })]);
    expect(shared()).toEqual(['A recipe, or what is counted daily, changed, so there is no difference today. The next sheet shows it.']);
    await closed([row('PAYE', { ...link, unreliable_reasons: ['baseline'] }), row('BEEF', { unreliable_reasons: ['baseline'], opening: null })]);
    expect(shared()).toEqual([]);
    expect(why('BEEF')).toEqual(['No opening count yet']);
    await closed([row('PAYE', { unreliable_reasons: ['estimated'], late_count: true }), row('BEEF', { unreliable_reasons: ['estimated'], late_count: true })]);
    expect(shared()).toEqual(['Counted after the new day started.']);
  });

  const naan = (over: Partial<UncalculatedEntry> = {}): UncalculatedEntry => ({ kind: 'dish', id: 'N', name: 'Naan', unit: 'piece', qty: 14, reason: 'no_recipe', ...over });
  it('[08 #63; E3-19] each entry\'s text, English and Urdu', () => {
    const text = (over: Partial<UncalculatedEntry>) => {
      const x = leftOutText(naan(over));
      return `${x.what} (${x.why})`;
    };
    const green = { kind: 'prepared', name: 'Green sauce', unit: 'g' } as const;
    expect(text({})).toBe('Naan × 14 (no recipe)');
    expect(text({ qty: 1, reason: 'option_no_recipe' })).toBe('Naan × 1 (an option has no recipe)');
    expect(text({ qty: null, reason: 'recipe_incomplete' })).toBe('Naan (recipe not complete)');
    expect(text({ unit: 'g', qty: 1_500, reason: 'old_recipe' })).toBe('Naan 1.5 kg (old recipe)');
    expect(text({ ...green, qty: 3_000 })).toBe('Green sauce 3 kg (no recipe)');
    expect(text({ ...green, qty: 0 })).toBe('Green sauce (no recipe)');
    expect(text({ ...green, name: 'Kebab mix', qty: null })).toBe('Kebab mix (not counted)');
    setLanguage('ur');
    expect(text({ unit: 'g', qty: 1_500, reason: 'old_recipe' })).toContain('1.5 کلو');
    expect(text({})).toBe('Naan × 14 (ریسیپی نہیں)');
    expect(text({ ...green, name: 'Kebab mix', qty: null })).toBe('Kebab mix (گنا نہیں گیا)');
  });

  it('[08 #63; E3-19] the box above the rows, six then "Show all"; the line on rows that show over, or can', async () => {
    const rows = () => [range(), sheetItem({ stock_item_id: 'BEEF' }), sheetItem({ stock_item_id: 'TP1', flag: 'ok', variance_flag: 'ok' })];
    const lines = () => $$('[data-left-out]').map((x) => x.textContent);
    const MAYBE = 'May be one of the items in "Not in this calculation".';
    await closed(rows(), [naan(), naan({ kind: 'dish_before', qty: 2 }), naan({ kind: 'prepared', name: 'Green sauce', unit: 'g', qty: 3_000 })]);
    expect($('.inv-lo h2')!.textContent).toBe('Not in this calculation');
    expect(lines()).toEqual(['Naan × 14 (no recipe)', 'Green sauce 3 kg (no recipe)', 'Used after the last count: Naan × 2 (no recipe)']);
    expect($('.inv-lo p')!.textContent).toBe('What they used can show as more used on the items below. A prepared item without Count daily cannot be named here.');
    expect($('.inv-lo button')).toBeNull();
    expect(['PAYE', 'BEEF', 'TP1'].map((x) => why(x).includes(MAYBE))).toEqual([true, true, false]);
    await closed(rows(), Array.from({ length: 8 }, (_, i) => naan({ id: `N${i}`, name: `Dish ${i}` })));
    expect(lines()).toHaveLength(6);
    press('Show all 8');
    expect(lines()).toHaveLength(8);
    press('Show fewer');
    expect(lines()).toHaveLength(6);
    await closed(rows());
    expect($('.inv-lo')).toBeNull();
    expect(m!.text()).not.toContain(MAYBE);
  });

  it('[08 #63; E3-19] a past sheet shows its box too', async () => {
    const close = fakeCloseHub({ sheet: [ok({ ...sheetDetail(), sheet: { ...sheetDetail().sheet, uncalculated: [naan()] } })] });
    const api = { query: (path: string) => (isOrders(path) ? NO_ORDERS : path.startsWith('/queries/daily-sheet?') ? close.api.sheet('x') : close.api.sheets()) };
    await render(fakeHub().api, MANAGER, { api });
    m!.click($('.inv__showsheets'));
    await flush();
    m!.click($('.inv__sheetbtn'));
    await flush();
    expect($('[data-left-out]')!.textContent).toBe('Naan × 14 (no recipe)');
  });
});
