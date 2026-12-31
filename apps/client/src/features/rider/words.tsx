import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { shownRupees } from '../owner/money';
import type { Language } from './native';
import { seedNameUr } from '../../i18n/seed-names-ur';
import { wordOf, type Word } from './strings';

export const LanguageContext = createContext<Language>('en');

/** A word as plain text (labels of icon buttons). */
export function useWord(): (key: Word) => string {
  const language = useContext(LanguageContext);
  return (key) => wordOf(language, key);
}

/** A word with its values as elements, so a number or a D-label keeps its own direction inside an Urdu line. */
export function W({ k, v = {} }: { k: Word; v?: Record<string, ReactNode> }) {
  const parts = useWord()(k).split(/\{(\w+)\}/);
  return parts.map((part, i) => <Fragment key={i}>{i % 2 === 0 ? part : v[part]}</Fragment>);
}

/** `one` when n is 1. */
export function Count({ k, n, v = {} }: { k: 'left' | 'items' | 'pin_send' | 'undo_for' | 'lost_title' | 'out_title' | 'end_bags'; n: number; v?: Record<string, ReactNode> }) {
  return <W k={n === 1 ? `${k}_one` : k} v={{ ...v, n: <span className="num">{n}</span> }} />;
}

export const Money = ({ minor }: { minor: number }) => (
  <span className="money" dir="ltr">
    Rs {shownRupees(minor)}
  </span>
);
/** a way to pay: the system's own names in his language, a name of the owner as typed (QA P9-50) */
export function Mode({ name }: { name: string | null | undefined }) {
  const ur = useContext(LanguageContext) === 'ur';
  return <bdi>{ur && name != null ? seedNameUr(name) : name}</bdi>;
}
export const Tok = ({ children }: { children: string }) => <span dir="ltr">{children}</span>;
/** The phone's own zone: it is in the restaurant's city. */
export const Time = ({ at }: { at: number }) => (
  <span className="time" dir="ltr">
    {new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
  </span>
);
/** "29 Dec", "29 دسمبر" */
export function Day({ at }: { at: number }) {
  const ur = useContext(LanguageContext) === 'ur';
  return <bdi>{new Date(at).toLocaleDateString(ur ? 'ur-PK-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' })}</bdi>;
}
