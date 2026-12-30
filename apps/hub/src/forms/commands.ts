// 17 v0.4 §5: AnswerFormField (one field of a shared form) and SubmitForm (a whole any-time form: sent, put right, taken
// back). Neither is queueable; the answer never carries a text.
import { checkAnswer, DomainError, FORM_SUBMISSIONS_MAX, FORM_VERSIONS_MAX, needsNote, sameAnswer, sameAnswers, type Form, type FormAnswer } from '@pos/domain';
import { AnswerFormFieldPayload, DayFormsTaken, draftOf, FormFieldAnswered, FormSubmitted, SubmitFormPayload, type EventDraft } from '@pos/events';
import { defineCommand, type CommandCtx } from '../commands/registry.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { answerKey, fieldOf, latestOf, newestDay, readDayForms, requireForms, sharedFormOf, touchedAt, type DayForms } from './day.js';
import { settingsForms } from './settings.js';

const invalid = (path: string, message: string): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
const stream = (ctx: CommandCtx, business_day_id: string) =>
  ({ stream_type: 'audit', stream_id: business_day_id, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId }) as const;
const SAME = { events: [], result: { changed: false } };

export const AnswerFormField = defineCommand({
  commandType: 'AnswerFormField',
  payloadSchema: AnswerFormFieldPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  hashOmit: ['value', 'note'],
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    requireForms(ctx.directory, ctx.actor.staffId);
    const { db } = ctx.tx;
    const newest = newestDay(db); // 1
    if (newest === null || newest.business_day_id !== p.business_day_id) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const day = readDayForms(db, p.business_day_id); // 2
    const form = sharedFormOf(day, p.form_id);
    if (form === undefined) throw invalid('form_id', 'no such form on this day');
    if (form.when === 'opening' && !newest.open) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const field = fieldOf(form, p.field_id);
    if (field === undefined) throw invalid('field_id', 'no such field');
    const was = day.answers.get(answerKey(p.form_id, p.field_id));
    if (p.value === null) {
      if (p.note !== undefined) throw invalid('note', 'nothing to note');
      if (was === undefined || was.value === null) return SAME;
      if (p.seen_at !== touchedAt(was)) throw new DomainError('CONFIG_STALE', { entity: 'answer', form_id: p.form_id, field_id: p.field_id });
    } else {
      const answer = { value: p.value, note: p.note };
      const wrong = checkAnswer(field, answer);
      if (wrong !== null) throw invalid(wrong, wrong === 'note' && p.note === undefined && needsNote(field, p.value) ? 'needed' : 'does not fit');
      if (was !== undefined && was.value !== null && sameAnswer(answer, { value: was.value, note: was.note })) return SAME;
    }
    const payload = { business_day_id: p.business_day_id, form_id: p.form_id, field_id: p.field_id, value: p.value, ...(p.note === undefined ? {} : { note: p.note }) };
    return { events: [draftOf(FormFieldAnswered, { ...stream(ctx, p.business_day_id), payload })], result: { changed: true } };
  },
});

function checkAnswers(form: Form, answers: readonly FormAnswer[]): void {
  const given = new Set<string>();
  for (const a of answers) {
    const path = `answers.${a.field_id}`;
    const field = fieldOf(form, a.field_id);
    if (field === undefined) throw invalid(path, 'no such field');
    if (given.has(a.field_id)) throw invalid(path, 'twice');
    given.add(a.field_id);
    const wrong = checkAnswer(field, a);
    if (wrong !== null) throw invalid(path, wrong);
  }
  for (const f of form.fields) if (f.required && !given.has(f.id)) throw invalid(`answers.${f.id}`, 'required');
  if (answers.length === 0) throw invalid('answers', 'at least one');
}

/** C-9: the form as it is in the settings now, for a new submission */
function formNow(form_id: string, rev: number): Form {
  const form = settingsForms(branchConfig()?.forms).forms.find((f) => f.form_id === form_id && f.when === 'any');
  if (form === undefined || form.rev !== rev) throw new DomainError('CONFIG_STALE', { entity: 'form', form_id, gone: form === undefined });
  return form;
}

export const SubmitForm = defineCommand({
  commandType: 'SubmitForm',
  payloadSchema: SubmitFormPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  hashOmit: ['answers'],
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    requireForms(ctx.directory, ctx.actor.staffId);
    const { db } = ctx.tx;
    const newest = newestDay(db); // 1
    const day: DayForms = readDayForms(db, p.business_day_id); // 2
    const was = day.submissions.get(p.submission_id);
    if (newest === null || newest.business_day_id !== p.business_day_id) {
      // C-19, C-24a: it was written before the new day, and only the answer was lost
      if (was !== undefined && was.versions.some((v) => sameAnswers(v, p.answers))) return SAME;
      throw new DomainError('BUSINESS_DAY_NOT_OPEN', { submission_known: was !== undefined });
    }
    let form: Form;
    if (was !== undefined) {
      if (was.form_id !== p.form_id) throw invalid('form_id', 'another form');
      if (was.rev !== p.rev) throw invalid('rev', 'another version of the form');
      form = day.forms.find((f) => f.form_id === p.form_id && f.rev === p.rev)!;
    } else {
      if (p.seen > 0) throw invalid('seen', 'not known');
      if (p.answers === null) return SAME;
      form = formNow(p.form_id, p.rev);
    }
    if (p.answers !== null) checkAnswers(form, p.answers);
    if (was !== undefined) {
      if (sameAnswers(latestOf(was), p.answers)) return SAME;
      if (p.seen !== was.versions.length) throw new DomainError('CONFIG_STALE', { entity: 'submission', submission_id: p.submission_id });
      if (was.versions.length >= FORM_VERSIONS_MAX) throw invalid('submission_id', 'too_many_versions');
    } else if (day.submissions.size >= FORM_SUBMISSIONS_MAX) throw invalid('submission_id', 'day_full');

    const of = stream(ctx, p.business_day_id);
    const { business_day_id, submission_id, form_id, rev, answers } = p;
    const events: EventDraft[] = [];
    if (!day.forms.some((f) => f.form_id === form_id && f.rev === rev)) events.push(draftOf(DayFormsTaken, { ...of, payload: { business_day_id, forms: [form] } }));
    const kept = answers === null ? null : answers.map((a) => ({ field_id: a.field_id, value: a.value, ...(a.note === undefined ? {} : { note: a.note }) }));
    events.push(draftOf(FormSubmitted, { ...of, payload: { business_day_id, submission_id, form_id, rev, answers: kept } }));
    return { events, result: { changed: true } };
  },
});
