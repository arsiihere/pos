import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { csvOf } from './export';
import { entryActionText, entryReasonText, tappedAt, targetOf } from './labels';
import { entry, OFFSET } from './test-fixtures';

// ⚠️ 12r QA R-11 (04 v1.0.18 row U-2): a delivery row names its order, a rider row its rider, on the screen and in the CSV
const bare = { table_code: null, table_id: null, table_name: null, item_name: null, detail_json: '{}', amount_minor: null, approver_staff_id: null, approver_name: null, outcome: null, reason: null };
const back = entry({ ...bare, action: 'delivery_came_back', reason: 'refused', bill_identifier: 'DELIVERY D58' });
const settled = entry({ ...bare, action: 'rider_settled', subject_type: 'staff', subject_id: 'S1', order_id: null, amount_minor: 448_000, advance_staff_name: 'Kashif' });

afterEach(() => setLanguage('en'));

describe('[12r R-11] the activity log of a delivery', () => {
  it('the target is the order or the rider', () => {
    expect(targetOf(back).table).toContain('D58');
    expect(targetOf(settled)).toEqual({ table: null, text: 'Kashif' });
  });

  it('the CSV has them too; a row that is not of a delivery stays as it was', () => {
    const [, a, b, c] = csvOf([back, settled, entry({ ...bare, action: 'petty_cash', advance_staff_name: 'Ali', bill_identifier: '#6' })], OFFSET).split('\r\n');
    expect(a!.split(',')[4]).toContain('D58');
    expect(b!.split(',')[5]).toBe('Kashif');
    expect(c!.split(',').slice(4, 6)).toEqual(['', '']);
    // ⚠️ 12r v0.12 SW-3: with the rider app off the file is main's
    const [, offA, offB] = csvOf([back, settled], OFFSET, false).split('\r\n');
    expect(offA!.split(',')[4]).toBe('');
    expect(offB!.split(',')[5]).toBe('');
  });

  // ⚠️ 12r QA R-14 (12r v0.12 RC-2, 04 v1.0.19 row U-3)
  it('[R-14] a tap that arrived a minute or more later: the arrival stays the time, "tapped" is beside it, in the CSV too', () => {
    const late = (ms: number) => ({ ...back, detail_json: JSON.stringify({ happened_at: back.recorded_at - ms }) });
    expect(tappedAt(late(7 * 60_000))).toBe(back.recorded_at - 7 * 60_000);
    expect(tappedAt(late(60_000))).not.toBeNull();
    expect(tappedAt(late(59_999))).toBeNull();
    expect(tappedAt(back)).toBeNull(); // written before
    const time = (e: typeof back) => csvOf([e], OFFSET).split('\r\n')[1]!;
    expect(time(back)).toContain(',21:32,');
    expect(time(late(7 * 60_000))).toContain('"21:32, tapped 21:25"');
    setLanguage('ur');
    expect(time(late(7 * 60_000))).toContain('ٹیپ کیا');
  });

  it('a reason is never a raw code: the Came back and the write-off words, both languages', () => {
    expect(entryReasonText(back)).toBe('Refused at the door');
    expect(entryReasonText({ ...back, reason: 'wrong_address' })).toBe('Wrong address');
    expect(entryReasonText({ ...settled, action: 'rider_short_written_off', reason: 'unrecoverable' })).not.toBe('unrecoverable');
    setLanguage('ur');
    expect(entryReasonText(back)).not.toMatch(/[a-z]/);
  });
});

describe('[12r v0.12 DP-12, QA R-35] who carries a payment that never came', () => {
  const lost = (carried_by: { charge: 'cashier' | 'rider' | 'restaurant'; name: string | null } | null) => entry({ ...bare, action: 'payment_not_received', reason: 'not_in_account', amount_minor: 157_500, carried_by });
  const lifted = (owed_back_minor: number) => entry({ ...bare, action: 'door_payment_charge_lifted', bill_identifier: 'DELIVERY D80', advance_staff_name: 'Owais', amount_minor: 174_000, owed_back_minor });

  it('the row names him; an old row, or a payment that is not of the door, reads as it did', () => {
    const text = (e: ReturnType<typeof lost>) => entryActionText(e, {});
    expect(text(lost({ charge: 'cashier', name: 'Sana' }))).toBe('Not received: Sana');
    expect(text(lost({ charge: 'rider', name: 'Owais' }))).toBe('Not received: Owais');
    expect(text(lost({ charge: 'restaurant', name: null }))).toBe('Not received: the restaurant');
    expect(text(lost(null))).toBe('Payment not received');
  });

  it('a charge taken off: what was taken off, and what is owed back to him when he had repaid some; the CSV the same', () => {
    expect(entryReasonText(lifted(50_000))).toBe('Rs 500 owed back to him');
    expect(entryReasonText(lifted(0))).toBeNull();
    const [, a, b] = csvOf([lifted(50_000), lost({ charge: 'cashier', name: 'Sana' })], OFFSET).split('\r\n');
    expect(a).toContain('Rs 500 owed back to him');
    expect(a).toContain('1740');
    expect(b).toContain('Not received: Sana');
  });
});
