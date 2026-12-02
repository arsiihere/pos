// ⚠️ 05 v1.0.57 P9 (lead 2026-12-02, DESK QA6 R6-11): the discount sheet's "New total in cash" is the hub's real new
// total — the bill's cash total with the asked discount REPLACING the one it has (§3.5 compute, the bill's own pricing,
// P1), never a desk sum (QA: Family 2 "New total Rs 4,933" for a real Rs 11,693). Read-only; the same compute
// ApplyDiscount prices a request with (`priceOf`). Statements: openBillOf (1, + ≤ 1 for a new pricing snapshot) and
// priceOf's orders, lines and voids (3, + 1 on a reopened bill), whatever the bill's size.
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { openBillOf } from '../commands/ensure-bill.js';
import { priceOf } from '../commands/discount.js';
import { refOf } from './bill.js';

export const DiscountPreviewQuery = z
  .object({
    seating_id: z.string().min(1).optional(),
    order_id: z.string().min(1).optional(),
    bill_id: z.string().min(1).optional(),
    kind: z.enum(['amount', 'percent']),
    value: z.coerce.number().int().min(1).max(1e12),
  })
  .strict()
  .refine((q) => [q.seating_id, q.order_id, q.bill_id].filter((v) => v !== undefined).length === 1, { message: 'exactly one of seating_id, order_id, bill_id' })
  .refine((q) => q.kind !== 'percent' || q.value <= 10_000, { message: 'percent is 1–10 000 bp', path: ['value'] });

export interface DiscountPreview {
  /** the bill's cash total with this discount instead of the one it has */
  total_minor: number;
  /** what this discount comes to */
  discount_minor: number;
  /** the discount it replaces (the bill's applied one); null = none */
  replaces: { kind: 'amount' | 'percent'; value: number } | null;
}

export function discountPreview(ctx: QueryCtx, q: z.infer<typeof DiscountPreviewQuery>): DiscountPreview {
  const staff = ctx.session?.staff_id ?? null;
  if (staff === null || ctx.directory.resolve(staff, 'take-payment').grant === 'not_granted') throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment' });
  const { seating_id, order_id, bill_id } = q;
  const { head, missing } = openBillOf(ctx.db, refOf({ ...(seating_id === undefined ? {} : { seating_id }), ...(order_id === undefined ? {} : { order_id }), ...(bill_id === undefined ? {} : { bill_id }) }), ctx.state.business_day?.business_date ?? null);
  if (missing) throw new DomainError('BILL_NOT_FOUND', { bill_id: bill_id ?? null });
  if (head.state === 'closed' || head.absorbed) throw new DomainError('BILL_NOT_OPEN', { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state });
  const priced = priceOf(ctx.db, head, head.bill_id === null, { kind: q.kind, value: q.value });
  return {
    total_minor: priced.totals.total_minor,
    discount_minor: priced.amount_minor,
    replaces: head.discount === null ? null : { kind: head.discount.kind, value: head.discount.value },
  };
}

export function registerDiscountPreviewQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'discount-preview',
      sessionKind: 'device',
      session: 'required',
      querySchema: DiscountPreviewQuery,
      handle(ctx: QueryCtx, q) {
        return { data: discountPreview(ctx, q) };
      },
    }),
  );
}
