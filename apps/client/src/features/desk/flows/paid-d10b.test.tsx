import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import type { DeskBill, DeskTodayRow } from '../data/types';
import { FIXTURE_MODES } from '../testing/desk-fake';
import { PaidPanel, ReturnGivePanel, type RefundPick } from './Paid';

// ⚠️ 05 v1.0.103 row D-10b (owner correction 2026-12-21; QA R3-08 leftovers (a), (b)): the picked refund mode chip
// shows the desk's selected look; after the give-back the paid panel says HOW it went back — "Refunded · Card · Rs 650"
// under the credit note, the approval code small (a staff screen only; never on paper).

let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const clock = () => '5:00 PM';

describe('[05 v1.0.103 D-10b (4); QA R3-08 leftover (a)] the picked refund mode is shown picked', () => {
  it('the chips are the desk\'s dk-reasons buttons; only the picked one has is-sel (and aria-pressed)', async () => {
    const bill = { splits: [{ payments: [] }], lines: [], returns: [] } as unknown as DeskBill;
    const ret = { return_id: 'r1', credit_invoice_ref: 'C000002', credit_minor: 65_000, refunds: [], refunded: false, at: 1_000, lines: [] } as unknown as Parameters<typeof ReturnGivePanel>[0]['ret'];
    const pick = (mode_id: string | null): RefundPick => ({ modes: FIXTURE_MODES, mode_id, reference: '', onPick: () => undefined, onReference: () => undefined });
    m.render(<ReturnGivePanel bill={bill} ret={ret} clock={clock} busy={false} err={null} onGive={() => undefined} refund={pick(null)} />);
    await flush(2);
    expect($('[data-refund-modes]')!.querySelector('.dk-reasons')).not.toBeNull();
    expect($$('.dk-reasons [data-refund-mode]')).toHaveLength(FIXTURE_MODES.length);
    expect($$('[data-refund-mode].is-sel')).toHaveLength(0);
    m.render(<ReturnGivePanel bill={bill} ret={ret} clock={clock} busy={false} err={null} onGive={() => undefined} refund={pick('card')} />);
    await flush(2);
    expect($$('[data-refund-mode].is-sel').map((b) => b.dataset['refundMode'])).toEqual(['card']);
    expect($('[data-refund-mode="card"]')!.getAttribute('aria-pressed')).toBe('true');
    expect($('[data-refund-mode="cash"]')!.className).not.toContain('is-sel');
  });
});

const row = { bill_id: 'B7', identifier: 'D1', order_type: 'delivery', opened_at: 1_000, closed_at: 2_000, taken_by_name: 'Sana', methods: [{ mode_id: 'card', name: 'Card' }], invoices: [], total_minor: 65_000, paid_minor: 0, returned_minor: 65_000, net_minor: 0, reopen_count: 0, reprint_count: 0 } as unknown as DeskTodayRow;
const withReturn = (over: Record<string, unknown>) => ({ splits: [], prints: [], returns: [{ return_id: 'R1', credit_invoice_ref: 'C000002', credit_invoice_id: 'C2', credit_minor: 65_000, refunds: [], refunded: true, at: 1_500, ...over }] }) as unknown as DeskBill;
const panel = (bill: DeskBill) => m.render(<PaidPanel bill={bill} row={row} clock={clock} onReprint={() => undefined} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} />);
const facts = () => {
  const dl = $('.dk-facts')!;
  return [...dl.querySelectorAll('dt')].map((d) => `${d.textContent} ${d.nextElementSibling?.textContent ?? ''}`.trim());
};

describe('[05 v1.0.103 D-10b (2); QA R3-08 leftover (b)] the paid panel says how the refund went back', () => {
  it('a card refund: "Refunded Card · Rs 650" under the credit note, its approval code small after it', () => {
    panel(withReturn({ refunded_by: [{ mode_id: 'card', mode_name: 'Card', amount_minor: 65_000, reference: 'AB1234' }] }));
    const f = facts();
    const at = f.findIndex((x) => x.startsWith('Credit note C000002'));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(f[at + 1]).toBe('Refunded Card · Rs 650 · AB1234');
    expect($('[data-paid-refunded="card"] small')!.textContent!.trim()).toBe('· AB1234');
  });

  it('a cash refund (no code), a refund read without the full view (no code): the mode and amount only', () => {
    panel(withReturn({ refunded_by: [{ mode_id: 'cash', mode_name: 'Cash', amount_minor: 65_000 }] }));
    expect(facts()).toContain('Refunded Cash · Rs 650');
    expect($('[data-paid-refunded="cash"] small')).toBeNull();
  });

  it('not given back yet, or an older hub (no refunded_by): no Refunded row', () => {
    panel(withReturn({ refunded: false }));
    expect(facts().some((x) => x.startsWith('Refunded'))).toBe(false);
    panel(withReturn({}));
    expect($('[data-paid-refunded]')).toBeNull();
  });
});
