// S35 f keeps node:* out of the browser code; this test reads the desk's CSS from disk
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { bestMatch, payLaterKey } from './model';
import { Rail, RowTitle } from './Rail';
import type { DeskRow } from './data/types';

// ⚠️ 12 v1.6 (QA) bug 20 + bug 11 (desk path), 12 §4.3 BL-6: a delivery key on the Cash desk is "Delivery D12" (never the
// parking words "Car DELIVERY D12") in the list, the bill and the More sheet; it carries no takeaway "Pay later" mark
// (its money is the rider's at the door or the desk's before dispatch, 12 §3.4); typing "D12" + Enter opens D12 (the
// hint: Enter opens an exact match — QA's desk stayed on the empty pay column, Cash / Card greyed "—"); its row's
// chip cannot run under the amount.

const NOW = Date.UTC(2026, 11, 20, 17, 10);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const row = (o: Partial<DeskRow>): DeskRow =>
  ({
    bill_id: null, seating_id: null, order_id: 'o-d12', state: 'projected', identifier: 'DELIVERY D12', order_type: 'delivery', place_name: null, who_name: 'Ahmed Raza',
    due_minor: 13_000, paid_minor: 0, partly_paid: false, has_open_request: false, asked_at: null, opened_at: NOW - 600_000, block_reasons: [], hold: null,
    from_earlier_day: false, new_items: false, ready: false, approved: false, check_printed_at: null, ...o,
  }) as unknown as DeskRow;

describe('[12 v1.6 (QA) bug 20] a delivery on the Cash desk', () => {
  it('is titled "Delivery D12" (title, badge), never "Car DELIVERY D12", and has no "Pay later" chip', async () => {
    m.render(
      <Rail rows={[row({})]} search={null} mode="normal" rush={false} now={NOW} asOf={null} selKey={null} seg="pay" paidCount={0} takings={{ card_minor: null, bills: null, due_minor: null }} onPick={() => undefined} onSeg={() => undefined} onRetry={() => undefined} onSearchFocus={() => undefined} onTool={() => undefined} />,
    );
    await flush(2);
    const r = m.container.querySelector<HTMLElement>('.dk-row')!;
    expect(r.querySelector('b')!.textContent).toContain('Delivery D12');
    expect(r.textContent).not.toContain('Car');
    expect(r.textContent).not.toContain('DELIVERY');
    expect(r.querySelector('.dk-id')!.textContent).toBe('D12');
    expect(r.textContent).not.toContain('Pay later');
    expect(payLaterKey(row({}))).toBeNull();
  });

  it('the bill / More sheet title (RowTitle) reads "Delivery D12"', async () => {
    m.render(<RowTitle r={{ order_type: 'delivery', identifier: 'DELIVERY D12', place_name: null }} />);
    await flush(1);
    expect(m.container.textContent).toBe('Delivery D12');
  });

  it('"D12" (and "d12", "Delivery D12") + Enter is the exact match of DELIVERY D12', () => {
    const rows = [row({ order_id: 'o-d1', identifier: 'DELIVERY D1' }), row({})];
    for (const q of ['D12', 'd12', 'Delivery D12', 'DELIVERY D12']) expect(bestMatch(q, rows, [], 'pay')?.row.order_id, q).toBe('o-d12');
    expect(bestMatch('D1', rows, [], 'pay')?.row.order_id).toBe('o-d1');
  });

  it('a row chip never runs under the amount: the chip line\'s chips shrink with an ellipsis', () => {
    const css = readFileSync(join(__dirname, '../../../../../packages/ui-kit/components/staff-05-desk.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.dk-row__m > \.row\.dk-x-gap6 > \.tk-chip \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('max-width: 100%');
    expect(rule).toContain('overflow: hidden');
    expect(rule).toContain('text-overflow: ellipsis');
  });
});
