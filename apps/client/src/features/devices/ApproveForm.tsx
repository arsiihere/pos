import { useEffect, useState, type ReactNode } from 'react';
import { LISTED_ONLY_SCREENS, profileForKind, screensOffered, suggestDeviceName, type DeviceType, type ScreenKey } from '@pos/domain';
import type { HubError } from '../../api/hub-admin';
import { SLOW_AFTER_MS } from '../../components/BusyButton';
import { t } from '../../i18n';
import { Ico } from '../alerts/ui';
import type { MessageKey } from '../../i18n/en';
import type { ApprovePayload, DevicesApi, DeviceRow, PendingRequest, PickPerson, PickPoint, PickStation, SetProfilePayload } from './api';
import { useRiderApp } from '../staff/orders/delivery/shared/rider-app';

// 05a §6.3 (approve form, defaults by hint), §6.4 (edit form), §8 (tasks 32): the two forms share the profile fields.
// The display code is the proof the approver stands next to the device: it is typed every time and never prefilled,
// not even when the request is known (`request_id` only picks the request, the hub still matches the code).

export interface Profile {
  access: 'everyone' | 'listed';
  staffIds: string[];
  screens: ScreenKey[];
  pointId: string;
}

/** §6.3 "Form defaults (client)": phone → listed, dine_in; kiosk or no hint → everyone, takeaway + cashier + manager; tablet → everyone, dine_in + manager. */
export function defaultsFor(hint: DeviceType | null): Profile {
  if (hint === 'phone') return { access: 'listed', staffIds: [], screens: ['dine_in'], pointId: '' };
  if (hint === 'rider') return { access: 'listed', staffIds: [], screens: [], pointId: '' }; // 12r v0.9 RP-2: people only
  if (hint === 'tablet') return { access: 'everyone', staffIds: [], screens: ['dine_in', 'manager'], pointId: '' };
  return { access: 'everyone', staffIds: [], screens: ['takeaway', 'cashier', 'manager'], pointId: '' };
}

/** ⚠️ Changed by 05a v1.0.12 (OT-1): the "Order taker tablet" preset — hardware `tablet`, access `everyone`, Dine in only
 *  (the owner may tick more afterwards); the plain `tablet` default above stays for other tablets. */
export const ORDER_TAKER = 'order_taker';
export const orderTakerProfile = (): Profile => ({ access: 'everyone', staffIds: [], screens: ['dine_in'], pointId: '' });

/** `pass` ⇔ point (§6.3 step 3): a point only with the Pass screen. */
export const needsPoint = (screens: readonly ScreenKey[]) => screens.includes('pass');

export function errorText(error: HubError): { text: string; stale: boolean } {
  if (error.kind === 'signed_out') return { text: t('devices.err.signed_out'), stale: false };
  if (error.kind === 'network') return { text: t('devices.err.network'), stale: false };
  if (error.code === 'CONFIG_STALE') return { text: '', stale: true };
  const key = `devices.err.${error.code}` as MessageKey;
  return { text: t(key in ERR_KEYS ? key : 'devices.err.generic'), stale: false };
}
const ERR_KEYS: Record<string, true> = {
  'devices.err.DEVICE_ACCESS_SELF': true,
  'devices.err.PAIRING_REQUEST_NOT_FOUND': true,
  'devices.err.STATION_NOT_FOUND': true,
  'devices.err.STAFF_NOT_FOUND': true,
  'devices.err.RIDER_INVALID': true,
  'devices.err.RIDER_APP_REQUIRED': true,
  'devices.err.RIDER_APP_OFF': true,
  'devices.err.POINT_NOT_FOUND': true,
  'devices.err.DEVICE_NOT_FOUND': true,
  'devices.err.PERMISSION_DENIED': true,
};

const screenLabel = (s: ScreenKey) => t(`alerts.screen.${s}` as MessageKey);

/** Points and stations for the pickers (branch-config snapshot; the spec names no other source). People come from the `devices` reply (§6.8 G-f). */
export function usePlaces(api: DevicesApi) {
  const [points, setPoints] = useState<PickPoint[]>([]);
  const [stations, setStations] = useState<PickStation[]>([]);
  useEffect(() => {
    let live = true;
    void api.places().then((a) => {
      if (!live || !a.ok) return;
      setPoints(a.data.points);
      setStations(a.data.stations);
    });
    return () => {
      live = false;
    };
  }, [api]);
  return { points, stations };
}

/** ⚠️ Changed by 05a v1.0.14 (HA-9, QA28 #6): one function (`suggestDeviceName`): the next free "Counter N" / "Tablet N"
 *  among the unrevoked devices (was a fixed "Counter 2"), "Ali's phone" once a person is picked, "Kitchen screen" for a kds. */
export function suggestName(hardware: DeviceType, firstPerson: string | null, existingNames: readonly string[] = [], station: string | null = null): string {
  const templates = {
    counter: t('devices.suggest.counter'),
    tablet: t('devices.suggest.tablet'),
    phone: t('devices.suggest.phone'),
    rider: t('devices.suggest.rider'),
    kds: t('devices.suggest.kds'),
    kdsNone: t('devices.suggest.kds_none'),
  };
  return suggestDeviceName(hardware, existingNames, templates, firstPerson, station);
}

/** 05a v1.0.14 HA-10 (QA28 #7): the note under the type after a switch dropped screens ('' when none). */
export function droppedNote(hardware: DeviceType, dropped: readonly ScreenKey[], fellBack: boolean): string {
  if (dropped.length === 0 || hardware === 'kds') return '';
  const line = t(`devices.form.dropped_${hardware}` as MessageKey).split('{screens}').join(dropped.map(screenLabel).join(', '));
  return fellBack ? `${line} ${t('devices.form.fell_back')}` : line;
}

export function ProfileFields({
  hardware,
  value,
  onChange,
  people,
  points,
}: {
  hardware: DeviceType;
  value: Profile;
  onChange: (next: Profile) => void;
  people: PickPerson[];
  points: PickPoint[];
}) {
  // ⚠️ 14 v0.3 P-43: some screens are only for a device with its own list of people
  const only = (a: Profile['access']) => (s: ScreenKey) => a === 'listed' || !LISTED_ONLY_SCREENS.includes(s);
  const offered = screensOffered(hardware).filter(only(value.access));
  const toggle = <V,>(list: V[], v: V) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const rider = hardware === 'rider'; // 12r v0.9 RP-2: always listed, no screens: only the people are asked
  return (
    <>
      {!rider && (
        <fieldset className="dv__field">
          <legend>{t('devices.form.access')}</legend>
          {(['everyone', 'listed'] as const).map((a) => (
            <label key={a}>
              <input type="radio" name="dv-access" checked={value.access === a} onChange={() => onChange({ ...value, access: a, screens: value.screens.filter(only(a)) })} />
              {t(a === 'everyone' ? 'devices.everyone' : 'devices.form.listed')}
            </label>
          ))}
        </fieldset>
      )}
      {value.access === 'listed' && (
        <fieldset className="dv__field" data-field="people">
          <legend>{t('devices.form.people')}</legend>
          {rider && people.length === 0 && <p>{t('devices.form.no_riders')}</p>}
          {people.map((p) => (
            <label key={p.staff_id}>
              <input type="checkbox" checked={value.staffIds.includes(p.staff_id)} onChange={() => onChange({ ...value, staffIds: toggle(value.staffIds, p.staff_id) })} />
              {p.display_name}
            </label>
          ))}
        </fieldset>
      )}
      {!rider && (
        <fieldset className="dv__field" data-field="screens">
          <legend>{t('devices.form.screens')}</legend>
          {offered.map((s) => (
            <label key={s}>
              <input
                type="checkbox"
                checked={value.screens.includes(s)}
                onChange={() => {
                  const screens = toggle(value.screens, s);
                  onChange({ ...value, screens, pointId: needsPoint(screens) ? value.pointId : '' });
                }}
              />
              {screenLabel(s)}
            </label>
          ))}
        </fieldset>
      )}
      {needsPoint(value.screens) && (
        <label className="dv__field" data-field="point">
          {t('devices.form.point')}
          <select value={value.pointId} onChange={(e) => onChange({ ...value, pointId: e.target.value })}>
            <option value="">{t('devices.form.pick')}</option>
            {points.map((p) => (
              <option key={p.point_id} value={p.point_id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

/** What blocks Save (the hub re-checks every rule). */
export function profileReady(p: Profile, hardware: DeviceType): boolean {
  if (hardware !== 'rider' && p.screens.length === 0) return false;
  if (p.access === 'listed' && (p.staffIds.length < 1 || p.staffIds.length > 20)) return false;
  if (needsPoint(p.screens) && p.pointId === '') return false;
  return true;
}

/**
 * ⚠️ 05a v1.0.8 §6.8 (owner 2026-11-28 QA-R3, BUG-4): the forms use the staff (Pulse) look like the other Manager tools —
 * `.msg` banners, `.btn` buttons, `.ico` icons — never the kit's `pos-*` classes, which the staff entry does not load.
 */
export function FormShell({ children, error, stale, onReload }: { children: ReactNode; error: string | null; stale: boolean; onReload: () => void }) {
  return (
    <div className="dv__form card">
      {stale && (
        <div className="msg c-warn" role="status" data-stale="">
          <Ico name="sync" />
          <span>
            {t('stale.title')}
            <small>{t('stale.body')}</small>
          </span>
          <button type="button" className="btn" onClick={onReload}>
            <Ico name="sync" />
            {t('stale.reload')}
          </button>
        </div>
      )}
      {error !== null && (
        <div className="msg c-danger" role="alert">
          <Ico name="warn" />
          <span>{error}</span>
        </div>
      )}
      {children}
    </div>
  );
}

/** The forms' primary button: disabled while busy; after 3 s busy, a "taking longer" note (the kit BusyButton's rule). */
export function SaveButton({ busy, disabled, onClick, children }: { busy: boolean; disabled: boolean; onClick: () => void; children: ReactNode }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [busy]);
  return (
    <>
      <button type="button" className="btn btn--primary" disabled={busy || disabled} aria-busy={busy ? true : undefined} onClick={onClick}>
        {children}
      </button>
      {busy && slow && (
        <div className="msg c-warn" role="status">
          <span>{t('common.slow')}</span>
        </div>
      )}
    </>
  );
}

const HARDWARE: DeviceType[] = ['tablet', 'cashier_kiosk', 'kds', 'phone', 'rider'];
/** the kinds named after their first person */
const named = (h: DeviceType) => h === 'phone' || h === 'rider';

export function ApproveForm({
  api,
  request,
  people,
  existingNames = [],
  onDone,
  onCancel,
}: {
  api: DevicesApi;
  people: PickPerson[];
  /** 05a v1.0.14 HA-9: the names of the unrevoked devices, for the next free "Counter N" */
  existingNames?: readonly string[];
  /** the waiting request this approves, or null for a request the approver has only a code for */
  request: PendingRequest | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const app = useRiderApp(); // ⚠️ 12r v0.12 SW-3
  const hint = request?.hardware_hint ?? null;
  const [hardware, setHardware] = useState<DeviceType>(hint ?? 'cashier_kiosk');
  const [preset, setPreset] = useState(false); // OT-1: the "Order taker tablet" preset is picked
  const [code, setCode] = useState(''); // always typed, never prefilled (§6.3)
  const given = request?.device_name.trim() ?? '';
  const [name, setName] = useState(given !== '' ? given : suggestName(hint ?? 'cashier_kiosk', null, existingNames));
  const [edited, setEdited] = useState(given !== '');
  const [profile, setProfile] = useState<Profile>(defaultsFor(hint));
  // 05a v1.0.14 HA-10 (QA28 #7): once access, people or screens were changed, a type switch keeps them
  const [touched, setTouched] = useState(false);
  const [note, setNote] = useState('');
  const [stationId, setStationId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; stale: boolean } | null>(null);
  const { points, stations } = usePlaces(api);

  const pickHardware = (h: DeviceType | typeof ORDER_TAKER) => {
    if (h === ORDER_TAKER) {
      setPreset(true);
      setHardware('tablet');
      setProfile(orderTakerProfile());
      setNote('');
      if (!edited) setName(suggestName('tablet', null, existingNames));
      return;
    }
    setPreset(false);
    setHardware(h);
    // ⚠️ Changed by 05a v1.0.14 (HA-10, QA28 #7): was setProfile(defaultsFor(h)) on every switch, silently
    const current = { ...profile, pointId: profile.pointId === '' ? null : profile.pointId };
    const next = profileForKind(current, touched && h !== 'kds', { ...defaultsFor(h), pointId: null }, screensOffered(h));
    const staffIds = h === 'rider' ? next.profile.staffIds.filter((id) => people.some((x) => x.staff_id === id && x.may_ride === true)) : next.profile.staffIds;
    setProfile({ ...next.profile, staffIds, screens: next.profile.screens as ScreenKey[], pointId: next.profile.pointId ?? '' });
    setNote(droppedNote(h, next.dropped as ScreenKey[], next.fellBack));
    const first = people.find((x) => x.staff_id === staffIds[0]);
    if (!edited) setName(suggestName(h, named(h) && first !== undefined ? first.display_name : null, existingNames));
  };
  const isKds = hardware === 'kds';
  const ready = code.trim() !== '' && name.trim() !== '' && (isKds ? stationId !== '' : profileReady(profile, hardware));

  const submit = async () => {
    setBusy(true);
    setErr(null);
    const base = { display_code: code.trim(), device_type: hardware, device_name: name.trim(), ...(request === null ? {} : { request_id: request.request_id }) };
    const payload: ApprovePayload = isKds
      ? { ...base, station_id: stationId }
      : {
          ...base,
          access: profile.access,
          ...(profile.access === 'listed' ? { staff_ids: profile.staffIds } : {}),
          ...(hardware === 'rider' ? {} : { screens: profile.screens }),
          ...(needsPoint(profile.screens) ? { point_id: profile.pointId } : {}),
        };
    const answer = await api.approve(payload, api.newCommandId());
    setBusy(false);
    if (answer.ok) onDone();
    else setErr(errorText(answer.error));
  };

  return (
    <FormShell error={err === null || err.stale ? null : err.text} stale={err?.stale ?? false} onReload={onDone}>
      <h2>{t('devices.approve')}</h2>
      <label className="dv__field" data-field="code">
        {t('devices.form.code')}
        <input type="text" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        <small>{t('devices.form.code_hint')}</small>
      </label>
      <label className="dv__field" data-field="name">
        {t('devices.form.name')}
        <input type="text" maxLength={40} value={name} onChange={(e) => (setEdited(true), setName(e.target.value))} />
      </label>
      <label className="dv__field" data-field="hardware">
        {t('devices.form.hardware')}
        <select value={preset ? ORDER_TAKER : hardware} onChange={(e) => pickHardware(e.target.value as DeviceType)}>
          {HARDWARE.filter((h) => h !== 'rider' || app || hint === 'rider').map((h) => (
            <option key={h} value={h}>
              {t(`devices.hw.${h}` as MessageKey)}
            </option>
          ))}
          <option value={ORDER_TAKER}>{t('devices.hw.order_taker')}</option>
        </select>
        {note !== '' && (
          <small role="status" data-kind-note="">
            {note}
          </small>
        )}
      </label>
      {isKds ? (
        <label className="dv__field" data-field="station">
          {t('devices.form.station')}
          <select value={stationId} onChange={(e) => setStationId(e.target.value)}>
            <option value="">{t('devices.form.pick')}</option>
            {stations.map((s) => (
              <option key={s.station_id} value={s.station_id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <ProfileFields
          hardware={hardware}
          value={profile}
          onChange={(next) => {
            setTouched(true);
            setProfile(next);
            const first = people.find((x) => x.staff_id === next.staffIds[0]);
            if (!edited && named(hardware) && first !== undefined) setName(suggestName(hardware, first.display_name));
          }}
          people={hardware === 'rider' ? people.filter((p) => p.may_ride === true) : people} // 05a v1.0.20 §6.8
          points={points}
        />
      )}
      <div className="row dv__acts">
        <button type="button" className="btn" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <SaveButton busy={busy} disabled={!ready} onClick={() => void submit()}>
          {t('devices.approve')}
        </SaveButton>
      </div>
    </FormShell>
  );
}

export type { DeviceRow, SetProfilePayload };
