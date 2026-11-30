// ⚠️ 05 v1.0.48 QB-16 (R2-35): token receipts printed at 2:47 said "Ready ~2:37 PM" (already past) while the token
// slips of the same orders said ~2:51. The receipt's time is the slip's time (03c §3.11), never before the print.
import type { EngineState } from '@pos/engine';
import { describe, expect, it } from 'vitest';
import { tokenReadyAt } from '../../src/billing/print/ready-times';
import { takeawaySlipReadyAt } from '../../src/print/render/ready-at';

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 9, 30); // 2:30 PM PKT

/** One takeaway order, two lines: a karahi booked to land at +16 min, a naan done at +5; promise padding 5 min. */
function state(): EngineState {
  const line = (id: string, o: Record<string, unknown>) => ({
    order_item_id: id, order_id: 'O7', station_id: 'S1', carry_ms: 0, cook_ms: 10 * MIN, load_id: null, booked: null,
    done_at: null, started_at: null, fired_at: null, fire_ms: null, stage: 'added', ...o,
  });
  return {
    orders: { O7: { order_id: 'O7', promise_ms: T0 + 21 * MIN, target_land_ms: T0 + 16 * MIN, boosted: false, order_type: 'takeaway', pickup_at_ms: null } },
    stations: { S1: { loads: {} } },
    lines: {
      K: line('K', { booked: { start: T0 + 6 * MIN, end: T0 + 16 * MIN, units: 1 } }),
      N: line('N', { stage: 'done', done_at: T0 + 5 * MIN }),
    },
    config: null,
  } as unknown as EngineState;
}
const invoice = { lines: [{ order_item_id: 'K' }, { order_item_id: 'N' }] } as never;

describe('[05 v1.0.48 QB-16, R2-35] a token receipt\'s Ready ~ time', () => {
  it('[05 v1.0.48 QB-16, R2-35] "receipt and slip same time, not past": at the slip time when still ahead; the print time when the slip time has passed', () => {
    const s = state();
    const slip = takeawaySlipReadyAt(s, ['O7'], null)!;
    expect(slip).toBe(T0 + 21 * MIN);
    expect(tokenReadyAt(s, invoice, T0 + 17 * MIN)).toBe(slip);
    expect(tokenReadyAt(s, invoice, T0 + 30 * MIN)).toBe(T0 + 30 * MIN);
  });
});
