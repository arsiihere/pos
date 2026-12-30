import type { InventoryDayResponse, RecordCountRequest } from '@pos/events';
import { qtyStockUnits } from '@pos/domain';
import type { HubError, HubResult } from '../../api/hub-admin';
import type { CountDraft, FormDay, OpenForm, ReceiveForm } from './draft';

// 08 v1.4.5 §8.4 S1b-6 – S1b-11 (T5-11): the one entry a tablet stores before it sends a command of this screen, and the
// notice of a refused one. Both are per branch, not per person or device: they outlive a sign-out, a restart and a new
// pairing. Browser storage; a store that fails keeps them in the page's memory.

export type EntryCmd = 'receive' | 'transfer' | 'waste' | 'reverse' | 'count' | 'close' | /** ⚠️ 08 v1.4.8 E5-17, E5-20 */ 'price' | 'bill';

export interface Entry {
  command_id: string;
  cmd: EntryCmd;
  /** exact, with any confirm */
  payload: unknown;
  /** the day the screen showed */
  day: FormDay;
  /** a move: the open day it was typed for */
  open: FormDay | null;
  staff_id: string;
  name: string;
  at: number;
  /** `bad`: words beside the amount, in the language's own direction (15 O-26, QA P8B-48) */
  items: { id: string; name: string; qty: string; bad?: string }[];
  /** where the form came from and the form itself; a count: what was typed, and the count each item had before */
  draft: { key: string; form: OpenForm | null; counts: Record<string, CountDraft>; before: Record<string, number | null> };
  /** S1b-8a: "Try again" / "Check" answered by 5xx or 403 */
  tries: number;
}

/** S1b-10: "It was not saved": it outlives a restart and turns nothing off */
export interface Refused {
  command_id: string;
  cmd: 'receive' | 'transfer' | 'waste';
  day: FormDay;
  /** no day was open (else another day was) */
  closed: boolean;
  staff_id: string;
  name: string;
  at: number;
  items: Entry['items'];
  /** ⚠️ 08 v1.4.8 E5-20: a receive, as typed: its bill may still be saved, by whoever signs in */
  form?: ReceiveForm;
}

/** the day an entry belongs to */
export const entryDay = (e: Entry): FormDay => e.open ?? e.day;
export const isMove = (cmd: EntryCmd): cmd is Refused['cmd'] => cmd === 'receive' || cmd === 'transfer' || cmd === 'waste';

/** this page's, and through `storage` another page's, stored entry or notice changed */
export const ENTRY_CHANGED = 'pos.inventory.entry.changed';
/** a first answer "saved" that its own page was not there to read; detail = the entry's line */
export const ENTRY_SAVED = 'pos.inventory.entry.saved';
const entryKey = (branchId: string) => `pos.inventory.entry.${branchId}`;
const refusedKey = (branchId: string) => `pos.inventory.refused.${branchId}`;
const memory = new Map<string, string>();

function load<T>(key: string): T | null {
  const kept = memory.get(key);
  try {
    const raw = kept ?? window.localStorage.getItem(key);
    const v = raw === null ? null : (JSON.parse(raw) as unknown);
    return v !== null && typeof v === 'object' && typeof (v as { command_id?: unknown }).command_id === 'string' ? (v as T) : null;
  } catch {
    return null;
  }
}
function save(key: string, v: object | null): void {
  memory.delete(key);
  try {
    if (v === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(v));
  } catch {
    if (v !== null) memory.set(key, JSON.stringify(v));
  }
  window.dispatchEvent(new Event(ENTRY_CHANGED));
}

export const loadEntry = (branchId: string): Entry | null => load<Entry>(entryKey(branchId));
export const saveEntry = (branchId: string, e: Entry): void => save(entryKey(branchId), e);
/** S1b-6: an answer ends the stored entry only when it is its own; false = a late answer, a newer entry stands */
export function endEntry(branchId: string, commandId: string): boolean {
  if (loadEntry(branchId)?.command_id !== commandId) return false;
  save(entryKey(branchId), null);
  return true;
}
export const loadRefused = (branchId: string): Refused | null => load<Refused>(refusedKey(branchId));
export const saveRefused = (branchId: string, r: Refused | null): void => save(refusedKey(branchId), r);

export type Outcome<T = unknown> = { k: 'saved'; data: T | null } | { k: 'refused'; error: Extract<HubError, { kind: 'api' }> } | { k: 'kept'; error: HubError };

/** S1b-7: what an answer says of the entry */
export function outcomeOf<T>(r: HubResult<T>): Outcome<T> {
  if (r.ok) return { k: 'saved', data: r.data };
  const e = r.error;
  if (e.kind !== 'api') return { k: 'kept', error: e };
  const issues = e.details['issues'];
  // "command_id already used": the payload is exact, so the hub has it from before a new pairing
  if (e.code === 'VALIDATION_FAILED' && Array.isArray(issues) && issues.some((i) => (i as { path?: unknown } | null)?.path === 'command_id')) return { k: 'saved', data: null };
  // E5-21: the command's own handler says it, after the hub looked for a stored command: nothing is written
  const mayNotReceive = e.status === 403 && e.details['reason'] === 'may_not_receive';
  const definite = mayNotReceive || (e.status >= 400 && e.status < 500 && ![401, 403, 426].includes(e.status) && e.code !== 'HUB_NOT_PROVISIONED');
  return definite ? { k: 'refused', error: e } : { k: 'kept', error: e };
}

/** S1b-8a: an answer that could repeat for ever */
export const isStuck = (e: HubError): boolean => e.kind === 'api' && (e.status === 403 || e.status >= 500);
/** the hub forgets stored commands after 7 days */
export const OLD_MS = 6 * 86_400_000;

/** S1b-11: the items of a lost count the hub does not have as this person typed them */
export function countsNotSaved(e: Entry, view: InventoryDayResponse): string[] {
  return (e.payload as RecordCountRequest).entries
    .filter((x) => {
      const raw = view.a_items.find((a) => a.stock_item_id === x.stock_item_id);
      const c = raw?.count ?? view.cooked_items.find((a) => a.stock_item_id === x.stock_item_id)?.count ?? null;
      const unit = raw === undefined ? { num: '1', den: '1' } : raw.units.find((u) => u.unit_name === x.qty?.unit_name);
      if (c === null || x.qty === null || unit === undefined) return true;
      const typed = qtyStockUnits(BigInt(x.qty.qty_num), BigInt(x.qty.qty_den ?? 1), { num: BigInt(unit.num), den: BigInt(unit.den) });
      return !(c.qty_stock_units === Number(typed) && c.is_estimated === x.is_estimated && c.counted_by_name === e.name && c.counted_at !== e.draft.before[x.stock_item_id]);
    })
    .map((x) => x.stock_item_id);
}

export type Advice = 'counted' | 'count_first' | 'ask';
/** ⚠️ 08 v1.4.6 E3-16: an item that is not counted daily was in no count: enter it again. `others` = its names, beside counted ones */
export type Advised = { k: Advice | 'again'; others: readonly string[] };
/** S1b-10: may an entry whose day is over be entered on the next one? `takesCounts` = that day can still be counted */
export function adviceFor(view: InventoryDayResponse | null, entry: readonly { id: string; name: string }[], takesCounts: boolean): Advised {
  if (view === null) return { k: 'ask', others: [] };
  const isOther = (id: string) => view.other_items.some((x) => x.stock_item_id === id);
  const others = entry.filter((x) => isOther(x.id)).map((x) => x.name);
  if (others.length > 0 && others.length === entry.length) return { k: 'again', others: [] };
  const items = [...view.a_items, ...view.cooked_items];
  const of = entry.filter((x) => !isOther(x.id)).map((x) => items.find((i) => i.stock_item_id === x.id));
  const counted = (x: (typeof of)[number]) => x !== undefined && x.count !== null && x.count.qty_stock_units !== null;
  if (of.every(counted)) return { k: 'counted', others };
  return { k: takesCounts && of.every((x) => x !== undefined) ? 'count_first' : 'ask', others };
}

/** "last night" = the day before `today`; no day open → `last`, the last day as the hub names it (null: it names none; QA P2-04) */
export function isLastNight(date: string, today: string | null, last: string | null): boolean {
  if (today === null) return date === last;
  return Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`) === 86_400_000;
}
