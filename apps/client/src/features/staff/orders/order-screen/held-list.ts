import { useEffect, useState } from 'react';
import type { Draft, DraftStore } from '../contracts';
import { freeOrderHref, orderHref } from '../../shell/routes';

// 02b-TK C2-5 (02b v1.0.24 §8 Held; frame HeldDrawer; CHANGES §3 "Held: per counter"; ruling R3): the held drafts a
// person sees on this device — their own, and every takeaway / parking draft anyone held on this device (a counter
// is shared). A held dine-in draft stays with the person who held it (it belongs to their table). Newest first.
// A store without a device listing (an older one) gives this person's only.

export async function heldOnDevice(drafts: DraftStore, device_id: string, staff_id: string): Promise<Draft[]> {
  const all = drafts.listDevice === undefined ? await drafts.list(device_id, staff_id) : await drafts.listDevice(device_id);
  // the store lists this device's drafts only (and `list` this person's)
  return all.filter((d) => d.held && (d.staff_id === staff_id || d.order_type !== 'dine_in')).sort((a, b) => b.updated_at - a.updated_at);
}

/** ⚠️ 02b QA19-34: this person's held dine-in order of a table ("Keep it for T8"), the newest (`list`: heldOnDevice's) */
export function heldForTable(list: readonly Draft[], staff_id: string, table_id: string): Draft | null {
  return list.find((d) => d.order_type === 'dine_in' && d.staff_id === staff_id && d.table_id === table_id) ?? null;
}

/** ⚠️ 02b QA19-34: held dine-in orders per table (the floor's "1 order not sent") */
export function heldByTable(list: readonly Draft[]): ReadonlyMap<string, number> {
  const by = new Map<string, number>();
  for (const d of list) if (d.order_type === 'dine_in' && d.table_id !== undefined) by.set(d.table_id, (by.get(d.table_id) ?? 0) + 1);
  return by;
}

/**
 * ⚠️ 02a v1.1.33 DN-102 (QA25T-10): the floor's held drafts — every held draft this person sees on this device
 * (`count`, Held's number) and this person's held dine-in drafts per table (`tables`, the tile's "{n} held"). The phone
 * floor and the tablet floor read this one hook.
 */
export function useHeldMine(drafts: DraftStore, device_id: string, staff_id: string | null): { count: number; tables: ReadonlyMap<string, number>; list: readonly Draft[] } {
  const [held, setHeld] = useState<{ count: number; tables: ReadonlyMap<string, number>; list: readonly Draft[] }>({ count: 0, tables: new Map(), list: [] });
  useEffect(() => {
    if (staff_id === null) return;
    let live = true;
    void heldOnDevice(drafts, device_id, staff_id)
      .then((list) => live && setHeld({ count: list.length, tables: heldByTable(list.filter((d) => d.staff_id === staff_id)), list }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [drafts, device_id, staff_id]);
  return held;
}

/** ⚠️ 02a v1.1.33 DN-102 (QA25T-10): a held dine-in draft's order screen — the free table's route, else the seating's
 *  (with its table, DN-B42); Held's Resume and Open orders' held row go there */
export function heldDineHref(d: Draft): string {
  if (d.free_table === true && d.table_id !== undefined) return freeOrderHref(d.table_id, d.party_size ?? 1);
  return orderHref('dine_in', d.seating_id ?? d.draft_id, null, d.table_id ?? null);
}

/** ⚠️ 02a v1.1.33 DN-102: this person's held dine-in drafts (Open orders' held rows), newest first */
export const heldDineMine = (list: readonly Draft[], staff_id: string | null): Draft[] => list.filter((d) => d.order_type === 'dine_in' && d.staff_id === staff_id);
