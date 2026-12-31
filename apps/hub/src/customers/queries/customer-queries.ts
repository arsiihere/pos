import { carriedSql, labelDate } from '../../kds/token-date.js';
import { DomainError, maskCard, maskName, maskPhone, parsePhone, phoneKey, type CustomerCard, type CustomerVisibility, type Permission } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { blacklistStateOf } from '../exports.js';

// ⚠️ 13 v1.1 §6.2 Q1 – Q3, §3.7 (V-1 – V-3), §11 task 10. Read-only, fixed statements, masked on the hub (`maskCard`).
// Statement numbers in the comments are the spec's.

// ---- shared ------------------------------------------------------------------------------------------------------

const staffOf = (ctx: QueryCtx): string => {
  const staffId = ctx.session?.staff_id ?? null;
  if (staffId === null) throw new DomainError('PERMISSION_DENIED', { grant: 'not_granted' });
  return staffId;
};

/** One of `permissions` allowed (any scope), else 403 (the spec checks these in the handler). */
function requireOneOf(ctx: QueryCtx, permissions: readonly Permission[]): string {
  const staffId = staffOf(ctx);
  if (permissions.some((p) => ctx.directory.resolve(staffId, p).grant === 'allowed')) return staffId;
  throw new DomainError('PERMISSION_DENIED', { permission: permissions[0], grant: 'not_granted' });
}

/** V-1: `branch` → full; a lower scope → the typed rule once the caller placed a linked order; else none. */
function visibilityOf(ctx: QueryCtx, staffId: string, typedKeys: readonly string[]): CustomerVisibility {
  const r = ctx.directory.resolve(staffId, 'view-customer-contact');
  if (r.grant !== 'allowed' || r.masked !== undefined) return 'none';
  if (r.scope === 'branch') return 'full';
  return typedKeys.length > 0 ? 'typed' : 'none';
}

interface CustomerHead {
  customer_id: string;
  name: string | null;
  primary_phone_key: string | null;
  archived_at: number | null;
  orders_count: number; // ⚠️ 12 v1.5 DR-11
  typed: string; // JSON array of phone keys the caller typed on linked orders
}

// ⚠️ 12 v1.5 DR-11 (13 v1.2): + the customer's orders count (statement 1)
const HEAD = `SELECT c.customer_id, c.name, c.primary_phone_key, c.archived_at,
       (SELECT COUNT(*) FROM customer_orders co WHERE co.customer_id = c.customer_id) AS orders_count,
       (SELECT json_group_array(DISTINCT o.phone_key) FROM customer_orders co JOIN orders o ON o.order_id = co.order_id
         WHERE co.customer_id = c.customer_id AND o.placed_by = @staff AND o.phone_key IS NOT NULL) AS typed
  FROM customers c`;

/** (1) by phone key — 1 statement. */
const headByKey = (db: Database.Database, key: string, staff: string) =>
  db.prepare(`${HEAD} JOIN customer_phones p ON p.customer_id = c.customer_id WHERE p.phone_key = @key`).get({ key, staff }) as CustomerHead | undefined;
/** (1) by id — 1 statement. */
const headById = (db: Database.Database, customer_id: string, staff: string) =>
  db.prepare(`${HEAD} WHERE c.customer_id = @customer_id`).get({ customer_id, staff }) as CustomerHead | undefined;

interface ContactRow {
  kind: 'a' | 'p';
  id: string;
  phone: string | null;
  label: 'home' | 'office' | 'other' | null;
  area_id: string | null;
  area_name: string | null;
  address_text: string | null;
  landmark: string | null;
  at: number;
}

/** (2) phones + addresses (≤ 10 rows) with the address texts — 1 statement. */
function contactRows(db: Database.Database, customer_id: string): ContactRow[] {
  return db
    .prepare(
      `SELECT 'p' AS kind, phone_key AS id, phone, NULL AS label, NULL AS area_id, NULL AS area_name, NULL AS address_text, NULL AS landmark, added_at AS at
         FROM customer_phones WHERE customer_id = @id
       UNION ALL
       SELECT 'a', a.address_id, NULL, a.label, a.area_id, a.area_name, ta.text, tl.text, a.last_used_at
         FROM customer_addresses a
         LEFT JOIN customer_texts ta ON ta.subject_id = a.address_id AND ta.field = 'address_text'
         LEFT JOIN customer_texts tl ON tl.subject_id = a.address_id AND tl.field = 'landmark'
        WHERE a.customer_id = @id
       ORDER BY kind DESC, at, id`,
    )
    .all({ id: customer_id }) as ContactRow[];
}

/** Q1 / Q2's card: (1) head + (2) contact rows + (3) blacklist state; masked per V-1 / V-2 after the read. */
function cardOf(ctx: QueryCtx, staffId: string, head: CustomerHead): CustomerCard {
  const typedKeys = JSON.parse(head.typed) as string[];
  const rows = contactRows(ctx.db, head.customer_id);
  const phones = rows
    .filter((r) => r.kind === 'p')
    .map((r) => ({ phone: r.phone!, is_primary: r.id === head.primary_phone_key, typed_by_you: typedKeys.includes(r.id) }))
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const addresses = rows
    .filter((r) => r.kind === 'a')
    .map((r) => ({ address_id: r.id, label: r.label!, area_id: r.area_id, area_name: r.area_name, address_text: r.address_text ?? '', landmark: r.landmark, last_used_at: r.at }))
    .reverse(); // A-4: newest used first
  const card: CustomerCard = {
    customer_id: head.customer_id,
    contact_visible: false,
    name: head.name,
    phones,
    addresses,
    blacklist: blacklistStateOf(ctx.db, head.customer_id),
    tags: [],
    archived: head.archived_at !== null,
  };
  return maskCard(card, visibilityOf(ctx, staffId, typedKeys));
}

const PhoneQ = z.string().refine((p) => parsePhone(p) !== null, 'phone must be 10–13 digits');

// ---- Q1 customer-by-phone ----------------------------------------------------------------------------------------

// ⚠️ 12 v1.5 DR-11 (13 v1.2): the customer's open delivery keys (≤ 3), rider and dispatch when out — 1 statement
const OPEN_DELIVERIES = `SELECT k.root_order_id AS order_id, k.state, k.rider_staff_id, k.dispatched_at, k.promised_at, o.token, o.business_date, ${carriedSql('o')} AS carried
  FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id
 WHERE k.customer_id = ? AND k.state NOT IN ('settled', 'cancelled') ORDER BY k.promised_at, k.root_order_id LIMIT 3`;

export interface OpenDelivery {
  order_id: string;
  token_label: string;
  state: string;
  rider_name?: string;
  dispatched_at?: number;
  promised_at: number;
}

/** Q1. 3 statements (head, contacts, open deliveries); 1 when no customer. */
export function customerByPhone(ctx: QueryCtx, phone: string): { customer: (CustomerCard & { orders_count: number; open_deliveries: OpenDelivery[] }) | null } {
  const staffId = requireOneOf(ctx, ['take-order', 'view-customer-contact', 'edit-customer']);
  const head = headByKey(ctx.db, phoneKey(parsePhone(phone)!), staffId);
  if (head === undefined) return { customer: null };
  const today = ctx.state.business_day?.business_date ?? null;
  const open = (ctx.db.prepare(OPEN_DELIVERIES).all(head.customer_id) as Array<{ order_id: string; state: string; rider_staff_id: string | null; dispatched_at: number | null; promised_at: number; token: number | null; business_date: string; carried: number }>).map(
    (r): OpenDelivery => ({
      order_id: r.order_id,
      token_label: labelDate(r, today) === null ? `D${r.token ?? 0}` : `D${r.token ?? 0} ${r.business_date}`,
      state: r.state,
      ...(r.state === 'out' && r.rider_staff_id !== null ? { rider_name: ctx.directory.get(r.rider_staff_id)?.display_name ?? r.rider_staff_id, dispatched_at: r.dispatched_at! } : {}),
      promised_at: r.promised_at,
    }),
  );
  return { customer: { ...cardOf(ctx, staffId, head), orders_count: head.orders_count, open_deliveries: open } };
}

// ---- Q2 customer-view --------------------------------------------------------------------------------------------

interface EntryRow {
  entry_id: string;
  reason: string;
  at: number;
  order_id: string | null;
  lifted_at: number | null;
  note: string | null;
  lift_note: string | null;
  total: number;
}
interface OrderRow {
  order_id: string;
  order_type: string;
  token: number | null;
  placed_at: number;
  orders_count: number;
  last_order_at: number;
}

export function customerView(ctx: QueryCtx, customer_id: string) {
  const staffId = requireOneOf(ctx, ['view-customer-contact', 'edit-customer', 'blacklist-customer']);
  const head = headById(ctx.db, customer_id, staffId);
  if (head === undefined) throw new DomainError('CUSTOMER_NOT_FOUND', { customer_id });
  const card = cardOf(ctx, staffId, head); // (2), and the open-entry block (Q1's (3))
  // (3) blacklist history, newest 20, with the notes
  const entries = ctx.db
    .prepare(
      `SELECT b.entry_id, b.reason, b.at, b.order_id, b.lifted_at, tn.text AS note, tl.text AS lift_note, COUNT(*) OVER () AS total
         FROM customer_blacklist b
         LEFT JOIN customer_texts tn ON tn.subject_id = b.entry_id AND tn.field = 'entry_note'
         LEFT JOIN customer_texts tl ON tl.subject_id = b.lift_id AND tl.field = 'lift_note'
        WHERE b.customer_id = ? ORDER BY b.at DESC, b.entry_id DESC LIMIT 20`,
    )
    .all(customer_id) as EntryRow[];
  // (4) last 5 linked orders by placed_at, with the window totals
  const orders = ctx.db
    .prepare(
      `SELECT o.order_id, o.order_type, o.token, o.placed_at, COUNT(*) OVER () AS orders_count, MAX(o.placed_at) OVER () AS last_order_at
         FROM customer_orders co JOIN orders o ON o.order_id = co.order_id
        WHERE co.customer_id = ? ORDER BY o.placed_at DESC, o.order_id DESC LIMIT 5`,
    )
    .all(customer_id) as OrderRow[];
  const mask = (t: string | null) => (t === null || card.contact_visible ? t : '•••');
  return {
    card,
    blacklist_history: {
      entries: entries.map((e) => ({ entry_id: e.entry_id, reason: e.reason, at: e.at, note: mask(e.note), order_id: e.order_id, lifted_at: e.lifted_at, lift_note: mask(e.lift_note) })),
      total: entries[0]?.total ?? 0,
    },
    last_orders: orders.map((o) => ({ order_id: o.order_id, order_type: o.order_type, token: o.token, placed_at: o.placed_at })),
    totals: { orders_count: orders[0]?.orders_count ?? 0, last_order_at: orders[0]?.last_order_at ?? null, spent_minor: null },
  };
}

// ---- Q3 customer-search ------------------------------------------------------------------------------------------

export const SEARCH_LIMIT_MAX = 50;
const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function dec<T>(cursor: string): T {
  try {
    return JSON.parse(Buffer.from(cursor, 'base64url').toString()) as T;
  } catch {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'bad cursor' }] });
  }
}

/** P-4: the key prefix of a typed number (`0` → `92` + rest, `3…` → `92` + q, else q). */
function keyPrefix(digits: string): string {
  if (digits.startsWith('0')) return `92${digits.slice(1)}`;
  if (digits.startsWith('3')) return `92${digits}`;
  return digits;
}

export function customerSearch(ctx: QueryCtx, q: string, cursor: string | null, limit: number) {
  const staffId = staffOf(ctx);
  // 13-Q1: `blacklist-customer` on a listed device (the session view masks it `listed_only` elsewhere)
  if (ctx.directory.resolve(staffId, 'blacklist-customer').grant !== 'allowed') {
    throw new DomainError('PERMISSION_DENIED', { permission: 'blacklist-customer', grant: 'not_granted', reason: 'listed_device_only' });
  }
  const stripped = q.replace(/[\s+-]/g, '');
  let ids: Array<{ customer_id: string; k: string; name?: string }>;
  if (/^\d+$/.test(stripped)) {
    if (stripped.length < 4) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'q', message: 'at least 4 digits' }] });
    const kp = keyPrefix(stripped);
    // (1) each customer once (its lowest matching key), keyset on that key; archived excluded
    ids = ctx.db
      .prepare(
        `SELECT p.customer_id, MIN(p.phone_key) AS k FROM customer_phones p JOIN customers c ON c.customer_id = p.customer_id
          WHERE c.archived_at IS NULL
            AND ((p.phone_key >= @kp AND p.phone_key < @kp || ':') OR (p.phone_key >= @raw AND p.phone_key < @raw || ':'))
          GROUP BY p.customer_id HAVING k > @after ORDER BY k LIMIT @n`,
      )
      .all({ kp, raw: stripped, after: cursor === null ? '' : dec<string>(cursor), n: limit + 1 }) as Array<{ customer_id: string; k: string }>;
  } else {
    const after = cursor === null ? null : dec<[string, string]>(cursor);
    // (1) name prefix on customers_name (name COLLATE NOCASE, customer_id), keyset (name, customer_id)
    ids = ctx.db
      .prepare(
        `SELECT customer_id, name, name AS k FROM customers
          WHERE name IS NOT NULL AND archived_at IS NULL
            AND name COLLATE NOCASE >= @q AND name COLLATE NOCASE < @q || char(1114111)
            AND (@an IS NULL OR (name COLLATE NOCASE, customer_id) > (@an, @ai))
          ORDER BY name COLLATE NOCASE, customer_id LIMIT @n`,
      )
      .all({ q, an: after?.[0] ?? null, ai: after?.[1] ?? null, n: limit + 1 }) as Array<{ customer_id: string; k: string; name: string }>;
  }
  const more = ids.length > limit;
  const page = ids.slice(0, limit);
  const last = page.at(-1);
  const next_cursor = !more || last === undefined ? null : /^\d+$/.test(stripped) ? enc(last.k) : enc([last.name, last.customer_id]);
  if (page.length === 0) return { data: { items: [] }, meta: { next_cursor } };
  // (2) primary phone + blacklist counter of the page (one IN)
  const rows = ctx.db
    .prepare(
      `SELECT c.customer_id, c.name, c.blacklist_open, p.phone,
              (SELECT COUNT(*) FROM customer_orders co WHERE co.customer_id = c.customer_id) AS orders_count -- ⚠️ 12 v1.5 DR-11
         FROM customers c
         LEFT JOIN customer_phones p ON p.phone_key = c.primary_phone_key
        WHERE c.customer_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(page.map((r) => r.customer_id))) as Array<{ customer_id: string; name: string | null; blacklist_open: number; phone: string | null; orders_count: number }>;
  const byId = new Map(rows.map((r) => [r.customer_id, r]));
  // V-1: the full card needs `view-customer-contact` at `branch`; otherwise the list is masked (V-2)
  const v = ctx.directory.resolve(staffId, 'view-customer-contact');
  const full = v.grant === 'allowed' && v.scope === 'branch' && v.masked === undefined;
  const items = page.map(({ customer_id }) => {
    const r = byId.get(customer_id)!;
    return {
      customer_id,
      name: full ? r.name : maskName(r.name),
      primary_phone: r.phone === null ? null : full ? r.phone : maskPhone(r.phone),
      blacklisted: r.blacklist_open > 0,
      open_entries: r.blacklist_open,
      orders_count: r.orders_count, // ⚠️ 12 v1.5 DR-11
    };
  });
  return { data: { items }, meta: { next_cursor } };
}

// ---- registration ------------------------------------------------------------------------------------------------

export function registerCustomerQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  registry.register(
    defineQuery({
      resource: 'customer-by-phone',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: true, // OQ-8
      querySchema: z.object({ phone: PhoneQ }).strict(),
      handle: (ctx, q) => ({ data: customerByPhone(ctx, q.phone) }),
    }),
  );
  registry.register(
    defineQuery({
      resource: 'customer-view',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ customer_id: z.string().min(1).max(64) }).strict(),
      handle: (ctx, q) => ({ data: customerView(ctx, q.customer_id) }),
    }),
  );
  registry.register(
    defineQuery({
      resource: 'customer-search',
      sessionKind: 'device',
      session: 'required',
      querySchema: z
        .object({ q: z.string().trim().min(2).max(40), cursor: z.string().min(1).optional(), limit: z.coerce.number().int().min(1).max(SEARCH_LIMIT_MAX).default(25) })
        .strict(),
      handle: (ctx, q) => customerSearch(ctx, q.q, q.cursor ?? null, q.limit),
    }),
  );
}
