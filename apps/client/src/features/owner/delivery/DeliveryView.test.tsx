import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { fill } from '../../../i18n/en';
import { setLanguage, t } from '../../../i18n';
import { ur } from '../../../i18n/ur';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { DeliveryView } from './DeliveryView';

// ⚠️ 12 v1.4 §11 task 2b (01a v2.21 A-1): Restaurant → Delivery. The cloud routes are 12 task 2a's (tested in the
// cloud); the API is mocked here as the other owner views do. Rupees typed, paisa sent.
let m: Mounted;

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});

afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
});

const BR = 'BR1';
const SETTINGS = { branch_id: BR, saved: false, enabled: false, default_charge_minor: 0, float_max_minor: 200_000 };
const AREAS = [
  { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0, aliases: ['lake'] },
  { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: 100_000, is_active: true, sort: 1, aliases: [] },
];
const TAX_CLASSES = [
  { tax_class_id: 'TC1', name: 'Food', rate_bp: 1600, fiscal_category: null, archived_at: null },
  { tax_class_id: 'TC3', name: 'Old', rate_bp: 0, fiscal_category: null, archived_at: 5 },
];

interface Setup {
  settings?: object;
  rules?: unknown[];
  item?: unknown;
  onPut?: (call: Call) => Response | undefined;
}

async function render(o: Setup = {}) {
  const { api, calls } = fakeApi((call: Call) => {
    if (call.method === 'PUT') {
      const answer = o.onPut?.(call);
      if (answer !== undefined) return answer;
      const body = call.body as Record<string, unknown>;
      if (call.url.endsWith('/delivery-settings')) return ok({ settings: { ...SETTINGS, ...body, saved: true } });
      if (call.url.endsWith('/delivery-areas')) {
        const areas = (body['areas'] as Array<Record<string, unknown>>).map((a, i) => ({ area_id: a['area_id'] ?? `NEW${i}`, sort: i, ...a }));
        return ok({ branch_id: BR, areas });
      }
      if (call.url.endsWith('/delivery-charge-rules')) return ok({ branch_id: BR, rules: (body['rules'] as unknown[]).map((r, i) => ({ rule_id: `R${i}`, ...(r as object) })) });
      if (call.url.endsWith('/delivery/charge-item')) return ok({ charge_item: { item_id: 'IT1', category_id: 'delivery_charge', ...body } });
    }
    if (call.url.endsWith(`/branches/${BR}/delivery-settings`)) return ok({ settings: { ...SETTINGS, ...o.settings } });
    if (call.url.endsWith(`/branches/${BR}/delivery-areas`)) return ok({ branch_id: BR, areas: AREAS });
    if (call.url.endsWith(`/branches/${BR}/delivery-charge-rules`)) return ok({ branch_id: BR, rules: o.rules ?? [] });
    if (call.url.endsWith('/delivery/charge-item')) return ok({ charge_item: o.item ?? null });
    if (call.url.includes('/v1/admin/menu')) return ok({ can_edit_tenant: true, tax_classes: TAX_CLASSES, categories: [], items: [], variant_groups: [], next_cursor: null });
    throw new Error(`unexpected ${call.method} ${call.url}`);
  });
  await m.render(
    <GuardProvider>
      <DeliveryView api={api} branchId={BR} branchIds={[BR]} onBranch={() => {}} />
    </GuardProvider>,
  );
  return calls;
}

const part = (name: string) => m.container.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
const save = (name: string) => button(part(name), t('delivery.save'));
const field = (within: ParentNode, name: string, i = 0) => within.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)[i]!;
const puts = (calls: Call[]) => calls.filter((c) => c.method === 'PUT').map((c) => [c.url.replace(/^.*\/v1\/admin/, ''), c.body]);

describe('[12 v1.4 §11 2b] owner app — Restaurant → Delivery', () => {
  it('#/delivery is the delivery route; the page reads the four parts and shows them in rupees and minutes; Save waits for a change', async () => {
    expect(matchOwnerRoute('/delivery')).toEqual({ name: 'delivery' });
    const calls = await render();
    expect(calls.filter((c) => c.method === 'GET').map((c) => c.url.replace(/^.*\/v1\/admin/, '').split('?')[0])).toEqual([
      `/branches/${BR}/delivery-settings`,
      `/branches/${BR}/delivery-areas`,
      `/branches/${BR}/delivery-charge-rules`,
      '/delivery/charge-item',
      '/menu',
    ]);
    expect(field(part('settings'), 'float_max').value).toBe('2000');
    expect(field(part('areas'), 'area_name', 1).value).toBe('DHA');
    expect(field(part('areas'), 'area_minutes', 1).value).toBe('30');
    expect(field(part('areas'), 'area_min_order', 1).value).toBe('1000');
    expect(field(part('item'), 'item_name').value).toBe(t('delivery.item.default_name'));
    // an archived tax class is not offered
    expect([...part('item').querySelectorAll('option')].map((o) => o.textContent)).toEqual([t('delivery.item.tax_class_pick'), 'Food']);
    for (const p of ['settings', 'item', 'areas', 'rules']) expect(save(p).disabled, p).toBe(true);
  });

  it('settings: on + Rs 150 default → the whole document in paisa; a bad amount is marked and nothing is sent', async () => {
    const calls = await render();
    await click(part('settings').querySelector<HTMLButtonElement>('[role="switch"]')!);
    setValue(field(part('settings'), 'default_charge'), 'abc');
    await click(save('settings'));
    expect(puts(calls)).toEqual([]);
    expect(field(part('settings'), 'default_charge').closest('.pos-field')!.classList.contains('pos-field--error')).toBe(true);
    setValue(field(part('settings'), 'default_charge'), '150');
    await click(save('settings'));
    expect(puts(calls)).toEqual([[`/branches/${BR}/delivery-settings`, { enabled: true, default_charge_minor: 15_000, float_max_minor: 200_000, rider_app_enabled: false, door_card_enabled: false, rider_tracking_enabled: false, rider_online_enabled: false, branch_lat: null, branch_lng: null }]]); // ⚠️ 12r DP-1: + the card switch; S-1: + the map's
    expect(save('settings').disabled).toBe(true);
  });

  // ⚠️ 12r v0.12 §3.1a SW-1, SW-3 (12-Q71): off, the page is as it was before the rider app
  const APP_ON = { rider_app_enabled: true };
  it.each(['en', 'ur'] as const)('[12r SW-1] the rider app (%s): one switch with its sentence, off when the cloud does not say; what counts only with it shows only with it; saved both ways', async (lang) => {
    setLanguage(lang);
    const calls = await render();
    const names = () => [...part('settings').querySelectorAll('[role="switch"]')].map((s) => s.getAttribute('aria-label'));
    const app = () => part('settings').querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${t('delivery.settings.rider_app')}"]`)!;
    expect(app().getAttribute('aria-checked')).toBe('false');
    expect(part('settings').textContent).toContain(t('delivery.settings.rider_app_help'));
    expect(names()).toHaveLength(2);
    expect(field(part('settings'), 'branch_point')).toBeUndefined();
    await click(app());
    expect(names().slice(1)).toEqual(['rider_app', 'door_card', 'tracking', 'online'].map((k) => t(`delivery.settings.${k}` as 'delivery.settings.rider_app')));
    expect(field(part('settings'), 'branch_point').value).toBe('');
    await click(save('settings'));
    await click(app());
    expect(names()).toHaveLength(2);
    await click(save('settings'));
    expect(puts(calls).map(([, body]) => (body as { rider_app_enabled: boolean }).rider_app_enabled)).toEqual([true, false]);
  });

  // ⚠️ 12r v0.10 DP-1 (01a v2.28 S-1): one switch with one sentence, in the Settings part
  it.each(['en', 'ur'] as const)('[12r DP-1] card at the door (%s): a switch with its sentence; off when the cloud does not say; saved both ways', async (lang) => {
    setLanguage(lang);
    const calls = await render({ settings: APP_ON });
    const card = () => part('settings').querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${t('delivery.settings.door_card')}"]`)!;
    expect(card().getAttribute('aria-checked')).toBe('false');
    expect(part('settings').textContent).toContain(t('delivery.settings.door_card_help'));
    await click(card());
    expect(save('settings').disabled).toBe(false);
    await click(save('settings'));
    expect(save('settings').disabled).toBe(true);
    await click(card());
    await click(save('settings'));
    expect(puts(calls).map(([, body]) => (body as { door_card_enabled: boolean }).door_card_enabled)).toEqual([true, false]);
  });

  it('[12r DP-1] a stored "on" shows on', async () => {
    await render({ settings: { ...APP_ON, door_card_enabled: true } });
    expect([...part('settings').querySelectorAll('[role="switch"]')].map((s) => s.getAttribute('aria-checked'))).toEqual(['false', 'true', 'true', 'false', 'false']); // ⚠️ 12r S-1: + where riders are, riders online; SW-1: + the rider app
  });

  // ⚠️ 12r v0.10 S-1 (01a v2.29; GT-8, MP-3, RL-8; R21)
  const toggle = (key: 'tracking' | 'online') => part('settings').querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${t(`delivery.settings.${key}`)}"]`)!;
  const mapPart = (calls: Call[]) => puts(calls).map(([, b]) => { const { rider_tracking_enabled: tracking, rider_online_enabled: online, branch_lat: lat, branch_lng: lng } = b as Record<string, unknown>; return { tracking, online, lat, lng }; });

  it.each(['en', 'ur'] as const)('[12r S-1] the restaurant on the map, where riders are, riders online (%s): each with its sentence; off and empty when the cloud does not say; saved', async (lang) => {
    setLanguage(lang);
    const calls = await render({ settings: APP_ON });
    for (const key of ['point_help', 'tracking_help', 'online_help'] as const) expect(part('settings').textContent).toContain(t(`delivery.settings.${key}`));
    expect([toggle('tracking'), toggle('online')].map((x) => x.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    expect(field(part('settings'), 'branch_point').value).toBe('');
    setValue(field(part('settings'), 'branch_point'), ' 31.36984, 74.18512 ');
    await click(toggle('tracking'));
    await click(save('settings'));
    await click(toggle('online'));
    await click(save('settings'));
    await click(toggle('tracking'));
    setValue(field(part('settings'), 'branch_point'), '');
    await click(save('settings'));
    expect(mapPart(calls)).toEqual([
      { tracking: true, online: false, lat: 31.36984, lng: 74.18512 },
      { tracking: true, online: true, lat: 31.36984, lng: 74.18512 },
      { tracking: false, online: true, lat: null, lng: null },
    ]);
  });

  it('[12r GT-8] tracking without the point is not sent and says why; a point that does not parse is marked', async () => {
    const calls = await render({ settings: APP_ON });
    await click(toggle('tracking'));
    await click(save('settings'));
    expect(part('settings').textContent).toContain(t('delivery.err.point_first'));
    const marked = () => field(part('settings'), 'branch_point').closest('.pos-field')!.classList.contains('pos-field--error');
    expect(marked()).toBe(true);
    for (const text of ['31.36984', 'Lake City', '31.4, 74.2, 5', '91, 74', '31, 181', 'https://maps.app.goo.gl/x']) {
      setValue(field(part('settings'), 'branch_point'), text);
      await click(save('settings'));
      expect(marked(), text).toBe(true);
      expect(part('settings').textContent, text).toContain(t('delivery.err.check_field'));
    }
    expect(puts(calls)).toEqual([]);
  });

  it('[12r S-1] what is stored shows', async () => {
    await render({ settings: { ...APP_ON, branch_lat: 31.36984, branch_lng: 74.18512, rider_tracking_enabled: true, rider_online_enabled: true } });
    expect(field(part('settings'), 'branch_point').value).toBe('31.36984, 74.18512');
    expect([toggle('tracking'), toggle('online')].map((x) => x.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    expect(save('settings').disabled).toBe(true);
  });

  it('turning delivery on before the charge item is saved shows the cloud refusal', async () => {
    await render({ onPut: (c) => (c.url.endsWith('/delivery-settings') ? fail(422, 'DELIVERY_CHARGE_TAX_CLASS_REQUIRED') : undefined) });
    await click(part('settings').querySelector<HTMLButtonElement>('[role="switch"]')!);
    await click(save('settings'));
    expect(part('settings').textContent).toContain(t('errors.DELIVERY_CHARGE_TAX_CLASS_REQUIRED'));
  });

  it('charge item: a tax class is needed; name + class are PUT tenant-wide', async () => {
    const calls = await render();
    setValue(field(part('item'), 'item_name'), ' Delivery ');
    await click(save('item'));
    expect(puts(calls)).toEqual([]);
    setValue(part('item').querySelector<HTMLSelectElement>('[name="item_tax_class"]'), 'TC1');
    await click(save('item'));
    expect(puts(calls)).toEqual([['/delivery/charge-item', { name: 'Delivery', tax_class_id: 'TC1' }]]);
  });

  it('areas: a new area is sent without an id, minutes as ms, an empty smallest order as null; the cloud ids come back', async () => {
    const calls = await render();
    await click(button(part('areas'), t('delivery.areas.add')));
    setValue(field(part('areas'), 'area_name', 2), 'Bahria Town');
    setValue(field(part('areas'), 'area_minutes', 2), '45');
    await click(save('areas'));
    expect(puts(calls)).toEqual([
      [
        `/branches/${BR}/delivery-areas`,
        {
          areas: [
            { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, aliases: ['lake'] },
            { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: 100_000, is_active: true, aliases: [] },
            { name: 'Bahria Town', travel_ms: 2_700_000, min_order_minor: null, is_active: true, aliases: [] },
          ],
        },
      ],
    ]);
    // saved: the new area can now be picked in a rule
    await click(button(part('rules'), t('delivery.rules.add')));
    expect([...part('rules').querySelectorAll<HTMLSelectElement>('[name="rule_area"]')[0]!.options].map((o) => o.textContent)).toEqual([
      t('delivery.rules.any_area'),
      'Lake City',
      'DHA',
      'Bahria Town',
    ]);
  });

  // ⚠️ 12 v1.5 DR-4 (01a v2.22; QA 2026-12-20: the page had no field for them): other names an area goes by, which the
  // order screen's area search finds ("clock" → Old Town). ≤ 5 per area, 1 – 40 letters, no repeat in any case.
  it('[12 v1.5 DR-4] nicknames: the stored ones show; add (button or Enter) and remove; Save sends each area\'s list', async () => {
    const calls = await render();
    const row0 = part('areas').querySelector<HTMLElement>('[data-area-row="0"]')!;
    expect([...row0.querySelectorAll('[data-alias]')].map((c) => c.getAttribute('data-alias'))).toEqual(['lake']);
    setValue(field(part('areas'), 'area_alias', 0), '  Lake City Phase 2 ');
    await click(button(row0, t('delivery.areas.alias_add')));
    setValue(field(part('areas'), 'area_alias', 1), 'Defence');
    await act(async () => {
      field(part('areas'), 'area_alias', 1).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await click(row0.querySelector<HTMLButtonElement>(`[aria-label="${fill(t('delivery.areas.alias_remove_n'), { alias: 'lake' })}"]`)!);
    await click(save('areas'));
    expect(puts(calls)).toEqual([
      [
        `/branches/${BR}/delivery-areas`,
        {
          areas: [
            { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, aliases: ['Lake City Phase 2'] },
            { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: 100_000, is_active: true, aliases: ['Defence'] },
          ],
        },
      ],
    ]);
  });

  it('[12 v1.5 DR-4] nicknames: a repeat in any case, over 40 letters or a 6th is refused with its reason; nothing is added', async () => {
    await render();
    const row0 = () => part('areas').querySelector<HTMLElement>('[data-area-row="0"]')!;
    const add = async (text: string) => {
      setValue(field(part('areas'), 'area_alias', 0), text);
      await click(button(row0(), t('delivery.areas.alias_add')));
    };
    const chips = () => [...row0().querySelectorAll('[data-alias]')].map((c) => c.getAttribute('data-alias'));
    await add('LAKE');
    expect(row0().textContent).toContain(t('delivery.areas.alias_repeat'));
    await add('x'.repeat(41));
    expect(row0().textContent).toContain(t('delivery.areas.alias_long'));
    expect(chips()).toEqual(['lake']);
    for (const a of ['b', 'c', 'd', 'e']) await add(a);
    expect(chips()).toEqual(['lake', 'b', 'c', 'd', 'e']);
    expect(button(row0(), t('delivery.areas.alias_add')).disabled).toBe(true);
    expect(row0().textContent).toContain(t('delivery.areas.alias_full'));
  });

  it('[12 v1.5 DR-4] nicknames: the cloud refusal text shows under Areas', async () => {
    await render({ onPut: (c) => (c.url.endsWith('/delivery-areas') ? fail(400, 'VALIDATION_FAILED', { path: 'areas.0.aliases' }) : undefined) });
    const row0 = part('areas').querySelector<HTMLElement>('[data-area-row="0"]')!;
    setValue(field(part('areas'), 'area_alias', 0), 'Phase 2');
    await click(button(row0, t('delivery.areas.alias_add')));
    await click(save('areas'));
    expect(part('areas').querySelector('.pos-banner')).not.toBeNull();
  });

  it("rules: the owner's example — Lake City from Rs 2,000 free, Lake City Rs 100, any area Rs 200 — saved in order; Try it runs the hub's rule", async () => {
    const calls = await render();
    const add = () => click(button(part('rules'), t('delivery.rules.add')));
    const sel = (i: number) => part('rules').querySelectorAll<HTMLSelectElement>('[name="rule_area"]')[i]!;
    await add();
    await add();
    await add();
    // typed in the wrong order, then moved: any area 200 first, Lake City 100, Lake City from 2,000 free
    setValue(field(part('rules'), 'rule_charge', 0), '200');
    setValue(sel(1), 'A1');
    setValue(field(part('rules'), 'rule_charge', 1), '100');
    setValue(sel(2), 'A1');
    setValue(field(part('rules'), 'rule_min', 2), '2,000');
    setValue(field(part('rules'), 'rule_charge', 2), '0');
    const row = (i: number) => part('rules').querySelector<HTMLElement>(`[data-rule-row="${i}"]`)!;
    await click(row(0).querySelector<HTMLButtonElement>(`[aria-label="${t('delivery.rules.down')}"]`)!);
    await click(row(1).querySelector<HTMLButtonElement>(`[aria-label="${t('delivery.rules.down')}"]`)!);
    await click(row(0).querySelector<HTMLButtonElement>(`[aria-label="${t('delivery.rules.down')}"]`)!);

    const tryIt = async (area: string, amount: string) => {
      setValue(part('rules').querySelector<HTMLSelectElement>('[name="try_area"]'), area);
      setValue(field(part('rules'), 'try_amount'), amount);
      await click(part('rules'));
      return part('rules').querySelector('[data-try-result]')!.textContent;
    };
    expect(await tryIt('A1', '2500')).toBe(t('delivery.try.free'));
    expect(await tryIt('A1', '1200')).toBe(fill(t('delivery.try.charge'), { amount: '100' }));
    expect(await tryIt('A2', '1200')).toBe(fill(t('delivery.try.charge'), { amount: '200' }));

    await click(save('rules'));
    expect(puts(calls)).toEqual([
      [
        `/branches/${BR}/delivery-charge-rules`,
        {
          rules: [
            { area_id: 'A1', min_amount_minor: 200_000, max_amount_minor: null, charge_minor: 0 },
            { area_id: 'A1', min_amount_minor: null, max_amount_minor: null, charge_minor: 10_000 },
            { area_id: null, min_amount_minor: null, max_amount_minor: null, charge_minor: 20_000 },
          ],
        },
      ],
    ]);
  });

  // 12 delivery QA ui (owner QA 2026-12-20, bugs 1, 2; 12 v1.6 §8 owner Delivery): a rule is one aligned row (the
  // `pos-rulerow` grid), and the buttons that move it in the stacked list draw up / down arrows, not left / right
  it('a rule is one aligned row; Move up / Move down draw up and down arrows', async () => {
    await render({ rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: null, charge_minor: 25_000 }] });
    const row = part('rules').querySelector<HTMLElement>('[data-rule-row="0"]')!;
    expect(row.classList.contains('pos-rulerow')).toBe(true);
    const d = (label: string) => row.querySelector(`[aria-label="${label}"] path`)!.getAttribute('d');
    expect(d(t('delivery.rules.up'))).toBe('M6 14.5l6-6 6 6');
    expect(d(t('delivery.rules.down'))).toBe('M6 9.5l6 6 6-6');
  });

  it('a rule whose "below" is not above its "from" is marked, nothing sent; stored rules load in their order', async () => {
    const calls = await render({ rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: 150_000, charge_minor: 25_000 }] });
    expect(field(part('rules'), 'rule_max').value).toBe('1500');
    expect(field(part('rules'), 'rule_charge').value).toBe('250');
    setValue(field(part('rules'), 'rule_min'), '1500');
    await click(save('rules'));
    expect(puts(calls)).toEqual([]);
    expect(field(part('rules'), 'rule_max').closest('.pos-field')!.classList.contains('pos-field--error')).toBe(true);
  });

  it('Urdu: the page texts have Urdu', () => {
    for (const k of ['delivery.title', 'delivery.rules.help', 'delivery.try.free', 'owner.nav.delivery', 'delivery.areas.aliases', 'delivery.areas.alias_add', 'delivery.areas.alias_repeat', 'delivery.areas.alias_long', 'delivery.areas.alias_full', 'delivery.areas.alias_remove_n'] as const) expect(ur[k], k).toBeTruthy();
  });
});
