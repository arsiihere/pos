import { describe, expect, it } from 'vitest';
import { SCREEN_KEYS, screensOffered } from './screens';
import { adminEndedLine, adminIdleNote, adminIdleTtlMs, deviceKindLine, pinDotCount, profileForKind, screenLabelKey, suggestDeviceName, type FormProfile } from './device-form';

const T = { counter: 'Counter {n}', tablet: 'Tablet {n}', phone: "{name}'s phone", rider: "{name}'s rider phone", kds: 'Kitchen screen · {station}', kdsNone: 'Kitchen screen' };
const W = { phone: 'Phone', rider: 'Rider phone', tablet: 'Tablet', cashier: 'Cashier screen', kds: 'Kitchen screen · {station}', only: '{names} only', everyone: 'everyone' };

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
    expect(suggestDeviceName('rider', [], T, null, null)).toBe(''); // 12r A-1
    expect(suggestDeviceName('rider', [], T, 'Kashif', null)).toBe("Kashif's rider phone");
    expect(suggestDeviceName('kds', [], T, null, null)).toBe('Kitchen screen');
    expect(suggestDeviceName('kds', [], T, null, 'Grill')).toBe('Kitchen screen · Grill');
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
  it('[12r RP-2] a rider phone is always listed: a touched form keeps only the people, and leaving it brings the other kind’s screens', () => {
    const touched: FormProfile = { access: 'everyone', staffIds: ['S_ALI'], screens: ['cashier', 'pass'], pointId: 'P1' };
    const riderDefaults: FormProfile = { access: 'listed', staffIds: [], screens: [], pointId: null };
    expect(screensOffered('rider')).toEqual([]);
    const rider = profileForKind(touched, true, riderDefaults, screensOffered('rider'));
    expect(rider).toEqual({ profile: { access: 'listed', staffIds: ['S_ALI'], screens: [], pointId: null }, dropped: [], fellBack: false });
    expect(profileForKind(rider.profile, true, phoneDefaults, screensOffered('phone')).profile).toEqual({ access: 'listed', staffIds: ['S_ALI'], screens: ['dine_in'], pointId: null });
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
    expect(deviceKindLine({ device_type: 'rider', access: 'listed', people: [{ display_name: 'Kashif' }] }, W)).toBe('Rider phone · Kashif only'); // 12r A-1
    expect(deviceKindLine({ device_type: 'phone', access: 'everyone', people: [] }, W)).toBe('Phone · everyone');
    expect(deviceKindLine({ device_type: 'phone' }, W)).toBe('Phone');
    expect(deviceKindLine({ device_type: 'kds', station_name: 'Grill' }, W)).toBe('Kitchen screen · Grill');
    expect(deviceKindLine({ device_type: 'tablet' }, W)).toBe('Tablet');
    expect(deviceKindLine({ device_type: 'cashier_kiosk' }, W)).toBe('Cashier screen');
  });
});

describe('[00 v1.21 HP-5] adminEndedLine, adminIdleNote (#75)', () => {
  const E = {
    idle: 'Your admin session ended after {n} min without use. Sign in again with your PIN.',
    ended: 'You were signed out of hub admin. Sign in again with your PIN.',
    no_device: 'Admin session ended — open Hub admin on a paired screen (on the hub computer: the Hub console) and sign in with your PIN',
  };
  it('idle names the session’s own TTL in minutes; ended says signed out; missing is a plain sign-in', () => {
    expect(adminEndedLine('idle', 180_000, true, E)).toBe('Your admin session ended after 3 min without use. Sign in again with your PIN.');
    expect(adminEndedLine('idle', 3_600_000, true, E)).toBe('Your admin session ended after 60 min without use. Sign in again with your PIN.');
    expect(adminEndedLine('ended', 180_000, true, E)).toBe(E.ended);
    expect(adminEndedLine('missing', 180_000, true, E)).toBeNull();
    expect(adminEndedLine(null, null, true, E)).toBeNull();
  });
  it('an idle end with no stored TTL still says it ended for idle, without a number', () => {
    expect(adminEndedLine('idle', null, true, E)).toBe(E.ended);
  });
  it('a tab with no device token always gets the Hub console line, never F02', () => {
    for (const reason of ['idle', 'ended', 'missing', null]) expect(adminEndedLine(reason, 180_000, false, E)).toBe(E.no_device);
  });
  it('adminIdleNote: the active session’s timeout line', () => {
    expect(adminIdleNote(180_000, 'Signs out after {n} min without use')).toBe('Signs out after 3 min without use');
    expect(adminIdleNote(90_000, 'Signs out after {n} min without use')).toBe('Signs out after 2 min without use');
  });
  it('is self-contained', () => {
    for (const fn of [adminEndedLine, adminIdleNote]) {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      expect(typeof new Function(`return (${fn.toString()})`)()).toBe('function');
    }
  });
});

describe('[05a v1.0.14 HA-11] pinDotCount (QA28 #10)', () => {
  it('one dot per digit typed, 0 – 6; never a fixed 4', () => {
    expect([0, 1, 4, 5, 6, 7].map(pinDotCount)).toEqual([0, 1, 4, 5, 6, 6]);
  });
});
