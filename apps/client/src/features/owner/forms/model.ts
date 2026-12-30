import { FORM_LABEL_MAX, FORM_NAME_MAX, FORM_NUMBER_MAX, FORM_OPTION_MAX, FORM_OPTIONS_MIN, FORM_UNIT_MAX, formLength, formNumberText, readFormNumber, type Form, type FormField } from '@pos/domain';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';

// 17 v0.4 C-2 to C-5: a field while the owner types it, and what is wrong with it. The rules are the shared ones (@pos/domain).

export type FormDraft = Omit<Form, 'rev'>;
export const TYPES = ['tick', 'number', 'text', 'one', 'many', 'date', 'time'] as const;
export type FieldType = (typeof TYPES)[number];
export interface OptionDraft {
  id: string;
  label: string;
  needs_note: boolean;
}
export interface FieldDraft {
  label: string;
  type: FieldType;
  required: boolean;
  unit: string;
  min: string;
  max: string;
  options: OptionDraft[];
}

/** C-5: 8 random characters 0-9 a-z */
export function newPartId(): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyz';
  let id = '';
  while (id.length < 8) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b! < 252) id += chars[b! % 36]; // 252 = 7 × 36: every character equally often
  }
  return id;
}
/** a tab or a line break that came with a pasted text is a space */
export const clean = (s: string): string => s.replace(/\p{Cc}+/gu, ' ').trim();
export const typeOf = (f: FormField): FieldType => (f.type === 'choice' ? (f.many ? 'many' : 'one') : f.type);
export const newOption = (): OptionDraft => ({ id: newPartId(), label: '', needs_note: false });

export function fieldDraft(f: FormField | null): FieldDraft {
  const number = (n: number | undefined) => (n === undefined ? '' : formNumberText(n));
  return {
    label: f?.label ?? '',
    type: f === null ? 'tick' : typeOf(f),
    required: f?.required ?? true,
    unit: f?.type === 'number' ? (f.unit ?? '') : '',
    min: f?.type === 'number' ? number(f.min) : '',
    max: f?.type === 'number' ? number(f.max) : '',
    options: f?.type === 'choice' ? f.options.map((o) => ({ id: o.id, label: o.label, needs_note: o.needs_note === true })) : [newOption(), newOption()],
  };
}

const tooLong = (s: string, max: number): string | undefined => (formLength(s) > max ? fill(t('form.length_max'), { max: String(max) }) : undefined);
export const nameWrong = (name: string): string | undefined => (clean(name) === '' ? t('tfo.need.name') : tooLong(clean(name), FORM_NAME_MAX));

type ErrorKey = 'label' | 'unit' | 'min' | 'max' | 'options';
/** `option`: what is wrong with one option, by its id */
export type FieldErrors = Partial<Record<ErrorKey, string>> & { option?: Record<string, string> };
function limit(typed: string): { n?: number; wrong?: string } {
  if (typed.trim() === '') return {};
  const n = readFormNumber(typed);
  if (typeof n !== 'number') return { wrong: t(n === 'too_big' ? 'tfo.number_big' : 'tfo.not_number') };
  return Math.abs(n) > FORM_NUMBER_MAX ? { wrong: t('tfo.number_big') } : { n };
}
/** C-5: a changed type is a new field with a new id */
export function readField(d: FieldDraft, was: FormField | null): { field: FormField } | { errors: FieldErrors } {
  const errors: FieldErrors = {};
  const wrong = (key: ErrorKey, text: string | undefined) => {
    if (text !== undefined) errors[key] = text;
  };
  const label = clean(d.label);
  wrong('label', label === '' ? t('tfo.need.ask') : tooLong(label, FORM_LABEL_MAX));
  const base = { id: was !== null && typeOf(was) === d.type ? was.id : newPartId(), label, required: d.required };
  let field: FormField;
  if (d.type === 'number') {
    const [unit, min, max] = [clean(d.unit), limit(d.min), limit(d.max)];
    wrong('unit', tooLong(unit, FORM_UNIT_MAX));
    wrong('min', min.wrong);
    wrong('max', max.wrong);
    if (min.n !== undefined && max.n !== undefined && min.n > max.n) wrong('min', t('tfo.min_above_max'));
    field = { ...base, type: 'number', ...(unit === '' ? {} : { unit }), ...(min.n === undefined ? {} : { min: min.n }), ...(max.n === undefined ? {} : { max: max.n }) };
  } else if (d.type === 'one' || d.type === 'many') {
    const options = d.options.map((o) => ({ ...o, label: clean(o.label) })).filter((o) => o.label !== '');
    wrong('options', options.length < FORM_OPTIONS_MIN ? t('tfo.need.options') : undefined);
    const long = options.flatMap((o) => {
      const text = tooLong(o.label, FORM_OPTION_MAX);
      return text === undefined ? [] : [[o.id, text] as const];
    });
    if (long.length > 0) errors.option = Object.fromEntries(long);
    field = { ...base, type: 'choice', many: d.type === 'many', options: options.map((o) => ({ id: o.id, label: o.label, ...(o.needs_note ? { needs_note: true as const } : {}) })) };
  } else {
    field = { ...base, type: d.type };
  }
  return Object.keys(errors).length > 0 ? { errors } : { field };
}

const inOrder = (_: string, v: unknown): unknown => (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
/** how many fields are changed, new or taken out; when none is, how many stand at another place */
export function changedFields(was: readonly FormField[], now: readonly FormField[]): number {
  const [a, b] = [was, now].map((list) => new Map(list.map((f) => [f.id, JSON.stringify(f, inOrder)]))) as [Map<string, string>, Map<string, string>];
  const other = now.filter((f) => a.get(f.id) !== b.get(f.id)).length + was.filter((f) => !b.has(f.id)).length;
  return other > 0 ? other : now.filter((f, i) => was[i]?.id !== f.id).length;
}

/** two places of a list changed; null = nothing to change with */
export function swapped<T>(list: readonly T[], i: number, j: number): T[] {
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
/** a form moves among those with the same "when" */
export function neighbour(forms: readonly Pick<Form, 'when'>[], i: number, step: 1 | -1): number | null {
  for (let j = i + step; j >= 0 && j < forms.length; j += step) if (forms[j]!.when === forms[i]!.when) return j;
  return null;
}
