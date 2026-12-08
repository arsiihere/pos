// 05 v1.0.41 DB-11 (owner 2026-11-29 DESK-BUILD, R9, G-3, G-33, R2-5): the cash desk's search `q`, one rule for
// `GET /queries/bills-today` and `GET /queries/open-bills`. A row matches when any of these does:
// - a bill code / invoice ref / fiscal number: substring, case-insensitive;
// - a table name: prefix, case-insensitive; a token number: equal ("53", "#53"); a plate: substring, spaces ignored;
// - a customer name: a word's prefix, case-insensitive;
// - a phone: 02b v1.0.36 DO-4's shared key (`phoneQueryMatches`; ≥ 4 digits; the hub knows the full number, so a
//   query of ≥ 7 digits must end it) — the number itself is never sent, only its last 4; ⚠️ 05 v1.0.70 QA12-5: a
//   phone-shaped query only;
// - an amount: digits with an optional `Rs` and commas → `total_minor` equal at the currency exponent.
// Pure, in memory.
import { phoneNationalDigits, phoneQueryMatches } from '@pos/domain';

/** `q`: trimmed, at most 40 characters (the query schemas). */
export const DESK_QUERY_MAX = 40;

export interface DeskSearchFields {
  refs: readonly string[];
  table_name: string | null;
  token: number | null;
  plate: string | null;
  customer_name: string | null;
  /** the stored phone (hub memory only) */
  phone: string | null;
  total_minor: number;
}

const AMOUNT = /^(?:rs\.?\s*)?(\d{1,3}(?:,\d{3})+|\d+)$/i;
const PHONE_LIKE = /^[\d\s+()-]+$/;
const squash = (s: string) => s.replace(/[\s-]/g, '').toLowerCase();

export function deskQueryMatches(query: string, f: DeskSearchFields, currencyExponent: number): boolean {
  const text = query.trim();
  if (text === '') return true;
  const lower = text.toLowerCase();
  if (f.refs.some((r) => r.toLowerCase().includes(lower))) return true;
  if (f.table_name !== null && f.table_name.toLowerCase().startsWith(lower)) return true;
  if (f.token !== null && /^#?\d+$/.test(text) && Number(text.replace('#', '')) === f.token) return true;
  if (f.plate !== null && squash(text) !== '' && squash(f.plate).includes(squash(text))) return true;
  if (f.customer_name !== null && f.customer_name.toLowerCase().split(/\s+/).some((w) => w !== '' && w.startsWith(lower))) return true;
  // ⚠️ 05 v1.0.70 QA12-5: only a phone-shaped query (digits, spaces, +, -, brackets) is a phone — a bill number's
  // digits ("QAS000001") never are
  if (f.phone !== null && PHONE_LIKE.test(text)) {
    const national = phoneNationalDigits(f.phone);
    if (national.length >= 4 && phoneQueryMatches(text, { last4: national.slice(-4), national })) return true;
  }
  const amount = AMOUNT.exec(text);
  if (amount !== null && Number(amount[1]!.replace(/,/g, '')) * 10 ** currencyExponent === f.total_minor) return true;
  return false;
}
