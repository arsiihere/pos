import { PutTableQrBody, TableQrDocument, type TableQrWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { setLanguage, t } from '../../../i18n';
import { ur } from '../../../i18n/ur';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, flush, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { TableQrView } from './TableQrView';

// 02q §6.6: Restaurant → Table QR: the whole document each time, with the version it was read at.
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

const HIGHLIGHT = { item_id: 'I1', windows: [] };
const wire = (o: Partial<TableQrWire> = {}): TableQrWire => ({ ...TableQrDocument.parse({ enabled: false }), branch_id: 'BR1', version: 'v1', saved: false, ...o });
async function render(table_qr: TableQrWire, put?: (body: Record<string, unknown>) => Response, more: object[] = []): Promise<Call[]> {
  const { api, calls } = fakeApi((call) => {
    if (call.url.includes('/v1/admin/menu')) return ok({ can_edit_tenant: true, tax_classes: [], categories: [{ category_id: 'C1', name: 'Bread', archived_at: null }, { category_id: 'C2', name: 'Karahi', archived_at: null }], variant_groups: [], next_cursor: null, items: [{ item_id: 'I1', name: 'Roti', variant_name: null, requires_weighing: false }, { item_id: 'I2', name: 'Fish', variant_name: null, requires_weighing: true }, ...more] });
    if (call.method === 'GET') return ok({ table_qr });
    const doc = TableQrDocument.strip().parse(call.body);
    return put?.(doc) ?? ok({ table_qr: { ...table_qr, ...doc, version: 'v2', saved: true } });
  });
  await m.render(
    <GuardProvider>
      <TableQrView api={api} branchId="BR1" branchIds={['BR1']} onBranch={() => {}} />
    </GuardProvider>,
  );
  return calls;
}
const sent = (calls: Call[]) => calls.filter((c) => c.method === 'PUT').map((c) => PutTableQrBody.parse(c.body));
const field = (name: string, i = 0) => m.container.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)[i]!;
const save = () => button(m.container, t('table_qr.save'));
const toggle = (name: 'enabled' | 'show_promise') => button(m.container, t(`table_qr.${name}`));

describe('02q §6.6: the owner’s page', () => {
  it('has its address', () => expect(matchOwnerRoute('/table-qr')).toEqual({ name: 'table_qr' }));

  it('a new branch starts from the usual calls and notes, seen before they are saved', async () => {
    const calls = await render(wire());
    expect(field('shortcuts_en', 1).value).toBe('Water');
    await click(save());
    const [doc] = sent(calls);
    expect(doc).toMatchObject({ enabled: false, expected_version: 'v1' });
    expect(doc!.shortcuts.map((s) => [s.kind, s.name_en])).toEqual([['call', 'Call the waiter'], ['call', 'Water'], ['call', 'Tissues'], ['call', 'Clean the table']]);
    expect(doc!.note_chips.filter((c) => c.allergy).map((c) => c.en)).toEqual(['Nut allergy']);
  });

  it('QA P5-16: opened while the cloud is away: Try again, and by itself when the cloud is back', async () => {
    let away = true;
    const { api } = fakeApi(() => (away ? fail(503, 'CLOUD_UNREACHABLE') : ok({ table_qr: wire() })));
    let down = true;
    let tell = () => {};
    const seen = Object.assign(Object.create(api) as typeof api, { cloudDown: () => down, onCloudDown: (f: () => void) => ((tell = f), () => {}) });
    const show = async () => m.render(<GuardProvider><TableQrView api={seen} branchId="BR1" branchIds={['BR1']} onBranch={() => {}} /></GuardProvider>);
    await show();
    expect(m.container.querySelector('[role="alert"], .pos-banner--danger')).not.toBeNull();
    expect(m.container.textContent).not.toContain('typed');
    expect(ur['tables.retry']).toBeDefined(); // the word stands in Urdu too
    away = false;
    await click(button(m.container, t('tables.retry')));
    expect(field('timeout').value).toBe('15');
    m.unmount();
    m = mount();
    away = down = true;
    await show();
    expect(m.container.querySelector('[name="timeout"]')).toBeNull();
    away = down = false;
    await act(async () => tell());
    await act(async () => {});
    expect(field('timeout').value).toBe('15');
  });

  it('what is not on the page stays as it is stored; a row keeps its id', async () => {
    const roti = { shortcut_id: 'S1', kind: 'order' as const, name_en: '4 roti', name_ur: '4 روٹی', icon: 'bread', item_id: 'I1', quantity: 4 };
    const calls = await render(wire({ enabled: true, saved: true, template: 'plain', highlights: [HIGHLIGHT], shortcuts: [roti] }));
    expect(save().disabled).toBe(true);
    setValue(field('shortcuts_en'), 'Four roti');
    setValue(field('timeout'), '20');
    await click(save());
    expect(sent(calls)[0]).toMatchObject({ template: 'plain', highlights: [HIGHLIGHT], choosing_timeout_min: 20, shortcuts: [{ ...roti, name_en: 'Four roti' }] });
    expect(save().disabled).toBe(true);
  });

  it('a word that is missing, minutes out of range: said, not sent; the cloud’s no is said too', async () => {
    const calls = await render(wire({ saved: true }), () => fail(409, 'CONFIG_STALE'));
    await click(button(m.container, t('table_qr.chips.add')));
    setValue(field('chips_en'), 'No onion');
    await click(save());
    expect(m.container.textContent).toContain(t('table_qr.err.words'));
    setValue(field('chips_ur'), 'پیاز نہیں');
    setValue(field('timeout'), '90');
    await click(save());
    expect(m.container.textContent).toContain(t('table_qr.err.timeout'));
    expect(sent(calls)).toEqual([]);
    setValue(field('timeout'), '10');
    await click(save());
    expect(sent(calls)).toHaveLength(1);
    expect(m.container.querySelector('.pos-banner')).not.toBeNull();
  });

  it('[02q B-2] a button that puts a dish in the order: the dish and how many; a weighed dish is not offered', async () => {
    const calls = await render(wire({ saved: true }), undefined, [{ item_id: 'I3', name: 'Karahi Full', variant_name: 'Full', requires_weighing: false }]);
    await click(button(m.container, t('table_qr.shortcuts.add')));
    setValue(field('shortcuts_en'), '4 roti');
    setValue(field('shortcuts_ur'), '4 روٹی');
    setValue(field('shortcut_kind'), 'order');
    await flush();
    expect([...field('shortcut_item').querySelectorAll('option')].map((o) => o.textContent)).toEqual([t('table_qr.dish_pick'), 'Roti', 'Karahi Full']);
    setValue(field('shortcut_quantity'), '4');
    await click(save());
    expect(m.container.textContent).toContain(t('table_qr.err.order'));
    const red = (name: string) => field(name).closest('.pos-field')!.classList.contains('pos-field--error');
    expect([red('shortcut_item'), red('shortcut_quantity')]).toEqual([true, false]);
    setValue(field('shortcut_item'), 'I1');
    setValue(field('shortcut_quantity'), '0'); // QA P6-6
    await click(save());
    expect([red('shortcut_item'), red('shortcut_quantity')]).toEqual([false, true]);
    setValue(field('shortcut_quantity'), '4');
    await click(save());
    expect(sent(calls)[0]!.shortcuts).toMatchObject([{ kind: 'order', name_en: '4 roti', item_id: 'I1', quantity: 4 }]);
  });

  it('QA P6-12: a one-tap button whose dish has left the menu: Save says which one, in red and under the finger', async () => {
    const calls = await render(wire({ enabled: true, saved: true, shortcuts: [{ shortcut_id: 'S1', kind: 'order', name_en: '3 raita', name_ur: '3 رائتہ', icon: '', item_id: 'GONE', quantity: 3 }] }));
    setValue(field('timeout'), '10');
    await click(save());
    expect(sent(calls)).toEqual([]);
    const at = field('shortcut_item');
    expect(document.activeElement).toBe(at);
    expect(at.closest('.pos-field--error')?.querySelector('.pos-field__error')?.textContent).toBe(t('table_qr.err.order'));
    setValue(at, 'I1');
    await click(save());
    expect(sent(calls)).toHaveLength(1);
  });

  it('QA P6-12 (the lead, 30 Dec): orders off always saves, a dish that has left the menu does not stop it', async () => {
    const calls = await render(wire({ enabled: true, saved: true, shortcuts: [{ shortcut_id: 'S1', kind: 'order', name_en: '3 raita', name_ur: '3 رائتہ', icon: '', item_id: 'GONE', quantity: 3 }] }));
    await click(m.container.querySelector<HTMLElement>('[data-part="main"] [role="switch"]')!);
    await click(save());
    expect(sent(calls)).toMatchObject([{ enabled: false, shortcuts: [{ item_id: 'GONE' }] }]);
  });

  it('[02q G-3, PR-4, PR-6] the dishes of the day with their hours, the categories that count, what is offered after the meal', async () => {
    const calls = await render(wire({ saved: true, best_seller_category_ids: ['C2'], repeat_category_ids: ['GONE'], after_meal_item_id: 'GONE' }));
    await flush();
    await click(button(m.container, t('table_qr.specials.add')));
    await click(save());
    expect(m.container.textContent).toContain(t('table_qr.err.special'));
    setValue(field('special_item'), 'I1');
    const tick = (id: string) => m.container.querySelector<HTMLButtonElement>(`[data-category="${id}"]`)!;
    expect(tick('popular:C2').getAttribute('aria-checked')).toBe('true');
    await click(tick('popular:C2'));
    await click(tick('popular:C1'));
    await click(tick('repeat:C1'));
    setValue(field('after_meal'), 'I1');
    await click(save());
    expect(sent(calls)[0]).toMatchObject({ highlights: [{ item_id: 'I1', windows: [] }], best_seller_category_ids: ['C1'], repeat_category_ids: ['C1'], after_meal_item_id: 'I1' });
  });

  it('QA P7-1: the categories stand in a row with space between them, as the other choices of the owner app', async () => {
    await render(wire({ saved: true }));
    await flush();
    for (const name of ['popular', 'repeat']) expect(m.container.querySelector(`[data-category="${name}:C1"]`)!.parentElement!.className).toBe('pos-row');
  });

  it('QA P7-2: a size is written once, as in the dish’s own name', async () => {
    await render(wire({ saved: true }), undefined, [{ item_id: 'I3', name: 'Chicken Karahi Full', variant_name: 'Full', requires_weighing: false }]);
    await flush();
    expect([...(field('after_meal') as unknown as HTMLSelectElement).options].map((o) => o.textContent)).toContain('Chicken Karahi Full');
  });

  it('[02q P-1] the look is chosen here', async () => {
    const calls = await render(wire({ saved: true }));
    setValue(field('template'), 'plain');
    await click(save());
    expect(sent(calls)[0]!.template).toBe('plain');
  });

  it('the switches go with it', async () => {
    const calls = await render(wire({ saved: true }));
    for (const name of ['enabled', 'show_promise'] as const) await click(toggle(name));
    await click(save());
    expect(sent(calls)[0]).toMatchObject({ enabled: true, show_promise: true, show_bill: true });
  });
});
