import { mapText, type Doc, type DocBlock } from '@pos/domain';

// 03c §3.11: the takeaway token slip. ⚠️ 03c v1.0.17 SL-7, 02b v1.0.36 DO-5 (owner 2026-11-29 DESK-BUILD, R2-9, G-36,
// R12; README P14): as `golden/token-*.txt` — the restaurant name (bold) and the **restaurant's** phone (receipt
// settings), the customer's first name only, the inverse 1×2 `TAKEAWAY - PAY AT COUNTER` bar (2×2 `TAKEAWAY - PAID`),
// `TOKEN` and the number once, 6×6 on 80 mm / 5×5 on 58 mm, `Ready ~time` 2×2 / 1×2, the items / total / time line, the
// bill code QR (05 DB-14) and the scan line. There is no customer phone field in this input, ever (R2-9). No trailing
// feed (SL-2).

export interface TakeawaySlipInput {
  reprint: boolean;
  branch_name: string;
  /** DO-5: the restaurant's phone from the receipt settings; null = no phone line */
  restaurant_phone: string | null;
  /** DO-5: the first word of the order's `customer_name`, ≤ 16 characters; null = no name line */
  customer_first_name: string | null;
  token: number;
  /** ⚠️ 03c v1.0.45 CD-1 (08e QA P9-65): the day of a token carried over a day close, "7 Mar"; null or absent = no line */
  day_text?: string | null;
  ready_at_text: string | null;
  /** ⚠️ 03c v1.0.35 PQ24-14: a token of counter items only — "Ready now" in place of `Ready ~time`; absent = false */
  ready_now?: boolean;
  /** the token's live item lines */
  item_count: number;
  /** "Rs 1,210": the token's items */
  total_text: string;
  /** ⚠️ 03c v1.0.29 PQ17-3 (QA17-15): "Card / digital Rs 5,040" — each other method's total when it differs; absent = none */
  other_totals?: readonly string[];
  placed_at_text: string;
  /** 05 DB-14 `billCodeOf`: the only QR on the slip */
  bill_code: string;
  /** a paid token (`by` = the method, "card"); null = pay at the counter */
  paid: { by: string | null } | null;
}

export function printableBranchName(name: string): string | null {
  const trimmed = name.trim().normalize('NFC');
  if (trimmed === '') return null;
  const letters = trimmed.match(/\p{L}/gu) ?? [];
  const unmapped = letters.filter((letter) => mapText(letter) === '?').length;
  return unmapped * 2 > letters.length ? null : mapText(trimmed);
}

/** DO-5: the first word of a customer name, ≤ 16 characters; null when none. */
export function customerFirstName(customer_name: string | null): string | null {
  const first = customer_name?.trim().split(/\s+/)[0] ?? '';
  return first === '' ? null : first.slice(0, 16);
}

/** 03c §3.11, SL-7: the token slip. */
export function buildTakeawaySlipDoc(input: TakeawaySlipInput, width_cols: 32 | 48): Doc {
  const { token, ready_at_text, placed_at_text, paid } = input;
  const name = printableBranchName(input.branch_name);
  const big = width_cols === 48 ? 6 : 5;
  const items = `${input.item_count} ${input.item_count === 1 ? 'item' : 'items'}`;
  const blocks: DocBlock[] = [];
  if (input.reprint) blocks.push({ text: 'REPRINT', align: 'center', bold: true });
  if (name !== null) blocks.push({ text: name.toUpperCase(), align: 'center', bold: true });
  if (input.restaurant_phone !== null && input.restaurant_phone.trim() !== '') blocks.push({ text: input.restaurant_phone, align: 'center' });
  if (input.customer_first_name !== null) blocks.push({ text: input.customer_first_name, align: 'center' });
  blocks.push(
    paid === null
      ? { text: 'TAKEAWAY - PAY AT COUNTER', h: 2, bold: true, inverse: true, align: 'center' }
      : { text: 'TAKEAWAY - PAID', w: 2, h: 2, bold: true, inverse: true, align: 'center' },
    { text: 'TOKEN', align: 'center', bold: true },
    { text: String(token), w: big, h: big, align: 'center', bold: true },
  );
  if (input.day_text != null) blocks.push({ text: input.day_text, align: 'center' });
  if (input.ready_now === true) {
    // ⚠️ 03c v1.0.35 PQ24-14: the receipt's "Ready now" and the ticket's READY NOW (05 counterOnlyLines)
    blocks.push({ text: 'Ready now', align: 'center', bold: true, ...(width_cols === 48 ? { w: 2 as const } : {}), h: 2 });
  } else if (ready_at_text !== null) {
    blocks.push({ text: `Ready ~${ready_at_text}`, align: 'center', bold: true, ...(width_cols === 48 ? { w: 2 as const } : {}), h: 2 });
  }
  blocks.push(
    {
      text: paid === null ? `${items} - ${input.total_text} - ${placed_at_text}` : `${items} - paid${paid.by === null ? '' : ` by ${paid.by}`} - ${placed_at_text}`,
      align: 'center',
    },
    ...(paid === null ? (input.other_totals ?? []).map((text) => ({ text, align: 'center' as const })) : []),
    { qr: input.bill_code },
    { text: paid === null ? 'Pay at the counter: show this to scan' : 'Show this slip at the pickup window.', align: 'center' },
    { cut: true },
  );
  // ⚠️ 03c v1.0.42 IM-2: the token slip is a customer slip — a picture on 80 mm
  return { width_cols, blocks, ...(width_cols === 48 && input.branch_name.trim() !== '' ? { picture: { brand: input.branch_name.trim(), initials: null } } : {}) };
}
