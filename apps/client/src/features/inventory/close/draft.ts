import type { RecordCountRequest, RecordWasteRequest } from '@pos/events';
import type { WasteReason } from '../qty';

// 08 v1.4 Part D §6 (the local draft per (branch, business_day_id, staff), as ../draft.ts) for the Close section: the
// open cooked-leftover prompt (Dp-4) and the "close without a recount" choice. Its command_ids sit beside it
// (`<key>.pending`, ../draft.ts loadPending / savePending). Browser storage only: a private window or a full store
// loses the draft, never the screen.

/**
 * Dp-4: the leftover prompt. `sent` = the two payloads as first sent (the recount computed from the count shown then),
 * kept until both are answered, so a retry re-sends the same two commands with the same ids even after the day view
 * shows the new count.
 */
export interface Leftover {
  stock_item_id: string;
  qty: string;
  reason: WasteReason | null;
  note: string;
  sent: { waste: RecordWasteRequest; count: RecordCountRequest } | null;
  /** the hub answered the waste (stored): Cancel warns that the recount is still needed */
  waste_saved?: true;
}

export interface CloseDraft {
  leftover: Leftover | null;
  /** ⚠️ 08 v1.4.4 S1a-4: the prompts Back left behind, by item */
  kept: Record<string, Leftover>;
  confirmAfter: boolean;
}

export const EMPTY_CLOSE_DRAFT: CloseDraft = { leftover: null, kept: {}, confirmAfter: false };

/** beside the Inventory screen's draft key (../draft.ts draftKey) */
export const closeDraftKey = (inventoryDraftKey: string): string => `${inventoryDraftKey}.close`;

export function loadCloseDraft(key: string): CloseDraft {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return EMPTY_CLOSE_DRAFT;
    const v = JSON.parse(raw) as Partial<CloseDraft> | null;
    if (v === null || typeof v !== 'object') return EMPTY_CLOSE_DRAFT;
    return { leftover: v.leftover !== null && typeof v.leftover === 'object' ? v.leftover : null, kept: v.kept !== null && typeof v.kept === 'object' ? v.kept : {}, confirmAfter: v.confirmAfter === true };
  } catch {
    return EMPTY_CLOSE_DRAFT;
  }
}

export function saveCloseDraft(key: string, d: CloseDraft): void {
  try {
    if (d.leftover === null && Object.keys(d.kept).length === 0 && !d.confirmAfter) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(d));
  } catch {
    /* private window or a full store: the values stay on screen only */
  }
}
