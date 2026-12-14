import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { language, t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { TText } from '../desk/i18n';
import type { OwnerViewHead } from '@pos/domain';
import { amount, clock, dataAt, money, type Delta } from './format';

// 07 v0.9.3 §8 UX rules, shared parts of the owner-view screens. Money, times, names and tokens sit in an isolated LTR
// span (<Ltr>), so an Urdu sentence never reorders them. Status is never colour alone: every tone has a word or an
// arrow beside it. No inline style (lint #79): a bar's length is a CSS variable set on the element.

/** An isolated left-to-right run (a number, a time, a name, a token). */
export function Ltr({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <bdi dir="ltr" className={`ov-ltr${className === undefined ? '' : ` ${className}`}`}>
      {/* Q-8 (v0.9.7 §21): in Urdu the isolate also travels in the text (U+2068 … U+2069), as fill() does, so a copy, a
          screen reader or a text check sees it */}
      {language() === 'ur' ? '\u2068' : null}
      {children}
      {language() === 'ur' ? '\u2069' : null}
    </bdi>
  );
}

export const Rs = ({ minor }: { minor: number }) => <Ltr className="ov-money">{money(minor)}</Ltr>;
export const Amt = ({ minor }: { minor: number }) => <Ltr className="ov-money">{amount(minor)}</Ltr>;

/** A shared-table string whose {slots} are nodes (the desk's TText). */
export function Tx({ k, v = {} }: { k: MessageKey; v?: Record<string, ReactNode> }) {
  return <TText k={k} v={v} />;
}

/** Q07-73 (v0.9.7 §21): "Includes tax … and service charge …"; a service charge of Rs 0 over what is shown is left out. */
export function SalesHelp({ tax, sc }: { tax: number; sc: number }) {
  return sc === 0 ? <Tx k="owner_view.sales_help_tax" v={{ tax: <Rs minor={tax} /> }} /> : <Tx k="owner_view.sales_help" v={{ tax: <Rs minor={tax} />, sc: <Rs minor={sc} /> }} />;
}

/** "—" with the reason it is missing (§8: never a bare blank, never 0). */
export function Missing({ reason }: { reason: string }) {
  return (
    <span className="ov-missing">
      <span aria-hidden="true">—</span> <span className="ov-missing__why">{reason.replace(/^—\s*/, '')}</span>
    </span>
  );
}

/** The arrow and the word travel with the colour (never colour alone). `lowerIsGood` (Q07-35): leakage below its
 * usual is good news — the arrow keeps the direction, the tone says good or bad. */
export function DeltaChip({ d, children, lowerIsGood = false }: { d: Delta; children?: ReactNode; lowerIsGood?: boolean }) {
  const arrow = d.dir === 'up' ? '↑' : d.dir === 'down' ? '↓' : '=';
  const tone = d.dir === 'same' ? 'same' : (d.dir === 'up') !== lowerIsGood ? 'good' : 'bad';
  return (
    <span className={`ov-delta ov-delta--${tone}`} data-delta={d.dir} data-tone={tone}>
      <span aria-hidden="true">{arrow}</span> {children ?? (d.dir === 'same' ? t('owner_view.delta.same') : <Ltr>{`${d.p}%`}</Ltr>)}
    </span>
  );
}

export function Card({
  title,
  aside,
  className,
  name,
  landed = false,
  children,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  className?: string;
  name?: string;
  /** Q07-4: a Needs-your-eye rule with no ref landed here: highlight and scroll to it. */
  landed?: boolean;
  children: ReactNode;
}) {
  const ref = useLanding(landed);
  const cls = `ov-card${className === undefined ? '' : ` ${className}`}${landed ? ' is-hl' : ''}`;
  return (
    <section ref={ref} className={cls} data-card={name} data-landed-section={landed ? '' : undefined}>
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

/** §6.1: the hub hasn't built the doc(s) yet — "Preparing older days (N left)". */
export function BuildingCard({ left }: { left: number }) {
  return (
    <section className="ov-card ov-building" role="status" data-state="building">
      <h2>{fill(t('owner_view.building'), { n: String(left) })}</h2>
      <p>{fill(t('owner_view.building_body'), { n: String(left) })}</p>
      <span className="ov-progress" aria-hidden="true" />
    </section>
  );
}

/** §6.3: the branch has sent no day yet (cloud 404 BUSINESS_DAY_NOT_FOUND naming no session). A state, not an error. */
export function NoDataCard() {
  return (
    <section className="ov-card ov-building" role="status" data-state="no-data">
      <h2>{t('owner_view.no_data')}</h2>
      <p>{t('owner_view.no_data_body')}</p>
    </section>
  );
}

/** Q07-58 (v0.9.6 §20): brings `el` into view by scrolling its nearest scrolling box only, so the shell, the branch
 * header and the strip stay in place (scrollIntoView would also move every overflow-hidden ancestor). A page that
 * scrolls as a whole (no scrolling box) falls back to scrollIntoView. */
export function scrollInContent(el: HTMLElement, block: 'start' | 'center'): void {
  let box = el.parentElement;
  while (box !== null && box !== document.body) {
    const y = getComputedStyle(box).overflowY;
    if (y === 'auto' || y === 'scroll') break;
    box = box.parentElement;
  }
  // Q07-58 (v0.9.8 §22): the sticky block (header, strip, tabs) covers the top of the view: aim below it
  const top = el.closest('.ov-root')?.querySelector<HTMLElement>('[data-top]')?.getBoundingClientRect().height ?? 0;
  const r = el.getBoundingClientRect();
  if (box === null || box === document.body) {
    const y = window.scrollY + r.top - top - (block === 'center' ? Math.max(0, window.innerHeight - top - r.height) / 2 : 0);
    window.scrollTo?.({ top: Math.max(0, y) });
    return;
  }
  const b = box.getBoundingClientRect();
  box.scrollTop = box.scrollTop + (r.top - b.top - top) - (block === 'center' ? Math.max(0, b.height - top - r.height) / 2 : 0);
}

/** Q07-4: scrolls the landed section into view once, when it lands. */
export function useLanding<T extends HTMLElement>(landed: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (landed && ref.current !== null) scrollInContent(ref.current, 'start');
  }, [landed]);
  return ref;
}

type NotLive = NonNullable<OwnerViewHead['not_live']>;
const NOT_LIVE_BODY: Record<NotLive, MessageKey> = { hub_offline: 'owner_view.not_live.body', data_delayed: 'owner_view.not_live.body_delayed', needs_reset: 'owner_view.not_live.body_reset', hub_replaced: 'owner_view.not_live.body_reset' };
const NOT_LIVE_LINE: Record<NotLive, MessageKey> = { hub_offline: 'owner_view.not_live.offline', data_delayed: 'owner_view.not_live.delayed', needs_reset: 'owner_view.not_live.reset', hub_replaced: 'owner_view.not_live.replaced' };

/** v0.9.5 §19: Not live dims only figures of an open session; a closed day keeps its figures (accepted before). */
export const dimsOpen = (head: OwnerViewHead): boolean => head.not_live !== null && head.sessions.some((s) => !s.closed);

/** E15′ banner (Q07-45, v0.9.5 §19): on every view of the branch. "since" = last_push_at; figures "as of" the data. */
export function NotLiveBanner({ head }: { head: OwnerViewHead }) {
  if (head.not_live === null) return null;
  const offset = head.utc_offset_ms;
  return (
    <div className="ov-notlive" role="status" data-not-live={head.not_live}>
      <Icon name="wifi" />
      <div>
        {/* Q07-95 (v0.9.9 §23): data delayed is since the data time, the same on the card; the hub is on, so the body
            never says it is offline */}
        <b>{fill(t(NOT_LIVE_LINE[head.not_live]), { t: clock(head.not_live === 'data_delayed' ? dataAt(head) : (head.not_live_since ?? dataAt(head)), offset) })}</b>
        <span>{fill(t(NOT_LIVE_BODY[head.not_live]), { t: clock(dataAt(head), offset) })}</span>
      </div>
    </div>
  );
}
