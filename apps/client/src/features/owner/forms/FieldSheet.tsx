import { FORM_OPTIONS_MAX, type FormField } from '@pos/domain';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useModalFocus } from '../../../components/Dialog';
import { t } from '../../../i18n';
import { useReveal } from '../form';
import { fieldDraft, newOption, readField, TYPES, type FieldDraft, type FieldErrors, type OptionDraft } from './model';

// 17 v0.4 §8.1, picture 80: one field, a sheet from below on the phone, a dialog on a wide screen. Nothing is saved
// here: Done puts it into the form, the form's Save saves.
export function FieldSheet({ field, onDone, onDelete, onClose }: { field: FormField | null; onDone: (f: FormField) => void; onDelete: () => void; onClose: () => void }) {
  const [d, setD] = useState<FieldDraft>(() => fieldDraft(field));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [tries, setTries] = useState(0);
  const box = useRef<HTMLFormElement>(null);
  const onKeyDown = useModalFocus(box, onClose);
  useReveal(tries, ['.tfo-sheet .tfo-wrong']);
  const set = (part: Partial<FieldDraft>) => {
    setD((x) => ({ ...x, ...part }));
    setErrors({});
  };
  const option = (id: string, part: Partial<OptionDraft>) => set({ options: d.options.map((o) => (o.id === id ? { ...o, ...part } : o)) });
  const text = (key: 'label' | 'unit' | 'min' | 'max', label: string) => <Text name={key} label={label} value={d[key]} error={errors[key]} number={key === 'min' || key === 'max'} onChange={(value) => set({ [key]: value })} />;
  const done = () => {
    const read = readField(d, field);
    if ('field' in read) return onDone(read.field);
    setErrors(read.errors);
    setTries((n) => n + 1);
  };

  return (
    <div className="pos-scrim tfo-scrim">
      <form
        ref={box}
        className="tfo tfo-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={field?.label ?? t('tfo.add_field')}
        tabIndex={-1}
        noValidate
        onKeyDown={onKeyDown}
        onSubmit={(e) => {
          e.preventDefault();
          done();
        }}
      >
        {text('label', t('tfo.ask'))}
        <p className="tfo-sub">{t('tfo.ask.hint')}</p>
        <Group label={t('tfo.type')} className="tfo-types">
          {TYPES.map((type) => (
            <button key={type} type="button" className="tfo-type" aria-pressed={d.type === type} onClick={() => set({ type })}>
              {t(`tfo.type.${type}`)}
            </button>
          ))}
        </Group>
        {d.type === 'number' && (
          <>
            {text('unit', t('tfo.unit'))}
            <div className="tfo-pair">
              {text('min', t('tfo.min'))}
              {text('max', t('tfo.max'))}
            </div>
            <p className="tfo-sub">{t('tfo.limits.hint')}</p>
          </>
        )}
        {d.type === 'text' && <p className="tfo-sub">{t('tfo.text.hint')}</p>}
        {(d.type === 'one' || d.type === 'many') && (
          <Group label={t('tfo.options')} className="tfo-options">
            {d.options.map((o) => (
              <div key={o.id} className="tfo-option">
                <div className={`pos-field${errors.option?.[o.id] === undefined ? '' : ' pos-field--error'}`}>
                  <input className="pos-input" name="option" dir="auto" autoComplete="off" aria-label={t('tfo.options')} aria-invalid={errors.option?.[o.id] !== undefined} value={o.label} onChange={(e) => option(o.id, { label: e.target.value })} />
                  {errors.option?.[o.id] !== undefined && <p className="tfo-wrong">{errors.option[o.id]}</p>}
                </div>
                <label className="tfo-check">
                  <input type="checkbox" name="needs_note" checked={o.needs_note} onChange={(e) => option(o.id, { needs_note: e.target.checked })} />
                  {t('tfo.needs_note')}
                </label>
                <button type="button" className="tfo-arrow" aria-label={`${t('tfo.delete_option')}${o.label === '' ? '' : `: ${o.label}`}`} onClick={() => set({ options: d.options.filter((x) => x.id !== o.id) })}>
                  <span aria-hidden="true">✕</span>
                </button>
              </div>
            ))}
            {errors.options !== undefined && <p className="tfo-wrong">{errors.options}</p>}
            {d.options.length >= FORM_OPTIONS_MAX ? (
              <p className="tfo-sub">{t('tfo.full.options')}</p>
            ) : (
              <button type="button" className="pos-btn" onClick={() => set({ options: [...d.options, newOption()] })}>{`+ ${t('tfo.add_option')}`}</button>
            )}
          </Group>
        )}
        <label className="tfo-check tfo-check--strong">
          <input type="checkbox" name="required" checked={d.required} onChange={(e) => set({ required: e.target.checked })} />
          {t('tfo.required')}
        </label>
        {field !== null && (
          <button type="button" className="pos-btn tfo-wide" onClick={onDelete}>
            {t('tfo.delete_field')}
          </button>
        )}
        <div className="tfo-pair">
          <button type="button" className="pos-btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="pos-btn pos-btn--primary">
            {t('po.done')}
          </button>
        </div>
      </form>
    </div>
  );
}

function Group({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="tfo-group" role="group" aria-labelledby={id}>
      <span id={id} className="pos-field__label">
        {label}
      </span>
      <div className={className}>{children}</div>
    </div>
  );
}

function Text({ name, label, value, error, number, onChange }: { name: string; label: string; value: string; error: string | undefined; number: boolean; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className={`pos-field${error === undefined ? '' : ' pos-field--error'}`}>
      <label className="pos-field__label" htmlFor={id}>
        {label}
      </label>
      {/* no numeric keyboard: some of them have no minus (C-23) */}
      <input id={id} className="pos-input" name={name} dir={number ? 'ltr' : 'auto'} autoComplete="off" value={value} aria-invalid={error !== undefined} onChange={(e) => onChange(e.target.value)} />
      {error !== undefined && <p className="tfo-wrong">{error}</p>}
    </div>
  );
}
