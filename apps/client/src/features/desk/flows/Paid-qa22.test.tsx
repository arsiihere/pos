import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import type { DeskBill, DeskTodayRow } from '../data/types';
import { duplicateNo, PaidPanel } from './Paid';

// ⚠️ 05 v1.0.84 QA22-2 (MINOR): T9 split into QAS000005 and QAS000006, QAS000006 reprinted once → QAS000005's "Print
// again" read "DUPLICATE #2" (the bill's count) while its paper said "DUPLICATE #1". The button counts per receipt.

let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const inv = (invoice_id: string, ref: string, split_no: number, reprint_count?: number) => ({
  invoice_id,
  invoice_ref: ref,
  fiscal_number: null,
  split_no,
  total_minor: 91_300,
  paid_at: 2_000,
  methods: [{ mode_id: 'cash', name: 'Cash' }],
  payers: [],
  ...(reprint_count === undefined ? {} : { reprint_count }),
});
const row = (invoices: unknown[], reprint_count: number): DeskTodayRow =>
  ({
    bill_id: 'B9',
    identifier: 'T9',
    order_type: 'dine_in',
    opened_at: 1_000,
    closed_at: 2_000,
    taken_by_name: 'Sana',
    methods: [{ mode_id: 'cash', name: 'Cash' }],
    invoices,
    total_minor: 141_000,
    paid_minor: 141_000,
    returned_minor: 0,
    net_minor: 141_000,
    reopen_count: 0,
    reprint_count,
  }) as unknown as DeskTodayRow;
const bill = { splits: [], returns: [], prints: [] } as unknown as DeskBill;
const clock = () => '11:40 PM';
const printAgain = () => [...m.container.querySelectorAll('button')].map((b) => b.textContent ?? '').find((l) => l.includes('DUPLICATE'));

describe('[05 v1.0.84 QA22-2] "Print again (DUPLICATE #n)" counts per receipt', () => {
  it('QAS000005 (never reprinted) reads #1 and QAS000006 (reprinted once) #2, though the bill counts 1 reprint', () => {
    const r = row([inv('I5', 'QAS000005', 1, 0), inv('I6', 'QAS000006', 2, 1)], 1);
    m.render(<PaidPanel bill={bill} row={r} clock={clock} onReprint={() => undefined} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} invoiceId="I5" />);
    expect(printAgain()).toContain('#1');
    m.render(<PaidPanel bill={bill} row={r} clock={clock} onReprint={() => undefined} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} invoiceId="I6" />);
    expect(printAgain()).toContain('#2');
  });

  it('an older hub (no per-receipt count) keeps the bill\'s count', () => {
    expect(duplicateNo({}, { reprint_count: 2 })).toBe(3);
    expect(duplicateNo(undefined, { reprint_count: Number.NaN })).toBe(1);
    expect(duplicateNo({ reprint_count: 0 }, { reprint_count: 5 })).toBe(1);
  });
});
