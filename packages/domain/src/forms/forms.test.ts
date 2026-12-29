import { describe, expect, it } from 'vitest';
import { checkAnswer, countForm, formNumberText, needsNote, readFormNumber, sameAnswer, sameAnswers, type Form, type FormField } from './index.js';

const base = { id: 'aaaaaaa1', label: 'x', required: true };
const num: FormField = { ...base, type: 'number', min: -2500, max: -1500 };
const choice = (many: boolean): FormField => ({ ...base, type: 'choice', many, options: [{ id: 'o1', label: 'Good' }, { id: 'o2', label: 'Bad', needs_note: true }] });
const n = (v: number) => ({ type: 'number' as const, n: v });

describe('answers of a form [17 C-3, C-4, C-15, C-22, C-23]', () => {
  it('a number typed: Western and Urdu digits, both minus signs, at most 2 decimals; a comma is refused', () => {
    expect(['۴٫۵', '4.5', '٤.٥', '−18', '-18', '-۱۸', '0', '-0', '007'].map(readFormNumber)).toEqual([450, 450, 450, -1800, -1800, -1800, 0, 0, 700]);
    expect(['1,5', '4.555', '', 'abc', '4.', '.5', '--1', '1-', '1.2.3', '+4'].map(readFormNumber)).toEqual(Array(10).fill('not_a_number'));
    expect([readFormNumber('9999999.99'), readFormNumber('10000000'), readFormNumber('-9999999.99')]).toEqual([999_999_999, 'too_big', -999_999_999]);
    expect([450, -1800, 0, 5, -5, 1210].map(formNumberText)).toEqual(['4.5', '−18', '0', '0.05', '−0.05', '12.1']);
  });
  it('a note is needed outside a limit and with a marked option; exactly on the limit is inside', () => {
    expect([-2501, -2500, -1500, -1499].map((v) => needsNote(num, n(v)))).toEqual([true, false, false, true]);
    expect(needsNote({ ...base, type: 'number', max: 5 }, n(-900))).toBe(false);
    expect(needsNote(choice(true), { type: 'choice', ids: ['o1', 'o2'] })).toBe(true);
    expect(needsNote(choice(true), { type: 'choice', ids: ['o1'] })).toBe(false);
    expect(checkAnswer(num, { value: n(-900) })).toBe('note');
    expect(checkAnswer(num, { value: n(-900), note: ' ' })).toBe('note');
    expect(checkAnswer(num, { value: n(-900), note: 'door was open' })).toBeNull();
  });
  it('a note may go with any answer but a short text, 1 to 200 characters', () => {
    const tick: FormField = { ...base, type: 'tick' };
    expect(checkAnswer(tick, { value: { type: 'tick' }, note: '😀'.repeat(200) })).toBeNull();
    expect(checkAnswer(tick, { value: { type: 'tick' }, note: 'a'.repeat(201) })).toBe('note');
    expect(checkAnswer({ ...base, type: 'text' }, { value: { type: 'text', text: 'ok' }, note: 'x' })).toBe('note');
  });
  it('a value fits its field, else it is refused', () => {
    const text: FormField = { ...base, type: 'text' };
    expect([' ', 'a'.repeat(101), 'a\nb'].map((t) => checkAnswer(text, { value: { type: 'text', text: t } }))).toEqual(['value', 'value', 'value']);
    expect(checkAnswer(text, { value: { type: 'text', text: 'ا'.repeat(100) } })).toBeNull();
    expect(checkAnswer(text, { value: { type: 'tick' } })).toBe('value');
    expect([1.5, 1_000_000_000].map((v) => checkAnswer(num, { value: n(v) }))).toEqual(['value', 'value']);
    expect([[], ['o1', 'o2'], ['zz']].map((ids) => checkAnswer(choice(false), { value: { type: 'choice', ids } }))).toEqual(['value', 'value', 'value']);
    expect(checkAnswer(choice(true), { value: { type: 'choice', ids: ['o1', 'o1'] } })).toBe('value');
    expect(['2026-02-31', '2026-2-3'].map((date) => checkAnswer({ ...base, type: 'date' }, { value: { type: 'date', date } }))).toEqual(['value', 'value']);
    expect(['24:00', '9:05', '12:60'].map((time) => checkAnswer({ ...base, type: 'time' }, { value: { type: 'time', time } }))).toEqual(['value', 'value', 'value']);
    expect(checkAnswer({ ...base, type: 'time' }, { value: { type: 'time', time: '23:59' } })).toBeNull();
  });
  it('the same again: options as a set, the note counts, a submission in any order', () => {
    const a = { value: { type: 'choice' as const, ids: ['o1', 'o2'] }, note: 'x' };
    expect(sameAnswer(a, { value: { type: 'choice', ids: ['o2', 'o1'] }, note: 'x' })).toBe(true);
    expect(sameAnswer(a, { ...a, note: undefined })).toBe(false);
    const [p, q] = [{ field_id: 'p', value: n(1) }, { field_id: 'q', value: n(2) }];
    expect(sameAnswers([p, q], [q, p])).toBe(true);
    expect(sameAnswers([p, q], [p])).toBe(false);
    expect([sameAnswers(null, null), sameAnswers(null, [])]).toEqual([true, false]);
  });
  it('missing counts required fields only; to look at counts answers', () => {
    const form: Form = { form_id: 'F', rev: 1, name: 'F', when: 'closing', fields: [num, { ...base, id: 'b', type: 'tick' }, { ...base, id: 'c', required: false, type: 'tick' }] };
    expect(countForm(form, (id) => (id === num.id ? n(-900) : null))).toEqual({ missing: 1, look: 1 });
  });
});
