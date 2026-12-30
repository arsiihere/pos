import type { Unit } from '@pos/domain';
import type { ReceiptWire, ReceiveGoodsRequest } from '@pos/events';
import type { FormItem } from './forms';
import type { WasteReason } from './qty';

// 08 v1.4 Part D §6 ("the screen keeps typed, unsent values in localStorage per (branch, business_day_id, staff) as
// 01a S55 does for stock counts"), §8.1 ("the last unit used preselected from the device"). Browser storage only: a
// private window or a full store loses the draft, never the screen.

export interface Line {
  stock_item_id: string;
  unit: string;
  qty: string;
  pieces: string;
  /** the amount of the whole line, as typed */
  price: string;
  /** ⚠️ 08 v1.4.8 E5-13: the rate as typed; only one of `rate` and `price` is ever typed, the other is worked out */
  rate?: string;
  /** ⚠️ 08 v1.4.8 E5-18: the receipt's line this row was filled from */
  from?: number;
  /** ⚠️ 15 v0.3 O-26: of `qty`, what was bad and sent back, in the same unit; `charged` = it is in the bill all the same */
  bad?: { qty: string; charged: boolean } | undefined;
  /** ⚠️ 15 v0.3 O-18: ordered, and it did not come */
  absent?: true | undefined;
  /** ⚠️ 15 v0.3 O-18a: its number was written and its box left: only then the ordered weight is shown */
  seen?: true | undefined;
  /** ⚠️ 08 v1.4.4 S1a-4: text typed in the item's search and not picked yet */
  search?: string;
}

export interface CountDraft {
  text: string;
  unit: string;
  estimated: boolean;
}

export type FormDay = { id: string; date: string };

/**
 * `sent`: v1.4.4 marked a form sent without an answer; read once more after the upgrade (S1b-12), never written now.
 * ⚠️ 08 v1.4.5 S1b-9 `day`: the open day a move is typed for; null = not known yet, absent = a draft of v1.4.4 (its key's day).
 */
type Sent = { sent?: string | undefined; day?: FormDay | null };

/** ⚠️ 15 v0.3 O-18: an order these goods are for, as the person saw it */
export interface PickedOrder {
  order_id: string;
  order_no: number;
  due_date: string;
  seen_seq: number;
  lines: ReadonlyArray<{ order_line_id: string; stock_item_id: string; name: string; stock_unit: Unit; qty: number; arrived: number; rate_minor: number | null; closed_reason: string | null }>;
}
export type OrderRest = { due_date: string } | { close: 'had_none' | 'elsewhere' | 'not_needed' | 'was_bad' };
/** ⚠️ 15 v0.3: what a delivery says of its orders; nothing = the hub asks when one is open (O-23) */
export interface ForOrders {
  orders?: PickedOrder[] | undefined;
  separate?: true | undefined;
  /** O-24: absent = tomorrow, or an order's own later day */
  rest?: OrderRest | undefined;
  /** O-23 "Yes, order 41": what is typed is all that came; an item without a row did not */
  only_typed?: true | undefined;
  /** O-18: the order was picked in the form's list, not by "It came" */
  picked_here?: true | undefined;
  /** the bill's boxes are open: weights first, the bill after them */
  billing?: true | undefined;
  /** O-29: bad goods of a correction that have no good line */
  refused_only?: NonNullable<ReceiveGoodsRequest['refused']> | undefined;
}

export type Settle = 'later' | 'counter' | 'owner' | 'petty_cash';

export type MoveForm = Sent &
  (
    | ForOrders & { kind: 'receive'; /** ⚠️ 14 v0.3 P-19: the picked supplier's name; without `supplier_id` what stands in its search box */ supplier: string; supplier_id?: string | undefined; /** paid daily: the preset is the counter */ daily?: boolean | undefined; /** how it is paid, once chosen */ settle?: Settle | undefined; paid_note?: string | undefined; lines: Line[]; /** ⚠️ 08 v1.4.8 E5-14 (./bill.ts) */ total?: string | undefined; rounded?: string | undefined }
    | { kind: 'transfer'; from: string; lines: Line[] }
    | { kind: 'waste'; stage: 'raw' | 'cooked'; line: Line; reason: WasteReason | null; note: string }
  );

/** §8.1 Undo entry: a note, and the optional "Enter the correct amount" form that becomes the replacement. */
export type UndoForm = Sent & { kind: 'undo'; event_id: string; entry_type: string; summary: string; note: string; correct: MoveForm | null; /** ⚠️ 08 v1.4.8 E5-18: the receipt a correction was filled from */ receipt?: ReceiptWire; /** opened under Deliveries: of any day, so in the slot of the bills */ apart?: true };

export type ReceiveForm = Extract<MoveForm, { kind: 'receive' }>;
/** ⚠️ 08 v1.4.8 E5-17: a receipt's amounts */
export type PriceForm = Sent & { kind: 'price'; receipt: ReceiptWire; goods: ReceiveForm; note: string };
/** ⚠️ 08 v1.4.8 E5-20: only the bill of goods that night's count held; `of` = the refused entry */
export type BillForm = Sent & { kind: 'bill'; of: string; night: FormDay; /** that night's items, for a tablet with no day open */ items: FormItem[]; goods: ReceiveForm };

export type OpenForm = MoveForm | UndoForm | PriceForm | BillForm;
/** the forms of no day (E5-16, E5-20): in their own slot, `BillsDraft` */
export type ApartForm = UndoForm | PriceForm | BillForm;
export const isApart = (f: OpenForm): boolean => f.kind === 'price' || f.kind === 'bill' || (f.kind === 'undo' && f.apart === true);

export interface Draft {
  counts: Record<string, CountDraft>;
  /** the open form page (receive, transfer, waste) */
  form: MoveForm | null;
  /** ⚠️ 08 v1.4.4 S1a-4: the open Undo dialog (it opens over a form page too) */
  undo: UndoForm | null;
  /** ⚠️ 08 v1.4.4 S1a-4: what Back left behind, by `keptKey`; the same action opens it again, Cancel drops it */
  kept: Record<string, OpenForm>;
}

/** a v1.4.4 form's typed values, to compare with what it sent */
export const bare = (f: OpenForm): string => JSON.stringify({ ...f, sent: undefined });

export const EMPTY_DRAFT: Draft = { counts: {}, form: null, undo: null, kept: {} };

export const keptKey = (f: OpenForm): string => (f.kind === 'undo' ? `undo:${f.event_id}` : f.kind === 'price' ? `price:${f.receipt.event_id}` : f.kind === 'bill' ? `bill:${f.of}` : f.kind);

const DRAFT_KEY = 'pos.inventory.draft';
const UNIT_KEY = 'pos.inventory.unit';

export const draftKey = (branchId: string, businessDayId: string, staffId: string): string => `${DRAFT_KEY}.${branchId}.${businessDayId}.${staffId}`;

export function loadDraft(key: string): Draft {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return EMPTY_DRAFT;
    const v = JSON.parse(raw) as Partial<Draft> | null;
    if (v === null || typeof v !== 'object') return EMPTY_DRAFT;
    // a draft of v1.4.3 kept an open Undo in `form`
    const form = (v.form ?? null) as OpenForm | null;
    const undo = v.undo ?? (form !== null && form.kind === 'undo' ? form : null);
    // up to v1.4.4 an open form's older copy stayed in `kept`; a move form of that time has no `day` (08 v1.4.5 S1b-12)
    const copies = [undo, form !== null && form.kind !== 'undo' && form.day === undefined ? form : null].flatMap((f) => (f === null ? [] : [keptKey(f)]));
    return {
      counts: v.counts !== null && typeof v.counts === 'object' ? v.counts : {},
      form: form !== null && form.kind !== 'undo' ? (form as MoveForm) : null,
      undo,
      kept: v.kept !== null && typeof v.kept === 'object' ? Object.fromEntries(Object.entries(v.kept).filter(([k]) => !copies.includes(k))) : {},
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveDraft(key: string, d: Draft): void {
  try {
    if (Object.keys(d.counts).length === 0 && d.form === null && d.undo === null && Object.keys(d.kept).length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(d));
  } catch {
    /* private window or a full store: the typed values stay on screen only */
  }
}

/** ⚠️ 08 v1.4.8 E5-16 – E5-20: the forms about a delivery's bill, per (branch, staff): they stand with no day open too */
export interface BillsDraft {
  form: PriceForm | BillForm | null;
  undo: UndoForm | null;
  kept: Record<string, ApartForm>;
}
export const EMPTY_BILLS: BillsDraft = { form: null, undo: null, kept: {} };
export const billsKey = (branchId: string, staffId: string): string => `pos.inventory.bills.${branchId}.${staffId}`;
export function loadBills(key: string): BillsDraft {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Partial<BillsDraft> | null;
    return v === null || typeof v !== 'object' ? EMPTY_BILLS : { form: v.form ?? null, undo: v.undo ?? null, kept: v.kept ?? {} };
  } catch {
    return EMPTY_BILLS;
  }
}
export function saveBills(key: string, d: BillsDraft): void {
  try {
    if (d.form === null && d.undo === null && Object.keys(d.kept).length === 0) window.localStorage.removeItem(key);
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
