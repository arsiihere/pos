import { deliveryCharge, type DeliveryChargeRule } from '@pos/domain';
import type { DeliverySettingsBody } from '@pos/events';
import { useEffect, useState, type ReactNode } from 'react';
import type { CloudAdmin, TaxClass } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { SavedChip, useFlash } from '../../../components/FlashChip';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { Switch } from '../../../components/Switch';
import { fill } from '../../../i18n/en';
import { t, typeClass } from '../../../i18n';
import { useCloudDown } from '../cloud';
import { errorText } from '../form';
import { useDirtyForm } from '../guard';
import { formatRupees, parseRupees, shownRupees } from '../money';
import { BranchSelect, Page } from '../Shell';
import { usePhone } from '../../../app/phone';

// ⚠️ 12 v1.4 §11 task 2b (01a v2.21 A-1, plain kit forms): Restaurant → Delivery (#/delivery), per branch. Four parts,
// each saved on its own with the cloud's whole-document PUT: the branch's settings (on / off, default charge, rider
// float max), the tenant's charge item (its name on the bill and its tax class), the areas (name, travel minutes,
// minimum order, active) and the charge rules (ordered; the first that fits sets the charge, CR-1 – CR-5), with a
// "try it" line that runs the same `deliveryCharge` the hub runs. Money is typed in rupees (money.ts).
// ⚠️ 12 v1.5 DR-4 (01a v2.22; QA 2026-12-20): each area's nicknames (other names callers use, found by the order
// screen's area search), ≤ 5, 1 – 40 letters, no repeat in any case: the cloud's DeliveryAreaBody rules, checked here first.

interface AreaDraft {
  area_id: string | null;
  name: string;
  minutes: string;
  min_order: string;
  is_active: boolean;
  aliases: string[];
}
interface RuleDraft {
  area_id: string | null;
  min: string;
  max: string;
  charge: string;
}
interface Draft {
  enabled: boolean;
  default_charge: string;
  float_max: string;
  /** ⚠️ 12r v0.12 SW-1 */
  rider_app: boolean;
  door_card: boolean;
  /** ⚠️ 12r v0.10 MP-3: "31.36984, 74.18512", or empty */
  point: string;
  tracking: boolean;
  online: boolean;
  item_name: string;
  item_tax_class: string;
  areas: AreaDraft[];
  rules: RuleDraft[];
}

const MAX_TRAVEL_MINUTES = 120;
export const MAX_ALIASES = 5;
export const MAX_ALIAS_LENGTH = 40;

/** Why a nickname can't be added to an area's list (the cloud's DeliveryAreaBody rules), or null. */
export function aliasRefusal(list: readonly string[], text: string): 'empty' | 'long' | 'repeat' | 'full' | null {
  const a = text.trim();
  if (a === '') return 'empty';
  if (list.length >= MAX_ALIASES) return 'full';
  if (a.length > MAX_ALIAS_LENGTH) return 'long';
  if (list.some((x) => x.toLowerCase() === a.toLowerCase())) return 'repeat';
  return null;
}
const blankRupees = (minor: number | null) => (minor === null ? '' : formatRupees(minor));
const areaDraft = (a: { area_id: string; name: string; travel_ms: number; min_order_minor: number | null; is_active: boolean; aliases?: string[] | undefined }): AreaDraft => ({
  area_id: a.area_id,
  name: a.name,
  minutes: String(Math.round(a.travel_ms / 60_000)),
  min_order: blankRupees(a.min_order_minor),
  is_active: a.is_active,
  aliases: a.aliases ?? [],
});

type Part = 'settings' | 'item' | 'areas' | 'rules';
type Parsed<T> = { ok: true; value: T } | { ok: false; field: string; why?: 'delivery.err.point_first' };

function optionalRupees(text: string): { ok: true; value: number | null } | { ok: false } {
  if (text.trim() === '') return { ok: true, value: null };
  return parseRupees(text);
}

type SettingsBody = Required<Pick<DeliverySettingsBody, 'enabled' | 'default_charge_minor' | 'float_max_minor' | 'rider_app_enabled' | 'door_card_enabled' | 'rider_tracking_enabled' | 'rider_online_enabled' | 'branch_lat' | 'branch_lng'>>;

/** ⚠️ 12r v0.10 MP-3: the restaurant's point, typed or pasted as a map shows it; empty = none; undefined = not a point. */
export function parsePoint(text: string): { lat: number; lng: number } | null | undefined {
  if (text.trim() === '') return null;
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (m === null) return undefined;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
}

function parseSettings(d: Draft): Parsed<SettingsBody> {
  const charge = parseRupees(d.default_charge);
  if (!charge.ok) return { ok: false, field: 'default_charge' };
  const float = parseRupees(d.float_max);
  if (!float.ok) return { ok: false, field: 'float_max' };
  const point = parsePoint(d.point);
  if (point === undefined) return { ok: false, field: 'branch_point' };
  if (point === null && d.tracking) return { ok: false, field: 'branch_point', why: 'delivery.err.point_first' }; // GT-8
  return { ok: true, value: { enabled: d.enabled, default_charge_minor: charge.value, float_max_minor: float.value, rider_app_enabled: d.rider_app, door_card_enabled: d.door_card, rider_tracking_enabled: d.tracking, rider_online_enabled: d.online, branch_lat: point?.lat ?? null, branch_lng: point?.lng ?? null } };
}

function parseAreas(d: Draft): Parsed<Array<{ area_id?: string; name: string; travel_ms: number; min_order_minor: number | null; is_active: boolean; aliases: string[] }>> {
  const out = [];
  for (const [i, a] of d.areas.entries()) {
    if (a.name.trim() === '' || a.name.trim().length > 60) return { ok: false, field: `areas.${i}.name` };
    const minutes = Number(a.minutes.trim());
    if (a.minutes.trim() === '' || !Number.isInteger(minutes) || minutes < 0 || minutes > MAX_TRAVEL_MINUTES) return { ok: false, field: `areas.${i}.minutes` };
    const min = optionalRupees(a.min_order);
    if (!min.ok) return { ok: false, field: `areas.${i}.min_order` };
    out.push({ ...(a.area_id === null ? {} : { area_id: a.area_id }), name: a.name.trim(), travel_ms: minutes * 60_000, min_order_minor: min.value, is_active: a.is_active, aliases: a.aliases });
  }
  return { ok: true, value: out };
}

function parseRules(d: Draft): Parsed<DeliveryChargeRule[]> {
  const out: DeliveryChargeRule[] = [];
  for (const [i, r] of d.rules.entries()) {
    const min = optionalRupees(r.min);
    if (!min.ok) return { ok: false, field: `rules.${i}.min` };
    const max = optionalRupees(r.max);
    if (!max.ok || (max.value !== null && (max.value < 1 || (min.value !== null && min.value >= max.value)))) return { ok: false, field: `rules.${i}.max` };
    const charge = parseRupees(r.charge);
    if (!charge.ok) return { ok: false, field: `rules.${i}.charge` };
    out.push({ area_id: r.area_id, min_amount_minor: min.value, max_amount_minor: max.value, charge_minor: charge.value });
  }
  return { ok: true, value: out };
}

interface Loaded {
  branchId: string;
  stored: Draft;
  taxClasses: TaxClass[];
}

async function read(api: CloudAdmin, branchId: string): Promise<{ ok: true; value: Loaded } | { ok: false; text: string }> {
  const [settings, areas, rules, item, menu] = await Promise.all([
    api.getDeliverySettings(branchId),
    api.getDeliveryAreas(branchId),
    api.getDeliveryChargeRules(branchId),
    api.getDeliveryChargeItem(),
    api.getMenu({ status: 'active', limit: 1 }),
  ]);
  for (const r of [settings, areas, rules, item]) if (!r.ok) return { ok: false, text: errorText(r.error) ?? t('errors.UNKNOWN') };
  if (!settings.ok || !areas.ok || !rules.ok || !item.ok) return { ok: false, text: '' };
  const s = settings.data.settings;
  const ci = item.data.charge_item;
  return {
    ok: true,
    value: {
      branchId,
      taxClasses: menu.ok ? menu.data.tax_classes.filter((c) => c.archived_at === null) : [],
      stored: {
        enabled: s.enabled,
        default_charge: formatRupees(s.default_charge_minor),
        float_max: formatRupees(s.float_max_minor),
        rider_app: s.rider_app_enabled ?? false,
        door_card: s.door_card_enabled ?? false,
        point: s.branch_lat == null || s.branch_lng == null ? '' : `${s.branch_lat}, ${s.branch_lng}`,
        tracking: s.rider_tracking_enabled ?? false,
        online: s.rider_online_enabled ?? false,
        item_name: ci?.name ?? t('delivery.item.default_name'),
        item_tax_class: ci?.tax_class_id ?? '',
        areas: areas.data.areas.map(areaDraft),
        rules: rules.data.rules.map((r) => ({ area_id: r.area_id, min: blankRupees(r.min_amount_minor), max: blankRupees(r.max_amount_minor), charge: formatRupees(r.charge_minor) })),
      },
    },
  };
}

/** a setting with one sentence and its switch at the end (12r, frame OwnerDelivery) */
function SwitchCard({ title, help, checked, onChange }: { title: string; help: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="pos-switchcard">
      <span>
        <strong>{title}</strong>
        <small>{help}</small>
      </span>
      <Switch checked={checked} name={title} label="" onChange={onChange} />
    </div>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function DeliveryView({ api, branchId, branchIds, onBranch }: { api: CloudAdmin; branchId: string; branchIds: readonly string[]; onBranch: (id: string) => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Part | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Part, string>>>({});
  const [bad, setBad] = useState<string | null>(null);
  const [savedPart, setSavedPart] = useState<Part | null>(null);
  const [tryArea, setTryArea] = useState<string>('');
  const [tryAmount, setTryAmount] = useState('');
  // the nickname being typed and why the last add was refused, per area row
  const [aliasText, setAliasText] = useState<Record<number, string>>({});
  const [aliasWhy, setAliasWhy] = useState<Record<number, 'long' | 'repeat' | 'full' | null>>({});
  const saved = useFlash();
  const down = useCloudDown(api);
  const phone = usePhone();

  useEffect(() => {
    let live = true;
    setLoaded(null);
    setDraft(null);
    setLoadError(null);
    void read(api, branchId).then((r) => {
      if (!live) return;
      if (r.ok) {
        setLoaded(r.value);
        setDraft(r.value.stored);
      } else setLoadError(r.text);
    });
    return () => {
      live = false;
    };
  }, [api, branchId]);

  const changed: Record<Part, boolean> =
    loaded === null || draft === null
      ? { settings: false, item: false, areas: false, rules: false }
      : {
          settings: draft.enabled !== loaded.stored.enabled || draft.default_charge !== loaded.stored.default_charge || draft.float_max !== loaded.stored.float_max || draft.rider_app !== loaded.stored.rider_app || draft.door_card !== loaded.stored.door_card ||
            draft.point !== loaded.stored.point || draft.tracking !== loaded.stored.tracking || draft.online !== loaded.stored.online,
          item: draft.item_name !== loaded.stored.item_name || draft.item_tax_class !== loaded.stored.item_tax_class,
          areas: !same(draft.areas, loaded.stored.areas),
          rules: !same(draft.rules, loaded.stored.rules),
        };
  const anyChanged = Object.values(changed).some(Boolean);
  useDirtyForm(anyChanged ? { name: t('delivery.title'), fields: (Object.keys(changed) as Part[]).filter((p) => changed[p]).map((p) => t(`delivery.${p}.title`).toLowerCase()) } : null);

  const select = <BranchSelect branchIds={branchIds} value={branchId} onChange={onBranch} disabled={anyChanged} />;
  const shell = (body: ReactNode) => (
    <Page api={api} title={t('delivery.title')} after={phone ? undefined : select}>
      {phone && <div className="pos-branchpick">{select}</div>}
      {body}
    </Page>
  );
  if (loadError !== null) return shell(<Banner tone="danger" text={loadError === '' ? t('errors.UNKNOWN') : loadError} />);
  if (loaded === null || draft === null) return shell(<Skeleton lines={6} />);

  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setArea = (i: number, patch: Partial<AreaDraft>) => set({ areas: draft.areas.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const addAlias = (i: number) => {
    const area = draft.areas[i]!;
    const text = aliasText[i] ?? '';
    const why = aliasRefusal(area.aliases, text);
    if (why === 'empty') return;
    setAliasWhy((w) => ({ ...w, [i]: why }));
    if (why !== null) return;
    setArea(i, { aliases: [...area.aliases, text.trim()] });
    setAliasText((x) => ({ ...x, [i]: '' }));
  };
  const removeAlias = (i: number, alias: string) => {
    setArea(i, { aliases: draft.areas[i]!.aliases.filter((x) => x !== alias) });
    setAliasWhy((w) => ({ ...w, [i]: null }));
  };
  const setRule = (i: number, patch: Partial<RuleDraft>) => set({ rules: draft.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const moveRule = (i: number, by: -1 | 1) => {
    const next = [...draft.rules];
    const [r] = next.splice(i, 1);
    next.splice(i + by, 0, r!);
    set({ rules: next });
  };

  async function save(part: Part) {
    if (draft === null || loaded === null || busy !== null) return;
    setBad(null);
    setErrors((e) => ({ ...e, [part]: undefined }));
    const fail = (field: string, why: 'delivery.err.check_field' | 'delivery.err.point_first' = 'delivery.err.check_field') => {
      setBad(field);
      setErrors((e) => ({ ...e, [part]: t(why) }));
    };
    let result: { ok: true } | { ok: false; text: string };
    let stored: Partial<Draft> = {};
    setBusy(part);
    if (part === 'settings') {
      const p = parseSettings(draft);
      if (!p.ok) {
        setBusy(null);
        return fail(p.field, p.why);
      }
      const r = await api.putDeliverySettings(branchId, p.value);
      result = r.ok ? { ok: true } : { ok: false, text: errorText(r.error) ?? t('errors.UNKNOWN') };
      stored = { enabled: draft.enabled, default_charge: draft.default_charge, float_max: draft.float_max, rider_app: draft.rider_app, door_card: draft.door_card, point: draft.point, tracking: draft.tracking, online: draft.online };
    } else if (part === 'item') {
      if (draft.item_name.trim() === '' || draft.item_name.trim().length > 60) {
        setBusy(null);
        return fail('item_name');
      }
      if (draft.item_tax_class === '') {
        setBusy(null);
        return fail('item_tax_class');
      }
      const r = await api.putDeliveryChargeItem({ name: draft.item_name.trim(), tax_class_id: draft.item_tax_class });
      result = r.ok ? { ok: true } : { ok: false, text: errorText(r.error) ?? t('errors.UNKNOWN') };
      stored = { item_name: draft.item_name.trim(), item_tax_class: draft.item_tax_class };
    } else if (part === 'areas') {
      const p = parseAreas(draft);
      if (!p.ok) {
        setBusy(null);
        return fail(p.field);
      }
      const r = await api.putDeliveryAreas(branchId, { areas: p.value });
      if (r.ok) {
        // the cloud mints new areas' ids and keeps an area taken off the list as inactive: show its list
        const areas = r.data.areas.map(areaDraft);
        stored = { areas };
        setDraft({ ...draft, areas });
      }
      result = r.ok ? { ok: true } : { ok: false, text: errorText(r.error) ?? t('errors.UNKNOWN') };
    } else {
      const p = parseRules(draft);
      if (!p.ok) {
        setBusy(null);
        return fail(p.field);
      }
      const r = await api.putDeliveryChargeRules(branchId, { rules: p.value });
      result = r.ok ? { ok: true } : { ok: false, text: errorText(r.error) ?? t('errors.UNKNOWN') };
      stored = { rules: draft.rules };
    }
    setBusy(null);
    if (!result.ok) {
      setErrors((e) => ({ ...e, [part]: result.text }));
      return;
    }
    setLoaded({ ...loaded, stored: { ...loaded.stored, ...stored } });
    setSavedPart(part);
    saved.flash();
  }

  const fieldClass = (field: string) => `pos-field${bad === field ? ' pos-field--error' : ''}`;
  const footer = (part: Part) => (
    <>
      {errors[part] !== undefined && <Banner tone="danger" text={errors[part]!} />}
      <div className="pos-section__tools">
        <SavedChip shown={saved.shown && savedPart === part} />
        <BusyButton busy={busy === part} primary disabled={down || !changed[part] || (busy !== null && busy !== part)} type="button" onClick={() => void save(part)}>
          {t('delivery.save')}
        </BusyButton>
      </div>
    </>
  );

  const activeAreas = draft.areas.filter((a) => a.area_id !== null && a.is_active);
  const areaName = (id: string | null) => (id === null ? t('delivery.rules.any_area') : (draft.areas.find((a) => a.area_id === id)?.name ?? id));
  const tryParsed = parseRules(draft);
  const tryMoney = parseRupees(tryAmount);
  const defaultMoney = parseRupees(draft.default_charge);
  const tryResult =
    tryParsed.ok && tryMoney.ok && defaultMoney.ok ? deliveryCharge(tryParsed.value, defaultMoney.value, tryArea === '' ? null : tryArea, tryMoney.value) : null;

  return shell(
    <>
      <p className={`${typeClass('body')} pos-intro`}>{t('delivery.intro')}</p>

      <section className="pos-section pos-settings" data-part="settings">
        <div className="pos-section__head">
          <h2>{t('delivery.settings.title')}</h2>
          <p>{t('delivery.settings.help')}</p>
        </div>
        <div className="pos-settings__switches">
          <Switch checked={draft.enabled} name="enabled" label={t('delivery.settings.enabled')} onChange={(on) => set({ enabled: on })} />
        </div>
        <label className={fieldClass('default_charge')}>
          <span className="pos-field__label">{t('delivery.settings.default_charge')}</span>
          <input className="pos-input pos-input--mono" name="default_charge" inputMode="decimal" dir="ltr" value={draft.default_charge} onChange={(e) => set({ default_charge: e.target.value })} />
          <span className="pos-field__help">{t('delivery.settings.default_charge_help')}</span>
        </label>
        <label className={fieldClass('float_max')}>
          <span className="pos-field__label">{t('delivery.settings.float_max')}</span>
          <input className="pos-input pos-input--mono" name="float_max" inputMode="decimal" dir="ltr" value={draft.float_max} onChange={(e) => set({ float_max: e.target.value })} />
          <span className="pos-field__help">{t('delivery.settings.float_max_help')}</span>
        </label>
        {/* ⚠️ 12r v0.12 §3.1a SW-1, SW-3: the rider app; what counts only with it shows only with it */}
        <SwitchCard title={t('delivery.settings.rider_app')} help={t('delivery.settings.rider_app_help')} checked={draft.rider_app} onChange={(on) => set({ rider_app: on })} />
        {draft.rider_app && (
          <>
            {/* ⚠️ 12r v0.10 DP-1, MP-3, GT-8, RL-8 (01a v2.28, v2.26 S-1; frame OwnerDelivery) */}
            <SwitchCard title={t('delivery.settings.door_card')} help={t('delivery.settings.door_card_help')} checked={draft.door_card} onChange={(on) => set({ door_card: on })} />
            <SwitchCard title={t('delivery.settings.tracking')} help={t('delivery.settings.tracking_help')} checked={draft.tracking} onChange={(on) => set({ tracking: on })} />
            <SwitchCard title={t('delivery.settings.online')} help={t('delivery.settings.online_help')} checked={draft.online} onChange={(on) => set({ online: on })} />
            <label className={fieldClass('branch_point')}>
              <span className="pos-field__label">{t('delivery.settings.point')}</span>
              <input className="pos-input pos-input--mono" name="branch_point" autoComplete="off" dir="ltr" placeholder="31.36984, 74.18512" value={draft.point} onChange={(e) => set({ point: e.target.value })} />
              <span className="pos-field__help">{t('delivery.settings.point_help')}</span>
            </label>
          </>
        )}
        {footer('settings')}
      </section>

      <section className="pos-section pos-settings" data-part="item">
        <div className="pos-section__head">
          <h2>{t('delivery.item.title')}</h2>
          <p>{t('delivery.item.help')}</p>
        </div>
        <label className={fieldClass('item_name')}>
          <span className="pos-field__label">{t('delivery.item.name')}</span>
          <input className="pos-input" name="item_name" autoComplete="off" value={draft.item_name} onChange={(e) => set({ item_name: e.target.value })} />
        </label>
        <label className={fieldClass('item_tax_class')}>
          <span className="pos-field__label">{t('delivery.item.tax_class')}</span>
          <select className="pos-select" name="item_tax_class" value={draft.item_tax_class} onChange={(e) => set({ item_tax_class: e.target.value })}>
            <option value="">{t('delivery.item.tax_class_pick')}</option>
            {loaded.taxClasses.map((c) => (
              <option key={c.tax_class_id} value={c.tax_class_id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {footer('item')}
      </section>

      <section className="pos-section pos-settings" data-part="areas">
        <div className="pos-section__head">
          <h2>{t('delivery.areas.title')}</h2>
          <p>{t('delivery.areas.help')}</p>
        </div>
        {draft.areas.length === 0 && <p className={typeClass('caption')}>{t('delivery.areas.empty')}</p>}
        {draft.areas.map((a, i) => (
          <div key={a.area_id ?? `new-${i}`} className="pos-row" data-area-row={i}>
            <label className={fieldClass(`areas.${i}.name`)}>
              <span className="pos-field__label">{t('delivery.areas.name')}</span>
              <input className="pos-input" name="area_name" autoComplete="off" value={a.name} onChange={(e) => setArea(i, { name: e.target.value })} />
            </label>
            <label className={fieldClass(`areas.${i}.minutes`)}>
              <span className="pos-field__label">{t('delivery.areas.minutes')}</span>
              <input className="pos-input pos-input--mono" name="area_minutes" inputMode="numeric" dir="ltr" value={a.minutes} onChange={(e) => setArea(i, { minutes: e.target.value })} />
            </label>
            <label className={fieldClass(`areas.${i}.min_order`)}>
              <span className="pos-field__label">{t('delivery.areas.min_order')}</span>
              <input className="pos-input pos-input--mono" name="area_min_order" inputMode="decimal" dir="ltr" placeholder={t('delivery.none')} value={a.min_order} onChange={(e) => setArea(i, { min_order: e.target.value })} />
            </label>
            <Switch checked={a.is_active} name={fill(t('delivery.areas.active_n'), { name: a.name })} label={t('delivery.areas.active')} onChange={(on) => setArea(i, { is_active: on })} />
            <div className="pos-field" data-aliases={i}>
              <span className="pos-field__label">{t('delivery.areas.aliases')}</span>
              <div className="pos-chips">
                {a.aliases.map((alias) => (
                  <span key={alias} className="pos-chip" data-alias={alias}>
                    {alias}
                    <button type="button" className="pos-btn" aria-label={fill(t('delivery.areas.alias_remove_n'), { alias })} onClick={() => removeAlias(i, alias)}>
                      <Icon name="x" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="pos-row">
                <input
                  className="pos-input"
                  name="area_alias"
                  autoComplete="off"
                  maxLength={MAX_ALIAS_LENGTH + 20}
                  placeholder={t('delivery.areas.alias_placeholder')}
                  aria-label={fill(t('delivery.areas.alias_for_n'), { name: a.name })}
                  value={aliasText[i] ?? ''}
                  onChange={(e) => setAliasText((x) => ({ ...x, [i]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    addAlias(i);
                  }}
                />
                <button type="button" className="pos-btn" disabled={a.aliases.length >= MAX_ALIASES} onClick={() => addAlias(i)}>
                  {t('delivery.areas.alias_add')}
                </button>
              </div>
              {a.aliases.length >= MAX_ALIASES ? (
                <span className={typeClass('caption')}>{t('delivery.areas.alias_full')}</span>
              ) : aliasWhy[i] === 'long' ? (
                <span className={typeClass('caption')}>{t('delivery.areas.alias_long')}</span>
              ) : aliasWhy[i] === 'repeat' ? (
                <span className={typeClass('caption')}>{t('delivery.areas.alias_repeat')}</span>
              ) : (
                <span className={typeClass('caption')}>{t('delivery.areas.aliases_help')}</span>
              )}
            </div>
            {a.area_id === null && (
              <button type="button" className="pos-btn" aria-label={t('delivery.remove')} onClick={() => set({ areas: draft.areas.filter((_, j) => j !== i) })}>
                <Icon name="x" />
              </button>
            )}
          </div>
        ))}
        <div className="pos-row">
          <button type="button" className="pos-btn" data-add="area" disabled={draft.areas.length >= 100} onClick={() => set({ areas: [...draft.areas, { area_id: null, name: '', minutes: '30', min_order: '', is_active: true, aliases: [] }] })}>
            <Icon name="plus" />
            {t('delivery.areas.add')}
          </button>
        </div>
        {footer('areas')}
      </section>

      <section className="pos-section pos-settings" data-part="rules">
        <div className="pos-section__head">
          <h2>{t('delivery.rules.title')}</h2>
          <p>{t('delivery.rules.help')}</p>
        </div>
        {changed.areas && <p className={typeClass('caption')}>{t('delivery.rules.save_areas_first')}</p>}
        {draft.rules.length === 0 && <p className={typeClass('caption')}>{t('delivery.rules.empty')}</p>}
        {draft.rules.map((r, i) => (
          <div key={i} className="pos-row pos-rulerow" data-rule-row={i}>
            <span className={typeClass('caption')}>{fill(t('delivery.rules.n'), { n: String(i + 1) })}</span>
            <label className="pos-field">
              <span className="pos-field__label">{t('delivery.rules.area')}</span>
              <select className="pos-select" name="rule_area" value={r.area_id ?? ''} onChange={(e) => setRule(i, { area_id: e.target.value === '' ? null : e.target.value })}>
                <option value="">{t('delivery.rules.any_area')}</option>
                {r.area_id !== null && !activeAreas.some((a) => a.area_id === r.area_id) && <option value={r.area_id}>{areaName(r.area_id)}</option>}
                {activeAreas.map((a) => (
                  <option key={a.area_id!} value={a.area_id!}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={fieldClass(`rules.${i}.min`)}>
              <span className="pos-field__label">{t('delivery.rules.min')}</span>
              <input className="pos-input pos-input--mono" name="rule_min" inputMode="decimal" dir="ltr" placeholder={t('delivery.none')} value={r.min} onChange={(e) => setRule(i, { min: e.target.value })} />
            </label>
            <label className={fieldClass(`rules.${i}.max`)}>
              <span className="pos-field__label">{t('delivery.rules.max')}</span>
              <input className="pos-input pos-input--mono" name="rule_max" inputMode="decimal" dir="ltr" placeholder={t('delivery.none')} value={r.max} onChange={(e) => setRule(i, { max: e.target.value })} />
            </label>
            <label className={fieldClass(`rules.${i}.charge`)}>
              <span className="pos-field__label">{t('delivery.rules.charge')}</span>
              <input className="pos-input pos-input--mono" name="rule_charge" inputMode="decimal" dir="ltr" value={r.charge} onChange={(e) => setRule(i, { charge: e.target.value })} />
            </label>
            <div className="pos-rowact">
              <button type="button" className="pos-btn" aria-label={t('delivery.rules.up')} disabled={i === 0} onClick={() => moveRule(i, -1)}>
                <Icon name="chevron-up" />
              </button>
              <button type="button" className="pos-btn" aria-label={t('delivery.rules.down')} disabled={i === draft.rules.length - 1} onClick={() => moveRule(i, 1)}>
                <Icon name="chevron" />
              </button>
              <button type="button" className="pos-btn" aria-label={t('delivery.remove')} onClick={() => set({ rules: draft.rules.filter((_, j) => j !== i) })}>
                <Icon name="x" />
              </button>
            </div>
          </div>
        ))}
        <div className="pos-row">
          <button type="button" className="pos-btn" data-add="rule" disabled={draft.rules.length >= 50} onClick={() => set({ rules: [...draft.rules, { area_id: null, min: '', max: '', charge: '0' }] })}>
            <Icon name="plus" />
            {t('delivery.rules.add')}
          </button>
        </div>
        <div className="pos-row" data-try="">
          <span className="pos-field__label">{t('delivery.try.title')}</span>
          <select className="pos-select" name="try_area" aria-label={t('delivery.rules.area')} value={tryArea} onChange={(e) => setTryArea(e.target.value)}>
            <option value="">{t('delivery.rules.any_area')}</option>
            {activeAreas.map((a) => (
              <option key={a.area_id!} value={a.area_id!}>
                {a.name}
              </option>
            ))}
          </select>
          <input className="pos-input pos-input--mono" name="try_amount" inputMode="decimal" dir="ltr" aria-label={t('delivery.try.amount')} placeholder={t('delivery.try.amount')} value={tryAmount} onChange={(e) => setTryAmount(e.target.value)} />
          <output data-try-result="">{tryResult === null ? '' : tryResult === 0 ? t('delivery.try.free') : fill(t('delivery.try.charge'), { amount: shownRupees(tryResult) })}</output>
        </div>
        {footer('rules')}
      </section>
    </>,
  );
}
