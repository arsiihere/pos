// 17 v0.4 §4, §5: the forms of one business day, folded from the day's `audit` stream. No projection: a day is one indexed
// read. Pure but for the two statements.
import { DomainError, INVENTORY_PERMISSIONS, MANAGER_PERMISSIONS, sameValue, type Form, type FormAnswer, type FormField, type FormValue } from '@pos/domain';
import type { DayFormsTakenPayload, FormFieldAnsweredPayload, FormSubmittedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { SessionDirectory } from '../auth/staff-directory.js';

export interface Who {
  staff_id: string | null;
  at: number;
}
export interface AnswerState extends Who {
  form_id: string;
  field_id: string;
  /** null = taken back, by whom and when in `changed` */
  value: FormValue | null;
  note: string | undefined;
  changed: Who | null;
}
export interface SubmissionState extends Who {
  submission_id: string;
  form_id: string;
  rev: number;
  changed: Who | null;
  /** every version as it was sent, the latest last; null = taken back */
  versions: Array<FormAnswer[] | null>;
}
export interface DayForms {
  forms: Form[];
  /** C-10: 0 = none; `taken` = Start day wrote a copy */
  left_out: number;
  answers: Map<string, AnswerState>;
  submissions: Map<string, SubmissionState>;
}

export const FORM_EVENTS = `('DayFormsTaken', 'FormFieldAnswered', 'FormSubmitted')`;
export interface FormEventRow {
  event_type: string;
  payload: string;
  actor_id: string | null;
  recorded_at: number;
}
export const answerKey = (form_id: string, field_id: string): string => `${form_id}/${field_id}`;
/** when an answer was last touched: what `seen_at` names (C-16) */
export const touchedAt = (a: AnswerState): number => a.changed?.at ?? a.at;
export const latestOf = (s: SubmissionState): FormAnswer[] | null => s.versions[s.versions.length - 1]!;

export function foldForms(rows: readonly FormEventRow[]): DayForms {
  const day: DayForms = { forms: [], left_out: 0, answers: new Map(), submissions: new Map() };
  for (const row of rows) {
    const who: Who = { staff_id: row.actor_id, at: row.recorded_at };
    if (row.event_type === 'DayFormsTaken') {
      const p = JSON.parse(row.payload) as DayFormsTakenPayload;
      day.forms.push(...p.forms);
      day.left_out += p.left_out ?? 0;
    } else if (row.event_type === 'FormFieldAnswered') {
      const p = JSON.parse(row.payload) as FormFieldAnsweredPayload;
      const key = answerKey(p.form_id, p.field_id);
      const was = day.answers.get(key);
      const of = { form_id: p.form_id, field_id: p.field_id, value: p.value, note: p.note };
      if (p.value === null) day.answers.set(key, { ...of, staff_id: was?.staff_id ?? who.staff_id, at: was?.at ?? who.at, changed: who });
      // C-22: only the note changed: the name and time of the answer stay
      else if (was !== undefined && was.value !== null && sameValue(was.value, p.value)) day.answers.set(key, { ...of, staff_id: was.staff_id, at: was.at, changed: who });
      else day.answers.set(key, { ...of, ...who, changed: null });
    } else if (row.event_type === 'FormSubmitted') {
      const p = JSON.parse(row.payload) as FormSubmittedPayload;
      const was = day.submissions.get(p.submission_id);
      if (was === undefined) day.submissions.set(p.submission_id, { submission_id: p.submission_id, form_id: p.form_id, rev: p.rev, ...who, changed: null, versions: [p.answers] });
      else {
        was.versions.push(p.answers);
        was.changed = who;
      }
    }
  }
  return day;
}

/** 1 statement, on the index of the stream. */
export const readDayForms = (db: Database.Database, business_day_id: string): DayForms =>
  foldForms(db.prepare(`SELECT event_type, payload, actor_id, recorded_at FROM events WHERE stream_type = 'audit' AND stream_id = ? AND event_type IN ${FORM_EVENTS} ORDER BY seq`).all(business_day_id) as FormEventRow[]);

export const sharedFormOf = (day: DayForms, form_id: string): Form | undefined => day.forms.find((f) => f.form_id === form_id && f.when !== 'any');
export const fieldOf = (form: Form, field_id: string): FormField | undefined => form.fields.find((f) => f.id === field_id);
export const valueOf = (day: DayForms, form: Form) => (field_id: string): FormValue | null => day.answers.get(answerKey(form.form_id, field_id))?.value ?? null;

export interface NewestDay {
  business_day_id: string;
  business_date: string;
  session_no: number;
  open: boolean;
}
/** The newest day session, open or closed; null = the branch never started one. 1 statement. */
export function newestDay(db: Database.Database): NewestDay | null {
  const row = db
    .prepare(
      `WITH d AS (SELECT event_id, stream_id, seq, json_extract(payload, '$.business_date') AS business_date FROM events
          WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1)
       SELECT d.event_id AS business_day_id, d.business_date,
              (SELECT COUNT(*) FROM events o WHERE o.stream_type = 'hub' AND o.stream_id = d.stream_id AND o.event_type = 'BusinessDayOpened'
                 AND json_extract(o.payload, '$.business_date') = d.business_date) AS session_no,
              NOT EXISTS (SELECT 1 FROM events c WHERE c.stream_type = 'hub' AND c.stream_id = d.stream_id AND c.seq > d.seq AND c.event_type = 'BusinessDayClosed') AS open
         FROM d`,
    )
    .get() as (Omit<NewestDay, 'open'> & { open: number }) | undefined;
  return row === undefined ? null : { ...row, open: row.open === 1 };
}

const FORM_RIGHTS = [...MANAGER_PERMISSIONS, ...INVENTORY_PERMISSIONS];
/** C-28: whoever sees Manager tools, or holds any right the Inventory screen gives on this device. 0 statements. */
export function requireForms(directory: SessionDirectory, staff_id: string | null): void {
  if (staff_id !== null && FORM_RIGHTS.some((p) => directory.resolve(staff_id, p).grant === 'allowed')) return;
  const permission = FORM_RIGHTS[0]!;
  throw new DomainError('PERMISSION_DENIED', { permission, grant: staff_id === null ? 'not_granted' : directory.resolve(staff_id, permission).grant });
}
