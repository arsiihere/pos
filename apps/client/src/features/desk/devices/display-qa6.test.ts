import { describe, expect, it, vi } from 'vitest';
import { displayRows } from '../DeskScreen';
import { createDeskDisplay } from './display';

// ⚠️ 05 v1.0.58 QA6-27 (R6-27): the customer display shows the bill's service charge, tax, discount and rounding lines
// (the hub summary's rows, as they are) and a token's ready time.
describe('[05 v1.0.58 QA6-27 R6-27] the customer display', () => {
  it('displayRows: the summary rows above the total, items and zero rows left out, tax with its rate', () => {
    const rows = [
      { kind: 'items', minor: 300_000 },
      { kind: 'discount', minor: -50_000 },
      { kind: 'service', minor: 15_000 },
      { kind: 'tax', minor: 42_400, rate_bp: 1600 },
      { kind: 'rounding', minor: 0 },
    ];
    expect(displayRows({ rows })).toEqual([
      { kind: 'discount', minor: -50_000 },
      { kind: 'service', minor: 15_000 },
      { kind: 'tax', minor: 42_400, rate_bp: 1600 },
    ]);
    expect(displayRows(null)).toEqual([]);
  });
  it('payAmount sends the rows and the ready time on the display channel', () => {
    const sent: unknown[] = [];
    const Chan = vi.fn(function (this: { postMessage: (m: unknown) => void; addEventListener: () => void; close: () => void }) {
      this.postMessage = (m) => sent.push(m);
      this.addEventListener = () => undefined;
      this.close = () => undefined;
    });
    vi.stubGlobal('BroadcastChannel', Chan);
    const d = createDeskDisplay({ modes: () => [], lang: () => 'en' });
    d.payAmount({ lines: [], total_minor: 100_000, rows: [{ kind: 'service', minor: 5_000 }], ready_by_ms: 1_700_000_000_000 });
    expect(sent.at(-1)).toMatchObject({ kind: 'cart', total_minor: 100_000, rows: [{ kind: 'service', minor: 5_000 }], ready_by_ms: 1_700_000_000_000 });
    vi.unstubAllGlobals();
  });
});
