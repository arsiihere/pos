import { describe, expect, it } from 'vitest';
import { ownerDayFixture } from '../owner-view/owner-day.fixture.js';
import { OwnerDaySchemaV1 } from '../owner-view/owner-day.js';
import { FORMS_BYTES_MAX, FormSchema, formsBytes, TypedBranchForms } from './schema.js';
import { FormFieldAnsweredPayload } from '../events/form/FormFieldAnswered.v1.js';
import { AnswerFormFieldPayload } from './wire.js';

const id = (n: number, c = 'a'): string => c + String(n).padStart(7, '0');
const ULID = '01J0000000000000000000000';
const tick = (n: number, more: object = {}) => ({ id: id(n), label: 'Gas closed', required: true, type: 'tick', ...more });
const opts = (k: number) => Array.from({ length: k }, (_, i) => ({ id: id(i, 'o'), label: `o${i}` }));
const form = (more: object = {}, n = 1) => ({ form_id: `${ULID}${n % 10}`, name: 'Closing', when: 'closing', fields: [tick(1)], ...more });
const ok = (more: object) => TypedBranchForms.safeParse([form(more)]).success;

describe('the forms of a branch as the owner makes them [17 C-1 to C-6, C-T2]', () => {
  it('names, labels, units and counts at their bounds', () => {
    expect([0, 1, 40, 41].map((k) => ok({ name: 'n'.repeat(k) }))).toEqual([false, true, true, false]);
    expect([0, 1, 80, 81].map((k) => ok({ fields: [tick(1, { label: 'ک'.repeat(k) })] }))).toEqual([false, true, true, false]);
    expect([0, 1, 30, 31].map((k) => ok({ fields: Array.from({ length: k }, (_, i) => tick(i)) }))).toEqual([false, true, true, false]);
    expect([1, 2, 12, 13].map((k) => ok({ fields: [tick(1, { type: 'choice', many: true, options: opts(k) })] }))).toEqual([false, true, true, false]);
    expect([20, 21].map((k) => TypedBranchForms.safeParse(Array.from({ length: k }, (_, i) => ({ ...form(), form_id: `01J00000000000000000000${100 + i}` }))).success)).toEqual([true, false]);
    expect(ok({ name: '   ' })).toBe(false);
    expect(ok({ name: '😀'.repeat(40) })).toBe(true);
    expect(ok({ name: 'a\ud83d' })).toBe(false); // half an emoji: Postgres would not take it
  });
  it('limits of a number: above refused, equal and alone allowed, within ±9,999,999.99', () => {
    const num = (more: object) => ok({ fields: [tick(1, { type: 'number', ...more })] });
    expect([num({}), num({ min: 1 }), num({ max: 1 }), num({ min: 5, max: 5 }), num({ min: 6, max: 5 }), num({ min: -999_999_999 }), num({ max: 1_000_000_000 }), num({ unit: '°C' }), num({ unit: 'x'.repeat(13) })]).toEqual([true, true, true, true, false, true, false, true, false]);
  });
  it('an unknown key, an unknown type, two equal ids and two equal forms are refused', () => {
    expect(ok({ more: 1 })).toBe(false);
    expect(ok({ fields: [tick(1, { type: 'photo' })] })).toBe(false);
    expect(ok({ fields: [tick(1), tick(1)] })).toBe(false);
    expect(ok({ fields: [tick(1), tick(2, { type: 'choice', many: false, options: [{ id: id(1), label: 'a' }, { id: id(3), label: 'b' }] })] })).toBe(false);
    expect(TypedBranchForms.safeParse([form(), form()]).success).toBe(false);
  });
  it('a label comes back letter for letter, trimmed; `rev` is ignored on the way in', () => {
    const out = TypedBranchForms.parse([form({ rev: 99, name: ' فریزر 😀 ' })]);
    expect(out[0]).toEqual({ ...form(), name: 'فریزر 😀' });
    expect(FormSchema.safeParse({ ...form(), rev: 1 }).success).toBe(true);
    expect(FormSchema.safeParse(form()).success).toBe(false);
  });
  it('64 KB exactly and one byte more; the size does not depend on `rev`', () => {
    // six forms of long options; two more are filled up letter by letter
    const big = Array.from({ length: 6 }, (_, f) => form({ fields: Array.from({ length: 8 }, (_, i) => tick(i, { type: 'choice', many: true, label: 'ک'.repeat(60), options: Array.from({ length: 12 }, (_, o) => ({ id: id(i * 100 + o, 'o'), label: 'ک'.repeat(27) })) })) }, f));
    const fill = [...big, form({ fields: Array.from({ length: 30 }, (_, i) => tick(i, { label: 'a' })) }, 8), form({ fields: Array.from({ length: 30 }, (_, i) => tick(i, { label: 'a' })) }, 9)] as Parameters<typeof formsBytes>[0] & { fields: { label: string }[] }[];
    let left = FORMS_BYTES_MAX - formsBytes(fill);
    for (const f of fill.slice(-2)) for (const x of f.fields) {
      const more = Math.min(left, 79);
      x.label += 'a'.repeat(more);
      left -= more;
    }
    expect([left, formsBytes(fill)]).toEqual([0, FORMS_BYTES_MAX]);
    expect(TypedBranchForms.safeParse(fill).success).toBe(true);
    const over = structuredClone(fill);
    over[0]!.name += 'x';
    expect(TypedBranchForms.safeParse(over).success).toBe(false);
    expect(formsBytes(fill.map((f) => ({ ...f, rev: 12345 })))).toBe(FORMS_BYTES_MAX);
  });
});

describe('answers on the wire and in the log [17 §4, §5]', () => {
  it('an empty note is no note; a note is trimmed; taken back carries none in the log', () => {
    const p = { business_day_id: 'B', form_id: 'F', field_id: 'x', value: { type: 'tick' } };
    expect(AnswerFormFieldPayload.parse({ ...p, note: '  ' }).note).toBeUndefined();
    expect(AnswerFormFieldPayload.parse({ ...p, note: ' a ' }).note).toBe('a');
    expect(FormFieldAnsweredPayload.safeParse({ ...p, value: null, note: 'x' }).success).toBe(false);
    expect(FormFieldAnsweredPayload.safeParse({ ...p, value: null }).success).toBe(true);
  });
});

describe('the owner day [17 §6, C-T14]', () => {
  it('with, without and with null; an unknown key in it refuses the document', () => {
    const forms = { counts: { missing: 1, look: 0, sent: 0 }, forms: [{ ...form(), rev: 1 }], answers: [{ form_id: 'F', field_id: 'x', staff_id: null, at: 1, cut: true }], sent: [] };
    const day = ownerDayFixture();
    for (const more of [{}, { forms: null }, { forms }]) expect(OwnerDaySchemaV1.safeParse({ ...day, ...more }).success).toBe(true);
    expect(OwnerDaySchemaV1.safeParse({ ...day, forms: { ...forms, name: 'x' } }).success).toBe(false);
  });
});
