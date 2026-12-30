import { kvBlocks, type Doc, type DocBlock } from '@pos/domain';

// ⚠️ 03c v1.0.17 SL-8 (owner 2026-11-29 DESK-BUILD, R14; README P10 – P13): the kitchen ticket layout as
// `golden/kitchen-*.txt` — the inverse 2×2 order-type bar, an optional inverse FIRST bar, the station line, READY BY
// (1×2 bold), who, a double rule, items 2×2 on 80 mm / 1×2 on 58 mm upper case (`4 x NAAN`), modifiers `- …` bold (⚠️ 03c v1.0.19 PQ1-1), the
// order note. No internal ids. Pure (jobs.ts reads the data); 0 statements.

/** ⚠️ 03c v1.0.43 NP-1: an Urdu note; `instead` = the lines of PQ2-1 */
export interface NotePicture {
  picture: string;
  instead: readonly string[];
}

export interface KitchenTicketInput {
  /** `TOKEN 57` (⚠️ 03c v1.0.20 PQ8-1), `TABLE 7`, `PARKING LEA-4471`, `DELIVERY D12` */
  bar: string;
  /** `FIRST - TABLE 7 IS EATING` when a line is boosted / expedited, else null */
  first: string | null;
  /** a re-sent ticket (03c §3.5) */
  reprint: boolean;
  /** ⚠️ 05 v1.0.50 S6 (replaces QB-13's PAID - PACK): the bill's closing payment fired this food → the PAID bar */
  paid?: boolean;
  /**
   * ⚠️ 12 v1.4 row P-2 (owner 10 Dec): a delivery ticket's key paid state at print — the bold PAID / NOT PAID line under
   * the bar. Display only: it never blocks cooking, Ready, the hand-over or dispatch.
   */
  delivery_paid?: boolean;
  /** ⚠️ 12 v1.5 DR-8 (03c v1.0.40): an unpaid COD delivery prints CASH AT DOOR (an unpaid prepaid one NOT PAID) */
  delivery_cod?: boolean;
  station: string;
  fired_text: string;
  /** the station's ready-by (12-hour), null when unknown → no READY BY line */
  ready_by_text: string | null;
  /** ⚠️ 03c v1.0.25 PQ12-1 (QA12-8): a counter station's ticket (`is_counter: true`) → bold READY NOW in READY BY's place and size */
  ready_now?: boolean;
  who: string | null;
  /** `** RETURN - FIX - was T4 Karahi **` lines (03c §3.3), before the items */
  returns: readonly string[];
  /** `name` printed upper case after the units: `4 x NAAN`, `3 x NAAN - FOR CHICKEN KARAHI` */
  /** ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): `part` = "1 of 2", printed as is after the name: `1 x FRESH LIME (1 of 2)` */
  /** ⚠️ 03c v1.0.29 PQ17-1: `done_at_pass` → the bold DONE_AT_PASS line under the item (and its mods) */
  items: ReadonlyArray<{ units: number; name: string; mods: ReadonlyArray<string | NotePicture>; part?: string; done_at_pass?: boolean }>;
  note: string | null;
  /** ⚠️ 03c v1.0.24 PQ2-1 (lead H-15): a header text (table label, station, staff / customer name) lost characters → the bold NOTE_URDU line once, under the header */
  header_urdu?: boolean;
  /** ⚠️ 03c v1.0.43 NP-1: the order note as a picture, with `note` / `note_urdu` in its place where none can be drawn */
  note_picture?: string;
  /** ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39): the order note lost characters the paper cannot print → the bold NOTE_URDU line */
  note_urdu?: boolean;
}

/** ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39): printed (bold) under a note / name the printer's code page cannot print. */
export const NOTE_URDU = 'NOTE IN URDU - SEE SCREEN';
/** ⚠️ 03c v1.0.24 PQ2-1 (lead 2026-12-07): printed (bold) under a kitchen slip line whose name lost characters. */
export const NAME_URDU = 'NAME IN URDU - SEE SCREEN';

/** ⚠️ 05 v1.0.50 S6: the bar of food fired by the closing payment (replaces QB-13's "PAID - PACK"). */
export const PAID = 'PAID';
/** ⚠️ 12 v1.4 row P-2: a delivery whose key is not paid at print. */
export const NOT_PAID = 'NOT PAID';
export const CASH_AT_DOOR = 'CASH AT DOOR';

/** ⚠️ 03c v1.0.25 PQ12-1 (QA12-8): a "Ready at once" (counter) station's ticket, in place of READY BY <time>. */
export const READY_NOW = 'READY NOW';

/**
 * ⚠️ 03c v1.0.29 PQ17-1 (QA17-3, lead ruling 9 Dec): under a printer-only station's line that was done / served at the
 * Pass before its ticket printed. The lead's "DONE AT PASS · CHECK BEFORE MAKING": "·" is " - " on paper (PQ1-1, ASCII).
 */
export const DONE_AT_PASS = 'DONE AT PASS - CHECK BEFORE MAKING';

export function buildKitchenTicketDoc(t: KitchenTicketInput, cols: 32 | 48): Doc {
  const big = cols === 48 ? { w: 2 as const, h: 2 as const } : { h: 2 as const };
  const blocks: DocBlock[] = [
    ...(t.reprint ? [{ text: '** REPRINT **', bold: true, align: 'center' } as const] : []),
    { text: t.bar.toUpperCase(), w: 2, h: 2, bold: true, inverse: true, align: 'center' },
    ...(t.first === null ? [] : [{ text: t.first.toUpperCase(), bold: true, inverse: true, align: 'center' } as const]),
    ...(t.paid === true ? [{ text: PAID, bold: true, inverse: true, align: 'center' } as const] : []),
    ...(t.delivery_paid === undefined ? [] : [{ text: t.delivery_paid ? PAID : t.delivery_cod === true ? CASH_AT_DOOR : NOT_PAID, bold: true, align: 'center' } as const]), // ⚠️ 12 P-2
    ...kvBlocks(t.station.toUpperCase(), t.fired_text, cols, { bold: true }),
    ...(t.ready_now === true
      ? [{ text: READY_NOW, bold: true, h: 2 } as const] // ⚠️ 03c v1.0.25 PQ12-1
      : t.ready_by_text === null
        ? []
        : kvBlocks('READY BY', t.ready_by_text, cols, { bold: true, h: 2 })),
    ...(t.who === null || t.who === '' ? [] : [{ text: t.who }]),
    ...(t.header_urdu === true ? [{ text: NOTE_URDU, bold: true } as const] : []), // ⚠️ 03c v1.0.24 PQ2-1 (lead H-15)
    ...t.returns.map((text): DocBlock => ({ text, bold: true })),
    { text: '='.repeat(cols) },
  ];
  // ⚠️ 03c v1.0.24 PQ2-3 (QA2 D2-41, D1-38; replaces 05 v1.0.48 QB-19's split): the quantity stays on the name's line
  // ("1 x CHICKEN KARAHI FULL" wraps at a word under itself); the quantity is never alone on a line
  for (const item of t.items) {
    const name = item.name.toUpperCase() + (item.part === undefined ? '' : ` (${item.part})`); // ⚠️ 03c v1.0.24 PQ2-2
    // ⚠️ 03c v1.0.30 PQ18-26 (QA18-26; QA17 NIT 30): on 80 mm a line too long for double width (24) prints in double
    // height only (48 per line) — "1 x CHICKEN KARAHI - HALF" stays whole, never "1 x CHICKEN" / "KARAHI - HALF"
    const line = `${item.units} x ${name}`;
    blocks.push({ text: line, bold: true, ...(cols === 48 && line.length > cols / 2 ? { h: 2 as const } : big) });
    // ⚠️ 03c v1.0.19 PQ1-1 (D1-27): "- " (ASCII), never "»" (some code pages print "?")
    for (const m of item.mods) {
      if (typeof m === 'string') blocks.push({ text: `- ${m}`, bold: true });
      else blocks.push({ picture: m.picture, instead: m.instead.map((x) => ({ text: `- ${x}`, bold: true })) }); // ⚠️ 03c v1.0.43 NP-1
    }
    if (item.done_at_pass === true) blocks.push({ text: DONE_AT_PASS, bold: true, inverse: true }); // ⚠️ 03c v1.0.29 PQ17-1
  }
  const hasNote = t.note !== null && t.note !== '';
  if (hasNote || t.note_urdu === true) blocks.push({ rule: true });
  const note: Array<{ text: string; bold: true }> = [
    ...(hasNote ? [{ text: `NOTE: ${t.note}`, bold: true } as const] : []),
    ...(t.note_urdu === true ? [{ text: NOTE_URDU, bold: true } as const] : []), // ⚠️ 03c v1.0.24 PQ2-1
  ];
  blocks.push(...(t.note_picture === undefined ? note : [{ picture: t.note_picture, instead: note }])); // ⚠️ 03c v1.0.43 NP-1
  blocks.push({ cut: true });
  return { width_cols: cols, blocks };
}
