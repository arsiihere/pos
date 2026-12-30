import { kvBlocks, printablePart, type Doc, type DocBlock } from '@pos/domain';

// 12r v0.10 §6.4a (03c v1.0.44 row P-1; goldens `door-return-slip-*.txt`): cash given back for a payment at the door, for the
// receiver's signature. The branch, the inverse DOOR PAYMENT RETURNED bar, the delivery and when it was approved, who gets
// it (a rider by name, a customer only as "Customer"), the cash, the method and what was found in its account, who asked and
// who approved. Never the payment's number, a phone or an address. A reprint says COPY. Pure; 0 statements.

export interface DoorReturnSlipInput {
  copy: boolean;
  branch_name: string;
  /** "D12" (another business day: "D12 2026-12-28") */
  token_label: string;
  /** "30 Dec 1:34 PM": the approval */
  time_text: string;
  /** null = the customer */
  rider_name: string | null;
  cash_text: string;
  /** null = no payment behind it: money of a lifted charge, or extra cash */
  found: { mode_name: string; seen_text: string } | null;
  asked_by: string;
  approved_by: string;
}

export function buildDoorReturnSlipDoc(input: DoorReturnSlipInput, cols: 32 | 48): Doc {
  const plain = (s: string) => printablePart(s).text;
  const big = cols === 48 ? { w: 2 as const, h: 2 as const } : { h: 2 as const };
  const blocks: DocBlock[] = [
    ...(input.copy ? [{ text: '** COPY **', bold: true, align: 'center' } as const] : []),
    { text: plain(input.branch_name), bold: true, align: 'center' },
    { text: 'DOOR PAYMENT RETURNED', h: 2, bold: true, inverse: true, align: 'center' },
    ...kvBlocks(input.token_label, input.time_text, cols, { bold: true }),
    { text: '='.repeat(cols) },
    { text: `Paid to: ${input.rider_name === null ? 'Customer' : `${plain(input.rider_name)} (rider)`}`, bold: true },
    { text: input.cash_text, ...big, bold: true, align: 'center' },
    ...(input.found === null ? [] : kvBlocks(`Found in ${plain(input.found.mode_name)}`, input.found.seen_text, cols)),
    { text: '='.repeat(cols) },
    { text: `Asked by ${plain(input.asked_by)}, approved by ${plain(input.approved_by)}` },
    { text: ' ' },
    { text: ' ' },
    { text: `Signature: ${'_'.repeat(cols - 11)}` },
    { cut: true },
  ];
  return { width_cols: cols, blocks };
}
