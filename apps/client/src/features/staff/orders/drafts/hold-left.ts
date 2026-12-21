import type { Draft, DraftStore } from '../contracts';

// ⚠️ 02b v1.0.62 DN-B83 (QA25T-2 MAJOR): an unsent cart is never lost to a kill or a restart, and never invisible. A
// kill runs no unmount, so when the page starts (before its first sign-in, no order screen open) every draft this
// device left — neither held nor a first Send in flight (DN-B53 has its own flow) — is held: the floor's "{n} held"
// (02a DN-102), Held, Open orders and the table's "1 order not sent · Resume" show it, and Resume puts its lines back.

/**
 * Hold every left draft of this device; the number held. Never throws: a store that cannot be read holds nothing.
 * ⚠️ 12 v1.6 D-21 side 1 (DN-74): `onHeld` is told the drafts held, so each reopens at its person's next sign-in.
 */
export async function holdLeftDrafts(drafts: DraftStore, device_id: string, onHeld?: (held: readonly Draft[]) => void): Promise<number> {
  if (drafts.listDevice === undefined) return 0;
  try {
    const all = (await drafts.listDevice(device_id)).filter((d) => !d.held && d.inflight === undefined);
    // ⚠️ 12 v1.6 (QA R3-21): an addition left with nothing added (the board drawer's Add items, `{ lines: [], adds_to }`)
    // is no unsent order — removed, never held as an empty one
    const emptyAdd = (d: (typeof all)[number]) => (d.cart as { lines?: unknown[]; adds_to?: unknown } | null)?.adds_to !== undefined && ((d.cart as { lines?: unknown[] }).lines?.length ?? 0) === 0;
    await Promise.all(all.filter(emptyAdd).map((d) => drafts.remove(d.draft_id)));
    const left = all.filter((d) => !emptyAdd(d));
    await Promise.all(left.map((d) => drafts.put({ ...d, held: true })));
    onHeld?.(left);
    return left.length;
  } catch {
    return 0;
  }
}
