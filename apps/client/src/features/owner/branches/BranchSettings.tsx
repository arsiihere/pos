import { Segmented } from '../../../components/Segmented';
import type { BranchSettingsPatchRequest } from '@pos/events';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePhone } from '../../../app/phone';
import type { BranchDetail, CloudAdmin } from '../../../api/cloud-admin';
import { navigate } from '../../../app/router';
import { ActionBar } from '../../../components/ActionBar';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { StaleBanner } from '../../../components/StaleBanner';
import { Switch } from '../../../components/Switch';
import { fill } from '../../../i18n/en';
import { t } from '../../../i18n';
import { useCloudDown } from '../cloud';
import { errorText, useReveal } from '../form';
import { formatRupees, parseRupees } from '../money';
import { useDirtyForm, useLeave } from '../guard';
import { Page } from '../Shell';
import { Choice } from '../ordering/Choice';
import { chipRows, chipsPatch, CompChips, type ChipRow } from './CompChips';
import { engineFieldLabel, engineState, enginePatch, KitchenTiming, type EngineState } from './KitchenTiming';

// 01b §8 #/branches/:id/settings (01b-S07, §6.10, B16): tax on or off, the stale-day hours (1–48) and the
// second Start-day gap (0–12). The form checks the ranges and stale > gap before sending, then PATCHes only
// the changed fields (the server re-checks the merged row).
// Pulse (hand-off 01b-S07): no tabs; sections 820 wide, hour fields 240. Phone: icon-only back, Save
// settings full width in the bottom action bar (BranchSettingsPhone).
const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);
// 08d (08 Part D S16; 01a row A-1, 01b row B-2): the daily sheet's variance limits, the ranges of the cloud wire
// (staff.ts BranchEngineSettings). The percent is typed with up to 2 decimals and sent in basis points (1 bp = 0.01 %,
// so every bp the cloud takes can be typed); the value is typed in rupees and sent in minor units. Both are hundredths,
// so money.ts's parse / format serve both.
const VARIANCE_PCT_BP = { min: 1, max: 10_000 } as const;
const VARIANCE_VALUE_MINOR = { min: 0, max: 100_000_000 } as const;
// ⚠️ 08 v1.4.9 E6-6, E6-20: 0 is "Never ask", so the box starts at 1 bp
const PRICE_ALERT_BP = { min: 1, max: 5_000 } as const;
const PRICE_ALERT_DEFAULT_BP = 500;
// 15 v0.3 O-10: typed in rupees, sent in minor units; off = null
const ORDER_APPROVAL_MINOR = { min: 1, max: 1_000_000_000 } as const;
const inRange = (text: string, range: { min: number; max: number }): number => {
  const parsed = parseRupees(text);
  return parsed.ok && parsed.value >= range.min && parsed.value <= range.max ? parsed.value : NaN;
};

// The back link (the only exit on a phone, where Cancel is not shown) goes through the unsaved-changes
// guard (S50 c) like Cancel does.
function BackLink() {
  const phone = usePhone();
  const leave = useLeave();
  return (
    <a
      className="pos-btn"
      href="#/branches"
      aria-label={t('branches.back')}
      onClick={(e) => {
        e.preventDefault();
        leave(() => navigate('/branches'));
      }}
    >
      <Icon name="back" flip />
      {!phone && t('branches.back_short')}
    </a>
  );
}

export function BranchSettings({ api, branchId }: { api: CloudAdmin; branchId: string }) {
  const [stored, setStored] = useState<BranchDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Bumped by Reload so the form starts again from the branch as it is now.
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let live = true;
    void api.getBranchSettings(branchId).then((result) => {
      if (!live) return;
      if (result.ok) setStored(result.data.branch);
      else setLoadError(errorText(result.error));
    });
    return () => {
      live = false;
    };
  }, [api, branchId]);

  const back = <BackLink />;

  if (stored === null) {
    return (
      <Page api={api} title={t('branches.title')} start={back}>
        {loadError !== null ? <Banner tone="danger" text={loadError} /> : <Skeleton lines={4} />}
      </Page>
    );
  }
  // 409 CONFIG_STALE (B23): Reload reads the branch again and drops the draft.
  async function reload() {
    const result = await api.getBranchSettings(branchId);
    if (result.ok) {
      setStored(result.data.branch);
      setEpoch((n) => n + 1);
    } else setLoadError(errorText(result.error));
  }
  return <SettingsForm key={`${stored.branch_id}:${epoch}`} api={api} stored={stored} onStored={setStored} onReload={() => void reload()} back={back} />;
}

function SettingsForm({
  api,
  stored,
  onStored,
  onReload,
  back,
}: {
  api: CloudAdmin;
  stored: BranchDetail;
  onStored: (next: BranchDetail) => void;
  onReload: () => void;
  back: ReactNode;
}) {
  const [tax, setTax] = useState(stored.tax_enabled);
  const [stale, setStale] = useState(String(stored.day_stale_after_hours));
  const [gap, setGap] = useState(String(stored.day_min_gap_hours));
  const [variancePct, setVariancePct] = useState(formatRupees(stored.inventory_variance_pct_bp));
  const [varianceValue, setVarianceValue] = useState(formatRupees(stored.inventory_variance_value_minor));
  const [countReminder, setCountReminder] = useState(stored.inventory_count_at_close); // ⚠️ 08 v1.4.7 E4-12
  const [neverAsk, setNeverAsk] = useState(stored.receipt_price_alert_bp === 0); // ⚠️ 08 v1.4.9 E6-20
  const [alertPct, setAlertPct] = useState(formatRupees(stored.receipt_price_alert_bp || PRICE_ALERT_DEFAULT_BP));
  const [approval, setApproval] = useState<'off' | 'above'>(stored.order_approval_over_minor === null ? 'off' : 'above'); // 15 v0.3 O-10
  const [approvalOver, setApprovalOver] = useState(stored.order_approval_over_minor === null ? '' : formatRupees(stored.order_approval_over_minor));
  const [prefilled, setPrefilled] = useState(stored.receive_prefilled); // 15 v0.3 O-18a
  const [errors, setErrors] = useState<{ stale?: string; gap?: string; pct?: string; value?: string; alert?: string; approval?: string }>({});
  const [banner, setBanner] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [engine, setEngine] = useState<EngineState>(() => engineState(stored));
  const [engineErrors, setEngineErrors] = useState<Record<string, string>>({});
  // 08c A-1: each chip with its Kind (the wire's kinds, index-aligned with the chips)
  const storedChips = useMemo(() => chipRows(stored.comp_reason_chips, stored.comp_reason_chip_kinds), [stored]);
  const [chips, setChips] = useState<ChipRow[]>(storedChips);
  const [chipsError, setChipsError] = useState<string | undefined>(undefined);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const [busy, setBusy] = useState(false);
  const down = useCloudDown(api);
  const leave = useLeave();
  const phone = usePhone();
  useReveal(changedElsewhere || banner, ['[data-stale]', '.pos-banner--danger', '.pos-banner--ok']);
  useReveal(Object.keys(errors).length + Object.keys(engineErrors).length + (chipsError === undefined ? 0 : 1) > 0 ? [errors, engineErrors, chipsError] : null, ['.pos-settings .pos-field--error']);

  const staleValue = whole(stale);
  const gapValue = whole(gap);
  const patch: Omit<BranchSettingsPatchRequest, 'expected_version'> = {};
  if (tax !== stored.tax_enabled) patch.tax_enabled = tax;
  if (staleValue !== stored.day_stale_after_hours) patch.day_stale_after_hours = staleValue;
  if (gapValue !== stored.day_min_gap_hours) patch.day_min_gap_hours = gapValue;
  const pctBp = inRange(variancePct, VARIANCE_PCT_BP);
  const valueMinor = inRange(varianceValue, VARIANCE_VALUE_MINOR);
  if (pctBp !== stored.inventory_variance_pct_bp) patch.inventory_variance_pct_bp = pctBp;
  if (valueMinor !== stored.inventory_variance_value_minor) patch.inventory_variance_value_minor = valueMinor;
  if (countReminder !== stored.inventory_count_at_close) patch.inventory_count_at_close = countReminder;
  const alertBp = neverAsk ? 0 : inRange(alertPct, PRICE_ALERT_BP);
  if (alertBp !== stored.receipt_price_alert_bp) patch.receipt_price_alert_bp = alertBp;
  const approvalMinor = approval === 'off' ? null : inRange(approvalOver, ORDER_APPROVAL_MINOR);
  if (approvalMinor !== stored.order_approval_over_minor) patch.order_approval_over_minor = approvalMinor;
  if (prefilled !== stored.receive_prefilled) patch.receive_prefilled = prefilled;
  const checked = enginePatch(engine, stored);
  Object.assign(patch, checked.patch);
  const checkedChips = chipsPatch(chips, storedChips);
  // 08c B-1: chips and kinds always go together (equal length)
  if (checkedChips.patch !== null) Object.assign(patch, checkedChips.patch);
  const fields: Record<string, string> = {
    tax_enabled: t('branches.tax'),
    day_stale_after_hours: t('branches.stale'),
    day_min_gap_hours: t('branches.gap'),
    comp_reason_chips: t('branches.chips'),
    inventory_variance_pct_bp: t('branches.variance.pct'),
    inventory_variance_value_minor: t('branches.variance.value'),
    inventory_count_at_close: t('branches.count_close'),
    receipt_price_alert_bp: t('dp.title'),
    order_approval_over_minor: t('branches.order_approval'),
    receive_prefilled: t('branches.receiving'),
  };
  // the kinds travel with the chips and are named once, as "Comp reasons"
  const changed = Object.keys(patch)
    .filter((k) => k !== 'comp_reason_chip_kinds')
    .map((k) => fields[k] ?? engineFieldLabel(k) ?? k);
  useDirtyForm(changed.length === 0 ? null : { name: fill(t('branches.settings_title'), { name: stored.name }), fields: changed });

  async function save() {
    const found: typeof errors = {};
    if (!(staleValue >= 1 && staleValue <= 48)) found.stale = t('branches.stale_range');
    if (!(gapValue >= 0 && gapValue <= 12)) found.gap = t('branches.gap_range');
    else if (found.stale === undefined && !(staleValue > gapValue)) found.gap = fill(t('branches.gap_not_less'), { n: String(staleValue) });
    if (Number.isNaN(pctBp)) found.pct = t('branches.variance.pct_range');
    if (Number.isNaN(valueMinor)) found.value = t('branches.variance.value_range');
    if (Number.isNaN(alertBp)) found.alert = t('branches.price_alert.range');
    if (Number.isNaN(approvalMinor)) found.approval = t('branches.order_approval.range');
    setErrors(found);
    setEngineErrors(checked.errors);
    setChipsError(checkedChips.error ?? undefined);
    if (Object.keys(found).length > 0 || Object.keys(checked.errors).length > 0 || checkedChips.error !== null) return;
    if (changed.length === 0) {
      navigate('/branches');
      return;
    }
    setBusy(true);
    setBanner(null);
    const result = await api.patchBranchSettings(stored.branch_id, { expected_version: stored.version, ...patch });
    setBusy(false);
    if (result.ok) {
      onStored(result.data.branch);
      setBanner({ tone: 'ok', text: fill(t('branches.settings_saved'), { name: result.data.branch.name }) });
      return;
    }
    if (result.error.kind === 'api' && result.error.code === 'CONFIG_STALE') {
      setChangedElsewhere(true);
      return;
    }
    if (result.error.kind === 'api' && result.error.code === 'VALIDATION_FAILED') {
      // The cloud names the field in details.issues; only the day-gap check has the gap message.
      const issues = result.error.details['issues'];
      const paths = Array.isArray(issues) ? (issues as { path?: unknown }[]).map((i) => String(i.path ?? '')) : [];
      if (paths.length === 0 || paths.some((p) => p.includes('day_'))) {
        setErrors({ gap: fill(t('branches.gap_not_less'), { n: String(staleValue) }) });
        return;
      }
    }
    setBanner({ tone: 'danger', text: errorText(result.error) ?? '' });
  }

  const saveButton = (
    <BusyButton primary size={phone ? 'lg block' : undefined} busy={busy} disabled={down || changedElsewhere} onClick={() => void save()}>
      {t('branches.save_settings')}
    </BusyButton>
  );
  const actions = phone ? undefined : (
    <>
      <button type="button" className="pos-btn" onClick={() => leave(() => navigate('/branches'))}>
        {t('common.cancel')}
      </button>
      {saveButton}
    </>
  );

  return (
    <Page api={api} title={fill(t('branches.settings_title'), { name: stored.name })} start={back} end={actions}>
      {changedElsewhere && <StaleBanner onReload={onReload} />}
      {banner !== null && <Banner tone={banner.tone} text={banner.text} />}
      <section className="pos-section pos-settings">
        <div className="pos-section__head">
          <h2>{t('branches.tax')}</h2>
          <p>{t('branches.tax_help')}</p>
        </div>
        <Switch checked={tax} label={t('branches.tax_switch')} onChange={setTax} />
      </section>
      <section className="pos-section pos-settings">
        <div className="pos-section__head">
          <h2>{t('branches.day')}</h2>
        </div>
        <label className={`pos-field${errors.stale !== undefined ? ' pos-field--error' : ''}`}>
          <span className="pos-field__label">{t('branches.stale')}</span>
          <span className="pos-input-affix pos-settings__hours">
            <input className="pos-input pos-input--mono" name="day_stale_after_hours" inputMode="numeric" value={stale} onChange={(e) => setStale(e.target.value)} />
            <span>{t('branches.hours')}</span>
          </span>
          {errors.stale !== undefined ? (
            <span className="pos-field__error">{errors.stale}</span>
          ) : (
            <span className="pos-field__help">{t('branches.stale_help')}</span>
          )}
        </label>
        <label className={`pos-field${errors.gap !== undefined ? ' pos-field--error' : ''}`}>
          <span className="pos-field__label">{t('branches.gap')}</span>
          <span className="pos-input-affix pos-settings__hours">
            <input className="pos-input pos-input--mono" name="day_min_gap_hours" inputMode="numeric" value={gap} onChange={(e) => setGap(e.target.value)} />
            <span>{t('branches.hours')}</span>
          </span>
          {errors.gap !== undefined ? (
            <span className="pos-field__error">{errors.gap}</span>
          ) : (
            <span className="pos-field__help">{t('branches.gap_help')}</span>
          )}
        </label>
      </section>
      <KitchenTiming branchId={stored.branch_id} state={engine} onChange={setEngine} errors={engineErrors} />
      <section className="pos-section pos-settings" data-group="inventory-variance">
        <div className="pos-section__head">
          <h2>{t('branches.variance')}</h2>
          <p>{t('branches.variance_help')}</p>
        </div>
        <label className={`pos-field${errors.pct !== undefined ? ' pos-field--error' : ''}`}>
          <span className="pos-field__label">{t('branches.variance.pct')}</span>
          <span className="pos-input-affix pos-settings__hours">
            <input className="pos-input pos-input--mono" name="inventory_variance_pct_bp" inputMode="decimal" value={variancePct} onChange={(e) => setVariancePct(e.target.value)} />
            <span>{t('branches.timing.unit_pct')}</span>
          </span>
          {errors.pct !== undefined && <span className="pos-field__error">{errors.pct}</span>}
        </label>
        <label className={`pos-field${errors.value !== undefined ? ' pos-field--error' : ''}`}>
          <span className="pos-field__label">{t('branches.variance.value')}</span>
          <span className="pos-input-affix pos-ltr pos-settings__hours">
            <span>{t('owner.menu.rupees')}</span>
            <input className="pos-input pos-input--mono" name="inventory_variance_value_minor" inputMode="decimal" value={varianceValue} onChange={(e) => setVarianceValue(e.target.value)} />
          </span>
          {errors.value !== undefined && <span className="pos-field__error">{errors.value}</span>}
        </label>
      </section>
      <section className="pos-section pos-settings" data-group="delivery-prices">
        <div className="pos-section__head">
          <h2>{t('dp.title')}</h2>
        </div>
        <label className={`pos-field${errors.alert !== undefined ? ' pos-field--error' : ''}`}>
          <span className="pos-field__label">{t('branches.price_alert')}</span>
          <span className="pos-input-affix pos-settings__hours">
            <input className="pos-input pos-input--mono" name="receipt_price_alert_bp" inputMode="decimal" value={alertPct} disabled={neverAsk} onChange={(e) => setAlertPct(e.target.value)} />
            <span>{t('branches.timing.unit_pct')}</span>
          </span>
          {errors.alert !== undefined ? <span className="pos-field__error">{errors.alert}</span> : <span className="pos-field__help">{t('branches.price_alert.help')}</span>}
        </label>
        <label className="dp-check">
          <input type="checkbox" name="never_ask" checked={neverAsk} onChange={(e) => setNeverAsk(e.target.checked)} />
          {t('branches.price_alert.never')}
        </label>
      </section>
      <section className="pos-section pos-settings" data-group="inventory-count-at-close">
        <div className="pos-section__head">
          <h2>{t('branches.count_close')}</h2>
          <p>{t('branches.count_close_help')}</p>
        </div>
        <Segmented
          label={t('branches.count_close')}
          options={[
            { value: 'warn', label: t('branches.count_close.warn') },
            { value: 'off', label: t('branches.count_close.off') },
          ]}
          value={countReminder}
          onChange={setCountReminder}
        />
        <p className="pos-field__help">{t(countReminder === 'warn' ? 'branches.count_close.warn_help' : 'branches.count_close.off_help')}</p>
      </section>
      <section className="pos-section pos-settings" data-group="order-approval">
        <div className="pos-section__head">
          <h2>{t('branches.order_approval')}</h2>
        </div>
        <Choice
          label={t('branches.order_approval')}
          options={[
            { value: 'off', label: t('branches.order_approval.off') },
            { value: 'above', label: t('branches.order_approval.above') },
          ]}
          value={approval}
          onChange={setApproval}
        />
        {approval === 'above' && (
          <label className={`pos-field${errors.approval !== undefined ? ' pos-field--error' : ''}`}>
            <span className="pos-field__label">{t('branches.order_approval.amount')}</span>
            <span className="pos-input-affix pos-ltr pos-settings__hours">
              <span>{t('owner.menu.rupees')}</span>
              <input className="pos-input pos-input--mono" name="order_approval_over_minor" inputMode="decimal" value={approvalOver} onChange={(e) => setApprovalOver(e.target.value)} />
            </span>
            {errors.approval !== undefined && <span className="pos-field__error">{errors.approval}</span>}
          </label>
        )}
        <p className="pos-field__help">{t(approval === 'off' ? 'branches.order_approval.off_help' : 'branches.order_approval.above_help')}</p>
      </section>
      <section className="pos-section pos-settings" data-group="receiving">
        <div className="pos-section__head">
          <h2>{t('branches.receiving')}</h2>
        </div>
        <div className="dp-pick" role="radiogroup" aria-label={t('branches.receiving')}>
          {([false, true] as const).map((filled) => (
            <label key={String(filled)} className={filled === prefilled ? 'is-on' : undefined}>
              <input type="radio" name="receive_prefilled" value={String(filled)} checked={filled === prefilled} onChange={() => setPrefilled(filled)} />
              <span>
                <b>{t(filled ? 'branches.receiving.filled' : 'branches.receiving.write')}</b>
                <small>{t(filled ? 'branches.receiving.filled_help' : 'branches.receiving.write_help')}</small>
              </span>
            </label>
          ))}
        </div>
      </section>
      <CompChips chips={chips} onChange={setChips} error={chipsError} />
      {phone && (
        <div className="pos-pagebar">
          <ActionBar>{saveButton}</ActionBar>
        </div>
      )}
    </Page>
  );
}
