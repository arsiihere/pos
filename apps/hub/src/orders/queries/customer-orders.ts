import { DomainError, parsePhone, phoneKey } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';

// ⚠️ 12 v1.5 DR-12 (§11 task 11a): 02b v1.0.25 §6.18b `GET /queries/customer-orders`, built as written, with 02b v1.0.69
// row Q-3: an order matches by its own `phone_key` or by its 13 customer link (`customer_orders`) to the customer that
// owns the typed phone (any phone of the customer). Permission `view-customer-contact` → scope (`branch` = all;
// `my_floors` / `own_tables` = placed by the caller, in statement 1). Statements: 1 when nothing matches, else 2.
// Logged `info { staff_id, matched }` only; the request log redacts `phone` (00 HPA v1.23 H-1). No prices, no phone.

const PhoneQ = z.string().refine((p) => parsePhone(p) !== null, 'phone must be 10–13 digits');

// 1: the matching visits (a visit = the orders of one bill_key, else the order alone), the newest 3, with the count
// and the newest non-null name (indexes orders_phone, customer_phones PK, customer_orders_customer)
const VISITS = (own: boolean) => `WITH m AS (
  SELECT o.order_id, o.bill_key, o.placed_at, o.order_type, o.customer_name
    FROM orders o
   WHERE o.cancelled_at IS NULL${own ? ' AND o.placed_by = @me' : ''}
     AND (o.phone_key = @key
          OR o.order_id IN (SELECT co.order_id FROM customer_orders co
                             WHERE co.customer_id IN (SELECT cp.customer_id FROM customer_phones cp WHERE cp.phone_key = @key)))
), v AS (
  SELECT COALESCE(bill_key, order_id) AS visit, MAX(placed_at) AS placed_at, MIN(order_type) AS order_type FROM m GROUP BY 1
)
SELECT v.visit, v.placed_at, v.order_type, (SELECT COUNT(*) FROM v) AS orders_count,
       (SELECT customer_name FROM m WHERE customer_name IS NOT NULL ORDER BY placed_at DESC, order_id DESC LIMIT 1) AS name
  FROM v ORDER BY v.placed_at DESC, v.visit DESC LIMIT 3`;

// 2: the lines of every not-cancelled order of those visits (indexes orders_bill_key, order_lines_order)
const LINES = `SELECT o.order_id, o.placed_at, COALESCE(o.bill_key, o.order_id) AS visit,
       l.order_item_id, l.parent_order_item_id, l.line_kind, l.item_id, l.deal_id, l.deal_part_id, l.option_id,
       l.option_quantity, l.option_refs_json, l.part_of, l.sale_unit, l.return_of,
       l.units - l.removed_units - l.voided_units AS live
  FROM orders o JOIN order_lines l ON l.order_id = o.order_id
 WHERE o.cancelled_at IS NULL
   AND (o.bill_key IN (SELECT value FROM json_each(@visits)) OR o.order_id IN (SELECT value FROM json_each(@visits)))
 ORDER BY o.placed_at, o.order_id, l.added_seq, l.order_item_id`;

interface VisitRow { visit: string; placed_at: number; order_type: string; orders_count: number; name: string | null }
interface LineRow {
  order_id: string;
  placed_at: number;
  visit: string;
  order_item_id: string;
  parent_order_item_id: string | null;
  line_kind: 'item' | 'option_child' | 'deal' | 'deal_part';
  item_id: string | null;
  deal_id: string | null;
  deal_part_id: string | null;
  option_id: string | null;
  option_quantity: number | null;
  option_refs_json: string | null;
  part_of: string | null;
  sale_unit: string;
  return_of: string | null;
  live: number;
}

type RepeatOption = { option_id: string; quantity: number };
export type RepeatLine = {
  item_id?: string;
  deal_id?: string;
  quantity: number | null;
  options: RepeatOption[];
  deal_choices?: Array<{ deal_part_id: string; item_id: string; options: RepeatOption[] }>;
  on_menu: boolean;
};

export interface CustomerOrders {
  name: string | null;
  orders_count: number;
  last: Array<{ order_id: string; placed_at: number; order_type: string; lines: RepeatLine[] }>;
}

/** The line's plain options (`option_refs_json`) and its live option children with a quantity (a later child, `option_quantity: null`, is left out). */
function optionsOf(line: LineRow, children: LineRow[]): RepeatOption[] {
  const plain = line.option_refs_json === null ? [] : (JSON.parse(line.option_refs_json) as RepeatOption[]);
  const linked = children
    .filter((c) => c.line_kind === 'option_child' && c.parent_order_item_id === line.order_item_id && c.option_id !== null && c.option_quantity !== null && c.live > 0)
    .map((c) => ({ option_id: c.option_id!, quantity: c.option_quantity! }));
  return [...plain.map((o) => ({ option_id: o.option_id, quantity: o.quantity })), ...linked];
}

/** §6.18b on_menu: the item exists, and each option is offered at this branch and in one of the item's current groups. */
function itemOnMenu(config: BranchConfig, item_id: string, options: RepeatOption[]): boolean {
  const item = config.items.find((i) => i.item_id === item_id);
  if (item === undefined) return false;
  const groups = config.modifier_groups.filter((g) => item.modifier_group_ids.includes(g.modifier_group_id));
  return options.every((o) => groups.some((g) => g.options.some((x) => x.option_id === o.option_id)));
}

/** §6.18b `RepeatLine`s of one visit: root lines only (item, deal; no returns), merged by part_of, live units only. */
export function repeatLines(rows: LineRow[], config: BranchConfig | null): RepeatLine[] {
  const charge = config?.delivery?.charge_item?.item_id ?? null; // 12: the delivery charge line is no menu line
  const roots = rows.filter((r) => (r.line_kind === 'item' || r.line_kind === 'deal') && r.parent_order_item_id === null && r.return_of === null && !(charge !== null && r.item_id === charge));
  const groups = new Map<string, LineRow[]>();
  for (const r of roots) {
    const key = r.part_of ?? r.order_item_id;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: RepeatLine[] = [];
  for (const [key, parts] of groups) {
    const live = parts.reduce((s, p) => s + Math.max(0, p.live), 0);
    if (live <= 0) continue;
    const head = parts.find((p) => p.order_item_id === key) ?? parts[0]!;
    if (head.line_kind === 'item') {
      const options = optionsOf(head, rows);
      const weighed = config?.items.find((i) => i.item_id === head.item_id)?.requires_weighing ?? head.sale_unit !== 'piece';
      out.push({ item_id: head.item_id!, quantity: weighed ? null : live, options, on_menu: config !== null && itemOnMenu(config, head.item_id!, options) });
      continue;
    }
    const deal = config?.deals.find((d) => d.deal_id === head.deal_id) ?? null;
    const partLines = rows.filter((r) => r.line_kind === 'deal_part' && r.parent_order_item_id === head.order_item_id);
    const seen = new Set<string>();
    const deal_choices: NonNullable<RepeatLine['deal_choices']> = [];
    let onMenu = deal !== null;
    for (const p of partLines) {
      const k = p.part_of ?? p.order_item_id;
      if (seen.has(k) || p.deal_part_id === null || p.item_id === null) continue;
      seen.add(k);
      const options = optionsOf(p, rows);
      deal_choices.push({ deal_part_id: p.deal_part_id, item_id: p.item_id, options });
      if (deal === null || !deal.parts.some((dp) => dp.deal_part_id === p.deal_part_id) || config === null || !itemOnMenu(config, p.item_id, options)) onMenu = false;
    }
    out.push({ deal_id: head.deal_id!, quantity: live, options: [], deal_choices, on_menu: onMenu });
  }
  return out;
}

export function customerOrders(ctx: QueryCtx, phone: string, log: FastifyInstance['log']): CustomerOrders {
  const staffId = ctx.session?.staff_id ?? null;
  const permission = staffId === null ? null : ctx.directory.resolve(staffId, 'view-customer-contact');
  if (permission === null || permission.grant !== 'allowed') {
    throw new DomainError('PERMISSION_DENIED', { permission: 'view-customer-contact', grant: permission?.grant ?? 'not_granted' });
  }
  const scope = 'scope' in permission ? permission.scope : null;
  const own = scope !== 'branch';
  const key = phoneKey(parsePhone(phone)!);
  const visits = ctx.db.prepare(VISITS(own)).all({ key, ...(own ? { me: staffId } : {}) }) as VisitRow[]; // 1
  log.info({ staff_id: staffId, matched: visits.length > 0 }, 'customer orders viewed');
  if (visits.length === 0) return { name: null, orders_count: 0, last: [] };
  const lines = ctx.db.prepare(LINES).all({ visits: JSON.stringify(visits.map((v) => v.visit)) }) as LineRow[]; // 2
  const config = branchConfig();
  return {
    name: visits[0]!.name,
    orders_count: visits[0]!.orders_count,
    last: visits.map((v) => {
      const rows = lines.filter((l) => l.visit === v.visit);
      const root = rows.reduce<LineRow | null>((a, r) => (a === null || r.placed_at < a.placed_at ? r : a), null);
      return { order_id: root?.order_id ?? v.visit, placed_at: v.placed_at, order_type: v.order_type, lines: repeatLines(rows, config) };
    }),
  };
}

export function registerCustomerOrdersQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'customer-orders',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: true, // §6.18b: a deliberate lookup, as order-contact
      querySchema: z.object({ phone: PhoneQ }).strict(),
      handle: (ctx, q) => ({ data: customerOrders(ctx, q.phone, app.log) }),
    }),
  );
}
