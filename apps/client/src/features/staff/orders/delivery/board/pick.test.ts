import { describe, expect, it } from 'vitest';
import type { BoardDelivery } from './board-model';
import { changeHint, changeNeed, FLOAT_STEP_MINOR, loadCheck, picked, prune, startFloat, toggle, toggleArea } from './pick';

// 12 v1.4 §8 Board, R-1 / R-4; GAPS-board G-B17 (pick bags, per-area Pick, picked bar), G-B18 (load check: read each
// number, a late bag still here, two areas on one trip), the change float of #2 (step buttons as the pay panel).

const MIN = 60_000;
const NOW = 1_000 * MIN;
const ready = { points_ready: 1, points: 1 };
const d = (order_id: string, o: Partial<BoardDelivery> = {}): BoardDelivery => ({
  order_id,
  bill_key: `delivery:${order_id}`,
  token_label: order_id,
  state: 'waiting',
  area_name: 'Garden Block',
  pay_plan: 'cod',
  paid: false,
  cash_due_minor: 100_000,
  promised_at: NOW + 10 * MIN,
  late: false,
  ready,
  ...o,
});

describe('[12 §8, G-B17] pick', () => {
  it('toggle adds and removes; a bag that is not pickable is never added', () => {
    const all = [d('D16'), d('D19', { pay_plan: 'prepaid' })];
    let sel = toggle(new Set(), all, 'D16');
    expect([...sel]).toEqual(['D16']);
    sel = toggle(sel, all, 'D19');
    expect([...sel]).toEqual(['D16']);
    expect([...toggle(sel, all, 'D16')]).toEqual([]);
  });

  it('toggleArea picks every pickable bag of the area, or clears them when all are picked', () => {
    const bags = [d('D16'), d('D18'), d('D20', { pay_plan: 'prepaid' })];
    const on = toggleArea(new Set(), bags);
    expect([...on].sort()).toEqual(['D16', 'D18']);
    expect([...toggleArea(on, bags)]).toEqual([]);
  });

  it('prune drops ids that are gone or no longer pickable (a refetch)', () => {
    expect([...prune(new Set(['D16', 'D18', 'X']), [d('D16'), d('D18', { state: 'out' })])]).toEqual(['D16']);
  });

  it('picked: the bags in promise order, the cash to collect (Σ cash due)', () => {
    const all = [d('D18', { promised_at: NOW + 20 * MIN, cash_due_minor: 0, paid: true }), d('D16', { cash_due_minor: 174_000 })];
    const p = picked(new Set(['D18', 'D16']), all);
    expect(p.bags.map((x) => x.order_id)).toEqual(['D16', 'D18']);
    expect(p.to_collect_minor).toBe(174_000);
  });
});

describe('[12 v1.6 DR-3; QA R3-03] the change hint on Send', () => {
  it('Σ change_minor of the picked bags, rounded up to Rs 500; unpicked or no change → 0', () => {
    const all = [d('D1', { change_minor: 848_000 }), d('D2', { change_minor: 26_000 }), d('D3', { change_minor: null }), d('D4')];
    expect(changeHint(new Set(['D1']), all)).toBe(850_000);
    expect(changeHint(new Set(['D1', 'D2', 'D3']), all)).toBe(900_000);
    expect(changeHint(new Set(['D3', 'D4']), all)).toBe(0);
  });
  it('[QA R3-19 (4)] the text says the exact need (Rs 8,480, Rs 90), the stepper still starts on a Rs 500 step', () => {
    const all = [d('D1', { change_minor: 413_000 }), d('D2', { change_minor: 435_000 }), d('D8', { change_minor: 9_000 })];
    expect(changeNeed(new Set(['D1', 'D2']), all)).toBe(848_000);
    expect(changeHint(new Set(['D1', 'D2']), all)).toBe(850_000);
    expect(changeNeed(new Set(['D8']), all)).toBe(9_000);
    expect(changeHint(new Set(['D8']), all)).toBe(50_000);
  });
  it('the stepper starts at the hint, never over the branch cap', () => {
    expect(startFloat(850_000, 500_000)).toBe(500_000);
    expect(startFloat(150_000, 500_000)).toBe(150_000);
    expect(startFloat(150_000, null)).toBe(150_000);
  });
});

describe('[12 §8, G-B18, R-4] loadCheck', () => {
  it('two areas on one trip; a late ready bag left behind is offered; totals with the float', () => {
    const all = [d('D16'), d('D11', { state: 'came_back', area_name: 'Old Town', cash_due_minor: 120_000, promised_at: NOW + 30 * MIN }), d('D17', { area_name: 'Lake View', late: true, promised_at: NOW - 2 * MIN })];
    const c = loadCheck(new Set(['D16', 'D11']), all, 100_000);
    expect(c.areas).toEqual(['Garden Block', 'Old Town']);
    expect(c.lateLeft.map((x) => x.order_id)).toEqual(['D17']);
    expect(c.to_collect_minor).toBe(220_000);
    expect(c.brings_back_minor).toBe(320_000);
  });

  it('one area, nothing late left: no warnings', () => {
    const c = loadCheck(new Set(['D16']), [d('D16'), d('D18')], 0);
    expect(c.areas).toEqual(['Garden Block']);
    expect(c.lateLeft).toEqual([]);
    expect(FLOAT_STEP_MINOR).toBe(50_000);
  });
});
