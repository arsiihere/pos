// 17 v0.4 §3: the rules of a form's fields and answers, one place for the cloud, the hub, the staff page and the owner app.
// Pure. Numbers are whole hundredths. Lengths are code points after trimming.

export const FORMS_MAX = 20;
export const FORM_FIELDS_MAX = 30;
export const FORM_OPTIONS_MIN = 2;
export const FORM_OPTIONS_MAX = 12;
export const FORM_NAME_MAX = 40;
export const FORM_LABEL_MAX = 80;
export const FORM_OPTION_MAX = 40;
export const FORM_UNIT_MAX = 12;
export const FORM_TEXT_MAX = 100;
export const FORM_NOTE_MAX = 200;
/** C-4: ±9,999,999.99 */
export const FORM_NUMBER_MAX = 999_999_999;
/** C-21 */
export const FORM_SUBMISSIONS_MAX = 200;
export const FORM_VERSIONS_MAX = 20;
/** C-5: ids of fields and options */
export const FORM_PART_ID = /^[0-9a-z]{8}$/;

export const FORM_WHENS = ['opening', 'closing', 'any'] as const;
export type FormWhen = (typeof FORM_WHENS)[number];

export interface FormOption {
  id: string;
  label: string;
  needs_note?: true | undefined;
}
export type FormField =
  | { type: 'tick'; id: string; label: string; required: boolean }
  | { type: 'number'; id: string; label: string; required: boolean; unit?: string | undefined; min?: number | undefined; max?: number | undefined }
  | { type: 'text'; id: string; label: string; required: boolean }
  | { type: 'choice'; id: string; label: string; required: boolean; many: boolean; options: FormOption[] }
  | { type: 'date'; id: string; label: string; required: boolean }
  | { type: 'time'; id: string; label: string; required: boolean };
export interface Form {
  form_id: string;
  rev: number;
  name: string;
  when: FormWhen;
  fields: FormField[];
}
export type FormValue =
  | { type: 'tick' }
  | { type: 'number'; n: number }
  | { type: 'text'; text: string }
  | { type: 'choice'; ids: string[] }
  | { type: 'date'; date: string }
  | { type: 'time'; time: string };
export interface FormAnswer {
  field_id: string;
  value: FormValue;
  note?: string | undefined;
}

/** the length a person sees: an emoji or an Urdu letter is one */
export const formLength = (s: string): number => [...s.trim()].length;
/** a control character, or half of an emoji: neither can be stored as JSON in the cloud */
const CONTROL = /[\p{Cc}\p{Cs}]/u;
export const formLine = (s: string, max: number): boolean => formLength(s) >= 1 && formLength(s) <= max && !CONTROL.test(s.trim());

export function isFormDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export const isFormTime = (s: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

function valueFits(field: FormField, value: FormValue): boolean {
  if (field.type !== value.type) return false;
  switch (value.type) {
    case 'tick':
      return true;
    case 'number':
      return Number.isInteger(value.n) && Math.abs(value.n) <= FORM_NUMBER_MAX;
    case 'text':
      return formLine(value.text, FORM_TEXT_MAX);
    case 'date':
      return isFormDate(value.date);
    case 'time':
      return isFormTime(value.time);
    case 'choice': {
      const { many, options } = field as Extract<FormField, { type: 'choice' }>;
      const known = new Set(options.map((o) => o.id));
      const { ids } = value;
      return ids.length >= 1 && (many || ids.length === 1) && new Set(ids).size === ids.length && ids.every((id) => known.has(id));
    }
  }
}

/** C-22 "to look at": outside a limit (exactly on it is inside), or a marked option among the chosen ones */
export function needsNote(field: FormField, value: FormValue): boolean {
  if (field.type === 'number' && value.type === 'number') return (field.min !== undefined && value.n < field.min) || (field.max !== undefined && value.n > field.max);
  if (field.type === 'choice' && value.type === 'choice') return field.options.some((o) => o.needs_note === true && value.ids.includes(o.id));
  return false;
}

/** null = fine; else what is wrong with it. A short text takes no note (C-22). */
export function checkAnswer(field: FormField, answer: { value: FormValue; note?: string | undefined }): 'value' | 'note' | null {
  if (!valueFits(field, answer.value)) return 'value';
  if (answer.note === undefined) return needsNote(field, answer.value) ? 'note' : null;
  if (field.type === 'text') return 'note';
  const n = formLength(answer.note);
  return n >= 1 && n <= FORM_NOTE_MAX ? null : 'note';
}

export function sameValue(a: FormValue, b: FormValue): boolean {
  if (a.type === 'choice' && b.type === 'choice') return a.ids.length === b.ids.length && a.ids.every((id) => b.ids.includes(id));
  if (a.type === 'tick') return b.type === 'tick';
  if (a.type === 'number') return b.type === 'number' && a.n === b.n;
  if (a.type === 'text') return b.type === 'text' && a.text === b.text;
  if (a.type === 'date') return b.type === 'date' && a.date === b.date;
  return a.type === 'time' && b.type === 'time' && a.time === b.time;
}
/** C-15: value and note; several options are a set */
export const sameAnswer = (a: { value: FormValue; note?: string | undefined }, b: { value: FormValue; note?: string | undefined }): boolean =>
  sameValue(a.value, b.value) && (a.note ?? null) === (b.note ?? null);

/** a whole submission: the same answers in any order */
export function sameAnswers(a: readonly FormAnswer[] | null, b: readonly FormAnswer[] | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.length !== b.length) return false;
  const of = new Map(b.map((x) => [x.field_id, x]));
  return a.every((x) => {
    const y = of.get(x.field_id);
    return y !== undefined && sameAnswer(x, y);
  });
}

/** C-14, C-26: required fields without an answer, and answers to look at */
export function countForm(form: Form, answerOf: (field_id: string) => FormValue | null): { missing: number; look: number } {
  let missing = 0;
  let look = 0;
  for (const f of form.fields) {
    const v = answerOf(f.id);
    if (v === null) missing += f.required ? 1 : 0;
    else look += needsNote(f, v) ? 1 : 0;
  }
  return { missing, look };
}

const digit = (c: string): string => {
  const p = c.codePointAt(0)!;
  if (p >= 0x06f0 && p <= 0x06f9) return String(p - 0x06f0);
  if (p >= 0x0660 && p <= 0x0669) return String(p - 0x0660);
  return c;
};
/** C-23: Western and Urdu/Arabic digits, "." or "٫", at most 2 decimals, "-" or "−". A comma is refused, never guessed. */
export function readFormNumber(typed: string): number | 'not_a_number' | 'too_big' {
  const s = [...typed.trim()].map(digit).join('').replace('٫', '.').replace('−', '-');
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (m === null) return 'not_a_number';
  const whole = m[2]!.replace(/^0+(?=\d)/, '');
  if (whole.length > 7) return 'too_big';
  const n = Number(whole) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' && n !== 0 ? -n : n;
}
/** hundredths as a person writes them: 450 → "4.5", −1800 → "−18" */
export function formNumberText(n: number): string {
  const a = Math.abs(n);
  const part = String(a % 100).padStart(2, '0').replace(/0+$/, '');
  return `${n < 0 ? '−' : ''}${Math.floor(a / 100)}${part === '' ? '' : `.${part}`}`;
}

interface OwnerFormWho {
  staff_id: string | null;
  at: number;
}
/** 17 v0.4 §6: the forms of one day in the owner day document; tied to its schema by a type test (07) */
export interface OwnerDayFormsPart {
  counts: { missing: number; look: number; sent: number };
  forms: Form[];
  left_out?: number | undefined;
  /** `cut`: `withoutPhone` took something out (C-34); no `value` and no `cut` = taken back */
  answers: { form_id: string; field_id: string; value?: FormValue | undefined; note?: string | undefined; cut?: true | undefined; staff_id: string | null; at: number; changed?: OwnerFormWho | undefined }[];
  sent: {
    submission_id: string;
    form_id: string;
    rev: number;
    staff_id: string | null;
    at: number;
    changed?: OwnerFormWho | undefined;
    answers: { field_id: string; value?: FormValue | undefined; note?: string | undefined; cut?: true | undefined }[] | null;
  }[];
  more?: number | undefined;
}
