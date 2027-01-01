import { BRANCH_ENGINE_SETTING_KEYS } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en, fill } from '../../../i18n/en';
import { setLanguage, t } from '../../../i18n';
import { ur } from '../../../i18n/ur';
import todo08c from '../../../../../../docs/design/handoff/08c/urdu-todo.md?raw';
import todo08d from '../../../../../../docs/design/handoff/08d/urdu-todo.md?raw';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { BranchSettings } from './BranchSettings';

let m: Mounted;

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});

afterEach(() => {
  m.unmount();
  sessionStorage.clear();
});

const STORED = {
  branch_id: 'B1',
  name: 'Gulberg',
  status: 'active',
  hub_last_seen_at: null,
  hub_synced_at: null,
  tax_enabled: false,
  day_stale_after_hours: 16,
  day_min_gap_hours: 4,
  business_day_end_local_ms: 14_400_000,
  takeaway_slip_on_send: true,
  // 01a A-12 defaults.
  weight_dine_in_pct: 100,
  weight_takeaway_pct: 200,
  weight_delivery_pct: 200,
  weight_parking_pct: 200,
  weight_follow_up_pct: 300,
  promise_padding_dine_in_ms: 180_000,
  promise_padding_takeaway_ms: 180_000,
  promise_padding_delivery_ms: 180_000,
  promise_padding_parking_ms: 180_000,
  slip_threshold_ms: 120_000,
  slip_escalate_ms: 120_000,
  cascade_step_ms: 60_000,
  min_gain_ms: 60_000,
  table_lock_ttl_ms: 600_000,
  returns_boost: true,
  order_abandon_ms: 14_400_000,
  // 01a v2.3 A-1 (02b): the ordering settings and the comp chips.
  queue_auto_send_max_ms: 14_400_000,
  zone_undo_ms: 300_000,
  slow_item_threshold_ms: 900_000,
  comp_reason_chips: ['Late', 'Wrong item', 'Quality', 'Guest', 'Other'],
  // ⚠️ 08c (01a row A-1, 01b B-1): one kind per chip, index-aligned; the cloud wire always carries it.
  comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp', 'other'],
  // 03b v1.0.2 §4.5 A-1 / B-2 (01a v2.4.2): writable on the owner page; 180 000 on rows existing at 0012.
  served_estimate_ms: 180_000,
  ready_window_ms: 60_000,
  kds_offline_ms: 30_000,
  show_part_times_to_customers: true, // ⚠️ 01a v2.7.3 §8.1 PT-4 (STAB-5): a switch, not a box
  max_delay_default_ms: 300_000, // ⚠️ 01a v2.7.5 §8.1 MD-6 (STAB-7): a box in minutes and a "No limit" switch
  // [08d C-1 UI] (01a A-1, 01b B-2): the daily sheet's variance limits, the cloud defaults 300 bp / 50 000 minor
  inventory_variance_pct_bp: 300,
  inventory_variance_value_minor: 50_000,
  receipt_price_alert_bp: 500, // ⚠️ 08 v1.4.9 E6-20: 5 %
  inventory_count_at_close: 'warn', // ⚠️ 08 v1.4.7 E4-12: two choices, not a box
  order_approval_over_minor: null, // 15 v0.3 O-10: two choices and a box of its own
  receive_prefilled: false, // 15 v0.3 O-18a: two choices of their own
  // ⚠️ 03b v1.0.46 KR3-18 / KR3-20 (01a v2.17 A-4, 01b v1.19 B-3): the Pass's dish-late percent, buzz and sound
  dish_late_pct: 125, // ⚠️ 03b v1.0.55 KR4-3: was 150
  pass_vibrate: true,
  pass_sound: false,
  version: 'v1',
};

async function render(onPatch?: (call: Call) => Response | undefined, stored: object = STORED) {
  const { api, calls } = fakeApi((call: Call) => {
    if (call.method === 'GET') return ok({ branch: stored });
    const answer = onPatch?.(call);
    if (answer !== undefined) return answer;
    return ok({ branch: { ...STORED, ...(call.body as object), version: 'v2' } });
  });
  await m.render(
    <GuardProvider>
      <BranchSettings api={api} branchId="B1" />
    </GuardProvider>,
  );
  return calls;
}

const field = (name: string) => m.container.querySelector<HTMLInputElement>(`input[name="${name}"]`);

describe('[01b §8] branch settings', () => {
  it('[01b §8] settings form keeps stale > gap before sending', async () => {
    const calls = await render();
    setValue(field('day_stale_after_hours'), '10');
    setValue(field('day_min_gap_hours'), '10');
    await click(button(m.container, t('branches.save_settings')));
    expect(m.container.textContent).toContain(fill(t('branches.gap_not_less'), { n: '10' }));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);

    setValue(field('day_stale_after_hours'), '60');
    setValue(field('day_min_gap_hours'), '4');
    await click(button(m.container, t('branches.save_settings')));
    expect(m.container.textContent).toContain(t('branches.stale_range'));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);

    // Only what changed is sent.
    setValue(field('day_stale_after_hours'), '10');
    await click(m.container.querySelector<HTMLButtonElement>('[role="switch"]')!);
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: '/v1/admin/branches/B1/settings',
      body: { expected_version: 'v1', tax_enabled: true, day_stale_after_hours: 10 },
    });
    expect(m.container.textContent).toContain(fill(t('branches.settings_saved'), { name: 'Gulberg' }));

    // B23: the next save sends the version the last save answered.
    setValue(field('day_stale_after_hours'), '11');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)).toMatchObject({ body: { expected_version: 'v2', day_stale_after_hours: 11 } });
  });

  it('[01b §8, S50 c] phone: the back arrow asks before dropping changes', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 760px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      window.location.hash = '#/branches/B1/settings';
      await render();
      const back = m.container.querySelector<HTMLAnchorElement>(`a[aria-label="${t('branches.back')}"]`)!;
      expect(back.textContent).toBe('');
      setValue(m.container.querySelector<HTMLInputElement>('input[name="day_stale_after_hours"]'), '20');
      await click(back);
      expect(window.location.hash).toBe('#/branches/B1/settings');
      const dialog = m.container.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog.textContent).toContain(t('discard.keep'));
      await click(button(dialog, t('discard.discard')));
      expect(window.location.hash).toBe('#/branches');
    } finally {
      vi.unstubAllGlobals();
      window.location.hash = '';
    }
  });

  // 01a §8.1 A-12, 01b B-6: the "Kitchen timing" group.
  it('[01a A-12] kitchen timing shows every engine field with its stored value, in minutes or percent', async () => {
    await render();
    const group = m.container.querySelector<HTMLElement>('[data-group="kitchen-timing"]')!;
    expect(group.textContent).toContain(t('branches.timing'));
    const names = [...group.querySelectorAll<HTMLInputElement>('input[name]')].map((i) => i.name);
    const ordering = ['queue_auto_send_max_ms', 'zone_undo_ms', 'slow_item_threshold_ms'];
    expect(names.sort()).toEqual(
      // ⚠️ 01a v2.7.3 §8.1 PT-4 (STAB-5): show_part_times_to_customers is a switch, like returns_boost
      // [08c B-1] (AD-20): comp_reason_chip_kinds is on the settings wire; its "Kind" select per chip is u1's (01a A-1), not a number input
      // [08d cl1] (B-2): the two variance thresholds are on the settings wire; shown on the branch settings page (u0), not here
      // ⚠️ 03b v1.0.46 KR3-20 (01a v2.17 A-4): pass_vibrate and pass_sound are switches; dish_late_pct a percent box
      [...new Set([...BRANCH_ENGINE_SETTING_KEYS, ...ordering])].filter((k) => k !== 'receipt_price_alert_bp' && k !== 'order_approval_over_minor' && k !== 'receive_prefilled' && k !== 'returns_boost' && k !== 'comp_reason_chips' && k !== 'comp_reason_chip_kinds' && k !== 'show_part_times_to_customers' && k !== 'takeaway_slip_on_send' && k !== 'inventory_variance_pct_bp' && k !== 'inventory_variance_value_minor' && k !== 'inventory_count_at_close' && k !== 'pass_vibrate' && k !== 'pass_sound').sort(),
    );
    const value = (name: string) => group.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value;
    expect(value('weight_follow_up_pct')).toBe('300');
    expect(value('promise_padding_parking_ms')).toBe('3');
    expect(value('slip_threshold_ms')).toBe('2');
    expect(value('cascade_step_ms')).toBe('1');
    expect(value('table_lock_ttl_ms')).toBe('10');
    expect(value('order_abandon_ms')).toBe('240');
    expect(value('dish_late_pct')).toBe('125');
    expect(group.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('[01a A-12] kitchen timing sends only the changed fields, minutes as ms, with expected_version', async () => {
    const calls = await render();
    setValue(field('promise_padding_dine_in_ms'), '4');
    setValue(field('weight_delivery_pct'), '250');
    setValue(field('cascade_step_ms'), '0.25');
    await click(m.container.querySelector<HTMLButtonElement>('[data-group="kitchen-timing"] [role="switch"]')!);
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      url: '/v1/admin/branches/B1/settings',
      body: { expected_version: 'v1', promise_padding_dine_in_ms: 240_000, weight_delivery_pct: 250, cascade_step_ms: 15_000, returns_boost: false },
    });
    expect(Object.keys(calls.find((c) => c.method === 'PATCH')!.body as object).sort()).toEqual(
      ['cascade_step_ms', 'expected_version', 'promise_padding_dine_in_ms', 'returns_boost', 'weight_delivery_pct'],
    );
  });

  it('[01a v2.7.3 #201] the part-times switch shows the stored value and sends only a change (STAB-5)', async () => {
    const calls = await render();
    const sw = m.container.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${t('branches.timing.part_times')}"]`)!;
    expect(sw.getAttribute('aria-checked')).toBe('true');
    await click(sw);
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', show_part_times_to_customers: false });
  });

  // ⚠️ 03b v1.0.46 KR3-18 / KR3-20 (01a v2.17 A-4, 01b v1.19 B-3): dish late at 150 %, buzz on, sound off; only a change is sent
  it('[01a v2.17 A-4] the Pass settings: dish late percent, buzz and sound show the stored values and send only a change', async () => {
    const calls = await render();
    const sw = (key: string) => m.container.querySelector<HTMLButtonElement>(`[data-field="${key}"] [role="switch"]`)!;
    expect(field('dish_late_pct')!.value).toBe('125');
    expect(sw('pass_vibrate').getAttribute('aria-checked')).toBe('true');
    expect(sw('pass_sound').getAttribute('aria-checked')).toBe('false');
    setValue(field('dish_late_pct'), '100');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH'), '100 % is under the 110 floor').toEqual([]);
    setValue(field('dish_late_pct'), '200');
    await click(sw('pass_sound'));
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: 'v1', dish_late_pct: 200, pass_sound: true });
  });

  // 01a v2.7.5 §8.1 MD-6, #205 (STAB-7; re-review F-1): Default max delay, 1–30 minutes, or "No limit" (null).
  const noLimit = () => m.container.querySelector<HTMLButtonElement>(`[data-field="max_delay_default_ms"] [role="switch"]`)!;

  it('[01a v2.7.5 #205] default max delay: shows 5 min; 10 is sent as 600 000; 30 is accepted, 0 and 31 refused (STAB-7)', async () => {
    const calls = await render();
    expect(field('max_delay_default_ms')!.value).toBe('5');
    expect(noLimit().getAttribute('aria-checked')).toBe('false');
    expect(m.container.querySelector('[data-field="max_delay_default_ms"]')!.textContent).toContain(t('timing.max_delay_no_limit'));
    for (const typed of ['0', '31']) {
      setValue(field('max_delay_default_ms'), typed);
      await click(button(m.container, t('branches.save_settings')));
      expect(calls.filter((c) => c.method === 'PATCH'), typed).toEqual([]);
    }
    setValue(field('max_delay_default_ms'), '30');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ expected_version: 'v1', max_delay_default_ms: 1_800_000 });
  });

  it('[01a v2.7.5 #205] default max delay: "No limit" is sent as null; a stored null shows the switch on (STAB-7)', async () => {
    const calls = await render();
    setValue(field('max_delay_default_ms'), '10');
    await click(noLimit());
    expect(noLimit().getAttribute('aria-checked')).toBe('true');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ expected_version: 'v1', max_delay_default_ms: null });
  });

  it('[01a v2.7.5 #205] a stored null default max delay reads "No limit"; turning it off sends the typed minutes (STAB-7)', async () => {
    const calls = await render(undefined, { ...STORED, max_delay_default_ms: null });
    expect(noLimit().getAttribute('aria-checked')).toBe('true');
    expect(field('max_delay_default_ms')!.disabled).toBe(true);
    await click(noLimit());
    setValue(field('max_delay_default_ms'), '10');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ expected_version: 'v1', max_delay_default_ms: 600_000 });
  });

  // 03b §4.5 B-2 (owner ruling (a), 2026-11-11): Ready window, KDS offline, Served estimate (1–30 min or Off).
  const servedSwitch = () => m.container.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${t('branches.timing.served_estimate_switch')}"]`)!;

  // 03b v1.0.3 §4.5 A-2 (01a v2.4.3, owner ruling P15-1 (a), 2026-11-11): Ready window and KDS offline are typed
  // in seconds; Served estimate stays in minutes. The wire stays ms.
  it('[03b §4.5 A-2] kitchen screens: Ready window and KDS offline show seconds, Served estimate minutes; changes are sent as ms', async () => {
    const calls = await render();
    const group = m.container.querySelector<HTMLElement>('[data-group="kitchen-timing"]')!;
    expect(group.textContent).toContain(t('branches.timing.kds'));
    expect(field('ready_window_ms')!.value).toBe('60');
    expect(field('kds_offline_ms')!.value).toBe('30');
    expect(field('served_estimate_ms')!.value).toBe('3');
    const unit = (name: string) => field(name)!.parentElement!.querySelector('span')!.textContent;
    expect(unit('ready_window_ms')).toBe(t('branches.timing.unit_sec'));
    expect(unit('kds_offline_ms')).toBe(t('branches.timing.unit_sec'));
    expect(unit('served_estimate_ms')).toBe(t('branches.timing.unit_min'));
    expect(servedSwitch().getAttribute('aria-checked')).toBe('true');
    setValue(field('ready_window_ms'), '90');
    setValue(field('kds_offline_ms'), '15');
    setValue(field('served_estimate_ms'), '5');
    await click(button(m.container, t('branches.save_settings')));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toEqual({ expected_version: 'v1', ready_window_ms: 90_000, kds_offline_ms: 15_000, served_estimate_ms: 300_000 });
  });

  it.each([
    ['ready_window_ms', '15', 15_000],
    ['ready_window_ms', '300', 300_000],
    ['kds_offline_ms', '10', 10_000],
    ['kds_offline_ms', '300', 300_000],
  ])('[03b §4.5 A-2] %s = %s s is accepted and sent as %d ms', async (name, typed, ms) => {
    const calls = await render();
    setValue(field(name), typed);
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ expected_version: 'v1', [name]: ms });
  });

  it('[03b §4.5 B-2] served estimate Off sends null; the box is not checked while Off', async () => {
    const calls = await render();
    await click(servedSwitch());
    expect(servedSwitch().getAttribute('aria-checked')).toBe('false');
    expect(field('served_estimate_ms')!.disabled).toBe(true);
    setValue(field('served_estimate_ms'), '99');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ expected_version: 'v1', served_estimate_ms: null });
  });

  it('[03b §4.5 B-2] served estimate stored Off: the switch is off; On with a value sends it', async () => {
    const calls = await render(undefined, { ...STORED, served_estimate_ms: null });
    expect(servedSwitch().getAttribute('aria-checked')).toBe('false');
    expect(field('served_estimate_ms')!.disabled).toBe(true);
    await click(servedSwitch());
    setValue(field('served_estimate_ms'), '2');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ expected_version: 'v1', served_estimate_ms: 120_000 });
  });

  it.each([
    ['ready_window_ms', '14', '15', '300'],
    ['ready_window_ms', '301', '15', '300'],
    ['ready_window_ms', '15.5', '15', '300'],
    ['kds_offline_ms', '9', '10', '300'],
    ['kds_offline_ms', '301', '10', '300'],
    ['kds_offline_ms', '0.5', '10', '300'],
  ])('[03b §4.5 A-2] %s = %s s is refused before sending, with a seconds range (%s to %s)', async (name, typed, min, max) => {
    const calls = await render();
    setValue(field(name), typed);
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(field(name)!.closest('.pos-field')!.textContent).toContain(fill(t('branches.timing_seconds_range'), { min, max }));
  });

  it.each([
    ['served_estimate_ms', '0.99', '1', '30'],
    ['served_estimate_ms', '30.01', '1', '30'],
  ])('[03b §4.5 B-2] %s = %s min is refused before sending (%s to %s)', async (name, typed, min, max) => {
    const calls = await render();
    setValue(field(name), typed);
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(m.container.textContent).toContain(fill(t('branches.timing_minutes_range'), { min, max }));
  });

  it('[01a A-12] kitchen timing refuses a value outside the range before sending', async () => {
    const calls = await render();
    setValue(field('slip_escalate_ms'), '0.25');
    setValue(field('weight_dine_in_pct'), '5');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(m.container.textContent).toContain(fill(t('branches.timing_minutes_range'), { min: '0.5', max: '30' }));
    expect(m.container.textContent).toContain(fill(t('branches.timing_pct_range'), { min: '10', max: '1000' }));
  });

  describe('[01a v2.1 §8.1] Save is in the bar over a long page, so its answer is brought into view', () => {
    let seen: Element[];
    beforeEach(() => {
      seen = [];
      (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = function (this: Element) {
        seen.push(this);
      };
    });
    afterEach(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    it('Changed elsewhere', async () => {
      await render((call) => (call.method === 'PATCH' ? fail(409, 'CONFIG_STALE') : undefined));
      setValue(field('min_gain_ms'), '2');
      await click(button(m.container, t('branches.save_settings')));
      expect(seen.at(-1)).toBe(m.container.querySelector('[data-stale]'));
    });

    it('Settings saved', async () => {
      await render();
      setValue(field('min_gain_ms'), '2');
      await click(button(m.container, t('branches.save_settings')));
      expect(seen.at(-1)?.textContent).toContain(fill(t('branches.settings_saved'), { name: 'Gulberg' }));
    });

    it('a box out of range', async () => {
      await render();
      setValue(field('cascade_step_ms'), '0.1');
      await click(button(m.container, t('branches.save_settings')));
      expect(seen.at(-1)).toBe(field('cascade_step_ms')!.closest('label'));
    });
  });

  it('[01a v2.1 §8.1; A-12] at phone width the timing boxes are one column: three crushed them to 32 px, hiding the value', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 760px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    await render();
    const group = m.container.querySelector('[data-group="kitchen-timing"]')!;
    expect(group.querySelector('input[name="min_gain_ms"]')).not.toBeNull();
    expect(group.querySelector('.pos-grid--3')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('[01a v2.1 §8.1; A-12] on a laptop they stay three across', async () => {
    await render();
    // 03b §4.5 B-2: + the kitchen screens group → 5.
    expect(m.container.querySelectorAll('[data-group="kitchen-timing"] .pos-grid--3').length).toBe(5);
  });

  it('[01b B23] a stale version shows Changed elsewhere, keeps the draft, and Reload reads the branch again', async () => {
    const calls = await render((call) => (call.method === 'PATCH' ? fail(409, 'CONFIG_STALE') : undefined));
    setValue(field('min_gain_ms'), '2');
    await click(button(m.container, t('branches.save_settings')));
    expect(m.container.textContent).toContain(t('stale.title'));
    expect(field('min_gain_ms')!.value).toBe('2');
    expect(button(m.container, t('branches.save_settings')).disabled).toBe(true);
    const gets = calls.filter((c) => c.method === 'GET').length;
    await click(button(m.container, t('stale.reload')));
    expect(calls.filter((c) => c.method === 'GET').length).toBe(gets + 1);
    expect(m.container.textContent).not.toContain(t('stale.title'));
    expect(field('min_gain_ms')!.value).toBe('1');
  });

  // 01a v2.3 §5.2a (02b A-1): three ordering times in minutes, the comp reason chips as a list.
  it('[01a #193 client] settings form shows and sends the four settings and the chips', async () => {
    const calls = await render();
    const group = m.container.querySelector<HTMLElement>('[data-group="kitchen-timing"]')!;
    const value = (name: string) => group.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value;
    expect(value('queue_auto_send_max_ms')).toBe('240');
    expect(value('zone_undo_ms')).toBe('5');
    expect(value('slow_item_threshold_ms')).toBe('15');
    // served_estimate_ms has its own box since 03b B-2 (tests above).
    const chips = () => [...m.container.querySelectorAll<HTMLInputElement>('[data-group="comp-chips"] input[name="comp_reason_chips"]')].map((i) => i.value);
    expect(chips()).toEqual(['Late', 'Wrong item', 'Quality', 'Guest', 'Other']);

    setValue(field('queue_auto_send_max_ms'), '120');
    setValue(field('zone_undo_ms'), '2');
    setValue(field('slow_item_threshold_ms'), '25');
    const chipBox = (i: number) => m.container.querySelectorAll<HTMLInputElement>('[data-group="comp-chips"] input[name="comp_reason_chips"]')[i];
    setValue(chipBox(0), 'Slow');
    await click(m.container.querySelectorAll<HTMLButtonElement>('[data-group="comp-chips"] [data-chip-remove]')[3]!);
    await click(button(m.container, t('branches.chips.add')));
    setValue(chipBox(4), 'Spilled');
    await click(button(m.container, t('branches.save_settings')));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.body).toEqual({
      expected_version: 'v1',
      queue_auto_send_max_ms: 7_200_000,
      zone_undo_ms: 120_000,
      slow_item_threshold_ms: 1_500_000,
      comp_reason_chips: ['Slow', 'Wrong item', 'Quality', 'Other', 'Spilled'],
      // ⚠️ 08c (01a row A-1, 01b B-1): the kinds go with the chips; the removed chip's kind goes with it, a new chip is 'other'
      comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'remake_quality', 'other', 'other'],
    });
  });

  it('[01a #193 client] a time or a chip outside its range is refused before sending; unchanged chips are not sent', async () => {
    const calls = await render();
    setValue(field('queue_auto_send_max_ms'), '30');
    setValue(field('zone_undo_ms'), '31');
    setValue(field('slow_item_threshold_ms'), '0.5');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(m.container.textContent).toContain(fill(t('branches.timing_minutes_range'), { min: '60', max: '1440' }));
    expect(m.container.textContent).toContain(fill(t('branches.timing_minutes_range'), { min: '0', max: '30' }));
    expect(m.container.textContent).toContain(fill(t('branches.timing_minutes_range'), { min: '1', max: '120' }));

    setValue(field('queue_auto_send_max_ms'), '240');
    setValue(field('zone_undo_ms'), '5');
    setValue(field('slow_item_threshold_ms'), '15');
    const first = m.container.querySelector<HTMLInputElement>('[data-group="comp-chips"] input[name="comp_reason_chips"]');
    setValue(first, 'x'.repeat(31));
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(m.container.textContent).toContain(fill(t('branches.chips.range'), { max: '30', n: '10' }));

    setValue(first, 'Late');
    setValue(field('min_gain_ms'), '2');
    await click(button(m.container, t('branches.save_settings')));
    expect(Object.keys(calls.find((c) => c.method === 'PATCH')!.body as object).sort()).toEqual(['expected_version', 'min_gain_ms']);
  });

  it('[01a AD-19] the form refuses two chips that differ only in case, with an inline message, and sends nothing', async () => {
    const calls = await render();
    const boxes = () => m.container.querySelectorAll<HTMLInputElement>('[data-group="comp-chips"] input[name="comp_reason_chips"]');
    setValue(boxes()[1], 'late');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(m.container.querySelector('[data-group="comp-chips"]')?.textContent).toContain(t('branches.chips.duplicate'));
    expect(t('branches.chips_help')).not.toContain('note');
  });
});


// 08 v1.4 Part C §8 item 1, row A-1 (01a v2.16 §8.1), 01b B-1: a "Kind" select per chip, saved with the chips.
describe('[08c #34] comp reason kinds (owner half)', () => {
  const KINDS = ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal', 'other'];
  const LABELS = ['Guest (free)', 'Remake / quality', 'Staff meal', 'Owner meal', 'Other'];
  const selects = () => [...m.container.querySelectorAll<HTMLSelectElement>('[data-group="comp-chips"] select[name="comp_reason_chip_kinds"]')];
  const chipBox = (i: number) => m.container.querySelectorAll<HTMLInputElement>('[data-group="comp-chips"] input[name="comp_reason_chips"]')[i];

  afterEach(() => setLanguage('en'));

  it('[08c #34] every chip row has a Kind select with the five A-1 labels, showing the stored kind', async () => {
    await render();
    expect(selects()).toHaveLength(5);
    for (const select of selects()) {
      expect([...select.options].map((o) => o.value)).toEqual(KINDS);
      expect([...select.options].map((o) => o.textContent)).toEqual(LABELS);
    }
    expect(selects().map((s) => s.value)).toEqual(['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp', 'other']);
    expect(selects()[2]!.getAttribute('aria-label')).toBe(fill(t('branches.chips.kind_n'), { n: '3' }));
  });

  it('[08c #34] a kind change alone sends the chips and the kinds together, of equal length', async () => {
    const calls = await render();
    setValue(selects()[3], 'owner_meal');
    await click(button(m.container, t('branches.save_settings')));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, string[]>;
    expect(body).toEqual({
      expected_version: 'v1',
      comp_reason_chips: ['Late', 'Wrong item', 'Quality', 'Guest', 'Other'],
      comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'remake_quality', 'owner_meal', 'other'],
    });
    expect(body['comp_reason_chip_kinds']).toHaveLength(body['comp_reason_chips']!.length);
  });

  it('[08c #34] an added chip defaults to Other; removing a chip removes its kind; both arrays saved together', async () => {
    const calls = await render();
    await click(m.container.querySelectorAll<HTMLButtonElement>('[data-group="comp-chips"] [data-chip-remove]')[0]!);
    expect(selects().map((s) => s.value)).toEqual(['remake_quality', 'remake_quality', 'guest_comp', 'other']);
    await click(button(m.container, t('branches.chips.add')));
    expect(selects()[4]!.value).toBe('other');
    setValue(chipBox(4), 'Family');
    setValue(selects()[4], 'staff_meal');
    await click(button(m.container, t('branches.save_settings')));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, string[]>;
    expect(body['comp_reason_chips']).toEqual(['Wrong item', 'Quality', 'Guest', 'Other', 'Family']);
    expect(body['comp_reason_chip_kinds']).toEqual(['remake_quality', 'remake_quality', 'guest_comp', 'other', 'staff_meal']);
  });

  it('[08c #34] nothing changed: neither array is sent', async () => {
    const calls = await render();
    setValue(field('min_gain_ms'), '2');
    await click(button(m.container, t('branches.save_settings')));
    expect(Object.keys(calls.find((c) => c.method === 'PATCH')!.body as object).sort()).toEqual(['expected_version', 'min_gain_ms']);
  });

  it('[08c A-1] an unknown stored kind (added later in the cloud) reads as Other', async () => {
    await render(undefined, { ...STORED, comp_reason_chip_kinds: ['guest_comp', 'remake_quality', 'later_kind', 'guest_comp', 'other'] });
    expect(selects().map((s) => s.value)).toEqual(['guest_comp', 'remake_quality', 'other', 'guest_comp', 'other']);
  });

  it('[08c #34] Urdu labels present: every kind label is in ur.ts and on the 08c Urdu to-do list', async () => {
    const keys = KINDS.map((k) => `branches.chips.kind.${k}` as keyof typeof en);
    expect(keys.map((k) => en[k])).toEqual(LABELS);
    for (const key of [...keys, 'branches.chips.kind_n' as const]) {
      expect(ur[key], key).toBeTruthy();
      expect(todo08c.includes(`| \`${key}\` |`), key).toBe(true);
    }
    setLanguage('ur');
    await render();
    expect([...selects()[0]!.options].map((o) => o.textContent)).toEqual(keys.map((k) => ur[k]));
  });
});

// 08d §8.4 (01a row A-1, 01b row B-2; 08 Part D S16): the daily sheet's two variance limits. The percent is typed with up
// to 2 decimals and sent in basis points (1 … 10 000 = 0.01 … 100 %); the value is typed in rupees and sent in minor
// units (0 … 100 000 000). Every value the cloud takes can be typed; only what it would refuse is stopped here.
describe('[08d C-1 UI] branch settings: variance limits', () => {
  const pctBox = () => field('inventory_variance_pct_bp');
  const valueBox = () => field('inventory_variance_value_minor');
  const save = () => click(button(m.container, t('branches.save_settings')));
  const patches = (calls: Call[]) => calls.filter((c) => c.method === 'PATCH');

  it('[08d C-1 UI] shows the stored limits (300 bp → 3 %, 50 000 → Rs 500) and PATCHes only what changed, in bp and minor', async () => {
    const calls = await render();
    const group = m.container.querySelector<HTMLElement>('[data-group="inventory-variance"]');
    expect(group).not.toBeNull();
    expect(group!.textContent).toContain(t('branches.variance'));
    expect(pctBox()?.value).toBe('3');
    expect(valueBox()?.value).toBe('500');
    setValue(pctBox(), '2.5');
    await save();
    expect(patches(calls).at(-1)?.body).toEqual({ expected_version: 'v1', inventory_variance_pct_bp: 250 });
    setValue(valueBox(), '1,250.50');
    await save();
    expect(patches(calls).at(-1)?.body).toEqual({ expected_version: 'v2', inventory_variance_value_minor: 125_050 });
  });

  it('[08d C-1 UI] the cloud ranges: 0.01 … 100 % and Rs 0 … Rs 1,000,000 are sent; outside them the range text shows and nothing is sent', async () => {
    const calls = await render();
    setValue(pctBox(), '0.01');
    setValue(valueBox(), '0');
    await save();
    expect(patches(calls).at(-1)?.body).toEqual({ expected_version: 'v1', inventory_variance_pct_bp: 1, inventory_variance_value_minor: 0 });
    setValue(pctBox(), '100');
    setValue(valueBox(), '1000000');
    await save();
    expect(patches(calls).at(-1)?.body).toEqual({ expected_version: 'v2', inventory_variance_pct_bp: 10_000, inventory_variance_value_minor: 100_000_000 });
    const sent = patches(calls).length;
    for (const [pct, value] of [['0', '500'], ['100.01', '500'], ['3.333', '500'], ['abc', '500'], ['3', '1000000.01'], ['3', '-1'], ['3', '']]) {
      setValue(pctBox(), pct!);
      setValue(valueBox(), value!);
      await save();
      const text = m.container.querySelector('[data-group="inventory-variance"]')!.textContent;
      const pctBad = !['3'].includes(pct!);
      expect(text.includes(t('branches.variance.pct_range')), `${pct} / ${value}`).toBe(pctBad);
      expect(text.includes(t('branches.variance.value_range')), `${pct} / ${value}`).toBe(!pctBad);
    }
    expect(patches(calls).length).toBe(sent);
  });

  it('[08d C-1 UI] every branches.variance* key has a draft Urdu text and is listed in 08d/urdu-todo.md', async () => {
    const keys = ['branches.variance', 'branches.variance_help', 'branches.variance.pct', 'branches.variance.pct_range', 'branches.variance.value', 'branches.variance.value_range'] as const;
    for (const key of keys) {
      expect(ur[key], key).toBeTruthy();
      expect(todo08d.includes(`| \`${key}\` |`), key).toBe(true);
    }
    setLanguage('ur');
    try {
      await render();
      expect(m.container.querySelector('[data-group="inventory-variance"]')?.textContent).toContain(ur['branches.variance']);
    } finally {
      setLanguage('en');
    }
  });
});

describe('[08 v1.4.7 #70; E4-12] count at day close', () => {
  it('Remind is stored; Off is sent alone, says what it does, and the day can always be closed', async () => {
    const calls = await render();
    const group = () => m.container.querySelector<HTMLElement>('[data-group="inventory-count-at-close"]')!;
    const pressed = () => [...group().querySelectorAll('.pos-seg__opt')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
    expect(pressed()).toEqual(['Remind']);
    expect(group().textContent).toContain('The day can always be closed.');
    expect(group().textContent).toContain('Close the day says how many items are not counted.');
    await click(button(group(), 'Off'));
    expect(pressed()).toEqual(['Off']);
    expect(group().textContent).toContain('No reminder.');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ expected_version: 'v1', inventory_count_at_close: 'off' }]);
  });
});

describe('[15 v0.3 O-10, S-7] big orders wait for approval', () => {
  const group = () => m.container.querySelector<HTMLElement>('[data-group="order-approval"]')!;
  const box = () => group().querySelector<HTMLInputElement>('input[name="order_approval_over_minor"]');
  const pressed = () => group().querySelector('[aria-pressed="true"]')?.textContent;
  const save = () => click(button(m.container, t('branches.save_settings')));

  it('off is stored; an amount is needed for "above", typed in rupees and sent alone in minor units', async () => {
    const calls = await render();
    const sent = () => calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
    expect([pressed(), box()]).toEqual(['Off', null]);
    await click(button(group(), 'Above an amount'));
    expect(box()!.value).toBe(''); // not known yet, so no 0
    for (const wrong of ['', '0', 'x', '10000001']) {
      setValue(box(), wrong);
      await save();
      expect(group().textContent, wrong).toContain('Write an amount from Rs\u00a00.01 to 10,000,000.');
    }
    expect(sent()).toEqual([]);
    setValue(box(), '25,000');
    await save();
    expect(sent()).toEqual([{ expected_version: 'v1', order_approval_over_minor: 2_500_000 }]);
  });

  it('a stored amount is shown; Off sends null', async () => {
    const calls = await render(undefined, { ...STORED, order_approval_over_minor: 2_500_000 });
    expect([pressed(), box()!.value]).toEqual(['Above an amount', '25000']);
    await click(button(group(), 'Off'));
    await save();
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ expected_version: 'v1', order_approval_over_minor: null }]);
  });
});

describe('[15 v0.3 O-18a, picture 63] receiving goods of an order', () => {
  it('they write the weight themselves unless the other choice is saved; it goes alone', async () => {
    const calls = await render();
    const group = () => m.container.querySelector<HTMLElement>('[data-group="receiving"]')!;
    const on = () => group().querySelector('input:checked')!.closest('label')!.textContent;
    expect(on()).toBe('They weigh it and write it themselvesWhat was ordered shows only after they have written.');
    await click(group().querySelectorAll('input')[1]!);
    expect(on()).toBe('The ordered weight is filled inThey change only what is different.');
    await click(button(m.container, t('branches.save_settings')));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ expected_version: 'v1', receive_prefilled: true }]);
  });
});

describe('[08 v1.4.9 #91; E6-20] when a delivery\'s price asks', () => {
  it('5 % is stored; a new limit is sent alone in basis points; "Never ask" sends 0; outside 0.01 – 50 % is refused', async () => {
    const calls = await render();
    const group = m.container.querySelector<HTMLElement>('[data-group="delivery-prices"]')!;
    const box = () => group.querySelector<HTMLInputElement>('input[name="receipt_price_alert_bp"]')!;
    const never = group.querySelector<HTMLInputElement>('input[name="never_ask"]')!;
    const sent = () => calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
    const save = () => click(button(m.container, t('branches.save_settings')));
    expect([box().value, never.checked]).toEqual(['5', false]);
    for (const wrong of ['0', '50.01', 'x']) {
      setValue(box(), wrong);
      await save();
      expect(group.textContent).toContain('Use 0.01 to 50\u00a0%.');
    }
    expect(sent()).toEqual([]);
    setValue(box(), '7.5');
    await save();
    expect(sent()).toEqual([{ expected_version: 'v1', receipt_price_alert_bp: 750 }]);
    await click(never);
    expect(box().disabled).toBe(true);
    await save();
    expect(sent()[1]).toMatchObject({ receipt_price_alert_bp: 0 });
  });
});
