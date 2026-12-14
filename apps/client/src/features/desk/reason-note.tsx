import { t } from '../../i18n';
import { fill } from '../../i18n/en';

/**
 * ⚠️ 05 v1.0.88 QA24-12: THE rule of a reason's note on the desk. A reason in `needs` ("Other"; the shift difference's
 * "Don't know") needs a typed note — the hub refuses it without one (DB-12, §4.4, §6.10, R-Q4: `VALIDATION_FAILED
 * { field: 'note' }`). Every desk sheet that asks a reason and a note reads it twice: the field's label ("Note
 * (required)" / "Note (optional)") and its ask button (`noteReady`), so the two never disagree.
 */
export const NOTE_NEEDED_BY: readonly string[] = ['other'];

export function noteNeeded(reason: string | null, needs: readonly string[] = NOTE_NEEDED_BY): boolean {
  return reason !== null && needs.includes(reason);
}

/** a reason is picked, and its note is typed when it needs one */
export function noteReady(reason: string | null, note: string, needs: readonly string[] = NOTE_NEEDED_BY): boolean {
  return reason !== null && (!noteNeeded(reason, needs) || note.trim() !== '');
}

/**
 * ⚠️ 05 v1.0.88 QA23-8 (counter): THE reason-and-note text of a money request — the reason in words, then the typed
 * note ("Other · Guest changed mind before cooking"); the reason alone without a note. The Money trail's reason cell,
 * the give-back panel's "Why?" and the bill's discount row all read it.
 */
export function reasonWithNote(words: string, note: string | null | undefined): string {
  return [words, note ?? null].filter((x): x is string => x !== null && x.trim() !== '').join(' · ');
}

/**
 * ⚠️ 05 v1.0.88 QA24-12: the note field of a reason sheet — "Note (required)" and "Other needs a few words: say what
 * happened." while `needed`, else "Note (optional)". `reasonLabel` names the reason in the line ("Other", "Don't know").
 */
export function NoteField({ needed, reasonLabel, value, onChange, readOnly, autoFocus, inputClass, mark, inputId }: { needed: boolean; reasonLabel: string; value: string; onChange: (v: string) => void; readOnly?: boolean; autoFocus?: boolean; inputClass?: string; /** a data attribute the input carries (a sheet's own test hook, e.g. `disc-note`) */ mark?: string; inputId?: string }) {
  const label = needed ? t('billing.desk.note_required') : t('billing.desk.note_optional');
  return (
    <div className="dk-fld" data-note-field={needed ? 'required' : 'optional'}>
      <label data-note-label="" {...(inputId === undefined ? {} : { htmlFor: inputId })}>
        {label}
      </label>
      <div className="dk-in">
        <input dir="auto" {...(inputId === undefined ? {} : { id: inputId })} {...(mark === undefined ? {} : { [`data-${mark}`]: '' })} {...(inputClass === undefined ? {} : { className: inputClass })} aria-label={label} aria-required={needed} value={value} maxLength={200} readOnly={readOnly === true} autoFocus={autoFocus === true} onChange={(e) => onChange(e.currentTarget.value)} />
      </div>
      {needed && (
        <small className="muted" data-note-why="">
          {fill(t('billing.desk.note_required_why'), { reason: reasonLabel })}
        </small>
      )}
    </div>
  );
}
