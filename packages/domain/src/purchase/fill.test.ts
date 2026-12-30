import { describe, expect, it } from 'vitest';
import { arrivedEnough, fillOrders, orderDifference, type FillOrder } from './fill.js';

const kg = (n: number): number => Math.round(n * 1000);
const line = (order_line_id: string, stock_item_id: string, qty: number, arrived = 0, closed: FillOrder['lines'][number]['closed_reason'] = null) => ({ order_line_id, stock_item_id, qty, arrived, closed_reason: closed });
const order = (order_id: string, order_no: number, due_date: string, ...lines: FillOrder['lines']): FillOrder => ({ order_id, order_no, due_date, lines });

describe('fillOrders [15 O-21, T-11]', () => {
  it('12 ordered, 11 came: 11; the item of no picked order stands on the newest without a line', () => {
    const o = [order('A', 41, '2026-12-28', line('a1', 'CH', kg(12)))];
    expect(fillOrders(o, [{ stock_item_id: 'CH', qty: kg(11) }, { stock_item_id: 'GA', qty: kg(1) }])).toEqual([
      [{ order_id: 'A', order_line_id: 'a1', qty: kg(11) }],
      [{ order_id: 'A', order_line_id: null, qty: kg(1) }],
    ]);
  });
  it('13 of 12: what is over goes to the last order that holds it', () => {
    expect(fillOrders([order('A', 41, '2026-12-28', line('a1', 'CH', kg(12)))], [{ stock_item_id: 'CH', qty: kg(13) }])).toEqual([[{ order_id: 'A', order_line_id: 'a1', qty: kg(13) }]]);
  });
  it('order 41 closed 2 short and order 46 open 5: 7 kg fills 2 and 5, whatever the order they were picked in', () => {
    const o = [order('B', 46, '2026-12-30', line('b1', 'CH', kg(5))), order('A', 41, '2026-12-28', line('a1', 'CH', kg(12), kg(10), 'had_none'))];
    expect(fillOrders(o, [{ stock_item_id: 'CH', qty: kg(7) }])).toEqual([[{ order_id: 'A', order_line_id: 'a1', qty: kg(2) }, { order_id: 'B', order_line_id: 'b1', qty: kg(5) }]]);
    expect(fillOrders(o, [{ stock_item_id: 'CH', qty: kg(8) }])[0]).toEqual([{ order_id: 'A', order_line_id: 'a1', qty: kg(2) }, { order_id: 'B', order_line_id: 'b1', qty: kg(6) }]);
    expect(fillOrders(o, [{ stock_item_id: 'CH', qty: kg(1) }])[0]).toEqual([{ order_id: 'A', order_line_id: 'a1', qty: kg(1) }]);
  });
  it('[O-24; QA P8B-45] a line that lacks at most 2 % has arrived: another picked order that waits takes the goods', () => {
    const near = order('A', 42, '2026-12-28', line('a1', 'CH', kg(10), kg(9.8)));
    const o = [near, order('B', 45, '2026-12-30', line('b1', 'CH', kg(10)))];
    for (const came of [9.9, 10, 11]) expect(fillOrders(o, [{ stock_item_id: 'CH', qty: kg(came) }])[0]).toEqual([{ order_id: 'B', order_line_id: 'b1', qty: kg(came) }]);
    // also when it is the later one; and alone it takes what comes
    expect(fillOrders([{ ...near, due_date: '2026-12-31' }, o[1]!], [{ stock_item_id: 'CH', qty: kg(11) }])[0]).toEqual([{ order_id: 'B', order_line_id: 'b1', qty: kg(11) }]);
    expect(fillOrders([near], [{ stock_item_id: 'CH', qty: kg(0.2) }])[0]).toEqual([{ order_id: 'A', order_line_id: 'a1', qty: kg(0.2) }]);
  });
  it('two lines of one item share the rest', () => {
    expect(fillOrders([order('A', 41, '2026-12-28', line('a1', 'CH', kg(12))), order('B', 46, '2026-12-30', line('b1', 'CH', kg(5)))], [{ stock_item_id: 'CH', qty: kg(10) }, { stock_item_id: 'CH', qty: kg(4) }])).toEqual([
      [{ order_id: 'A', order_line_id: 'a1', qty: kg(10) }],
      [{ order_id: 'A', order_line_id: 'a1', qty: kg(2) }, { order_id: 'B', order_line_id: 'b1', qty: kg(2) }],
    ]);
  });
  it('a line closed with "came" or "declined" takes nothing', () => {
    for (const c of ['came', 'declined'] as const) {
      expect(fillOrders([order('A', 41, '2026-12-28', line('a1', 'CH', kg(12), 0, c))], [{ stock_item_id: 'CH', qty: kg(3) }])).toEqual([[{ order_id: 'A', order_line_id: null, qty: kg(3) }]]);
    }
  });
  it('a line that has all of it takes what is over', () => {
    expect(fillOrders([order('A', 41, '2026-12-28', line('a1', 'CH', kg(12), kg(12)))], [{ stock_item_id: 'CH', qty: kg(1) }])).toEqual([[{ order_id: 'A', order_line_id: 'a1', qty: kg(1) }]]);
  });
  it('random: what came is what is written, nothing below 1, never past a rest while a later order still waits', () => {
    let s = 11;
    const rnd = (n: number): number => (s = (s * 48271) % 2147483647) % n;
    for (let i = 0; i < 1000; i++) {
      const orders = Array.from({ length: 1 + rnd(4) }, (_, k) => order(`O${k}`, 40 + k, `2026-12-${10 + rnd(9)}`, line(`l${k}`, rnd(3) === 0 ? 'X' : 'CH', 1 + rnd(9000), rnd(9000))));
      const came = 1 + rnd(20_000);
      const [f] = fillOrders(orders, [{ stock_item_id: 'CH', qty: came }]);
      expect(f!.reduce((a, x) => a + x.qty, 0)).toBe(came);
      expect(f!.every((x) => x.qty > 0)).toBe(true);
      f!.slice(0, -1).forEach((x) => {
        const l = orders.find((o) => o.order_id === x.order_id)!.lines[0]!;
        expect(x.qty).toBeLessThanOrEqual(l.qty - l.arrived);
      });
    }
  });
});

describe('arrivedEnough [15 O-24]', () => {
  it('a rest of at most 2 % of the line counts as arrived: 11.8 of 12 is done, 11.7 is not', () => {
    expect(arrivedEnough(kg(12), kg(11.8))).toBe(true);
    expect(arrivedEnough(kg(12), kg(11.76))).toBe(true); // exactly 2 %
    expect(arrivedEnough(kg(12), kg(11.7))).toBe(false);
    expect(arrivedEnough(30, 29)).toBe(false);
    expect(arrivedEnough(kg(12), kg(13))).toBe(true);
    expect(arrivedEnough(1, 0)).toBe(false);
  });
});

describe('orderDifference [15 O-19, O-27, T-10, T-14]', () => {
  const at = { stock_unit: 'g' as const, ordered: kg(12), rate_minor: 170_000n };
  it('12 at 1,700, 11 came at 1,750: 1 kg less, 50 dearer, a difference of Rs 550', () => {
    expect(orderDifference({ ...at, came: kg(11), charged: kg(11), amount_minor: 1_925_000n })).toEqual({ qty: -kg(1), rate_minor: 5_000n, minor: 55_000n });
  });
  it('cheaper is below 0; the same says 0', () => {
    expect(orderDifference({ ...at, came: kg(12), charged: kg(12), amount_minor: 1_920_000n })).toEqual({ qty: 0, rate_minor: -10_000n, minor: -120_000n });
    expect(orderDifference({ ...at, came: kg(13), charged: kg(13), amount_minor: 2_210_000n })).toEqual({ qty: kg(1), rate_minor: 0n, minor: 0n });
  });
  it('no rate in the order, or no amount yet → no figure, never 0', () => {
    expect(orderDifference({ ...at, rate_minor: null, came: kg(11), charged: kg(11), amount_minor: 1_925_000n })).toEqual({ qty: -kg(1), rate_minor: null, minor: null });
    expect(orderDifference({ ...at, came: kg(11), charged: kg(11), amount_minor: null })).toEqual({ qty: -kg(1), rate_minor: null, minor: null });
  });
  it('3 kg good and 1 kg bad that was charged: Rs 6,800 is 1,700 a kg, no rise', () => {
    expect(orderDifference({ ...at, ordered: kg(4), came: kg(3), charged: kg(4), amount_minor: 680_000n })).toEqual({ qty: -kg(1), rate_minor: 0n, minor: 0n });
  });
  it('pieces', () => {
    expect(orderDifference({ stock_unit: 'piece', ordered: 30, rate_minor: 3_000n, came: 30, charged: 30, amount_minor: 105_000n })).toEqual({ qty: 0, rate_minor: 500n, minor: 15_000n });
  });
});
