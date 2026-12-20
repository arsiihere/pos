import { kvBlocks, printablePart, type Doc, type DocBlock } from '@pos/domain';

// ⚠️ 12 v1.6 §3.8 S-4 (03c row P-1; goldens `settlement-slip-*.txt`; design frame "Rider slip and settlement slip"):
// the one slip a rider settle prints (no receipt per delivery, `CloseSplit { print_receipt: false }`). The inverse
// RIDER CASH bar, the rider and the time, one row per delivery (its cash brought, or "(paid)" with 0), the change money
// he took back, SHOULD BRING, RIDER GAVE, and the outcome — EXACT, EXTRA, SHORT - LOSS or SHORT - RIDER OWES (the
// manager's answer, S-7) — then who counted it on which device and who approved a short. The printers print ASCII only,
// so separators are " - ". Pure; 0 statements.

export interface SettlementSlipInput {
  rider_name: string;
  /** "10 Dec 1:34 PM" */
  time_text: string;
  /** per delivery, in the settle's order: the D-label, its cash brought (formatted), paid (door or before) */
  rows: ReadonlyArray<{ token_label: string; amount: string; paid: boolean }>;
  /** the float returned (formatted); null = none */
  float_text: string | null;
  should_text: string;
  given_text: string;
  outcome: { kind: 'exact' } | { kind: 'extra'; amount: string } | { kind: 'short_loss'; amount: string } | { kind: 'short_owed'; amount: string };
  /** "Sana, Counter 1" */
  counted_by: string;
  /** the approving manager of a short; null = none */
  approved_by: string | null;
}

export function buildSettlementSlipDoc(input: SettlementSlipInput, cols: 32 | 48): Doc {
  const rider = printablePart(input.rider_name).text;
  const counted = printablePart(input.counted_by).text;
  const approver = input.approved_by === null ? null : printablePart(input.approved_by).text;
  const outcome: [string, string] =
    input.outcome.kind === 'exact'
      ? ['EXACT', '']
      : input.outcome.kind === 'extra'
        ? ['EXTRA - IN THE DRAWER', input.outcome.amount]
        : input.outcome.kind === 'short_loss'
          ? ['SHORT - LOSS', input.outcome.amount]
          : ['SHORT - RIDER OWES', input.outcome.amount];
  const blocks: DocBlock[] = [
    { text: 'RIDER CASH', w: 2, h: 2, bold: true, inverse: true, align: 'center' },
    ...kvBlocks(rider, input.time_text, cols, { bold: true }),
    { text: '='.repeat(cols) },
    ...input.rows.flatMap((r) => kvBlocks(r.paid ? `${r.token_label} (paid)` : r.token_label, r.amount, cols)),
    ...(input.float_text === null ? [] : kvBlocks('Change money', input.float_text, cols)),
    { text: '='.repeat(cols) },
    ...kvBlocks('SHOULD BRING', input.should_text, cols, { bold: true }),
    ...kvBlocks('RIDER GAVE', input.given_text, cols, { bold: true }),
    ...kvBlocks(outcome[0], outcome[1], cols, { bold: true }).map((b): DocBlock => (input.outcome.kind === 'exact' ? b : { ...b, inverse: true })),
    { text: '-'.repeat(cols) },
    { text: `Counted by ${counted}` },
    ...(approver === null ? [] : [{ text: `Approved by ${approver}` }]),
    { cut: true },
  ];
  return { width_cols: cols, blocks };
}
