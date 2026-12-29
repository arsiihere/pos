import type { LastRefused } from '@pos/events';
import { statementDay, statementWords, type StatementTextRow } from '@pos/domain';
import { language, t, type MessageKey } from '../../i18n';
import { shownRupees } from '../owner/money';

// 14 v0.3 §3.10, §8 (K-10, K-11): the texts a supplier's page shares between the device and the owner app. A figure
// stands in its own direction and in one piece, so an Urdu line keeps its order.

const ltr = (text: string): string => `\u2066${text}\u2069`;
/** a name in a sentence of either language */
export const named = (text: string): string => `\u2068${text}\u2069`;
/** "14,000", never with a sign: the words say which way (P-40) */
export const figure = (minor: number): string => ltr(shownRupees(Math.abs(minor)));
/** "Rs 14,000" */
export const rs = (minor: number): string => ltr(`Rs\u00a0${shownRupees(Math.abs(minor))}`);
const thisDay = (): string => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** "14 Dec", on one line; an old one with its year (P7-22) */
export const day = (date: string): string => named(statementDay(date, language(), thisDay()).replaceAll(' ', '\u00a0'));
/** "29 December 2006", whole, for a question about it */
export const fullDay = (date: string): string => {
  // Urdu has no short names of months, so its day is whole already
  const day = language() === 'ur' ? statementDay(date, 'ur', date) : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  return named(`${day} ${date.slice(0, 4)}`.replaceAll(' ', '\u00a0'));
};
/** what happened, as on the paper (P-42) */
export const happened = (row: StatementTextRow): string => statementWords(row, { lang: language(), number: figure, money: rs }, thisDay());

/** P-24: "Declined by Imran." */
export const refusedText = (no: NonNullable<LastRefused>): string => (no.why === 'declined' && no.by_name !== null ? t('kh.refused.by').replace('{name}', named(no.by_name)) : t(`kh.refused.${no.why}`));

export type Preset = 'month' | 'last_month' | 'three' | 'dates';
export const PRESETS: readonly Preset[] = ['month', 'last_month', 'three', 'dates'];
export interface Period {
  preset: Preset;
  from: string;
  to: string;
}

const iso = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
/** P-39: whole months; "last 3 months" is this one and the two before */
export function periodOf(preset: Exclude<Preset, 'dates'>, today: string): Period {
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  if (preset === 'last_month') return { preset, from: iso(y, m - 1, 1), to: iso(y, m, 0) };
  return { preset, from: iso(y, preset === 'three' ? m - 2 : m, 1), to: today };
}

/** P-1: "Weekly, late after 7 days" */
export function cadenceText(s: { cadence: string | null; late_after_days: number | null }): string {
  if (s.cadence === null) return t('kh.cadence.none');
  const often = t(`kh.cadence.${s.cadence}` as MessageKey);
  if (s.late_after_days === null) return often;
  const late = s.late_after_days === 1 ? t('kh.late_after_one') : t('kh.late_after').replace('{n}', ltr(String(s.late_after_days)));
  return `${often}${t('kh.comma')}${late}`;
}
