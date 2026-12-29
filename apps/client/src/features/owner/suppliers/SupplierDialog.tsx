import type { OwnerSupplier, SupplierCadence } from '@pos/events';
import { supplierLatePreset } from '@pos/events';
import { useState, type FormEvent } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { Dialog } from '../../../components/Dialog';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { named } from '../../suppliers/format';
import { useCloudDown } from '../cloud';
import { errorText, isKeyMismatch, useIdempotencyKey } from '../form';
import { useDirtyForm, useLeave } from '../guard';

const CADENCES: readonly SupplierCadence[] = ['daily', 'weekly', 'monthly'];
const PHONE = /^\+?[0-9]{7,19}$/;

// 14 v0.3 P-1 – P-4: a supplier of one branch: name, phone (never on a device), how often we pay and after how many days
// a bill is late. A supplier added at the door has no "how often" until it is given here.
export function SupplierDialog({ api, branchId, supplier, onSaved, onClose }: { api: CloudAdmin; branchId: string; supplier: OwnerSupplier | null; onSaved: () => void; onClose: () => void }) {
  const { key, renew } = useIdempotencyKey();
  const first = {
    name: supplier?.name ?? '',
    phone: supplier?.phone ?? '',
    cadence: supplier?.cadence ?? null,
    late: supplier === null || supplier.late_after_days === null ? '' : String(supplier.late_after_days),
    active: supplier?.active ?? true,
  };
  const [f, setF] = useState(first);
  const [error, setError] = useState<{ at: 'name' | 'phone' | 'cadence' | 'late' | null; text: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const down = useCloudDown(api);
  const leave = useLeave();
  const changed = JSON.stringify(f) !== JSON.stringify(first);
  useDirtyForm(changed ? { name: supplier?.name ?? t('kh.new_supplier'), fields: [t('kh.f.name').toLowerCase()] } : null);
  const set = (next: Partial<typeof f>) => {
    setError(null);
    setF({ ...f, ...next });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (supplier !== null && !changed) return onClose();
    const [name, phone, late] = [f.name.trim(), f.phone.replace(/[ -]/g, ''), Number(f.late.trim())];
    if (name === '' || name.length > 60) return setError({ at: 'name', text: t('kh.f.name_wrong') });
    if (phone !== '' && !PHONE.test(phone)) return setError({ at: 'phone', text: t('kh.f.phone_wrong') });
    if (f.cadence === null) return setError({ at: 'cadence', text: t('kh.f.cadence_wrong') });
    if (!Number.isInteger(late) || late < 1 || late > 365) return setError({ at: 'late', text: t('kh.f.late_wrong') });
    const body = { name, phone: phone === '' ? null : phone, cadence: f.cadence, late_after_days: late };
    setBusy(true);
    setError(null);
    const result = supplier === null ? await api.createSupplier({ branch_id: branchId, ...body }, key) : await api.patchSupplier(supplier.supplier_id, { branch_id: branchId, ...body, active: f.active }, key);
    setBusy(false);
    if (result.ok) {
      renew();
      return onSaved();
    }
    const taken = result.error.kind === 'api' && result.error.code === 'SUPPLIER_NAME_TAKEN';
    setError({ at: taken ? 'name' : null, text: errorText(result.error) });
    if (isKeyMismatch(result.error)) renew();
  }

  const wrong = (at: string) => (error?.at === at && error.text !== null ? <span className="pos-field__error">{error.text}</span> : null);
  const cls = (at: string) => `pos-field${error?.at === at ? ' pos-field--error' : ''}`;
  return (
    <Dialog title={supplier === null ? t('kh.new_supplier') : fill(t('kh.edit_title'), { name: named(supplier.name) })} onClose={() => leave(onClose)} form>
      <form className="pos-stack" data-form="supplier" noValidate onSubmit={(e) => void submit(e)}>
        <label className={cls('name')}>
          <span className="pos-field__label">{t('kh.f.name')}</span>
          <input className="pos-input" name="name" dir="auto" autoComplete="off" maxLength={60} value={f.name} onChange={(e) => set({ name: e.target.value })} />
          {wrong('name')}
        </label>
        <label className={cls('phone')}>
          <span className="pos-field__label">{t('kh.f.phone')}</span>
          <input className="pos-input pos-input--mono" name="phone" type="tel" inputMode="tel" dir="ltr" autoComplete="off" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          {wrong('phone') ?? <span className="pos-field__help">{t('kh.f.phone_help')}</span>}
        </label>
        <label className={cls('cadence')}>
          <span className="pos-field__label">{t('kh.f.cadence')}</span>
          <select
            className="pos-select"
            name="cadence"
            value={f.cadence ?? ''}
            onChange={(e) => {
              const cadence = e.target.value as SupplierCadence;
              // P-2: the preset follows until another number is typed
              const own = f.late !== '' && (f.cadence === null || f.late !== String(supplierLatePreset(f.cadence)));
              set({ cadence, ...(own ? {} : { late: String(supplierLatePreset(cadence)) }) });
            }}
          >
            {f.cadence === null && <option value="">{t('kh.f.pick')}</option>}
            {CADENCES.map((c) => (
              <option key={c} value={c}>
                {t(`kh.cadence.${c}`)}
              </option>
            ))}
          </select>
          {wrong('cadence')}
        </label>
        <label className={cls('late')}>
          <span className="pos-field__label">{t('kh.f.late')}</span>
          <input className="pos-input pos-input--mono" name="late" inputMode="numeric" dir="ltr" autoComplete="off" value={f.late} onChange={(e) => set({ late: e.target.value })} />
          {wrong('late')}
        </label>
        {supplier !== null && (
          <label className="dp-check">
            <input type="checkbox" name="active" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />
            <span>
              {t('kh.f.active')}
              <span className="pos-field__help kh-under">{t('kh.f.active_help')}</span>
            </span>
          </label>
        )}
        {error?.at === null && error.text !== null && <Banner tone="danger" text={error.text} />}
        <div className="pos-dialog__footer">
          <button type="button" className="pos-btn" onClick={() => leave(onClose)}>
            {t('common.cancel')}
          </button>
          <BusyButton busy={busy} primary disabled={down} type="submit">
            {t('kh.save')}
          </BusyButton>
        </div>
      </form>
    </Dialog>
  );
}
