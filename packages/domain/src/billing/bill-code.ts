// 05 v1.0.41 DB-14 (owner 2026-11-29 DESK-BUILD, R12): the short bill code printed as a QR on the check bill and the
// token slip, resolved by `GET /queries/bill-by-code`. Derived from the bill's stable id, so no table: `S` + the last
// 8 characters of the seating id (dine-in) or `K` + the last 8 of the bill key's root order id (takeaway / parking).
// Browser-safe, pure.

export const BILL_CODE_PREFIX = 'POSB:';
const SUFFIX_LEN = 8;

export type BillCodeRef = { seating_id: string } | { order_id: string };

export function billCodeOf(ref: BillCodeRef): string {
  const [tag, id] = 'seating_id' in ref ? ['S', ref.seating_id] : ['K', ref.order_id];
  return `${BILL_CODE_PREFIX}${tag}${id.slice(-SUFFIX_LEN).toUpperCase()}`;
}

export interface ParsedBillCode {
  kind: 'seating' | 'key';
  /** Upper case; compare with `upper(substr(id, -8))` (or the whole id when shorter). */
  suffix: string;
}

/** A scanned / typed code → its parts; `POSB:` optional, any case, whitespace trimmed. Null when malformed. */
export function parseBillCode(text: string): ParsedBillCode | null {
  let s = text.trim().toUpperCase();
  if (s.startsWith(BILL_CODE_PREFIX)) s = s.slice(BILL_CODE_PREFIX.length);
  const m = /^([SK])([0-9A-Z_-]{1,8})$/.exec(s);
  if (m === null) return null;
  return { kind: m[1] === 'S' ? 'seating' : 'key', suffix: m[2] as string };
}
