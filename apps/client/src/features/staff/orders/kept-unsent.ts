import { freeOrderHref } from '../shell/routes';
import type { Draft } from './contracts';

// ⚠️ 02a v1.1.23 DN-74 (lead ruling on the lane-05/net-flake report): a restored unsent order — this device's and this
// person's kept free-table cart with a Send in flight (02b §3.12 DN-2 `inflight`, DN-B53) — is opened by the tablet itself
// after sign-in ONLY if the person has not acted since the sign-in finished; else they stay where they are and the floor
// says so ("<table>'s order isn't sent · Open", the tile's "1 order not sent").

export interface KeptUnsent {
  table_id: string;
  /** the table's name when the cart was kept ("T7") */
  table_name: string;
  /** its order screen (the free table's route: the kept cart and its "1 order not sent" bar) */
  href: string;
}

/** The newest restored unsent order among a person's drafts, else null. */
export function keptUnsentOf(drafts: readonly Draft[]): KeptUnsent | null {
  const kept = drafts
    .filter((d) => !d.held && d.order_type === 'dine_in' && d.free_table === true && d.inflight !== undefined && d.table_id !== undefined)
    .sort((a, b) => b.updated_at - a.updated_at)[0];
  if (kept === undefined) return null;
  const table_id = kept.table_id!;
  return { table_id, table_name: kept.table_name ?? table_id, href: freeOrderHref(table_id, kept.party_size ?? 1) };
}

/** What the sign-in's landing does (DN-74): open the kept order, stay (the floor notice), or the landing as before. */
export type AfterSignIn = { kind: 'open'; kept: KeptUnsent } | { kind: 'stay'; kept: KeptUnsent } | { kind: 'landing' };

export function afterSignIn(kept: KeptUnsent | null, acted: boolean): AfterSignIn {
  if (kept === null) return { kind: 'landing' };
  return acted ? { kind: 'stay', kept } : { kind: 'open', kept };
}
