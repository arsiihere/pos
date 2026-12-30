// ⚠️ 05 v1.0.56 L1 (lead 2026-12-02, R5-54; supersedes 05 v1.0.48 QB-16's engine read): QA's token slips said
// 7:19–7:46 while the receipts of Tokens 1–6 all said "Ready ~7:18", and Token 10's kitchen ticket said 7:43 against its
// slip's 7:46. One ready time per token: computed once at accept, stored on the order, printed everywhere; a kitchen
// delay never rewrites it.
import { describe, expect, it } from 'vitest';
import { tokenReadyAt } from '../../src/billing/print/ready-times';
import { tokenReadyOf } from '../../src/print/render/ready-at';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 14, 0); // 7:00 PM PKT
const order = (ready_at_ms: number | null) => ({ order_type: 'takeaway' as const, placed_by: 'S1', token: 10, car_number: null, ready_at_ms });

describe('[05 v1.0.56 L1 R5-54] a token\'s one ready time', () => {
  it('Token 10: the receipt prints the stored 7:46 — the same as its slip — however late the kitchen runs', () => {
    expect(tokenReadyAt([order(T0 + 46 * MIN)])).toBe(T0 + 46 * MIN);
  });
  it('a token with an addition: the latest of its orders\' stored times; an order with none adds nothing', () => {
    expect(tokenReadyAt([order(T0 + 19 * MIN), order(T0 + 31 * MIN), order(null)])).toBe(T0 + 31 * MIN);
    expect(tokenReadyAt([order(null)])).toBeNull();
  });
  it('tokenReadyOf leaves cancelled orders out', () => {
    expect(tokenReadyOf([{ cancelled_at: null, ready_at_ms: T0 + 10 * MIN }, { cancelled_at: T0, ready_at_ms: T0 + 50 * MIN }])).toBe(T0 + 10 * MIN);
  });
});

// ⚠️ 05 v1.0.76 QA17 NIT 40: Token 4's receipt printed at 4:37 said "Ready ~4:24 AM - show this at pickup" — a time
// already past is a promise kept, not one to print: the stored time stays (L1), the receipt then just says to show it
describe('[05 v1.0.76 QA17 NIT 40] a receipt printed after the ready time prints no past time', () => {
  it('ready 4:24, printed 4:37 → no time; printed 4:10 → 4:24', async () => {
    const { receiptReadyText } = await import('../../src/billing/print/ready-times');
    const off = 5 * 3_600_000;
    const at424 = Date.UTC(2026, 11, 1, 23, 24); // 4:24 AM PKT
    expect(receiptReadyText(at424, at424 + 13 * MIN, off)).toBeNull();
    expect(receiptReadyText(at424, at424 - 14 * MIN, off)).toBe('4:24 AM');
    expect(receiptReadyText(null, at424, off)).toBeNull();
  });
});

// ⚠️ 05 v1.0.81 QA21-11: Chai on a counter station (01a `is_counter`, "ready at once"): the ticket said READY NOW and
// the list "Ready — hand over", but the receipt said "Ready ~12:31". The receipt's token block says Ready now when
// every invoice line is a counter line; a kitchen line (or a line the engine no longer holds) keeps the stored time.
describe('[05 v1.0.81 QA21-11] counterOnlyInvoice', () => {
  it('[05 v1.0.81 QA21-11] all lines on a counter station → true; one kitchen line, an unknown line or no counter → false', async () => {
    const { counterOnlyInvoice } = await import('../../src/billing/print/ready-times');
    const config = { stations: [{ station_id: 'K', is_counter: false }, { station_id: 'C', is_counter: true }] } as unknown as Parameters<typeof counterOnlyInvoice>[1];
    const state = { lines: { chai: { station_id: 'C' }, chai2: { station_id: 'C' }, karahi: { station_id: 'K' } } } as unknown as Parameters<typeof counterOnlyInvoice>[0];
    const inv = (...ids: string[]) => ({ lines: ids.map((order_item_id) => ({ order_item_id })) }) as unknown as Parameters<typeof counterOnlyInvoice>[2];
    expect(counterOnlyInvoice(state, config, inv('chai', 'chai2'))).toBe(true);
    expect(counterOnlyInvoice(state, config, inv('chai', 'karahi'))).toBe(false);
    expect(counterOnlyInvoice(state, config, inv('chai', 'gone'))).toBe(false);
    expect(counterOnlyInvoice(state, config, inv())).toBe(false);
    const noCounter = { stations: [{ station_id: 'C', is_counter: false }] } as unknown as Parameters<typeof counterOnlyInvoice>[1];
    expect(counterOnlyInvoice(state, noCounter, inv('chai'))).toBe(false);
  });
});

// ⚠️ 05 v1.0.88 QA24-14: THE "Ready now" rule (render/ready-at.ts), read by the receipt, the slip and open-orders
describe('[05 v1.0.88 QA24-14] counterOnlyLines / counterOnlyOrders', () => {
  it('counter lines only → true; a kitchen line, an unknown line, no live line or no config → false; a voided kitchen line does not count', async () => {
    const { counterOnlyLines, counterOnlyOrders } = await import('../../src/print/render/ready-at');
    const config = { stations: [{ station_id: 'K', is_counter: false }, { station_id: 'C', is_counter: true }] };
    const state = {
      lines: { kheer: { station_id: 'C', stage: 'added' }, karahi: { station_id: 'K', stage: 'cooking' }, voided: { station_id: 'K', stage: 'voided' } },
      orders: { o1: { line_ids: ['kheer', 'voided'] }, o2: { line_ids: ['kheer', 'karahi'] } },
    } as unknown as Parameters<typeof counterOnlyOrders>[0];
    expect(counterOnlyLines(state, config, ['kheer'])).toBe(true);
    expect(counterOnlyLines(state, config, ['kheer', 'voided'])).toBe(true);
    expect(counterOnlyLines(state, config, ['kheer', 'karahi'])).toBe(false);
    expect(counterOnlyLines(state, config, ['kheer', 'gone'])).toBe(false);
    expect(counterOnlyLines(state, config, ['voided'])).toBe(false);
    expect(counterOnlyLines(state, config, [])).toBe(false);
    expect(counterOnlyLines(state, null, ['kheer'])).toBe(false);
    expect(counterOnlyOrders(state, config, ['o1'])).toBe(true);
    expect(counterOnlyOrders(state, config, ['o2'])).toBe(false);
    expect(counterOnlyOrders(state, config, ['o1', 'missing'])).toBe(false);
  });
});

describe("02q X-9: the waiter's name on a receipt whose first order is a guest's", () => {
  it("the table's holder; nobody while nobody has taken it; a staff round names its taker as before", async () => {
    const { receiptLabels } = await import('../../src/billing/print/ready-times');
    const { GUEST_ACTOR_ID, UNCLAIMED_HOLDER } = await import('@pos/domain');
    const name = (placed_by: string, holder_staff_id: string) =>
      receiptLabels(
        { head: { seating: { seating_id: 'S1', holder_staff_id, primary_table_id: 'T1', table_ids: ['T1'] } }, config: { floors: [] }, orders: [{ order_type: 'dine_in', placed_by, token: null, car_number: null, ready_at_ms: null }], state: {}, invoice: { order_type: 'dine_in', lines: [] }, utc_offset_ms: 0, now: 0 } as never,
        (id) => `name of ${id}`,
      ).waiter_name;
    expect(name(GUEST_ACTOR_ID, 'bilal')).toBe('name of bilal');
    expect(name(GUEST_ACTOR_ID, UNCLAIMED_HOLDER)).toBeNull();
    expect(name('ali', 'bilal')).toBe('name of ali');
  });
});
