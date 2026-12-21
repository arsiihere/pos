import type { ReportDeliveryOpen } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import type { DayCheck } from '../data/manager-types';
import { checkRows, toFix } from './day-check';

// ⚠️ 05 v1.0.102 DZ-3 (12 v1.6 §3.9, test 33): the X's `delivery_open` is a warning row per non-empty part — amber,
// never a blocker, no Carry. An open delivery return / rider_short / blacklisted_cod already blocks via requests_open.

const base: DayCheck = { voids: { count: 0, rows: [] }, shifts: [], diffs: [], unbilled: [], card: [], verify: { count: 0, rows: [] }, fiscal_pending: 0 } as unknown as DayCheck;
const open = (o: Partial<ReportDeliveryOpen>): ReportDeliveryOpen => ({ paid_out: { count: 0, amount_minor: 0 }, refunds_owed: { count: 0, amount_minor: 0 }, money_held: { count: 0, amount_minor: 0 }, floats: [], receivables: [], ...o });

describe('[05 v1.0.102 DZ-3] [12 test 33] delivery day-close warnings', () => {
  it('no delivery part → no delivery rows', () => {
    expect(checkRows(base).filter((r) => r.id.startsWith('delivery_'))).toEqual([]);
  });

  it('each non-empty part → one warn row with its count and amount; none blocks', () => {
    const c = {
      ...base,
      delivery: open({
        paid_out: { count: 2, amount_minor: 330_000 },
        money_held: { count: 1, amount_minor: 30_000 },
        refunds_owed: { count: 1, amount_minor: 66_000 },
        floats: [{ rider_staff_id: 'S_R1', amount_minor: 20_000, age_minutes: 95 }],
        receivables: [{ rider_staff_id: 'S_R1', amount_minor: 5_000, from_business_date: '2026-12-18' }],
      }),
      riderNames: { S_R1: 'Asad' },
    } as DayCheck;
    const rows = checkRows(c).filter((r) => r.id.startsWith('delivery_'));
    expect(rows.map((r) => [r.id, r.state, r.n, r.vars?.['amount']])).toEqual([
      ['delivery_paid_out', 'warn', 2, 'Rs 3,300'],
      ['delivery_floats', 'warn', 1, 'Rs 200'],
      ['delivery_owed', 'warn', 1, 'Rs 50'],
      ['delivery_held', 'warn', 1, 'Rs 300'],
      ['delivery_refunds', 'warn', 1, 'Rs 660'],
    ]);
    expect(rows.find((r) => r.id === 'delivery_floats')?.vars?.['who']).toBe('Asad Rs 200 · 1 h 35 min');
    expect(rows.find((r) => r.id === 'delivery_owed')?.vars?.['who']).toBe('Asad Rs 50 · 2026-12-18');
    expect(rows.every((r) => r.mustTick !== true && r.soft !== true)).toBe(true);
    expect(toFix(c)).toBe(0);
  });
});
