import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { CloudAdmin, CloudError, MealPerson } from '../../../api/cloud-admin';
import { newUlid } from '../../../app/ulid';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { ConfirmDialog, Dialog } from '../../../components/Dialog';
import { EmptyState } from '../../../components/EmptyState';
import { SavedChip, useFlash } from '../../../components/FlashChip';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { fill } from '../../../i18n/en';
import { t, typeClass } from '../../../i18n';
import { useCloudDown } from '../cloud';
import { errorText, isKeyMismatch, useIdempotencyKey } from '../form';
import { useDirtyForm, useLeave } from '../guard';
import { Page } from '../Shell';

// 08 v1.4 Part C §8 item 3, §6.8, C11a: Settings → Meal people (#/meal-people), owner only, tenant-wide. The list
// (active first, then by name), add (name + phone), edit, archive / restore, and the privacy note. The phone is
// shown only here, to the owner; it never reaches a device (C11a). The cloud checks the name (1–60 after trim) and
// the phone (7–19 digits, an optional +, spaces and dashes removed); a 400 names the field by `path`, shown under it.
type Field = 'name' | 'phone';
const FIELD_TEXT = { name: 'meal_people.name_invalid', phone: 'meal_people.phone_invalid' } as const;

// The fields a 400 VALIDATION_FAILED names (`issues[].path`), each with the page's own text.
function fieldIssues(error: CloudError): Partial<Record<Field, string>> {
  if (error.kind !== 'api' || error.code !== 'VALIDATION_FAILED') return {};
  const issues = error.details['issues'];
  const out: Partial<Record<Field, string>> = {};
  if (!Array.isArray(issues)) return out;
  for (const issue of issues as { path?: unknown }[]) {
    const path = Array.isArray(issue.path) ? String(issue.path[0]) : String(issue.path ?? '');
    if (path === 'name' || path === 'phone') out[path] = t(FIELD_TEXT[path]);
  }
  return out;
}

const ordered = (list: readonly MealPerson[]) =>
  [...list].sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));

function PersonDialog({
  api,
  person,
  onSaved,
  onReload,
  onClose,
}: {
  api: CloudAdmin;
  person: MealPerson | null;
  onSaved: (id: string) => void;
  onReload: () => void;
  onClose: () => void;
}) {
  const { key, renew } = useIdempotencyKey();
  const [name, setName] = useState(person?.name ?? '');
  const [phone, setPhone] = useState(person?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<Partial<Record<Field, string>>>({});
  const down = useCloudDown(api);
  const leave = useLeave();
  const touched = person === null ? name !== '' || phone !== '' : name.trim() !== person.name || phone.trim() !== person.phone;
  useDirtyForm(touched ? { name: person?.name ?? t('meal_people.dirty'), fields: [t('meal_people.name').toLowerCase(), t('meal_people.phone').toLowerCase()] } : null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found: Partial<Record<Field, string>> = {};
    if (name.trim() === '') found.name = t(FIELD_TEXT.name);
    if (phone.trim() === '') found.phone = t(FIELD_TEXT.phone);
    setIssues(found);
    if (Object.keys(found).length > 0) return;
    // An edit PATCHes only the changed fields; the body needs at least one, so nothing changed = nothing sent.
    const changesOf = (stored: MealPerson) => ({
      ...(name.trim() !== stored.name ? { name: name.trim() } : {}),
      ...(phone.trim() !== stored.phone ? { phone: phone.trim() } : {}),
    });
    if (person !== null && Object.keys(changesOf(person)).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    const result =
      person === null
        ? await api.createMealPerson({ name: name.trim(), phone: phone.trim() }, key)
        : await api.patchMealPerson(person.meal_person_id, changesOf(person), key);
    setBusy(false);
    if (result.ok) {
      renew();
      onSaved(result.data.meal_person.meal_person_id);
      return;
    }
    const named = fieldIssues(result.error);
    setIssues(named);
    if (Object.keys(named).length === 0) setError(errorText(result.error));
    // A removed person (MEAL_PERSON_NOT_FOUND) shows "the page is refreshed" (form.ts): the list is read again.
    const gone = result.error.kind === 'api' && result.error.code.endsWith('_NOT_FOUND');
    if (isKeyMismatch(result.error)) renew();
    if (isKeyMismatch(result.error) || gone) onReload();
  }

  const fieldClass = (field: Field) => `pos-field${issues[field] !== undefined ? ' pos-field--error' : ''}`;
  return (
    <Dialog title={person === null ? t('meal_people.new_title') : fill(t('meal_people.edit_title'), { name: person.name })} onClose={() => leave(onClose)} form>
      <form className="pos-stack" data-form="meal-person" noValidate onSubmit={(e) => void submit(e)}>
        <label className={fieldClass('name')}>
          <span className="pos-field__label">{t('meal_people.name')}</span>
          <input className="pos-input" name="name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          {issues.name !== undefined && <span className="pos-field__error">{issues.name}</span>}
        </label>
        <label className={fieldClass('phone')}>
          <span className="pos-field__label">{t('meal_people.phone')}</span>
          <input className="pos-input pos-input--mono" name="phone" type="tel" inputMode="tel" autoComplete="off" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
          {issues.phone !== undefined ? (
            <span className="pos-field__error">{issues.phone}</span>
          ) : (
            <span className="pos-field__help">{t('meal_people.phone_help')}</span>
          )}
        </label>
        <p className={`${typeClass('caption')} pos-intro`}>{t('meal_people.privacy')}</p>
        {error !== null && <Banner tone="danger" text={error} />}
        <div className="pos-dialog__footer">
          <button type="button" className="pos-btn" onClick={() => leave(onClose)}>
            {t('common.cancel')}
          </button>
          <BusyButton busy={busy} primary disabled={down} type="submit">
            {t(person === null ? 'meal_people.add' : 'meal_people.save')}
          </BusyButton>
        </div>
      </form>
    </Dialog>
  );
}

type Ask = { kind: 'add' } | { kind: 'edit'; person: MealPerson } | { kind: 'archive'; person: MealPerson } | null;

export function MealPeopleView({ api }: { api: CloudAdmin }) {
  const [people, setPeople] = useState<MealPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const saved = useFlash();
  const down = useCloudDown(api);

  // `keepError`: a refused write reloads the list but leaves its message showing.
  const load = useCallback(
    async (keepError = false) => {
      const result = await api.listMealPeople();
      if (result.ok) {
        setPeople(ordered(result.data.meal_people));
        if (!keepError) setError(null);
      } else setError(errorText(result.error));
    },
    [api],
  );

  useEffect(() => {
    void load();
  }, [load]);

  function flashSaved(id: string) {
    setSavedId(id);
    saved.flash();
  }

  async function setArchived(person: MealPerson, archived: boolean) {
    setAsk(null);
    // §6.8: the PATCH runs withIdempotency; one key per archive / restore tap
    const result = await api.patchMealPerson(person.meal_person_id, { archived }, newUlid());
    if (result.ok) {
      flashSaved(person.meal_person_id);
      await load();
      return;
    }
    setError(errorText(result.error));
    await load(true);
  }

  return (
    <Page
      api={api}
      title={t('meal_people.title')}
      end={
        <button type="button" className="pos-btn pos-btn--primary" disabled={down} onClick={() => setAsk({ kind: 'add' })}>
          <Icon name="plus" />
          {t('meal_people.add')}
        </button>
      }
    >
      {error !== null && <Banner tone="danger" text={error} />}
      <p className={`${typeClass('body')} pos-intro`}>{t('meal_people.intro')}</p>
      <div className="pos-explain" data-privacy-note>
        <Icon name="lock" />
        <span>{t('meal_people.privacy')}</span>
      </div>
      {people === null && error === null && <Skeleton lines={3} />}
      {people !== null && people.length === 0 && <EmptyState title={t('meal_people.empty')} body={t('meal_people.empty_body')} />}
      {people !== null && people.length > 0 && (
        <ul className="pos-list">
          {people.map((person) => (
            <li key={person.meal_person_id} className={`pos-list__row${person.archived ? ' is-muted' : ''}`} data-meal-person-id={person.meal_person_id}>
              <span className="pos-list__name">
                <strong>{person.name}</strong>
                <span className="pos-ltr" dir="ltr">
                  {person.phone}
                </span>
                {person.archived && <span>{t('owner.common.archived')}</span>}
              </span>
              <div className="pos-section__tools">
                <SavedChip shown={saved.shown && savedId === person.meal_person_id} />
                {person.archived ? (
                  <button type="button" className="pos-btn" disabled={down} onClick={() => void setArchived(person, false)}>
                    {t('owner.common.restore')}
                  </button>
                ) : (
                  <>
                    <button type="button" className="pos-btn" disabled={down} onClick={() => setAsk({ kind: 'edit', person })}>
                      {t('owner.common.edit')}
                    </button>
                    <button type="button" className="pos-btn" disabled={down} onClick={() => setAsk({ kind: 'archive', person })}>
                      {t('owner.common.archive')}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {(ask?.kind === 'add' || ask?.kind === 'edit') && (
        <PersonDialog
          api={api}
          person={ask.kind === 'edit' ? ask.person : null}
          onClose={() => setAsk(null)}
          onReload={() => void load()}
          onSaved={(id) => {
            setAsk(null);
            flashSaved(id);
            void load();
          }}
        />
      )}
      {ask?.kind === 'archive' && (
        <ConfirmDialog
          title={fill(t('archive.item_title'), { name: ask.person.name })}
          body={t('meal_people.archive_body')}
          confirmLabel={fill(t('archive.archive_name'), { name: ask.person.name })}
          tone="danger"
          onConfirm={() => void setArchived(ask.person, true)}
          onCancel={() => setAsk(null)}
        />
      )}
    </Page>
  );
}
