import { Fragment, type ReactNode } from 'react';
import { language, t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { DESK_STRINGS, type DeskKey } from './strings.gen';

// 05 v1.0.43 DU-29: the desk's strings through the shared i18n layer — the language is the shell's (`language()`,
// `?lang=` / person menu), slot filling is the shared `fill` (Urdu isolates Latin values). The keys and texts are the
// hand-off's (`strings-table.md`) unchanged; they live in their own table because 13 of them (`shell.*`, `split.*`,
// `cd.*`, `common.*`, `bill.*`) already name other screens' strings in en.ts and must not change them.

export type { DeskKey };

export function dt(key: DeskKey, values: Record<string, string> = {}): string {
  const [en, ur] = DESK_STRINGS[key];
  return fill(language() === 'ur' ? ur : en, values);
}

/** a string whose slots are nodes (`<span class="num" dir="ltr">9</span>`) */
export function DtText({ k, v = {} }: { k: DeskKey; v?: Record<string, ReactNode> }) {
  const [en, ur] = DESK_STRINGS[k];
  const text = language() === 'ur' ? ur : en;
  const parts = text.split(/\{(\w+)\}/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <Fragment key={i}>{v[p] ?? `{${p}}`}</Fragment> : p === '' ? null : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

/** ⚠️ 05 v1.0.47 (desk QA round 1): a shared-table string (en.ts / ur.ts, the desk's new texts) whose slots are nodes */
export function TText({ k, v = {} }: { k: MessageKey; v?: Record<string, ReactNode> }) {
  const parts = t(k).split(/\{(\w+)\}/g);
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <Fragment key={i}>{v[p] ?? `{${p}}`}</Fragment> : p === '' ? null : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}
