// ⚠️ 05 v1.0.93 D7F-3 (07 QA4: "Bill goes from Rs 2,088 to Rs 288" when the only item is removed — the dialog took the
// line's pre-tax total off a taxed bill): the Remove dialogs' "Bill goes from … to …" is the hub's own compute. The
// order's open bill (or its projected bill) priced as it stands, and again with the removal applied by THE plan
// RemoveItems applies (`planRemove`, a deal's parts and an item's option children cascading), through the bill's own
// compute (`billComputeBase` → `computeBill`, as discount-preview). Read-only. Statements: openBillOf (1, + ≤ 1 for a
// new pricing snapshot), the bill's orders, lines and voids (3), the order's option quantities (1), what the bill was
// paid (1; + 1 on a reopened bill: its returned units), whatever the bill's size.
import { computeBill, DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { billedMinor, liveUnits, planRemove } from '../../orders/ledger.js';
import { orderLines } from '../../orders/exports.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { pendingVoids } from '../../voids/exports.js';
import { billingForBill, openBillOf } from '../commands/ensure-bill.js';
import { billComputeBase, billLines, ONE_OPEN_SPLIT, ORDERS_OF_BILL, ordersOfBillParams, RETURNED_JSON, returnedUnitsOf } from './bill.js';

const Entry = z.object({ order_item_id: z.string().min(1), units: z.number().int().min(1).optional() }).strict();

export const RemovePreviewQuery = z
  .object({
    order_id: z.string().min(1),
    /** JSON: `[{ order_item_id, units? }]`, RemoveItems' own `lines` (units absent = every live unit), over any order of the bill */
    lines: z.string().min(2).max(8_000),
  })
  .strict();

export interface RemovePreview {
  /** the bill's cash total as it stands */
  before_minor: number;
  /** the bill's cash total once these lines are removed (Rs 0 when nothing live is left) */
  after_minor: number;
  /** what the bill's open cycle was paid (in − out; a reopened paid bill > 0) */
  paid_minor: number;
}

const invalid = (path: string, message: string): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });

export function removePreview(ctx: QueryCtx, q: z.infer<typeof RemovePreviewQuery>): RemovePreview {
  const staff = ctx.session?.staff_id ?? null;
  if (staff === null || ctx.directory.resolve(staff, 'take-order').grant === 'not_granted') throw new DomainError('PERMISSION_DENIED', { permission: 'take-order' });
  let raw: unknown;
  try {
    raw = JSON.parse(q.lines);
  } catch {
    throw invalid('lines', 'not JSON');
  }
  const parsed = z.array(Entry).min(1).max(40).safeParse(raw);
  if (!parsed.success) throw invalid('lines', parsed.error.issues[0]?.message ?? 'invalid');
  const config = branchConfig();
  const { db } = ctx;
  const { head, missing } = openBillOf(db, { order_id: q.order_id }, ctx.state.business_day?.business_date ?? null); // 1
  if (missing) throw new DomainError('ORDER_NOT_FOUND', { order_id: q.order_id });
  if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  if (head.state === 'closed' || head.absorbed) throw new DomainError('BILL_NOT_OPEN', { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state });
  const orders = db.prepare(ORDERS_OF_BILL).all(ordersOfBillParams(head)) as Array<{ order_id: string }>; // 2
  const order_ids = orders.map((o) => o.order_id);
  const byOrder = orderLines(db, order_ids); // 3
  const voids = pendingVoids(db, order_ids); // 4
  const { billing, rules } = billingForBill(db, config, head);
  const returned = head.bill_id !== null && head.reopen_count > 0 ? returnedUnitsOf(db.prepare(`SELECT ${RETURNED_JSON('?')}`).pluck().get(head.bill_id) as string) : new Map<string, number>();
  const plan = { mode: 'none' as const, split_no: ONE_OPEN_SPLIT.split_no };
  const totalOf = (lines: ReturnType<typeof billLines>): number =>
    computeBill({ ...billComputeBase({ head, billing, rules, lines, voids, splits: [ONE_OPEN_SPLIT], returned }).input, plan, payments: [] }).totals_default.total_minor;
  const before = totalOf(billLines(order_ids, byOrder));

  // the removal, as RemoveItems plans it: each entry against the lines as the earlier entries left them
  // the ledger's cascade reads each child's option_quantity (02b v1.0.13), which the bill's line read does not carry
  const optionQty = new Map(
    (
      db.prepare('SELECT order_item_id, option_quantity FROM order_lines WHERE order_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(order_ids)) as Array<{
        order_item_id: string;
        option_quantity: number | null;
      }>
    ).map((r) => [r.order_item_id, r.option_quantity]),
  ); // 5
  // the removal, as RemoveItems plans it (each entry against the lines as the earlier entries left them); a token's
  // removal may span its orders — every line of the bill's orders is a target
  const own = new Map(order_ids.map((id) => [id, (byOrder.get(id) ?? []).map((l) => ({ ...l, option_quantity: optionQty.get(l.order_item_id) ?? null }))]));
  const work = new Map([...own.values()].flat().map((l) => [l.order_item_id, l]));
  parsed.data.forEach((entry, i) => {
    const line = work.get(entry.order_item_id);
    if (line === undefined) throw invalid(`lines.${i}.order_item_id`, 'not a line of this bill');
    const n = entry.units ?? line.live_units;
    if (n < 1 || n > line.live_units) throw invalid(`lines.${i}.units`, 'units > live_units');
    const childKind = line.line_kind === 'deal' ? 'deal_part' : line.line_kind === 'item' ? 'option_child' : null;
    const children = childKind === null ? [] : [...work.values()].filter((c) => c.parent_order_item_id === line.order_item_id && c.line_kind === childKind);
    for (const planned of planRemove(line, children, n).lines) {
      const touched = work.get(planned.order_item_id)!;
      Object.assign(touched, planned.after);
      touched.live_units = liveUnits(touched);
    }
  });
  // what the bill reads of each line (billed_minor), as the order fold writes it after ItemRemoved (§3.4, the ledger's one function)
  for (const l of work.values()) {
    l.billed_minor = billedMinor(l, l.line_kind === 'deal' ? [...work.values()].filter((c) => c.parent_order_item_id === l.order_item_id && c.line_kind === 'deal_part') : []);
  }
  const after = totalOf(billLines(order_ids, own));

  const paid =
    head.bill_id === null
      ? 0
      : (db
          .prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END), 0) FROM bill_payments WHERE bill_id = ? AND removed_at IS NULL`)
          .pluck()
          .get(head.bill_id) as number); // 6
  return { before_minor: before, after_minor: after, paid_minor: paid };
}

export function registerRemovePreviewQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'remove-preview',
      sessionKind: 'device',
      session: 'required',
      querySchema: RemovePreviewQuery,
      handle(ctx: QueryCtx, q) {
        return { data: removePreview(ctx, q) };
      },
    }),
  );
}
