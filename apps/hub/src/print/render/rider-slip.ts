import { kvBlocks, printablePart, type Doc, type DocBlock } from '@pos/domain';
import { NOTE_URDU } from './kitchen-ticket.js';

// ⚠️ 12 v1.4 §3.6 R-6 (03c row P-1; golden `rider-slip-*.txt`): the rider slip, one per delivery of a trip. The inverse
// DELIVERY bar, the area and the dispatch time, the address (the order's own copy), landmark, the customer's phone, the
// items, then COLLECT with the door price of each accepted method (methods with one price on one line; one bare
// amount when every price is equal) — or PAID. No customer name, no internal ids, no charge line among the items (the
// charge is inside the price). Free text prints its printable part, NOTE IN URDU once when one lost characters
// (03c PQ2-1). Pure; 0 statements.

export interface RiderSlipInput {
  reprint: boolean;
  /** "D12" (another business day: "D12 18 Dec") */
  token_label: string;
  area: string;
  /** the dispatch time, 12-hour */
  time_text: string;
  address: string;
  landmark: string | null;
  phone: string | null;
  items: ReadonlyArray<{ units: number; name: string }>;
  /** COLLECT lines ("Cash Rs 1,740", "JazzCash / Easypaisa Rs 1,580", or one "Rs 1,740"); null = PAID */
  collect: readonly string[] | null;
}

export function buildRiderSlipDoc(input: RiderSlipInput, cols: 32 | 48): Doc {
  const big = cols === 48 ? { w: 2 as const, h: 2 as const } : { h: 2 as const };
  const area = printablePart(input.area);
  const address = printablePart(input.address);
  const landmark = printablePart(input.landmark ?? '');
  const items = input.items.map((i) => ({ units: i.units, name: printablePart(i.name) }));
  const lost = area.lost || address.lost || landmark.lost || items.some((i) => i.name.lost);
  const blocks: DocBlock[] = [
    ...(input.reprint ? [{ text: '** REPRINT **', bold: true, align: 'center' } as const] : []),
    { text: `DELIVERY ${input.token_label}`.toUpperCase(), w: 2, h: 2, bold: true, inverse: true, align: 'center' },
    ...kvBlocks(area.text.toUpperCase(), input.time_text, cols, { bold: true }),
    { text: address.text, bold: true },
    ...(landmark.text === '' ? [] : [{ text: `Landmark: ${landmark.text}` }]),
    ...(input.phone === null || input.phone === '' ? [] : [{ text: `Phone: ${input.phone}`, bold: true }]),
    ...(lost ? [{ text: NOTE_URDU, bold: true } as const] : []),
    { text: '='.repeat(cols) },
    ...items.map((i): DocBlock => ({ text: `${i.units} x ${i.name.text.toUpperCase()}`, bold: true })),
    { text: '='.repeat(cols) },
  ];
  if (input.collect === null) blocks.push({ text: 'PAID', ...big, bold: true, inverse: true, align: 'center' });
  else {
    blocks.push({ text: 'COLLECT', bold: true, inverse: true, align: 'center' });
    input.collect.forEach((line, i) => blocks.push({ text: line, bold: true, ...(i === 0 ? { h: 2 as const } : {}) }));
  }
  blocks.push({ cut: true });
  return { width_cols: cols, blocks };
}

/**
 * R-6 (owner 12-Q37, T5-M2): the COLLECT lines from the key's door prices — methods with the same price on one line,
 * cash first, then by price; one bare amount when every accepted method has the same price.
 */
export function collectLines(prices: ReadonlyArray<{ name: string; due_minor: number }>, money: (minor: number) => string): string[] {
  const groups = new Map<number, string[]>();
  for (const p of prices) groups.set(p.due_minor, [...(groups.get(p.due_minor) ?? []), p.name]);
  if (groups.size === 1) return [money([...groups.keys()][0]!)];
  return [...groups].map(([due, names]) => `${names.join(' / ')} ${money(due)}`);
}
