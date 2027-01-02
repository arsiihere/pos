import type { RuleRow } from '@pos/domain';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { setLanguage, t } from '../../../i18n';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, setValue, type Mounted } from '../test-api';
import { RulesPage, type RulesRoute } from './RulesPage';

// 23 v0.2 §2, §5, §7 (pictures 20 and 22) over a fake cloud.
let m: Mounted;
beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
});

const dish = (item_id: string, category_id: string, name: string, more: object = {}) => ({ item_id, category_id, name, variant_group_id: null, variant_name: null, cook_time_ms: 600_000, archived_at: null, routes: [{ branch_id: 'B1' }, { branch_id: 'B2' }], ...more });
const MENU = {
  can_edit_tenant: true, tax_classes: [], next_cursor: null,
  categories: [{ category_id: 'C1', name: 'Karahi' }, { category_id: 'C2', name: 'Drinks' }, { category_id: 'C3', name: 'Empty' }],
  variant_groups: [{ variant_group_id: 'G', name: 'Chicken Karahi', archived_at: null }],
  items: [
    dish('H', 'C1', 'Chicken Karahi Half', { variant_group_id: 'G', variant_name: 'Half' }),
    dish('F', 'C1', 'Chicken Karahi Full', { variant_group_id: 'G', variant_name: 'Full' }),
    dish('COLA', 'C2', 'Cola', { cook_time_ms: 120_000 }),
    dish('ELSE', 'C2', 'Only in Johar', { routes: [{ branch_id: 'B2' }] }),
  ],
};
const PCT = 'late.orange_pct';
const row = (key: string, value: unknown, more: Partial<RuleRow> = {}): RuleRow => ({ key, branch_id: null, category_id: null, item_id: null, value, ...more });

interface Cloud { rows?: RuleRow[]; old_hubs?: string[]; menu?: object; put?: () => Response; branchIds?: string[] }
async function show(route: RulesRoute, { rows = [], old_hubs = [], menu = MENU, put, branchIds = ['B1', 'B2'] }: Cloud = {}) {
  let stored = rows;
  const { api, calls } = fakeApi((call) => {
    if (call.url.startsWith('/v1/admin/menu')) return ok(menu);
    if (call.url.startsWith('/v1/admin/roles')) return ok({ roles: [{ role_id: 'R_W', name: 'Waiter' }, { role_id: 'R_P', name: 'Pass' }, { role_id: 'R_M', name: 'Manager' }] });
    if (call.method === 'PUT') return put?.() ?? ok({ version: 'v2' });
    const branch = new URLSearchParams(call.url.split('?')[1]).get('branch_id');
    return ok({ version: 'v1', rows: stored.filter((r) => r.branch_id === null || r.branch_id === branch), old_hubs });
  });
  const render = (r: RulesRoute) =>
    m.render(
      <BranchNames.Provider value={new Map([['B1', 'Gulberg'], ['B2', 'Johar Town']])}>
        <GuardProvider>
          <RulesPage api={api} route={r} branchIds={branchIds} />
        </GuardProvider>
      </BranchNames.Provider>,
    );
  await render(route);
  return { calls, puts: () => calls.filter((c) => c.method === 'PUT').map((c) => c.body), go: render, theirs: (r: RuleRow[]) => void (stored = r) };
}
const HOME: RulesRoute = { name: 'rules' };
const LATE: RulesRoute = { name: 'rules_late', branch: null };
const GIVING: RulesRoute = { name: 'rules_giving' };
const words = (el: Element | null) => (el?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const q = <E extends Element = HTMLElement>(sel: string) => m.container.querySelector<E>(sel);
const numbers = '[data-card="numbers"] ';
const box = (key: string, where = numbers) => q<HTMLInputElement>(`${where}input[name="${key}"]`)!;
const off = (key: string, where = numbers) => q<HTMLButtonElement>(`${where}[data-key="${key}"] button`)!;
const save = () => click(button(m.container, t('rules.save')));
const line = (key: string) => words(q(`[data-target="${key}"]`));
const open = (key: string) => click(q<HTMLButtonElement>(`[data-target="${key}"] button`)!);
const search = (text: string) => setValue(q<HTMLInputElement>('input[name="rul-search"]')!, text);
const choose = async (branch: string) => {
  const select = q<HTMLSelectElement>('select[name="branch"]')!;
  await act(async () => {
    select.value = branch;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

describe('[23 §2] the page Rules', () => {
  it('has its addresses', () => {
    expect([matchOwnerRoute('/rules'), matchOwnerRoute('/rules/late'), matchOwnerRoute('/rules/late/B1'), matchOwnerRoute('/rules/giving-out')]).toEqual([HOME, LATE, { name: 'rules_late', branch: 'B1' }, GIVING]);
  });

  it('says how it works now, in sentences; only the cards that are built stand there; nothing is sent', async () => {
    const { puts } = await show(HOME);
    const text = words(m.container);
    for (const s of ['You need not change anything here. This is how it works now.', 'At 125 % of its time, alert at 150 %', 'A dish of 20 minutes: orange at 25, alert at 30.', '“Press Start” after 2 minutes', 'Orange after 5 minutes']) expect(text).toContain(s);
    expect([m.container.querySelectorAll('[data-card]').length, /\d own/.test(text), puts()]).toEqual([2, false, []]);
  });

  it('counts who has values of its own, all sizes of a dish once, and says what is switched off', async () => {
    await show(HOME, { rows: [row(PCT, 200, { category_id: 'C1' }), row(PCT, 150, { item_id: 'H' }), row(PCT, 150, { item_id: 'F' }), row('late.stands_min', 'off'), row('late.alert_pct', 'off'), row('late.press_start_min', 1)] });
    expect(words(q('[data-rule="orange"]'))).toBe('A dish turns orange, then the alertAt 125 % of its time, no alertA dish of 20 minutes: orange at 25, no alert.2 own');
    expect(words(q('[data-rule="press_start"]'))).toContain('“Press Start” after 1 minute');
    expect(words(q('[data-rule="stands"]'))).toContain('Never orange, the minutes stay');
  });
});

describe('[23 §5] Late times', () => {
  it('the usual numbers stand in the boxes, the example follows while typing, and only what changed is sent', async () => {
    const { puts } = await show(LATE);
    expect(['orange_pct', 'orange_min', 'alert_pct', 'alert_min', 'press_start_min', 'stands_min'].map((k) => box(`late.${k}`).value)).toEqual(['125', '2', '150', '3', '2', '5']);
    expect([words(q('[data-example]')), button(m.container, t('rules.save')).disabled]).toEqual(['A dish of 20 minutes: orange at 25, alert at 30.', true]);
    setValue(box(PCT), '140');
    expect(words(q('[data-example]'))).toBe('A dish of 20 minutes: orange at 28, alert at 30.');
    await click(off('late.press_start_min'));
    expect(box('late.press_start_min').disabled).toBe(true);
    await save();
    expect(puts()).toEqual([{ branch_id: null, expected_version: 'v1', changes: [{ key: PCT, category_id: null, item_id: null, value: 140 }, { key: 'late.press_start_min', category_id: null, item_id: null, value: 'off' }] }]);
    expect([words(m.container).includes(t('common.saved')), button(m.container, t('rules.save')).disabled]).toEqual([true, true]);
    // back to usual: both rows go
    await click(button(m.container, t('rules.back_to_usual')));
    expect([box(PCT).value, box('late.press_start_min').value]).toEqual(['125', '2']);
    await save();
    expect(puts()[1]).toMatchObject({ expected_version: 'v2', changes: [{ key: PCT, value: null }, { key: 'late.press_start_min', value: null }] });
  });

  it('a number out of range is refused here, with its range; nothing is sent', async () => {
    const { puts } = await show(LATE);
    for (const typed of ['109', '401', '12x', '']) {
      setValue(box(PCT), typed);
      expect(words(q(`${numbers}[data-key="${PCT}"]`)), typed).toContain('110');
      await save();
    }
    expect(puts()).toEqual([]);
  });

  it('the alert switched off: its minutes rest, and the page says that the order\'s own notice stays', async () => {
    await show(LATE);
    expect(words(m.container)).not.toContain(t('rules.late.order_stays'));
    await click(off('late.alert_pct'));
    expect([box('late.alert_min').disabled, words(m.container).includes(t('rules.late.order_stays')), words(q('[data-example]'))]).toEqual([true, true, 'A dish of 20 minutes: orange at 25, no alert.']);
    await click(off('late.alert_pct'));
    expect(box('late.alert_pct').value).toBe('150');
  });

  it('[E-1] a dish follows its category until it has its own; its line says which; "Same as category" gives it back', async () => {
    const { puts } = await show(LATE, { rows: [row(PCT, 200, { category_id: 'C2' })] });
    expect(line('c|C2')).toBe('DrinksCategoryorange 200 %Own');
    search('cola');
    expect(line('i|COLA')).toBe('ColaDish in Drinksorange 200 % · alert 150 % · Start 2 min · ready 5 minSame as category');
    await open('i|COLA');
    const d = '[role="dialog"] ';
    expect([box(PCT, d).value, box(PCT, d).placeholder]).toEqual(['', '200']);
    setValue(box(PCT, d), '125');
    expect(words(q(`${d}.rul-example`))).toBe('A dish of 2 minutes: orange at 4, alert at 5.');
    await click(button(m.container, t('rules.use')));
    expect(line('i|COLA')).toBe('ColaDish in Drinksorange 125 %Own');
    await save();
    // [E-5] the usual number is a value of its own where the category has another one
    expect(puts()).toEqual([{ branch_id: null, expected_version: 'v1', changes: [{ key: PCT, category_id: null, item_id: 'COLA', value: 125 }] }]);
    await open('i|COLA');
    await click(button(q('[role="dialog"]')!, t('rules.same_as_category')));
    await click(button(m.container, t('rules.use')));
    expect(line('i|COLA')).toContain('Same as category');
  });

  it('[E-4] "All 2 sizes" writes one row for each; one size can have its own; sizes that differ say so', async () => {
    const { puts } = await show(LATE);
    search('karahi');
    await open('i|H|F');
    const d = '[role="dialog"] ';
    setValue(box('late.stands_min', d), '9');
    await click(button(m.container, t('rules.use')));
    search('');
    expect(line('i|H|F')).toBe('Chicken KarahiAll 2 sizes · Dish in Karahiready 9 minOwn');
    search('half');
    await open('i|H');
    setValue(box('late.stands_min', d), '12');
    await click(button(m.container, t('rules.use')));
    search('');
    expect([q('[data-target="i|H|F"]'), line('i|H'), line('i|F')]).toEqual([null, 'Chicken Karahi · HalfDish in Karahiready 12 minOwn', 'Chicken Karahi · FullDish in Karahiready 9 minOwn']);
    search('karahi');
    expect(line('i|H|F')).toContain(t('rules.differs_long'));
    await save();
    expect((puts()[0] as { changes: object[] }).changes).toEqual([{ key: 'late.stands_min', category_id: null, item_id: 'H', value: 12 }, { key: 'late.stands_min', category_id: null, item_id: 'F', value: 9 }]);
  });

  it('[E-2] one branch: it follows all branches, has its own on top, and shows only what it sells', async () => {
    const { puts } = await show(LATE, { rows: [row(PCT, 140), row('late.stands_min', 9, { item_id: 'COLA' })] });
    await choose('B1');
    expect([box(PCT).value, words(m.container).includes(t('rules.as_all'))]).toEqual(['140', true]);
    search('johar');
    expect(words(q('[data-card="different"]'))).toContain(t('rules.none_found'));
    search('cola');
    expect(line('i|COLA')).toBe('ColaDish in Drinksready 9 minSame as all branches');
    // 125 is the usual number, and here the branch's own, as all branches have 140
    setValue(box(PCT), '125');
    await save();
    expect(puts()).toEqual([{ branch_id: 'B1', expected_version: 'v1', changes: [{ key: PCT, category_id: null, item_id: null, value: 125 }] }]);
    await click(button(m.container, t('rules.same_as_all')));
    expect(box(PCT).value).toBe('140');
  });

  it('from Kitchen timing it opens at that branch; an owner of some branches has no "All branches"; one branch has no choice', async () => {
    await show({ name: 'rules_late', branch: 'B2' });
    expect(q<HTMLSelectElement>('select[name="branch"]')!.value).toBe('B2');
    m.unmount();
    m = mount();
    await show(LATE, { menu: { ...MENU, can_edit_tenant: false } });
    expect([...m.container.querySelectorAll('select[name="branch"] option')].map((o) => o.textContent)).toEqual(['Gulberg', 'Johar Town']);
    m.unmount();
    m = mount();
    const { calls } = await show(LATE, { branchIds: ['B1'] });
    expect([q('select[name="branch"]'), calls.some((c) => c.url === '/v1/admin/rules?branch_id=B1')]).toEqual([null, true]);
  });

  it('[E-7] a hub without the update: only the percent of its branch can be changed, and the page says so', async () => {
    await show({ name: 'rules_late', branch: 'B1' }, { old_hubs: ['B1'] });
    expect(words(m.container)).toContain(t('rules.hub_old'));
    expect([box(PCT).disabled, box('late.orange_min').disabled, off('late.alert_pct').disabled, q<HTMLInputElement>('input[name="rul-search"]')!.disabled]).toEqual([false, true, true, true]);
    m.unmount();
    m = mount();
    await show(LATE, { old_hubs: ['B2'] });
    expect([words(m.container).includes('The hub of Johar Town needs the update.'), box('late.orange_min').disabled]).toEqual([true, false]);
  });

  it('someone else saved first: what was typed stays and goes on top of theirs', async () => {
    let first = true;
    const cloud = await show(LATE, { put: () => (first ? ((first = false), fail(409, 'CONFIG_STALE')) : ok({ version: 'v3' })) });
    setValue(box(PCT), '140');
    await save();
    expect([words(m.container).includes(t('stale.title')), box(PCT).value]).toEqual([true, '140']);
    cloud.theirs([row('late.stands_min', 7)]);
    await click(button(m.container, t('stale.reload')));
    expect([box(PCT).value, box('late.stands_min').value]).toEqual(['140', '7']);
    await save();
    expect(cloud.puts()[1]).toMatchObject({ changes: [{ key: PCT, value: 140 }] });
  });

  it('leaving with something typed asks first', async () => {
    await show(LATE);
    setValue(box(PCT), '140');
    await choose('B1');
    expect(q('[role="dialog"]')).not.toBeNull();
    await click(button(m.container, t('discard.keep')));
    expect(box(PCT).value).toBe('140');
  });

  it('"Discard" on the way to Rules throws away what was typed: Rules and Late times say what counts', async () => {
    const cloud = await show(LATE);
    setValue(box(PCT), '140');
    await cloud.go(HOME);
    expect(words(q('[data-rule="orange"]'))).toContain('At 125 % of its time');
    await cloud.go(LATE);
    expect([box(PCT).value, button(m.container, t('rules.save')).disabled]).toEqual(['125', true]);
  });

  it('[E-1] a branch names what is set for all branches: listed, counted, with the word for it; its own goes on top', async () => {
    const cloud = await show({ name: 'rules_late', branch: 'B1' }, { rows: [row(PCT, 200, { category_id: 'C2' }), row('late.press_start_min', 'off', { item_id: 'H' }), row('late.press_start_min', 'off', { item_id: 'F' })] });
    expect([line('c|C2'), line('i|H|F')]).toEqual(['DrinksCategoryorange 200 %Same as all branches', 'Chicken KarahiAll 2 sizes · Dish in KarahiStart offSame as all branches']);
    search('karahi');
    expect(line('c|C1')).toContain('usual');
    search('');
    await open('c|C2');
    const d = '[role="dialog"] ';
    expect(button(q('[role="dialog"]')!, t('rules.same_as_all')).disabled).toBe(true);
    setValue(box('late.stands_min', d), '7');
    await click(button(m.container, t('rules.use')));
    expect(line('c|C2')).toBe('DrinksCategoryorange 200 % · ready 7 minOwn');
    setValue(box(PCT), '150');
    search('karahi');
    expect(line('c|C1')).not.toContain('usual');
    await cloud.go(HOME);
    expect(words(q('[data-rule="orange"]'))).toContain('1 own');
  });

  it('[§2] an own "not before" number stands in the line too, 0 as well', async () => {
    await show(LATE, { rows: [row('late.orange_min', 0, { item_id: 'COLA' }), row('late.orange_min', 4, { category_id: 'C1' }), row('late.alert_min', 6, { category_id: 'C1' })] });
    expect([line('i|COLA'), line('c|C1')]).toEqual(['ColaDish in Drinksorange not before 0 min lateOwn', 'KarahiCategoryorange not before 4 min late · alert not before 6 min lateOwn']);
  });

  it('every text has its Urdu', async () => {
    setLanguage('ur');
    await show(LATE);
    expect(words(m.container).replace(/Gulberg|Johar Town/g, '')).not.toMatch(/[A-Za-z]{3,}/);
  });
});

describe('[24 T-8] Giving out (picture 28)', () => {
  const radio = (key: string, value: string) => q<HTMLInputElement>(`input[name="handover.${key}"][value='${value}']`)!;
  const role = (id: string) => q<HTMLInputElement>(`input[name="role"][value="${id}"]`);
  const on = () => [...m.container.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].map((x) => x.value);
  const answers = () => ['back_who', 'back_ok', 'back_paid'].map((k) => words(q(`[data-rule="handover.${k}"] strong`)));
  const change = (key: string, value: unknown) => ({ key: `handover.${key}`, category_id: null, item_id: null, value });
  const saveOff = () => button(m.container, t('rules.save')).disabled;

  it('Rules says how it works now; the usual choice has its tag and is never sent', async () => {
    const cloud = await show(HOME);
    expect(answers()).toEqual(['Everybody who can hand over', 'No', 'Yes']);
    await cloud.go(GIVING);
    expect([on(), m.container.querySelectorAll('.rul-choice .rul-chip').length, saveOff()]).toEqual([['all', 'no', 'yes'], 3, true]);
    await click(radio('back_ok', 'yes'));
    await click(radio('back_ok', 'no'));
    expect(saveOff()).toBe(true);
    await click(radio('back_ok', 'yes'));
    await click(radio('back_paid', 'no'));
    await save();
    expect(cloud.puts()).toEqual([{ branch_id: null, expected_version: 'v1', changes: [change('back_ok', 'yes'), change('back_paid', 'no')] }]);
    await cloud.go(HOME);
    expect(answers()).toEqual(['Everybody who can hand over', 'Yes, from those who approve cancellations', 'No']);
  });

  it('only these roles: at least one; the order of ticking is no change; everybody again takes the row away', async () => {
    const cloud = await show(GIVING, { rows: [row('handover.back_who', ['R_W', 'R_P'])] });
    expect([on()[0], role('R_W')!.checked, role('R_P')!.checked, role('R_M')!.checked]).toEqual(['[]', true, true, false]);
    await click(role('R_P')!);
    await click(role('R_P')!);
    expect(saveOff(), 'the same two roles').toBe(true);
    await click(role('R_P')!);
    await click(role('R_W')!);
    expect(words(m.container)).toContain(t('rules.giving.choose_role'));
    await save();
    expect(cloud.puts(), 'nothing is sent without a role').toEqual([]);
    await click(role('R_M')!);
    await save();
    expect(cloud.puts()).toMatchObject([{ changes: [change('back_who', ['R_M'])] }]);
    await click(radio('back_who', 'all'));
    await save();
    expect(cloud.puts()[1]).toMatchObject({ changes: [change('back_who', null)] });
  });

  it('roles that are gone: everybody, as on the hub', async () => {
    const cloud = await show(HOME, { rows: [row('handover.back_who', ['R_GONE'])] });
    expect(answers()[0]).toBe('Everybody who can hand over');
    await cloud.go(GIVING);
    expect([on()[0], role('R_W')]).toEqual(['all', null]);
  });

  it('a branch follows all branches, and has its own on top; late times and this card do not touch each other', async () => {
    const cloud = await show(GIVING, { rows: [row('handover.back_ok', 'yes'), row(PCT, 140)] });
    await choose('B1');
    expect([on(), words(m.container).includes(t('rules.giving.as_all'))]).toEqual([['all', 'yes', 'yes'], true]);
    await click(radio('back_ok', 'no'));
    await save();
    expect(cloud.puts()).toEqual([{ branch_id: 'B1', expected_version: 'v1', changes: [change('back_ok', 'no')] }]);
    await cloud.go(LATE);
    expect([box(PCT).value, button(m.container, t('rules.same_as_all')).disabled]).toEqual(['140', true]);
    await cloud.go(GIVING);
    await click(button(m.container, t('rules.same_as_all')));
    expect(on()[1]).toBe('yes');
  });

  it('every text has its Urdu', async () => {
    setLanguage('ur');
    await show(GIVING, { rows: [row('handover.back_who', ['R_W'])] });
    expect(words(m.container).replace(/Gulberg|Johar Town|Waiter|Pass|Manager/g, '')).not.toMatch(/[A-Za-z]{3,}/);
  });
});
