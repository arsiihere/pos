// ⚠️ 05 v1.0.76 QA17-9 (MINOR, lead ruling): one list order on every counter — oldest asked first by its original time.
// After Imran approved Ali's discount on T4 + T5, Counter 2 (the one that asked) moved it to the top while Counter 1 kept
// T6 on top; Sana clicked the top row expecting T6. An approved bill keeps its place, with a "back" badge, no jump.
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import type { DeskRow } from './data/types';
import { Rail } from './Rail';

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

const row = (o: Partial<DeskRow>): DeskRow =>
  ({
    bill_id: null, seating_id: 'S1', order_id: null, identifier: 'G5', order_type: 'dine_in', state: 'projected',
    total_default_minor: 100_00, paid_minor: 0, due_minor: 100_00, open_total_minor: 100_00, open_paid_minor: 0,
    check_printed_at: null, opened_at: 0, open_minutes: 5, flagged: false, partly_paid: false, has_open_request: false,
    phone_last4: null, asked_at: 60_000, block_reasons: [], who_name: null, place_name: null, ready: false, approved: false,
    ...o,
  }) as unknown as DeskRow;

function rail(rows: DeskRow[]) {
  m = mount();
  m.render(
    <Rail
      rows={rows}
      search={null}
      mode="normal"
      rush={false}
      now={600_000}
      asOf={null}
      selKey={null}
      seg="pay"
      paidCount={null}
      takings={{ card_minor: null, bills: null, due_minor: null }}
      onPick={() => {}}
      onSeg={() => {}}
      onRetry={() => {}}
      onSearchFocus={() => {}}
      onTool={() => {}}
    />,
  );
  return [...m.container.querySelectorAll('.dk-row .dk-id')].map((x) => x.textContent);
}

describe('[05 v1.0.76 QA17-9] an approved bill keeps its place on the list', () => {
  const t6 = row({ seating_id: 'S6', identifier: 'T6', asked_at: 60_000 });
  const t45 = row({ seating_id: 'S45', identifier: 'T4 + T5', asked_at: 120_000 });
  it('the counter that asked (approved) lists the same order as the other counter: T6 first, T4 + T5 second, with "Back · approved"', () => {
    const asker = rail([t6, { ...t45, approved: true }]);
    const text = m!.text();
    m!.unmount();
    const other = rail([t6, t45]);
    expect(asker).toEqual(['T6', 'T4 + T5']);
    expect(asker).toEqual(other);
    expect(text).toContain('Back · approved');
  });
});
