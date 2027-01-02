import type { IsAvailable } from '@pos/domain';
import type { dayDraws, ProposedOrder } from '@pos/engine';
import type { BranchConfig, EventDraft, ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { CommandCtx } from '../../src/commands/registry';
import type {
  BuildSubmit,
  BuildSubmitCtx,
  FoodDrafts,
  LineChangeDrafts,
  LineShares,
  LineView,
  OrderLines,
  OrdersOf,
  OrderView,
  SeatingTotals,
  SubmitInput,
  SubmitOption,
  ZoneAlertDrafts,
} from '../../src/orders/contracts';
import * as orders from '../../src/orders/index';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// Wraps the real registerOrders so the test sees buildHubServer call it (server.ts wiring).
vi.mock('../../src/orders/index', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/orders/index')>();
  return { ...real, registerOrders: vi.fn(real.registerOrders) };
});

describe('[02b §4.2] contracts', () => {
  it('[02b §4.2] contracts compile', () => {
    // §4.2 orderLines fields, plus the §5 order_lines columns the commands read (SQL nullability; flags boolean).
    expectTypeOf<LineView>().toEqualTypeOf<{
      order_item_id: string;
      order_id: string;
      parent_order_item_id: string | null;
      line_kind: 'item' | 'option_child' | 'deal' | 'deal_part';
      item_id: string | null;
      deal_id: string | null;
      name: string;
      sale_unit: 'piece' | 'g' | 'ml';
      quantity: number | null;
      units: number;
      live_units: number;
      comped_units: number;
      removed_units: number;
      voided_units: number;
      returned_units: number;
      refundable_minor: number;
      comp_minor: number;
      comp_voided_minor: number;
      removed_minor: number;
      refund_minor: number;
      line_total_minor: number | null;
      billed_minor: number;
      return_of: string | null;
      served_from_zone_id: string | null;
      zone_served: boolean;
      added_at: number;
      served_at: number | null;
      served_source: 'tap' | 'estimated' | 'zone' | null;
      refunded?: true; // ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1): closed by a return
      taken_back?: { at: number; by: string | null }; // 24 v0.3 §3: given out once and taken back (T-6a)
      handed_over?: true; // 24 §2
      ticket_printed?: boolean; // ⚠️ 02b v1.0.61 DN-B82 (QA24-6): its kitchen ticket printed (TICKET_PRINTED)
      served_by?: string | null; // ⚠️ 02b v1.0.42 DN-4 (built v1.0.43)
      is_food: boolean;
      kitchen_note: string | null;
      wanted_g?: number; // 02q §3.9
      options: Array<{ name: string; quantity: number }>; // 02b v1.0.11 §4.2 (Q-7)
      tax_profile_id: string | null; // ⚠️ 02b v1.0.16 §4.2 (05 row Q-1)
      unit_price_minor: number | null; // ⚠️ 02b v1.0.16 §4.2 (05 R-7, R-17)
      part_of: string | null; // ⚠️ 02b v1.0.20 §5 (STAB-5): order_lines.part_of, migration 0026
    }>();
    // plan "02b exports" OrderView, plus the §5 orders columns (no contact values: has_phone only, O17).
    expectTypeOf<OrderView>().toEqualTypeOf<{
      order_id: string;
      order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery'; // ⚠️ 12 v1.3 (02b v1.0.69 Q-1 b)
      table_key: string;
      business_date: string;
      token: number | null;
      car_number: string | null;
      car_type: 'sedan' | 'mini' | 'large' | null;
      order_note: string | null;
      placed_by: string;
      guest_name?: string; // 02q §8.2: a guest's round
      placed_at: number;
      follow_up: boolean;
      cancelled: boolean;
      cancelled_at: number | null;
      billed: boolean;
      billed_at: number | null;
      held: boolean; // ⚠️ 02b v1.0.38 S6b (0038_orders_held)
      held_after: 'karahi' | null; // ⚠️ 02b v1.0.45 DN-B38
      held_paid: 'after_karahi' | 'plain' | null; // ⚠️ 02b v1.0.46 DN-B49
      held_removed?: number; // ⚠️ 05 v1.0.72 QA14-12 (lead Q1, additive R29): units removed at the counter at pay
      day_closed_at: number | null;
      sent_after_reconnect: boolean;
      has_phone: boolean;
      ready_at_ms: number | null; // ⚠️ 05 v1.0.56 L1 (0039_orders_ready_at)
      lines: LineView[];
    }>();
    expectTypeOf<SeatingTotals>().toEqualTypeOf<(db: Database.Database, seating_id: string) => { total_minor: number; order_count: number }>();
    expectTypeOf<OrderLines>().toEqualTypeOf<(db: Database.Database, order_ids: readonly string[]) => Map<string, LineView[]>>();
    expectTypeOf<OrdersOf>().toEqualTypeOf<(db: Database.Database, seating_id: string) => OrderView[]>();
    expectTypeOf<LineShares>().toEqualTypeOf<
      (line: {
        refundable_minor: number;
        units: number;
        comped_units: number;
        removed_units: number;
        voided_units: number;
        comp_minor: number;
      }) => { next_share_minor(n: number): number; comped_take_back_minor(n: number): number }
    >();
    expectTypeOf<LineChangeDrafts>().toEqualTypeOf<
      (
        ctx: CommandCtx,
        order_id: string,
        changes: { order_item_id: string; units_out: number }[],
        opts?: { stale_comps: 'close' | 'keep' },
      ) => EventDraft[]
    >();
    // AD-10: envelope-less drafts (no occurred_at / actor_id / device_id); the caller adds the envelope.
    expectTypeOf<FoodDrafts>().toEqualTypeOf<
      (
        order_id: string,
        lines: readonly LineView[],
        after: { kind: 'served'; order_item_ids: readonly string[] } | 'change' | 'return',
      ) => Array<{
        stream_type: EventDraft['stream_type'];
        stream_id: string;
        event_type: string;
        schema_version: number;
        payload: Record<string, unknown>;
      }>
    >();
    expectTypeOf<ZoneAlertDrafts>().toEqualTypeOf<
      (ctx: CommandCtx, changes: { zone_id: string; item_id: string; before: number; after: number }[]) => EventDraft[]
    >();
    // AD-8: hub time, the item_availability callback (@pos/domain IsAvailable), the seating's primary table, follow_up.
    expectTypeOf<BuildSubmitCtx>().toEqualTypeOf<{
      now: number;
      utc_offset_ms: number;
      isAvailable: IsAvailable;
      draws: (item_id: string) => ReturnType<typeof dayDraws>;
      primary_table_id: string | null;
      follow_up: boolean;
    }>();
    expectTypeOf<IsAvailable>().toEqualTypeOf<(itemId: string, quantity: number) => boolean>();
    expectTypeOf<BuildSubmit>().toEqualTypeOf<
      (
        config: BranchConfig,
        input: SubmitInput,
        ctx: BuildSubmitCtx,
      ) => { proposed: ProposedOrder; itemAdded: ItemAddedPayload[]; zoneCandidates: string[] }
    >();
    // ⚠️ 02b v1.0.20 §3.2 step 4a (STAB-5): part_of is set by expandParts only; the §6.1 zod payload (.strict) never takes it
    expectTypeOf<SubmitOption>().toEqualTypeOf<{ option_id: string; quantity: number; order_item_id?: string; part_of?: string }>();
    // §6.1 SubmitOrder payload.
    expectTypeOf<SubmitInput>().toEqualTypeOf<{
      order_id: string;
      order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery'; // ⚠️ 12 v1.3 (02b v1.0.69 Q-1 b)
      table_id?: string;
      seating_id?: string;
      takeaway?: { customer_name?: string; phone?: string };
      parking?: { car_number: string; car_type: 'sedan' | 'mini' | 'large'; phone?: string };
      order_note?: string;
      serve_mode?: 'sync' | 'immediate'; // 02b v1.0.21
      pickup_at_ms?: number | null; // ⚠️ 02b v1.0.25 §3.2 step 2b (R4, G-2)
      adds_to_order_id?: string; // ⚠️ 12 v1.4 (02b v1.0.69 Q-1 c): a delivery addition's root
      // ⚠️ 12 v1.4 (02b v1.0.69 Q-1 e): a delivery root's charge line, set by SubmitOrder only
      delivery_charge?: { order_item_id: string; item: { item_id: string; name: string; tax_class_id: string; category_id: string }; charge_of: (amount_minor: number) => number };
      lines: Array<{
        order_item_id: string;
        item_id?: string;
        deal_id?: string;
        variant_id?: string;
        quantity?: number;
        options?: Array<{ option_id: string; quantity: number; order_item_id?: string; part_of?: string }>;
        deal_choices?: Array<{
          deal_part_id: string;
          item_id: string;
          order_item_id: string;
          options?: Array<{ option_id: string; quantity: number; order_item_id?: string; part_of?: string }>;
          part_of?: string; // ⚠️ 02b v1.0.22 (STAB-5): set by expandParts on a split deal's choices only
        }>;
        kitchen_note?: string;
        from_zone?: boolean;
        part_of?: string; // 02b v1.0.20: set by expandParts only
        serve_mode?: 'sync' | 'immediate'; // 02b v1.0.21
      }>;
    }>();
    // index.ts entry points.
    expectTypeOf(orders.registerOrders).parameters.toEqualTypeOf<[TestHub['app'], TestHub['deps']]>();
    expectTypeOf(orders.registerOrders).returns.toEqualTypeOf<void>();
    expectTypeOf(orders.registerOrdersProjection).parameters.toEqualTypeOf<[TestHub['deps']['projections']]>();
    expectTypeOf(orders.registerOrdersProjection).returns.toEqualTypeOf<void>();
  });
});

describe('[02b §4.2] wiring skeleton', () => {
  let hub: TestHub | undefined;
  afterEach(async () => {
    await hub?.close();
    hub = undefined;
  });

  it('[02b §4.2] buildHubServer calls registerOrders once with its app and deps', async () => {
    hub = await createTestHub();
    expect(orders.registerOrders).toHaveBeenCalledTimes(1);
    const [app, deps] = vi.mocked(orders.registerOrders).mock.calls[0] ?? [];
    expect(app === hub.app).toBe(true); // identity: a deep compare walks Fastify's address getter
    expect(deps === hub.deps).toBe(true);
  });
});
