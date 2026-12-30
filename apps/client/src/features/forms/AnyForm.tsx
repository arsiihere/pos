import { needsNote, sameAnswers, type Form, type FormAnswer } from '@pos/domain';
import type { AnyFormWire, FormSubmissionWire } from '@pos/events';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HubError } from '../../api/hub-admin';
import { newUlid } from '../../app/ulid';
import { t } from '../../i18n';
import { useCanSend } from '../inventory/parts';
import { holdButtons } from '../purchase/useMoved';
import { useShell } from '../staff/shell/hooks';
import { useSupplierRead } from '../suppliers/api';
import { codeOf, detail, EVERY_MS, issueOf, LOST_MS, otherText, useFormsApi } from './api';
import { FieldInput, NotePart, useInView } from './FormFields';
import { anyTyped, asksNote, draftKey, fitting, loadDraft, NOTHING, readEntry, saveDraft, typedAnswers, type Draft, type FieldError, type TypedMap } from './model';
import { changedText, count, day as dayText, DOT, named, tf, valueText, when, who, type At } from './words';

// 17 v0.4 C-17 – C-21, C-24, C-24a (pictures 85 – 87): an any-time form: filled and sent as a whole, as often as needed.

type Day = { business_day_id: string; business_date: string };
type Said = { tone: 'ok' | 'warn' | 'danger'; text: string; /** what the hub has now */ of?: FormSubmissionWire | undefined };
type Errors = Record<string, FieldError>;

/** the answers to send, or what is wrong with them */
function readAll(form: Form, typed: TypedMap): { answers: FormAnswer[]; errors: Errors } {
  const answers: FormAnswer[] = [];
  const errors: Errors = {};
  for (const f of form.fields) {
    const e = readEntry(f, typed[f.id] ?? NOTHING);
    if (e.k === 'ok') answers.push(e.answer);
    if (e.k === 'bad') errors[f.id] = e.error;
  }
  return { answers, errors };
}

export function AnyForm({ day, of, againForms }: { day: Day; of: AnyFormWire; againForms: () => Promise<void> }) {
  const shell = useShell();
  const api = useFormsApi();
  const { form } = of;
  const key = draftKey(shell.meta.branchId, form.form_id, shell.me?.staff_id ?? '');
  const fresh = useCallback((): Draft => ({ submission_id: newUlid(), ...day, rev: form.rev, seen: 0, typed: {} }), [day.business_day_id, day.business_date, form.rev]);
  const [draft, setDraft] = useState<Draft>(() => loadDraft(key) ?? fresh());
  const [right, setRight] = useState<{ sub: FormSubmissionWire; /** the day it was sent on */ day: string; seen: number; typed: TypedMap } | null>(null);
  /** t-41: the next day has started since "Put right" was pressed */
  const passed = right !== null && right.day !== day.business_day_id;
  const [errors, setErrors] = useState<Errors>({});
  const [said, setSaid] = useState<Said | null>(null);
  /** under the submission it is about */
  const [saidAt, setSaidAt] = useState<{ id: string; text: string; /** t-69 stands only on this version */ versions?: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  /** the presses whose answer never came: by submission, what was sent */
  const topAt = useInView(passed ? 'passed' : said);
  const sentAt = useInView(saidAt?.id ?? null);
  const lost = useRef(new Map<string, FormAnswer[] | null>());
  const [waiting, setWaiting] = useState(false);
  const handled = useRef<unknown>(null);
  const box = useRef<HTMLElement>(null);
  const canSend = useCanSend(true);
  const [read, again] = useSupplierRead(() => api.submissions(form.form_id), `sent:${form.form_id}`, false, waiting ? LOST_MS : EVERY_MS);
  const subs = read.k === 'ready' && read.data !== null && read.data.business_day_id === day.business_day_id ? read.data.submissions : null;
  const at: At = (ms) => when(ms, shell.clock.utcOffsetMs, day.business_date);

  const keep = useCallback(
    (next: Draft) => {
      setDraft(next);
      saveDraft(key, anyTyped(next.typed) || next.seen > 0 ? next : null);
    },
    [key],
  );
  const done = useCallback(() => (keep(fresh()), setErrors({})), [keep, fresh]);

  // C-9: the owner changed the form meanwhile: what still fits is kept, and it is said
  useEffect(() => {
    if (draft.rev === form.rev || draft.seen > 0) return;
    const typed = fitting(form, draft.typed);
    if (anyTyped(draft.typed)) setSaid({ tone: 'warn', text: tf('form_changed') });
    keep({ ...draft, rev: form.rev, typed });
  }, [form.rev]);

  // C-19, C-24: what the hub has of a press that had no answer
  useEffect(() => {
    // each read once, and never during a press: one that came meanwhile is looked at when the press is over
    if (subs === null || running.current || handled.current === read) return;
    handled.current = read;
    if (waiting) setWaiting(false);
    const mine = subs.find((s) => s.submission_id === draft.submission_id);
    const sent = lost.current.get(draft.submission_id);
    if (mine !== undefined && mine.versions > draft.seen) {
      if (sameAnswers(mine.answers, readAll(mine.form, draft.typed).answers)) {
        done();
        setSaid({ tone: 'ok', text: tf('sent') });
      } else {
        keep({ ...draft, seen: mine.versions, rev: mine.form.rev });
        setSaid(mine.versions > 1 ? { tone: 'warn', text: tf('meanwhile'), of: mine } : null);
      }
    } else if (sent !== undefined) setSaid(null);
    lost.current.delete(draft.submission_id);
    if (right !== null) {
      const now = subs.find((s) => s.submission_id === right.sub.submission_id);
      const was = lost.current.get(right.sub.submission_id);
      if (was !== undefined && now !== undefined && now.versions > right.seen && sameAnswers(now.answers, was)) {
        setRight(null);
        setSaid({ tone: 'ok', text: tf('sent') });
      } else if (was !== undefined && now !== undefined && now.versions > right.seen) meanwhile(now);
    }
    // a "Take back" that had no answer: the hub still has what stood there, or it shows what it has
    const gone = saidAt !== null && lost.current.get(saidAt.id) === null ? subs.find((s) => s.submission_id === saidAt.id) : undefined;
    if (saidAt !== null && lost.current.has(saidAt.id)) setSaidAt(gone !== undefined && gone.versions === saidAt.versions ? { ...saidAt, text: tf('not_saved') } : null);
    lost.current.clear();
  }, [read, busy]);

  /** somebody changed it: what the hub has is shown, what was typed stays, the next Send replaces it knowingly */
  const meanwhile = (now: FormSubmissionWire) => {
    setRight((r) => (r === null ? r : { ...r, sub: now, seen: now.versions }));
    setSaid({ tone: 'warn', text: tf('meanwhile'), of: now });
  };

  const showErrors = (form_: Form, found: Errors) => {
    setErrors(found);
    const first = form_.fields.find((f) => found[f.id] !== undefined);
    if (first !== undefined) requestAnimationFrame(() => box.current?.querySelector(`[data-field="${first.id}"]`)?.scrollIntoView?.({ block: 'center' }));
  };

  async function press(id: string, run: () => Promise<void>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(id);
    setSaid(null);
    setSaidAt(null);
    await run();
    running.current = false;
    setBusy(null);
  }
  const noAnswer = (id: string, answers: FormAnswer[] | null) => {
    lost.current.set(id, answers);
    setWaiting(true);
    return tf(answers === null ? 'no_answer_tap' : 'no_answer');
  };
  const refusal = (e: HubError): string => {
    const issue = issueOf(e);
    if (codeOf(e) === 'VALIDATION_FAILED' && issue === 'day_full') return tf('day_full');
    if (codeOf(e) === 'VALIDATION_FAILED' && issue === 'too_many_versions') return tf('too_often');
    return otherText(e);
  };
  /** the hub's own newest version, asked now */
  const newest = async (id: string): Promise<FormSubmissionWire | undefined> => {
    const r = await api.submissions(form.form_id);
    return r.ok ? r.data?.submissions.find((s) => s.submission_id === id) : undefined;
  };

  const formOf = draft.seen > 0 ? (subs?.find((s) => s.submission_id === draft.submission_id)?.form ?? form) : form;
  const old = draft.business_day_id !== day.business_day_id;

  async function sendNew(): Promise<void> {
    const { answers, errors: found } = readAll(formOf, draft.typed);
    if (Object.keys(found).length > 0) return showErrors(formOf, found);
    setErrors({});
    await press('new', async () => {
      let d = draft;
      const one = () => api.submit({ business_day_id: d.business_day_id, submission_id: d.submission_id, form_id: form.form_id, rev: d.rev, seen: d.seen, answers });
      let r = await one();
      if (old && !r.ok && codeOf(r.error) === 'BUSINESS_DAY_NOT_OPEN' && detail(r.error, 'submission_known') === false) {
        // C-24a: the old day does not have it, so it may take this day and a new id
        d = { ...fresh(), typed: draft.typed };
        keep(d);
        r = await one();
      }
      if (r.ok) {
        holdButtons(); // P9-21
        done();
        setSaid({ tone: 'ok', text: tf('sent') });
      } else if (codeOf(r.error) === 'network') setSaid({ tone: 'warn', text: noAnswer(d.submission_id, answers) });
      else if (codeOf(r.error) === 'BUSINESS_DAY_NOT_OPEN') setSaid({ tone: 'warn', text: tf(detail(r.error, 'submission_known') === true ? 'too_late' : 'new_day') });
      else if (codeOf(r.error) === 'CONFIG_STALE' && detail(r.error, 'entity') === 'submission') {
        const now = await newest(d.submission_id);
        if (now !== undefined) keep({ ...d, seen: now.versions, rev: now.form.rev });
        setSaid({ tone: 'warn', text: tf('meanwhile'), of: now });
      } else if (codeOf(r.error) === 'CONFIG_STALE') setSaid({ tone: 'warn', text: tf(detail(r.error, 'gone') === true ? 'form_gone' : 'form_changed') });
      else setSaid({ tone: 'danger', text: refusal(r.error) });
      await Promise.all([again(), againForms()]);
    });
  }

  async function sendRight(): Promise<void> {
    if (right === null) return;
    const { sub, day: of_day, seen, typed } = right;
    const { answers, errors: found } = readAll(sub.form, typed);
    if (Object.keys(found).length > 0) return showErrors(sub.form, found);
    if (answers.length === 0) return;
    setErrors({});
    await press('right', async () => {
      const r = await api.submit({ business_day_id: of_day, submission_id: sub.submission_id, form_id: form.form_id, rev: sub.form.rev, seen, answers });
      if (r.ok) {
        holdButtons();
        setRight(null);
        setSaid({ tone: 'ok', text: tf('sent') });
      } else if (codeOf(r.error) === 'network') setSaid({ tone: 'warn', text: noAnswer(sub.submission_id, answers) });
      else if (codeOf(r.error) === 'BUSINESS_DAY_NOT_OPEN') setSaid({ tone: 'warn', text: tf('too_late') });
      else if (codeOf(r.error) === 'CONFIG_STALE') {
        const now = await newest(sub.submission_id);
        if (now !== undefined) meanwhile(now);
        else setSaid({ tone: 'warn', text: tf('meanwhile') });
      } else setSaid({ tone: 'danger', text: refusal(r.error) });
      await Promise.all([again(), againForms()]);
    });
  }

  const takeBack = (sub: FormSubmissionWire) =>
    press(sub.submission_id, async () => {
      const r = await api.submit({ business_day_id: day.business_day_id, submission_id: sub.submission_id, form_id: form.form_id, rev: sub.form.rev, seen: sub.versions, answers: null });
      if (r.ok) holdButtons();
      // its entry goes with the old day: it is said on top
      const late = !r.ok && codeOf(r.error) === 'BUSINESS_DAY_NOT_OPEN';
      if (late) setSaid({ tone: 'warn', text: tf('too_late') });
      const text = r.ok || late
        ? null
        : codeOf(r.error) === 'network'
          ? noAnswer(sub.submission_id, null)
          : codeOf(r.error) === 'CONFIG_STALE'
            ? tf('meanwhile_look')
            : refusal(r.error);
      if (text !== null) setSaidAt({ id: sub.submission_id, text, ...(!r.ok && codeOf(r.error) === 'network' ? { versions: sub.versions } : {}) });
      await Promise.all([again(), againForms()]);
    });

  const cur = right ?? { typed: draft.typed };
  const shownForm = right === null ? formOf : right.sub.form;
  const type = (id: string, x: TypedMap[string]) => {
    const typed = { ...cur.typed, [id]: x };
    if (right === null) {
      // the first letter of a new fill gives it its day (C-19)
      const start = anyTyped(draft.typed) || draft.seen > 0 ? draft : { ...draft, business_day_id: day.business_day_id, business_date: day.business_date };
      keep({ ...start, typed });
    } else setRight({ ...right, typed });
    setErrors((was) => Object.fromEntries(Object.entries(was).filter(([k]) => k !== id)));
    if (said?.tone === 'ok') setSaid(null);
  };
  const missing = Object.values(errors).filter((e) => e === 'missing').length;
  const has = anyTyped(cur.typed);
  const oldTyped = right === null && old && has;
  const canFill = of.can_fill || right !== null || draft.seen > 0;

  const answersText = (f: Form, answers: readonly FormAnswer[]) =>
    f.fields.flatMap((x) => {
      const a = answers.find((y) => y.field_id === x.id);
      if (a === undefined) return [];
      const text = x.type === 'tick' ? named(x.label) : valueText(x, a.value, day.business_date);
      return [{ id: x.id, text: a.note === undefined ? text : `${text} (${named(a.note)})`, look: needsNote(x, a.value) }];
    });
  const line = (f: Form, answers: readonly FormAnswer[]) => (
    <span className="tf-sent__a">
      {answersText(f, answers).map((a, i) => (
        <span key={a.id}>
          {i > 0 && DOT}
          <span className={a.look ? 'kh-wrn' : ''}>{a.text}</span>
        </span>
      ))}
    </span>
  );

  // P9-26: nothing new can be sent, so nothing asks for it; the box below says why
  const moot = !canFill && said !== null && [tf('form_changed'), tf('form_gone'), tf('new_day')].includes(said.text);
  return (
    <div className="tf-cols">
      <section className="kh-card tf-form" ref={box} data-fill={right === null ? 'new' : 'right'}>
        {right !== null && (
          <h2>
            {tf('put_right')}: {who(right.sub, at)}
          </h2>
        )}
        {passed && (
          <div className="kh-note" role="alert" ref={topAt}>
            <b>{tf('too_late')}</b>
          </div>
        )}
        {!passed && said !== null && !moot && (
          <div className={`kh-note${said.tone === 'ok' ? ' is-ok' : ''}`} role={said.tone === 'ok' ? 'status' : 'alert'} ref={topAt}>
            <b>{said.text}</b>
            {said.of !== undefined && (
              <>
                {said.of.answers !== null && line(said.of.form, said.of.answers)}
                {said.of.changed !== null && <span className="kh-sub">{changedText({ changed: said.of.changed, gone: said.of.answers === null }, at)}</span>}
              </>
            )}
          </div>
        )}
        {oldTyped && (
          <div className="kh-note" data-old="">
            <div className="kh-row">
              <b>{tf('old_draft', { date: dayText(draft.business_date) })}</b>
              <button type="button" className="btn" disabled={busy !== null} onClick={() => (done(), setSaid(null))}>
                {tf('clear')}
              </button>
            </div>
          </div>
        )}
        {!canFill ? (
          <div className="kh-note">
            <b>{tf('form_gone')}</b>
          </div>
        ) : (
          <>
            {shownForm.fields.map((f) => {
              const x = cur.typed[f.id] ?? NOTHING;
              const error = errors[f.id] ?? null;
              return (
                <div className="tf-fld" key={`${right?.sub.submission_id ?? ''}:${f.id}`} data-field={f.id}>
                  <FieldInput f={f} x={x} off={busy !== null} error={error} onChange={(n) => type(f.id, n)} tickSub={f.type === 'tick' && f.required && <span className="kh-sub">{tf('required')}</span>} />
                  <NotePart f={f} x={x} off={busy !== null} error={error} needed={asksNote(f, x)} onChange={(n) => type(f.id, n)} />
                </div>
              );
            })}
            <div className="tf-fld">
              {missing > 0 && (
                <b className="kh-red" role="alert">
                  {count('empty', missing)}
                </b>
              )}
              <div className="kh-btns is-fill">
                {right !== null ? (
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => (setRight(null), setErrors({}), setSaid(null))}>
                    {t('common.cancel')}
                  </button>
                ) : (
                  has &&
                  !oldTyped && (
                    <button type="button" className="btn" disabled={busy !== null} onClick={() => (done(), setSaid(null))}>
                      {tf('clear')}
                    </button>
                  )
                )}
                <button type="button" className="btn btn--primary" disabled={!has || busy !== null || !canSend || passed} aria-busy={busy === 'new' || busy === 'right' || undefined} onClick={() => void (right === null ? sendNew() : sendRight())}>
                  {busy === 'new' || busy === 'right' ? tf('sending') : tf('send')}
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      <section className="kh-card tf-form tf-sent">
        <h2>{tf('sent_list')}</h2>
        {read.k === 'error' && <p className="kh-wrn">{tf('not_checked')}</p>}
        {subs !== null && subs.length === 0 && <p className="kh-sub">{tf('sent_none')}</p>}
        {(subs ?? []).map((s) => {
          const under = changedText({ changed: s.changed, gone: s.answers === null }, at);
          return (
            <div className="tf-fld" key={s.submission_id} data-sent={s.submission_id}>
              <b>{who(s, at)}</b>
              {under !== null && <span className="kh-sub">{under}</span>}
              {s.answers !== null && line(s.form, s.answers)}
              {s.answers !== null && right?.sub.submission_id !== s.submission_id && (
                <div className="kh-btns is-fill">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy !== null || !canSend}
                    onClick={() => {
                      setRight({ sub: s, day: day.business_day_id, seen: s.versions, typed: typedAnswers(s.answers!) });
                      setErrors({});
                      setSaid(null);
                      setSaidAt(null);
                      requestAnimationFrame(() => box.current?.scrollIntoView?.({ block: 'start' }));
                    }}
                  >
                    {tf('put_right')}
                  </button>
                  <button type="button" className="btn" disabled={busy !== null || !canSend} onClick={() => void takeBack(s)}>
                    {tf('take_back')}
                  </button>
                </div>
              )}
              {saidAt?.id === s.submission_id && (saidAt.versions === undefined || saidAt.versions === s.versions) && (
                <div className="kh-note" role="alert" ref={sentAt}>
                  <b>{saidAt.text}</b>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
