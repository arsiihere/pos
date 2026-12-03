import type { TableState } from '@pos/domain';
import type { ReactNode } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { MapPerson, MapTile } from '../contracts';
import { minutesOpen, minutesSince, tileName } from './filters';

// ⚠️ 02a-DINE DN-2, DN-3 (lane U1a; frames Floor*, FloorRush*, FloorKiosk; handoff pulse-dine.css `dn-t`): the floor
// tile — the code big (LTR), guests, state = icon + word + colour, ONE number from what the hub sends today (Bill
// asked minutes, "No order · n min", minutes seated, n seats on a free table, Late n min from my own slip rows), the
// holder's full name ("You" / "Owais"), never one letter. A free table is a solid white tile with "n seats". A merged
// party is one wide tile (DN-G15). No ring. Marks in words: Waiting to send, Call sent, Reopened, Check bill printed.

const P: Record<string, ReactNode> = {
  free: (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  seated: (
    <>
      <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 6.5" />
      <path d="M18 14a6 6 0 0 1 3.5 6" />
    </>
  ),
  ordered: <path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 2 1 3 3 3 5" />,
  eating: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  bill: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6" />
      <path d="M9 12h6" />
    </>
  ),
  clean: (
    <>
      <path d="M14 4l-4 9" />
      <path d="M6 13h8l2 7H4z" />
    </>
  ),
  late: (
    <>
      <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  person: (
    <>
      <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  send: <path d="M3 12l18-8-7 17-3-7z" />,
  call: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  reopen: (
    <>
      <path d="M4 12a8 8 0 0 1 13.7-5.7" />
      <path d="M18 3v4h-4" />
      <path d="M20 12a8 8 0 0 1-13.7 5.7" />
      <path d="M6 21v-4h4" />
    </>
  ),
  printer: (
    <>
      <path d="M7 9V3.5h10V9" />
      <rect x="3.5" y="9" width="17" height="8" rx="2" />
      <path d="M7 14h10v6.5H7z" />
    </>
  ),
  archive: (
    <>
      <path d="M4 7h16v3H4z" />
      <path d="M5.5 10v9h13v-9" />
      <path d="M10 14h4" />
    </>
  ),
  dense: (
    <>
      <path d="M4 4h4v4H4z" />
      <path d="M10 4h4v4h-4z" />
      <path d="M16 4h4v4h-4z" />
      <path d="M4 10h4v4H4z" />
      <path d="M10 10h4v4h-4z" />
      <path d="M16 10h4v4h-4z" />
      <path d="M4 16h4v4H4z" />
      <path d="M10 16h4v4h-4z" />
      <path d="M16 16h4v4h-4z" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  wifioff: (
    <>
      <path d="M2.5 8.5a14 14 0 0 1 6-3" />
      <path d="M15.5 5.7a14 14 0 0 1 6 2.8" />
      <path d="M8.5 15.5a5 5 0 0 1 7 0" />
      <path d="M12 19v.01" />
      <path d="M3 3l18 18" />
    </>
  ),
  chev: <path d="M9 5l7 7-7 7" />,
};

export type DnIconName = keyof typeof P;

export function DnIco({ name }: { name: DnIconName }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      {P[name]}
    </svg>
  );
}

/** The tile / legend tone of a hub state (`dn-t--<tone>`). */
export const DN_TONE: Record<TableState, 'free' | 'seated' | 'ordered' | 'eating' | 'bill' | 'clean'> = {
  FREE: 'free',
  SEATED: 'seated',
  ORDERED: 'ordered',
  FOOD_ON_TABLE: 'eating',
  BILL_REQUESTED: 'bill',
  NEEDS_CLEANING: 'clean',
};

/** The state word (handoff `st.*`): Cooking for ORDERED, Bill asked for BILL_REQUESTED. */
export const DN_WORD = {
  FREE: 'dn.st.free',
  SEATED: 'dn.st.seated',
  ORDERED: 'dn.st.ordered',
  FOOD_ON_TABLE: 'dn.st.eating',
  BILL_REQUESTED: 'dn.st.bill',
  NEEDS_CLEANING: 'dn.st.clean',
} as const satisfies Record<TableState, string>;

export interface FloorTileProps {
  tile: MapTile;
  staffId: string | null;
  /** hub clock */
  nowMs: number;
  /** late (Q-17, my own slip rows): minutes, or null when the row carries none; undefined = not late */
  late?: number | null | undefined;
  /** 02b's queue holds a command for this table */
  waiting?: boolean;
  /** Q-16: when this device sent a call (hub clock ms) */
  callSentAt?: number | null | undefined;
  /** Q-25: the zone heading's assignee (null = the heading names none); undefined = not in a zone section */
  zoneAssignee?: MapPerson | null | undefined;
  onTap(tile: MapTile): void;
}

/** The one number of the tile: its label (small, may be null) and its value. Null = the tile shows no number. */
export function tileNumber(tile: MapTile, nowMs: number, late: number | null | undefined): { label: string | null; value: string } | null {
  const min = (n: number) => fill(t('dn.t.min'), { n: String(n) });
  if (late !== undefined) return late === null ? null : { label: t('dn.t.late'), value: min(late) };
  switch (tile.state) {
    case 'FREE':
      return tile.seats === null ? null : { label: null, value: fill(t('dn.t.seats'), { n: String(tile.seats) }) };
    case 'BILL_REQUESTED':
      return tile.bill_requested_at === null ? null : { label: t('dn.t.bill'), value: min(minutesSince(tile.bill_requested_at, nowMs)) };
    case 'SEATED': {
      const m = minutesOpen(tile, nowMs);
      return m === null ? null : { label: t('dn.t.no_order_s'), value: min(m) };
    }
    case 'ORDERED':
    case 'FOOD_ON_TABLE': {
      const m = minutesOpen(tile, nowMs);
      return m === null ? null : { label: null, value: min(m) };
    }
    case 'NEEDS_CLEANING':
      return null;
  }
}

/** The tile's person line: someone else ordering on it (their lock), else the holder ("You" / the full name). */
export function tileWho(tile: MapTile, staffId: string | null): { text: string; me: boolean; lock: boolean } | null {
  if (tile.lock !== null && !tile.lock.mine && tile.lock.staff_id !== staffId) return { text: fill(t('dn.t.ordering'), { name: tile.lock.name ?? '' }), me: false, lock: true };
  if (tile.holder === null) return null;
  if (tile.holder.staff_id === staffId) return { text: t('dn.t.you'), me: true, lock: false };
  return { text: tile.holder.name ?? '', me: false, lock: false };
}

/** Q-25 (owner ruling 6 on the U1a report): a FREE table's assignee, muted ("for Bilal" / "for you"); null = none. */
export function tileFor(tile: MapTile, staffId: string | null): string | null {
  if (tile.state !== 'FREE' || tile.assignee === null) return null;
  return tile.assignee.staff_id === staffId ? t('dn.t.for_you') : fill(t('dn.t.for'), { name: tile.assignee.name ?? '' });
}

/** Q-25: the hollow assignee avatar on a taken table — its assignee is not the holder, or differs from the zone
 *  heading's (no name there counts as differing). */
export function tileHollow(tile: MapTile, zoneAssignee: MapPerson | null | undefined): MapPerson | null {
  const a = tile.assignee;
  if (tile.state === 'FREE' || a === null) return null;
  if (tile.holder !== null && a.staff_id !== tile.holder.staff_id) return a;
  if (tile.holder === null && zoneAssignee !== undefined && zoneAssignee?.staff_id !== a.staff_id) return a;
  return null;
}

const initialOf = (p: MapPerson) => (p.name ?? '?').trim().charAt(0).toUpperCase() || '?';

/** Splits "6 min" around its number, so the number renders LTR and isolated in either language. */
function NumText({ text }: { text: string }) {
  const parts = text.split(/(\d+)/);
  return (
    <>
      {parts.map((p, i) =>
        /^\d+$/.test(p) ? (
          <span key={i} className="num" dir="ltr">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

export function FloorTile({ tile, staffId, nowMs, late, waiting = false, callSentAt = null, zoneAssignee, onTap }: FloorTileProps) {
  const tone = DN_TONE[tile.state];
  const isLate = late !== undefined;
  const name = tileName(tile);
  const word = isLate ? t('dn.st.late') : t(DN_WORD[tile.state]);
  const number = tileNumber(tile, nowMs, late);
  const who = tileWho(tile, staffId);
  const wide = tile.joined_table_names.length > 1;
  const reopened = tile.reopened === true;
  const printed = tile.check_printed_at !== undefined && tile.check_printed_at !== null;
  const guests = tile.state === 'FREE' ? null : tile.party_size;
  const forWho = tileFor(tile, staffId);
  const hollow = tileHollow(tile, zoneAssignee);
  const hollowText = hollow === null ? null : hollow.staff_id === staffId ? t('dn.t.for_you') : fill(t('dn.t.for'), { name: hollow.name ?? '' });
  const classes = ['dn-t', `dn-t--${tone}`, isLate ? 'dn-t--late' : null, wide ? 'dn-t--wide' : null].filter((c) => c !== null).join(' ');
  const callMin = callSentAt === null ? null : Math.max(0, Math.floor((nowMs - callSentAt) / 60_000));
  const marks: Array<{ key: string; icon: DnIconName; text: string; tone: string }> = [];
  if (waiting) marks.push({ key: 'q', icon: 'send', text: t('tables.flag.waiting_to_send'), tone: 'dn-t__mark--q' });
  if (callMin !== null) marks.push({ key: 'call', icon: 'call', text: fill(t('tables.flag.call_sent'), { n: String(callMin) }), tone: '' });
  if (reopened) marks.push({ key: 'reopen', icon: 'reopen', text: t('tables.mark.reopened'), tone: 'dn-t__mark--info' });
  if (printed) marks.push({ key: 'printed', icon: 'printer', text: t('tables.mark.check_printed'), tone: 'dn-t__mark--ok' });
  if (tile.archived) marks.push({ key: 'arch', icon: 'archive', text: t('tables.flag.archived'), tone: '' });

  // the accessible name starts with the code and a comma (the e2e and the deep links find a tile by it)
  const label = [name, word, number === null ? null : [number.label, number.value].filter((x) => x !== null).join(' '), guests === null ? null : String(guests), who?.text ?? null, hollowText, forWho, ...marks.map((x) => x.text)]
    .filter((x): x is string => x !== null && x !== '')
    .join(', ');

  return (
    <button type="button" className={classes} dir="ltr" aria-label={label} data-table={tile.table_id} {...(tile.archived ? { 'data-archived': '' } : {})} onClick={() => onTap(tile)}>
      <span className="dn-t__top">
        <span className="dn-t__code">{name}</span>
        {guests !== null && (
          <span className="dn-t__g">
            <DnIco name="seated" />
            <span className="num" dir="ltr">
              {guests}
            </span>
          </span>
        )}
      </span>
      <span className="dn-t__st">
        <DnIco name={isLate ? 'late' : tone} />
        <span>{word}</span>
      </span>
      {number !== null && (
        <span className="dn-t__n">
          {number.label !== null && <small>{number.label}</small>}
          <NumText text={number.value} />
        </span>
      )}
      {marks.length > 0 && (
        <span className="dn-t__marks">
          {marks.map((x) => (
            <span key={x.key} className={`dn-t__mark ${x.tone}`.trim()}>
              <DnIco name={x.icon} />
              {x.text}
            </span>
          ))}
        </span>
      )}
      {who !== null && (
        <span className={`dn-t__who${who.me ? ' is-me' : ''}`}>
          <DnIco name={who.lock ? 'lock' : 'person'} />
          <bdi>{who.text}</bdi>
          {hollow !== null && (
            <span className="dn-av dn-av--as" title={hollow.name ?? ''} aria-hidden="true">
              {initialOf(hollow)}
            </span>
          )}
        </span>
      )}
      {forWho !== null && (
        <span className="dn-t__for">
          <bdi>{forWho}</bdi>
        </span>
      )}
    </button>
  );
}
