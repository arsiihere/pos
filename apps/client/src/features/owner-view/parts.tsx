import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { t, type MessageKey } from '../../i18n';
import { TText } from '../desk/i18n';
import { amount, money, type Delta } from './format';

// 07 v0.9.3 §8 UX rules, shared parts of the owner-view screens. Money, times, names and tokens sit in an isolated LTR
// span (<Ltr>), so an Urdu sentence never reorders them. Status is never colour alone: every tone has a word or an
// arrow beside it. No inline style (lint #79): a bar's length is a CSS variable set on the element.

/** An isolated left-to-right run (a number, a time, a name, a token). */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={`ov-ltr${className === undefined ? '' : ` ${className}`}`}>
      {children}
    </bdi>
  );
}

export const Rs = ({ minor }: { minor: number }) => <Ltr className="ov-money">{money(minor)}</Ltr>;
export const Amt = ({ minor }: { minor: number }) => <Ltr className="ov-money">{amount(minor)}</Ltr>;

/** A shared-table string whose {slots} are nodes (the desk's TText). */
export function Tx({ k, v = {} }: { k: MessageKey; v?: Record<string, ReactNode> }) {
  return <TText k={k} v={v} />;
}

/** "—" with the reason it is missing (§8: never a bare blank, never 0). */
export function Missing({ reason }: { reason: string }) {
  return (
    <span className="ov-missing">
      <span aria-hidden="true">—</span> <span className="ov-missing__why">{reason.replace(/^—\s*/, '')}</span>
    </span>
  );
}

/** The arrow and the word travel with the colour (never colour alone). */
export function DeltaChip({ d, children }: { d: Delta; children?: ReactNode }) {
  const arrow = d.dir === 'up' ? '↑' : d.dir === 'down' ? '↓' : '=';
  return (
    <span className={`ov-delta ov-delta--${d.dir}`} data-delta={d.dir}>
      <span aria-hidden="true">{arrow}</span> {children ?? (d.dir === 'same' ? t('owner_view.delta.same') : <Ltr>{`${d.p}%`}</Ltr>)}
    </span>
  );
}

export function Card({
  title,
  aside,
  className,
  name,
  children,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  className?: string;
  name?: string;
  children: ReactNode;
}) {
  return (
    <section className={`ov-card${className === undefined ? '' : ` ${className}`}`} data-card={name}>
      {(title !== undefined || aside !== undefined) && (
        <header className="ov-card__h">
          {title !== undefined && <h2>{title}</h2>}
          {aside !== undefined && <small>{aside}</small>}
        </header>
      )}
      {children}
    </section>
  );
}

/** A horizontal bar `share` (0–1) long; logical size, so it mirrors in Urdu. */
export function Bar({ share, tone = 'hero' }: { share: number; tone?: 'hero' | 'accent' | 'muted' }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    ref.current?.style.setProperty('--w', `${Math.max(0, Math.min(1, share)) * 100}%`);
  }, [share]);
  return (
    <span className={`ov-bar ov-bar--${tone}`} aria-hidden="true">
      <span ref={ref} className="ov-bar__fill" />
    </span>
  );
}

export function Tile({ icon, tone = 'plain' }: { icon: IconName; tone?: 'plain' | 'urgent' }) {
  return (
    <span className={`ov-tile${tone === 'urgent' ? ' ov-tile--urgent' : ''}`} aria-hidden="true">
      <Icon name={icon} />
    </span>
  );
}

/** A label: value row. */
export function Kv({ label, children, name }: { label: ReactNode; children: ReactNode; name?: string }) {
  return (
    <div className="ov-kv" data-row={name}>
      <span className="ov-kv__l">{label}</span>
      <span className="ov-kv__v">{children}</span>
    </div>
  );
}
