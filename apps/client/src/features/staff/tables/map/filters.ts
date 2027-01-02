import { waiterLate, type TableState } from '@pos/domain';
import type { AlertCard, AlertLock } from '@pos/events';
import type { MapPerson, MapTile, TableMapBody } from '../contracts';
import { lateNowOf } from '../../orders/late/late-now';
import { isNobodys, whose } from '../nobody';
import { paidState, type PaidState } from '../paid-state';
import { tileFace } from './FloorTile';

// 02a v1.1.6 §8 Table map (21b): the map's pure rules. What the screen shows comes from here so the components stay
// thin: sections (zones in setup order, then No zone, then Archived tables), Mine, the zone heading's assignee (Q-25),
// minutes open, late flags (Q-17), and the Needs-you list.

export type MapFilter = 'all' | 'mine';

export interface Section {
  key: string;
  kind: 'zone' | 'none' | 'archived';
  /** the zone's name; null for No zone and Archived tables (the client supplies those labels) */
  name: string | null;
  tiles: MapTile[];
}

/** Mine = tables I hold or am assigned (CHANGES Q2). */
export function isMine(tile: MapTile, staffId: string | null): boolean {
  if (staffId === null) return false;
  return tile.holder?.staff_id === staffId || tile.assignee?.staff_id === staffId;
}

/**
 * The sections of the map for a floor (null = every configured floor): each floor's zones in setup order, the No-zone
 * tables of a floor after its named zones, and the archived pseudo-floor (`archived: true`, §6.17) as one group at the
 * end, even under a floor filter. Under Mine a section with none of my tables is left out. 02q §3.5 H-2: Mine also
 * shows nobody's tables on my floors: they are mine to take.
 */
export function sectionsOf(map: TableMapBody | null, o: { floor_id: string | null; filter: MapFilter; staffId: string | null }): Section[] {
  if (map === null) return [];
  const floors = o.filter === 'mine' ? myFloors(map, o.staffId) : null;
  const keep = (tiles: MapTile[], floor_id: string | null = null) =>
    o.filter === 'mine' ? tiles.filter((t) => isMine(t, o.staffId) || (o.staffId !== null && isNobodys(t) && (floors === null || (floor_id !== null && floors.has(floor_id))))) : tiles;
  const out: Section[] = [];
  const archived: MapTile[] = [];
  for (const floor of map.floors) {
    if (floor.archived) {
      for (const zone of floor.zones) archived.push(...zone.tables);
      continue;
    }
    if (o.floor_id !== null && floor.floor_id !== o.floor_id) continue;
    const named = floor.zones.filter((z) => z.zone_id !== null);
    const none = floor.zones.filter((z) => z.zone_id === null);
    for (const zone of named) {
      const tiles = keep(zone.tables, floor.floor_id);
      if (tiles.length > 0) out.push({ key: `${floor.floor_id}:${zone.zone_id ?? ''}`, kind: 'zone', name: zone.name, tiles });
    }
    const loose = keep(none.flatMap((z) => z.tables), floor.floor_id);
    if (loose.length > 0) out.push({ key: `${floor.floor_id}:none`, kind: 'none', name: null, tiles: loose });
  }
  const tail = keep(archived);
  if (tail.length > 0) out.push({ key: 'archived', kind: 'archived', name: null, tiles: tail });
  return out;
}

/** Q-25: the heading names an assignee only when every tile of the zone has the same one. */
export function zoneAssignee(tiles: readonly MapTile[]): MapPerson | null {
  const first = tiles[0]?.assignee ?? null;
  if (first === null) return null;
  return tiles.every((t) => t.assignee?.staff_id === first.staff_id) ? first : null;
}

/** ⚠️ 02a v1.1.17 DN-42 (QA2 D2-36): a legend chip — the six hub states plus Late and Ready */
export type LegendKey = TableState | 'LATE' | 'READY';

/**
 * ⚠️ 02a v1.1.17 DN-42 (QA2 D2-36): the one legend chip a tile counts under — by its face (FloorTile `tileFace`): late,
 * then ready, then its state word (Bill asked by its ask, never on a table to clean; "Eating · Held" as Eating).
 */
export function legendKey(tile: MapTile): LegendKey {
  return legendKeyAt(tile, null);
}

/** ⚠️ 02a v1.1.24 DN-76 (QA17-12 MINOR): with `nowMs`, late by the tile's own live rule (`tileLateMin`, as its face) */
export function legendKeyAt(tile: MapTile, nowMs: number | null): LegendKey {
  if (tile.state === 'FREE') return 'FREE';
  if ((nowMs === null ? (tile.late_min ?? null) : tileLateMin(tile, nowMs)) !== null) return 'LATE';
  // ⚠️ 02a v1.1.20 DN-57 (QA14-13): as the tile's face — food at the Pass; ⚠️ 02a v1.1.22 DN-69 (QA16-2): counter items
  // alone never count under Food ready
  // ⚠️ 02a v1.1.29 DN-86 (QA21-4): With you counts under Ready, as its face. ⚠️ 02a v1.1.32 DN-97 (QA24-4): read from the
  // face itself (`tileFace`), never the raw counts (Food ready / With you do not depend on the clock: late is above)
  const face = tileFace(tile, nowMs ?? 0).kind;
  if (face === 'ready' || face === 'with_you') return 'READY';
  // ⚠️ 02a v1.1.18 DN-47 (QA12-1): THE paid-state rule — "Paid · N coming" counts under Cooking, never To clean
  const paid = paidState(tile);
  if (paid !== null) return paid.kind === 'coming' ? 'ORDERED' : 'NEEDS_CLEANING';
  if (billAsked(tile)) return 'BILL_REQUESTED';
  if (tile.state === 'ORDERED' && tile.held_only === true) return 'FOOD_ON_TABLE';
  return tile.state;
}

/**
 * ⚠️ 02a v1.1.20 DN-60 (QA14-22): THE bill-ask rule — the tile's face, the Bill asked chip and Needs you's Bill asked
 * rows read this one predicate (a paid / to-clean table never: DN-31).
 */
export const billAsked = (t: MapTile): boolean => t.state !== 'NEEDS_CLEANING' && t.state !== 'FREE' && (t.state === 'BILL_REQUESTED' || t.bill_requested_at !== null);

/** A seating's key: a joined table's tiles count once (as Needs you's rows, 02b QA7-23). */
const seatingKey = (t: MapTile): string => (t.seating_id !== null ? `s:${t.seating_id}` : `t:${t.table_id}`);

export function stateCounts(tiles: readonly MapTile[], nowMs: number | null = null): Record<LegendKey, number> {
  const counts: Record<LegendKey, number> = { FREE: 0, SEATED: 0, ORDERED: 0, LATE: 0, READY: 0, FOOD_ON_TABLE: 0, BILL_REQUESTED: 0, NEEDS_CLEANING: 0 };
  for (const t of tiles) {
    const k = legendKeyAt(t, nowMs);
    if (k !== 'BILL_REQUESTED') counts[k] += 1;
  }
  // ⚠️ 02a v1.1.20 DN-60 (QA14-22): the Bill asked chip = Needs you's Bill asked rows — every asked seating once, also
  // one whose face reads Late or Ready first (that tile counts under both chips)
  counts.BILL_REQUESTED = new Set(tiles.filter(billAsked).map(seatingKey)).size;
  return counts;
}

/** Whole minutes since the seating opened, on the hub clock; null when the tile has no seating. */
export function minutesOpen(tile: MapTile, nowMs: number): number | null {
  return tile.opened_at === null ? null : Math.max(0, Math.floor((nowMs - tile.opened_at) / 60_000));
}

export function minutesSince(ms: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - ms) / 60_000));
}

// ------------------------------------------------------------------------------------------- alert-derived flags

/** The part of an alert-store row the map reads (the store's `AlertRow` fits). */
export interface MapAlertRow {
  alert_id: string;
  kind: string;
  state: 'open' | 'closed';
  raised_at: number;
  lock: AlertLock;
  card?: AlertCard | undefined;
}

const names = (t: MapTile): string[] => (t.joined_table_names.length > 0 ? t.joined_table_names : [t.name]);

/**
 * ⚠️ 02a v1.1.17 DN-35 / 03a v1.2.18 LN-1 / LN-6 (QA2 D2-1): the tile's minutes late at `nowMs` — `@pos/domain`
 * waiterLate from the hub's `late_promise_ms` (the smallest promise among the rounds with food in flight), so the tile,
 * the sheet, the round line and the phone show the same number at the same second. A hub older than v1.1.17 (field
 * absent) → its `late_min`. Null = not late.
 */
export function tileLateMin(tile: MapTile, nowMs: number): number | null {
  return tileLate(tile, nowMs)?.minutes ?? null;
}

/** ⚠️ 03b v1.0.55 KR4-2: + the latest dish's name and since when, from the hub's `late_dishes` (was: the smallest promise);
 *  an older hub's tile keeps its promise, and names no dish. */
export function tileLate(tile: MapTile, nowMs: number): { minutes: number; name: string | null; due_ms: number | null } | null {
  if (tile.state === 'FREE') return null;
  const late = lateNowOf([tile], nowMs);
  if (late !== undefined) return late;
  const minutes = oldLateMin(tile, nowMs);
  return minutes === null ? null : { minutes, name: null, due_ms: tile.late_promise_ms !== undefined ? tile.late_promise_ms : (tile.next_promise_ms ?? null) };
}

function oldLateMin(tile: MapTile, nowMs: number): number | null {
  if (tile.late_promise_ms !== undefined) return waiterLate({ in_flight: tile.late_promise_ms !== null, promise_ms: tile.late_promise_ms, now_ms: nowMs });
  return tile.late_min ?? null;
}

/**
 * ⚠️ 02a v1.1.14 §8 DN-G3 (lane U1b): the tiles that are late — the same for every reader; replaces Q-17's "my own slip
 * rows" (the old `lateTables`, removed). Value = minutes late. A joined party's tiles carry the same number.
 * ⚠️ 02a v1.1.17 DN-35: live from `late_promise_ms` (`tileLateMin`).
 */
export function lateOfTiles(tiles: readonly MapTile[], nowMs: number): Map<string, number> {
  const late = new Map<string, number>();
  for (const t of tiles) {
    const m = tileLateMin(t, nowMs);
    if (m !== null) late.set(t.table_id, m);
  }
  return late;
}

function byTableCode(code: string | null | undefined, tiles: readonly MapTile[]): MapTile | null {
  if (code === null || code === undefined) return null;
  return tiles.find((t) => names(t).includes(code)) ?? null;
}

/** An open `call_waiter` row as a Needs-you source: the table it names, who called, when. */
export interface CallItem {
  alert_id: string;
  table_id: string;
  requester: string | null;
  raised_at: number;
}

export function callsOf(rows: readonly MapAlertRow[], tiles: readonly MapTile[]): CallItem[] {
  const out: CallItem[] = [];
  for (const row of rows) {
    if (row.kind !== 'call_waiter' || row.state !== 'open') continue;
    const tile = byTableCode(row.lock.table_code, tiles);
    if (tile === null) continue;
    out.push({ alert_id: row.alert_id, table_id: tile.table_id, requester: row.lock.requester_name ?? null, raised_at: row.raised_at });
  }
  return out.sort((a, b) => b.raised_at - a.raised_at);
}

/** 02q §8.2: the open alerts of guests on this device: an order that came, one that did not go, a call. */
export interface GuestItem {
  alert_id: string;
  table_id: string;
  kind: 'qr' | 'qr_not_sent' | 'guest' | 'guest_dirty' | 'guest_bill';
  raised_at: number;
  items: number | null;
  /** a call: the owner's word for it ("Water") */
  word: string | null;
  /** what did not go (QA P3-6) */
  dishes: ReadonlyArray<{ name: string; quantity: number }>;
}
/** by the lock key the hub chose (§6.5) */
const guestKind = (row: MapAlertRow): GuestItem['kind'] | undefined => {
  if (row.kind === 'guest_order') return 'qr';
  if (row.kind !== 'guest_call') return undefined;
  if (row.lock.kind_label_key === 'alert.guest_call.lock_bill') return 'guest_bill';
  return row.lock.kind_label_key === 'alert.guest_call.lock_shortcut' ? 'guest' : row.lock.kind_label_key === 'alert.guest_call.lock_dirty' ? 'guest_dirty' : 'qr_not_sent';
};
export function guestItemsOf(rows: readonly MapAlertRow[], tiles: readonly MapTile[]): GuestItem[] {
  return rows.flatMap((row) => {
    const kind = guestKind(row);
    const tile = kind === undefined || row.state !== 'open' ? null : byTableCode(row.lock.table_code, tiles);
    return kind === undefined || tile === null ? [] : [{ alert_id: row.alert_id, table_id: tile.table_id, kind, raised_at: row.raised_at, items: row.card?.details?.quantity ?? null, word: kind === 'guest' || kind === 'guest_bill' ? (row.card?.details?.reason ?? null) : null, dishes: row.card?.details?.lines ?? [] }];
  });
}

// ------------------------------------------------------------------------------------------------- Needs you

/** ⚠️ 02a v1.1.32 DN-97 (QA24-4): + `with_you` — the tile's With you face, for every seating (was: only a paid one's `clean` row) */
export type NeedsKind = 'ready' | 'late' | 'with_you' | 'naan' | 'bill' | 'call' | 'ordering' | 'approval' | 'clean' | 'qr' | 'qr_not_sent' | 'nobody' | 'guest' | 'guest_dirty';

export interface NeedsItem {
  key: string;
  kind: NeedsKind;
  table_id: string;
  seating_id: string | null;
  /** the tile's display name ("F4 + F5") */
  name: string;
  /** minutes since the bill was asked / the call was raised / minutes late (null = unknown) */
  minutes: number | null;
  /** ⚠️ 03b v1.0.55 KR4-2: late — the latest dish */
  dish?: string;
  /** bill: it is my table */
  mine?: boolean;
  /** who: the holder (bill, for tables that are not mine), the caller (call), the person ordering (ordering) */
  who?: string | null;
  /** 02q §3.4 (QA P3-6): qr_not_sent — what did not go */
  dishes?: GuestItem['dishes'];
  /** ⚠️ DN-G3: ready — the dishes at the pass; clean while food is pending — the items still to come */
  count?: number;
  /** ⚠️ DN-G3 (02a v1.1.13 TQ1-3 `food_pending`): a paid seating's one row reads "Paid · food coming · n items" until
   *  every item is served, then "To clean" — the same row (kind `clean`, one per seating, QA7-23) */
  food?: boolean;
  /** ⚠️ 02a v1.1.33 DN-100 (QA25T-7): a clean row's paid state (`paidState`), read through `paidWordKey` as the tile */
  paid?: PaidState;
  /** ⚠️ 02a v1.1.30 DN-93 (QA22-5); ⚠️ 02a v1.1.32 DN-97 (QA24-4): a `with_you` row (any seating whose face reads
   *  "With you"): its rounds still cooking — "With you · serve now" / "With you · 1 round cooking", as the tile
   *  (FloorTile `withYouText`) */
  with_you?: number;
  /** ⚠️ DN-G3: late — the promise it was due at; naan — when the karahi lands (Unix ms) */
  at?: number | null;
  /** ⚠️ DN-G18: approval — the request's kind (void / comp / discount); information only */
  approval?: ApprovalKind;
  /** 02q B-1: guest — the owner's word for the call; bill — the payment mode the guests chose */
  word?: string;
  /** ⚠️ 01d v1.3.36 QA23-3: approval — the request's alert (its Approve / Reject on the approver's own device) */
  alert_id?: string;
  /** ⚠️ 01d v1.3.36 QA23-3: approval — this person answers it on this device (shell.answerHere) */
  answerable?: boolean;
}

/** ⚠️ 02a v1.1.14 DN-G18: the waiting approvals "Floor now" lists as information (answered on the manager's own device). */
export type ApprovalKind = 'void' | 'comp' | 'discount';
const APPROVAL_KINDS: Record<string, ApprovalKind> = { void_approval: 'void', comp: 'comp', discount: 'discount' };

export interface ApprovalItem {
  alert_id: string;
  table_id: string;
  kind: ApprovalKind;
  requester: string | null;
  raised_at: number;
}

/** Open void / comp / discount requests on this device, matched to a tile by the request's table code. */
export function approvalsOf(rows: readonly MapAlertRow[], tiles: readonly MapTile[]): ApprovalItem[] {
  const out: ApprovalItem[] = [];
  for (const row of rows) {
    const kind = APPROVAL_KINDS[row.kind];
    if (kind === undefined || row.state !== 'open') continue;
    const tile = byTableCode(row.lock.table_code, tiles);
    if (tile === null) continue;
    out.push({ alert_id: row.alert_id, table_id: tile.table_id, kind, requester: row.lock.requester_name ?? null, raised_at: row.raised_at });
  }
  return out;
}

// ⚠️ 02a-DINE DN-4 (lane U1a): one list by urgency — late, then Bill asked, the calls, someone ordering, To clean;
// inside a kind the oldest first. ⚠️ U1b (02a v1.1.14 DN-G3, the hub's tile fields): Food ready first, then late, naan
// waiting, Bill asked, calls, someone ordering, approvals (Floor now only), then the paid seatings' row (Paid · food
// coming, else To clean).
// ⚠️ 02a v1.1.32 DN-97 (QA24-4): With you right after Food ready
// 02q §8.2: a guest's order that did not go, a table nobody has taken, a new guest's order
const ORDER: NeedsKind[] = ['ready', 'with_you', 'late', 'qr_not_sent', 'guest', 'guest_dirty', 'nobody', 'qr', 'naan', 'bill', 'call', 'ordering', 'approval', 'clean'];

/** DN-8: "Karahi lands {t} · send naan now?" once the karahi is about 3 minutes away (or already due). */
const NAAN_LEAD_MS = 3 * 60_000;

export const tileName = (t: MapTile): string => names(t).join(' + ');

/**
 * 02a-S03 Needs you (CHANGES Q16, Q-17). A taker: my tables with Food ready, late food, naan waiting, Bill asked,
 * Paid · food coming and To clean, plus someone ordering on a table of my zone. A waiter (no take-order): open calls
 * and tables to clean. The cashier kiosk: every Bill asked and every table to clean. ⚠️ 02a v1.1.14 DN-G18 "Floor
 * now" (`manager`: a manager profile, or a kiosk a manager signed in on): every seating's Food ready / late / Bill asked
 * / Paid · food coming row plus To clean, and the waiting approvals as information only.
 */
export function needsYou(o: {
  tiles: readonly MapTile[];
  staffId: string | null;
  role: 'taker' | 'waiter' | 'cashier' | 'manager';
  /** ⚠️ 02a v1.1.22 DN-72 (QA16-13): a taker's Everyone — every seating's rows, as Floor now (their own naan / ordering kept) */
  everyone?: boolean;
  nowMs: number;
  calls: ReadonlyArray<{ alert_id: string; table_id: string; requester: string | null; raised_at: number }>;
  approvals?: readonly ApprovalItem[];
  guests?: readonly GuestItem[];
}): NeedsItem[] {
  const items: NeedsItem[] = [];
  // ⚠️ 02b v1.0.41 QA7-23 (R7-23): a joined table has one tile per table — "T4 + T5" is one line per need, counted
  // once (by its seating; a paid one waiting for cleaning has none, then by its joined names)
  const seen = new Set<string>();
  const group = (t: MapTile) => (t.seating_id !== null ? `s:${t.seating_id}` : t.joined_table_names.length > 1 ? `j:${[...t.joined_table_names].sort().join('+')}` : `t:${t.table_id}`);
  const add = (t: MapTile, kind: NeedsKind, extra: Partial<NeedsItem> = {}) => {
    const key = `${kind}:${group(t)}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ key: `${kind}:${t.table_id}`, kind, table_id: t.table_id, seating_id: t.seating_id, name: tileName(t), minutes: null, ...extra });
  };
  // 02q §3.11: how the guests said they pay, while they ask from the phone
  const pays = (t: MapTile): Partial<NeedsItem> => {
    const word = o.guests?.find((g) => g.kind === 'guest_bill' && o.tiles.some((x) => x.table_id === g.table_id && group(x) === group(t)))?.word ?? null;
    return word === null ? {} : { word };
  };
  const billAge = (t: MapTile) => (t.bill_requested_at === null ? null : minutesSince(t.bill_requested_at, o.nowMs));
  // ⚠️ 02a v1.1.32 DN-97 (QA24-4 MINOR): THE seating's food row is its tile's face (FloorTile `tileFace`, THE table
  // state), for every role and every seating Needs you looks at — Late, Food ready, With you (open bill or paid; was:
  // only a paid seating's row read the face, so an open table "With you" was left out); else a paid seating's row
  // ("Paid · N coming" / "To clean", DN-47). One row per seating. Changes DN-93 (a) and DN-G3's numbers.
  const faceRow = (t: MapTile, extra: Partial<NeedsItem> = {}) => {
    const face = tileFace(t, o.nowMs);
    if (face.kind === 'late') {
      const late = tileLate(t, o.nowMs);
      return add(t, 'late', { ...extra, minutes: late?.minutes ?? null, at: late?.due_ms ?? null, ...(late?.name == null ? {} : { dish: late.name }) });
    }
    if (face.kind === 'ready') return add(t, 'ready', { ...extra, count: t.ready_units ?? t.ready_lines ?? 0 });
    if (face.kind === 'with_you') return add(t, 'with_you', { ...extra, count: t.handed_units ?? 0, with_you: t.cooking_rounds ?? 0 });
    if (t.state !== 'NEEDS_CLEANING') return;
    const p = paidState(t);
    // ⚠️ 02a v1.1.33 DN-100: the row carries THE paid state; its words are the tile's (`paidWordKey`)
    add(t, 'clean', p?.kind === 'coming' ? { ...extra, food: true, count: p.n, paid: p } : { ...extra, ...(p === null ? {} : { paid: p }) });
  };
  for (const t of o.tiles) {
    if (t.archived) continue;
    const mine = isMine(t, o.staffId);
    if (o.role === 'taker') {
      if (mine) faceRow(t, { mine: true });
      else if (o.everyone === true) faceRow(t, { mine: false, who: whose(t) });
      const promise = t.next_promise_ms ?? null;
      /* ⚠️ 02a v1.1.17 DN-32 (QA2 D2-7): only a naan-after-karahi round asks for "send naan" */ if (mine && (t.naan_held_orders ?? 0) > 0 && t.state !== 'NEEDS_CLEANING' && (promise === null || promise - o.nowMs <= NAAN_LEAD_MS)) add(t, 'naan', { at: promise, mine: true });
      if (billAsked(t) && mine) add(t, 'bill', { minutes: billAge(t), mine: true, ...pays(t) });
      else if (billAsked(t) && o.everyone === true) add(t, 'bill', { minutes: billAge(t), mine: false, who: whose(t) });
      if (t.lock !== null && !t.lock.mine && t.assignee?.staff_id === o.staffId && t.holder?.staff_id !== o.staffId) add(t, 'ordering', { who: t.lock.name });
    } else if (o.role === 'manager') {
      faceRow(t, { mine, who: mine ? null : whose(t) });
      if (billAsked(t)) add(t, 'bill', { minutes: billAge(t), mine: false, who: whose(t) });
    } else if (o.role === 'cashier') {
      if (billAsked(t)) add(t, 'bill', { minutes: billAge(t), mine: false, who: whose(t) });
      if (t.state === 'NEEDS_CLEANING') faceRow(t);
    } else if (t.state === 'NEEDS_CLEANING') {
      faceRow(t);
    }
  }
  if (o.role === 'taker' || o.role === 'manager') {
    for (const t of o.tiles) if (!t.archived && isNobodys(t) && t.state !== 'NEEDS_CLEANING') add(t, 'nobody', { minutes: t.opened_at === null ? null : minutesSince(t.opened_at, o.nowMs) });
    for (const g of o.guests ?? []) {
      const t = o.tiles.find((x) => x.table_id === g.table_id);
      if (g.kind === 'guest_bill') continue; // its row is "Bill asked"
      if (t === undefined || t.archived || (g.kind === 'qr' && isNobodys(t))) continue; // that table has its own row
      // two different calls of one table are two rows, each with its own Done
      if (g.kind === 'guest') {
        items.push({ key: `guest:${g.alert_id}`, kind: 'guest', table_id: t.table_id, seating_id: t.seating_id, name: tileName(t), minutes: minutesSince(g.raised_at, o.nowMs), alert_id: g.alert_id, ...(g.word === null ? {} : { word: g.word }) });
        continue;
      }
      add(t, g.kind, { minutes: minutesSince(g.raised_at, o.nowMs), alert_id: g.alert_id, ...(g.items === null ? {} : { count: g.items }), ...(g.dishes.length === 0 ? {} : { dishes: g.dishes }) });
    }
  }
  if (o.role === 'manager') {
    for (const a of o.approvals ?? []) {
      const t = o.tiles.find((x) => x.table_id === a.table_id);
      if (t !== undefined && !t.archived) {
        items.push({ key: `approval:${a.alert_id}`, kind: 'approval', table_id: t.table_id, seating_id: t.seating_id, name: tileName(t), minutes: minutesSince(a.raised_at, o.nowMs), who: a.requester, approval: a.kind, alert_id: a.alert_id });
      }
    }
  }
  if (o.role === 'waiter') {
    for (const c of o.calls) {
      const t = o.tiles.find((x) => x.table_id === c.table_id);
      if (t !== undefined) items.push({ key: `call:${c.alert_id}`, kind: 'call', table_id: t.table_id, seating_id: t.seating_id, name: tileName(t), minutes: minutesSince(c.raised_at, o.nowMs), who: c.requester });
    }
  }
  // ⚠️ 02a-DINE DN-4, DN-G15: one row per seating (a merged party's tables are one row), oldest first in a kind
  // (merge of desk QA7-23 + 02a-DINE DN-4: both de-dupe joined tables; this second pass also keeps one call row per alert)
  const seenRow = new Set<string>();
  // ⚠️ 02a v1.1.24 DN-77 (QA17 NIT 32): a paid seating whose food is late is one row, Late — never also "Paid · n coming"
  // ⚠️ 02a QA19-22: and one with food ready is one row, Food ready (the same rule: one row per table)
  const lateRow = new Set(items.filter((i) => i.kind === 'late' || i.kind === 'ready' || i.kind === 'with_you').map((i) => o.tiles.find((x) => x.table_id === i.table_id)?.seating_id ?? i.table_id));
  const once = items.filter((item) => {
    const tile = o.tiles.find((x) => x.table_id === item.table_id);
    // 02q §8.2 (QA P3-9): and nobody's table: that row says whose it is
    if ((item.kind === 'nobody' || (item.kind === 'clean' && item.food === true)) && lateRow.has(tile?.seating_id ?? item.table_id)) return false;
    const key = item.kind === 'call' || item.kind === 'approval' || item.kind === 'guest' ? item.key : `${item.kind}:${tile?.seating_id ?? item.table_id}`;
    if (seenRow.has(key)) return false;
    seenRow.add(key);
    return true;
  });
  return once.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (b.minutes ?? -1) - (a.minutes ?? -1));
}

// ---------------------------------------------------------------------------------------------- floor selection

/**
 * The selected floor lives in the hash query `#/tables?floor=<floor_id>` (absent = every floor; integrator ruling).
 * The top bar's floor control and the phone's floor chips write it; the map reads it. `route` is the hash route
 * without `#` (app/router useHashRoute). On the table sheet's route (`/tables/<id>`) the query is gone: null.
 */
export function floorOf(route: string): string | null {
  const [path = '', search = ''] = route.split('?');
  if (path !== '/tables') return null;
  return new URLSearchParams(search).get('floor');
}

/**
 * ⚠️ 02a-DINE DN-1 (lane U1a): the floor filter stays in the route while a table sheet is open — the floor's tile tap
 * carries `&floor=<floor_id>` on `#/tables/<id>`, and closing the sheet returns to `#/tables?floor=<floor_id>`.
 * `undefined` = the route says nothing about the floor (a sheet opened by a deep link, or another route).
 */
export function routeFloor(route: string): string | null | undefined {
  const [path = '', search = ''] = route.split('?');
  if (path === '/tables') return new URLSearchParams(search).get('floor');
  if (path.startsWith('/tables/')) return new URLSearchParams(search).get('floor') ?? undefined;
  return undefined;
}

/** `href` with `floor=<floor_id>` added (null = all floors: nothing added). */
export function withFloor(href: string, floor_id: string | null): string {
  if (floor_id === null) return href;
  return `${href}${href.includes('?') ? '&' : '?'}floor=${encodeURIComponent(floor_id)}`;
}

// ------------------------------------------------------------------------------------------- 02a-DINE floor

/** ⚠️ 02a-DINE (lane U1a): the legend's state filter (null = every state). */
export type StateFilter = LegendKey | null;

/** A floor heading's section: the floor name, the zone name when there is one (never "No zone", DN-1 / G17). */
export interface FloorSection {
  key: string;
  kind: 'floor' | 'archived';
  floor_id: string | null;
  floor: string | null;
  zone: string | null;
  tiles: MapTile[];
}

/**
 * ⚠️ 02a-DINE DN-G15 (D1-32): one tile per seating. The map lists every table of a merged seating; the floor keeps the
 * primary table's tile (or the first one listed when the primary is missing) and drops the others.
 */
export function oneTilePerSeating(map: TableMapBody | null): Set<string> {
  const keep = new Set<string>();
  if (map === null) return keep;
  const first = new Map<string, MapTile>();
  const primary = new Map<string, MapTile>();
  for (const floor of map.floors)
    for (const zone of floor.zones)
      for (const tile of zone.tables) {
        if (tile.seating_id === null) {
          keep.add(tile.table_id);
          continue;
        }
        if (!first.has(tile.seating_id)) first.set(tile.seating_id, tile);
        if (tile.primary_table_id === tile.table_id) primary.set(tile.seating_id, tile);
      }
  for (const [seating, tile] of first) keep.add((primary.get(seating) ?? tile).table_id);
  return keep;
}

/**
 * ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): "my floors" = the configured floors with a table I hold or am assigned; none → null
 * (every floor: a waiter with no zone).
 */
export function myFloors(map: TableMapBody | null, staffId: string | null): ReadonlySet<string> | null {
  if (map === null || staffId === null) return null;
  const out = new Set<string>();
  for (const floor of map.floors) if (!floor.archived && floor.zones.some((z) => z.tables.some((x) => isMine(x, staffId)))) out.add(floor.floor_id);
  return out.size === 0 ? null : out;
}

/** Mine on the dine-in floor = my tables (held or assigned), the free tables and nobody's (02q H-2) — ⚠️ 02a v1.1.17 DN-41: on my floors only
 *  (`onMyFloor` false = the tile's floor is not one of mine). */
export const mineOrFree = (tile: MapTile, staffId: string | null, onMyFloor = true): boolean =>
  (onMyFloor && (tile.state === 'FREE' || isNobodys(tile)) && !tile.archived) || isMine(tile, staffId);

/**
 * ⚠️ 02a-DINE DN-1, DN-G15, DN-G17 (lane U1a): the floor's sections — per configured floor, its named zones in setup
 * order (heading "Ground · Cabins"), then its tables without a zone (heading = the floor name alone), then the archived
 * group last. One tile per seating; Mine keeps my tables and the free ones; the legend's state filter keeps one state.
 */
export function floorSections(map: TableMapBody | null, o: { floor_id: string | null; filter: MapFilter; staffId: string | null; state: StateFilter; nowMs?: number }): FloorSection[] {
  if (map === null) return [];
  const one = oneTilePerSeating(map);
  const mineFloors = o.filter === 'mine' ? myFloors(map, o.staffId) : null;
  const keep = (tiles: readonly MapTile[], floor_id: string | null = null) =>
    tiles.filter(
      (t) =>
        one.has(t.table_id) &&
        (o.filter !== 'mine' || mineOrFree(t, o.staffId, mineFloors === null || (floor_id !== null && mineFloors.has(floor_id)))) &&
        (o.state === null || legendKeyAt(t, o.nowMs ?? null) === o.state || (o.state === 'BILL_REQUESTED' && billAsked(t))), // ⚠️ DN-60
    );
  const out: FloorSection[] = [];
  const archived: MapTile[] = [];
  for (const floor of map.floors) {
    if (floor.archived) {
      for (const zone of floor.zones) archived.push(...zone.tables);
      continue;
    }
    if (o.floor_id !== null && floor.floor_id !== o.floor_id) continue;
    for (const zone of floor.zones.filter((z) => z.zone_id !== null)) {
      const tiles = keep(zone.tables, floor.floor_id);
      if (tiles.length > 0) out.push({ key: `${floor.floor_id}:${zone.zone_id ?? ''}`, kind: 'floor', floor_id: floor.floor_id, floor: floor.name, zone: zone.name === floor.name ? null : zone.name, tiles });
    }
    const loose = keep(
      floor.zones.filter((z) => z.zone_id === null).flatMap((z) => z.tables),
      floor.floor_id,
    );
    if (loose.length > 0) out.push({ key: `${floor.floor_id}:none`, kind: 'floor', floor_id: floor.floor_id, floor: floor.name, zone: null, tiles: loose });
  }
  const tail = keep(archived);
  if (tail.length > 0) out.push({ key: 'archived', kind: 'archived', floor_id: null, floor: null, zone: null, tiles: tail });
  return out;
}

/** The free tables a party can be seated at, by floor (archived tables never): Seat a table's picker. */
/** ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): `floors` set → those floors only (Seat a table offers my floors) */
export function freeByFloor(map: TableMapBody | null, floors: ReadonlySet<string> | null = null): Array<{ floor_id: string; name: string | null; tiles: MapTile[] }> {
  if (map === null) return [];
  return map.floors
    .filter((f) => !f.archived && (floors === null || floors.has(f.floor_id)))
    .map((f) => ({ floor_id: f.floor_id, name: f.name, tiles: f.zones.flatMap((z) => z.tables).filter((t) => t.state === 'FREE' && !t.archived) }))
    .filter((f) => f.tiles.length > 0);
}

/**
 * ⚠️ 02a-DINE DN-G15 (D1-33): one label order everywhere — the primary table's name first, then the others as listed.
 * Applied once to the map the store holds, so the floor, Needs you and the sheet all read "T7 + T1" the same way.
 */
export function primaryFirst(map: TableMapBody): TableMapBody {
  const nameOf = new Map<string, string>();
  for (const floor of map.floors) for (const zone of floor.zones) for (const tile of zone.tables) nameOf.set(tile.table_id, tile.name);
  let changed = false;
  const floors = map.floors.map((floor) => ({
    ...floor,
    zones: floor.zones.map((zone) => ({
      ...zone,
      tables: zone.tables.map((tile) => {
        const lead = tile.primary_table_id === null ? undefined : nameOf.get(tile.primary_table_id);
        if (lead === undefined || tile.joined_table_names.length < 2 || tile.joined_table_names[0] === lead || !tile.joined_table_names.includes(lead)) return tile;
        changed = true;
        return { ...tile, joined_table_names: [lead, ...tile.joined_table_names.filter((n) => n !== lead)] };
      }),
    })),
  }));
  return changed ? { ...map, floors } : map;
}

export function floorHref(floor_id: string | null): string {
  return floor_id === null ? '/tables' : `/tables?floor=${encodeURIComponent(floor_id)}`;
}
