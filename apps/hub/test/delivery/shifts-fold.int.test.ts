import type { EventDraft, PosEvent } from '@pos/events';
import { aShiftOpened } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHIFTS_EVENT_TYPES, shiftsProjection } from '../../src/billing/projections/shifts';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 12 v1.4 BL-4 (05 v1.0.100), S-4, S-8, test 25 (fold part), 28 (repay part): the shifts fold moves expected cash by
// TripDispatched (− float, on the float's shift), RiderSettled (+ drawer_delta_minor = Σ float − short + extra, on the
// settling shift) and RiderShortRepaid (+ amount, on the repaying shift). A trip with no float moves nothing.
// Events only: a rebuild from seq 0 equals live.

let hub: TestHub;
beforeEach(async () => {
  hub = await createTestHub();
});
afterEach(async () => {
  await hub.close();
});

type Draft = Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id'>;
function append(...drafts: Draft[]): PosEvent[] {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  return hub.deps.writer.run((tx) => tx.append(drafts.map((x) => ({ ...x, occurred_at: now, actor_id: 'S_CASH', device_id: 'D_FIXTURE' })))).appended;
}
const expected = (shift_id: string) => hub.deps.db.prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id) as number;

function openShift(shift_id: string, float_minor: number): void {
  const b = aShiftOpened();
  const payload = { ...(b.payload as Record<string, unknown>), shift_id, float_minor, drawer_device_id: `D_${shift_id}`, staff_id: `S_${shift_id}` };
  append({ stream_type: b.stream_type, stream_id: shift_id, event_type: b.event_type, schema_version: b.schema_version, payload });
}
const delivery = (event_type: string, stream_id: string, payload: Record<string, unknown>): Draft => ({ stream_type: 'delivery', stream_id, event_type, schema_version: 1, payload });
const DATE = '2026-12-20';

describe('[12 v1.4 BL-4, S-4, S-8; tests 25, 28] shifts fold of rider money', () => {
  it('lists the three event types', () => {
    expect(SHIFTS_EVENT_TYPES).toEqual(expect.arrayContaining(['TripDispatched', 'RiderSettled', 'RiderShortRepaid']));
  });

  it('float out −, settle + drawer_delta, repay +; no-float trip moves nothing; rebuild = live', () => {
    openShift('SH_A', 500_000);
    openShift('SH_B', 0);
    append(delivery('TripDispatched', 'T1', { trip_id: 'T1', rider_staff_id: 'S_RIDER', order_ids: ['O1'], float_minor: 100_000, shift_id: 'SH_A' }));
    append(delivery('TripDispatched', 'T2', { trip_id: 'T2', rider_staff_id: 'S_RIDER', order_ids: ['O2'], float_minor: 0 }));
    expect(expected('SH_A')).toBe(400_000);
    append(
      delivery('RiderSettled', 'ST1', {
        settlement_id: 'ST1', rider_staff_id: 'S_RIDER', shift_id: 'SH_B', order_ids: ['O1'], trip_ids: ['T1'], should_minor: 300_000,
        given_minor: 294_000, float_minor: 100_000, drawer_delta_minor: 94_000, short_minor: 6_000, extra_minor: 0,
        short_reason_code: 'other', has_note: false, approval_alert_id: 'AL1', business_date: DATE,
      }),
    );
    expect(expected('SH_B')).toBe(94_000);
    append(delivery('RiderShortRepaid', 'RC1', { receivable_id: 'RC1', repayment_id: 'RP1', rider_staff_id: 'S_RIDER', amount_minor: 2_000, mode_id: 'M_CASH', shift_id: 'SH_A', business_date: DATE }));
    expect(expected('SH_A')).toBe(402_000);

    const live = hub.deps.db.prepare('SELECT shift_id, expected_cash_minor FROM shifts ORDER BY shift_id').all();
    const p = shiftsProjection();
    const events = hub.deps.db.prepare('SELECT * FROM events ORDER BY seq').all() as Array<Record<string, unknown>>;
    hub.deps.db.transaction(() => {
      p.reset!(hub.deps.db);
      for (const e of events) {
        if (!p.eventTypes.includes(e['event_type'] as string)) continue;
        p.apply(hub.deps.db, { ...e, payload: JSON.parse(e['payload'] as string) } as unknown as PosEvent, 'catchup');
      }
    })();
    expect(hub.deps.db.prepare('SELECT shift_id, expected_cash_minor FROM shifts ORDER BY shift_id').all()).toEqual(live);
  });
});
