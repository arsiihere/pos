// 17 v0.4 §5 Reads: the newest day's forms and, for one any-time form, its submissions. At most 3 statements each.
import { countForm, type Form } from '@pos/domain';
import type { AnyFormWire, FormAnswerWire, FormsData, FormSubmissionWire, SharedFormWire } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../queries/registry.js';
import { answerKey, latestOf, newestDay, readDayForms, requireForms, valueOf, type DayForms, type SubmissionState, type Who } from './day.js';
import { settingsForms } from './settings.js';

type Named = (w: Who) => { name: string | null; at: number };
/** 1 statement */
function names(db: Database.Database): Named {
  const of = new Map(db.prepare('SELECT staff_id, display_name FROM staff_names').raw().all() as Array<[string, string]>);
  return (w) => ({ name: w.staff_id === null ? null : (of.get(w.staff_id) ?? null), at: w.at });
}

function shared(day: DayForms, form: Form, open: boolean, name: Named): SharedFormWire {
  const answers = form.fields.flatMap((f): FormAnswerWire[] => {
    const a = day.answers.get(answerKey(form.form_id, f.id));
    return a === undefined ? [] : [{ field_id: f.id, value: a.value, note: a.note ?? null, ...name(a), changed: a.changed === null ? null : name(a.changed) }];
  });
  return { kind: 'shared', form, can_fill: form.when === 'closing' || open, ...countForm(form, valueOf(day, form)), answers };
}

function anyTime(day: DayForms, form: Form, can_fill: boolean, name: Named): AnyFormWire {
  const sent = [...day.submissions.values()].filter((s) => s.form_id === form.form_id && latestOf(s) !== null);
  const last = sent.reduce<SubmissionState | null>((m, s) => (m === null || s.at >= m.at ? s : m), null);
  return { kind: 'any', form, can_fill, sent: sent.length, last: last === null ? null : name(last) };
}

export function formsOfDay(ctx: QueryCtx): FormsData | null {
  requireForms(ctx.directory, ctx.session?.staff_id ?? null);
  const newest = newestDay(ctx.db); // 1
  if (newest === null) return null;
  const day = readDayForms(ctx.db, newest.business_day_id); // 2
  const name = names(ctx.db); // 3
  const now = settingsForms(ctx.branchConfig?.forms);
  const any = now.forms.filter((f) => f.when === 'any');
  // deleted, or not readable any more: what was sent today stays and can be put right (C-9); in the words it had last
  const gone = [...new Set([...day.submissions.values()].map((s) => s.form_id))]
    .filter((id) => !any.some((f) => f.form_id === id))
    .flatMap((id) => day.forms.filter((f) => f.form_id === id).slice(-1));
  // a form whose "when" cannot be read stands in the day's copy already, unless that day had none
  const left = now.broken.filter((b) => b.when === 'any' || (b.when === null && day.left_out === 0)).length;
  return {
    business_day_id: newest.business_day_id,
    business_date: newest.business_date,
    session_no: newest.session_no,
    state: newest.open ? 'open' : 'closed',
    left_out: day.left_out + left,
    forms: [
      ...day.forms.filter((f) => f.when !== 'any').map((f) => shared(day, f, newest.open, name)),
      ...any.map((f) => anyTime(day, f, true, name)),
      ...gone.map((f) => anyTime(day, f, false, name)),
    ],
  };
}

function submissionsOf(ctx: QueryCtx, form_id: string): { business_day_id: string; submissions: FormSubmissionWire[] } | null {
  requireForms(ctx.directory, ctx.session?.staff_id ?? null);
  const newest = newestDay(ctx.db);
  if (newest === null) return null;
  const day = readDayForms(ctx.db, newest.business_day_id);
  const name = names(ctx.db);
  const submissions = [...day.submissions.values()]
    .filter((s) => s.form_id === form_id)
    .reverse()
    .map((s): FormSubmissionWire => ({
      submission_id: s.submission_id,
      form: day.forms.find((f) => f.form_id === s.form_id && f.rev === s.rev)!,
      versions: s.versions.length,
      ...name(s),
      changed: s.changed === null ? null : name(s.changed),
      answers: latestOf(s),
    }));
  return { business_day_id: newest.business_day_id, submissions };
}

export function registerFormQueries(app: FastifyInstance): void {
  const device = { sessionKind: 'device', session: 'required' } as const;
  const queries = queryRegistry(app);
  queries.register(defineQuery({ resource: 'forms', ...device, querySchema: z.object({}).strict(), handle: (ctx) => ({ data: formsOfDay(ctx) }) }));
  queries.register(defineQuery({ resource: 'form-submissions', ...device, querySchema: z.object({ form_id: z.string().min(1).max(64) }).strict(), handle: (ctx, q) => ({ data: submissionsOf(ctx, q.form_id) }) }));
}
