import { statementText } from '@pos/domain';
import type { SupplierStatementResponse } from '@pos/events';
import { shownRupees } from '../owner/money';

// 14 v0.3 P-42: the statement as plain text, the same rows as the screen; no who, no notes, no reasons of ours.
export const copyText = (s: SupplierStatementResponse, lang: 'en' | 'ur'): string =>
  statementText({ today: s.today, supplier_name: s.supplier.name, from: s.from, to: s.to, before_minor: s.before_minor, after_minor: s.after_minor, rows: s.rows }, { lang, number: (m) => shownRupees(Math.abs(m)), money: (m) => `Rs ${shownRupees(Math.abs(m))}` });

/**
 * The restaurant's hub is plain HTTP, where `navigator.clipboard` does not exist: the box itself is copied then.
 * false = the browser refused; the text stays selected in its box for the person to copy.
 */
export async function copyFrom(box: HTMLTextAreaElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(box.value);
    return true;
  } catch {
    // no clipboard here, or it said no
  }
  box.focus();
  box.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  }
}
