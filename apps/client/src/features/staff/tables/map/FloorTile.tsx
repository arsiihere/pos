import type { TableState } from '@pos/domain';
import { isNobodys } from '../nobody';
import type { ReactNode } from 'react';
import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import type { MapPerson, MapTile } from '../contracts';
import { paidState, paidWordKey } from '../paid-state';
import { minutesOpen, minutesSince, tileLate, tileName } from './filters';

// ⚠️ 02a-DINE DN-2, DN-3 (lane U1a; frames Floor*, FloorRush*, FloorKiosk; handoff pulse-dine.css `dn-t`): the floor
// tile — the code big (LTR), guests, state = icon + word + colour, ONE number from what the hub sends today (Bill
// asked minutes, "No order · n min", minutes seated, n seats on a free table, Late n min from my own slip rows), the
// holder's full name ("You" / "Owais"), never one letter. A free table is a solid white tile with "n seats". A merged
// party is one wide tile (DN-G15). No ring. Marks in words: Waiting to send, Call sent, Reopened, Check bill printed.
// ⚠️ 02a v1.1.14 §8 DN-G3 (lane U1b, the hub's DN-3 tile fields): ONE state word + ONE number by priority — Late
// `late_min` → Food ready `ready_lines` → Paid · food coming (`food_pending`, "n items") → Bill asked minutes → Food
// `next_promise_ms` (clock time) → No order minutes (SEATED). Naan waiting = an amber flag while `held_orders > 0`.
// Late comes from `late_min` for every reader (Q-17's "my own slip rows" replaced).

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
  /** the branch's UTC offset (hub clock), for the Food time */
  utcOffsetMs?: number;
  /** 02b's queue holds a command for this table */
  waiting?: boolean;
  /** ⚠️ 02a v1.1.16 §8 (#91): queued commands for this table dropped as TABLE_SEATING_CHANGED ("1 not sent") */
  notSent?: number;
  /** ⚠️ 02a v1.1.23 DN-74: a restored unsent order of this table the sign-in did not open ("1 order not sent") */
  unsent?: boolean;
  /** ⚠️ 02b QA19-33: refused queued rounds of this table waiting for the waiter (with `unsent`: one "n orders not sent") */
  ordersNotSent?: number;
  /** ⚠️ 02a v1.1.33 DN-102 (QA25T-10): this person's held drafts of this table on this device ("{n} held", `heldByTable`) */
  held?: number;
  /** Q-16: when this device sent a call (hub clock ms) */
  callSentAt?: number | null | undefined;
  /** 02q C-6: phones that choose at this free table */
  choosing?: number;
  /** Q-25: the zone heading's assignee (null = the heading names none); undefined = not in a zone section */
  zoneAssignee?: MapPerson | null | undefined;
  onTap(tile: MapTile): void;
}

/** What the tile says, by priority (DN-G3): the face's kind, its state word key, and its one number. */
/** ⚠️ 02a v1.1.29 DN-86 (QA21-4): + `with_you` — food the Pass handed over, not served yet */
export type TileFaceKind = 'free' | 'late' | 'ready' | 'with_you' | 'food' | 'bill' | 'promise' | 'no_order' | 'open' | 'none';

export interface TileFace {
  kind: TileFaceKind;
  /** the state word (`dn.st.*`) */
  word: MessageKey;
  /** ⚠️ 02a v1.1.18 DN-47: the word's values ("Paid · {n} coming"); absent = none */
  vars?: Record<string, string>;
  /** the one number: its label (small, may be null) and its value; null = no number */
  number: { label: string | null; value: string } | null;
  /** an amber "Naan waiting" flag: ⚠️ 02a v1.1.17 DN-32 only a naan-after-karahi round (02b v1.0.45 DN-B38) */
  naan: boolean;
  /** ⚠️ 02a v1.1.17 DN-32 (QA2 D2-7): a held round waits ("Held"; "Naan waiting" when `naan`) */
  held: boolean;
  /** ⚠️ 02a v1.1.21 DN-67 (QA15 NIT): the bill is paid but Late / Ready leads the face — a "Paid" chip; absent = not */
  paid?: true;
}

/** ⚠️ 02a v1.1.33 DN-102 (QA25T-10): the floor's held mark, both tile layouts — "{n} held" */
export const heldMarkText = (n: number): string => fill(t('dn.t.held_n'), { n: String(n) });

/** ⚠️ 02a v1.1.29 DN-86: "serve now", or the rounds still cooking ("1 round cooking") */
export const withYouText = (cooking: number): string =>
  cooking <= 0 ? t('dn.t.serve_now') : cooking === 1 ? t('dn.t.round_cooking') : fill(t('dn.t.rounds_cooking'), { n: String(cooking) });

/** ⚠️ 02a v1.1.32 DN-97 (QA24-4): THE face's words — its state word with its values ("Paid · 3 coming"), for the floor
 *  tile, the sheet header, the Join picker (was `t(face.word)` there: "Paid · {n} coming" unfilled) */
export const faceText = (face: Pick<TileFace, 'word' | 'vars'>): string => (face.vars === undefined ? t(face.word) : fill(t(face.word), face.vars));

/** ⚠️ 02a v1.1.32 DN-97: a With you face as one line — "With you · serve now" (the tile's word + its number), the Needs-you row */
export const withYouRowText = (cooking: number): string => `${t('dn.st.with_you')} · ${withYouText(cooking)}`;

/**
 * 02a v1.1.14 §8 DN-G3: one state word + one number, by priority. ⚠️ 02a v1.1.29 DN-86 (QA21-4): THE table state — the
 * floor tile, the table sheet's header chip and its promise box (u3-model `promiseBox`) all read this one function.
 */
export function tileFace(tile: MapTile, nowMs: number, utcOffsetMs = 0): TileFace {
  const min = (n: number) => fill(t('dn.t.min'), { n: String(n) });
  const held = tile.state !== 'FREE' && (tile.held_orders ?? 0) > 0;
  const naan = held && (tile.naan_held_orders ?? 0) > 0;
  const face = (kind: TileFaceKind, word: MessageKey, number: TileFace['number']): TileFace => ({ kind, word, number, naan, held });
  if (tile.state === 'FREE') return face('free', 'dn.st.free', tile.seats === null ? null : { label: null, value: fill(t('dn.t.seats'), { n: String(tile.seats) }) });
  // ⚠️ 02a v1.1.18 DN-47 (QA12-1): THE paid-state rule — "Paid · N coming" (food still owed), else "Paid"
  const paid = paidState(tile);
  // ⚠️ 02a v1.1.21 DN-67 (QA15 NIT): Late / Ready lead a paid tile's face, with a "Paid" chip (T4, T5 read "Late" alone)
  const marked = (f: TileFace): TileFace => (paid !== null && paidWordKey(paid) !== 'dn.st.refunded' ? { ...f, paid: true } : f);
  const late = tileLate(tile, nowMs); // ⚠️ 02a v1.1.17 DN-35 / 03a v1.2.18 LN-6: live; ⚠️ 03b v1.0.55 KR4-2: + the dish
  if (late !== null) return marked(face('late', 'dn.st.late', { label: late.name ?? t('dn.t.late'), value: min(late.minutes) }));
  // ⚠️ 02a v1.1.17 DN-36 (owner list): dishes, like the ready toast (ready_units, 03b v1.0.26 KQ2-5)
  const ready = tile.ready_units ?? tile.ready_lines ?? 0;
  if (ready > 0) return marked(face('ready', 'dn.st.ready', { label: null, value: fill(t('dn.t.ready_n'), { n: String(ready) }) }));
  // ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): per round, food the Pass handed over is "With you · serve now" — also while
  // another round still cooks ("With you · 1 round cooking"; extends DN-80). Never "Cooking", never "Food ready".
  const handed = tile.handed_units ?? 0;
  if (handed > 0) return marked(face('with_you', 'dn.st.with_you', { label: null, value: withYouText(tile.cooking_rounds ?? 0) }));
  // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): "Food ready" is the kitchen's food at the Pass only; the counter's ready alone
  // read "Counter ready" (02a v1.1.21 DN-64: never "Drinks"). ⚠️ 02a v1.1.22 DN-69 (QA16-2 / QA16-4 MAJOR, owner ruling
  // 9 Dec): counter items alone never make the tile Ready — not green, no "Ready · n", never under Food ready, and
  // after Paid / Bill asked (an asked table reads Bill asked); "Counter ready" with the table's own number
  const drinks = tile.counter_ready_units ?? 0;
  if (paid?.kind === 'coming') return { ...face('food', 'dn.st.paid_n', null), vars: { n: String(paid.n) } };
  if (paid?.kind === 'paid') return face('none', paidWordKey(paid), null); // ⚠️ 02a v1.1.20 DN-58: "Refunded" too
  // ⚠️ 02a v1.1.17 DN-31 (QA2 D2-17): a paid / to-clean table never reads "Bill asked" (the ask was the paid bill's)
  if (tile.state !== 'NEEDS_CLEANING' && (tile.state === 'BILL_REQUESTED' || tile.bill_requested_at !== null)) {
    return face('bill', 'dn.st.bill', tile.bill_requested_at === null ? null : { label: t('dn.t.bill'), value: min(minutesSince(tile.bill_requested_at, nowMs)) });
  }
  // ⚠️ 02a v1.1.17 DN-32 (QA2 D2-8): every live not-held food order served, a held round waiting → "Eating" (+ the Held flag)
  const word = (s: Exclude<TableState, 'FREE'>): MessageKey => (s === 'ORDERED' && tile.held_only === true ? DN_WORD.FOOD_ON_TABLE : DN_WORD[s]);
  const promise = tile.next_promise_ms ?? null;
  const counterWord = (k: MessageKey): MessageKey => (drinks > 0 && tile.state !== 'NEEDS_CLEANING' ? 'dn.st.drinks_ready' : k);
  if (promise !== null && tile.state !== 'NEEDS_CLEANING') return face('promise', counterWord(word(tile.state)), { label: t('dn.t.food'), value: timeText(promise, utcOffsetMs) });
  const m = minutesOpen(tile, nowMs);
  if (drinks > 0 && (tile.state === 'ORDERED' || tile.state === 'FOOD_ON_TABLE' || tile.state === 'SEATED')) return face('open', 'dn.st.drinks_ready', m === null ? null : { label: null, value: min(m) });
  if (tile.state === 'SEATED') return face('no_order', DN_WORD.SEATED, m === null ? null : { label: t('dn.t.no_order_s'), value: min(m) });
  if (tile.state === 'ORDERED' || tile.state === 'FOOD_ON_TABLE') return face('open', word(tile.state), m === null ? null : { label: null, value: min(m) });
  return face('none', DN_WORD[tile.state], null);
}

/** The one number of the tile (kept for callers that need only the number). */
export function tileNumber(tile: MapTile, nowMs: number, utcOffsetMs = 0): { label: string | null; value: string } | null {
  return tileFace(tile, nowMs, utcOffsetMs).number;
}

/** The tile's person line: someone else ordering on it (their lock), else the holder ("You" / the full name). */
export function tileWho(tile: MapTile, staffId: string | null): { text: string; me: boolean; lock: boolean } | null {
  // ⚠️ 05 v1.0.68 QA11 NIT: nobody is "ordering" on a paid table (a lock left open from before the payment says nothing)
  if (tile.lock !== null && tile.state !== 'NEEDS_CLEANING' && !tile.lock.mine && tile.lock.staff_id !== staffId) return { text: fill(t('dn.t.ordering'), { name: tile.lock.name ?? '' }), me: false, lock: true };
  // ⚠️ 02a v1.1.25 DN-78 (QA17-7): a free table someone else has the order screen open on (before the first send)
  const o = tile.ordering ?? null;
  if (tile.state === 'FREE' && o !== null && !o.mine && o.staff_id !== staffId) return { text: fill(t('dn.t.ordering'), { name: o.name ?? '' }), me: false, lock: true };
  if (tile.holder === null) return null;
  if (tile.holder.staff_id === staffId) return { text: t('dn.t.you'), me: true, lock: false };
  if (isNobodys(tile)) return { text: t('tables.nobodys'), me: false, lock: false }; // 02q §8.2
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

/** Splits "6 min" around its number, so the number renders LTR and isolated in either language. ⚠️ U1b: a clock time
 *  ("9:13 PM", the tile's next food time) is one isolated LTR run, never split at its colon (RTL read "PM 13:9"). */
const NUM_RUN = /(\d{1,2}:\d{2}(?:\s?[AaPp]\.?[Mm]\.?)?|\d+)/;
function NumText({ text }: { text: string }) {
  const parts = text.split(NUM_RUN);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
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

const QR_MARK_MS = 10 * 60_000;

export function FloorTile({ tile, staffId, nowMs, utcOffsetMs = 0, waiting = false, notSent = 0, unsent = false, ordersNotSent = 0, held = 0, callSentAt = null, choosing = 0, zoneAssignee, onTap }: FloorTileProps) {
  const tone = DN_TONE[tile.state];
  const f = tileFace(tile, nowMs, utcOffsetMs);
  const isLate = f.kind === 'late';
  const name = tileName(tile);
  const word = faceText(f); // ⚠️ 02a v1.1.32 DN-97
  const number = f.number;
  const who = tileWho(tile, staffId);
  const wide = tile.joined_table_names.length > 1;
  const reopened = tile.reopened === true;
  const printed = tile.check_printed_at !== undefined && tile.check_printed_at !== null;
  const guests = tile.state === 'FREE' ? null : tile.party_size;
  const forWho = tileFor(tile, staffId);
  const hollow = tileHollow(tile, zoneAssignee);
  const hollowText = hollow === null ? null : hollow.staff_id === staffId ? t('dn.t.for_you') : fill(t('dn.t.for'), { name: hollow.name ?? '' });
  const classes = ['dn-t', `dn-t--${tone}`, isLate ? 'dn-t--late' : null, f.kind === 'ready' || f.kind === 'with_you' ? 'dn-t--ready' : null, f.kind === 'food' ? 'dn-t--food' : null, wide ? 'dn-t--wide' : null]
    .filter((c) => c !== null)
    .join(' ');
  const callMin = callSentAt === null ? null : Math.max(0, Math.floor((nowMs - callSentAt) / 60_000));
  const marks: Array<{ key: string; icon: DnIconName; text: string; tone: string }> = [];
  const unsentN = (unsent ? 1 : 0) + ordersNotSent;
  if (unsentN > 0) marks.push({ key: 'unsent', icon: 'send', text: unsentN === 1 ? t('dn.send.unsent_back') : fill(t('dn.t.orders_not_sent'), { n: String(unsentN) }), tone: 'dn-t__mark--ns' });
  // ⚠️ 02a v1.1.33 DN-102 (QA25T-10): a held round is on the floor — "{n} held" (was folded into "n orders not sent")
  if (held > 0) marks.push({ key: 'held', icon: 'send', text: heldMarkText(held), tone: 'dn-t__mark--ns' });
  if (waiting) marks.push({ key: 'q', icon: 'send', text: t('tables.flag.waiting_to_send'), tone: 'dn-t__mark--q' });
  if (notSent > 0) marks.push({ key: 'ns', icon: 'send', text: fill(t('dn.t.not_sent'), { n: String(notSent) }), tone: 'dn-t__mark--ns' });
  if (callMin !== null) marks.push({ key: 'call', icon: 'call', text: fill(t('tables.flag.call_sent'), { n: String(callMin) }), tone: '' });
  // 02q §8.2: a guest's round, for as long as its alert lives
  if (tile.guest !== undefined && nowMs - tile.guest.last_round_at < QR_MARK_MS) {
    marks.push({ key: 'qr', icon: 'send', text: fill(t('dn.t.qr'), { n: String(tile.guest.last_round_items), t: timeText(tile.guest.last_round_at, utcOffsetMs) }), tone: 'dn-t__mark--info' });
  }
  // 02q C-6: nobody is seated yet
  if (tile.state === 'FREE' && choosing > 0) marks.push({ key: 'choosing', icon: 'seated', text: choosing === 1 ? t('dn.t.choosing_one') : fill(t('dn.t.choosing'), { n: String(choosing) }), tone: 'dn-t__mark--info' });
  if (reopened) marks.push({ key: 'reopen', icon: 'reopen', text: t('dn.t.reopened'), tone: 'dn-t__mark--info' });
  // ⚠️ 05 v1.0.68 QA11-9 (R11-9): a check bill that printed an old amount says so — never a plain "Check bill printed"
  if (printed) marks.push(tile.check_old === true ? { key: 'printed', icon: 'printer', text: t('tables.mark.check_old'), tone: 'dn-t__mark--ns' } : { key: 'printed', icon: 'printer', text: t('dn.t.printed'), tone: 'dn-t__mark--ok' });
  if (tile.archived) marks.push({ key: 'arch', icon: 'archive', text: t('tables.flag.archived'), tone: '' });

  // the accessible name starts with the code and a comma (the e2e and the deep links find a tile by it)
  const label = [name, word, f.paid === true ? t('dn.st.paid') : null, f.held ? t(f.naan ? 'dn.t.naan_wait' : 'dn.t.held') : null, number === null ? null : [number.label, number.value].filter((x) => x !== null).join(' '), guests === null ? null : String(guests), who?.text ?? null, hollowText, forWho, ...marks.map((x) => x.text)]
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
        <DnIco name={isLate ? 'late' : f.kind === 'ready' || f.kind === 'with_you' ? 'check' : tone} />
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
            <span key={x.key} className={`dn-t__mark ${x.tone}`.trim()} {...(x.key === 'unsent' ? { 'data-unsent-tile': '' } : x.key === 'held' ? { 'data-held-tile': '' } : {})}>
              <DnIco name={x.icon} />
              {x.text}
            </span>
          ))}
        </span>
      )}
      {f.paid === true && (
        <span className="dn-t__flag" data-paid-mark="">
          <span className="tk-chip tk-chip--ok">{t('dn.st.paid')}</span>
        </span>
      )}
      {f.held && (
        <span className="dn-t__flag">
          <span className="tk-chip tk-chip--warn">{t(f.naan ? 'dn.t.naan_wait' : 'dn.t.held')}</span>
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
