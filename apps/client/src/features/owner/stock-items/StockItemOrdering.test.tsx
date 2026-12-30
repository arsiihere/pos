import type { StockOrderingWire } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { ur } from '../../../i18n/ur';
import { setLanguage } from '../../../i18n';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { StockItemForm } from './StockItemForm';

// 15 v0.3 O-1 – O-3 (S-7, picture 55; T-1): the item form's count, limits, safety and suppliers.
const [B1, B2] = ['B1', 'B2'];
const ITEM = {
  stock_item_id: 'SI', name: 'Spice', stock_unit: 'g', carries_over: false, archived_at: null, kind: 'ingredient', code: null, cost_category: 'food',
  is_a_item: false, count_weekday: null as number | null, must_weigh_on_receipt: false, track_piece_count: false, menu_cost: null, version: 'v1', branches: [], drawers: [],
};
const RATE = { business_date: '2026-12-24', display_per: { unit: 'kg' as const, minor: '184000', below_one_minor: false } };
const ORDERING: StockOrderingWire = {
  stock_item_id: 'SI', branch_id: B1, stock_unit: 'g', typed_unit: 'g', unit_changed: false, min_qty: 5_000, max_qty: 20_000, safety_bp: null, keep_days: null,
  suppliers: [
    { supplier_id: 'S1', name: 'Azam Store', active: true, pack_qty: 5_000, lead_days: 1, last_rate: RATE },
    { supplier_id: 'S2', name: 'Bilal Store', active: true, pack_qty: null, lead_days: 0, last_rate: null },
  ],
  not_listed: [
    { supplier_id: 'S3', name: 'Cheema Store', brought: true, last_rate: RATE },
    { supplier_id: 'S4', name: 'Dar Store', brought: false, last_rate: null },
  ],
  version: 'o1',
};
const NOTHING: StockOrderingWire = { ...ORDERING, branch_id: B2, typed_unit: null, min_qty: null, max_qty: null, suppliers: [], not_listed: [], version: 'o2' };

let m: Mounted;
let put: (call: Call) => Response;
let patch: (() => Response) | null = null;
beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  window.location.hash = '#/stock-items/SI';
  m = mount();
  put = () => ok({ ordering: { ...ORDERING, version: 'o9' } });
});
afterEach(() => {
  patch = null;
  m.unmount();
  sessionStorage.clear();
});

async function open(o: { item?: object; first?: Partial<StockOrderingWire>; branches?: string[]; canEdit?: boolean; id?: string; limit?: 'days' | 'max'; at?: string } = {}) {
  const item = { ...ITEM, ...o.item };
  const { api, calls } = fakeApi((call) => {
    if (call.method === 'PUT') return put(call);
    if (call.method === 'PATCH' && patch !== null) return patch();
    if (call.method === 'PATCH' || call.method === 'POST') return ok({ stock_item: item });
    if (call.url.endsWith(`/branches/${B2}/ordering`)) return ok({ ordering: NOTHING });
    if (call.url.endsWith('/ordering')) return ok({ ordering: { ...ORDERING, ...o.first } });
    if (call.url.endsWith('/stations')) return ok({ stations: [] });
    return ok({ can_edit_tenant: o.canEdit ?? true, stock_items: call.url.includes('archived') ? [] : [item] });
  });
  await m.render(
    <GuardProvider>
      <BranchNames.Provider value={new Map([[B1, 'North'], [B2, 'South']])}>
        <StockItemForm api={api} stockItemId={o.id ?? 'SI'} branchIds={o.branches ?? [B1]} initialKind="ingredient" {...(o.limit === undefined ? {} : { limit: o.limit, limitBranch: o.at ?? null })} />
      </BranchNames.Provider>
    </GuardProvider>,
  );
  return calls;
}
const $ = <E extends HTMLElement = HTMLElement>(q: string) => m.container.querySelector<E>(q)!;
const input = (name: string) => $<HTMLInputElement>(`input[name="${name}"]`);
const select = (name: string) => $<HTMLSelectElement>(`select[name="${name}"]`);
const save = () => click(button(m.container, 'Save'));
const sent = (calls: Call[], method: string) => calls.filter((c) => c.method === method).map((c) => c.body);
/** without the marks that keep a name's own direction */
const text = (q: string) => $(q).textContent!.replace(/[\u2060\u2068\u2069]/g, '').replace(/\u00a0/g, ' ');
const names = () => [...m.container.querySelectorAll('.po-row strong')].map((x) => x.textContent);

describe('[15 v0.3 O-2] how often it is counted', () => {
  it('once a week asks for the day, Monday first; not both; "Not" clears it; an unchanged item sends nothing', async () => {
    let calls = await open();
    expect($('.po-choice [aria-pressed="true"]').textContent).toBe('Not');
    expect(select('count_weekday')).toBeNull();
    await click(button($('[data-count]'), 'Once a week'));
    expect(select('count_weekday').value).toBe('1');
    expect([...select('count_weekday').options].map((x) => x.textContent)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    setValue(select('count_weekday'), '4');
    await save();
    expect(sent(calls, 'PATCH')).toEqual([{ expected_version: 'v1', count_weekday: 4 }]);
    expect(sent(calls, 'PUT')).toEqual([]);

    m.unmount();
    m = mount();
    calls = await open({ item: { count_weekday: 4 } });
    await click(button($('[data-count]'), 'Every day'));
    await save();
    expect(sent(calls, 'PATCH')).toEqual([{ expected_version: 'v1', is_a_item: true, count_weekday: null }]);
  });

  it('a new item sends its day; its limits come after it is made', async () => {
    const calls = await open({ id: 'new' });
    expect(text('[data-later]')).toBe('Create the item first. Then set its limits and suppliers.');
    setValue(input('name'), 'Spice');
    await click(button($('[data-count]'), 'Once a week'));
    await click(button(m.container, 'Create stock item'));
    expect(sent(calls, 'POST')).toEqual([expect.objectContaining({ kind: 'ingredient', is_a_item: false, count_weekday: 1 })]);
  });

  it('an item made in the kitchen has no weekly count and no limits, and its day is cleared when it becomes one', async () => {
    const calls = await open({ item: { count_weekday: 2 } });
    setValue(select('kind'), 'prepared');
    expect($('.po-cols')).toBeNull();
    await save();
    expect(sent(calls, 'PATCH')).toEqual([{ expected_version: 'v1', kind: 'prepared', count_weekday: null }]);
  });
});

describe('[15 v0.3 O-3] limits and safety', () => {
  it('the stored numbers in kg with their sentence; what changed is sent in the stock unit, the whole row, with its version', async () => {
    const calls = await open();
    expect([input('min_qty').value, input('max_qty').value, input('safety_bp').value]).toEqual(['5', '20', '10']);
    expect(text('[data-limits-say]')).toBe('When it falls to 5 kg, we order up to 20 kg.');
    setValue(input('min_qty'), '7.5');
    setValue(input('safety_bp'), '12.5');
    await save();
    expect(sent(calls, 'PUT')).toEqual([
      { expected_version: 'o1', stock_unit: 'g', min_qty: 7_500, max_qty: 20_000, safety_bp: 1_250, keep_days: null, suppliers: [{ supplier_id: 'S1', pack_qty: 5_000, lead_days: 1 }, { supplier_id: 'S2', pack_qty: null, lead_days: 0 }] },
    ]);
    expect(sent(calls, 'PATCH')).toEqual([]);
    expect(window.location.hash).toBe('#/stock-items');
  });

  it('refused here: one limit alone, a top not above the bottom, a safety above 50 %; nothing is sent', async () => {
    const calls = await open();
    for (const [name, value, says] of [
      ['max_qty', '', 'Fill in both, or neither.'], ['max_qty', '5', 'This must be more than “At least”.'], ['max_qty', 'x', 'Write an amount, up to 3 places after the point.'], ['safety_bp', '51', 'Write 0 to 50.'],
    ] as const) {
      setValue(input('max_qty'), '20');
      setValue(input(name), value);
      await save();
      expect($('[data-count]').textContent, value).toContain(says);
    }
    expect(sent(calls, 'PUT')).toEqual([]);
  });

  it('[P9-02] "At most" alone: the line says that 0 is allowed and what it does; nothing is sent. With 0 it is saved', async () => {
    const calls = await open({ first: { min_qty: null, max_qty: null } });
    setValue(input('max_qty'), '5');
    await save();
    expect($('[data-count]').textContent).toContain('Write “At least” too. 0 is allowed: then it is ordered only when nothing is left.');
    expect($('[data-count]').textContent).not.toContain('Fill in both');
    expect(sent(calls, 'PUT')).toEqual([]);
    setValue(input('min_qty'), '0');
    await save();
    expect(sent(calls, 'PUT')).toEqual([expect.objectContaining({ min_qty: 0, max_qty: 5_000 })]);
  });

  it('[P9-02] "At least" alone keeps its line', async () => {
    const calls = await open({ first: { min_qty: null, max_qty: null } });
    setValue(input('min_qty'), '0');
    await save();
    expect($('[data-count]').textContent).toContain('Fill in both, or neither.');
    expect(sent(calls, 'PUT')).toEqual([]);
  });

  it('both empty is allowed; an unknown limit is empty, not 0', async () => {
    const calls = await open({ first: { min_qty: null, max_qty: null } });
    expect([input('min_qty').value, input('max_qty').value]).toEqual(['', '']);
    expect(text('[data-limits-say]')).toBe('No limits yet.');
    setValue(input('safety_bp'), '0');
    await save();
    expect(sent(calls, 'PUT')).toEqual([expect.objectContaining({ min_qty: null, max_qty: null, safety_bp: 0 })]);
  });

  it('typed in another unit: "Enter the limits again", the old numbers are not shown; a unit not saved yet hides them', async () => {
    await open({ first: { typed_unit: 'piece', unit_changed: true } });
    expect($('[data-part="limits"]').textContent).toContain('The unit changed. Enter the limits again.');
    expect([input('min_qty').value, input('max_qty').value]).toEqual(['', '']);
    expect(text('[data-supplier="S1"] small')).toBe('No pack, comes after 1 day');
    await click(button(m.container, 'piece'));
    expect(input('min_qty')).toBeNull();
    expect(text('[data-later]')).toBe('Save the new unit first. Then enter the limits again.');
  });

  it('changed on another device: what was typed stays, and it can be loaded again', async () => {
    put = () => fail(409, 'CONFIG_STALE', { entity: 'stock_item_ordering', id: 'SI' });
    await open();
    setValue(input('min_qty'), '6');
    await save();
    expect($('[data-part="limits"]').textContent).toContain('This was changed on another device.');
    expect([input('min_qty').value, window.location.hash]).toEqual(['6', '#/stock-items/SI']);
    await click(button(m.container, 'Load again'));
    expect(input('min_qty').value).toBe('5');
  });

  it('[QA P8A-16] loaded again at the limits: with nothing else typed the whole item is read again, at the same branch', async () => {
    const item = { ...ITEM, count_weekday: 4 };
    const calls = await open({ item, branches: [B1, B2] });
    setValue(select('branch'), B2);
    await click(m.container); // the other branch is read
    put = () => fail(409, 'CONFIG_STALE');
    setValue(input('min_qty'), '6');
    setValue(input('max_qty'), '9');
    await save();
    const reads = () => calls.filter((c) => c.method === 'GET' && c.url.includes('/stock-items') && !c.url.includes('ordering')).length;
    const was = reads();
    await click(button(m.container, 'Load again'));
    expect(reads()).toBeGreaterThan(was);
    expect(input('min_qty').value).toBe('');
    await click(m.container);
    expect(select('branch').value).toBe(B2);
  });
  it('[QA P8A-15] the item itself changed elsewhere: the page goes to where that is said', async () => {
    const went: Array<string | undefined> = [];
    const was = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      went.push(this.dataset['stale']);
    };
    patch = () => fail(409, 'CONFIG_STALE');
    await open({ item: { count_weekday: 3 } });
    setValue(select('count_weekday'), '7');
    await save();
    HTMLElement.prototype.scrollIntoView = was;
    expect($('[data-stale]')).not.toBeNull();
    expect(went).toEqual(['']);
  });
  it('each branch has its own; what was typed for one stays while the other is shown, and one Save sends both', async () => {
    const calls = await open({ branches: [B1, B2] });
    setValue(input('min_qty'), '6');
    setValue(select('branch'), B2);
    await click(m.container); // the other branch is read
    expect(input('min_qty').value).toBe('');
    setValue(input('safety_bp'), '20');
    await save();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url.split('/')[6])).toEqual([B1, B2]);
  });

  it('without the right for every branch the limits can still be changed; the count cannot', async () => {
    const calls = await open({ canEdit: false });
    expect($<HTMLButtonElement>('.po-choice__o').disabled).toBe(true);
    setValue(input('min_qty'), '6');
    await save();
    expect(sent(calls, 'PUT')).toHaveLength(1);
  });
});

describe('[15 v0.4 O-45] S-15 "Enough for how many days?"', () => {
  const help = () => text('[data-keep-help]');
  const HELP = 'Only for “Money in stock”. It changes no order. It needs a recipe that uses this item; without one write “At most”.';

  it('what is stored; 1 to 90, or empty; it is sent as days beside the rest', async () => {
    const calls = await open({ first: { min_qty: null, max_qty: null, keep_days: 3 } });
    expect([input('keep_days').value, help()]).toEqual(['3', HELP]);
    for (const bad of ['0', '91', '1.5', 'x', '-1']) {
      setValue(input('keep_days'), bad);
      await save();
      expect($('[data-part="limits"]').textContent, bad).toContain('Write 1 to 90.');
    }
    expect(sent(calls, 'PUT')).toEqual([]);
    setValue(input('keep_days'), ' 90 ');
    await save();
    expect(sent(calls, 'PUT')).toEqual([expect.objectContaining({ min_qty: null, max_qty: null, keep_days: 90 })]);
  });

  it('emptied it is taken away', async () => {
    const calls = await open({ first: { keep_days: 3 } });
    setValue(input('keep_days'), '');
    await save();
    expect(sent(calls, 'PUT')).toEqual([expect.objectContaining({ keep_days: null })]);
  });

  it('with "At most" the help says which one counts', async () => {
    await open({ first: { keep_days: 3 } });
    expect(help()).toBe('“At most” counts here, and the order goes by it too.');
    setValue(input('max_qty'), '');
    expect(help()).toBe(HELP);
  });

  it('it stays through a change of the unit', async () => {
    await open({ first: { typed_unit: 'piece', unit_changed: true, keep_days: 3 } });
    expect([input('max_qty').value, input('keep_days').value]).toEqual(['', '3']);
  });

  it('"Set a limit" opens the form at its field and its branch', async () => {
    await open({ limit: 'days' });
    expect(document.activeElement).toBe(input('keep_days'));
    m.unmount();
    m = mount();
    await open({ limit: 'max', branches: [B1, B2], at: B2 });
    expect([select('branch').value, document.activeElement === input('max_qty')]).toEqual([B2, true]);
  });
});

describe('[15 v0.3 O-1] who we buy it from', () => {
  it('in our order with pack, days and his own last rate; no rate is said, never 0; ↓ and ↑ move them', async () => {
    const calls = await open();
    expect([...m.container.querySelectorAll('[data-supplier="S1"] small')].map((x) => x.textContent!.replace(/[\u2060\u2068\u2069]/g, '').replace(/\u00a0/g, ' '))).toEqual(['Pack 5 kg, comes after 1 day', 'last rate Rs 1,840/kg, 24 Dec']);
    expect(text('[data-supplier="S2"] .po-row__what')).toContain('No pack, comes the same day');
    expect(text('[data-supplier="S2"] .po-row__what')).toContain('No rate yet');
    expect($('[data-from]').textContent).not.toMatch(/Rs\s?0\b/);
    await click($('[data-supplier="S2"] .po-row__move button'));
    expect(names()).toEqual(['Bilal Store', 'Azam Store']);
    await save();
    expect((sent(calls, 'PUT')[0] as { suppliers: { supplier_id: string }[] }).suppliers.map((s) => s.supplier_id)).toEqual(['S2', 'S1']);
  });

  it('one who brought it is offered; "+ Supplier" shows the rest; the pack and the days are typed; Remove takes him off', async () => {
    const calls = await open();
    expect(text('[data-brought="S3"] p')).toBe('Cheema Store brought it too.last rate Rs 1,840/kg, 24 Dec');
    await click($('[data-brought="S3"] button'));
    expect([names(), $('[data-brought]')]).toEqual([['Azam Store', 'Bilal Store', 'Cheema Store'], null]);
    await click(button(m.container, '+ Supplier'));
    expect([...m.container.querySelectorAll('[data-pick]')].map((x) => x.getAttribute('data-pick'))).toEqual(['S4']);
    await click($('[data-pick="S4"]'));

    await click($('[data-supplier="S4"] .po-row__what'));
    setValue(input('pack_qty'), '0');
    await click(button(m.container, 'Done'));
    expect($('[role="dialog"]').textContent).toContain('Write an amount above 0, or leave it empty.');
    setValue(input('pack_qty'), '2.5');
    setValue(select('lead_days'), '3');
    await click(button(m.container, 'Done'));
    expect(text('[data-supplier="S4"] small')).toBe('Pack 2.5 kg, comes after 3 days');

    await click($('[data-supplier="S1"] .po-row__what'));
    await click(button(m.container, 'Remove'));
    await save();
    expect((sent(calls, 'PUT')[0] as { suppliers: object[] }).suppliers).toEqual([
      { supplier_id: 'S2', pack_qty: null, lead_days: 0 }, { supplier_id: 'S3', pack_qty: null, lead_days: 1 }, { supplier_id: 'S4', pack_qty: 2_500, lead_days: 3 },
    ]);
  });

  it('one no longer used keeps his place and says so; removed, he is no choice (14 P-4)', async () => {
    await open({ first: { suppliers: [{ ...ORDERING.suppliers[0]!, active: false }], not_listed: [] } });
    expect($('[data-supplier="S1"]').textContent).toContain('Not used now. Gets no orders.');
    await click($('[data-supplier="S1"] .po-row__what'));
    await click(button(m.container, 'Remove'));
    expect($('[data-brought]')).toBeNull();
    await click(button(m.container, '+ Supplier'));
    expect($('[role="dialog"]').textContent).toContain('No other supplier here.');
  });

  it('Urdu: the pack, the days and the date read Urdu', async () => {
    setLanguage('ur');
    try {
      await open();
      expect([...m.container.querySelectorAll('[data-supplier="S1"] small')].map((x) => x.textContent!.replace(/[\u2060\u2068\u2069]/g, '').replace(/\u00a0/g, ' '))).toEqual(['پیکٹ 5 کلو، 1 دن بعد آتا ہے', 'پچھلا ریٹ Rs 1,840/کلو، 24 دسمبر']);
      expect(text('[data-limits-say]')).toBe('5 کلو رہ جائے تو 20 کلو تک منگواتے ہیں۔');
    } finally {
      setLanguage('en');
    }
  });

  it('ten are the most', async () => {
    await open({ first: { suppliers: Array.from({ length: 10 }, (_, i) => ({ ...ORDERING.suppliers[1]!, supplier_id: `T${i}`, name: `Store ${i}` })) } });
    expect($('[data-from]').textContent).toContain('10 suppliers are the most.');
    expect([$('.po-add'), $('[data-brought]')]).toEqual([null, null]);
  });
});

it('[15 v0.3 S-7] every text of the form has Urdu with the same places to fill', () => {
  const keys = Object.keys(en).filter((k) => k.startsWith('po.item.') || k.startsWith('branches.order_approval') || k.startsWith('stock_item.')) as (keyof typeof en)[];
  expect(keys.length).toBeGreaterThan(60);
  const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const k of keys) expect(slots(ur[k] ?? 'missing {missing}'), k).toEqual(slots(en[k]));
});
