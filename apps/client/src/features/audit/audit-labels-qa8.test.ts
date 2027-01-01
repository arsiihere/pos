import { describe, expect, it } from 'vitest';
import { codeWords, entryActionText, entryReasonText, reasonText, targetSep } from './labels';
import { waitingKindName } from '../desk/data/manager-live';

// ⚠️ 05 v1.0.61 QA8-8 (R8-8): the activity log's labels come from ONE helper — a drop is "Cash to safe", a return's cash
// out "Given back", every reason code reads in words (never `wrong_item_billed`, `cold`, `drop`, `unknown`), and a row's
// target parts are spaced ("T7 · Cash", never "T7Cash"). QA8-3 (R8-3): an explained difference shows its typed note.

describe('[05 v1.0.61 QA8-8 R8-8] activity log labels from one helper', () => {
  it('a drop is "Cash to safe" (never "Petty cash"); a petty entry stays "Petty cash"', () => {
    expect(entryActionText({ action: 'petty_cash' }, { kind: 'drop', bag_no: 'B-40' })).toBe('Cash to safe');
    expect(entryActionText({ action: 'petty_cash' }, { kind: 'out' })).toBe('Petty cash');
  });

  it('a return\'s cash out is "Given back"; a payment in stays "Payment added"', () => {
    expect(entryActionText({ action: 'payment_added' }, { direction: 'out', return_id: 'R1' })).toBe('Given back');
    expect(entryActionText({ action: 'payment_added' }, { direction: 'out' })).toBe('Given back'); // 02q QA P1-33
    expect(entryActionText({ action: 'payment_added' }, { direction: 'in' })).toBe('Payment added');
  });

  it('every reason code in words, whatever the row: a request\'s reason, a difference\'s, a drop', () => {
    expect(reasonText('money_request_raised', 'wrong_item_billed')).toBe('Wrong item billed');
    expect(reasonText('money_request_answered', 'cold')).not.toBe('cold');
    expect(reasonText('shift_difference_explained', 'unknown')).toBe('Don’t know');
    expect(reasonText('petty_cash', 'drop')).toBe('Cash to safe');
    expect(reasonText('customer_archived', 'privacy_request')).toBe('The customer asked'); // 12r v0.10 §6.8
    // a code no label knows still reads as words, never snake_case
    expect(reasonText('money_request_raised', 'some_new_code')).toBe('Some new code');
  });

  it('[QA8-3] an explained difference: "Don\'t know" with its typed note', () => {
    expect(entryReasonText({ action: 'shift_difference_explained', reason: 'unknown', note_text: 'Recounted twice' })).toMatch(/^Don’t know.*Recounted twice/);
    expect(entryReasonText({ action: 'shift_difference_explained', reason: 'unknown', note_text: null })).toBe('Don’t know');
  });

  it('the target: " · " between the table and the text; a bare count keeps its space', () => {
    expect(targetSep({ table: 'T7', text: 'Cash' })).toBe(' · ');
    expect(targetSep({ table: 'T12', text: '×1' })).toBe(' ');
    expect(targetSep({ table: 'T7', text: null })).toBe('');
  });
});

describe('[05 v1.0.61 QA8-8 R8-8] a kind no label knows reads in words on the day close too', () => {
  it('codeWords and waitingKindName: never snake_case', () => {
    expect(codeWords('slip_warning')).toBe('Slip warning');
    expect(waitingKindName('some_new_kind')).toBe('Some new kind');
    expect(waitingKindName('reopen_bill')).not.toMatch(/_/);
  });
});
