import { describe, expect, it } from 'vitest';
import { SCREEN_KEYS, screensOffered } from './screens';
import { adminIdleTtlMs, deviceKindLine, profileForKind, screenLabelKey, suggestDeviceName, type FormProfile } from './device-form';

const T = { counter: 'Counter {n}', tablet: 'Tablet {n}', phone: "{name}'s phone", kds: '{station} screen', kdsNone: 'Kitchen screen' };
const W = { phone: 'Phone', tablet: 'Tablet', cashier: 'Cashier screen', kds: 'Kitchen screen · {station}', only: '{names} only', everyone: 'everyone' };

describe('[05a v1.0.14 HA-3] adminIdleTtlMs', () => {
  it('own listed device keeps the role TTL; shared, unlisted or no profile is at most 3 min', () => {
    expect(adminIdleTtlMs({ access: 'listed', staff_ids: new Set(['S_MGR']) }, 'S_MGR', 3_600_000)).toBe(3_600_000);
    expect(adminIdleTtlMs({ access: 'listed', staff_ids: ['S_ALI'] }, 'S_MGR', 3_600_000)).toBe(180_000);
    expect(adminIdleTtlMs({ access: 'everyone', staff_ids: [] }, 'S_MGR', 3_600_000)).toBe(180_000);
    expect(adminIdleTtlMs(undefined, 'S_MGR', 3_600_000)).toBe(180_000);
    expect(adminIdleTtlMs({ access: 'everyone', staff_ids: [] }, 'S_MGR', 60_000)).toBe(60_000);
  });
});

describe('[05a v1.0.14 HA-8] screenLabelKey', () => {
  it('every screen key has its own label key', () => {
    expect(SCREEN_KEYS.map(screenLabelKey)).toEqual(SCREEN_KEYS.map((k) => `screen.${k}`));
  });
});

describe('[05a v1.0.14 HA-9] suggestDeviceName (#6)', () => {
  it('a fresh hub suggests Counter 1 and Tablet 1; then the next free number', () => {
    expect(suggestDeviceName('cashier_kiosk', [], T, null, null)).toBe('Counter 1');
    expect(suggestDeviceName('cashier_kiosk', ['Hub console'], T, null, null)).toBe('Counter 1');
    expect(suggestDeviceName('cashier_kiosk', ['Counter 1', 'counter 2 '], T, null, null)).toBe('Counter 3');
    expect(suggestDeviceName('cashier_kiosk', ['Counter 2'], T, null, null)).toBe('Counter 1');
    expect(suggestDeviceName('tablet', ['Tablet 1'], T, null, null)).toBe('Tablet 2');
  });
  it('phone after a person, kds after a station', () => {
    expect(suggestDeviceName('phone', [], T, null, null)).toBe('');
    expect(suggestDeviceName('phone', [], T, 'Ali', null)).toBe("Ali's phone");
    expect(suggestDeviceName('kds', [], T, null, null)).toBe('Kitchen screen');
    expect(suggestDeviceName('kds', [], T, null, 'Grill')).toBe('Grill screen');
    expect(suggestDeviceName(null, [], T, null, null)).toBe('');
  });
});

describe('[05a v1.0.14 HA-10] profileForKind (#7)', () => {
  const kiosk: FormProfile = { access: 'everyone', staffIds: [], screens: ['takeaway', 'cashier', 'manager'], pointId: null };
  const phoneDefaults: FormProfile = { access: 'listed', staffIds: ['S_MGR'], screens: ['dine_in'], pointId: null };
  it('an untouched form takes the new kind’s defaults', () => {
    expect(profileForKind(kiosk, false, phoneDefaults, screensOffered('phone'))).toEqual({ profile: phoneDefaults, dropped: [], fellBack: false });
  });
  it('a touched form keeps access, people and the screens the kind offers, and names what it dropped', () => {
    const touched: FormProfile = { access: 'listed', staffIds: ['S_ALI'], screens: ['cashier', 'pass', 'inventory'], pointId: 'P1' };
    expect(profileForKind(touched, true, phoneDefaults, screensOffered('phone'))).toEqual({
      profile: { access: 'listed', staffIds: ['S_ALI'], screens: ['pass', 'inventory'], pointId: 'P1' },
      dropped: ['cashier'],
      fellBack: false,
    });
  });
  it('nothing left → the kind’s default screens, said', () => {
    const only: FormProfile = { access: 'everyone', staffIds: [], screens: ['cashier'], pointId: null };
    expect(profileForKind(only, true, phoneDefaults, screensOffered('phone'))).toEqual({
      profile: { access: 'everyone', staffIds: [], screens: ['dine_in'], pointId: null },
      dropped: ['cashier'],
      fellBack: true,
    });
  });
  it('is self-contained (the hub pages inline it with toString)', () => {
    for (const fn of [adminIdleTtlMs, screenLabelKey, suggestDeviceName, profileForKind, deviceKindLine]) {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const copy = new Function(`return (${fn.toString()})`)() as typeof fn;
      expect(typeof copy).toBe('function');
    }
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const inlined = new Function(`${suggestDeviceName.toString()}; return suggestDeviceName('cashier_kiosk', ['Counter 1'], ${JSON.stringify(T)}, null, null);`)();
    expect(inlined).toBe('Counter 2');
  });
});

describe('[05a v1.0.14 HA-11] deviceKindLine (#17)', () => {
  it('a phone names its people from the profile, never "— only"', () => {
    expect(deviceKindLine({ device_type: 'phone', access: 'listed', people: [{ display_name: 'Ali' }] }, W)).toBe('Phone · Ali only');
    expect(deviceKindLine({ device_type: 'phone', access: 'listed', people: [{ display_name: 'Ali' }, { display_name: 'Sana' }] }, W)).toBe('Phone · Ali, Sana only');
    expect(deviceKindLine({ device_type: 'phone', access: 'everyone', people: [] }, W)).toBe('Phone · everyone');
    expect(deviceKindLine({ device_type: 'phone' }, W)).toBe('Phone');
    expect(deviceKindLine({ device_type: 'kds', station_name: 'Grill' }, W)).toBe('Kitchen screen · Grill');
    expect(deviceKindLine({ device_type: 'tablet' }, W)).toBe('Tablet');
    expect(deviceKindLine({ device_type: 'cashier_kiosk' }, W)).toBe('Cashier screen');
  });
});
