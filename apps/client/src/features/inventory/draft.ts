import type { WasteReason } from './qty';

// 08 v1.4 Part D §6 ("the screen keeps typed, unsent values in localStorage per (branch, business_day_id, staff) as
// 01a S55 does for stock counts"), §8.1 ("the last unit used preselected from the device"). Browser storage only: a
// private window or a full store loses the draft, never the screen.

export interface Line {
  stock_item_id: string;
  unit: string;
  qty: string;
  pieces: string;
  price: string;
}

export interface CountDraft {
  text: string;
  unit: string;
  estimated: boolean;
}

export type MoveForm =
  | { kind: 'receive'; supplier: string; lines: Line[] }
  | { kind: 'transfer'; from: string; lines: Line[] }
  | { kind: 'waste'; stage: 'raw' | 'cooked'; line: Line; reason: WasteReason | null; note: string };

/** §8.1 Undo entry: a note, and the optional "Enter the correct amount" form that becomes the replacement. */
export type UndoForm = { kind: 'undo'; event_id: string; entry_type: string; summary: string; note: string; correct: MoveForm | null };

export type OpenForm = MoveForm | UndoForm;

export interface Draft {
  counts: Record<string, CountDraft>;
  form: OpenForm | null;
}

export const EMPTY_DRAFT: Draft = { counts: {}, form: null };

const DRAFT_KEY = 'pos.inventory.draft';
const UNIT_KEY = 'pos.inventory.unit';

export const draftKey = (branchId: string, businessDayId: string, staffId: string): string => `${DRAFT_KEY}.${branchId}.${businessDayId}.${staffId}`;

export function loadDraft(key: string): Draft {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return EMPTY_DRAFT;
    const v = JSON.parse(raw) as Partial<Draft> | null;
    if (v === null || typeof v !== 'object') return EMPTY_DRAFT;
    return { counts: v.counts !== null && typeof v.counts === 'object' ? v.counts : {}, form: v.form ?? null };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveDraft(key: string, d: Draft): void {
  try {
    if (Object.keys(d.counts).length === 0 && d.form === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(d));
  } catch {
    /* private window or a full store: the typed values stay on screen only */
  }
}

/**
 * §6 command_id idempotency (§6.1 "retransmit → stored result"): the command_id of each sent payload whose answer was
 * lost, by `<command>:<payload JSON>`, beside the draft (same key + ".pending"), so a retry — after a remount or an
 * app restart too — re-sends the same id. Cleared on a definite answer (2xx or a refusal).
 */
export type Pending = Record<string, string>;

const pendingKey = (key: string): string => `${key}.pending`;
/** the page's own copy, used only when the store failed (a private window or a full store): kept as long as the page */
const pendingInMemory = new Map<string, Pending>();

export function loadPending(key: string): Pending {
  const kept = pendingInMemory.get(key);
  if (kept !== undefined) return kept;
  try {
    const raw = window.localStorage.getItem(pendingKey(key));
    const v = raw === null ? null : (JSON.parse(raw) as unknown);
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Pending) : {};
  } catch {
    return {};
  }
}

export function savePending(key: string, p: Pending): void {
  const empty = Object.keys(p).length === 0;
  try {
    if (empty) window.localStorage.removeItem(pendingKey(key));
    else window.localStorage.setItem(pendingKey(key), JSON.stringify(p));
    pendingInMemory.delete(key);
  } catch {
    if (empty) pendingInMemory.delete(key);
    else pendingInMemory.set(key, p);
  }
}

export function lastUnit(deviceId: string, stockItemId: string): string | null {
  try {
    return window.localStorage.getItem(`${UNIT_KEY}.${deviceId}.${stockItemId}`);
  } catch {
    return null;
  }
}

export function rememberUnit(deviceId: string, stockItemId: string, unit: string): void {
  try {
    window.localStorage.setItem(`${UNIT_KEY}.${deviceId}.${stockItemId}`, unit);
  } catch {
    /* ignore */
  }
}
