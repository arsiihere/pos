import { FORM_NOTE_MAX, FORM_TEXT_MAX, formLength, formLine, isFormDate, isFormTime, needsNote, readFormNumber, formNumberText, type Form, type FormAnswer, type FormField, type FormValue } from '@pos/domain';

// 17 v0.4 C-16, C-22, C-23, C-24: what a person has typed into a field, apart from what the hub has.

export interface Typed {
  /** a number, a text, a date or a time as typed */
  v: string;
  /** the chosen options */
  ids: string[];
  tick: boolean;
  note: string;
  /** "Add a note" was pressed */
  open: boolean;
}
export type TypedMap = Record<string, Typed>;
export const NOTHING: Typed = { v: '', ids: [], tick: false, note: '', open: false };

export function typedOf(value: FormValue | null, note: string | null): Typed {
  const n = { ...NOTHING, note: note ?? '', open: note !== null };
  if (value === null) return n;
  switch (value.type) {
    case 'tick':
      return { ...n, tick: true };
    case 'number':
      return { ...n, v: formNumberText(value.n) };
    case 'text':
      return { ...n, v: value.text };
    case 'choice':
      return { ...n, ids: value.ids };
    case 'date':
      return { ...n, v: value.date };
    case 'time':
      return { ...n, v: value.time };
  }
}
export const typedAnswers = (answers: readonly FormAnswer[]): TypedMap => Object.fromEntries(answers.map((a) => [a.field_id, typedOf(a.value, a.note ?? null)]));

export type Wrong = 'number' | 'too_big' | 'too_long';
/** the typed value; null = nothing typed */
export function readValue(f: FormField, x: Typed): FormValue | Wrong | null {
  const v = x.v.trim();
  if (f.type === 'tick') return x.tick ? { type: 'tick' } : null;
  if (f.type === 'choice') return x.ids.length === 0 ? null : { type: 'choice', ids: x.ids };
  if (v === '') return null;
  if (f.type === 'number') {
    const n = readFormNumber(v);
    return n === 'not_a_number' ? 'number' : n === 'too_big' ? 'too_big' : { type: 'number', n };
  }
  if (f.type === 'text') return formLine(v, FORM_TEXT_MAX) ? { type: 'text', text: v } : 'too_long';
  if (f.type === 'date') return isFormDate(v) ? { type: 'date', date: v } : null;
  return isFormTime(v) ? { type: 'time', time: v } : null;
}

export type FieldError = Wrong | 'missing' | 'note' | 'note_long';
export type Entry = { k: 'empty' } | { k: 'bad'; error: FieldError } | { k: 'ok'; answer: FormAnswer };
export function readEntry(f: FormField, x: Typed): Entry {
  const value = readValue(f, x);
  if (value === null) return f.required ? { k: 'bad', error: 'missing' } : { k: 'empty' };
  if (typeof value === 'string') return { k: 'bad', error: value };
  const note = f.type === 'text' ? '' : x.note.trim();
  if (note === '') return needsNote(f, value) ? { k: 'bad', error: 'note' } : { k: 'ok', answer: { field_id: f.id, value } };
  return formLength(note) > FORM_NOTE_MAX ? { k: 'bad', error: 'note_long' } : { k: 'ok', answer: { field_id: f.id, value, note } };
}
/** C-22: the typed value needs a note */
export function asksNote(f: FormField, x: Typed): boolean {
  const v = readValue(f, x);
  return v !== null && typeof v !== 'string' && needsNote(f, v);
}
export const isTyped = (x: Typed | undefined): boolean => x !== undefined && (x.v.trim() !== '' || x.ids.length > 0 || x.tick || x.note.trim() !== '');
export const anyTyped = (m: TypedMap): boolean => Object.values(m).some(isTyped);

/** C-9: what still fits the changed form */
export function fitting(form: Form, m: TypedMap): TypedMap {
  return Object.fromEntries(
    form.fields.flatMap((f): [string, Typed][] => {
      const x = m[f.id];
      if (x === undefined) return [];
      const kept = f.type === 'choice' ? x.ids.filter((id) => f.options.some((o) => o.id === id)).slice(0, f.many ? undefined : 1) : [];
      return [[f.id, { ...x, v: f.type === 'choice' || f.type === 'tick' ? '' : x.v, tick: f.type === 'tick' && x.tick, ids: kept }]];
    }),
  );
}

/** C-24: a new fill of an any-time form, kept on the device per branch, form and person */
export interface Draft {
  submission_id: string;
  business_day_id: string;
  business_date: string;
  rev: number;
  /** C-19: the versions of it the page has seen */
  seen: number;
  typed: TypedMap;
}
export const draftKey = (branch: string, form_id: string, staff_id: string): string => `pos.form:${branch}:${form_id}:${staff_id}`;
export function loadDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
    if (d === null || typeof d.submission_id !== 'string' || typeof d.business_day_id !== 'string' || typeof d.typed !== 'object' || d.typed === null) return null;
    return { ...d, typed: Object.fromEntries(Object.entries(d.typed).map(([k, x]) => [k, { ...NOTHING, ...x }])) };
  } catch {
    return null;
  }
}
export function saveDraft(key: string, d: Draft | null): void {
  try {
    if (d === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(d));
  } catch {
    // no storage: it holds for this page
  }
}
