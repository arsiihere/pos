import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APPROVAL_TIER_STEPS, kindOf, type AlertApplyCtx, type AnswerFacts } from '../../src/alerts/kinds';
import { checkDayCloseGuard } from '../../src/commands/close-business-day';
import { checkLineGuard } from '../../src/orders/line-guard';
import { checkMergeGuard } from '../../src/tables/merge-guard';
import { mergeGuard as realMergeGuard } from '../../src/voids/guards';
import {
  pendingVoids,
  provideVoids,
  VOID_KIND,
  voidDayCloseGuard,
  voidLineGuard,
  voidMergeGuard,
} from '../../src/voids/contracts';
import { VOID_APPROVAL, VoidDetails, VoidValues } from '../../src/voids/kind';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, type TestHub } from '../helpers/test-hub';

/** 02b row Q-3 guard input from ids (04's guard reads only the ids). */
const touched = (ids: string[]) => ids.map((order_item_id) => ({ order_item_id, units_after: 0, comped_after: 0, base_after_minor: 0, money_changes: false }));

// 04 phase 0 P0.7 (04 §4.2, §3.5, §6.6): the module skeleton. Kind `void_approval` exists from module load with every
// §3.5 setting. The §4.2 exports threw "not built" and the guards were no-ops from P0.7 until v8; v8 restates the
// second describe: they are built, and registerVoids registers all three guards at boot.

const VALUES = {
  order_id: 'O1',
  order_item_id: 'L1',
  units: 1,
  reason_code: 'customer_changed_mind',
  note: null,
  disposition: 'moved',
  disposition_note: null,
  touched_ids: ['L1', 'L1a'],
  line_dispositions: { L1: null, L1a: 'moved' },
  refund_minor: 120_000,
  comp_voided_minor: 0,
};

describe('[04 §3.5, §6.6] kind void_approval (definition and wiring)', () => {
  it('[04 §6.6] is registered at module load with every §3.5 setting', () => {
    expect(VOID_KIND).toBe('void_approval');
    const kind = kindOf(VOID_KIND);
    expect(kind).toBe(VOID_APPROVAL);
    expect(kind).toMatchObject({
      kind: 'void_approval',
      family: 'urgent',
      silent: false,
      subject: 'order',
      closes_on: 'owner',
      lead_fallback: false,
      expires_at_day_close: true,
      labels: { card: 'alert.void_approval.card', lock: 'alert.void_approval.lock' },
    });
    expect(kind?.steps).toBe(APPROVAL_TIER_STEPS);
    expect(kind?.request).toMatchObject({
      answers: ['approve', 'reject'],
      right: { mode: 'approval', base_permission: 'void-item', range_permission: 'approve-void' },
      needs_pin: 'always',
    });
  });

  it('[04 §3.5] values_schema: the raise-time plan; touched_ids 1–40; dispositions per §4.4 or null per line', () => {
    expect(VoidValues.parse(VALUES)).toEqual(VALUES);
    expect(VoidValues.safeParse({ ...VALUES, touched_ids: [] }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, touched_ids: Array.from({ length: 41 }, (_, i) => `L${i}`) }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, touched_ids: Array.from({ length: 40 }, (_, i) => `L${i}`) }).success).toBe(true);
    expect(VoidValues.safeParse({ ...VALUES, disposition: 'resell' }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, reason_code: 'bored' }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, line_dispositions: { L1: 'resell' } }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, units: 0 }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, refund_minor: -1 }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, comp_voided_minor: 1.5 }).success).toBe(false);
    expect(VoidValues.safeParse({ ...VALUES, note: 'x'.repeat(201) }).success).toBe(false);
  });

  it('[04 §3.5] details_schema (v6, G-10): item, quantity, amount, reason, identifier, disposition, lines (required, ≤ 10)', () => {
    const details = { item: 'Chicken karahi', quantity: 1, amount: 120_000, reason: 'customer_changed_mind', identifier: 'T4', disposition: 'void.disposition.wastage', lines: [{ name: 'Chicken karahi', quantity: 1, state: 'cooking' as const }] };
    expect(VoidDetails.parse(details)).toEqual(details);
    expect(VoidDetails.safeParse({ ...details, identifier: 'x'.repeat(41) }).success).toBe(false);
    expect(VoidDetails.safeParse({ ...details, lines: undefined }).success).toBe(false);
  });

  it('[04 §3.4, §6.2] request.apply built (v7): a reject returns [] without reading; onWithdraw → []', () => {
    const ctx = {} as AlertApplyCtx<typeof VALUES, never>;
    const answer: AnswerFacts = { decision: 'reject', answerer_staff_id: 'M1', method: 'pin', device_id: 'D1', answered_at: 0 };
    expect(VOID_APPROVAL.request?.apply(ctx as never, answer)).toEqual([]);
    expect(VOID_APPROVAL.request?.onWithdraw?.(ctx as never)).toEqual([]);
  });
});

describe('[04 §4.2, §6.6] contracts and guards (built by v8)', () => {
  let hub: TestHub;
  beforeEach(async () => {
    hub = await createTestHub({ provisioned: true });
  });
  afterEach(async () => {
    provideVoids({ mergeGuard: realMergeGuard });
    await hub.close();
  });

  it('[04 §4.2] pendingVoids is built (v8): no open request → an empty map, 1 statement', () => {
    const counter = statementCounter(hub.deps.db);
    expect(pendingVoids(hub.deps.db, ['O1']).size).toBe(0);
    expect(pendingVoids(hub.deps.db, ['O1'], {} as EngineState).size).toBe(0);
    expect(counter.count).toBe(2);
  });

  it('[04 §6.6] the guards are real (v8): with no open request never blocked, 1 statement each', () => {
    const counter = statementCounter(hub.deps.db);
    expect(voidMergeGuard(hub.deps.db, { seating_ids: ['S1'], order_ids: ['O1'] })).toBeNull();
    expect(voidLineGuard(hub.deps.db, 'O1', touched(['L1']))).toBeNull();
    expect(voidDayCloseGuard(hub.deps.db, {} as EngineState)).toBeNull();
    expect(counter.count).toBe(3);
  });

  it('[04 §6.6] registerVoids registers the merge, line and day-close guards: each is asked through its 02a / 02b / 01a check', () => {
    const counter = statementCounter(hub.deps.db);
    expect(checkMergeGuard(hub.deps.db, { seating_ids: ['S1', 'S2'] })).toBeNull();
    expect(checkLineGuard(hub.deps.db, 'O1', touched(['L1']))).toBeNull();
    expect(checkDayCloseGuard(hub.deps.db, {} as EngineState)).toBeNull();
    // ⚠️ 05 v1.0.59 QA7-1 (R7-1): 05's day-close guard + its open requests check (3 → 4)
    // ⚠️ 05 v1.0.72 QA14-12: + its held-rounds read (4 → 5)
    expect(counter.count).toBe(3 + 2 + 5); // +2: 05 merge guard and 05 line guard on the same lists (task 24); +3: 05 day-close guard (05 task 25, R-85)
    const calls: unknown[] = [];
    provideVoids({
      mergeGuard: (_db, q) => {
        calls.push(q);
        return { code: 'MERGE_BLOCKED_BY_VOID', details: { order_item_ids: ['L1'] } };
      },
    });
    expect(checkMergeGuard(hub.deps.db, { seating_ids: ['S1'], order_ids: ['O1'] })).toEqual({ code: 'MERGE_BLOCKED_BY_VOID', details: { order_item_ids: ['L1'] } });
    expect(calls).toEqual([{ seating_ids: ['S1'], order_ids: ['O1'] }]);
  });
});
