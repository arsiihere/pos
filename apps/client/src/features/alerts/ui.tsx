import { shareWords } from '../../i18n/line-qty';
import { dishesText, supplierRequestText, supplierTitle } from './labels';
import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { AlertFamily } from '@pos/domain';
import type { AlertCard, AlertLinkTarget, AlertLock, AlertView, RequestOutcome } from '@pos/events';
import { lateNow, withKitchenCard } from './kitchen-line';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { Resolution } from '../staff/api';
import { ShellContext } from '../staff/shell/hooks';
import { amountText, billChip, cardAmountText, closedText, discountOfTotalText, escalationDueAt, familyText, fromDayText, lateDishText, reasonText, stepTag, tableLabel, timeText, titleText } from './labels';
import { helpText03b, is03bKind, printSkipAction, readyTitle03b, servedTitle03b, type PrintSkipDismiss } from './labels-03b';
import { isSilent } from './sounds';
import type { AlertRow } from './store';
import { RequestFactsLine } from './request-facts';
import { topLayer } from '../native/back-key';

// 01d C01 / B01 / D01 building blocks in the Pulse staff layer (packages/ui-kit/components/pulse-staff.css),
// measured from the hand-off frames (docs/design/handoff/01d/design/*.dc.html). Status is icon + word + colour.

// ------------------------------------------------------------------------------------------------- icons

type Shape = { d: string } | { c: [number, number, number] } | { r: [number, number, number, number, number] };

const ICONS = {
  bell: [{ d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z' }, { d: 'M10 20.5a2 2 0 0 0 4 0' }],
  bellring: [
    { d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z' },
    { d: 'M10 20.5a2 2 0 0 0 4 0' },
    { d: 'M3 7.5a9 9 0 0 1 2.5-4' },
    { d: 'M21 7.5a9 9 0 0 0-2.5-4' },
  ],
  belloff: [{ d: 'M3 3l18 18' }, { d: 'M8.5 5.6A6 6 0 0 1 18 11v4' }, { d: 'M6 11v5.5L4.5 18h12' }, { d: 'M10 20.5a2 2 0 0 0 4 0' }],
  hand: [
    { d: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11' },
    { d: 'M11 10V4.5a1.5 1.5 0 0 1 3 0V11' },
    { d: 'M14 10.5V6a1.5 1.5 0 0 1 3 0v7.5c0 4-2.5 7-6.5 7-2.5 0-4-1-5.5-3l-2-3.2a1.5 1.5 0 0 1 2.4-1.8L8 15' },
  ],
  info: [{ c: [12, 12, 8.5] }, { d: 'M12 11v5' }, { d: 'M12 8v.01' }],
  chev: [{ d: 'M9 5l7 7-7 7' }],
  back: [{ d: 'M15 5l-7 7 7 7' }],
  down: [{ d: 'M5 9l7 7 7-7' }],
  x: [{ d: 'M6 6l12 12' }, { d: 'M18 6L6 18' }],
  check: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
  checkc: [{ c: [12, 12, 9] }, { d: 'M8 12.5l3 3 5-6' }],
  shield: [{ d: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z' }, { d: 'M9 12l2 2 4-4' }],
  tray: [{ d: 'M3.5 13.5l2.5-8h12l2.5 8V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z' }, { d: 'M3.5 13.5h5l1 2.5h5l1-2.5h5' }],
  pulse: [{ d: 'M3 12h4l2.5-6 5 12 2.5-6h4' }],
  wifi: [{ d: 'M2.5 8.5a14 14 0 0 1 19 0' }, { d: 'M5.5 12a9.5 9.5 0 0 1 13 0' }, { d: 'M8.5 15.5a5 5 0 0 1 7 0' }, { d: 'M12 19v.01' }],
  wifioff: [{ d: 'M3 3l18 18' }, { d: 'M8 8a5 5 0 0 0-1 9.9V18h10.5' }, { d: 'M11 6.2A5.5 5.5 0 0 1 17.6 10 4 4 0 0 1 20 17' }],
  undo: [{ d: 'M9 14.5L4 9.5l5-5' }, { d: 'M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11' }],
  user: [{ c: [12, 8.5, 4] }, { d: 'M4.5 20.5a7.5 7.5 0 0 1 15 0' }],
  userlock: [{ c: [9, 8, 3.5] }, { d: 'M3 20a6 6 0 0 1 12 0' }, { r: [15, 10, 6.5, 6, 1] }, { d: 'M16.5 10V8.5a1.8 1.8 0 0 1 3.5 0V10' }],
  team: [{ c: [12, 5.5, 2.5] }, { c: [6, 18.5, 2.5] }, { c: [18, 18.5, 2.5] }, { d: 'M12 8v4' }, { d: 'M6 16v-2h12v2' }],
  receipt: [{ d: 'M6 3h12v18l-3-2-3 2-3-2-3 2z' }, { d: 'M9 8h6' }, { d: 'M9 12h6' }, { d: 'M9 16h3' }],
  warn: [{ d: 'M12 3.5L2.5 20h19L12 3.5z' }, { d: 'M12 10v4.5' }, { d: 'M12 17.5v.01' }],
  clock: [{ c: [12, 12, 9] }, { d: 'M12 7v5l3.5 2' }],
  repeat: [{ d: 'M17 2.5l3 3-3 3' }, { d: 'M4 11v-1.5a4 4 0 0 1 4-4h12' }, { d: 'M7 21.5l-3-3 3-3' }, { d: 'M20 13v1.5a4 4 0 0 1-4 4H4' }],
  esc: [{ d: 'M7 17l5-5 5 5' }, { d: 'M7 11l5-5 5 5' }],
  eye: [{ d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' }, { c: [12, 12, 3] }],
  lock: [{ r: [5, 10.5, 14, 10, 2] }, { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' }],
  sync: [{ d: 'M20 11a8 8 0 0 0-14.3-4.6L4 8' }, { d: 'M4 4v4h4' }, { d: 'M4 13a8 8 0 0 0 14.3 4.6L20 16' }, { d: 'M20 20v-4h-4' }],
  signout: [{ d: 'M14 4h5v16h-5' }, { d: 'M10 8l-4 4 4 4' }, { d: 'M6 12h10' }],
  tablet: [{ r: [4, 3, 16, 18, 2] }, { d: 'M11 18h2' }],
  cash: [{ r: [3, 6, 18, 12, 2] }, { c: [12, 12, 2.8] }, { d: 'M6.5 9.5v.01M17.5 14.5v.01' }],
  pin: [{ d: 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z' }, { c: [12, 10, 2.5] }],
  send: [{ d: 'M4 12L20 4l-6 16-2.5-6.5z' }, { d: 'M11.5 13.5L20 4' }],
  // ⚠️ 12 v1.5 §8 Board: the rider lane's home mark on the time axis (the canvas's house shape)
  home: [{ d: 'M4 11l8-7 8 7' }, { d: 'M6 10v10h12V10' }],
  // 02b-TK L-CLIENT-6a (frames HomeKiosk, KeyboardMode, TileStates): search, phone orders, Top now, and the menu
  // tile's category placeholders (the menu has no photo field; owner: photos after the pilot)
  search: [{ c: [10.5, 10.5, 6.5] }, { d: 'M15.5 15.5L20.5 20.5' }],
  phone: [{ d: 'M5 4h3.5l1.5 4.5-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2 4.5 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z' }],
  star: [{ d: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z' }],
  pot: [{ d: 'M4 10h16v3a8 8 0 0 1-16 0z' }, { d: 'M2 10h2M20 10h2' }, { d: 'M9 6.5c0-1 1-1.5 1-2.5M13 6.5c0-1 1-1.5 1-2.5' }],
  bowl: [{ d: 'M3.5 11h17a8.5 8.5 0 0 1-17 0z' }, { d: 'M9 20h6' }, { d: 'M8 7.5c.8-1 .8-2 0-3M12 7.5c.8-1 .8-2 0-3M16 7.5c.8-1 .8-2 0-3' }],
  bread: [{ d: 'M5 18V11a7 4.5 0 0 1 14 0v7z' }, { d: 'M9 9.5l1 2M13 8.5l1 2M16 10l.8 1.6' }],
  cup: [{ d: 'M6 4h12l-1.5 16h-9z' }, { d: 'M6.6 9h10.8' }],
  flame: [{ d: 'M12 21a6.5 6.5 0 0 1-6.5-6.5c0-4 3-6 3.5-10 2.5 1.5 4 3.5 4.5 6 1-1 1.5-2 1.5-3.5 2 1.5 3.5 4.5 3.5 7.5A6.5 6.5 0 0 1 12 21z' }],
  leaf: [{ d: 'M5 19c0-8 5-14 15-14 0 10-6 15-14 15' }, { d: 'M5 19l8-8' }],
  tag: [{ d: 'M3.5 12.5V4h8.5l9 9-8.5 8.5z' }, { c: [8, 8.5, 1.5] }],
  note: [{ d: 'M6 3h9l4 4v14H6z' }, { d: 'M14.5 3v4.5H19' }, { d: 'M9 12h7M9 16h5' }],
  pause: [{ d: 'M9 5v14M15 5v14' }],
  bag: [{ d: 'M5 8h14l-1 13H6z' }, { d: 'M9 8V6.5a3 3 0 0 1 6 0V8' }],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICONS;

/** Icons that point along the reading direction; mirrored on Urdu pages (RTL). */
const DIRECTIONAL: ReadonlySet<IconName> = new Set(['chev', 'back']);

export function Ico({ name, className }: { name: IconName; className?: string }) {
  const shapes: Shape[] = ICONS[name];
  const classes = ['ico', DIRECTIONAL.has(name) ? 'ico--dir' : null, className ?? null].filter((c) => c !== null).join(' ');
  return (
    <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
      {shapes.map((s, i) =>
        'd' in s ? (
          <path key={i} d={s.d} />
        ) : 'c' in s ? (
          <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.c[2]} />
        ) : (
          <rect key={i} x={s.r[0]} y={s.r[1]} width={s.r[2]} height={s.r[3]} rx={s.r[4]} />
        ),
      )}
    </svg>
  );
}

// ------------------------------------------------------------------------------------------------- tones

export type Tone = 'danger' | 'info' | 'ok' | 'warn' | 'mute' | 'brand';

interface Toned {
  kind: string;
  family: AlertFamily;
  silent?: boolean | undefined;
  outcome?: RequestOutcome | null | undefined;
}

/** DQ4: urgent red, action blue, a request result by its outcome (AD-82), every other notice neutral. */
export function toneOf(a: Toned): Tone {
  if (isSilent(a)) return 'mute';
  if (a.family === 'urgent') return 'danger';
  if (a.family === 'action') return 'info';
  if (a.kind === 'request_result') return a.outcome === 'approved' ? 'ok' : a.outcome === 'rejected' ? 'danger' : 'mute';
  if (a.kind === 'pin_use_failed') return 'warn';
  return 'mute';
}

const FAMILY_ICON: Record<AlertFamily, IconName> = { urgent: 'bellring', action: 'hand', info: 'info' };

/** DQ4 family mark: icon + word, each family its own shape; the silent kind reads "Receipt". */
export function FamilyPill({ row }: { row: Toned }) {
  const quiet = isSilent(row);
  return (
    <span className={`fam fam--${quiet ? 'silent' : row.family}`}>
      <Ico name={quiet ? 'belloff' : FAMILY_ICON[row.family]} />
      {familyText(row.family, row)}
    </span>
  );
}

export function Tag({ tone, icon, children, className }: { tone: Tone; icon: IconName; children: ReactNode; className?: string }) {
  return (
    <span className={`atag c-${tone}${className === undefined ? '' : ` ${className}`}`}>
      <Ico name={icon} />
      {children}
    </span>
  );
}

interface Tagged extends Toned {
  step: number;
  escalation: boolean;
  /** ⚠️ 01d v1.3.12 DN-2 (B23): "Escalated" only once the escalation time has passed since the raise */
  raised_at?: number;
  from_business_day?: string | null | undefined;
  for_staff_name?: string | null | undefined;
  moved_to_name?: string | null | undefined;
}

/** C01 tags: step marker, earlier day, For / Moved, Read only. */
export function Tags({ row, readOnly = false }: { row: Tagged; readOnly?: boolean }) {
  // ⚠️ 01d v1.3.12 DN-2 (B23): re-render when the escalation tag becomes due
  // (the shell's hub-aligned clock where there is one: raised_at is hub time)
  const shell = useContext(ShellContext);
  const clockNow = () => shell?.clock?.nowMs() ?? Date.now();
  const [now, setNow] = useState(clockNow);
  const due = escalationDueAt(row, now);
  useEffect(() => {
    if (due === null) return;
    const id = setTimeout(() => setNow(clockNow()), Math.max(0, due - clockNow()));
    return () => clearTimeout(id);
  }, [due]);
  const step = stepTag(row, now);
  const day = fromDayText(row.from_business_day);
  return (
    <div className="ac__top">
      <FamilyPill row={row} />
      {step !== null && (
        <Tag tone={row.escalation ? 'danger' : 'warn'} icon={row.escalation ? 'esc' : 'repeat'}>
          {step}
        </Tag>
      )}
      {day !== null && (
        <Tag tone="mute" icon="clock">
          {day}
        </Tag>
      )}
      {row.for_staff_name != null && (
        <Tag tone="mute" icon="user">
          {fill(t('alerts.tag.for'), { name: row.for_staff_name })}
        </Tag>
      )}
      {row.moved_to_name != null && (
        <Tag tone="mute" icon="repeat">
          {fill(t('alerts.tag.moved'), { name: row.moved_to_name })}
        </Tag>
      )}
      {readOnly && (
        <Tag tone="mute" icon="eye">
          {t('alerts.tag.read_only')}
        </Tag>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- ring

const RING_STROKE: Record<number, number> = { 56: 5, 64: 5, 80: 5, 96: 5, 110: 6 };

export function Ring({
  size,
  pct,
  tone,
  label,
  children,
}: {
  size: 56 | 64 | 80 | 96 | 110;
  /** null: the track only (a notice's icon ring, frames InboxLead / BannerResult) */
  pct: number | null;
  tone: Tone;
  label?: string;
  children?: ReactNode;
}) {
  const stroke = pct === null ? 4 : (RING_STROKE[size] ?? 5);
  const c = size / 2;
  const r = c - stroke / 2;
  return (
    <span className={`ring ring--${size} c-${tone}`} {...(label === undefined ? {} : { role: 'img', 'aria-label': label })}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="trk" cx={c} cy={c} r={r} strokeWidth={stroke} />
        {pct !== null && (
          <circle className="val" cx={c} cy={c} r={r} pathLength={100} strokeWidth={stroke} strokeDasharray={`${Math.max(0, Math.min(100, pct)).toFixed(1)} 100`} />
        )}
      </svg>
      <span className="ring__in">{children}</span>
    </span>
  );
}

/** The waiting ring fills over this time (no escalation time is on the wire; proposed AD, unattended). */
export const RING_FULL_MS = 4 * 60_000;

/** C01 waiting ring: minutes inside, "1d" for an earlier business day; the family icon for a notice. */
export function WaitRing({ row, nowMs, size }: { row: AlertRow | RowLike; nowMs: number; size: 56 | 64 }) {
  const tone = toneOf(row);
  const earlier = row.from_business_day != null;
  const waited = Math.max(0, nowMs - row.raised_at);
  const minutes = Math.floor(waited / 60_000);
  if (row.family !== 'urgent' && !earlier) {
    return (
      <Ring size={size} pct={null} tone={tone}>
        <Ico name={FAMILY_ICON[row.family]} />
      </Ring>
    );
  }
  return (
    <Ring size={size} pct={earlier ? 100 : (waited / RING_FULL_MS) * 100} tone={tone} label={fill(t('alerts.waiting'), { n: String(minutes) })}>
      <span className={`wt c-${tone}`}>
        <b>{earlier ? fill(t('alerts.days'), { n: '1' }) : minutes}</b>
        {!earlier && <small>{t('alerts.min')}</small>}
      </span>
    </Ring>
  );
}

// ------------------------------------------------------------------------------------------------- rows

/** The fields C01 reads from any row shape (store row, requests-to-answer row). */
export interface RowLike extends Tagged {
  alert_id: string;
  lock: AlertLock;
  card?: AlertCard | undefined;
  raised_at: number;
  late?: AlertView['late'];
  /** ⚠️ 05 v1.0.76 QA17 NIT 28 */
  closed_at?: number | null | undefined;
  answers?: readonly string[] | null | undefined;
  state?: 'open' | 'closed' | undefined;
  close_reason?: AlertRow['close_reason'] | undefined;
  decision?: AlertRow['decision'] | undefined;
  by_name?: string | null | undefined;
  /** ⚠️ 01d v1.3.8 (Q10): why it closed (the frame's note) */
  close_note?: string | null | undefined;
  seen_by_me?: boolean | undefined;
  /** ⚠️ 14 v0.3 P-24: read now (requests-to-answer) */
  money?: Parameters<typeof supplierTitle>[0]['money'];
}

/** A request: it has answers, or is urgent (lock views carry no `answers`, AD-23). */
export function isRequest(row: { family: AlertFamily; answers?: readonly string[] | null | undefined }): boolean {
  return (row.answers?.length ?? 0) > 0 || row.family === 'urgent';
}

/** The table chip "T12" (or the table name, 01d v1.2.1 P-1) from the lock-safe display (empty for test alerts and warnings). */
export function tableOf(input: { kind?: string; lock: AlertLock; card?: AlertCard | undefined; target?: AlertLinkTarget | null | undefined }): string | null {
  // ⚠️ 03b v1.0.35 KQ21-7 (QA21-7): a kitchen notice's chip names every joined table, from this screen's own line
  const row = input.kind === undefined ? input : withKitchenCard({ ...input, kind: input.kind });
  // ⚠️ 05 v1.0.58 QA6-29 (R6-29): a parking order's card names its car — the lock-safe code is only "PARKING"; the card's
  // identifier ("PARKING LEA 4471 SEDAN") gives the plate ("LEA 4471"). A lock view keeps "PARKING".
  const code = (row.card ?? row.lock).table_code;
  const id = row.card?.details?.identifier;
  if (code === 'PARKING' && typeof id === 'string') {
    const plate = /^PARKING\s+(.+?)(?:\s+[A-Z]+)?$/.exec(id.trim())?.[1];
    if (plate !== undefined && plate !== '') return plate;
  }
  return tableLabel(code);
}

/**
 * ⚠️ 01d v1.3.25 DN-16a (DN-G26): the table chip a card, row or banner shows beside its title. A Ready whose title
 * already reads "G2 · 3 dishes" (labels-03b `readyTitle03b`) shows none, so the table is never named twice.
 */
export function chipOf(row: { kind: string; lock: AlertLock; card?: AlertCard | undefined }): string | null {
  // ⚠️ 03b v1.0.35 KQ21-27: a served card's title "Food handed to you · T8" names it too
  return readyTitle03b(row) !== null || servedTitle03b(row) !== null ? null : tableOf(row);
}

function requesterOf(row: { kind?: string; lock: AlertLock; card?: AlertCard | undefined }): string | null {
  // ⚠️ 05 v1.0.47 QA-28 (F32): a request_result carries the REQUEST's display (01d §3.10) — its requester is the
  // person reading it, so "from {requester}" would name the reader, never the answerer; no from line on a result
  if (row.kind === 'request_result') return null;
  const name = (row.card ?? row.lock).requester_name ?? null;
  return name === null || name === '' ? null : name;
}

/** "from <b>Hamza</b> · 2:02 PM" (C01 who line). */
export function FromLine({ row, utcOffsetMs, time = true, children }: { row: RowLike; utcOffsetMs: number; time?: boolean; children?: ReactNode }) {
  const name = requesterOf(row);
  const [before, after = ''] = t('alerts.from').split('{name}');
  // ⚠️ 05 v1.0.47 QA-28 (F32; 01d v1.3.15): a result names who answered (the hub's by_name), never the reader
  const by = row.kind === 'request_result' ? ((row as { by_name?: string | null }).by_name ?? null) : null;
  const [byBefore, byAfter = ''] = t('alerts.result_by').split('{name}');
  return (
    <div className="ac__who">
      {by !== null && by !== '' && (
        <>
          {byBefore}
          <b>{by}</b>
          {byAfter}
        </>
      )}
      {name !== null && (
        <>
          {before}
          <b>{name}</b>
          {after}
        </>
      )}
      {time && (
        <>
          {(name !== null || (by !== null && by !== '')) && ' · '}
          <span className="num">{timeText(row.raised_at, utcOffsetMs)}</span>
        </>
      )}
      {children}
    </div>
  );
}

/** C01 details, card only (§3.12): "Chicken Karahi — Full ×1 · “Customer changed mind”" (amount on the end). */
export function detailLine(card: AlertCard | undefined, withAmount: boolean): ReactNode | null {
  const d = card?.details;
  if (d === null || d === undefined) return null;
  const parts: ReactNode[] = [];
  // 03b v1.0.10 §3.5 step 5 (STAB-2): a ready card lists what is ready, "Seekh kebab ×2 · Naan ×4"
  // 02q §3.4 (QA P3-6): a guests' order that did not go says what it was, so that nobody asks them again
  if ((card?.kind_label_key === 'alert.ready_to_serve.card' || card?.kind_label_key === 'alert.guest_call.card') && d.lines !== undefined && d.lines.length > 0) {
    parts.push(<bdi key="l">{dishesText(d.lines)}</bdi>);
  }
  const late = lateDishText(d); // ⚠️ 03b v1.0.55 KR4-5
  if (late !== null) parts.push(<bdi key="late">{late}</bdi>);
  else if (d.item !== undefined) {
    parts.push(
      <bdi key="i">
        {shareWords(d.item)}
        {d.quantity !== undefined && (
          <>
            {' '}
            <span className="num">×{d.quantity}</span>
          </>
        )}
      </bdi>,
    );
  }
  // ⚠️ 05 v1.0.50 QD-13 (R3-20): a cash difference card shows what was counted and what should have been there
  if (card?.kind_label_key === 'alert.shift_variance.card' && d.counted_minor !== undefined && d.expected_minor !== undefined) {
    parts.push(
      <span key="ce" className="num num--line">
        {fill(t('alerts.counted_expected'), { counted: amountText(d.counted_minor), expected: amountText(d.expected_minor) })}
      </span>,
    );
  }
  // ⚠️ 01d v1.3.13 DN-4 (05 v1.0.41 DB-7): a discount card reads "Rs 286 off Rs 6,624 (4.3%)" (one line, no restyle)
  const ofTotal = discountOfTotalText(d);
  if (ofTotal !== null) parts.push(<span key="t" className="num num--line">{ofTotal}</span>);
  else if (withAmount && d.amount !== undefined) parts.push(<span key="a" className="num">{cardAmountText(d.amount, card)}</span>);
  // 02q §6.5 (QA P3-8): a guests' order says how many items; its reason is an allergy, so it is on the banner too
  const guests = card?.kind_label_key === 'alert.guest_order.card';
  if (guests && d.quantity !== undefined) parts.push(<span key="q">{fill(t('dn.t.items'), { n: String(d.quantity) })}</span>);
  // 02q B-1: "Water", "Card": what they want is the point of the card
  const wants = card?.kind_label_key === 'alert.guest_call.card';
  const reason = withAmount && !guests && !wants ? null : reasonText(d.reason, card);
  if (reason !== null) parts.push(<bdi key="r">“{reason}”</bdi>);
  if (parts.length === 0) return null;
  return parts.flatMap((p, i) => (i === 0 ? [p] : [' · ', p]));
}

// ⚠️ 05 v1.0.55 QA5-46 (R5-46): the one alert amount helper lives in labels.ts
export { amountText };

const activate = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
};

/**
 * 03c §6.12 (Q-53, Q-66, W0.6): what the open printer card's action needs from the signed-in page — the session's
 * `force-release-table-lock` Resolution, the page's one `createPrintSkipDismiss` of this session (its command_id reuse
 * and double-tap guard live in it, so it is never made per render) and the toast for an error text. No provider (lock
 * screens, the owner app): no Dismiss, the note only.
 */
export interface PrintSkipCtx {
  grant: Resolution | undefined;
  dismiss: PrintSkipDismiss;
  toast: (text: string) => void;
}
export const PrintSkipContext = createContext<PrintSkipCtx | null>(null);

/** 03b / 03c card extras (Q-66): the help line and the printer card's Dismiss / "Stays until day close". */
function Card03b({ row }: { row: RowLike }) {
  const ps = useContext(PrintSkipContext);
  const help = helpText03b(row);
  const act = printSkipAction(row, { open: row.state !== 'closed', grant: ps?.grant, denied: ps?.dismiss.denied() });
  if (help === null && act === null) return null;
  const dismiss = (e: MouseEvent) => {
    e.stopPropagation();
    if (ps === null) return;
    void ps.dismiss.dismiss(row.alert_id).then((o) => {
      if (!o.ok && o.text !== undefined) ps.toast(o.text);
    });
  };
  return (
    <>
      {help !== null && <div className="ac__det">{help}</div>}
      {act?.kind === 'stays' && <div className="ac__det">{act.label}</div>}
      {act?.kind === 'dismiss' && (
        <button type="button" className="btn" onClick={dismiss} onKeyDown={(e) => e.stopPropagation()}>
          {act.label}
        </button>
      )}
    </>
  );
}

/** C01 open card (.ac): open requests and action alerts. The whole card is the tap target. */
export function OpenCard({
  row: sent,
  nowMs,
  utcOffsetMs,
  readOnly = false,
  onOpen,
}: {
  row: RowLike;
  nowMs: number;
  utcOffsetMs: number;
  readOnly?: boolean;
  onOpen: () => void;
}) {
  const row = lateNow(sent, nowMs); // ⚠️ 03b v1.0.55 KR4-5: a late dish's minutes count on
  const tone = toneOf(row);
  const fresh = row.seen_by_me === false;
  const title = titleText(row);
  // ⚠️ 05 v1.0.50 QD-13 (R3-20): every request card names its bill — the table, else the bill's identifier when the
  // title does not already say it (a void on "Token 6" read only "Void request")
  const bill = billChip(row.card ?? row.lock);
  // ⚠️ 05 v1.0.76 QA17 NIT 25: a token's card has its chip like every other card ("Token 8"), its title then without it
  const table = readyTitle03b(row) !== null || servedTitle03b(row) !== null ? null : (tableOf(row) ?? bill);
  const shown = table !== null && table === bill && tableOf(row) === null ? title.split(' · ').filter((part) => part !== bill).join(' · ') || title : title;
  const amount = row.card?.details?.amount;
  const det = row.money?.supplier !== undefined ? <bdi>{row.money.supplier.name}</bdi> : detailLine(row.card, false);
  return (
    <article
      className={`ac c-${tone}${fresh ? ' is-new' : ''}${readOnly ? ' is-ro' : ''}`}
      tabIndex={0}
      role="button"
      onClick={onOpen}
      onKeyDown={activate(onOpen)}
      data-alert={row.alert_id}
    >
      {fresh && <span className="ac__new" aria-label={t('alerts.new')} />}
      <div className="ac__lead">
        <WaitRing row={row} nowMs={nowMs} size={64} />
      </div>
      <div className="ac__body">
        <Tags row={row} readOnly={readOnly} />
        <div className="ac__title">
          {table !== null && <span className="tcode tcode--sm">{table}</span>}
          <b>{shown}</b>
        </div>
        <FromLine row={row} utcOffsetMs={utcOffsetMs} />
        {det !== null && <div className="ac__det">{det}</div>}
        {/* ⚠️ 05 v1.0.65 QA10-3 / QA10-4 (R10-3, R10-4): the request's facts, the one line the phone and the desk show */}
        {/* ⚠️ 05 v1.0.79 QA18-19: the detail line already quotes the reason — the facts line never repeats it */}
        {row.state !== 'closed' && <RequestFactsLine alert_id={row.alert_id} kind={row.kind} amount_minor={amount} className="ac__det" noReason={reasonText(row.card?.details?.reason, row.card) !== null} />}
        <Card03b row={row} />
      </div>
      <div className="ac__end">
        {amount !== undefined && <span className="ac__amt num">{cardAmountText(amount, row.card)}</span>}
        {readOnly ? (
          <span className="ac__chev">
            <Ico name="chev" />
          </span>
        ) : (
          <span className={`btn btn--tone c-${tone}`} aria-hidden="true">
            {t('alerts.answer')}
            <Ico name="chev" />
          </span>
        )}
      </div>
    </article>
  );
}

const ROW_ICON: Record<string, IconName> = {
  test_alert: 'pulse',
  approval_receipt: 'receipt',
  pin_use_failed: 'lock',
  answered_on_requester_device: 'userlock',
  no_approver: 'warn',
};

function resultIcon(row: RowLike): IconName {
  if (row.close_reason === 'withdrawn') return 'undo';
  if (row.decision === 'reject' || row.decision === 'decline') return 'x';
  return 'check';
}

/** C01 row (.ar): notices, receipts and closed alerts. Closed rows are grey with their result line. */
export function RowCard({ row, utcOffsetMs, onOpen, className }: { row: RowLike; utcOffsetMs: number; onOpen: () => void; className?: string }) {
  const tone = toneOf(row);
  const closed = row.state === 'closed';
  const fresh = !closed && row.seen_by_me === false;
  const table = chipOf(row);
  const resultTone = row.kind === 'request_result' ? toneOf(row) : tone;
  const name = requesterOf(row);
  const det = detailLine(row.card, true);
  const [before, after = ''] = t('alerts.from').split('{name}');
  return (
    <button
      type="button"
      className={`ar c-${tone}${fresh ? ' is-new' : ''}${closed ? ' is-closed' : ''}${className === undefined ? '' : ` ${className}`}`}
      onClick={onOpen}
      data-alert={row.alert_id}
    >
      <span className={`ar__ic c-${resultTone}`}>
        {row.kind === 'request_result' ? (
          <Ico name={row.outcome === 'rejected' ? 'x' : row.outcome === 'withdrawn' ? 'undo' : 'checkc'} />
        ) : table !== null && ROW_ICON[row.kind] === undefined ? (
          <span className="num">{table}</span>
        ) : (
          <Ico name={ROW_ICON[row.kind] ?? (isRequest(row) ? 'bellring' : 'info')} />
        )}
      </span>
      <span className="ar__m">
        <span className="ar__t">
          <FamilyPill row={row} />
          {/* ⚠️ 14 v0.3 P-24 (08e P7-28): a supplier's payment in the list says whom it is for and how much */}
          <span>{row.kind !== 'request_result' && row.card !== undefined && row.money?.supplier !== undefined ? supplierRequestText(row.money.direction, row.money.supplier.name, row.card.details?.amount) : titleText(row)}</span>
        </span>
        <span className="ar__s">
          {/* 03b W0.6 (Q-66): the 03b / 03c kinds are action alerts with a closed line of their own (A5) */}
          {closed && (isRequest(row) || is03bKind(row.kind)) ? (
            <span className="ar__res">
              <Ico name={resultIcon(row)} />
              {closedText({ close_reason: row.close_reason ?? null, decision: row.decision ?? undefined, by_name: row.by_name, kind: row.kind, problem: row.card?.details?.problem, note: row.close_note }, utcOffsetMs)}
            </span>
          ) : det !== null ? (
            <>
              {table !== null && (
                <>
                  <span className="num">{table}</span> ·{' '}
                </>
              )}
              {det}
            </>
          ) : name !== null ? (
            <>
              {before}
              <b>{name}</b>
              {after}
            </>
          ) : (
            (row.card ?? row.lock).device_name ?? ''
          )}
        </span>
      </span>
      <span className="ar__e">
        {/* ⚠️ 05 v1.0.76 QA17 NIT 28: a closed request reads its answer's time ("Approved by Imran 3:56"), not the ask's */}
        <span className="num">{timeText(closed && row.closed_at != null ? row.closed_at : row.raised_at, utcOffsetMs)}</span>
        <Ico name="chev" />
      </span>
    </button>
  );
}

// ------------------------------------------------------------------------------------------------- dialog

/**
 * D01 / D04 layer (.scrim + .dlg): a centred dialog, or a bottom sheet on portrait and the phone. Rendered inside
 * the .pu root (the kit's rules apply only there). Escape closes; focus moves into the dialog and back after.
 */
export function Dialog({
  sheet,
  labelledBy,
  onClose,
  children,
  className,
}: {
  sheet: boolean;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // a step inside (the PIN pad) may already have taken the focus
    if (!ref.current?.contains(document.activeElement)) focusables(ref.current)[0]?.focus();
    // Escape closes wherever the focus is while the dialog is open
    const onKey = (e: globalThis.KeyboardEvent) => {
      // ⚠️ 05b v1.0.2 TB-1 (QA25T-2): only the top open layer closes (Escape and Android Back), never a dialog under it
      if (e.key === 'Escape' && (ref.current === null || topLayer(document) === ref.current)) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.({ preventScroll: true }); // back to where the person was, never to another end of the page (08e QA P8B-42)
    };
  }, []);
  // focus trap: Tab and Shift+Tab cycle inside the dialog
  const trap = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const items = focusables(ref.current);
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const at = document.activeElement;
    if (e.shiftKey && (at === first || !ref.current?.contains(at))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (at === last || !ref.current?.contains(at))) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <div className={`scrim${sheet ? ' scrim--sheet' : ''}`} onKeyDown={trap}>
      <div ref={ref} className={`dlg${className === undefined ? '' : ` ${className}`}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {sheet && <span className="dlg__grip" />}
        {children}
      </div>
    </div>
  );
}

function focusables(root: HTMLElement | null): HTMLElement[] {
  if (root === null) return [];
  return [...root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), [tabindex="0"]')];
}

export function CloseX({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className="btn btn--icon dlg__x" aria-label={t('common.close')} onClick={onClose}>
      <Ico name="x" />
    </button>
  );
}

/** One-line message in a dialog (B03 / B04): danger or warn tint, icon + words. */
export function Msg({ tone, icon, text }: { tone: Tone; icon: IconName; text: string }) {
  return (
    <div className={`msg c-${tone}`} role="alert">
      <Ico name={icon} />
      <span>{text}</span>
    </div>
  );
}

/** The person's initial for the .av tiles. */
export function initial(name: string): string {
  return [...name.trim()][0]?.toUpperCase() ?? '?';
}
