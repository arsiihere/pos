// 17 v0.4 C-33, C-34, §6: the forms of one day for the owner app. 07 §7.5, third named exception: the notes and short texts
// leave the hub through `withoutPhone`, read by the one statement of this file (test T24a).
import { countForm, withoutPhone, type FormValue, type OwnerDayFormsPart } from '@pos/domain';
import { OWNER_DAY_FORMS_BYTES_MAX, OwnerDayFormsSchema, utf8Bytes } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger } from 'fastify';
import { foldForms, latestOf, valueOf, type DayForms, type FormEventRow, type Who } from '../forms/day.js';

const EVENTS = `SELECT event_type, payload, actor_id, recorded_at FROM events
 WHERE stream_type = 'audit' AND stream_id = ? AND event_type IN ('DayFormsTaken', 'FormFieldAnswered', 'FormSubmitted') ORDER BY seq`;

const who = (w: Who): Who => ({ staff_id: w.staff_id, at: w.at });
/** what may leave of a text a person wrote; `cut` = something was taken out */
function shown(text: string): { text: string | null; cut: boolean } {
  const whole = text.replace(/\s+/gu, ' ').trim();
  const rest = withoutPhone(text);
  // `withoutPhone` also drops a text without a letter or digit ("!!"): there was no number in it to cut
  if (rest === null && !/[\p{L}\p{N}]/u.test(whole)) return { text: whole, cut: false };
  return { text: rest, cut: rest !== whole };
}
function said(value: FormValue, note: string | undefined): { value?: FormValue; note?: string; cut?: true } {
  const v = value.type === 'text' ? shown(value.text) : null;
  const n = note === undefined ? null : shown(note);
  return {
    ...(v === null ? { value } : v.text === null ? {} : { value: { type: 'text' as const, text: v.text } }),
    ...(n === null || n.text === null ? {} : { note: n.text }),
    ...(v?.cut === true || n?.cut === true ? { cut: true as const } : {}),
  };
}

function partOf(day: DayForms): OwnerDayFormsPart {
  const submissions = [...day.submissions.values()];
  const counts = { missing: 0, look: 0, sent: submissions.filter((s) => latestOf(s) !== null).length };
  for (const f of day.forms) {
    if (f.when === 'any') continue;
    const c = countForm(f, valueOf(day, f));
    counts.missing += c.missing;
    counts.look += c.look;
  }
  for (const s of submissions) {
    const form = day.forms.find((f) => f.form_id === s.form_id && f.rev === s.rev);
    const answers = latestOf(s);
    if (form !== undefined && answers !== null) counts.look += countForm(form, (id) => answers.find((a) => a.field_id === id)?.value ?? null).look;
  }
  return {
    counts,
    forms: day.forms,
    ...(day.left_out === 0 ? {} : { left_out: day.left_out }),
    answers: [...day.answers.values()].map((a) => ({
      form_id: a.form_id,
      field_id: a.field_id,
      ...(a.value === null ? {} : said(a.value, a.note)),
      ...who(a),
      ...(a.changed === null ? {} : { changed: who(a.changed) }),
    })),
    sent: submissions.map((s) => ({
      submission_id: s.submission_id,
      form_id: s.form_id,
      rev: s.rev,
      ...who(s),
      ...(s.changed === null ? {} : { changed: who(s.changed) }),
      answers: latestOf(s)?.map((a) => ({ field_id: a.field_id, ...said(a.value, a.note) })) ?? null,
    })),
  };
}

/** §3 Sizes: the oldest submissions are left out, with their number, until the part fits; undefined = it still does not */
export function fitted(part: OwnerDayFormsPart, max: number = OWNER_DAY_FORMS_BYTES_MAX): OwnerDayFormsPart | undefined {
  const size = (x: unknown): number => utf8Bytes(JSON.stringify(x));
  let bytes = size(part);
  if (bytes <= max) return part;
  let more = 0;
  bytes += size({ more: part.sent.length });
  while (bytes > max && more < part.sent.length) bytes -= size(part.sent[more++]) + 1;
  return bytes > max ? undefined : { ...part, sent: part.sent.slice(more), more };
}

/** null = no copy at Start day and nothing sent; undefined = not known, and the day's money still goes. 1 statement. */
export function dayForms(db: Database.Database, business_day_id: string, log?: Pick<FastifyBaseLogger, 'warn'>): OwnerDayFormsPart | null | undefined {
  try {
    const day = foldForms(db.prepare(EVENTS).all(business_day_id) as FormEventRow[]);
    if (day.forms.length === 0 && day.left_out === 0) return null;
    const part = fitted(partOf(day));
    if (part === undefined) throw new Error('the forms of this day are too big');
    return OwnerDayFormsSchema.parse(part);
  } catch (err) {
    // names of errors and paths only: a label or a text must not reach the log
    log?.warn({ business_day_id, reason: err instanceof Error ? err.name : 'unknown' }, 'owner day: the forms could not be read');
    return undefined;
  }
}
