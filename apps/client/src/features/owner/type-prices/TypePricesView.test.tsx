import { PutTypePricesBody, TypePricesData } from '@pos/events';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { setLanguage } from '../../../i18n';
import { ur } from '../../../i18n/ur';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { aMenu } from './test-data';
import { TypePricesLine, useTypePrices } from './TypePricesLine';
import { TypePricesView } from './TypePricesView';

// 20 §5 (pictures 01 to 03b): the owner's page.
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

const NAMES = new Map([['BR1', 'Main branch'], ['BR2', 'Second branch']]);
type Put = (body: PutTypePricesBody) => Response;
async function open(branches: Record<string, TypePricesData>, put?: Put): Promise<Call[]> {
  const now = { ...branches };
  const { api, calls } = fakeApi((call) => {
    const id = new URL(call.url, 'http://x').searchParams.get('branch_id')!;
    if (call.method === 'GET') return ok(TypePricesData.parse(now[id]));
    const body = PutTypePricesBody.parse(call.body);
    const answer = put?.(body) ?? ok({ branch_id: body.branch_id, version: 'v2' });
    if (answer.ok) now[body.branch_id] = { ...now[body.branch_id]!, percents: body.percents, fixed: body.fixed, version: 'v2' };
    return answer;
  });
  const Host = () => {
    const [id, setId] = useState('BR1');
    return <TypePricesView key={id} api={api} branchId={id} branchIds={Object.keys(branches)} onBranch={setId} />;
  };
  await m.render(<BranchNames.Provider value={NAMES}><GuardProvider><Host /></GuardProvider></BranchNames.Provider>);
  return calls;
}
const puts = (calls: Call[]) => calls.filter((c) => c.method === 'PUT').map((c) => c.body as PutTypePricesBody);
const percent = (type: string, category = '') => m.container.querySelector<HTMLInputElement>(`[name="percent|${type}|${category}"]`)!;
const cell = (type: string, key: string) => m.container.querySelector<HTMLButtonElement>(`[data-cell="${type}|${key}"]`)!;
const dialog = () => m.container.querySelector<HTMLElement>('[role="dialog"]')!;
const b = (name: string) => button(m.container, name);

describe('[20 §5] prices by order type', () => {
  it('has its address', () => expect(matchOwnerRoute('/type-prices')).toEqual({ name: 'type_prices' }));

  it('the table changes while typing; a category keeps its own percentage; nothing goes out before the save in the summary', async () => {
    const calls = await open({ BR1: aMenu() });
    expect(b('Check and save').disabled).toBe(true);
    setValue(percent('delivery'), '10');
    expect(cell('delivery', 'item|I_KARAHI').textContent).toBe('1,320');
    expect(cell('parking', 'item|I_KARAHI').textContent).toBe('1,200');
    expect(percent('delivery', 'C_DRINKS').placeholder).toBe('+10 %');
    setValue(percent('delivery', 'C_DRINKS'), '0');
    expect(cell('delivery', 'item|I_COLA').textContent).toBe('150');
    expect(cell('delivery', 'option|O_COLA').textContent).toBe('150');
    await click(b('Check and save'));
    expect(dialog().textContent).toContain('9 prices change');
    expect(dialog().textContent).toContain('Delivery 9');
    expect(dialog().textContent).toContain('Orders already sent keep their price.');
    expect(dialog().querySelectorAll('[data-change]')).toHaveLength(4);
    await click(button(dialog(), '5 more'));
    expect(dialog().querySelectorAll('[data-change]')).toHaveLength(9);
    expect(puts(calls)).toEqual([]);
    await click(button(dialog(), 'Save for Main branch'));
    expect(puts(calls)).toEqual([{ branch_id: 'BR1', version: 'v1', percents: [{ order_type: 'delivery', category_id: null, percent_bp: 1_000 }, { order_type: 'delivery', category_id: 'C_DRINKS', percent_bp: 0 }], fixed: [] }]);
    expect(dialog()).toBeNull();
    expect(b('Check and save').disabled).toBe(true);
    // the next save knows the new version
    setValue(percent('parking'), '5');
    await click(b('Check and save'));
    await click(button(dialog(), 'Save for Main branch'));
    expect(puts(calls)[1]!.version).toBe('v2');
    const keys = calls.filter((c) => c.method === 'PUT').map((c) => c.key);
    expect(new Set(keys).size).toBe(2);
  });

  it('a percentage that is none: said, and not saved', async () => {
    await open({ BR1: aMenu() });
    setValue(percent('delivery'), '500');
    expect(m.container.textContent).toContain('A percentage goes from −90 to +200');
    expect(b('Check and save').disabled).toBe(true);
  });

  it('a price of the owner: with a lock, no percentage moves it, and back to the percentage', async () => {
    const calls = await open({ BR1: aMenu({ percents: [{ order_type: 'delivery', category_id: null, percent_bp: 1_000 }] }) });
    await click(cell('delivery', 'item|I_KARAHI'));
    expect(dialog().textContent).toContain('Karahi · Delivery');
    expect(dialog().textContent).toContain('Menu price Rs 1,200');
    setValue(dialog().querySelector<HTMLInputElement>('[name="fixed_price"]'), '1,350.50');
    expect(dialog().textContent).toContain('Stays Rs 1,350.50');
    await click(button(dialog(), 'Use this price'));
    setValue(percent('delivery'), '20');
    expect(cell('delivery', 'item|I_KARAHI').textContent).toBe('1,350.50');
    expect(cell('delivery', 'item|I_KARAHI').querySelector('.pos-icon')).not.toBeNull();
    await click(b('Check and save'));
    await click(button(dialog(), 'Save for Main branch'));
    expect(puts(calls)[0]!.fixed).toEqual([{ order_type: 'delivery', kind: 'item', ref_id: 'I_KARAHI', price_minor: 135_050 }]);
    await click(cell('delivery', 'item|I_KARAHI'));
    expect(dialog().textContent).toContain('Use the percentage again');
    await click(dialog().querySelector<HTMLInputElement>('input[type="radio"]')!);
    await click(button(dialog(), 'Use this price'));
    expect(cell('delivery', 'item|I_KARAHI').textContent).toBe('1,440');
  });

  it('P-19: more than half away from the menu price is marked, and can be saved', async () => {
    await open({ BR1: aMenu() });
    setValue(percent('takeaway'), '-62');
    const karahi = cell('takeaway', 'item|I_KARAHI');
    expect(karahi.classList.contains('is-far')).toBe(true);
    expect(karahi.textContent).toContain('62 % less than the menu price');
    expect(b('Check and save').disabled).toBe(false);
  });

  it('20 §4: a POS that must be updated first is said', async () => {
    await open({ BR1: aMenu({ hub_ready: false }) });
    expect(m.container.textContent).toContain("This branch's POS needs its update first.");
  });

  it('someone else saved first: both are shown, and one is chosen', async () => {
    let first = true;
    const branches = { BR1: aMenu() };
    const calls = await open(branches, () => {
      if (!first) return ok({ branch_id: 'BR1', version: 'v3' });
      first = false;
      return fail(409, 'CONFIG_STALE', { entity: 'type_prices', id: 'BR1' });
    });
    setValue(percent('delivery'), '10');
    await click(b('Check and save'));
    await click(button(dialog(), 'Save for Main branch'));
    expect(dialog().textContent).toContain('Someone else saved first');
    expect(dialog().textContent).toContain('Theirs Rs 1,200');
    expect(dialog().textContent).toContain('Yours Rs 1,320');
    await click(button(dialog(), 'Use mine'));
    await click(button(dialog(), 'Save for Main branch'));
    expect(puts(calls)).toHaveLength(2);
    const keys = calls.filter((c) => c.method === 'PUT').map((c) => c.key);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('P-2: copied to another branch: seen there first, its own price marked, saved only there; or not copied', async () => {
    const calls = await open({
      BR1: aMenu({ percents: [{ order_type: 'delivery', category_id: null, percent_bp: 1_000 }], fixed: [{ order_type: 'delivery', kind: 'item', ref_id: 'I_KARAHI', price_minor: 137_500 }] }),
      BR2: aMenu({ branch_id: 'BR2', karahi: 125_000, fixed: [{ order_type: 'delivery', kind: 'item', ref_id: 'I_KARAHI', price_minor: 140_000 }] }),
    });
    await click(b('Copy to another branch'));
    await click(button(dialog(), 'Second branch'));
    expect(m.container.textContent).toContain('Copied from Main branch');
    expect(m.container.textContent).toContain('1 price of this branch would be replaced');
    expect(cell('delivery', 'item|I_KARAHI').textContent).toContain('1,375');
    expect(cell('delivery', 'item|I_KARAHI').textContent).toContain('Was Rs 1,400 here');
    expect(puts(calls)).toEqual([]);
    await click(b('Do not copy'));
    expect(cell('delivery', 'item|I_KARAHI').textContent).toBe('1,400');
    expect(b('Check and save').disabled).toBe(true);
  });

  it('every word stands in Urdu too', async () => {
    setLanguage('ur');
    await open({ BR1: aMenu() });
    expect(m.container.textContent).toContain(ur['tp.rounding']);
    expect(m.container.textContent).toContain(ur['tp.extras']);
  });
});

describe('[20 §5] the line in the forms', () => {
  const show = async (data: TypePricesData) => {
    const { api } = fakeApi(() => ok(data));
    const Line = () => <TypePricesLine prices={useTypePrices(api, true)} kind="item" refId="I_KARAHI" />;
    await m.render(<BranchNames.Provider value={new Map([['BR1', 'Main branch']])}><GuardProvider><Line /></GuardProvider></BranchNames.Provider>);
    return m.container.textContent!.replace(/[\u2066\u2069]/g, '');
  };
  it('the types with another price; nothing when none has', async () => {
    expect(await show(aMenu({ percents: [{ order_type: 'delivery', category_id: null, percent_bp: 1_000 }, { order_type: 'parking', category_id: null, percent_bp: 500 }] }))).toBe('Delivery Rs 1,320 · Parking Rs 1,260');
    m.unmount();
    m = mount();
    expect(await show(aMenu())).toBe('');
  });
});
