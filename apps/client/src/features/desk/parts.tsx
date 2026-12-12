import type { ReactNode } from 'react';
import { DESK_ICONS, type DeskIcon } from './icons.gen';
import { money, moneyDec } from './format';

// 05 v1.0.43 DU-1: the frames' small pieces (gen/core.py `ico`, `money`, `num`, `tm`, `chip`, `kbd`, `sec`) as React,
// the same classes and DOM, so the desk renders what the approved frames draw.

export function Ico({ n, cls = 'ico' }: { n: DeskIcon; cls?: string }) {
  return (
    <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
      {DESK_ICONS[n].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

export const Money = ({ m, cls = 'money' }: { m: number; cls?: string }) => (
  <span className={cls} dir="ltr">
    {money(m)}
  </span>
);

export const MoneyDec = ({ m }: { m: number }) => (
  <span className="money" dir="ltr">
    {moneyDec(m)}
  </span>
);

/** money inside a sentence */
export const Rs = ({ m }: { m: number }) => (
  <span className="num" dir="ltr">
    {money(m)}
  </span>
);

export const Num = ({ children, cls = 'num' }: { children: ReactNode; cls?: string }) => (
  <span className={cls} dir="ltr">
    {children}
  </span>
);

export const Tm = ({ children }: { children: ReactNode }) => (
  <span className="time" dir="ltr">
    {children}
  </span>
);

export type ChipTone = '' | 'ok' | 'info' | 'warn' | 'danger' | 'brand';
export function Chip({ tone = '', icon, lg, children }: { tone?: ChipTone; icon?: DeskIcon; lg?: boolean; children: ReactNode }) {
  return (
    <span className={`tk-chip${tone ? ` tk-chip--${tone}` : ''}${lg ? ' tk-chip--lg' : ''}`}>
      {icon !== undefined && <Ico n={icon} />}
      {children}
    </span>
  );
}

/**
 * ⚠️ 05 v1.0.90 QA25-11: a button text that changes with what is typed (Save / Saving…) keeps one width — the widest of
 * its texts — so the button never moves or resizes under the finger. `text` is the one shown (its DOM text and name);
 * `others` (up to two) only reserve their room, as hidden pseudo-elements (CSS `staff-05-desk-qa25.css`).
 */
export function SteadyLabel({ text, others }: { text: string; others: readonly string[] }) {
  const alts = others.filter((o) => o !== text);
  return (
    <span className="dk-steady" data-alt-a={alts[0] ?? ''} data-alt-b={alts[1] ?? ''}>
      <span>{text}</span>
    </span>
  );
}

export const Kbd = ({ k }: { k: string }) => (
  <span className="tk-kbd" dir="ltr">
    {k}
  </span>
);

export function Sec({ icon, children, count, tone = '' }: { icon: DeskIcon; children: ReactNode; count?: number; tone?: ChipTone }) {
  return (
    <div className="tk-sec">
      <Ico n={icon} cls="ico ico--sm" />
      {children}
      {count !== undefined && <span className={`tk-chip ${tone ? `tk-chip--${tone}` : ''} num`}>{count}</span>}
    </div>
  );
}

/** a frame button that is "off": aria-disabled (the frames' look) and no action */
export const off = (yes: boolean) => (yes ? { 'aria-disabled': true as const } : {});
