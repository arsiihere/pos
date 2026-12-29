// ⚠️ 05a v1.0.14 (QA28 HA-3, HA-8 – HA-11): the values the device forms and the hub admin show, one function each.
// The hub-served pages inline these functions with `.toString()` (as `encodeCrockford128`), so each one is
// self-contained: no import, no module constant, no helper outside its own body.

/** HA-3: the device's profile as the admin sign-in reads it (`deviceProfile(device_id)`); undefined = no profile. */
export interface AdminTtlProfile {
  access: 'everyone' | 'listed';
  staff_ids: ReadonlySet<string> | readonly string[];
}

/**
 * HA-3: an admin session's idle TTL. The role's TTL on the person's own device (a `listed` device that lists them);
 * on a shared device (an `everyone` device, a list without them, or no profile) at most 3 minutes.
 */
export function adminIdleTtlMs(profile: AdminTtlProfile | undefined, staffId: string, roleTtlMs: number): number {
  const SHARED_MAX_MS = 180_000;
  const ids = profile === undefined ? [] : Array.from(profile.staff_ids);
  const own = profile !== undefined && profile.access === 'listed' && ids.includes(staffId);
  return own ? roleTtlMs : Math.min(roleTtlMs, SHARED_MAX_MS);
}

/** HA-8: the hub string key of a screen's label, for every key of `SCREEN_KEYS`. */
export function screenLabelKey(key: string): string {
  return 'screen.' + key;
}

/** HA-9: the name templates (from the page's strings): `{n}`, `{name}`, `{station}`. */
export interface NameTemplates {
  counter: string;
  tablet: string;
  phone: string;
  /** 12r v0.9 A-1: `{name}` = the first listed rider */
  rider: string;
  kds: string;
  kdsNone: string;
}

/**
 * HA-9: the suggested device name. Kiosk "Counter N", tablet "Tablet N" with N the smallest n ≥ 1 no device in
 * `existingNames` (unrevoked devices) has; phone "{person}'s phone" and rider phone the same way ('' before a person is picked); kds
 * "Kitchen screen · {station}" ("Kitchen screen" before a station is picked; the kds name is unchanged).
 */
export function suggestDeviceName(
  kind: string | null,
  existingNames: readonly string[],
  templates: NameTemplates,
  person: string | null,
  station: string | null,
): string {
  const fill = (text: string, name: string, value: string) => text.split('{' + name + '}').join(value);
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  const next = (template: string) => {
    for (let n = 1; ; n += 1) {
      const name = fill(template, 'n', String(n));
      if (!taken.has(name.toLowerCase())) return name;
    }
  };
  if (kind === 'cashier_kiosk') return next(templates.counter);
  if (kind === 'tablet') return next(templates.tablet);
  if (kind === 'phone') return person ? fill(templates.phone, 'name', person) : '';
  if (kind === 'rider') return person ? fill(templates.rider, 'name', person) : '';
  if (kind === 'kds') return station ? fill(templates.kds, 'station', station) : templates.kdsNone;
  return '';
}

/** HA-10: the profile part of the approve form. */
export interface FormProfile {
  access: 'everyone' | 'listed';
  staffIds: string[];
  screens: string[];
  pointId: string | null;
}

/**
 * HA-10: the form's profile after a switch of the screen type. Untouched → the new kind's defaults. Touched → access
 * and people kept, the chosen screens the kind offers kept; `dropped` names the others; none left → the kind's default
 * screens (`fellBack`). The Pass point stays only with the Pass screen.
 * 12r v0.9 RP-2: a kind that offers no screens (the rider phone) is always `listed`; only the people are kept.
 */
export function profileForKind(
  current: FormProfile,
  touched: boolean,
  defaults: FormProfile,
  offered: readonly string[],
): { profile: FormProfile; dropped: string[]; fellBack: boolean } {
  if (!touched) {
    return { profile: { access: defaults.access, staffIds: defaults.staffIds.slice(), screens: defaults.screens.slice(), pointId: null }, dropped: [], fellBack: false };
  }
  if (offered.length === 0) return { profile: { access: 'listed', staffIds: current.staffIds.slice(), screens: [], pointId: null }, dropped: [], fellBack: false };
  const kept = current.screens.filter((key) => offered.includes(key));
  const dropped = current.screens.filter((key) => !offered.includes(key));
  const fellBack = kept.length === 0;
  const screens = fellBack ? defaults.screens.filter((key) => offered.includes(key)) : kept;
  return {
    profile: { access: current.access, staffIds: current.staffIds.slice(), screens, pointId: screens.includes('pass') ? current.pointId : null },
    dropped,
    fellBack,
  };
}

/** HA-11: a device row as the list and the kind line read it. */
export interface KindLineDevice {
  device_type: string;
  access?: 'everyone' | 'listed' | null;
  people?: ReadonlyArray<{ display_name: string }> | null;
  station_name?: string | null;
}

/** HA-11: the words of the kind line (from the page's strings): `{names}`, `{station}`. */
export interface KindLineWords {
  phone: string;
  rider: string;
  tablet: string;
  cashier: string;
  kds: string;
  only: string;
  everyone: string;
}

/**
 * HA-11: "Phone · Ali only" / "Phone · everyone" / "Rider phone · Kashif only" / "Tablet" / "Kitchen screen · Grill". The people come from the
 * profile (`people`), never the removed phone owner; a phone with no profile says only "Phone".
 */
export function deviceKindLine(d: KindLineDevice, words: KindLineWords): string {
  if (d.device_type === 'kds') return words.kds.split('{station}').join(d.station_name || '');
  if (d.device_type === 'tablet') return words.tablet;
  if (d.device_type === 'cashier_kiosk') return words.cashier;
  const names = (d.people || []).map((p) => p.display_name).filter(Boolean);
  const word = d.device_type === 'rider' ? words.rider : words.phone;
  if (d.access === 'listed' && names.length > 0) return word + ' · ' + words.only.split('{names}').join(names.join(', '));
  if (d.access === 'everyone') return word + ' · ' + words.everyone;
  return word;
}

/** 00 v1.21 HP-5: the page's three texts (`{n}` = minutes). */
export interface AdminEndedWords {
  idle: string;
  ended: string;
  no_device: string;
}

/**
 * 00 v1.21 HP-5 (#75): the line an admin sign-in shows after the admin session ended. `reason` is the guard's
 * `ADMIN_SESSION_REQUIRED` `details.reason`; `idleTtlMs` the session's own TTL kept at sign-in. A tab with no device
 * token (a first-admin / recovery tab) cannot sign in again here: it always gets the Hub console line, never 00-F02.
 * null = a plain sign-in (no session was there).
 */
export function adminEndedLine(reason: string | null, idleTtlMs: number | null, hasDeviceToken: boolean, words: AdminEndedWords): string | null {
  if (!hasDeviceToken) return words.no_device;
  if (reason === 'idle' && idleTtlMs !== null && idleTtlMs > 0) return words.idle.replace('{n}', String(Math.max(1, Math.round(idleTtlMs / 60000))));
  if (reason === 'idle' || reason === 'ended') return words.ended;
  return null;
}

/** 05a v1.0.14 HA-3: the signed-in admin's timeout line (`{n}` = the session's TTL in whole minutes, at least 1). */
export function adminIdleNote(idleTtlMs: number, template: string): string {
  return template.replace('{n}', String(Math.max(1, Math.round(idleTtlMs / 60000))));
}

/** HA-11 (QA28 #10): a PIN pad shows one dot per digit typed (PINs are 4 – 6 digits), never a fixed 4 empty ones. */
export function pinDotCount(typed: number): number {
  return Math.max(0, Math.min(6, Math.floor(typed)));
}
