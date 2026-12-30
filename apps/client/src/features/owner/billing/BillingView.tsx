import { useEffect, useState, type ReactNode } from 'react';
import { usePhone } from '../../../app/phone';
import type { BillingDocument, CloudAdmin, Jurisdiction, TaxClass } from '../../../api/cloud-admin';
import { ActionBar } from '../../../components/ActionBar';
import { Banner } from '../../../components/Banner';
import { Icon } from '../../../components/Icon';
import { BusyButton } from '../../../components/BusyButton';
import { Skeleton } from '../../../components/Skeleton';
import { StaleBanner } from '../../../components/StaleBanner';
import { Switch } from '../../../components/Switch';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { wholeMoney } from '../../billing/money';
import { saleInvoiceRef } from '@pos/domain';
import { useCloudDown } from '../cloud';
import { errorText, useReveal } from '../form';
import { useDirtyForm } from '../guard';
import { BranchSelect, Page } from '../Shell';
import { useBranchName } from '../branch';
import {
  addCardMode,
  addQrMode,
  build,
  changedFields,
  ORDER_TYPES,
  REASON_MAX_CHARS,
  REASONS_MAX,
  referenceError,
  SHOW_KEYS,
  splitLines,
  toDraft,
  validationErrors,
  parsePercentBp,
  WALLETS,
  needsTaxRate,
  taxRateField,
  type Draft,
  type Wallet,
  type ErrorKey,
  type FieldErrors,
} from './form-state';
import { JurisdictionView } from './JurisdictionView';
import { currentRule, previewText, type PreviewWidth } from './receipt';
import { TaxCategories } from './TaxCategories';

// 01a v2.7.1 §8.1 #/billing (05 row A-1 (6)): the owner Billing page for one branch. The settings document of
// §5.2b / §6.25 (GET / PUT with expected_version; a 409 CONFIG_STALE offers Reload), the receipt preview rendered with
// renderText, the read-only jurisdiction view (§6.26) and the Tax categories list. The cloud answers the built-in
// defaults when the branch has no saved document (G-23), so a first visit is the same form. No secret is ever on it (B22).
interface Loaded {
  doc: BillingDocument;
  catalog: Jurisdiction[] | null;
  taxClasses: TaxClass[];
  canEditTenant: boolean;
}

const today = (): string => new Date().toISOString().slice(0, 10);

export function BillingView({
  api,
  branchId,
  branchIds,
  onBranch,
}: {
  api: CloudAdmin;
  branchId: string;
  branchIds: readonly string[];
  onBranch: (branchId: string) => void;
}) {
  const [loaded, setLoaded] = useState<(Loaded & { branchId: string }) | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Bumped by Reload so the form starts again from the document as it is now.
  const [epoch, setEpoch] = useState(0);
  const phone = usePhone();

  async function read(): Promise<{ ok: true; value: Loaded } | { ok: false; text: string | null }> {
    const [billing, catalog, menu] = await Promise.all([api.getBilling(branchId), api.listJurisdictions(), api.getMenu({ status: 'active', limit: 1 })]);
    if (!billing.ok) return { ok: false, text: errorText(billing.error) };
    return {
      ok: true,
      value: {
        doc: billing.data.billing,
        // The catalog (read-only, §6.26) failing leaves the document editable; the jurisdiction parts say so.
        catalog: catalog.ok ? catalog.data.jurisdictions : null,
        taxClasses: menu.ok ? menu.data.tax_classes : [],
        canEditTenant: menu.ok ? menu.data.can_edit_tenant : false,
      },
    };
  }

  useEffect(() => {
    let live = true;
    setLoaded(null);
    setLoadError(null);
    void read().then((result) => {
      if (!live) return;
      if (result.ok) setLoaded({ ...result.value, branchId });
      else setLoadError(result.text ?? '');
    });
    return () => {
      live = false;
    };
  }, [api, branchId]);

  const select = <BranchSelect branchIds={branchIds} value={branchId} onChange={onBranch} />;
  const shell = (body: ReactNode) => (
    <Page api={api} title={t('billing.title')} after={phone ? undefined : select}>
      {phone && <div className="pos-branchpick">{select}</div>}
      {body}
    </Page>
  );

  if (loaded === null || loaded.branchId !== branchId) {
    return shell(loadError !== null ? <Banner tone="danger" text={loadError} /> : <Skeleton lines={6} />);
  }

  async function reload() {
    const result = await read();
    if (result.ok) {
      setLoaded({ ...result.value, branchId });
      setEpoch((n) => n + 1);
    } else setLoadError(result.text ?? '');
  }

  return (
    <BillingForm
      key={`${branchId}:${epoch}`}
      api={api}
      branchId={branchId}
      loaded={loaded}
      onStored={(doc) => setLoaded({ ...loaded, doc })}
      onReload={() => void reload()}
      select={select}
    />
  );
}

function BillingForm({
  api,
  branchId,
  loaded,
  onStored,
  onReload,
  select,
}: {
  api: CloudAdmin;
  branchId: string;
  loaded: Loaded;
  onStored: (doc: BillingDocument) => void;
  onReload: () => void;
  select: ReactNode;
}) {
  const stored = loaded.doc;
  const [draft, setDraft] = useState<Draft>(() => toDraft(stored));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const [busy, setBusy] = useState(false);
  const [width, setWidth] = useState<PreviewWidth>(48);
  const down = useCloudDown(api);
  const phone = usePhone();
  const branchName = useBranchName()(branchId);
  useReveal(changedElsewhere || banner, ['[data-stale]', '.pos-banner--danger', '.pos-banner--ok']);
  useReveal(Object.keys(errors).length > 0 ? errors : null, ['.pos-billing .pos-field--error']);

  const catalog = loaded.catalog ?? [];
  const chosen = catalog.find((j) => j.jurisdiction_id === draft.jurisdiction_id);
  const saved = catalog.find((j) => j.jurisdiction_id === stored.jurisdiction_id);
  const rule = currentRule(chosen, today());
  const labels = rule?.receipt_fiscal ?? null;
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const changed = changedFields(draft, stored);
  useDirtyForm(changed.length === 0 ? null : { name: fill(t('billing.dirty'), { name: branchName }), fields: changed.map((k) => t(`billing.field.${k}` as MessageKey)) });

  // The preview reads the draft; a value that does not parse yet previews as nothing rather than blocking the page.
  const built = build(draft, stored);
  const preview = previewText(
    {
      receipt: built.ok
        ? built.body.receipt
        : { ...stored.receipt, header_lines: splitLines(draft.header).slice(0, 6), footer_lines: splitLines(draft.footer).slice(0, 6), show: { ...draft.show }, invoice_prefix: draft.invoice_prefix.slice(0, 6), address: draft.address || null, phone: draft.phone || null },
      dineInServiceBp: draft.service_on ? (parsePercentBp(draft.service_rate) ?? 0) : 0, // ⚠️ 05 v1.0.50 S7: the one setting
      fiscal: labels,
    },
    width,
  );

  async function save() {
    const result = build(draft, stored);
    setBanner(null);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    const answer = await api.putBilling(branchId, { ...result.body, expected_version: stored.version });
    setBusy(false);
    if (answer.ok) {
      onStored(answer.data.billing);
      setBanner({ tone: 'ok', text: t('billing.saved') });
      return;
    }
    const error = answer.error;
    if (error.kind === 'api' && error.code === 'CONFIG_STALE') {
      setChangedElsewhere(true);
      return;
    }
    if (error.kind === 'api' && error.code === 'CONFIG_REFERENCE_INVALID') {
      const found = referenceError(error.details);
      if (found.field !== null) setErrors({ [found.field]: found.key });
      else setBanner({ tone: 'danger', text: fill(t('billing.err.unmapped'), { where: whereText(found.path) }) });
      return;
    }
    if (error.kind === 'api' && error.code === 'VALIDATION_FAILED') {
      const found = validationErrors(error.details);
      if (Object.keys(found).length > 0) {
        setErrors(found);
        return;
      }
    }
    setBanner({ tone: 'danger', text: errorText(error) ?? '' });
  }

  // The stored version is the one the next PUT expects; after a save the draft is the saved document.
  const saveButton = (
    <BusyButton primary size={phone ? 'lg block' : undefined} busy={busy} disabled={down || changedElsewhere} onClick={() => void save()}>
      {t('billing.save')}
    </BusyButton>
  );

  const field = (name: string, label: string, control: ReactNode, help?: string) => {
    const error = errors[name];
    return (
      <label className={`pos-field${error !== undefined ? ' pos-field--error' : ''}`}>
        <span className="pos-field__label">{label}</span>
        {control}
        {error !== undefined ? <span className="pos-field__error">{t(`billing.err.${error}` as MessageKey)}</span> : help !== undefined && <span className="pos-field__help">{help}</span>}
      </label>
    );
  };
  // ⚠️ 01a v2.13 BD-1: a QR mode's index in the saved list (form-state `build`: stored modes keep their place, new ones follow)
  // a mode's index in the saved document (the cloud's `payment_modes.N` paths): its stored place, else after the stored
  // modes — new QR methods first, then ⚠️ 05 v1.0.50 S1 new card methods (form-state `build`'s order)
  const modeIndex = (modeId: string): number => {
    const at = stored.payment_modes.findIndex((m) => m.mode_id === modeId);
    if (at !== -1) return at;
    const added = [...draft.qr_modes, ...draft.card_modes].filter((q) => !stored.payment_modes.some((m) => m.mode_id === q.mode_id));
    return stored.payment_modes.length + added.findIndex((q) => q.mode_id === modeId);
  };
  const text = (name: string, label: string, value: string, onChange: (v: string) => void, help?: string, mono = false) =>
    field(name, label, <input className={`pos-input${mono ? ' pos-input--mono' : ''}`} name={name} value={value} onChange={(e) => onChange(e.target.value)} />, help);

  // ⚠️ 05 v1.0.114 BD-2: only where the tax rule knows buyer details (its ID types)
  const buyerRule = chosen === undefined ? undefined : currentRule(chosen, today())?.buyer_id;
  const taxRegCodes = labels?.tax_reg_labels ?? [];

  return (
    <Page api={api} title={t('billing.title')} after={phone ? undefined : select} end={phone ? undefined : saveButton}>
      {phone && <div className="pos-branchpick">{select}</div>}
      {loaded.catalog === null && <Banner tone="danger" text={t('billing.catalog_down')} />}
      {changedElsewhere && <StaleBanner onReload={onReload} />}
      {banner !== null && <Banner tone={banner.tone} text={banner.text} />}
      <div className="pos-billing">
        <section className="pos-section pos-settings">
          <div className="pos-section__head">
            <h2>{t('billing.jurisdiction')}</h2>
            <p>{t('billing.jurisdiction_help')}</p>
          </div>
          {field(
            'jurisdiction_id',
            t('billing.jurisdiction'),
            <select className="pos-select" name="jurisdiction_id" value={draft.jurisdiction_id} onChange={(e) => set({ jurisdiction_id: e.target.value })}>
              {!catalog.some((j) => j.jurisdiction_id === draft.jurisdiction_id) && <option value={draft.jurisdiction_id}>{draft.jurisdiction_id}</option>}
              {catalog.map((j) => (
                <option key={j.jurisdiction_id} value={j.jurisdiction_id}>
                  {j.name}
                </option>
              ))}
            </select>,
          )}
        </section>
        <JurisdictionView jurisdiction={chosen} today={today()} />

        <section className="pos-section pos-settings">
          <div className="pos-section__head">
            <h2>{t('billing.service')}</h2>
            <p>{t('billing.service_help')}</p>
          </div>
          {/* ⚠️ 05 v1.0.50 S7: ONE setting — on / off and one rate, for every bill (no per-order-type rule) */}
          <div className="pos-settings__switches">
            <Switch checked={draft.service_on} name="service_charge_on" label={t('billing.s7.service_on')} onChange={(on) => set({ service_on: on })} />
          </div>
          {text('service_charge_bp', t('billing.s7.service_rate'), draft.service_rate, (v) => set({ service_rate: v }), undefined, true)}
          {/* ⚠️ 05 v1.0.67 SM-1 (owner 2026-12-06): Every bill | Dine-in only, with one line of help */}
          {field(
            'service_charge_scope',
            t('billing.sm1.scope'),
            <select className="pos-select" name="service_charge_scope" value={draft.service_scope} onChange={(e) => set({ service_scope: e.target.value === 'every_bill' ? 'every_bill' : 'dine_in' })}>
              <option value="every_bill">{t('billing.sm1.scope_every')}</option>
              <option value="dine_in">{t('billing.sm1.scope_dine_in')}</option>
            </select>,
            // ⚠️ 05 v1.0.70 QA12-13: the help of the option picked, never the Dine-in text under "Every bill"
            t(draft.service_scope === 'every_bill' ? 'billing.sm1.scope_help_every' : 'billing.sm1.scope_help'),
          )}
        </section>

        <section className="pos-section pos-settings">
          <div className="pos-section__head">
            <h2>{t('billing.limits')}</h2>
          </div>
          {text('max_discount_pct', t('billing.max_discount'), draft.max_discount_pct, (v) => set({ max_discount_pct: v }), t('billing.max_discount_help'), true)}
          {text('variance_threshold_minor', t('billing.variance'), draft.variance, (v) => set({ variance: v }), t('billing.variance_help'), true)}
          {text('petty_cash_limit_minor', t('billing.petty'), draft.petty, (v) => set({ petty: v }), t('billing.petty_help'), true)}
          {text('advance_daily_cap_minor', t('billing.advance_cap'), draft.advance_cap, (v) => set({ advance_cap: v }), t('billing.advance_cap_help'), true)}
          {text('drawer_drop_limit_minor', t('billing.drawer_drop'), draft.drawer_drop, (v) => set({ drawer_drop: v }), t('billing.drawer_drop_help'), true)}
          {buyerRule !== undefined &&
            buyerRule.accepted_types.length > 0 &&
            text('buyer_id_threshold_minor', t('billing.buyer_limit'), draft.buyer_limit, (v) => set({ buyer_limit: v }), buyerRule.threshold_minor === null ? t('billing.buyer_limit_help_off') : fill(t('billing.buyer_limit_help'), { amount: wholeMoney(buyerRule.threshold_minor, chosen?.currency_code ?? 'PKR') }), true)}
          {text('open_bill_flag_minutes', t('billing.open_bill'), draft.open_bill_flag_minutes, (v) => set({ open_bill_flag_minutes: v }), t('billing.open_bill_help'), true)}
        </section>

        {/* ⚠️ 15 v0.3 O-30: which petty cash waits in the list until it is joined to a delivery */}
        <section className="pos-section pos-settings" data-group="petty-goods">
          <div className="pos-section__head">
            <h2>{t('billing.petty_goods')}</h2>
            <p>{t('billing.petty_goods_help')}</p>
          </div>
          <div className="pos-settings__switches">
            {loaded.doc.petty_categories
              .filter((c) => c.is_active)
              .map((c) => (
                <Switch
                  key={c.category_id}
                  checked={draft.petty_goods.includes(c.category_id)}
                  label={c.name}
                  onChange={(on) => set({ petty_goods: on ? [...draft.petty_goods, c.category_id] : draft.petty_goods.filter((id) => id !== c.category_id) })}
                />
              ))}
          </div>
        </section>

        {/* ⚠️ 01a v2.20 ST-4 (QA28, QA27 #11): the discount reasons a cashier picks; a stored reason keeps its code */}
        <section className={`pos-section pos-settings${errors['discount_reasons'] !== undefined ? ' pos-field--error' : ''}`} data-group="discount-reasons">
          <div className="pos-section__head">
            <h2>{t('billing.reasons')}</h2>
            <p>{t('billing.reasons_help')}</p>
          </div>
          {draft.discount_reasons.map((reason, i) => (
            <div key={i} className="pos-row">
              <input
                className="pos-input"
                name="discount_reasons"
                aria-label={fill(t('billing.reasons.label_n'), { n: String(i + 1) })}
                value={reason.label}
                onChange={(e) => set({ discount_reasons: draft.discount_reasons.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)) })}
              />
              <button
                type="button"
                className="pos-btn"
                data-reason-remove=""
                aria-label={fill(t('billing.reasons.remove_n'), { name: reason.label })}
                disabled={draft.discount_reasons.length <= 1}
                onClick={() => set({ discount_reasons: draft.discount_reasons.filter((_, j) => j !== i) })}
              >
                <Icon name="x" />
              </button>
            </div>
          ))}
          {errors['discount_reasons'] !== undefined && (
            <span className="pos-field__error">{fill(t(`billing.err.${errors['discount_reasons']}` as MessageKey), { n: String(REASONS_MAX), max: String(REASON_MAX_CHARS) })}</span>
          )}
          <div className="pos-row">
            <button
              type="button"
              className="pos-btn"
              disabled={draft.discount_reasons.length >= REASONS_MAX}
              onClick={() => set({ discount_reasons: [...draft.discount_reasons, { code: null, label: '' }] })}
            >
              <Icon name="plus" />
              {t('billing.reasons.add')}
            </button>
          </div>
        </section>

        <section className="pos-section pos-settings">
          <div className="pos-section__head">
            <h2>{t('billing.receipt')}</h2>
            <p>{t('billing.receipt_help')}</p>
          </div>
          {field('receipt.header_lines', t('billing.header'), <textarea className="pos-input" name="receipt.header_lines" rows={3} value={draft.header} onChange={(e) => set({ header: e.target.value })} />, t('billing.lines_help'))}
          {field('receipt.footer_lines', t('billing.footer'), <textarea className="pos-input" name="receipt.footer_lines" rows={3} value={draft.footer} onChange={(e) => set({ footer: e.target.value })} />, t('billing.lines_help'))}
          {text('receipt.address', t('billing.address'), draft.address, (v) => set({ address: v }))}
          {text('receipt.phone', t('billing.phone'), draft.phone, (v) => set({ phone: v }), undefined, true)}
          {/* ⚠️ 05 v1.0.67 SM-9 (system map B10.4): the help shows the first bill's real number ('QB' → QBS000001) */}
          {text('receipt.invoice_prefix', t('billing.prefix'), draft.invoice_prefix, (v) => set({ invoice_prefix: v }), `${t('billing.prefix_help')} ${fill(t('billing.sm9.prefix_first'), { ref: saleInvoiceRef(draft.invoice_prefix.slice(0, 6), 1) })}`, true)}
          {taxRegCodes.map((l) =>
            text(`${'receipt.tax_registrations.'}${l.code}`, l.label, draft.registrations[l.code] ?? '', (v) => set({ registrations: { ...draft.registrations, [l.code]: v } }), undefined, true),
          )}
          <div className="pos-settings__switches">
            {SHOW_KEYS.map((k) => (
              <Switch key={k} checked={draft.show[k]} name={t(`billing.show.${k}` as MessageKey)} label={t(`billing.show.${k}` as MessageKey)} onChange={(on) => set({ show: { ...draft.show, [k]: on } })} />
            ))}
          </div>
        </section>

        <section className="pos-section pos-billing__previewbox">
          <div className="pos-section__head">
            <h2>{t('billing.preview')}</h2>
            <p>{t('billing.preview_help')}</p>
          </div>
          <label className="pos-field">
            <span className="pos-field__label">{t('billing.paper')}</span>
            <select className="pos-select" name="preview_width" value={String(width)} onChange={(e) => setWidth(e.target.value === '32' ? 32 : 48)}>
              <option value="48">{t('billing.paper_80')}</option>
              <option value="32">{t('billing.paper_58')}</option>
            </select>
          </label>
          <pre className="pos-billing__preview pos-ltr">{preview}</pre>
        </section>

        <section className="pos-section pos-settings">
          <div className="pos-section__head">
            <h2>{t('billing.fiscal')}</h2>
            <p>{t('billing.fiscal_help')}</p>
          </div>
          {field(
            'fiscal.environment',
            t('billing.environment'),
            <select className="pos-select" name="fiscal.environment" value={draft.environment} onChange={(e) => set({ environment: e.target.value === 'production' ? 'production' : 'sandbox' })}>
              <option value="sandbox">{t('billing.env_sandbox')}</option>
              <option value="production">{t('billing.env_production')}</option>
            </select>,
          )}
          {field(
            'fiscal.integration_status',
            t('billing.integration_status'),
            <select className="pos-select" name="fiscal.integration_status" value={draft.integration_status} onChange={(e) => set({ integration_status: e.target.value === 'not_integrated' ? 'not_integrated' : 'integrated' })}>
              <option value="integrated">{t('billing.integrated')}</option>
              <option value="not_integrated">{t('billing.not_integrated')}</option>
            </select>,
            t('billing.integration_status_help'),
          )}
          {field(
            'fiscal.default_pos_id',
            t('billing.default_pos'),
            <select className="pos-select" name="fiscal.default_pos_id" value={draft.default_pos_id} onChange={(e) => set({ default_pos_id: e.target.value })}>
              <option value="">{t('billing.none')}</option>
              {stored.fiscal.pos_ids.map((p) => (
                <option key={p.pos_id} value={p.pos_id}>
                  {p.label}
                </option>
              ))}
            </select>,
          )}
          <div className="pos-settings__switches">
            {ORDER_TYPES.map((o) => (
              <Switch key={o} checked={draft.fiscalize[o]} name={fill(t('billing.fiscalize'), { type: t(`billing.order.${o}` as MessageKey) })} label={fill(t('billing.fiscalize'), { type: t(`billing.order.${o}` as MessageKey) })} onChange={(on) => set({ fiscalize: { ...draft.fiscalize, [o]: on } })} />
            ))}
          </div>
        </section>

        <section className="pos-section pos-settings">
          <div className="pos-section__head">
            <h2>{t('billing.payment_modes')}</h2>
            <p>{t('billing.payment_modes_help')}</p>
          </div>
          <ul>
            {/* ⚠️ 05 v1.0.50 S1: the card methods are edited in their own section below, like the QR ones */}
            {stored.payment_modes.map((m, i) => ({ m, i })).filter(({ m }) => m.kind !== 'static_qr' && m.kind !== 'card').map(({ m, i }) => (
              <li key={m.mode_id}>
                {m.name} <span>{m.is_active ? t('billing.mode_active') : t('billing.mode_off')}</span>
                {/* ⚠️ 01a v2.13 BD-1 (05 v1.0.41 DB-2): the mode's own tax rate; an active mode without one takes no payment */}
                {text(taxRateField(i), t('billing.mode_tax_rate'), draft.tax_rates[m.mode_id] ?? '', (v) => set({ tax_rates: { ...draft.tax_rates, [m.mode_id]: v } }), needsTaxRate(m, draft.tax_rates[m.mode_id]) ? t('billing.mode_tax_rate_unset') : undefined)}
              </li>
            ))}
          </ul>
          {/* ⚠️ 01a v2.13 BD-1 / BD-2: QR / wallet methods — the app, on / off, the static QR image (a saved method only) */}
          {draft.qr_modes.map((q, i) => (
            <div key={q.mode_id} className="pos-settings__row">
              {text(`qr_modes.${i}`, t('billing.qr_mode_name'), q.name, (v) => set({ qr_modes: draft.qr_modes.map((x, j) => (j === i ? { ...x, name: v } : x)) }))}
              {field(
                `qr_modes.${i}.wallet`,
                t('billing.qr_wallet'),
                <select className="pos-select" name={`qr_modes.${i}.wallet`} value={q.wallet} onChange={(e) => set({ qr_modes: draft.qr_modes.map((x, j) => (j === i ? { ...x, wallet: e.target.value as Wallet } : x)) })}>
                  {WALLETS.map((w) => (
                    <option key={w} value={w}>
                      {t(`billing.wallet.${w}` as MessageKey)}
                    </option>
                  ))}
                </select>,
              )}
              {/* ⚠️ 01a v2.13 BD-1 (05 v1.0.41 DB-2): each wallet method has its own tax rate */}
              {text(taxRateField(modeIndex(q.mode_id)), t('billing.mode_tax_rate'), draft.tax_rates[q.mode_id] ?? '', (v) => set({ tax_rates: { ...draft.tax_rates, [q.mode_id]: v } }), needsTaxRate(q, draft.tax_rates[q.mode_id]) ? t('billing.mode_tax_rate_unset') : undefined)}
              <Switch checked={q.is_active} name={fill(t('billing.qr_on'), { name: q.name })} label={t('billing.mode_active')} onChange={(on) => set({ qr_modes: draft.qr_modes.map((x, j) => (j === i ? { ...x, is_active: on } : x)) })} />
              {stored.payment_modes.some((m) => m.mode_id === q.mode_id) ? <QrImageField api={api} branchId={branchId} modeId={q.mode_id} name={q.name} /> : <span className="pos-field__help">{t('billing.qr_save_first')}</span>}
            </div>
          ))}
          <div className="pos-settings__switches">
            {WALLETS.map((w) => (
              <button key={w} type="button" className="pos-btn" onClick={() => setDraft((d) => addQrMode(d, stored, w, t(`billing.wallet.${w}` as MessageKey)))}>
                {fill(t('billing.qr_add'), { name: t(`billing.wallet.${w}` as MessageKey) })}
              </button>
            ))}
          </div>
        </section>

        {/* ⚠️ 05 v1.0.50 S1 (replaces the BD-3 card machines): card methods — a card is a payment method like a wallet;
            each has its own code rule (blank = 6 letters or digits) and tax rate. The day-close card check is a branch
            setting (one typed total per card method). */}
        <section className="pos-section pos-settings" data-card-methods="">
          <div className="pos-section__head">
            <h2>{t('billing.card_methods')}</h2>
            <p>{t('billing.card_methods_help')}</p>
          </div>
          {draft.card_modes.map((c, i) => (
            <div key={c.mode_id} className="pos-settings__row">
              {text(`card_modes.${i}`, t('billing.card_method_name'), c.name, (v) => set({ card_modes: draft.card_modes.map((x, j) => (j === i ? { ...x, name: v } : x)) }))}
              {text(`card_modes.${i}.pattern`, t('billing.card_method_pattern'), c.pattern, (v) => set({ card_modes: draft.card_modes.map((x, j) => (j === i ? { ...x, pattern: v } : x)) }), t('billing.card_method_pattern_help'), true)}
              {text(taxRateField(modeIndex(c.mode_id)), t('billing.mode_tax_rate'), draft.tax_rates[c.mode_id] ?? '', (v) => set({ tax_rates: { ...draft.tax_rates, [c.mode_id]: v } }), needsTaxRate(c, draft.tax_rates[c.mode_id]) ? t('billing.mode_tax_rate_unset') : undefined)}
              <Switch checked={c.is_active} name={fill(t('billing.qr_on'), { name: c.name })} label={t('billing.mode_active')} onChange={(on) => set({ card_modes: draft.card_modes.map((x, j) => (j === i ? { ...x, is_active: on } : x)) })} />
            </div>
          ))}
          <button type="button" className="pos-btn" onClick={() => setDraft((d) => addCardMode(d, stored, t('billing.card_method_new')))}>
            {t('billing.card_method_add')}
          </button>
          <Switch checked={draft.card_check} name="card_check_at_day_close" label={t('billing.card_check_setting')} onChange={(on) => set({ card_check: on })} />
          <span className="pos-field__help">{t('billing.card_check_setting_help')}</span>
        </section>

        <TaxCategories api={api} jurisdiction={saved} taxClasses={loaded.taxClasses} canEdit={loaded.canEditTenant} />
      </div>
      {phone && (
        <div className="pos-pagebar">
          <ActionBar>{saveButton}</ActionBar>
        </div>
      )}
    </Page>
  );
}

/** BD-2: the owner app downscales a photo to at most 1024 px and sends it as PNG. */
const QR_MAX_PX = 1024;

async function pngBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, QR_MAX_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}

/** ⚠️ 01a v2.13 BD-2: a saved method's static QR — preview, upload (replaces), remove; each call goes to the cloud at once. */
function QrImageField({ api, branchId, modeId, name }: { api: CloudAdmin; branchId: string; modeId: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    void api.qrImage(branchId, modeId).then((blob) => {
      if (!live || blob === null || typeof URL.createObjectURL !== 'function') return;
      made = URL.createObjectURL(blob);
      setSrc(made);
    });
    return () => {
      live = false;
      if (made !== null) URL.revokeObjectURL(made);
      setSrc(null);
    };
  }, [api, branchId, modeId, epoch]);
  async function upload(file: File) {
    setNote(null);
    const answer = await api.putQrImage(branchId, modeId, { content_type: 'image/png', data_base64: await pngBase64(file) });
    if (answer.ok) setEpoch((n) => n + 1);
    else setNote(errorText(answer.error) ?? t('billing.err.invalid'));
  }
  async function remove() {
    setNote(null);
    const answer = await api.deleteQrImage(branchId, modeId);
    if (answer.ok) setEpoch((n) => n + 1);
    else setNote(errorText(answer.error) ?? t('billing.err.invalid'));
  }
  return (
    <div className="pos-field">
      <span className="pos-field__label">{t('billing.qr_image')}</span>
      {src !== null ? <img className="pos-billing__qr" src={src} alt={name} width={96} height={96} /> : <span className="pos-field__help">{t('billing.qr_none')}</span>}
      <input type="file" accept="image/png,image/jpeg,image/webp" aria-label={fill(t('billing.qr_upload'), { name })} onChange={(e) => {
        const file = e.target.files?.[0];
        if (file !== undefined) void upload(file);
      }} />
      {src !== null && (
        <button type="button" className="pos-btn" onClick={() => void remove()}>
          {t('billing.qr_remove')}
        </button>
      )}
      {note !== null && <span className="pos-field__error">{note}</span>}
    </div>
  );
}

// A cloud path with no input on the page, named by its section (a payment mode, an adapter setting, a rate override).
function whereText(path: string): string {
  if (path.startsWith('payment_modes')) return t('billing.payment_modes');
  if (path.startsWith('fiscal.adapter_settings')) return t('billing.adapter_settings');
  if (path.startsWith('receipt.tax_registrations')) return t('billing.receipt');
  if (path.startsWith('rate_overrides') || path.startsWith('service_charge_tax_profile_id')) return t('billing.rates');
  return path;
}

export type { ErrorKey };
