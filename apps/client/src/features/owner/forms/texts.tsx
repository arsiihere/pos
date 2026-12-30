import { Fragment, type ReactNode } from 'react';
import { formNumberText, type FormField, type FormValue } from '@pos/domain';
import type { FormDayData, FormDaysData } from '@pos/events';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { shortDate } from '../../../i18n/token-label';
import { clock, localDate, minuteLabel } from '../../owner-view/format';
import { typeOf } from './model';

// 17 v0.4 §8.1: the words of a form and of a day. What the owner or the staff typed stands in its own direction (C-3).

/** a figure stays in one piece and keeps its order */
export const Fig = ({ children }: { children: string }) => (
  <bdi className="tfo-fig" dir="ltr">
    {children.replace(/\s/g, '\u00a0')}
  </bdi>
);
/** a text with nodes in its places */
export function rich(text: string, values: Record<string, ReactNode>): ReactNode {
  return text.split(/(\{\w+\})/).map((part, i) => <Fragment key={i}>{/^\{\w+\}$/.test(part) ? values[part.slice(1, -1)] : part}</Fragment>);
}
export const Dots = ({ parts }: { parts: readonly ReactNode[] }) => (
  <>
    {parts
      .filter((p) => p !== null)
      .map((p, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          {p}
        </Fragment>
      ))}
  </>
);

export const fieldsText = (n: number): string => (n === 1 ? t('tfo.fields_one') : fill(t('tfo.fields'), { n: String(n) }));
export const sentText = (n: number): string => (n === 1 ? t('tfo.sent_one') : fill(t('tfo.sent'), { n: String(n) }));

/** t-43, with the unit once; null = no limit */
export function limitsNode(f: FormField): ReactNode | null {
  if (f.type !== 'number' || (f.min === undefined && f.max === undefined)) return null;
  const unit = f.unit === undefined ? '' : ` ${f.unit}`;
  const last = f.max ?? f.min!;
  const end = <Fig>{`${formNumberText(last)}${unit}`}</Fig>;
  if (f.min !== undefined && f.max !== undefined) return rich(t('tfo.limits.both'), { min: <Fig>{formNumberText(f.min)}</Fig>, max: end });
  return rich(t(f.min !== undefined ? 'tfo.limits.min' : 'tfo.limits.max'), { min: end, max: end });
}
/** "Number · −25 to −15 °C · Required" */
export const TypeLine = ({ field }: { field: FormField }) => (
  <Dots parts={[t(`tfo.type.${typeOf(field)}`), limitsNode(field) ?? (field.type === 'number' && field.unit !== undefined ? <bdi>{field.unit}</bdi> : null), field.required ? t('tfo.required') : null]} />
);

export function Value({ field, value, year }: { field: FormField; value: FormValue; year: string }) {
  switch (value.type) {
    case 'tick':
      return <>✓</>;
    case 'number':
      return <Fig>{`${formNumberText(value.n)}${field.type === 'number' && field.unit !== undefined ? ` ${field.unit}` : ''}`}</Fig>;
    case 'text':
      return <bdi>{value.text}</bdi>;
    case 'date':
      return <span className="tfo-one">{shortDate(value.date) + (value.date.startsWith(year) ? '' : ` ${value.date.slice(0, 4)}`)}</span>;
    case 'time': {
      const [h, m] = value.time.split(':').map(Number) as [number, number];
      return <Fig>{minuteLabel(h * 60 + m)}</Fig>;
    }
    case 'choice': {
      // in the order of the form
      const chosen = field.type === 'choice' ? field.options.filter((o) => value.ids.includes(o.id)) : [];
      return chosen.map((o, i) => (
        <Fragment key={o.id}>
          {i > 0 && t('kh.comma')}
          <bdi>{o.label}</bdi>
        </Fragment>
      ));
    }
  }
}

/** C-18: the time, with the date when that is not `date`; null = the branch's zone is not known, and none is assumed */
export function timeNode(at: number, offset: number | null, date: string): ReactNode | null {
  if (offset === null) return null;
  const on = localDate(at, offset);
  const time = <Fig>{clock(at, offset)}</Fig>;
  return on === date ? (
    time
  ) : (
    <>
      <span className="tfo-one">{shortDate(on)}</span>
      {t('kh.comma')}
      {time}
    </>
  );
}
/** t-34 */
export function AsOf({ data }: { data: Pick<FormDaysData | FormDayData, 'as_of' | 'utc_offset_ms'> }) {
  if (data.as_of === null || data.utc_offset_ms === null) return null;
  return <p className="tfo-sub">{rich(t('tfo.as_of'), { time: timeNode(data.as_of, data.utc_offset_ms, localDate(Date.now(), data.utc_offset_ms)) })}</p>;
}
