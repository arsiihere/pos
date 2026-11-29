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
