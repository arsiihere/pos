// 14 v0.3 P-46: what the day report says about suppliers. Pure: the hub gives it every line.
import { balanceOf, settleBills, type SupplierLine } from './settle.js';

export interface SupplierDayLine extends SupplierLine {
  supplier_id: string;
  /** the business day it was written in; null = after the last one closed */
  business_day_id: string | null;
  source: 'counter' | 'owner' | 'bank' | null;
  undoes_kind: string | null;
  /** the drawer it moved */
  shift_id: string | null;
  corrects_entry_id: string | null;
}

export interface SupplierDay {
  /** inside petty cash: from the drawer to suppliers, and from them into it */
  counter_minor: number;
  counter_back_minor: number;
  owner_minor: number;
  bank_minor: number;
  /** to the owner's hand or bank */
  owner_back_minor: number;
  /** a counter entry put right after its shift: in no petty cash */
  put_right: Array<{ from_minor: number; to_minor: number | null }>;
  owed_minor: number;
  advance_minor: number;
  to_follow: number;
}

/** null = nobody has a line yet. */
export function supplierDay(lines: readonly SupplierDayLine[], business_day_id: string): SupplierDay | null {
  if (lines.length === 0) return null;
  const day: SupplierDay = { counter_minor: 0, counter_back_minor: 0, owner_minor: 0, bank_minor: 0, owner_back_minor: 0, put_right: [], owed_minor: 0, advance_minor: 0, to_follow: 0 };
  const today = lines.filter((l) => l.business_day_id === business_day_id);
  const written = new Set(today.filter((l) => l.undoes_entry_id === null).map((l) => l.entry_id));
  const corrected = new Map(today.flatMap((l) => (l.corrects_entry_id === null ? [] : [[l.corrects_entry_id, l] as const])));
  for (const l of today) {
    const kind = l.kind === 'undone' ? l.undoes_kind : l.kind;
    if (kind !== 'paid' && kind !== 'money_back') continue;
    if (l.shift_id !== null) {
      if (kind === 'paid') day.counter_minor -= l.debt_minor;
      else day.counter_back_minor += l.debt_minor;
    } else if (l.source === 'counter') {
      if (l.undoes_entry_id !== null) day.put_right.push({ from_minor: Math.abs(l.debt_minor), to_minor: Math.abs(corrected.get(l.undoes_entry_id)?.debt_minor ?? 0) || null });
    } else if (l.undoes_entry_id === null || written.has(l.undoes_entry_id)) {
      if (kind === 'money_back') day.owner_back_minor += l.debt_minor;
      else if (l.source === 'bank') day.bank_minor -= l.debt_minor;
      else day.owner_minor -= l.debt_minor;
    }
  }
  const pages = new Map<string, SupplierDayLine[]>();
  for (const l of lines) {
    const own = pages.get(l.supplier_id);
    if (own === undefined) pages.set(l.supplier_id, [l]);
    else own.push(l);
  }
  for (const own of pages.values()) {
    const balance = balanceOf(own);
    if (balance > 0) day.owed_minor += balance;
    else day.advance_minor -= balance;
    day.to_follow += settleBills(own).bills.filter((b) => b.state === 'to_follow').length;
  }
  return day;
}
