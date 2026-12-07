import { Fragment, isValidElement, type ReactNode } from 'react';
import { language, t, type MessageKey } from '../../i18n';
import { fill, singularFor } from '../../i18n/en';
import { DESK_STRINGS, type DeskKey } from './strings.gen';

// 05 v1.0.43 DU-29: the desk's strings through the shared i18n layer — the language is the shell's (`language()`,
// `?lang=` / person menu), slot filling is the shared `fill` (Urdu isolates Latin values). The keys and texts are the
// hand-off's (`strings-table.md`) unchanged; they live in their own table because 13 of them (`shell.*`, `split.*`,
// `cd.*`, `common.*`, `bill.*`) already name other screens' strings in en.ts and must not change them.

export type { DeskKey };

/** ⚠️ 05 v1.0.58 QA6 NIT: the slots whose value is the number 1 (a string, a number, or a <Num>1</Num> / <span>1</span>) */
function onesOf(v: Record<string, ReactNode>): string[] {
  const one = (n: ReactNode): boolean => {
    if (n === '1' || n === 1) return true;
    if (isValidElement(n)) {
      const c = (n.props as { children?: ReactNode }).children;
      return c === 1 || c === '1';
    }
    return false;
  };
  return Object.keys(v).filter((k) => one(v[k]));
}

export function dt(key: DeskKey, values: Record<string, string> = {}): string {
  const [en, ur] = DESK_STRINGS[key];
  return fill(language() === 'ur' ? ur : en, values);
}

/** a string whose slots are nodes (`<span class="num" dir="ltr">9</span>`) */
export function DtText({ k, v = {} }: { k: DeskKey; v?: Record<string, ReactNode> }) {
  const [en, ur] = DESK_STRINGS[k];
  const text = singularFor(language() === 'ur' ? ur : en, onesOf(v));
  const parts = text.split(/\{(\w+)\}/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <Fragment key={i}>{v[p] ?? `{${p}}`}</Fragment> : p === '' ? null : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

/** ⚠️ 05 v1.0.47 (desk QA round 1): a shared-table string (en.ts / ur.ts, the desk's new texts) whose slots are nodes */
export function TText({ k, v = {} }: { k: MessageKey; v?: Record<string, ReactNode> }) {
  const parts = singularFor(t(k), onesOf(v)).split(/\{(\w+)\}/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <Fragment key={i}>{v[p] ?? `{${p}}`}</Fragment> : p === '' ? null : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}
