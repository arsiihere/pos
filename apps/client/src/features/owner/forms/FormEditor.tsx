import { FORM_FIELDS_MAX, FORM_WHENS, FORMS_MAX, type Form, type FormField } from '@pos/domain';
import { FORMS_BYTES_MAX, formsBytes } from '@pos/events';
import { useId, useState } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { ConfirmDialog } from '../../../components/Dialog';
import { StaleBanner } from '../../../components/StaleBanner';
import { t } from '../../../i18n';
import { holdButtons } from '../../purchase/useMoved';
import { useReveal } from '../form';
import { useDirtyForm } from '../guard';
import { Page } from '../Shell';
import { useCloudDown } from '../cloud';
import { FieldSheet } from './FieldSheet';
import { Arrows, Back, Chevron, emptyForm, type Refused } from './FormsPage';
import { changedFields, clean, nameWrong, swapped, type FormDraft } from './model';
import { fieldsText, TypeLine } from './texts';

const draftOf = ({ form_id, name, when, fields }: Form): FormDraft => ({ form_id, name, when, fields });

// 17 v0.4 C-1 to C-9, picture 79: one form, one Save.
export function FormEditor({ api, form, others, save, onReload, onSaved }: { api: CloudAdmin; form: Form | null; others: readonly Form[]; save: (forms: readonly FormDraft[]) => Promise<Refused | null>; onReload: () => Promise<void>; onSaved: () => void }) {
  const [start, setStart] = useState<FormDraft>(() => (form === null ? emptyForm() : draftOf(form)));
  const [draft, setDraft] = useState(start);
  const [open, setOpen] = useState<number | null>(null); // the field in the sheet; fields.length = a new one
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ name?: string | undefined; fields?: string | undefined }>({});
  const [wrong, setWrong] = useState<Refused | null>(null);
  const [tries, setTries] = useState(0);
  const down = useCloudDown(api);
  const nameId = useId();
  const { fields } = draft;

  const other = changedFields(start.fields, fields);
  const changed = [draft.name !== start.name && t('tfo.name'), draft.when !== start.when && t('tfo.when'), other > 0 && fieldsText(other)].filter((x) => x !== false);
  useDirtyForm(changed.length === 0 ? null : { name: draft.name.trim() === '' ? t('tfo.new') : draft.name, fields: changed.map((x) => x.toLowerCase()) });
  useReveal(tries, ['.tfo-wrong', '[data-stale]', '.pos-banner--danger']);

  // the form was changed elsewhere and read again: the page starts from what is saved now
  const reload = async () => {
    await onReload();
    setWrong(null);
  };
  const [seen, setSeen] = useState(form?.rev);
  if (form !== null && form.rev !== seen) {
    setSeen(form.rev);
    setStart(draftOf(form));
    setDraft(draftOf(form));
  }

  const set = (part: Partial<FormDraft>) => {
    setDraft((d) => ({ ...d, ...part }));
    setErrors({});
  };
  const setFields = (next: FormField[]) => set({ fields: next });
  const send = async (forms: readonly FormDraft[]) => {
    setBusy(true);
    const no = await save(forms);
    setBusy(false);
    setWrong(no);
    if (no === null) {
      holdButtons(); // P9-21
      onSaved();
    }
    else setTries((n) => n + 1);
  };
  const trySave = () => {
    const no = { name: nameWrong(draft.name), fields: fields.length === 0 ? t('tfo.need.field') : undefined };
    const mine = { ...draft, name: clean(draft.name) };
    const next = form === null ? [...others, mine] : others.map((f) => (f.form_id === form.form_id ? mine : f));
    // the 20th was made elsewhere meanwhile
    if (form === null && others.length >= FORMS_MAX) no.fields ??= t('tfo.full.forms');
    if (no.name === undefined && no.fields === undefined && formsBytes(next) > FORMS_BYTES_MAX) no.fields = t('tfo.too_big');
    setErrors(no);
    if (no.name !== undefined || no.fields !== undefined) setTries((n) => n + 1);
    else void send(next);
  };
  const stale = wrong?.stale === true;

  return (
    <Page api={api} title={form === null ? t('tfo.new') : form.name} start={<Back />}>
      <div className="tfo">
        {stale && <StaleBanner onReload={() => void reload()} />}
        {wrong?.stale === false && <Banner tone="danger" text={wrong.text} />}
        <div className="tfo-cols tfo-cols--form">
          <section className="tfo-card">
            <div className={`pos-field${errors.name === undefined ? '' : ' pos-field--error'}`}>
              <label className="pos-field__label" htmlFor={nameId}>
                {t('tfo.name')}
              </label>
              <input id={nameId} className="pos-input" name="name" dir="auto" autoComplete="off" value={draft.name} aria-invalid={errors.name !== undefined} onChange={(e) => set({ name: e.target.value })} />
              {errors.name !== undefined && <p className="tfo-wrong">{errors.name}</p>}
            </div>
            <fieldset className="tfo-whens" disabled={form !== null}>
              <legend className="pos-field__label">{t('tfo.when')}</legend>
              {FORM_WHENS.map((w) => (
                <label key={w} className="tfo-when">
                  <input type="radio" name="when" value={w} checked={draft.when === w} onChange={() => set({ when: w })} />
                  <span>
                    <strong>{t(`tfo.when.${w}`)}</strong>
                    <small>{t(w === 'any' ? 'tfo.when.often' : 'tfo.when.day')}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="tfo-sub">{t('tfo.when.fixed')}</p>
          </section>
          <section className="tfo-card">
            <h2>{fieldsText(fields.length)}</h2>
            <ul className="tfo-rows">
              {fields.map((f, i) => (
                <li key={f.id} className="tfo-row">
                  <button type="button" className="tfo-name" data-field={f.id} onClick={() => setOpen(i)}>
                    <strong>
                      <bdi>{f.label}</bdi>
                    </strong>
                    <small>
                      <TypeLine field={f} />
                    </small>
                  </button>
                  <Arrows name={f.label} up={i === 0 ? null : () => setFields(swapped(fields, i, i - 1))} down={i === fields.length - 1 ? null : () => setFields(swapped(fields, i, i + 1))} />
                  <Chevron />
                </li>
              ))}
            </ul>
            {fields.length >= FORM_FIELDS_MAX ? (
              <p className="tfo-sub">{t('tfo.full.fields')}</p>
            ) : (
              <button type="button" className="pos-btn tfo-wide" onClick={() => setOpen(fields.length)}>{`+ ${t('tfo.add_field')}`}</button>
            )}
            {errors.fields !== undefined && <p className="tfo-wrong">{errors.fields}</p>}
            <div className="tfo-save">
              <BusyButton primary busy={busy} disabled={down || stale} onClick={trySave}>
                {t('kh.save')}
              </BusyButton>
              <p className="tfo-sub">{t(draft.when === 'any' ? 'tfo.counts.at_once' : 'tfo.counts.next_day')}</p>
              {form !== null && (
                <button type="button" className="pos-btn tfo-wide" disabled={busy || down || stale} onClick={() => setAsking(true)}>
                  {t('tfo.delete_form')}
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
      {open !== null && (
        <FieldSheet
          field={fields[open] ?? null}
          onClose={() => setOpen(null)}
          onDone={(f) => {
            holdButtons();
            setFields(open < fields.length ? fields.map((old, i) => (i === open ? f : old)) : [...fields, f]);
            setOpen(null);
          }}
          onDelete={() => {
            holdButtons();
            setFields(fields.filter((_, i) => i !== open));
            setOpen(null);
          }}
        />
      )}
      {asking && form !== null && (
        <ConfirmDialog
          title={`${t('tfo.delete_form')}: \u2068${form.name}\u2069`}
          body={t('tfo.delete_form.body')}
          confirmLabel={t('tfo.delete_form')}
          tone="danger"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void send(others.filter((f) => f.form_id !== form.form_id));
          }}
        />
      )}
    </Page>
  );
}
