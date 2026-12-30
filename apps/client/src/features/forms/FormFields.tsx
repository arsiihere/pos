import { type FormField } from '@pos/domain';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { Ico } from '../alerts/ui';
import { asksNote, type FieldError, type Typed } from './model';
import { limitsText, tf } from './words';

// 17 v0.4 §8.2 (pictures 84 – 87): one field of a form as it is typed. Who saves it is the page's.

/** what was just said about a press comes into view: on a phone it stands under the edge or far above the button */
export function useInView(said: unknown): RefObject<HTMLDivElement | null> {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (said !== null) at.current?.scrollIntoView?.({ block: 'center' });
  }, [said]);
  return at;
}

export function FieldHead({ f, name }: { f: FormField; /** the id of its name, for the control */ name: string }) {
  return (
    <div className="tf-fld__h">
      <b id={name} dir="auto">
        {f.label}
      </b>
      {f.required && <span className="kh-sub">{tf('required')}</span>}
    </div>
  );
}

export function Ops({ f, ids, bad = false, off, onPick, labelledBy }: { f: Extract<FormField, { type: 'choice' }>; ids: readonly string[]; bad?: boolean; off: boolean; onPick: (id: string) => void; labelledBy: string }) {
  const short = f.options.length === 3 && f.options.every((o) => o.label.length <= 8);
  return (
    <div className={`tf-ops${short ? ' is-three' : ''}${bad ? ' is-bad' : ''}`} role={f.many ? 'group' : 'radiogroup'} aria-labelledby={labelledBy}>
      {f.options.map((o) => {
        const on = ids.includes(o.id);
        return (
          <button key={o.id} type="button" role={f.many ? 'checkbox' : 'radio'} aria-checked={on} disabled={off} data-option={o.id} className={`tf-op${on ? ' is-on' : ''}`} onClick={() => onPick(o.id)}>
            <i className={f.many ? 'is-box' : ''} aria-hidden="true">
              {on && f.many && <Ico name="check" />}
            </i>
            <span dir="auto">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TickBox({ f, on, off, bad = false, onTap, sub, labelled }: { f: FormField; on: boolean; off: boolean; bad?: boolean; onTap: () => void; sub?: ReactNode; labelled: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-labelledby={labelled} disabled={off} className={`tf-tick${on ? ' is-on' : ''}${bad ? ' is-bad' : ''}`} onClick={onTap}>
      <i aria-hidden="true">{on && <Ico name="check" />}</i>
      <span>
        <b id={labelled} dir="auto">
          {f.label}
        </b>
        {sub}
      </span>
    </button>
  );
}

/** C-23: number keypads have no minus */
const turned = (v: string): string => (/^\s*[-−]/.test(v) ? v.replace(/^\s*[-−]/, '') : `−${v.trim()}`);

export function NumberBox({ f, v, bad, off, onChange, labelledBy }: { f: Extract<FormField, { type: 'number' }>; v: string; bad: boolean; off: boolean; onChange: (v: string) => void; labelledBy: string }) {
  const limits = limitsText(f);
  return (
    <>
      <div className="tf-num" dir="ltr">
        <button type="button" className="btn" aria-label={tf('sign')} disabled={off} onClick={() => onChange(turned(v))}>
          +/−
        </button>
        <input className="kh-in" type="text" inputMode="decimal" dir="ltr" autoComplete="off" name={f.id} aria-labelledby={labelledBy} aria-invalid={bad || undefined} disabled={off} value={v} onChange={(e) => onChange(e.target.value)} />
        {f.unit !== undefined && <b dir="auto">{f.unit}</b>}
      </div>
      {limits !== null && <span className="kh-sub">{limits}</span>}
    </>
  );
}

/** the note, closed behind "Add a note" until somebody opens it or the answer needs one (C-22) */
export function NotePart({ f, x, off, error, needed = asksNote(f, x), onChange }: { f: FormField; x: Typed; off: boolean; error: FieldError | null; needed?: boolean; onChange: (x: Typed) => void }) {
  if (f.type === 'text') return null;
  const bad = error === 'note' || error === 'note_long';
  if (!x.open && !needed && x.note === '')
    return (
      <button type="button" className="tf-lnk" disabled={off} onClick={() => onChange({ ...x, open: true })}>
        + {tf('add_note')}
      </button>
    );
  return (
    <>
      {needed && (
        <div className="kh-note">
          <b>{tf(f.type === 'number' ? 'outside' : 'option_note')}</b>
        </div>
      )}
      <label className="tf-note">
        {tf('note')}
        <input className="kh-in" type="text" dir="auto" autoComplete="off" name={`note.${f.id}`} aria-invalid={bad || undefined} disabled={off} value={x.note} onChange={(e) => onChange({ ...x, note: e.target.value, open: true })} />
      </label>
      {bad && <Wrong error={error} />}
    </>
  );
}
export const Wrong = ({ error }: { error: FieldError }) => (
  <b className="kh-red" role="alert">
    {tf(`err.${error}`)}
  </b>
);

/** the controls of a field that nobody has answered, or that is being changed; a tick only in an any-time form */
export function FieldInput({ f, x, off, error, onChange, tickSub, beside }: { f: FormField; x: Typed; off: boolean; error: FieldError | null; onChange: (x: Typed) => void; tickSub?: ReactNode; /** a button beside a date or a time */ beside?: ReactNode }) {
  const name = useId();
  const bad = error !== null && error !== 'note' && error !== 'note_long';
  const box = (type: 'text' | 'date' | 'time') => (
    <input className="kh-in" type={type} {...(type === 'text' ? { dir: 'auto', autoComplete: 'off' } : {})} name={f.id} aria-labelledby={name} aria-invalid={bad || undefined} disabled={off} value={x.v} onChange={(e) => onChange({ ...x, v: e.target.value })} />
  );
  const pick = (id: string) => {
    const has = x.ids.includes(id);
    const many = f.type === 'choice' && f.many;
    onChange({ ...x, ids: many ? (has ? x.ids.filter((o) => o !== id) : [...x.ids, id]) : has && !f.required ? [] : [id] });
  };
  return (
    <>
      {f.type === 'tick' ? <TickBox f={f} on={x.tick} off={off} bad={bad} labelled={name} onTap={() => onChange({ ...x, tick: !x.tick })} sub={tickSub} /> : <FieldHead f={f} name={name} />}
      {f.type === 'number' && <NumberBox f={f} v={x.v} bad={bad} off={off} labelledBy={name} onChange={(v) => onChange({ ...x, v })} />}
      {f.type === 'choice' && <Ops f={f} ids={x.ids} bad={bad} off={off} labelledBy={name} onPick={pick} />}
      {f.type === 'text' && box(f.type)}
      {(f.type === 'date' || f.type === 'time') && (
        <div className="tf-when">
          {box(f.type)}
          {beside}
        </div>
      )}
      {bad && <Wrong error={error} />}
    </>
  );
}
