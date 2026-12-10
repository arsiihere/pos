import type { PosEvent } from '@pos/events';
import { aBranchConfig, aStockSet, anEngineConfigApplied } from '@pos/events/testing';
import { applyEvent, initialEngineState } from '@pos/engine';
import { describe, expect, it } from 'vitest';
import { createLiveBus } from '../../shell/live';
import { createStockMirror } from './stock-mirror';

// ⚠️ QA19-1: a panel mounted after Start day seeded its stock mirror from the sign-in catch-up (no day, no count)
// and missed the BusinessDayOpened / StockSet frames that came before it mounted.
const config = aBranchConfig();
const T = 1_761_000_000_000;
let seq = 100;
const stamp = (e: PosEvent): PosEvent => ({ ...e, seq: ++seq, recorded_at: T, occurred_at: T, event_id: `E${seq}` });
const frameOf = (e: PosEvent) => ({ type: 'event' as const, seq: e.seq, event: { event_id: e.event_id, event_type: e.event_type, schema_version: e.schema_version, payload: e.payload } });

describe('[QA19-1] a stock mirror created after day / stock frames folds them', () => {
  it('reads the day and the count the frames before its mount set', () => {
    const live = createLiveBus();
    const hub = applyEvent(initialEngineState(), stamp(anEngineConfigApplied()), { strict: true });
    live.frame({ type: 'catch_up', as_of_seq: seq, state: { stock: { business_day: hub.business_day, business_day_started_at: null, items: {} } } });
    const opened = stamp({
      ...aStockSet(),
      stream_type: 'hub',
      stream_id: 'B1',
      event_type: 'BusinessDayOpened',
      schema_version: 2,
      payload: { business_date: '2025-10-21', stock_units: { K1: 'g' }, draws: { I1: { sale_unit: 'piece', stock_draws: [{ stock_item_id: 'K1', quantity_per_sale_unit: 500 }] } } },
    });
    live.frame(frameOf(opened));
    live.frame(frameOf(stamp(aStockSet({ stream_id: 'K1', payload: { stock_item_id: 'K1', on_hand: 5_000, unit: 'g' } }))));
    const late = createStockMirror({ live, snapshot: () => config, hubNow: () => T + 1 });
    expect(late.available('I1')).toBe(10);
  });
});
