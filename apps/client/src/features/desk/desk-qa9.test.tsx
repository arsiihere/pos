import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { paidParts, PayDone, PaySettled, receiptStateOf, receiptText } from './PayCol';

// ⚠️ 05 v1.0.62 (QA9, docs/reviews/05-desk-qa9.md): the desk's QA9 rules that live in one helper each.

describe('[05 v1.0.62 QA9-1 (R9-1); 03c v1.0.21 PQ9-1] the receipt line reads the hub\'s print state — never a fixed "Receipt printing"', () => {
  const job = (state: string, printer: string | null = 'Counter printer') => ({ job_id: 'J', doc_kind: 'receipt', state, printer_name: printer, last_error: null });
  it('failed (the printer unreachable, or the job behind a failing head) → "Not printed · Counter printer"', () => {
    const st = receiptStateOf([job('failed')]);
    expect(st).toEqual({ state: 'failed', error: null, printer: 'Counter printer' });
    expect(receiptText(st!)).toBe('Not printed · Counter printer');
  });
  it('printed only from the hub\'s ack → "Printed on Counter printer"', () => {
    expect(receiptText(receiptStateOf([job('printed')])!)).toBe('Printed on Counter printer');
  });
  it('waiting / printing → "Receipt printing on …"; the LAST receipt job counts; no receipt job → null', () => {
    expect(receiptText(receiptStateOf([job('printed'), job('waiting')])!)).toBe('Receipt printing on Counter printer');
    expect(receiptStateOf([{ ...job('failed'), doc_kind: 'check' }])).toBeNull();
  });
});

describe('[05 v1.0.62 QA9-10 (R9-10)] a mixed bill names every method it was paid by (paidParts, the one place)', () => {
  const modes = [
    { mode_id: 'cash', name: 'Cash', kind: 'cash' },
    { mode_id: 'card_hbl', name: 'HBL', kind: 'card' },
  ];
  it('the in-payments of every part, per method, in the order taken; out-payments are not money paid', () => {
    const splits = [
      { payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 147_400 }] },
      { payments: [{ mode_id: 'card_hbl', direction: 'in', amount_minor: 133_400 }, { mode_id: 'cash', direction: 'out', amount_minor: 4_400 }] },
    ];
    expect(paidParts(splits, modes)).toEqual([
      { name: 'Cash', amount: 147_400 },
      { name: 'Card · HBL', amount: 133_400 },
    ]);
  });
});

describe('[05 v1.0.62 QA9-6 (R9-6)] a reopened bill already paid: the done screen says "Already paid" — no method, no "Customer gave"', () => {
  let m: Mounted | null = null;
  afterEach(() => {
    m?.unmount();
    m = null;
  });
  it('PayDone with no method', () => {
    const noop = () => undefined;
    m = mount();
    m.render(
      <PayDone method={null} paid={130_100} gave={null} change={0} invoiceRef="QAS1" fiscalNumber={null} code={null} printed={{ state: 'none' }} next={null} waitChange nextIn={null} onPrintTo={noop} onReprint={noop} onNext={noop} />,
    );
    const hero = document.querySelector('.dk-done__hero')!.textContent ?? '';
    expect(hero).toContain('Already paid');
    expect(document.querySelector('[data-paid-by]')!.textContent).toBe('Already paid');
    expect(document.body.textContent).not.toMatch(/Customer gave|Cash/);
  });
  it('PaySettled is one button', () => {
    m = mount();
    m.render(<PaySettled disabled={false} onClose={() => undefined} />);
    expect([...document.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Close bill · already paid Enter']);
  });
});
