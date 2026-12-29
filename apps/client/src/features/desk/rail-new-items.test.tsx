// 05 v1.0.64 D2 (D2-7): the desk row shows "+ new items" while the hub says a round came after the ask; never otherwise.
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import type { DeskRow } from './data/types';
import { BillRow } from './Rail';
import { SendingCtx } from './sending';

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

describe('[05 v1.0.64 D2-7] Rail "+ new items"', () => {
  it('shows the chip when new_items, not when false or absent (older hub)', () => {
    m = mount();
    m.render(<BillRow r={row({ new_items: true })} now={120_000} sel={false} onPick={() => {}} />);
    expect(m.text()).toContain('+ new items');
    m.render(<BillRow r={row({ new_items: false })} now={120_000} sel={false} onPick={() => {}} />);
    expect(m.text()).not.toContain('+ new items');
    m.render(<BillRow r={row({})} now={120_000} sel={false} onPick={() => {}} />);
    expect(m.text()).not.toContain('+ new items');
  });
});

describe('02q X-9: how the guests want to pay', () => {
  it('stands on the row while they have asked with a mode; nothing without', () => {
    m = mount();
    m.render(<BillRow r={row({ asked_mode: 'Card' })} now={120_000} sel={false} onPick={() => {}} />);
    expect(m.text()).toContain('Wants to pay: Card');
    m.render(<BillRow r={row({})} now={120_000} sel={false} onPick={() => {}} />);
    expect(m.text()).not.toContain('Wants to pay');
  });
});

describe('02q S-1a: the guests press Send while the cashier takes the money', () => {
  it('that table’s row says it, no other', () => {
    m = mount();
    const at = (seating_id: string) => (
      <SendingCtx.Provider value={new Set(['S1'])}>
        <BillRow r={row({ seating_id })} now={120_000} sel={false} onPick={() => {}} />
      </SendingCtx.Provider>
    );
    m.render(at('S1'));
    expect(m.text()).toContain('Is sending an order');
    m.render(at('S2'));
    expect(m.text()).not.toContain('Is sending an order');
  });
});
