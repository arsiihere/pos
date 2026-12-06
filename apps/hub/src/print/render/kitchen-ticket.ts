import { kvBlocks, type Doc, type DocBlock } from '@pos/domain';

// ⚠️ 03c v1.0.17 SL-8 (owner 2026-11-29 DESK-BUILD, R14; README P10 – P13): the kitchen ticket layout as
// `golden/kitchen-*.txt` — the inverse 2×2 order-type bar, an optional inverse FIRST bar, the station line, READY BY
// (1×2 bold), who, a double rule, items 2×2 on 80 mm / 1×2 on 58 mm upper case (`4 x NAAN`), modifiers `- …` bold (⚠️ 03c v1.0.19 PQ1-1), the
// order note. No internal ids. Pure (jobs.ts reads the data); 0 statements.

export interface KitchenTicketInput {
  /** `TOKEN 57` (⚠️ 03c v1.0.20 PQ8-1), `TABLE 7`, `PARKING LEA-4471`, `DELIVERY D12` */
  bar: string;
  /** `FIRST - TABLE 7 IS EATING` when a line is boosted / expedited, else null */
  first: string | null;
  /** a re-sent ticket (03c §3.5) */
  reprint: boolean;
  /** ⚠️ 05 v1.0.50 S6 (replaces QB-13's PAID - PACK): the bill's closing payment fired this food → the PAID bar */
  paid?: boolean;
  station: string;
  fired_text: string;
  /** the station's ready-by (12-hour), null when unknown → no READY BY line */
  ready_by_text: string | null;
  who: string | null;
  /** `** RETURN - FIX - was T4 Karahi **` lines (03c §3.3), before the items */
  returns: readonly string[];
  /** `name` printed upper case after the units: `4 x NAAN`, `3 x NAAN - FOR CHICKEN KARAHI` */
  /** ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): `part` = "1 of 2", printed as is after the name: `1 x FRESH LIME (1 of 2)` */
  items: ReadonlyArray<{ units: number; name: string; mods: readonly string[]; part?: string }>;
  note: string | null;
  /** ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39): the order note lost characters the paper cannot print → the bold NOTE_URDU line */
  note_urdu?: boolean;
}

/** ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39): printed (bold) under a note / name the printer's code page cannot print. */
export const NOTE_URDU = 'NOTE IN URDU - SEE SCREEN';

/** ⚠️ 05 v1.0.50 S6: the bar of food fired by the closing payment (replaces QB-13's "PAID - PACK"). */
export const PAID = 'PAID';

export function buildKitchenTicketDoc(t: KitchenTicketInput, cols: 32 | 48): Doc {
  const big = cols === 48 ? { w: 2 as const, h: 2 as const } : { h: 2 as const };
  const blocks: DocBlock[] = [
    ...(t.reprint ? [{ text: '** REPRINT **', bold: true, align: 'center' } as const] : []),
    { text: t.bar.toUpperCase(), w: 2, h: 2, bold: true, inverse: true, align: 'center' },
    ...(t.first === null ? [] : [{ text: t.first.toUpperCase(), bold: true, inverse: true, align: 'center' } as const]),
    ...(t.paid === true ? [{ text: PAID, bold: true, inverse: true, align: 'center' } as const] : []),
    ...kvBlocks(t.station.toUpperCase(), t.fired_text, cols, { bold: true }),
    ...(t.ready_by_text === null ? [] : kvBlocks('READY BY', t.ready_by_text, cols, { bold: true, h: 2 })),
    ...(t.who === null || t.who === '' ? [] : [{ text: t.who }]),
    ...t.returns.map((text): DocBlock => ({ text, bold: true })),
    { text: '='.repeat(cols) },
  ];
  // ⚠️ 05 v1.0.48 QB-19 (R2-38): an item wraps at a word and its name stays together: when "4 x NAME" is wider than a
  // line but the name fits one, the units go on their own line ("4 x" / "CHICKEN KARAHI - FULL"), never "... -" / "FULL"
  const perLine = cols === 48 ? cols / 2 : cols;
  for (const item of t.items) {
    const name = item.name.toUpperCase() + (item.part === undefined ? '' : ` (${item.part})`); // ⚠️ 03c v1.0.24 PQ2-2
    const one = `${item.units} x ${name}`;
    blocks.push({ text: one.length > perLine && name.length <= perLine ? `${item.units} x\n${name}` : one, bold: true, ...big });
    // ⚠️ 03c v1.0.19 PQ1-1 (D1-27): "- " (ASCII), never "»" (some code pages print "?")
    for (const m of item.mods) blocks.push({ text: `- ${m}`, bold: true });
  }
  const hasNote = t.note !== null && t.note !== '';
  if (hasNote || t.note_urdu === true) blocks.push({ rule: true });
  if (hasNote) blocks.push({ text: `NOTE: ${t.note}`, bold: true });
  if (t.note_urdu === true) blocks.push({ text: NOTE_URDU, bold: true }); // ⚠️ 03c v1.0.24 PQ2-1
  blocks.push({ cut: true });
  return { width_cols: cols, blocks };
}
