import { formNumberText, statementDay, type FormField, type FormValue } from '@pos/domain';
import type { FormAnswerWire } from '@pos/events';
import { language, t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { day, named } from '../suppliers/format';

// 17 v0.4 §8.2, §8.3: the texts of the forms on a tablet or phone. A name, a number and a time stand in their own direction.
export { day, named };
export const ltr = (x: string): string => `\u2066${x.replaceAll(' ', '\u00a0')}\u2069`;
export const tf = (key: string, values: Record<string, string> = {}): string => fill(t(`tf.${key}` as MessageKey), values);
/** "1 left" or "3 left" */
export const count = (key: string, n: number, values: Record<string, string> = {}): string => tf(n === 1 ? `${key}_one` : key, { n: ltr(String(n)), ...values });
export const DOT = ' · ';

const dateOf = (ms: number, offset: number): string => new Date(ms + offset).toISOString().slice(0, 10);
/** C-18: the clock time; with the date when that is not the day's */
export const when = (ms: number, offset: number, business_date: string): string => {
  const at = ltr(timeText(ms, offset));
  const date = dateOf(ms, offset);
  return date === business_date ? at : `${day(date)}, ${at}`;
};
export type At = (ms: number) => string;
export const who = (w: { name: string | null; at: number }, at: At): string => (w.name === null ? at(w.at) : `${named(w.name)}${DOT}${at(w.at)}`);
/** t-36, t-37: under a sent form, and under an answer that has them */
export const changedText = (a: Pick<FormAnswerWire, 'changed'> & { gone: boolean }, at: At): string | null => (a.changed === null ? null : `${tf(a.gone ? 'taken_back' : 'changed')}${DOT}${who(a.changed, at)}`);

const figure = (n: number, unit?: string): string => ltr(`${formNumberText(n)}${unit === undefined ? '' : ` ${unit}`}`);
/** t-43, or null when there is no limit */
export function limitsText(f: FormField): string | null {
  if (f.type !== 'number') return null;
  const { min, max, unit } = f;
  if (min !== undefined && max !== undefined) return tf('limits', { min: figure(min), max: figure(max, unit) });
  if (min !== undefined) return tf('limit_min', { min: figure(min, unit) });
  return max === undefined ? null : tf('limit_max', { max: figure(max, unit) });
}
/** a date somebody chose, with its year when that is not this day's */
const dateText = (date: string, business_date: string): string => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const weekday = new Intl.DateTimeFormat(language() === 'ur' ? 'ur-PK' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  return named(`${weekday} ${statementDay(date, language(), date)}${date.slice(0, 4) === business_date.slice(0, 4) ? '' : ` ${y}`}`.replaceAll(' ', '\u00a0'));
};
export function valueText(f: FormField, v: FormValue, business_date: string): string {
  switch (v.type) {
    case 'tick':
      return '✓';
    case 'number':
      return figure(v.n, f.type === 'number' ? f.unit : undefined);
    case 'text':
      return named(v.text);
    case 'date':
      return dateText(v.date, business_date);
    case 'time': {
      const [h, m] = v.time.split(':').map(Number) as [number, number];
      return ltr(timeText((h * 60 + m) * 60_000, 0));
    }
    case 'choice':
      return f.type === 'choice' ? f.options.filter((o) => v.ids.includes(o.id)).map((o) => named(o.label)).join(tf('comma')) : '';
  }
}
