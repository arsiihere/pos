import type { MenuItem } from '../../../api/cloud-admin';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';

// 01a CP-1 – CP-3 (built with 02q G-1): what the guest's phone offers after this dish is added, in this order, and how many
// for one of it. The first that the table does not have yet is asked for.

export interface Companion {
  item_id: string;
  quantity: number;
}
const MOST = 4;
const NUMBERS = Array.from({ length: 20 }, (_, n) => n + 1);

const sellable = (i: MenuItem) => i.archived_at === null && i.sale_unit === 'piece' && !i.requires_weighing;
export const nameOfItem = (i: MenuItem): string => [i.name, i.variant_name].filter((w) => w != null && w !== '').join(' ');

/** Only one that is known to be gone is left out; the next save sends the list without it. */
export const companionsState = (stored: readonly Companion[], items: readonly MenuItem[]): Companion[] =>
  stored.filter((c) => items.find((i) => i.item_id === c.item_id)?.archived_at == null).map((c) => ({ item_id: c.item_id, quantity: c.quantity }));

export function CompanionsPicker({ value, onChange, items, self, disabled, failed, error }: {
  value: readonly Companion[];
  onChange: (next: Companion[]) => void;
  items: readonly MenuItem[];
  self: string;
  disabled: boolean;
  failed: boolean;
  error?: string | undefined;
}) {
  const byId = new Map(items.map((i) => [i.item_id, i]));
  const nameOf = (id: string) => {
    const item = byId.get(id);
    return item === undefined ? id : nameOfItem(item);
  };
  const free = items.filter((i) => sellable(i) && i.item_id !== self && !value.some((c) => c.item_id === i.item_id));
  return (
    <section className={`pos-section${error === undefined ? '' : ' pos-field--error'}`} data-section="companions" id="item-companions" tabIndex={-1}>
      <div className="pos-section__head pos-section__head--sub">
        <h3>{t('companions.title')}</h3>
        <p>{t('companions.help')}</p>
      </div>
      {error !== undefined && <span className="pos-field__error">{error}</span>}
      {disabled && <p className="pos-field__help">{t(failed ? 'goeswith.failed' : 'goeswith.loading')}</p>}
      {value.map((c) => (
        <div key={c.item_id} className="pos-row" data-companion={c.item_id}>
          <strong>{nameOf(c.item_id)}</strong>
          <label>
            <small>{t('companions.for_one')}</small>{' '}
            <select className="pos-select" disabled={disabled} value={c.quantity} aria-label={fill(t('companions.quantity'), { name: nameOf(c.item_id) })} onChange={(e) => onChange(value.map((x) => (x === c ? { ...x, quantity: Number(e.target.value) } : x)))}>
              {NUMBERS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button type="button" className="pos-btn" disabled={disabled} aria-label={fill(t('goeswith.remove'), { name: nameOf(c.item_id) })} onClick={() => onChange(value.filter((x) => x !== c))}>
            {t('owner.stations.remove')}
          </button>
        </div>
      ))}
      {value.length < MOST && (
        <label className="pos-field">
          <span className="pos-field__label">{t('companions.add')}</span>
          <select className="pos-select" name="companions_add" disabled={disabled} value="" onChange={(e) => e.target.value !== '' && onChange([...value, { item_id: e.target.value, quantity: 1 }])}>
            <option value="">{t('companions.pick')}</option>
            {free.map((i) => <option key={i.item_id} value={i.item_id}>{nameOfItem(i)}</option>)}
          </select>
        </label>
      )}
    </section>
  );
}
