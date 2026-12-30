import { needsNote, sameAnswer, type FormField, type FormValue } from '@pos/domain';
import type { FormAnswerWire, SharedFormWire } from '@pos/events';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { HubError } from '../../api/hub-admin';
import { t } from '../../i18n';
import { useCanSend } from '../inventory/parts';
import { holdButtons } from '../purchase/useMoved';
import { useShell } from '../staff/shell/hooks';
import { codeOf, issueOf, otherText, useFormsApi } from './api';
import { FieldHead, FieldInput, NotePart, Ops, TickBox, useInView } from './FormFields';
import { asksNote, isTyped, NOTHING, readEntry, typedOf, type FieldError, type Typed } from './model';
import { changedText, count, DOT, tf, valueText, when, who, type At } from './words';

// 17 v0.4 C-12 – C-16, C-22, C-24 (picture 84): an opening or closing form, saved field by field by anybody who can fill.

interface Props {
  day: { business_day_id: string; business_date: string };
  of: SharedFormWire;
  /** a press had no answer: the page reads again soon, and until then nothing here counts as saved */
  onLost: (lost: boolean) => void;
  again: () => Promise<void>;
}
export function SharedForm({ day, of, onLost, again }: Props) {
  const { form } = of;
  const state = of.missing > 0 ? count('left', of.missing) : tf('all_filled_line');
  const half = Math.ceil(form.fields.length / 2);
  const field = (f: FormField) => <Field key={f.id} f={f} day={day} of={of} saved={of.answers.find((a) => a.field_id === f.id) ?? null} onLost={onLost} again={again} />;
  return (
    <>
      <div className="kh-row">
        <b className={of.missing > 0 ? 'kh-wrn' : 'kh-grn'}>
          {tf(form.when)}: {state}
        </b>
        {form.when === 'closing' && <span className="kh-sub">{tf('until_next')}</span>}
      </div>
      {!of.can_fill && (
        <div className="kh-note" role="status">
          <b>{tf('too_late')}</b>
        </div>
      )}
      <div className="tf-cols">
        <section className="kh-card tf-form">{form.fields.slice(0, half).map(field)}</section>
        {form.fields.length > 1 && <section className="kh-card tf-form">{form.fields.slice(half).map(field)}</section>}
      </div>
    </>
  );
}

function Field({ f, day, of, saved, onLost, again }: { f: FormField; day: Props['day']; of: SharedFormWire; saved: FormAnswerWire | null; onLost: Props['onLost']; again: Props['again'] }) {
  const can = of.can_fill;
  const { form_id } = of.form;
  const api = useFormsApi();
  const { clock } = useShell();
  const canSend = useCanSend(true);
  const name = useId();
  /** what is being typed; null = the answer of the hub is shown */
  const [x, setX] = useState<Typed | null>(null);
  const [error, setError] = useState<FieldError | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  /** Save or "Take back" was pressed: what the answer brings must not get the second tap (P9-21); a tick or an option stays where it is */
  const pressed = useRef(false);
  const lost = useRef<{ value: FormValue | null; note?: string | undefined; before: string } | null>(null);
  const saidAt = useInView(said);
  /** t-69: what the hub had before a tap that is not there; it stands until the next tap or until that changes */
  const [notSaved, setNotSaved] = useState<string | null>(null);
  const has = saved?.value ?? null;
  const stands = JSON.stringify(saved);
  // saved by the tap: a tick and "one option"
  const tap = f.type === 'tick' || (f.type === 'choice' && !f.many);
  const at: At = (ms) => when(ms, clock.utcOffsetMs, day.business_date);

  // C-24: what the hub has is shown as soon as it answers again
  useEffect(() => {
    const was = lost.current;
    if (was === null) return;
    lost.current = null;
    setSaid(null);
    const there = was.value === null ? has === null : has !== null && sameAnswer({ value: was.value, note: was.note }, { value: has, note: saved?.note ?? undefined });
    const same = was.before === stands;
    if (there || (tap && !same)) setX(null);
    else if (same && (was.value === null || tap)) setNotSaved(stands);
  }, [of]);

  const refusal = (e: HubError, back: boolean): string =>
    codeOf(e) === 'BUSINESS_DAY_NOT_OPEN' ? tf('too_late') : codeOf(e) === 'CONFIG_STALE' && back ? tf('meanwhile_look') : codeOf(e) === 'VALIDATION_FAILED' && issueOf(e) === 'needed' ? tf('err.note') : otherText(e);
  async function send(value: FormValue | null, note?: string): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    setSaid(null);
    setNotSaved(null);
    const seen = saved === null ? undefined : Math.max(saved.at, saved.changed?.at ?? 0);
    const r = await api.answer({ business_day_id: day.business_day_id, form_id, field_id: f.id, value, ...(note === undefined ? {} : { note }), ...(value === null && seen !== undefined ? { seen_at: seen } : {}) });
    if (!r.ok && codeOf(r.error) === 'network') {
      lost.current = { value, note, before: stands };
      // a tick and a "Take back" typed nothing; one option stays marked, with Save
      setSaid(tf(value === null || f.type === 'tick' ? 'no_answer_tap' : 'no_answer'));
      if (value?.type === 'choice' && tap) setX(typedOf(value, note ?? null));
      onLost(true);
    } else if (!r.ok) setSaid(refusal(r.error, value === null));
    else if (pressed.current) holdButtons();
    pressed.current = false;
    await again();
    // only now: between the answer and the read the field must not look empty
    if (r.ok) setX(null);
    running.current = false;
    setBusy(false);
  }
  const save = (typed: Typed) => {
    const e = readEntry(f, typed);
    if (e.k === 'ok') return void send(e.answer.value, e.answer.note);
    setX(typed);
    setError(e.k === 'bad' ? e.error : 'missing');
  };
  const type = (next: Typed) => {
    setX(next);
    setError(null);
    setNotSaved(null);
  };

  const off = !can || busy || !canSend;
  const base = typedOf(has, saved?.note ?? null);
  const look = has !== null && needsNote(f, has);
  const line = saved === null ? null : changedText({ changed: saved.changed, gone: has === null }, at);
  const byline = saved !== null && has !== null && <span className="kh-sub">{who(saved, at)}</span>;
  const under = line !== null && <span className="kh-sub">{line}</span>;
  const takeBack = can && (
    <button type="button" className="btn" disabled={off} onClick={() => ((pressed.current = true), void send(null))}>
      {tf('take_back')}
    </button>
  );
  const cancel = has !== null && (
    <button type="button" className="btn" disabled={busy} onClick={() => (setX(null), setError(null), setNotSaved(null))}>
      {t('common.cancel')}
    </button>
  );
  const saveRow = (typed: Typed) => (
    <div className="kh-btns is-fill">
      {cancel}
      <button type="button" className="btn btn--primary" disabled={off || !isTyped(typed)} aria-busy={busy || undefined} onClick={() => ((pressed.current = true), save(typed))}>
        {busy ? t('inventory.saving') : tf('save')}
      </button>
    </div>
  );
  const shownNote = saved?.note != null && (
    <span className="tf-noted">
      {tf('note')}: <b dir="auto">{saved.note}</b>
    </span>
  );
  const noteOf = (typed: Typed) => <NotePart f={f} x={typed} off={off} error={error} onChange={type} />;

  let body: ReactNode;
  if (tap) {
    const cur = x ?? base;
    const editing = x !== null;
    // an option that is chosen and not saved waits: for its note, or because its tap had no answer; a note alone waits for its tick
    // C-24: another option than the hub's never stands over the name and time of the hub's answer
    const other = has?.type === 'choice' && cur.ids[0] !== has.ids[0];
    const waits = editing && (has !== null || cur.ids.length > 0);
    const pick = (id: string) => {
      if (has?.type === 'choice' && has.ids[0] === id) return void (editing && type({ ...cur, ids: [id] }));
      const next = { ...cur, ids: [id] };
      if (asksNote(f, next)) type({ ...next, open: true });
      else save(next);
    };
    body = (
      <>
        {f.type === 'tick' ? (
          <div className="tf-tickrow">
            <TickBox f={f} on={has !== null} off={off} labelled={name} onTap={() => has === null && save({ ...cur, tick: true })} sub={has === null ? f.required && <span className="kh-sub">{tf('required')}</span> : byline} />
            {has !== null && takeBack}
          </div>
        ) : (
          <>
            <FieldHead f={f} name={name} />
            <Ops f={f as Extract<FormField, { type: 'choice' }>} ids={cur.ids} off={off} labelledBy={name} onPick={pick} />
            {has !== null && other && saved !== null && <span className="kh-sub">{`${valueText(f, has, day.business_date)}${DOT}${who(saved, at)}`}</span>}
            {has !== null && !other && (
              <div className="tf-by">
                {byline}
                {takeBack}
              </div>
            )}
          </>
        )}
        {under}
        {!editing && saved?.note != null && has !== null ? (
          <div className="tf-by">
            {shownNote}
            {can && (
              <button type="button" className="btn" disabled={off} onClick={() => type(base)}>
                {tf('change')}
              </button>
            )}
          </div>
        ) : (
          can && noteOf(cur)
        )}
        {waits && saveRow(cur)}
      </>
    );
  } else if (has !== null && x === null) {
    body = (
      <>
        <FieldHead f={f} name={name} />
        <b className={`tf-ans${look ? ' kh-wrn' : ''}`}>{valueText(f, has, day.business_date)}</b>
        {shownNote}
        <div className="tf-by">
          {byline}
          {can && (
            <span className="tf-by__b">
              <button type="button" className="btn" disabled={off} onClick={() => type(base)}>
                {tf('change')}
              </button>
              {takeBack}
            </span>
          )}
        </div>
        {under}
      </>
    );
  } else if (!can) {
    body = (
      <>
        <FieldHead f={f} name={name} />
        <span className="kh-sub">{tf('empty_field')}</span>
        {under}
      </>
    );
  } else {
    const cur = x ?? NOTHING;
    const beside = has === null && (f.type === 'date' || f.type === 'time');
    body = (
      <>
        {/* picture 84: Save stands beside a date or a time, under everything else */}
        <FieldInput f={f} x={cur} off={busy} error={error} onChange={type} beside={beside && saveRow(cur)} />
        {under}
        {noteOf(cur)}
        {!beside && saveRow(cur)}
      </>
    );
  }
  return (
    <div className="tf-fld" data-field={f.id}>
      {body}
      {said !== null && (
        <div className="kh-note" role="alert" ref={saidAt}>
          <b>{said}</b>
        </div>
      )}
      {said === null && notSaved === stands && (
        <div className="kh-note" role="alert">
          <b>{tf('not_saved')}</b>
        </div>
      )}
    </div>
  );
}
