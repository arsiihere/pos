import { renderText } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { encodeDoc, JOB_START } from '../../src/print/escpos';
import { clock12, dayText } from '../../src/print/render/jobs';
import { takeawaySlipReadyAt } from '../../src/print/render/ready-at';
import { buildTakeawaySlipDoc, customerFirstName, type TakeawaySlipInput } from '../../src/print/render/takeaway-slip';

const PKT = 5 * 3_600_000;
const placedAt = Date.UTC(2026, 10, 24, 8, 20);
const input: TakeawaySlipInput = {
  reprint: false,
  branch_name: 'LAKE CITY BRANCH',
  restaurant_phone: '042 3500 0000',
  customer_first_name: 'Ali',
  token: 57,
  ready_at_text: '1:42 PM',
  item_count: 1,
  total_text: 'Rs 60',
  placed_at_text: '1:20 PM',
  bill_code: 'POSB:K7F3K21Q9',
  paid: null,
};

// ⚠️ 03c v1.0.17 SL-7 (R14, R2-9): the layout is golden-tested (slips-golden.test.ts); here the bytes' frame and the
// builder's rules.
describe('[03c §3.11 #57, SL-7] takeaway slip', () => {
  it.each([32, 48] as const)('starts with the SL-1 job start and ends with the cut alone (SL-2, no feed) at %s columns', (width) => {
    const doc = buildTakeawaySlipDoc({ ...input, placed_at_text: clock12(placedAt, PKT) }, width);
    const bytes = [...encodeDoc(doc, width)];
    expect(bytes.slice(0, JOB_START.length)).toEqual([...JOB_START]);
    expect(bytes.slice(-4)).toEqual([0x1d, 0x56, 66, 0]);
    expect(doc.blocks.some((b) => 'feed' in b)).toBe(false);
    expect(doc.width_cols).toBe(width);
    expect(renderText(doc, width)).toContain('1 item - Rs 60 - 1:20 PM');
  });

  it.each([32, 48] as const)('[03c v1.0.45 CD-1; 08e QA P9-65] a carried token: its day on a line of its own under the number, normal size; without a day the slip is as it was (%s columns)', (width) => {
    const plain = buildTakeawaySlipDoc(input, width);
    expect(buildTakeawaySlipDoc({ ...input, day_text: null }, width)).toEqual(plain);
    const carried = buildTakeawaySlipDoc({ ...input, day_text: '7 Mar' }, width);
    const at = plain.blocks.findIndex((b) => 'text' in b && b.text === String(input.token));
    expect(carried.blocks.slice(0, at + 1)).toEqual(plain.blocks.slice(0, at + 1));
    expect(carried.blocks[at + 1]).toEqual({ text: '7 Mar', align: 'center' });
    expect(carried.blocks.slice(at + 2)).toEqual(plain.blocks.slice(at + 1));
  });

  it('labels a reprint and omits an unknown ready time', () => {
    const doc = buildTakeawaySlipDoc({ ...input, reprint: true, ready_at_text: null }, 32);
    expect(doc.blocks[0]).toEqual({ text: 'REPRINT', align: 'center', bold: true });
    expect(renderText(doc, 32)).not.toContain('Ready');
  });

  it.each(['', '   ', 'لاہور', 'ABCلاہور'])('omits an unprintable branch name %j', (branch_name) => {
    const doc = buildTakeawaySlipDoc({ ...input, branch_name }, 32);
    expect(doc.blocks[0]).toEqual({ text: '042 3500 0000', align: 'center' });
  });

  it('[DO-5] no phone line without a restaurant phone; no name line without a customer name; the first word only', () => {
    const doc = buildTakeawaySlipDoc({ ...input, restaurant_phone: null, customer_first_name: null }, 32);
    expect(doc.blocks[1]).toMatchObject({ text: 'TAKEAWAY - PAY AT COUNTER', inverse: true });
    expect(customerFirstName('  Muhammad Ali Raza ')).toBe('Muhammad');
    expect(customerFirstName('Abcdefghijklmnopqrstu')).toBe('Abcdefghijklmnop');
    expect(customerFirstName(null)).toBeNull();
    expect(customerFirstName('  ')).toBeNull();
  });

  it('prints PC437 letters and replaces an isolated unsupported letter (upper case, SL-7)', () => {
    const doc = buildTakeawaySlipDoc({ ...input, branch_name: 'Café ن' }, 32);
    expect(renderText(doc, 32)).toContain('CAFÉ ?');
    expect(encodeDoc(doc, 32)).toContain(0x90); // É
    expect(renderText(buildTakeawaySlipDoc({ ...input, branch_name: 'ABاب' }, 32), 32)).toContain('AB??');
  });

  it('prints the branch-local date across UTC midnight', () => {
    expect(dayText(Date.UTC(2026, 11, 31, 20), PKT)).toBe('1 Jan 2027');
  });
});

describe('[03c §3.11 #58] ready line for a token', () => {
  const root = {
    order_id: 'root', station_id: 's', stage: 'cooking' as const, serve_mode: 'sync',
    carry_ms: 0, cook_ms: 0, load_id: null, booked: null, done_at: null,
    started_at: 100, fired_at: null, fire_ms: null,
  };
  const addition = { ...root, order_id: 'addition', started_at: 150, serve_mode: 'immediate' };
  const state = {
    orders: { root: { promise_ms: 130, target_land_ms: 100 }, addition: { promise_ms: 180, target_land_ms: 150 } },
    stations: {},
    lines: { root, addition, cancelled: { ...root, order_id: 'cancelled', started_at: null } },
  };
  const orderIds = ['root', 'addition'];

  it('uses the latest customer time across live lines of both orders', () => {
    expect(takeawaySlipReadyAt(state, orderIds, null)).toBe(180);
  });

  it('uses pickup exactly when every live line lands on time, else the latest customer time', () => {
    expect(takeawaySlipReadyAt(state, orderIds, 150)).toBe(150);
    expect(takeawaySlipReadyAt(state, orderIds, 149)).toBe(180);
  });

  it('omits the ready line if any live line is unplanned', () => {
    const lines = { ...state.lines, addition: { ...addition, started_at: null } };
    expect(takeawaySlipReadyAt({ ...state, lines }, orderIds, 150)).toBeNull();
  });

  it('ignores served lines and omits the time if no lines are live', () => {
    const served = { ...addition, stage: 'served' as const };
    expect(takeawaySlipReadyAt({ ...state, lines: { root, served } }, orderIds, null)).toBe(130);
    expect(takeawaySlipReadyAt({ ...state, lines: { served } }, orderIds, null)).toBeNull();
  });
});
