import type { DraftStore } from '../contracts';

// ⚠️ 02b v1.0.62 DN-B83 (QA25T-2 MAJOR): an unsent cart is never lost to a kill or a restart, and never invisible. A
// kill runs no unmount, so when the page starts (before its first sign-in, no order screen open) every draft this
// device left — neither held nor a first Send in flight (DN-B53 has its own flow) — is held: the floor's "{n} held"
// (02a DN-102), Held, Open orders and the table's "1 order not sent · Resume" show it, and Resume puts its lines back.

/** Hold every left draft of this device; the number held. Never throws: a store that cannot be read holds nothing. */
export async function holdLeftDrafts(drafts: DraftStore, device_id: string): Promise<number> {
  if (drafts.listDevice === undefined) return 0;
  try {
    const left = (await drafts.listDevice(device_id)).filter((d) => !d.held && d.inflight === undefined);
    await Promise.all(left.map((d) => drafts.put({ ...d, held: true })));
    return left.length;
  } catch {
    return 0;
  }
}
