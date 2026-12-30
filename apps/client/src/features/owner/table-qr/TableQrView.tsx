import type { TableQrDocument, TableQrWire } from '@pos/events';
import { useEffect, useState, type ReactNode } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { usePhone } from '../../../app/phone';
import { newUlid } from '../../../app/ulid';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { SavedChip, useFlash } from '../../../components/FlashChip';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { Switch } from '../../../components/Switch';
import { t, typeClass, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useCloudDown } from '../cloud';
import { errorText } from '../form';
import { useDirtyForm } from '../guard';
import { WindowsField } from '../menu/WindowsField';
import { loadWholeMenu } from '../menu-pages';
import { BranchSelect, Page } from '../Shell';

// 02q §5.3, §6.6: Restaurant → Table QR (#/table-qr), per branch: one form, saved whole. A dish or category that is
// archived meanwhile is left out with the next save.

/** `order` = the dish that one tap puts into the guests' order (B-2); null = it calls the waiter, or it is a note */
type Special = { id: string; item_id: string; windows: TableQrDocument['highlights'][number]['windows'] | null };
type Row = { id: string; en: string; ur: string; allergy: boolean; order: { item_id: string; quantity: string } | null };
interface Draft extends Pick<TableQrDocument, 'enabled' | 'template' | 'confirm_popup' | 'default_serve' | 'show_item_time' | 'show_promise' | 'show_status' | 'show_bill'> {
  timeout: string;
  /** G-3 */
  specials: Special[];
  /** PR-4, PR-6: categories */
  popular: string[];
  repeat: string[];
  /** '' = none */
  afterMeal: string;
  shortcuts: Row[];
  chips: Row[];
}
const MAX = { shortcuts: 8, chips: 12, specials: 6 } as const;

/** what a new branch starts from: seen here before it is saved */
const usual = (): Pick<Draft, 'shortcuts' | 'chips'> => {
  const row = (en: string, ur: string, allergy = false): Row => ({ id: newUlid(), en, ur, allergy, order: null });
  return {
    shortcuts: [row('Call the waiter', 'ویٹر کو بلائیں'), row('Water', 'پانی'), row('Tissues', 'ٹشو'), row('Clean the table', 'میز صاف کریں')],
    chips: [row('Less spicy', 'کم مرچ'), row('Extra spicy', 'تیز مرچ'), row('Less oil', 'کم تیل'), row('Nut allergy', 'میوے سے الرجی', true)],
  };
};
const draftOf = (d: TableQrWire): Draft => ({
  enabled: d.enabled,
  template: d.template,
  confirm_popup: d.confirm_popup,
  default_serve: d.default_serve,
  show_item_time: d.show_item_time,
  show_promise: d.show_promise,
  show_status: d.show_status,
  show_bill: d.show_bill,
  timeout: String(d.choosing_timeout_min),
  specials: d.highlights.map((h) => ({ id: h.item_id, item_id: h.item_id, windows: h.windows })),
  popular: d.best_seller_category_ids,
  repeat: d.repeat_category_ids,
  afterMeal: d.after_meal_item_id ?? '',
  ...(d.saved
    ? { shortcuts: d.shortcuts.map((s) => ({ id: s.shortcut_id, en: s.name_en, ur: s.name_ur, allergy: false, order: s.kind === 'order' ? { item_id: s.item_id, quantity: String(s.quantity) } : null })), chips: d.note_chips.map((c) => ({ id: c.chip_id, en: c.en, ur: c.ur, allergy: c.allergy, order: null })) }
    : usual()),
});
/** the whole document, or the field that is wrong */
function documentOf(stored: TableQrWire, d: Draft, menu: Dishes | null): { ok: true; value: TableQrDocument } | { ok: false; field: string } {
  const minutes = Number(d.timeout.trim());
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60) return { ok: false, field: 'timeout' };
  for (const list of ['shortcuts', 'chips'] as const) for (const r of d[list]) for (const l of ['en', 'ur'] as const) if (r[l].trim() === '' || r[l].trim().length > 40) return { ok: false, field: `${r.id}.${l}` };
  for (const r of d.shortcuts) {
    if (r.order === null) continue;
    const n = Number(r.order.quantity.trim());
    if (r.order.item_id === '' || !Number.isInteger(n) || n < 1 || n > 99) return { ok: false, field: `${r.id}.${r.order.item_id === '' ? 'order' : 'quantity'}` };
  }
  for (const [i, s] of d.specials.entries()) if (s.item_id === '' || s.windows === null || d.specials.findIndex((x) => x.item_id === s.item_id) !== i) return { ok: false, field: `${s.id}.special` };
  // only what is known to be gone is left out
  const dish = (id: string) => menu === null || menu.items.some((i) => i.item_id === id);
  const category = (id: string) => menu === null || menu.categories.some((c) => c.category_id === id);
  const icons = new Map(stored.shortcuts.map((s) => [s.shortcut_id, s.icon]));
  return {
    ok: true,
    value: {
      enabled: d.enabled,
      confirm_popup: d.confirm_popup,
      default_serve: d.default_serve,
      show_promise: d.show_promise,
      show_status: d.show_status,
      show_bill: d.show_bill,
      template: d.template,
      show_item_time: d.show_item_time,
      after_meal_item_id: d.afterMeal !== '' && dish(d.afterMeal) ? d.afterMeal : null,
      best_seller_category_ids: d.popular.filter(category),
      repeat_category_ids: d.repeat.filter(category),
      highlights: d.specials.filter((s) => dish(s.item_id)).map((s) => ({ item_id: s.item_id, windows: s.windows! })),
      choosing_timeout_min: minutes,
      shortcuts: d.shortcuts.map((r) => ({
        shortcut_id: r.id,
        icon: icons.get(r.id) ?? '',
        name_en: r.en.trim(),
        name_ur: r.ur.trim(),
        ...(r.order === null ? { kind: 'call' as const } : { kind: 'order' as const, item_id: r.order.item_id, quantity: Number(r.order.quantity) }),
      })),
      note_chips: d.chips.map((r) => ({ chip_id: r.id, en: r.en.trim(), ur: r.ur.trim(), allergy: r.allergy })),
    },
  };
}
interface Dishes {
  items: Array<{ item_id: string; name: string; weighed: boolean }>;
  categories: Array<{ category_id: string; name: string }>;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function TableQrView({ api, branchId, branchIds, onBranch }: { api: CloudAdmin; branchId: string; branchIds: readonly string[]; onBranch: (id: string) => void }) {
  const [stored, setStored] = useState<{ wire: TableQrWire; draft: Draft } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Save was refused here: the field that is wrong comes under the finger */
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (asked > 0) document.querySelector<HTMLElement>('.pos-field--error :is(input, select)')?.focus();
  }, [asked]);
  const [menu, setMenu] = useState<Dishes | null>(null);
  const [noMenu, setNoMenu] = useState<string | null>(null);
  const saved = useFlash();
  const down = useCloudDown(api);
  const phone = usePhone();

  const take = (wire: TableQrWire) => {
    const d = draftOf(wire);
    setStored({ wire, draft: d });
    setDraft(d);
  };
  // QA P5-16: opened while the cloud was away, the page comes by itself when the cloud is back
  const [tries, setTries] = useState(0);
  const again = () => {
    setLoadError(null);
    setTries((n) => n + 1);
  };
  const [wasDown, setWasDown] = useState(down);
  if (wasDown !== down) {
    setWasDown(down);
    if (!down && loadError !== null) again();
  }
  useEffect(() => {
    let live = true;
    void api.getTableQr(branchId).then((r) => {
      if (!live) return;
      if (r.ok) take(r.data.table_qr);
      else {
        const text = errorText(r.error) ?? t('errors.UNKNOWN');
        setLoadError(text === t('errors.network') ? t('table_qr.not_loaded') : text); // nothing was typed yet
      }
    });
    return () => {
      live = false;
    };
  }, [api, branchId, tries]);
  useEffect(() => {
    let live = true;
    void loadWholeMenu(api).then((r) => {
      if (!live) return;
      if (!r.ok) return setNoMenu(errorText(r.error) ?? t('errors.UNKNOWN'));
      setMenu({ items: r.data.items.map((i) => ({ item_id: i.item_id, name: i.variant_name === null || i.name.toLowerCase().includes(i.variant_name.toLowerCase()) ? i.name : `${i.name} ${i.variant_name}`, weighed: i.requires_weighing })), categories: r.data.categories.filter((c) => c.archived_at == null).map((c) => ({ category_id: c.category_id, name: c.name })) });
    });
    return () => {
      live = false;
    };
  }, [api]);
  const changed = stored !== null && !same(draft, stored.draft);
  useDirtyForm(changed ? { name: t('table_qr.title'), fields: [t('table_qr.title').toLowerCase()] } : null);

  const select = <BranchSelect branchIds={branchIds} value={branchId} onChange={onBranch} disabled={changed} />;
  const shell = (body: ReactNode) => (
    <Page api={api} title={t('table_qr.title')} after={phone ? undefined : select}>
      {phone && <div className="pos-branchpick">{select}</div>}
      {body}
    </Page>
  );
  if (loadError !== null) return shell(<><Banner tone="danger" text={loadError} /><button type="button" className="pos-btn" onClick={again}>{t('tables.retry')}</button></>);
  if (stored === null || draft === null) return shell(<Skeleton lines={6} />);
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  async function save() {
    if (stored === null || draft === null || busy) return;
    setBad(null);
    setError(null);
    const doc = documentOf(stored.wire, draft, menu);
    // QA P6-12: the cloud refuses a dish that has left the menu, and cannot say which button names it
    // (the lead, 30 Dec: it never stops an owner who switches the orders off)
    const gone = menu === null || !draft.enabled ? undefined : draft.shortcuts.find((r) => r.order !== null && !menu.items.some((x) => !x.weighed && x.item_id === r.order!.item_id));
    if (doc.ok && gone !== undefined) {
      setBad(`${gone.id}.order`);
      setError(t('table_qr.err.order'));
      setAsked((n) => n + 1);
      return;
    }
    if (!doc.ok) {
      setAsked((n) => n + 1);
      setBad(doc.field);
      setError(t(doc.field === 'timeout' ? 'table_qr.err.timeout' : /\.(order|quantity)$/.test(doc.field) ? 'table_qr.err.order' : doc.field.endsWith('.special') ? 'table_qr.err.special' : 'table_qr.err.words'));
      return;
    }
    setBusy(true);
    const r = await api.putTableQr(branchId, { ...doc.value, expected_version: stored.wire.version });
    setBusy(false);
    if (!r.ok) return setError(errorText(r.error) ?? t('errors.UNKNOWN'));
    take(r.data.table_qr);
    saved.flash();
  }

  const why = (name: string) => bad === name && error !== null && <span className="pos-field__error">{error}</span>;
  const onOff = (name: 'enabled' | 'confirm_popup' | 'show_item_time' | 'show_promise' | 'show_status' | 'show_bill') => (
    <div className="pos-field">
      <Switch checked={draft[name]} label={t(`table_qr.${name}` as MessageKey)} onChange={(on) => set({ [name]: on })} />
      <span className="pos-field__help">{t(`table_qr.${name}_help` as MessageKey)}</span>
    </div>
  );
  const section = (name: string, body: ReactNode) => (
    <section className="pos-section pos-settings" data-part={name}>
      <div className="pos-section__head">
        <h2>{t(`table_qr.${name}.title` as MessageKey)}</h2>
        <p>{t(`table_qr.${name}.help` as MessageKey)}</p>
      </div>
      {body}
    </section>
  );
  const dishSelect = (name: string, value: string, onChange: (id: string) => void, weighed: boolean) => (
    <select className="pos-select" name={name} value={value} disabled={menu === null} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t(menu === null ? 'table_qr.dish_loading' : 'table_qr.dish_pick')}</option>
      {menu?.items.filter((x) => weighed || !x.weighed).map((x) => <option key={x.item_id} value={x.item_id}>{x.name}</option>)}
    </select>
  );
  const categories = (name: 'popular' | 'repeat') => (
    <div className="pos-row" role="group" aria-label={t(`table_qr.${name}.title`)}>
      {menu === null && <span className="pos-field__help">{t('table_qr.dish_loading')}</span>}
      {menu?.categories.map((c) => {
        const on = draft[name].includes(c.category_id);
        return (
          <button key={c.category_id} type="button" role="checkbox" aria-checked={on} className={`pos-tick${on ? ' is-on' : ''}`} data-category={`${name}:${c.category_id}`} onClick={() => set({ [name]: on ? draft[name].filter((x) => x !== c.category_id) : [...draft[name], c.category_id] })}>
            <i />
            {c.name}
          </button>
        );
      })}
    </div>
  );
  const specials = () => {
    const rows = draft.specials;
    const change = (id: string, patch: Partial<Special>) => set({ specials: rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
    return section(
      'specials',
      <>
        {rows.map((r) => (
          <div key={r.id} className="pos-row" data-row="specials">
            <label className={`pos-field${bad === `${r.id}.special` ? ' pos-field--error' : ''}`}>
              <span className="pos-field__label">{t('table_qr.dish')}</span>
              {dishSelect('special_item', r.item_id, (item_id) => change(r.id, { item_id }), true)}
            </label>
            <WindowsField value={r.windows ?? []} onChange={(windows) => change(r.id, { windows })} />
            <button type="button" className="pos-btn" aria-label={fill(t('table_qr.remove_n'), { name: menu?.items.find((i) => i.item_id === r.item_id)?.name ?? '' })} onClick={() => set({ specials: rows.filter((x) => x.id !== r.id) })}>
              <Icon name="x" />
            </button>
          </div>
        ))}
        <div className="pos-section__tools">
          <button type="button" className="pos-btn" disabled={rows.length >= MAX.specials} onClick={() => set({ specials: [...rows, { id: newUlid(), item_id: '', windows: [] }] })}>
            {t('table_qr.specials.add')}
          </button>
        </div>
      </>,
    );
  };
  const list = (name: 'shortcuts' | 'chips') => {
    const rows = draft[name];
    const change = (i: number, patch: Partial<Row>) => set({ [name]: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
    return section(
      name,
      <>
        {rows.map((r, i) => (
          <div key={r.id} className="pos-row" data-row={name}>
            {(['en', 'ur'] as const).map((l) => (
              <label key={l} className={`pos-field${bad === `${r.id}.${l}` ? ' pos-field--error' : ''}`}>
                <span className="pos-field__label">{t(`table_qr.word_${l}`)}</span>
                <input className="pos-input" name={`${name}_${l}`} dir={l === 'ur' ? 'rtl' : 'ltr'} lang={l} autoComplete="off" maxLength={40} value={r[l]} onChange={(e) => change(i, { [l]: e.target.value })} />
                {why(`${r.id}.${l}`)}
              </label>
            ))}
            {name === 'shortcuts' && (
              <label className="pos-field">
                <span className="pos-field__label">{t('table_qr.does')}</span>
                <select className="pos-select" name="shortcut_kind" value={r.order === null ? 'call' : 'order'} onChange={(e) => change(i, { order: e.target.value === 'order' ? { item_id: '', quantity: '1' } : null })}>
                  <option value="call">{t('table_qr.does_call')}</option>
                  <option value="order">{t('table_qr.does_order')}</option>
                </select>
              </label>
            )}
            {r.order !== null && (
              <>
                <label className={`pos-field${bad === `${r.id}.order` ? ' pos-field--error' : ''}`}>
                  <span className="pos-field__label">{t('table_qr.dish')}</span>
                  {dishSelect('shortcut_item', r.order.item_id, (item_id) => change(i, { order: { ...r.order!, item_id } }), false)}
                  {why(`${r.id}.order`)}
                </label>
                <label className={`pos-field${bad === `${r.id}.quantity` ? ' pos-field--error' : ''}`}>
                  <span className="pos-field__label">{t('table_qr.how_many')}</span>
                  <input className="pos-input pos-input--mono" name="shortcut_quantity" inputMode="numeric" dir="ltr" value={r.order.quantity} onChange={(e) => change(i, { order: { ...r.order!, quantity: e.target.value } })} />
                  {why(`${r.id}.quantity`)}
                </label>
              </>
            )}
            {name === 'chips' && <Switch checked={r.allergy} name={fill(t('table_qr.allergy_n'), { name: r.en })} label={t('table_qr.allergy')} onChange={(on) => change(i, { allergy: on })} />}
            <button type="button" className="pos-btn" aria-label={fill(t('table_qr.remove_n'), { name: r.en })} onClick={() => set({ [name]: rows.filter((x) => x.id !== r.id) })}>
              <Icon name="x" />
            </button>
          </div>
        ))}
        <div className="pos-section__tools">
          <button type="button" className="pos-btn" disabled={rows.length >= MAX[name]} onClick={() => set({ [name]: [...rows, { id: newUlid(), en: '', ur: '', allergy: false, order: null }] })}>
            {t(`table_qr.${name}.add`)}
          </button>
        </div>
      </>,
    );
  };

  return shell(
    <>
      <p className={`${typeClass('body')} pos-intro`}>{t('table_qr.intro')}</p>
      {section('main', <div className="pos-settings__switches">{onOff('enabled')}</div>)}
      {section(
        'sending',
        <>
          <div className="pos-settings__switches">{onOff('confirm_popup')}</div>
          <label className="pos-field">
            <span className="pos-field__label">{t('table_qr.default_serve')}</span>
            <select className="pos-select" name="default_serve" value={draft.default_serve} onChange={(e) => set({ default_serve: e.target.value as Draft['default_serve'] })}>
              <option value="sync">{t('table_qr.serve_sync')}</option>
              <option value="immediate">{t('table_qr.serve_immediate')}</option>
            </select>
          </label>
          <label className={`pos-field${bad === 'timeout' ? ' pos-field--error' : ''}`}>
            <span className="pos-field__label">{t('table_qr.timeout')}</span>
            <input className="pos-input pos-input--mono" name="timeout" inputMode="numeric" dir="ltr" value={draft.timeout} onChange={(e) => set({ timeout: e.target.value })} />
            {why('timeout')}
            <span className="pos-field__help">{t('table_qr.timeout_help')}</span>
          </label>
        </>,
      )}
      {section(
        'look',
        <label className="pos-field">
          <span className="pos-field__label">{t('table_qr.template')}</span>
          <select className="pos-select" name="template" value={draft.template} onChange={(e) => set({ template: e.target.value as Draft['template'] })}>
            <option value="bands">{t('table_qr.look_bands')}</option>
            <option value="plain">{t('table_qr.look_plain')}</option>
          </select>
        </label>,
      )}
      {section('seen', <div className="pos-settings__switches">{onOff('show_item_time')}{onOff('show_status')}{onOff('show_promise')}{onOff('show_bill')}</div>)}
      {noMenu !== null && <Banner tone="danger" text={noMenu} />}
      {specials()}
      {section('popular', categories('popular'))}
      {section(
        'repeat',
        <>
          {categories('repeat')}
          <label className="pos-field">
            <span className="pos-field__label">{t('table_qr.after_meal')}</span>
            {dishSelect('after_meal', draft.afterMeal, (afterMeal) => set({ afterMeal }), false)}
            <span className="pos-field__help">{t('table_qr.after_meal_help')}</span>
          </label>
        </>,
      )}
      {list('shortcuts')}
      {list('chips')}
      {error !== null && <Banner tone="danger" text={error} />}
      <div className="pos-section__tools">
        <SavedChip shown={saved.shown} />
        <BusyButton busy={busy} primary type="button" disabled={down || (!changed && stored.wire.saved)} onClick={() => void save()}>
          {t('table_qr.save')}
        </BusyButton>
      </div>
    </>,
  );
}
