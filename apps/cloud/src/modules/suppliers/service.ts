import { agreedOf, balanceOf, DomainError, isLate, loweredOf, settleBills, statementRows, supplierNameKey, type SettledBill } from '@pos/domain';
import type { CreateOwnerSupplierBody, OwnerLoweredData, OwnerStatementData, OwnerSupplier, OwnerSuppliersData, PatchOwnerSupplierBody, SupplierLineWire, SupplierPushLine } from '@pos/events';
import type pg from 'pg';
import type { z } from 'zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { auditActionFor, writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import type { IdGen } from '../../lib/ids.js';
import { withIdempotency, type IdempotentResult } from '../../lib/idempotency.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed, type OwnerRequest } from '../restaurant/service.js';
import { insertSupplier, lockSupplier, sameName, selectLines, selectStaffNames, selectSuppliers, selectSupplierSync, selectUndone, updateSupplier, type SupplierRecord, type SupplierSync } from './repository.js';

// 14 v0.3 §3.8: the owner app's suppliers of one branch. The list is written here; the entries are the hub's, read only
// (P-31), and every sum is worked out from them with the hub's own functions (P-8, P-11).

export interface SupplierDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

/** P-32: "Some entries did not arrive" */
export const SUPPLIER_BEHIND_MS = 60 * 60_000;
export const STATEMENT_MAX_ROWS = 500;

interface Fresh {
  today: string;
  as_of: number | null;
  state: 'ok' | 'loading' | 'behind';
}
/** P-12: today is the open business day's date, else the calendar date at the branch. */
function freshness(s: SupplierSync | undefined, now: number): Fresh {
  const today = s?.open_date ?? new Date(now + (s?.utc_offset_ms ?? 0)).toISOString().slice(0, 10);
  const behind = s !== undefined && s.behind_since !== null && now - s.behind_since > SUPPLIER_BEHIND_MS;
  return { today, as_of: s?.as_of ?? null, state: behind ? 'behind' : s === undefined || s.as_of === null ? 'loading' : 'ok' };
}

const wire = (s: SupplierRecord): OwnerSupplier => ({ supplier_id: s.supplier_id, name: s.name, phone: s.phone, cadence: s.cadence, late_after_days: s.late_after_days, active: s.active });
/** S26's row has no phone: only that it changed. */
const auditWire = ({ phone, ...s }: OwnerSupplier): object => ({ ...s, has_phone: phone !== null });
const isOpen = (b: SettledBill): boolean => b.open_minor > 0;

/** 3 statements, whatever the number of suppliers and lines. */
export async function readSuppliers(deps: SupplierDeps, tenant: TenantContext, branchId: string): Promise<OwnerSuppliersData> {
  assertBranchAllowed(tenant, branchId);
  const db = new TenantLevelRepository(tenant, deps.pool);
  const sync = await selectSupplierSync(db, branchId);
  const list = await selectSuppliers(db, branchId);
  const fresh = freshness(sync, deps.clock.branchNow());
  const lines = new Map<string, SupplierPushLine[]>();
  for (const l of await selectLines(db, branchId, sync?.generation ?? 0)) {
    const own = lines.get(l.supplier_id);
    if (own === undefined) lines.set(l.supplier_id, [l]);
    else own.push(l);
  }
  const names = new Map<string, number>();
  for (const s of list) names.set(supplierNameKey(s.name), (names.get(supplierNameKey(s.name)) ?? 0) + 1);
  const suppliers = list.map((s): OwnerSuppliersData['suppliers'][number] => {
    const own = lines.get(s.supplier_id) ?? [];
    const { bills } = settleBills(own);
    const open = bills.filter(isOpen);
    const late = open.filter((b) => isLate(b.date, s.late_after_days, fresh.today));
    return {
      ...wire(s),
      balance_minor: balanceOf(own),
      open_bills: open.length,
      late_bills: late.length,
      late_minor: late.reduce((sum, b) => sum + b.open_minor, 0),
      to_follow: bills.filter((b) => b.state === 'to_follow').length,
      oldest_open: open.map((b) => b.date).sort()[0] ?? null,
      same_name: names.get(supplierNameKey(s.name))! > 1,
    };
  });
  return {
    branch_id: branchId,
    ...fresh,
    total_owed_minor: suppliers.reduce((sum, s) => sum + Math.max(s.balance_minor, 0), 0),
    total_advance_minor: suppliers.reduce((sum, s) => sum + Math.max(-s.balance_minor, 0), 0),
    to_follow: suppliers.reduce((sum, s) => sum + s.to_follow, 0),
    suppliers,
  };
}

/** P-39, read only. 4 statements. The goods of a delivery and a bank reference are on the hub's page. */
export async function readStatement(deps: SupplierDeps, tenant: TenantContext, q: { branch_id: string; supplier_id: string; from: string; to: string }): Promise<OwnerStatementData> {
  assertBranchAllowed(tenant, q.branch_id);
  const db = new TenantLevelRepository(tenant, deps.pool);
  const supplier = (await selectSuppliers(db, q.branch_id)).find((s) => s.supplier_id === q.supplier_id);
  if (supplier === undefined) throw new DomainError('SUPPLIER_NOT_FOUND', { supplier_id: q.supplier_id });
  const sync = await selectSupplierSync(db, q.branch_id);
  const lines = await selectLines(db, q.branch_id, sync?.generation ?? 0, { supplier_id: q.supplier_id });
  const { before_minor, after_minor, rows } = statementRows(lines, q.from, q.to);
  if (rows.length > STATEMENT_MAX_ROWS) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'from', message: `more than ${STATEMENT_MAX_ROWS} lines: a shorter period` }] });
  const staff = await selectStaffNames(db, rows.flatMap((r) => [r.line.actor_id, r.written?.actor_id ?? null]));
  const fresh = freshness(sync, deps.clock.branchNow());
  const settled = settleBills(lines);
  const agreed = agreedOf(lines);
  const undone = new Set(lines.flatMap((l) => (l.undoes_entry_id === null ? [] : [l.undoes_entry_id])));
  const words = new Map(lines.flatMap((l) => (l.what === null ? [] : [[l.entry_id, l.what] as const])));
  const billDates = new Map(settled.bills.map((b) => [b.bill_id, b.date]));
  const name = (id: string | null): string | null => (id === null ? null : (staff.get(id) ?? null));
  const inPeriod = new Set(rows.map((r) => r.line.bill_id));
  return {
    supplier: wire(supplier),
    ...fresh,
    from: q.from,
    to: q.to,
    before_minor,
    after_minor,
    balance_minor: balanceOf(lines),
    rows: rows.map(
      ({ line: l, debt_minor, balance_minor, written }): SupplierLineWire => ({
        line_id: l.line_id,
        entry_id: l.entry_id,
        kind: l.kind,
        date: l.date,
        debt_minor,
        balance_minor,
        amount_minor: written?.amount_minor ?? l.amount_minor,
        bill_id: l.bill_id,
        bill_date: l.bill_date,
        settle: l.settle,
        source: l.source,
        reason: l.reason,
        what: l.what ?? (l.bill_id === null ? null : (words.get(l.bill_id) ?? null)),
        note: l.note,
        reference: null,
        by_name: name(l.actor_id),
        recorded_at: l.recorded_at,
        written_on: l.written_on === l.date ? null : l.written_on,
        amount_written: written === null ? null : { by_name: name(written.actor_id), written_on: written.written_on },
        approved: l.approved,
        undoes: l.undoes_entry_id === null ? null : { kind: l.undoes_kind!, entry_id: l.undoes_entry_id },
        undone: undone.has(l.entry_id),
        paid: !['paid', 'advance_before'].includes(l.kind) ? [] : settled.paid.filter((p) => p.entry_id === l.entry_id).map((p) => ({ bill_id: p.bill_id, date: billDates.get(p.bill_id)!, amount_minor: p.amount_minor })),
        items: [],
        receipt_event_id: null,
        can_undo: null,
        can_correct: false,
        added_after: agreed !== null && (agreed.added.has(l) || (written !== null && agreed.added.has(written))),
      }),
    ),
    bills: settled.bills.flatMap((b) =>
      b.state === 'gone' || !(isOpen(b) || b.state === 'to_follow' || inPeriod.has(b.bill_id))
        ? []
        : [{ bill_id: b.bill_id, date: b.date, amount_minor: b.amount_minor, open_minor: b.open_minor, state: b.state, late: isOpen(b) && isLate(b.date, supplier.late_after_days, fresh.today) }],
    ),
  };
}

/** P-33 (KR-28), by the day it was written, newest first. 5 statements. */
export async function readLowered(deps: SupplierDeps, tenant: TenantContext, q: { branch_id: string; from: string; to: string }): Promise<OwnerLoweredData> {
  assertBranchAllowed(tenant, q.branch_id);
  const db = new TenantLevelRepository(tenant, deps.pool);
  const sync = await selectSupplierSync(db, q.branch_id);
  const names = new Map((await selectSuppliers(db, q.branch_id)).map((s) => [s.supplier_id, s.name]));
  const found = (await selectLines(db, q.branch_id, sync?.generation ?? 0, { from: q.from, to: q.to })).flatMap((l) => {
    const is = loweredOf(l);
    return is === null ? [] : [{ l, is }];
  });
  const staff = await selectStaffNames(db, found.map(({ l }) => l.actor_id));
  const undone = await selectUndone(db, q.branch_id, sync?.generation ?? 0, found.map(({ l }) => l.entry_id));
  return {
    ...freshness(sync, deps.clock.branchNow()),
    rows: found.reverse().map(({ l, is }) => ({
      line_id: l.line_id,
      ...is,
      supplier_id: l.supplier_id,
      supplier_name: names.get(l.supplier_id) ?? l.supplier_id,
      written_on: l.written_on,
      date: l.date,
      by_name: l.actor_id === null ? null : (staff.get(l.actor_id) ?? null),
      note: l.note,
      undone: undone.has(l.entry_id),
    })),
  };
}

type CreateBody = z.output<typeof CreateOwnerSupplierBody>;
type PatchBody = z.output<typeof PatchOwnerSupplierBody>;
const hooks = (deps: SupplierDeps): { testHooks?: CloudTestHooks } => (deps.testHooks !== undefined ? { testHooks: deps.testHooks } : {});

async function requireNewName(db: TenantLevelRepository, branchId: string, name: string, butId: string | null): Promise<void> {
  const supplier_id = await sameName(db, branchId, name, butId);
  if (supplier_id !== undefined) throw new DomainError('SUPPLIER_NAME_TAKEN', { supplier_id });
}

// 6 statements: key → the name → insert → audit → the branch's config version → key response (+ prune).
export async function createSupplier(deps: SupplierDeps, req: OwnerRequest, body: CreateBody): Promise<IdempotentResult<{ supplier: OwnerSupplier }>> {
  assertBranchAllowed(req.tenant, body.branch_id);
  return withIdempotency(
    { pool: deps.pool, clock: deps.clock, tenant: req.tenant, log: req.log, ...hooks(deps) },
    { key: req.idempotencyKey, method: req.method, path: req.path, body },
    async (client) => {
      const db = new TenantLevelRepository(req.tenant, client);
      await requireNewName(db, body.branch_id, body.name, null);
      const supplier = wire(await insertSupplier(db, { ...body, supplier_id: deps.ids.next(), archived_at: null, created_by: req.ownerUserId, now: deps.clock.branchNow() }));
      await writeConfigAudit(db, { actor: { kind: 'owner', ownerUserId: req.ownerUserId }, entity: 'supplier', entityId: supplier.supplier_id, branchId: body.branch_id, action: 'create', before: null, after: auditWire(supplier) }, deps);
      await bumpConfigVersion(db, { kind: 'branch', branchId: body.branch_id });
      return { status: 201, body: { supplier } };
    },
  );
}

// P-4: a rename keeps the id. As create, with the row FOR UPDATE (404) first; the name is asked only when it changes.
export async function patchSupplier(deps: SupplierDeps, req: OwnerRequest, supplierId: string, body: PatchBody): Promise<IdempotentResult<{ supplier: OwnerSupplier }>> {
  assertBranchAllowed(req.tenant, body.branch_id);
  return withIdempotency(
    { pool: deps.pool, clock: deps.clock, tenant: req.tenant, log: req.log, ...hooks(deps) },
    { key: req.idempotencyKey, method: req.method, path: req.path, body },
    async (client) => {
      const db = new TenantLevelRepository(req.tenant, client);
      const before = await lockSupplier(db, body.branch_id, supplierId);
      if (before === undefined) throw new DomainError('SUPPLIER_NOT_FOUND', { supplier_id: supplierId });
      if (body.name !== undefined && supplierNameKey(body.name) !== supplierNameKey(before.name)) await requireNewName(db, body.branch_id, body.name, supplierId);
      const now = deps.clock.branchNow();
      const after = await updateSupplier(db, {
        branch_id: body.branch_id,
        supplier_id: supplierId,
        name: body.name ?? before.name,
        phone: body.phone === undefined ? before.phone : body.phone,
        cadence: body.cadence ?? before.cadence,
        late_after_days: body.late_after_days ?? before.late_after_days,
        archived_at: body.active === undefined ? before.archived_at : body.active ? null : (before.archived_at ?? now),
        now,
      });
      const supplier = wire(after);
      await writeConfigAudit(
        db,
        { actor: { kind: 'owner', ownerUserId: req.ownerUserId }, entity: 'supplier', entityId: supplierId, branchId: body.branch_id, action: auditActionFor(before, after), before: auditWire(wire(before)), after: auditWire(supplier) },
        deps,
      );
      await bumpConfigVersion(db, { kind: 'branch', branchId: body.branch_id });
      return { status: 200, body: { supplier } };
    },
  );
}
