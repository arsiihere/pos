import { describe, expect, it } from 'vitest';
import { hubSearchQ, searchRows } from './model';
import type { DeskRow } from './data/types';
import { DESK_STRINGS } from './strings.gen';
import { displayLines, reprintCheckDue } from './DeskScreen';

// ⚠️ 05 v1.0.52 QA4-10 (R4-10, R3-17; docs/reviews/05-desk-qa4.md): QA searched "token 7" / "token 9" and found 0 — the
// hub names a token "#7" (the fixture said "7"). "9" worked.

const row = (identifier: string, order_type: DeskRow['order_type']) => ({ identifier, order_type, place_name: null, phone_last4: null }) as unknown as DeskRow;

describe('[05 v1.0.52 QA4-10 R4-10] "token 7" finds the hub\'s "#7"', () => {
  it('the To pay rail: "token 7" → #7 (not T7, not #17); "token 9" → #9 of an older day too', () => {
    const rows = [row('#7', 'takeaway'), row('T7', 'dine_in'), row('#17', 'takeaway'), row('#9 2026-11-30', 'takeaway')];
    expect(searchRows(rows, 'token 7').hits.map((r) => r.identifier)).toEqual(['#7']);
    expect(searchRows(rows, 'Token 9').hits.map((r) => r.identifier)).toEqual(['#9 2026-11-30']);
  });
  it('the Paid list asks the hub for the number', () => {
    expect(hubSearchQ('token 7')).toBe('7');
    expect(hubSearchQ('ٹوکن 9')).toBe('9');
    expect(hubSearchQ('T11')).toBe('T11');
  });
});

describe('[05 v1.0.52 QA4-22 R4-22, S8] the return dialog on a card bill', () => {
  it('never says "Paid by cash": the money goes back in cash whatever paid the bill', () => {
    expect(DESK_STRINGS['ret.how_back'][0]).toBe('Money goes back in cash');
    expect(DESK_STRINGS['ret.how_back'][0]).not.toMatch(/paid by/i);
  });
});

describe('[05 v1.0.52 QA4-15 R4-15, S9] "Print the new check bill" only after a check bill really printed', () => {
  const base = { state: 'open', splits: [{ state: 'open' }], check_bill: { total_minor: 1_230_200, printed_at: 1 }, totals_default: { total_minor: 1_180_200 } };
  it('QA Family 2: its check bill never printed (the job failed / was cancelled) → not asked; a printed one → asked', () => {
    expect(reprintCheckDue({ ...base, prints: [{ doc_kind: 'check', state: 'failed' }] } as never)).toBe(false);
    expect(reprintCheckDue({ ...base, prints: [{ doc_kind: 'check', state: 'cancelled' }] } as never)).toBe(false);
    expect(reprintCheckDue({ ...base, prints: [{ doc_kind: 'check', state: 'printed' }] } as never)).toBe(true);
  });
});

describe('[05 v1.0.52 QA4-26 R4-26] the customer display shows "2× Naan" as one row', () => {
  it('two rounds of 1 Naan (Rs 60 each) → one row 2× Naan Rs 120; a free one left out; another price its own row', () => {
    const l = (id: string, name: string, units: number, base_minor: number, tags: string[] = []) => ({ order_item_id: id, name, units, base_minor, tags }) as never;
    expect(displayLines([l('a', 'Naan', 1, 6_000), l('b', 'Daal', 1, 45_000), l('c', 'Naan', 1, 6_000), l('d', 'Naan', 1, 6_000, ['comp']), l('e', 'Naan', 1, 8_000)])).toEqual([
      { name: 'Naan', qty: 2, line_minor: 12_000 },
      { name: 'Daal', qty: 1, line_minor: 45_000 },
      { name: 'Naan', qty: 1, line_minor: 8_000 },
    ]);
  });
});
