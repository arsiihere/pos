import { describe, expect, it } from 'vitest';
import { receiptStateOf, receiptText } from './PayCol';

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
