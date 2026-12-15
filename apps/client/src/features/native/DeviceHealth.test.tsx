// S35 f keeps node:* out of the browser code; the CSS check reads the ui-kit source from disk (css-qa24.test.ts does)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { NativeBridge, NativeHealth } from './bridge';
import { DeviceHealth } from './DeviceHealth';

// 05b M-18 / C-1 (plan B7, render test): the Me screen's device-health card.

const HEALTHY: NativeHealth = {
  service_connected: true,
  alert_socket: 'up',
  last_frame_age_ms: 12_400,
  wake_lock: true,
  store_readable: true,
  replaced_by_other: false,
  device_owner: false,
  lock_task_state: 'none',
  post_notifications: true,
  channels: { pos_urgent_v1: { exists: true, importance: 4, sound: 'x' } },
  fsi_allowed: true,
  battery_exempt: true,
  exact_alarms: true,
  can_install: true,
  native_api: 1,
  version_name: '1.0.3',
};

function bridge(h: NativeHealth | null): NativeBridge & { openSetting: ReturnType<typeof vi.fn>; setWakeLock: ReturnType<typeof vi.fn>; health: ReturnType<typeof vi.fn> } {
  return {
    info: async () => null,
    confirmRevoked: async () => null,
    setSession: async () => {},
    setDeviceContext: async () => {},
    reportShown: async () => {},
    vibrate: async () => false, // ⚠️ 05b v1.0.3 TB-4
    health: vi.fn(async () => h),
    openSetting: vi.fn(async () => {}),
    setWakeLock: vi.fn(async () => {}),
    checkForUpdate: async () => null,
    onState: () => () => {},
    onBack: () => () => {},
  };
}

let m: Mounted;
afterEach(() => m?.unmount());

const row = (key: string) => m.container.querySelector<HTMLElement>(`[data-row="${key}"]`);

describe('[05b M-18, C-1] device-health card', () => {
  it('renders every row from health(); a healthy tablet has no red row', async () => {
    m = mount();
    m.render(<DeviceHealth native={bridge(HEALTHY)} />);
    await flush();
    expect(m.text()).toContain('Device health');
    for (const k of ['service', 'socket', 'last_frame', 'notifications', 'channel:pos_urgent_v1', 'replaced', 'fsi', 'battery', 'exact', 'install', 'store', 'owner', 'lock', 'wake', 'version', 'api']) expect(row(k), k).not.toBeNull();
    expect(m.container.querySelectorAll('[data-ok="false"]')).toHaveLength(0);
    expect(row('last_frame')!.textContent).toBe('Last alert from the hubUnder 1 min ago'); // ⚠️ 05b v1.0.2 TB-2
    expect(row('version')!.textContent).toContain('1.0.3');
    expect(row('api')!.textContent).toContain('1');
    expect(m.text()).not.toContain('Fix');
  });

  it('red rows; non-device-owner "Fix" opens the matching setting; the wake-lock toggle', async () => {
    const b = bridge({ ...HEALTHY, service_connected: false, alert_socket: null, post_notifications: false, battery_exempt: false, fsi_allowed: false, can_install: false, exact_alarms: false });
    m = mount();
    m.render(<DeviceHealth native={b} />);
    await flush();
    for (const k of ['service', 'socket', 'notifications', 'battery', 'fsi', 'install', 'exact']) expect(row(k)!.dataset['ok'], k).toBe('false');
    expect(row('service')!.className).toContain('c-danger');
    m.click(m.button('Fix', row('battery')!));
    await flush();
    expect(b.openSetting).toHaveBeenCalledWith({ which: 'battery' });
    m.click(m.button('Fix', row('notifications')!));
    m.click(m.button('Fix', row('fsi')!));
    m.click(m.button('Fix', row('install')!));
    await flush();
    expect(b.openSetting.mock.calls.map((c) => (c[0] as { which: string }).which)).toEqual(['battery', 'notifications', 'fsi', 'install']);
    m.click(m.button('Turn off', row('wake')!));
    await flush();
    expect(b.setWakeLock).toHaveBeenCalledWith({ on: false });
    expect(b.health.mock.calls.length).toBeGreaterThan(1); // read again after each action
  });

  it('a device-owner tablet shows red rows without Fix buttons', async () => {
    m = mount();
    m.render(<DeviceHealth native={bridge({ ...HEALTHY, device_owner: true, battery_exempt: false })} />);
    await flush();
    expect(row('battery')!.dataset['ok']).toBe('false');
    expect(row('owner')!.textContent).toContain('Yes');
    expect(m.text()).not.toContain('Fix');
  });

  it('[§3.5 4409] replaced_by_other → a red "Replaced by another connection" row', async () => {
    m = mount();
    m.render(<DeviceHealth native={bridge({ ...HEALTHY, replaced_by_other: true })} />);
    await flush();
    expect(row('replaced')!.dataset['ok']).toBe('false');
    expect(row('replaced')!.textContent).toContain('Replaced by another connection');
    m.unmount();
    m = mount();
    m.render(<DeviceHealth native={bridge({ ...HEALTHY, replaced_by_other: false })} />);
    await flush();
    expect(row('replaced')!.dataset['ok']).toBe('true');
  });

  it('one row per channel: pos_urgent_v1 needs importance >= 4 and a sound; the others exist with importance >= 3', async () => {
    const channels = {
      pos_urgent_v1: { exists: true, importance: 3, sound: 'x' },
      pos_action_v1: { exists: true, importance: 3, sound: null },
      pos_info_v1: { exists: true, importance: 2, sound: 'x' },
      pos_result_v1: { exists: false, importance: null, sound: null },
      pos_status_v1: { exists: true, importance: 2, sound: null }, // ⚠️ 05b v1.0.2 TB-2: IMPORTANCE_LOW by design
    };
    m = mount();
    m.render(<DeviceHealth native={bridge({ ...HEALTHY, channels })} />);
    await flush();
    const ok = (id: string) => row(`channel:${id}`)!.dataset['ok'];
    expect(ok('pos_urgent_v1')).toBe('false');
    expect(ok('pos_action_v1')).toBe('true');
    expect(ok('pos_info_v1')).toBe('false');
    expect(ok('pos_result_v1')).toBe('false');
    expect(ok('pos_status_v1')).toBe('true');
    expect(row('channel:pos_status_v1')!.textContent).toContain('On (silent)');
    expect(row('channel:pos_urgent_v1')!.textContent).toContain('pos_urgent_v1');
    m.unmount();
    m = mount();
    m.render(<DeviceHealth native={bridge({ ...HEALTHY, channels: { pos_urgent_v1: { exists: true, importance: 4, sound: null } } })} />);
    await flush();
    expect(ok('pos_urgent_v1')).toBe('false'); // no sound
  });

  it('no answer → "The tablet did not answer"', async () => {
    m = mount();
    m.render(<DeviceHealth native={bridge(null)} />);
    await flush();
    expect(m.text()).toContain('The tablet did not answer');
  });

  // ⚠️ 05b v1.0.2 TB-2 (QA25T-17): the rows read "Alert serviceConnected" (label and value touching), "Turn off" sat
  // over the next row, "Last message from the hub · 1614 s ago" on an idle healthy link, and the silent status channel
  // read "No · Fix"
  describe('[05b v1.0.2 TB-2, QA25T-17] label · value · action, an honest age, the silent status channel', () => {
    it('every row is three parts: the label, the value, the action; the CSS gives them a gap and lets a button grow the row', async () => {
      m = mount();
      m.render(<DeviceHealth native={bridge(HEALTHY)} />);
      await flush();
      for (const r of m.container.querySelectorAll<HTMLElement>('[data-row]')) {
        expect(r.classList.contains('dh-row'), r.dataset['row']).toBe(true);
        expect(r.querySelector(':scope > .dh-row__l'), r.dataset['row']).not.toBeNull();
        expect(r.querySelector(':scope > .dh-row__v'), r.dataset['row']).not.toBeNull();
      }
      expect(row('wake')!.querySelector('.dh-row__a button')!.textContent).toBe('Turn off');
      const KIT = join(__dirname, '../../../../../packages/ui-kit/components');
      const css = readFileSync(join(KIT, 'pulse-staff.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const rule = (sel: string): string => new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
      const r = rule(':where(.pu) .dh-row');
      expect(r).toMatch(/gap: (?:[1-9]\d*)px/);
      expect(r).toContain('flex-wrap: wrap');
      expect(r).not.toMatch(/(?:^|;)\s*height:/); // the row grows to its button, never a fixed height
      expect(rule(':where(.pu) .dh-row__l')).toMatch(/flex: 1 1/);
      expect(rule(':where(.pu) .dh-row__v')).toContain('text-align: end');
    });

    it('the age is the last alert from the hub, in minutes / hours, never raw seconds; none yet reads so', async () => {
      const age = async (ms: number | null): Promise<string> => {
        m?.unmount();
        m = mount();
        m.render(<DeviceHealth native={bridge({ ...HEALTHY, last_frame_age_ms: ms })} />);
        await flush();
        return row('last_frame')!.querySelector('.dh-row__v')!.textContent!;
      };
      expect(await age(12_400)).toBe('Under 1 min ago');
      expect(await age(1_614_000)).toBe('26 min ago'); // the tester's "1614 s"
      expect(await age(2 * 3_600_000 + 5 * 60_000)).toBe('2 h 5 min ago');
      expect(await age(null)).toBe('None yet');
      expect(row('last_frame')!.querySelector('.dh-row__l')!.textContent).toBe('Last alert from the hub');
      expect(row('last_frame')!.dataset['ok']).toBe('info'); // the link's own state is the socket row
    });

    it('the status channel is fine while not blocked (any importance above none); it reads "On (silent)", never Fix', async () => {
      const status = async (c: { exists: boolean; importance: number | null; sound: string | null }) => {
        m?.unmount();
        m = mount();
        m.render(<DeviceHealth native={bridge({ ...HEALTHY, channels: { ...HEALTHY.channels, pos_status_v1: c } })} />);
        await flush();
        return row('channel:pos_status_v1')!;
      };
      let r = await status({ exists: true, importance: 2, sound: null });
      expect(r.dataset['ok']).toBe('true');
      expect(r.querySelector('.dh-row__v')!.textContent).toBe('On (silent)');
      expect(r.querySelector('button')).toBeNull();
      r = await status({ exists: true, importance: 0, sound: null });
      expect(r.dataset['ok']).toBe('false');
      expect(r.querySelector('.dh-row__v')!.textContent).toBe('Off');
      r = await status({ exists: false, importance: null, sound: null });
      expect(r.dataset['ok']).toBe('false');
    });
  });
});
