import type { TypeFixedPrice, TypePercent } from '@pos/events';
import type { TenantSql } from '../../lib/config-version.js';
import { effectiveGroupIds, type LinkRow } from '../menu-variants/effective-set.js';

// 20 §4: the SQL of prices by order type (0053). Tenant SQL (`tenant_id = $1`); the branch was checked by the caller.

export interface TypePriceRows {
  percents: TypePercent[];
  fixed: TypeFixedPrice[];
}

/** The branch's whole set, sleeping entries included, in one statement and always in the same order. */
export async function selectTypePrices(db: TenantSql, branchId: string): Promise<TypePriceRows> {
  const rows = await db.query<{ order_type: TypePercent['order_type']; category_id: string | null; percent_bp: number | null; kind: TypeFixedPrice['kind'] | null; ref_id: string | null; price_minor: string | null }>(
    `SELECT order_type, category_id, percent_bp, NULL AS kind, NULL AS ref_id, NULL::bigint AS price_minor
       FROM branch_type_percents WHERE tenant_id = $1 AND branch_id = $2
     UNION ALL
     SELECT order_type, NULL, NULL, kind, ref_id, price_minor
       FROM branch_type_fixed_prices WHERE tenant_id = $1 AND branch_id = $2
      ORDER BY order_type, category_id, kind, ref_id`,
    [branchId],
  );
  return {
    percents: rows.flatMap((r) => (r.percent_bp === null ? [] : [{ order_type: r.order_type, category_id: r.category_id === '' ? null : r.category_id, percent_bp: r.percent_bp }])),
    fixed: rows.flatMap((r) => (r.kind === null ? [] : [{ order_type: r.order_type, kind: r.kind, ref_id: r.ref_id!, price_minor: Number(r.price_minor) }])),
  };
}

/** Two saves of one branch take turns (`lock`). undefined = no such branch. */
export async function selectBranch(db: TenantSql, branchId: string, lock: boolean): Promise<{ currency_code: string; hub_features: string[] | null } | undefined> {
  const [row] = await db.query<{ currency_code: string; hub_features: string[] | null }>(
    `SELECT t.currency_code, b.hub_features FROM branches b JOIN tenants t ON t.tenant_id = b.tenant_id
      WHERE b.tenant_id = $1 AND b.branch_id = $2${lock ? ' FOR UPDATE OF b' : ''}`,
    [branchId],
  );
  return row;
}

export interface SoldItem {
  item_id: string;
  category_id: string;
  name: string;
  size: string | null;
  sale_unit: 'piece' | 'g' | 'ml';
  menu_minor: number;
}
export interface SoldOption {
  option_id: string;
  name: string;
  menu_minor: number;
  follows_item_id: string | null;
}
export interface SoldDeal {
  deal_id: string;
  category_id: string;
  name: string;
  menu_minor: number;
  surcharges: Array<{ deal_part_id: string; item_id: string; menu_minor: number }>;
}
export interface SoldMenu {
  categories: Array<{ category_id: string; name: string }>;
  items: SoldItem[];
  options: SoldOption[];
  deals: SoldDeal[];
}

// What this branch sells, with its menu prices, by the rules of the snapshot builder (01a S57; 01c §4.6, V8, V19): 5
// statements, whatever the menu's size. A category with nothing sold here is not in it, nor an extra no dish here offers.
export async function selectSoldMenu(db: TenantSql, branchId: string): Promise<SoldMenu> {
  const categories = await db.query<{ category_id: string; name: string }>(
    `SELECT category_id, name FROM categories WHERE tenant_id = $1 AND archived_at IS NULL ORDER BY sort_order, category_id`,
  );
  const itemRows = await db.query<Omit<SoldItem, 'menu_minor'> & { menu_minor: string; weighed: boolean; variant_group_id: string | null }>(
    `SELECT m.item_id, m.category_id, COALESCE(g.name, m.name) AS name, m.variant_name AS size, m.sale_unit, m.requires_weighing AS weighed,
            CASE WHEN g.archived_at IS NULL THEN g.variant_group_id END AS variant_group_id,
            COALESCE(r.price_minor_override, m.price_minor) AS menu_minor
       FROM item_routes r
       JOIN menu_items m ON m.tenant_id = r.tenant_id AND m.item_id = r.item_id
       LEFT JOIN variant_groups g ON g.tenant_id = m.tenant_id AND g.variant_group_id = m.variant_group_id
      WHERE r.tenant_id = $1 AND r.branch_id = $2 AND m.archived_at IS NULL
      ORDER BY m.sort_order, m.item_id`,
    [branchId],
  );
  const optionRows = await db.query<{ option_id: string; name: string; linked_item_id: string | null; own_minor: string | null; modifier_group_id: string; sort_order: number }>(
    `SELECT o.option_id, o.name, o.linked_item_id, COALESCE(b.price_minor_override, o.price_minor) AS own_minor, g.modifier_group_id, g.sort_order
       FROM modifier_options o
       JOIN modifier_groups g ON g.tenant_id = o.tenant_id AND g.modifier_group_id = o.modifier_group_id AND g.archived_at IS NULL
       LEFT JOIN modifier_option_branches b ON b.tenant_id = o.tenant_id AND b.option_id = o.option_id AND b.branch_id = $2
      WHERE o.tenant_id = $1 AND o.archived_at IS NULL AND COALESCE(b.is_offered, true)
      ORDER BY g.sort_order, g.modifier_group_id, o.sort_order, o.option_id`,
    [branchId],
  );
  const links = await db.query<LinkRow>(`SELECT modifier_group_id, target_kind, target_id, mode FROM modifier_group_links WHERE tenant_id = $1`);
  const choiceRows = await db.query<{ deal_id: string; category_id: string; name: string; menu_minor: string; deal_part_id: string; item_id: string | null; extra_minor: string | null }>(
    `SELECT d.deal_id, d.category_id, d.name, COALESCE(b.price_minor_override, d.price_minor) AS menu_minor, p.deal_part_id, c.item_id, c.extra_price_minor AS extra_minor
       FROM deal_branches b
       JOIN deals d ON d.tenant_id = b.tenant_id AND d.deal_id = b.deal_id AND d.archived_at IS NULL
       JOIN deal_parts p ON p.tenant_id = d.tenant_id AND p.deal_id = d.deal_id AND p.archived_at IS NULL
       LEFT JOIN deal_part_choices c ON c.tenant_id = p.tenant_id AND c.deal_part_id = p.deal_part_id
      WHERE b.tenant_id = $1 AND b.branch_id = $2
      ORDER BY d.sort_order, d.deal_id, p.sort_order, p.deal_part_id, c.sort_order, c.item_id`,
    [branchId],
  );

  const byId = new Map(itemRows.map((i) => [i.item_id, i]));
  const targets = new Set([...itemRows.flatMap((i) => [i.item_id, ...(i.variant_group_id === null ? [] : [i.variant_group_id])]), ...categories.map((c) => c.category_id)]);
  const groups = [...new Map(optionRows.map((o) => [o.modifier_group_id, o])).values()];
  const offered = new Set(itemRows.flatMap((i) => effectiveGroupIds(i, links, groups, targets)));
  const options = optionRows.flatMap((o): SoldOption[] => {
    if (!offered.has(o.modifier_group_id)) return [];
    const linked = o.linked_item_id === null ? undefined : byId.get(o.linked_item_id);
    if (o.linked_item_id !== null && (linked === undefined || linked.sale_unit !== 'piece' || linked.weighed)) return [];
    return [{ option_id: o.option_id, name: o.name, menu_minor: Number(o.own_minor ?? linked!.menu_minor), follows_item_id: o.own_minor === null ? o.linked_item_id : null }];
  });
  const deals = new Map<string, SoldDeal & { parts: Map<string, number> }>();
  for (const r of choiceRows) {
    let deal = deals.get(r.deal_id);
    if (deal === undefined) deals.set(r.deal_id, (deal = { deal_id: r.deal_id, category_id: r.category_id, name: r.name, menu_minor: Number(r.menu_minor), surcharges: [], parts: new Map() }));
    const sold = r.item_id !== null && byId.has(r.item_id);
    deal.parts.set(r.deal_part_id, (deal.parts.get(r.deal_part_id) ?? 0) + (sold ? 1 : 0));
    if (sold && Number(r.extra_minor) > 0) deal.surcharges.push({ deal_part_id: r.deal_part_id, item_id: r.item_id!, menu_minor: Number(r.extra_minor) });
  }
  // 01c §4.6 rule 5: a deal is not sold here when a part keeps no choice
  const soldDeals = [...deals.values()].filter((d) => [...d.parts.values()].every((n) => n > 0));
  const used = new Set([...itemRows, ...soldDeals].map((t) => t.category_id));
  return {
    categories: categories.filter((c) => used.has(c.category_id)),
    items: itemRows.map((i) => ({ item_id: i.item_id, category_id: i.category_id, name: i.name, size: i.size, sale_unit: i.sale_unit, menu_minor: Number(i.menu_minor) })),
    options,
    deals: soldDeals.map((d) => ({ deal_id: d.deal_id, category_id: d.category_id, name: d.name, menu_minor: d.menu_minor, surcharges: d.surcharges })),
  };
}

/** The whole set again: 2 statements that empty and fill one table each, whatever its size. */
export async function replaceTypePrices(db: TenantSql, branchId: string, next: TypePriceRows): Promise<void> {
  await db.query(
    `WITH gone AS (
       DELETE FROM branch_type_percents WHERE tenant_id = $1 AND branch_id = $2
         AND NOT EXISTS (SELECT 1 FROM unnest($3::text[], $4::text[]) AS k (t, c) WHERE k.t = order_type AND k.c = category_id))
     INSERT INTO branch_type_percents (tenant_id, branch_id, order_type, category_id, percent_bp)
     SELECT $1, $2, n.t, n.c, n.bp FROM unnest($3::text[], $4::text[], $5::int[]) AS n (t, c, bp)
     ON CONFLICT (tenant_id, branch_id, order_type, category_id) DO UPDATE SET percent_bp = EXCLUDED.percent_bp`,
    [branchId, next.percents.map((p) => p.order_type), next.percents.map((p) => p.category_id ?? ''), next.percents.map((p) => p.percent_bp)],
  );
  await db.query(
    `WITH gone AS (
       DELETE FROM branch_type_fixed_prices WHERE tenant_id = $1 AND branch_id = $2
         AND NOT EXISTS (SELECT 1 FROM unnest($3::text[], $4::text[], $5::text[]) AS k (t, k, r) WHERE k.t = order_type AND k.k = kind AND k.r = ref_id))
     INSERT INTO branch_type_fixed_prices (tenant_id, branch_id, order_type, kind, ref_id, price_minor)
     SELECT $1, $2, n.t, n.k, n.r, n.p FROM unnest($3::text[], $4::text[], $5::text[], $6::bigint[]) AS n (t, k, r, p)
     ON CONFLICT (tenant_id, branch_id, order_type, kind, ref_id) DO UPDATE SET price_minor = EXCLUDED.price_minor`,
    [branchId, next.fixed.map((f) => f.order_type), next.fixed.map((f) => f.kind), next.fixed.map((f) => f.ref_id), next.fixed.map((f) => f.price_minor)],
  );
}
