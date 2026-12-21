// 02b v1.0.36 DO-4 (owner 2026-11-29 DESK-BUILD, R9 / R2-5 / G-33): the DO-1 (2) phone key, shared by the takeaway
// queue (client) and the cash desk's searches on the hub (05 v1.0.41 DB-11: bills-today, open-bills). One rule.
// Browser-safe, pure.

/** A Pakistani number's national part: digits only; a leading `+92`, `92` (with ≥ 12 digits) or `0` dropped. */
export function phoneNationalDigits(text: string): string {
  const plus92 = text.trim().startsWith('+92');
  const d = text.replace(/\D/g, '');
  if (plus92 || (d.startsWith('92') && d.length >= 12)) return d.slice(2);
  if (d.startsWith('0')) return d.slice(1);
  return d;
}

/**
 * A query of ≥ 4 digits matches a phone when its national number ends with the phone's last 4; with the full national
 * number known, a query of ≥ 7 digits must also be its suffix (never another phone with the same last 4). A query of
 * 1 – 3 digits is never a phone (a token search).
 */
export function phoneQueryMatches(query: string, phone: { last4: string; national?: string }): boolean {
  const qn = phoneNationalDigits(query);
  if (qn.length < 4 || phone.last4.length < 4 || !qn.endsWith(phone.last4)) return false;
  return phone.national === undefined || qn.length < 7 || phone.national.endsWith(qn);
}

// ⚠️ Changed by 13 v1.0 (row Q-1, 02b v1.0.68): 02b's §3.1 phone rules live here, one validator for 02b and 13.
// `parsePhone` is a pure function, not a Zod schema: @pos/domain has no dependencies (CLAUDE.md); the hub's Zod schema
// (`orders/commands/submit-order.ts` Phone) is built from it.

/** 02b §3.1 / 13 P-1: `^\+?[\d\s-]+$` with 10–13 digits → the digits only; anything else → null. */
export function parsePhone(text: string): string | null {
  if (!/^\+?[\d\s-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13 ? digits : null;
}

/**
 * 02b v1.0.25 §3.1 Phone key (R1, owner 2026-11-24; run 1 m-2): the one canonical key of a stored phone, for matching
 * (02b `customer-orders`, 13 customers). Pure; never sent: no query body, frame or catch-up carries a key. A change here
 * is a migration with an `orders` checkpoint delete (and 13's `customer_phones` refold).
 */
export function phoneKey(phone: string): string {
  const d = phone.replace(/\D/g, ''); // rule 1 (the stored phone is already digits only)
  if (d.length === 11 && d.startsWith('0')) return `92${d.slice(1)}`; // rule 2: 0 + 10
  if (d.length === 12 && d.startsWith('92')) return d; // rule 3: 92 + 10
  if (d.length === 13 && d.startsWith('920')) return `92${d.slice(3)}`; // rule 3a: +92 0300 …
  if (d.length === 10 && d.startsWith('3')) return `92${d}`; // rule 3b: a mobile typed without its 0
  return d; // rule 4
}
