// ⚠️ 05 v1.0.86 QA23-2 (QA21-20 back; lead ruling 12 Dec "the share shown before a method is picked equals what that
// method will charge; never re-quote"): `GET /queries/split-preview?{bill_id | seating_id | order_id}&n=` — each share of
// an equal split of n over the open remainder, by cash and by card, as SetSplits will quote it: the same reads
// (`readSplits`), the same numbering and the same compute (`equalSplitQuote` → `quotePlan`, SetSplits' own result). So
// QA21-F3's absorber (the largest own exact share absorbs, ties the highest number) is applied when the sheet shows the
// quote, not when a method is picked (T7: Card 607 / 606, never 606 / 607). Read-only. Statements: openBillOf (1, + ≤ 1
// for a new pricing snapshot) and readSplits' orders, lines, voids, splits (4; 3 for a bill with no row yet).
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { openBillOf } from '../commands/ensure-bill.js';
import { equalSplitQuote, readSplits } from '../commands/set-splits.js';
import { refOf } from './bill.js';

export const SplitPreviewQuery = z
  .object({
    seating_id: z.string().min(1).optional(),
    order_id: z.string().min(1).optional(),
    bill_id: z.string().min(1).optional(),
    n: z.coerce.number().int().min(2).max(20),
  })
  .strict()
  .refine((q) => [q.seating_id, q.order_id, q.bill_id].filter((v) => v !== undefined).length === 1, { message: 'exactly one of seating_id, order_id, bill_id' });

export interface SplitPreview {
  /** every open share of the plan, in split order: its total by cash and by card (the digital class) */
  shares: Array<{ split_no: number; cash_minor: number; digital_minor: number }>;
}

export function splitPreview(ctx: QueryCtx, q: z.infer<typeof SplitPreviewQuery>): SplitPreview {
  const staff = ctx.session?.staff_id ?? null;
  if (staff === null || ctx.directory.resolve(staff, 'take-payment').grant === 'not_granted') throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment' });
  const { seating_id, order_id, bill_id } = q;
  const ref = refOf({ ...(seating_id === undefined ? {} : { seating_id }), ...(order_id === undefined ? {} : { order_id }), ...(bill_id === undefined ? {} : { bill_id }) });
  const { head, missing } = openBillOf(ctx.db, ref, ctx.state.business_day?.business_date ?? null);
  if (missing) throw new DomainError('BILL_NOT_FOUND', { bill_id: bill_id ?? null });
  if (head.state === 'closed' || head.absorbed) throw new DomainError('BILL_NOT_OPEN', { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state });
  const config = branchConfig();
  if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { nos, result } = equalSplitQuote(readSplits(ctx.db, config, head, head.bill_id), q.n);
  return {
    shares: nos.map((split_no) => {
      const r = result.splits.find((x) => x.split_no === split_no)!;
      return { split_no, cash_minor: r.totals.cash.total_minor, digital_minor: r.totals.digital.total_minor };
    }),
  };
}

export function registerSplitPreviewQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'split-preview',
      sessionKind: 'device',
      session: 'required',
      querySchema: SplitPreviewQuery,
      handle(ctx: QueryCtx, q) {
        return { data: splitPreview(ctx, q) };
      },
    }),
  );
}
