// 08 v1.4 Part C §10.4 test 33 (schema half) and §10.2 test 27: OrderCosted v1 (frozen, §6.7) and LineComped's
// additive O-1 fields.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENGINE_REPLAY_EVENTS } from '../../../../engine/src/replay-events';
import { ORDER_COSTED_FIXTURES, anOrderCosted } from '../../../testing/index';
import { LineCompedPayload, OrderCostedPayload, latestVersion, parseEvent, payloadSchema } from '../../index.js';

const base = ORDER_COSTED_FIXTURES.dineInBillClose;
const firstLine = base.lines[0]!;

describe('[08c §6.7] OrderCosted v1', () => {
  it('[08c #33] every §6.7 fixture parses unchanged; registered at v1 in @pos/events; the envelope round-trips', () => {
    expect(Object.keys(ORDER_COSTED_FIXTURES)).toEqual(['dineInBillClose', 'dealWithParts', 'weighedLine', 'remakeWithLinkedChild', 'weightChange', 'dayCloseNullQuantity', 'notConfigured']);
    for (const [name, payload] of Object.entries(ORDER_COSTED_FIXTURES)) {
      expect(OrderCostedPayload.parse(payload), name).toEqual(payload);
    }
    expect(latestVersion('OrderCosted')).toBe(1);
    expect(payloadSchema('OrderCosted', 1)).toBe(OrderCostedPayload);
    const event = anOrderCosted();
    expect(event).toMatchObject({ stream_type: 'order', stream_id: base.order_id, event_type: 'OrderCosted' });
    expect(parseEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
  });

  it('[08c #33] .strict() refuses an unknown field at every level; lines min 1; cost_basis only menu; the enums and ints hold', () => {
    const bad = (payload: unknown) => OrderCostedPayload.safeParse(payload).success;
    expect(bad({ ...base, extra: 1 })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, extra: 1 }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, recipe_version_ids: { ...firstLine.recipe_version_ids, extra: 1 } }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, recipe_version_ids: { item: 'RV', options: [{ option_id: 'O', recipe_version_id: null, quantity: 1, extra: 1 }], linked: [] } }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, recipe_version_ids: { item: 'RV', options: [], linked: [{ item_id: 'I', recipe_version_id: null, quantity: 1, extra: 1 }] } }] })).toBe(false);
    expect(bad({ ...base, lines: [] })).toBe(false);
    expect(bad({ ...base, cost_basis: 'mwa' })).toBe(false);
    expect(bad({ ...base, trigger: 'reopen' })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, sale_unit: 'kg' }] })).toBe(false);
    expect(OrderCostedPayload.shape.lines.element.shape.sale_unit.options).toEqual(['piece', 'g', 'ml']); // review: ItemAdded's enum, pinned
    expect(bad({ ...base, lines: [{ ...firstLine, units: 0 }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, added_seq: 0 }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, line_cost_minor: -1 }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, cost_status: 'unknown' }] })).toBe(false);
    expect(bad({ ...base, lines: [{ ...firstLine, recipe_version_ids: { item: 'RV', options: [{ option_id: 'O', recipe_version_id: null, quantity: 0 }], linked: [] } }] })).toBe(false);
    for (const key of Object.keys(base)) {
      const payload: Record<string, unknown> = { ...base };
      delete payload[key];
      expect(bad(payload), key).toBe(false);
    }
    for (const key of Object.keys(firstLine)) {
      const l: Record<string, unknown> = { ...firstLine };
      delete l[key];
      expect(bad({ ...base, lines: [l] }), key).toBe(false);
    }
  });

  it('[08c #33] the engine replay lists do not contain OrderCosted (C19: 03a / @pos/engine unchanged)', () => {
    for (const list of Object.values(ENGINE_REPLAY_EVENTS)) expect(list as readonly string[]).not.toContain('OrderCosted');
  });

  it('[08c #33] no hub device audience lists it (static: the order audience lists; the live check is the hub test)', () => {
    const audiences = readFileSync(new URL('../../../../../apps/hub/src/orders/audiences.ts', import.meta.url), 'utf8');
    expect(audiences).not.toContain('OrderCosted');
  });
});

describe('[08c O-1 (1), §6.7] LineComped additive fields', () => {
  const older = {
    order_item_id: 'L1',
    units: 1,
    value_minor: 1_000,
    reason_code: 'Late',
    note: null,
    requester_staff_id: 'S1',
    alert_id: null,
    approver_staff_id: null,
  };

  it('[08c #27] an older LineComped without the fields parses (absent: read as other / no eater); still v1', () => {
    expect(latestVersion('LineComped')).toBe(1);
    const parsed = LineCompedPayload.parse(older);
    expect(parsed).toEqual(older);
    expect(parsed.comp_category ?? 'other').toBe('other');
    expect(parsed.consumed_by ?? null).toBeNull();
  });

  it('[08c O-1 (1)] the three fields parse with the shared enums; unknown values and extra keys are refused', () => {
    expect(LineCompedPayload.parse({ ...older, comp_category: 'staff_meal', consumed_by: 'S9', consumed_by_kind: 'staff' })).toMatchObject({ comp_category: 'staff_meal' });
    expect(LineCompedPayload.parse({ ...older, comp_category: 'owner_meal', consumed_by: 'MP1', consumed_by_kind: 'meal_person' })).toMatchObject({ consumed_by_kind: 'meal_person' });
    expect(LineCompedPayload.parse({ ...older, comp_category: 'other', consumed_by: null, consumed_by_kind: null })).toMatchObject({ consumed_by: null });
    expect(LineCompedPayload.safeParse({ ...older, comp_category: 'birthday' }).success).toBe(false);
    expect(LineCompedPayload.safeParse({ ...older, consumed_by_kind: 'guest' }).success).toBe(false);
    expect(LineCompedPayload.safeParse({ ...older, consumed_by_name: 'x' }).success).toBe(false);
  });
});
