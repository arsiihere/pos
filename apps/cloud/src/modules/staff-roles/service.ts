import { Algorithm, hash, Version } from '@node-rs/argon2';
import { ALLOWED_ONLY_PERMISSIONS, DomainError, PERMISSION_SCOPES, SCREEN_ONLY_PERMISSIONS, type Permission } from '@pos/domain';
import type { BranchRenameBody, BranchSettingsPatchBody, BranchWire, ChangedVersions, GrantWire, PinBody, ResponsibilitiesPutBody, ResponsibilityWire, RoleCreateBody, RolePatchBody, RoleWire, StaffCreateBody, StaffPatchBody, StaffWire, TeamNode } from '@pos/events';
import type { z } from 'zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import { assertBranchAllowed } from '../restaurant/service.js';
import { writeBranchLatePct } from '../rules/service.js';
import { inTransaction, type IdempotentResult } from '../../lib/idempotency.js';
import {
  addBranches,
  addRoles,
  assignmentBackstop,
  deleteAssignments,
  deleteStaffResponsibilities,
  firstNameClash,
  insertGrants,
  insertRole,
  insertStaff,
  isLinkedToOwner,
  leadLineReaches,
  lockRoles,
  lockStaff,
  pairKey,
  removeBranches,
  removeRoles,
  replaceAssignments,
  replaceDenials,
  replaceFloors,
  replaceGrants,
  replaceLeads,
  replaceResponsibilities,
  roleNameTaken,
  roleUsedBy,
  selectActiveAtBranch,
  selectAssignmentHolders,
  selectAssignmentSubjects,
  selectActiveResponsibilities,
  selectBranchIds,
  lockAndSelectBranchWire,
  selectBranchWire,
  selectOwner,
  selectFloorStates,
  selectRoleStates,
  selectRoles,
  selectReports,
  selectResponsibilityRows,
  selectStaff,
  selectStaffWithTenantBranches,
  selectSubjectBranchRows,
  selectStationStates,
  setLead,
  selectRoleHolders,
  setRoleArchived,
  updateBranchName,
  updateBranchEngineSettings,
  updateBranchSettings,
  updatePin,
  updateRoleRow,
  updateStaffRow,
  selectTeamTreeRows,
  type NewStaff,
  type ResponsibilityRow,
  type RoleFilter,
  type StaffFilter,
} from './repository.js';
import {
  branchSettingsVersion,
  responsibilitySetVersion,
  roleVersion,
  staffVersion,
  toBranchSettings,
  toResponsibilitySet,
  toRoleWire,
  toStaffWire,
  withVersion,
  type BranchSettings,
  type RoleRow,
  type StaffRow,
} from './versions.js';
import { qualifyingAdmins, runAdminGuards } from './guards.js';
import { directoryWrite, type DirectoryWriteCtx, type OwnerRequest, type StaffRolesDeps } from './write.js';

type StaffCreateInput = z.infer<typeof StaffCreateBody>;
type StaffPatchInput = z.infer<typeof StaffPatchBody>;
type RoleCreateInput = z.infer<typeof RoleCreateBody>;
type RolePatchInput = z.infer<typeof RolePatchBody>;
type MovedReport = { staff_id: string; branch_id: string; lead_staff_id: string | null };

// 00 M8: argon2id m=19456, t=2, p=1.
const ARGON = { memoryCost: 19_456, timeCost: 2, parallelism: 1, algorithm: Algorithm.Argon2id, version: Version.V0x13 };

// §6.1: 7 statements (AD-27); each version built in memory (B23). A foreign `?branch_id` → 404, as 6.8/6.10/6.12 (AD-11 superseded).
export async function listStaff(deps: StaffRolesDeps, tenant: TenantContext, filter: StaffFilter): Promise<StaffWire[]> {
  if ('branchId' in filter && filter.branchId !== undefined) assertBranchAllowed(tenant, filter.branchId);
  const { rows, tenantBranchIds } = await selectStaffWithTenantBranches(new TenantLevelRepository(tenant, deps.pool), filter);
  return rows.map(versioned).flatMap((wire) => {
    const scoped = scopedStaff(tenant, wire, tenantBranchIds);
    return scoped === null ? [] : [scoped];
  });
}

/**
 * Q07-2 (owner ruling 2026-12-13; foundation §3.3): an owner sees only the staff of the token's allowed branches, and of
 * each person only the rows in them. A person in none of them is out of scope (null); a person in no branch at all
 * is seen only by a full-tenant owner (every tenant branch in the token; owner 2026-12-13). The version stays the full
 * record's, so a PATCH checks the same version for every owner.
 */
function scopedStaff<W extends Omit<StaffWire, 'version'>>(tenant: TenantContext, wire: W, tenantBranchIds: readonly string[]): W | null {
  const allowed = (id: string) => tenant.branchIds.includes(id);
  if (wire.branch_ids.length === 0) return tenantBranchIds.every(allowed) ? wire : null;
  if (!wire.branch_ids.some(allowed)) return null;
  return {
    ...wire,
    branch_ids: wire.branch_ids.filter(allowed),
    reports_to: wire.reports_to.filter((r) => allowed(r.branch_id)),
    floors: wire.floors.filter((r) => allowed(r.branch_id)),
    assignments: wire.assignments.filter((r) => allowed(r.branch_id)),
  };
}

// §6.2: directory write script, creating POST (Idempotency-Key). No guard: it only adds (§3.4).
export async function createStaff(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  body: StaffCreateInput,
): Promise<IdempotentResult<{ staff: StaffWire; changed_versions: ChangedVersions }>> {
  return directoryWrite(deps, req, { idempotent: true, body }, async (ctx) => {
    const branchIds = unique(body.branch_ids);
    const roleIds = unique(body.role_ids);
    const reportsTo = body.reports_to ?? [];
    const floors = body.floors ?? [];
    // (1) branches of the tenant
    const known = await selectBranchIds(ctx.repo, branchIds);
    const foreign = body.branch_ids.find((id) => !known.has(id));
    if (foreign !== undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: foreign });
    // (2) roles, §3.2 rule 2
    const roles = await selectRoleStates(ctx.repo, roleIds);
    body.role_ids.forEach((roleId, i) => {
      const role = roles.get(roleId);
      if (role === undefined) throw referenceInvalid(`role_ids.${i}`, 'not_found');
      if (role.archived) throw referenceInvalid(`role_ids.${i}`, 'role_archived');
    });
    // (3) reports_to, floors and assignments, §3.2 rules 5–7
    await checkReportsTo(ctx.repo, branchIds, reportsTo, null);
    await checkFloors(ctx.repo, branchIds, floors);
    const assignments = await checkAssignments(ctx.repo, branchIds, body.assignments ?? [], null, []);
    // (4) B12
    const clash = await firstNameClash(ctx.repo, body.display_name, branchIds, null);
    if (clash !== undefined) throw new DomainError('STAFF_NAME_TAKEN', { display_name: body.display_name, branch_id: clash });
    // (5) write, audit
    const staffId = ctx.deps.ids.next();
    await assignmentBackstop(ctx.client, ctx.repo, staffId, assignments, () => insertStaff(ctx.repo, {
      staffId,
      displayName: body.display_name,
      roleIds,
      branchIds,
      deniedPermissions: unique(body.denied_permissions ?? []),
      reportsTo,
      floors: uniquePairs(floors.flatMap((entry) => entry.floor_ids.map((floor_id) => ({ branch_id: entry.branch_id, floor_id })))),
      assignments,
      now: ctx.deps.clock.branchNow(),
    }));
    const [row] = await selectStaff(ctx.repo, { ids: [staffId] });
    const wire = toStaffWire(row!);
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'staff',
        entityId: staffId,
        branchId: null,
        action: 'create',
        before: null,
        after: wire,
      },
      ctx.deps,
    );
    const changed_versions = await ctx.changed.resolve(ctx, { staffId });
    return { body: { staff: withVersion(wire, staffVersion(wire)), changed_versions }, bump: true };
  });
}

// §6.3: hash first, outside the transaction; then the directory write script. Never a no-op (a new salt
// ends the person's hub sessions, M50); the version is unchanged (the PIN is not in its input, B23).
export async function setPin(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  staffId: string,
  body: z.infer<typeof PinBody>,
): Promise<{ staff: StaffWire; changed_versions: ChangedVersions }> {
  const pinHash = await hash(body.pin, ARGON);
  const out = await directoryWrite(deps, req, { idempotent: false }, async (ctx) => {
    const target = (await lockStaff(ctx.repo, [staffId])).get(staffId);
    if (target === undefined || !target.is_active) throw new DomainError('STAFF_NOT_FOUND', { staff_id: staffId });
    const { rows: [before], tenantBranchIds } = await selectStaffWithTenantBranches(ctx.repo, { ids: [staffId] });
    // Q07-2: no Reset PIN for a person outside the token's branches (as if there were no such person)
    if (scopedStaff(req.tenant, toStaffWire(before!), tenantBranchIds) === null) throw new DomainError('STAFF_NOT_FOUND', { staff_id: staffId });
    const now = ctx.deps.clock.branchNow();
    await updatePin(ctx.repo, staffId, pinHash, now);
    const wire = toStaffWire({ ...before!, has_pin: true, pin_set_at: now });
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'staff',
        entityId: staffId,
        branchId: null,
        action: 'pin_set',
        before: { has_pin: before!.has_pin, pin_set_at: before!.pin_set_at },
        after: { has_pin: true, pin_set_at: now },
      },
      ctx.deps,
    );
    const changed_versions = await ctx.changed.resolve(ctx, { staffId });
    return { body: { staff: scopedStaff(req.tenant, withVersion(wire, staffVersion(wire)), tenantBranchIds)!, changed_versions }, bump: true };
  });
  return out.body;
}

// §6.4: directory write script with expected_version (B23); rules on the merged row (§3.2 rule 1); branch_ids
// as a diff (§5.1 notes); leaving and a removed branch move the person's reports up (B15) and drop their
// responsibilities there (§3.6); returning re-checks B12; the admin guards (§3.4) compare before and after.
export async function updateStaff(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  staffId: string,
  body: StaffPatchInput,
): Promise<{ staff: StaffWire; moved_reports: MovedReport[]; changed_versions: ChangedVersions }> {
  const out = await directoryWrite(deps, req, { idempotent: false }, async (ctx) => {
    if (!(await lockStaff(ctx.repo, [staffId])).has(staffId)) throw new DomainError('STAFF_NOT_FOUND', { staff_id: staffId });
    const [stored] = await selectStaff(ctx.repo, { ids: [staffId] });
    const before = toStaffWire(stored!);
    const storedVersion = staffVersion(before);
    ctx.deps.testHooks?.onVersionCompare?.('staff', staffId, storedVersion);
    if (body.expected_version !== storedVersion) throw new DomainError('CONFIG_STALE', { entity: 'staff', id: staffId });

    const now = ctx.deps.clock.branchNow();
    const isActive = body.is_active ?? before.is_active;
    const leaving = before.is_active && !isActive;
    const returning = !before.is_active && isActive;
    const branchIds = body.branch_ids === undefined ? before.branch_ids : unique(body.branch_ids);
    const removed = before.branch_ids.filter((id) => !branchIds.includes(id));
    const kept = (entry: { branch_id: string }) => branchIds.includes(entry.branch_id);
    // §3.5: a leaver's own lead rows are deleted.
    const reportsTo = leaving ? [] : (body.reports_to ?? before.reports_to.filter(kept));
    const floorPairs =
      body.floors === undefined
        ? before.floors.filter(kept).flatMap((entry) => entry.floor_ids.map((floor_id) => ({ branch_id: entry.branch_id, floor_id })))
        : uniquePairs(body.floors.flatMap((entry) => entry.floor_ids.map((floor_id) => ({ branch_id: entry.branch_id, floor_id }))));
    // AD-23: each sent entry replaces that branch; unsent branches keep theirs (a removed branch takes its rows with
    // it, a leaver frees all, §3.2 rule 7). AD-29: a person who is not active after the PATCH holds none, so the
    // entries sent on the PATCH that marks them as left, or on any PATCH of a left person, are ignored (as reports_to,
    // AD-15).
    const sentAssignments = isActive ? (body.assignments ?? []) : [];
    const sentBranches = new Set(sentAssignments.map((entry) => entry.branch_id));
    const assignments = !isActive
      ? []
      : [...before.assignments.filter((entry) => kept(entry) && !sentBranches.has(entry.branch_id)), ...sentAssignments];
    const merged = toStaffWire({
      ...stored!,
      display_name: body.display_name ?? before.display_name,
      role_ids: body.role_ids === undefined ? before.role_ids : unique(body.role_ids),
      branch_ids: branchIds,
      denied_permissions: body.denied_permissions === undefined ? before.denied_permissions : unique(body.denied_permissions),
      reports_to: reportsTo,
      floors: groupFloors(floorPairs),
      assignments,
      is_active: isActive,
      left_at: leaving ? now : returning ? null : stored!.left_at,
    });
    const noop = { staff: withVersion(before, storedVersion), moved_reports: [], changed_versions: emptyChanged() };
    if (staffVersion(merged) === storedVersion) return { body: noop, bump: false };
    // Review 2 N3: before the guards, so the answer is the same with or without a second admin.
    if (leaving && (await isLinkedToOwner(ctx.repo, staffId))) throw new DomainError('STAFF_LINKED_TO_OWNER', { staff_id: staffId });
    const adminsBefore = await qualifyingAdmins(ctx.repo);

    // Rules on the merged row (§6.2 rules 1–4, §3.2).
    if (body.branch_ids !== undefined) {
      const known = await selectBranchIds(ctx.repo, branchIds);
      const foreign = body.branch_ids.find((id) => !known.has(id));
      if (foreign !== undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: foreign });
    }
    const roles = await selectRoleStates(ctx.repo, merged.role_ids);
    if (body.role_ids !== undefined) {
      body.role_ids.forEach((roleId, i) => {
        const role = roles.get(roleId);
        if (role === undefined) throw referenceInvalid(`role_ids.${i}`, 'not_found');
        if (role.archived) throw referenceInvalid(`role_ids.${i}`, 'role_archived');
      });
    } else if (merged.is_active && !merged.role_ids.some((roleId) => roles.get(roleId)?.archived === false)) {
      throw referenceInvalid('role_ids', 'role_archived');
    }
    if (body.reports_to !== undefined && !leaving) await checkReportsTo(ctx.repo, branchIds, body.reports_to, staffId);
    if (body.floors !== undefined) await checkFloors(ctx.repo, branchIds, body.floors);
    const assignmentRows = await checkAssignments(ctx.repo, branchIds, sentAssignments, staffId, before.assignments);
    const added = branchIds.filter((id) => !before.branch_ids.includes(id));
    if (merged.is_active && (returning || merged.display_name !== before.display_name || added.length > 0)) {
      const clash = await firstNameClash(ctx.repo, merged.display_name, merged.branch_ids, staffId);
      if (clash !== undefined) throw new DomainError('STAFF_NAME_TAKEN', { display_name: merged.display_name, branch_id: clash });
    }

    // Write.
    await updateStaffRow(ctx.repo, staffId, { displayName: merged.display_name, isActive, leftAt: merged.left_at, now });
    // B15 before the branch rows go (a report's lead row references the person's staff_branches row).
    const movedAt = leaving ? before.branch_ids : removed;
    const moved: MovedReport[] = (await selectReports(ctx.repo, staffId, movedAt)).map((report) => ({
      staff_id: report.staff_id,
      branch_id: report.branch_id,
      lead_staff_id: before.reports_to.find((entry) => entry.branch_id === report.branch_id)?.lead_staff_id ?? null,
    }));
    for (const move of moved) await setLead(ctx.repo, move.branch_id, move.staff_id, move.lead_staff_id);
    const setsBefore =
      leaving || removed.length > 0 ? await cascadedSets(ctx, 'staff', staffId, leaving ? null : removed) : new Map<string, ResponsibilityWire[]>();
    if (leaving || removed.length > 0) {
      const sets = await deleteStaffResponsibilities(ctx.repo, staffId, leaving ? null : removed);
      sets.forEach((branchId) => ctx.changed.responsibilities(branchId));
    }
    await removeBranches(ctx.repo, staffId, removed);
    await addBranches(ctx.repo, staffId, added);
    await removeRoles(ctx.repo, staffId, before.role_ids.filter((id) => !merged.role_ids.includes(id)));
    await addRoles(ctx.repo, staffId, merged.role_ids.filter((id) => !before.role_ids.includes(id)));
    if (body.denied_permissions !== undefined) await replaceDenials(ctx.repo, staffId, merged.denied_permissions);
    if (body.reports_to !== undefined || leaving) await replaceLeads(ctx.repo, staffId, merged.reports_to);
    if (body.floors !== undefined) await replaceFloors(ctx.repo, staffId, floorPairs);
    if (leaving) await deleteAssignments(ctx.repo, staffId);
    else {
      await assignmentBackstop(ctx.client, ctx.repo, staffId, assignmentRows, () =>
        replaceAssignments(ctx.repo, staffId, [...sentBranches], assignmentRows),
      );
    }

    runAdminGuards(adminsBefore, await qualifyingAdmins(ctx.repo), ctx.ownerStaffId);

    const [row] = await selectStaff(ctx.repo, { ids: [staffId] });
    const after = toStaffWire(row!);
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'staff',
        entityId: staffId,
        branchId: null,
        action: leaving ? 'left' : returning ? 'returned' : 'update',
        before,
        after,
      },
      ctx.deps,
    );
    for (const move of moved) {
      await writeConfigAudit(
        ctx.repo,
        {
          actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
          entity: 'staff',
          entityId: move.staff_id,
          branchId: move.branch_id,
          action: 'reports_to_reassigned',
          before: { branch_id: move.branch_id, lead_staff_id: staffId },
          after: { branch_id: move.branch_id, lead_staff_id: move.lead_staff_id },
        },
        ctx.deps,
      );
      ctx.changed.staff(move.staff_id);
    }
    await auditCascadedSets(ctx, setsBefore);
    const changed_versions = await ctx.changed.resolve(ctx, { staffId });
    return { body: { staff: withVersion(after, staffVersion(after)), moved_reports: moved, changed_versions }, bump: true };
  });
  return out.body;
}

// §6.5: 4 statements; each version built in memory (B23).
export async function listRoles(deps: StaffRolesDeps, tenant: TenantContext, filter: RoleFilter): Promise<RoleWire[]> {
  const rows = await selectRoles(new TenantLevelRepository(tenant, deps.pool), filter);
  return rows.map(versionedRole);
}

// §6.6: directory write script, creating POST (Idempotency-Key); the B8 check is in the script.
export async function createRole(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  body: RoleCreateInput,
): Promise<IdempotentResult<{ role: RoleWire; changed_versions: ChangedVersions }>> {
  return directoryWrite(deps, req, { idempotent: true, body }, async (ctx) => {
    const grants = await checkGrants(ctx.repo, body.grants);
    if (await roleNameTaken(ctx.repo, body.name, null)) throw new DomainError('CONFIG_NAME_TAKEN', { entity: 'role', name: body.name });
    const roleId = ctx.deps.ids.next();
    await insertRole(ctx.repo, { roleId, name: body.name, idleMs: body.idle_minutes * 60_000 });
    await insertGrants(ctx.repo, roleId, grants);
    const [row] = await selectRoles(ctx.repo, { ids: [roleId] });
    const wire = toRoleWire(row!);
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'role',
        entityId: roleId,
        branchId: null,
        action: 'create',
        before: null,
        after: auditedRole(wire),
      },
      ctx.deps,
    );
    const changed_versions = await ctx.changed.resolve(ctx);
    return { body: { role: withVersion(wire, roleVersion(wire)), changed_versions }, bump: true };
  });
}

// §6.7: directory write script with expected_version (B23); rules as §6.6 on the sent fields; grants replace
// the stored list with the dual-written approver (B22); default_key is kept. `archived` per B14: refused while
// an active person holds only this role or another active role lists it as approver; else it comes off every
// holder with its responsibilities. Restore re-checks the name. The admin guards (§3.4) compare before and after.
export async function updateRole(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  roleId: string,
  body: RolePatchInput,
): Promise<{ role: RoleWire; changed_versions: ChangedVersions }> {
  const out = await directoryWrite(deps, req, { idempotent: false }, async (ctx) => {
    if (!(await lockRoles(ctx.repo, [roleId])).has(roleId)) throw new DomainError('ROLE_NOT_FOUND', { role_id: roleId });
    const [stored] = await selectRoles(ctx.repo, { ids: [roleId] });
    const before = toRoleWire(stored!);
    const storedVersion = roleVersion(before);
    ctx.deps.testHooks?.onVersionCompare?.('role', roleId, storedVersion);
    if (body.expected_version !== storedVersion) throw new DomainError('CONFIG_STALE', { entity: 'role', id: roleId });

    const now = ctx.deps.clock.branchNow();
    const wasArchived = stored!.archived_at !== null;
    const archiving = body.archived === true && !wasArchived;
    const restoring = body.archived === false && wasArchived;
    // R-2: a restore re-checks the stored grants as §6.6 (an approver may have been archived meanwhile).
    const grants =
      body.grants !== undefined
        ? await checkGrants(ctx.repo, body.grants, roleId)
        : restoring
          ? await checkGrants(ctx.repo, before.grants, roleId)
          : before.grants;
    const merged = toRoleWire({
      ...stored!,
      name: body.name ?? before.name,
      session_idle_ttl_ms: body.idle_minutes === undefined ? stored!.session_idle_ttl_ms : body.idle_minutes * 60_000,
      archived_at: archiving ? now : restoring ? null : stored!.archived_at,
      grants,
    });
    if (roleVersion(merged) === storedVersion) {
      return { body: { role: withVersion(before, storedVersion), changed_versions: emptyChanged() }, bump: false };
    }
    const adminsBefore = await qualifyingAdmins(ctx.repo);
    if (merged.archived_at === null && (merged.name !== before.name || restoring) && (await roleNameTaken(ctx.repo, merged.name, roleId))) {
      throw new DomainError('CONFIG_NAME_TAKEN', { entity: 'role', name: merged.name });
    }
    if (archiving) {
      const usedBy = await roleUsedBy(ctx.repo, roleId);
      if (usedBy.staff.length > 0) {
        throw new DomainError('CONFIG_IN_USE', { entity: 'role', id: roleId, used_by: { entity: 'staff', ids: usedBy.staff } });
      }
      if (usedBy.roles.length > 0) {
        throw new DomainError('CONFIG_IN_USE', { entity: 'role', id: roleId, used_by: { entity: 'role', ids: usedBy.roles } });
      }
    }

    await updateRoleRow(ctx.repo, roleId, { name: merged.name, idleMs: merged.idle_minutes * 60_000 });
    if (body.grants !== undefined) await replaceGrants(ctx.repo, roleId, grants);
    // §6 "one row per changed entity": each holder the archive takes the role off gets its own `staff` row.
    const holderIds = archiving ? await selectRoleHolders(ctx.repo, roleId) : [];
    const holdersBefore = holderIds.length === 0 ? [] : (await selectStaff(ctx.repo, { ids: holderIds })).map(toStaffWire);
    const setsBefore = archiving ? await cascadedSets(ctx, 'role', roleId, null) : new Map<string, ResponsibilityWire[]>();
    if (archiving || restoring) {
      const removed = await setRoleArchived(ctx.repo, roleId, merged.archived_at);
      removed.holders.forEach((staffId) => ctx.changed.staff(staffId));
      removed.branches.forEach((branchId) => ctx.changed.responsibilities(branchId));
    }

    runAdminGuards(adminsBefore, await qualifyingAdmins(ctx.repo), ctx.ownerStaffId);

    const [row] = await selectRoles(ctx.repo, { ids: [roleId] });
    const after = toRoleWire(row!);
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'role',
        entityId: roleId,
        branchId: null,
        action: archiving ? 'archive' : restoring ? 'restore' : 'update',
        before: auditedRole(before),
        after: auditedRole(after),
      },
      ctx.deps,
    );
    const holdersAfter = holderIds.length === 0 ? [] : (await selectStaff(ctx.repo, { ids: holderIds })).map(toStaffWire);
    for (const holder of holdersAfter) {
      await writeConfigAudit(
        ctx.repo,
        {
          actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
          entity: 'staff',
          entityId: holder.staff_id,
          branchId: null,
          action: 'update',
          before: holdersBefore.find((wire) => wire.staff_id === holder.staff_id)!,
          after: holder,
        },
        ctx.deps,
      );
    }
    await auditCascadedSets(ctx, setsBefore);
    const changed_versions = await ctx.changed.resolve(ctx);
    return { body: { role: withVersion(after, roleVersion(after)), changed_versions }, bump: true };
  });
  return out.body;
}

// §6.9: its own script, no version bump (the hub shows its provisioned name): BEGIN → B8 → branch row FOR UPDATE
// (404) → no-op → UPDATE → 23505 on branches_name → 409 CONFIG_NAME_TAKEN → audit branch / update → COMMIT.
export async function renameBranch(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  branchId: string,
  body: z.infer<typeof BranchRenameBody>,
): Promise<{ branch: BranchWire }> {
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    const owner = await selectOwner(repo, req.ownerUserId);
    if (owner === undefined || !owner.covers_every_branch) throw new DomainError('PERMISSION_DENIED', { reason: 'tenant_wide_write' });
    const before = await lockAndSelectBranchWire(repo, branchId);
    if (before === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
    if (before.name === body.name) return { branch: before };
    try {
      await updateBranchName(repo, branchId, body.name);
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string };
      if (pgError.code === '23505' && pgError.constraint === 'branches_name') {
        throw new DomainError('CONFIG_NAME_TAKEN', { entity: 'branch', name: body.name });
      }
      throw error;
    }
    await writeConfigAudit(
      repo,
      {
        actor: { kind: 'owner', ownerUserId: req.ownerUserId },
        entity: 'branch',
        entityId: branchId,
        branchId,
        action: 'update',
        before: { name: before.name },
        after: { name: body.name },
      },
      deps,
    );
    return { branch: { ...before, name: body.name } };
  });
}

// §6.10 GET: the path branch among the owner's (no statement), then 1 statement.
export async function getBranchSettings(deps: StaffRolesDeps, tenant: TenantContext, branchId: string): Promise<{ branch: BranchWire }> {
  assertBranchAllowed(tenant, branchId);
  const branch = await selectBranchWire(new TenantLevelRepository(tenant, deps.pool), branchId);
  if (branch === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return { branch };
}

// §6.12: read-only, 3 statements; roots are the active staff at the branch with no lead there (or whose lead is
// not an active member of it), members are direct reports, both ordered by lower(display_name). Loops are
// refused on write (§3.5), so the depth is bounded.
export async function getTeamTree(
  deps: StaffRolesDeps,
  tenant: TenantContext,
  branchId: string,
): Promise<{ branch_id: string; roots: TeamNode[] }> {
  assertBranchAllowed(tenant, branchId);
  const rows = await selectTeamTreeRows(new TenantLevelRepository(tenant, deps.pool), branchId);
  const nodes = new Map<string, TeamNode>(
    rows.people.map((row) => [row.staff_id, { staff_id: row.staff_id, display_name: row.display_name, has_pin: row.has_pin, role_ids: [], members: [] }]),
  );
  for (const row of rows.roles) nodes.get(row.staff_id)?.role_ids.push(row.role_id);
  for (const node of nodes.values()) node.role_ids.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const leadOf = new Map(rows.leads.map((row) => [row.staff_id, row.lead_staff_id]));
  const roots: TeamNode[] = [];
  for (const node of nodes.values()) {
    const lead = nodes.get(leadOf.get(node.staff_id) ?? '');
    (lead === undefined ? roots : lead.members).push(node);
  }
  return { branch_id: branchId, roots };
}

// ⚠️ Changed by 08c (01b v1.18 row B-1; 08 C9): the comp chips' kinds, index-aligned with the chips, in three shapes.
// chips + kinds → as sent, lengths must match; chips alone → each label keeps the kind of the stored label it matches
// (trim + lower case, first match), a new label takes 'other'; kinds alone → its length must be the stored chips'.
// The stored row is the branch wire already read under the lock (it carries both arrays), so no extra statement.
// A mismatch → 400 VALIDATION_FAILED at comp_reason_chip_kinds, before any write.
function chipKindsOf(
  before: BranchSettings,
  changes: Partial<Pick<BranchSettings, 'comp_reason_chips' | 'comp_reason_chip_kinds'>>,
): Pick<BranchSettings, 'comp_reason_chip_kinds'> | Record<string, never> {
  const { comp_reason_chips: chips, comp_reason_chip_kinds: kinds } = changes;
  const mismatch = (message: string) => new DomainError('VALIDATION_FAILED', { issues: [{ path: 'comp_reason_chip_kinds', message }] });
  if (kinds !== undefined) {
    const against = chips ?? before.comp_reason_chips;
    if (kinds.length !== against.length) throw mismatch(`comp_reason_chip_kinds must have one kind per chip (${against.length})`);
    return { comp_reason_chip_kinds: kinds };
  }
  if (chips === undefined) return {};
  const norm = (label: string) => label.trim().toLowerCase();
  const storedKinds = before.comp_reason_chip_kinds;
  return {
    comp_reason_chip_kinds: chips.map((label) => {
      const i = before.comp_reason_chips.findIndex((c) => norm(c) === norm(label));
      return i < 0 ? 'other' : (storedKinds[i] ?? 'other');
    }),
  };
}

// §6.10 PATCH: 01a's common write script plus B8: lock the branch row, then read it → expected_version (v1.5 B-6, B23) → merge →
// stale > gap (B16, 01a S33) → no-op → update both rows → audit branch_settings / update → bumpConfigVersion for
// this branch only. 7 statements on a write, 3 on a no-op or a stale version.
export async function patchBranchSettings(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  branchId: string,
  body: z.infer<typeof BranchSettingsPatchBody>,
): Promise<{ branch: BranchWire }> {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    const owner = await selectOwner(repo, req.ownerUserId);
    if (owner === undefined || !owner.covers_every_branch) throw new DomainError('PERMISSION_DENIED', { reason: 'tenant_wide_write' });
    const stored = await lockAndSelectBranchWire(repo, branchId);
    if (stored === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
    const { expected_version: expectedVersion, ...changes } = body;
    if (expectedVersion !== stored.version) throw new DomainError('CONFIG_STALE', { entity: 'branch_settings', id: branchId });
    const before = toBranchSettings(stored);
    const after = toBranchSettings({ ...before, ...changes, ...chipKindsOf(before, changes) });
    if (after.day_stale_after_hours <= after.day_min_gap_hours) {
      throw new DomainError('VALIDATION_FAILED', {
        issues: [{ path: 'day_min_gap_hours', message: 'day_min_gap_hours must be less than day_stale_after_hours' }],
      });
    }
    // The version input is every setting, so no field can be left out of the no-op rule.
    const version = branchSettingsVersion(branchId, after);
    if (version === stored.version) return { branch: stored };
    await updateBranchSettings(repo, branchId, after);
    await updateBranchEngineSettings(repo, branchId, after, deps.clock.branchNow());
    if (after.dish_late_pct !== before.dish_late_pct) await writeBranchLatePct(repo, branchId, after.dish_late_pct, deps.clock.branchNow()); // 23 E-12
    await writeConfigAudit(
      repo,
      {
        actor: { kind: 'owner', ownerUserId: req.ownerUserId },
        entity: 'branch_settings',
        entityId: branchId,
        branchId,
        action: 'update',
        before,
        after,
      },
      deps,
    );
    await deps.testHooks?.beforeBump?.();
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return { branch: { ...stored, ...after, version } };
  });
}

type ResponsibilitySet = { responsibilities: ResponsibilityWire[]; version: string };

// §6.8 GET: 1 statement; active stations only, built by the one builder (B23). The path branch is checked
// against the tenant's branches without a statement, as 01a's branch GETs do.
export async function getResponsibilities(deps: StaffRolesDeps, tenant: TenantContext, branchId: string): Promise<ResponsibilitySet> {
  assertBranchAllowed(tenant, branchId);
  const set = toResponsibilitySet(branchId, await selectActiveResponsibilities(new TenantLevelRepository(tenant, deps.pool), branchId));
  return { responsibilities: set, version: responsibilitySetVersion(branchId, set) };
}

// §6.8 PUT: directory write script; after the tenant lock the stored set is read with the GET's statement and
// compared (B23); rules §3.6; only the active stations' rows are replaced; one audit row; no-op rule.
export async function putResponsibilities(
  deps: StaffRolesDeps,
  req: OwnerRequest,
  branchId: string,
  body: z.infer<typeof ResponsibilitiesPutBody>,
): Promise<ResponsibilitySet & { changed_versions: ChangedVersions }> {
  const out = await directoryWrite(deps, req, { idempotent: false }, async (ctx) => {
    if (!(await selectBranchIds(ctx.repo, [branchId])).has(branchId)) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
    const before = toResponsibilitySet(branchId, await selectActiveResponsibilities(ctx.repo, branchId));
    const storedVersion = responsibilitySetVersion(branchId, before);
    ctx.deps.testHooks?.onVersionCompare?.('responsibility', branchId, storedVersion);
    if (body.expected_version !== storedVersion) throw new DomainError('CONFIG_STALE', { entity: 'responsibility', id: branchId });

    // AD-11: lists are sets. Stations with nobody are absent from the stored set (§6.8).
    const merged = toResponsibilitySet(
      branchId,
      body.responsibilities.flatMap((entry) => [
        ...unique(entry.staff_ids).map((id) => row(entry.responsibility, entry.station_id, 'staff', id)),
        ...unique(entry.role_ids).map((id) => row(entry.responsibility, entry.station_id, 'role', id)),
      ]),
    );
    const noop = { responsibilities: before, version: storedVersion, changed_versions: emptyChanged() };
    if (responsibilitySetVersion(branchId, merged) === storedVersion) return { body: noop, bump: false };
    await checkResponsibilities(ctx.repo, branchId, body.responsibilities);

    await replaceResponsibilities(ctx.repo, branchId, merged);
    const after = toResponsibilitySet(branchId, await selectActiveResponsibilities(ctx.repo, branchId));
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'responsibility',
        entityId: branchId,
        branchId,
        action: 'update',
        before,
        after,
      },
      ctx.deps,
    );
    const changed_versions = await ctx.changed.resolve(ctx);
    return { body: { responsibilities: after, version: responsibilitySetVersion(branchId, after), changed_versions }, bump: true };
  });
  return out.body;
}

// §6 (R-1): the active sets (B23 builder) of the branches where a cascade is about to delete the subject's rows.
async function cascadedSets(
  ctx: DirectoryWriteCtx,
  kind: 'staff' | 'role',
  subjectId: string,
  branchIds: string[] | null,
): Promise<Map<string, ResponsibilityWire[]>> {
  return setsByBranch(await selectSubjectBranchRows(ctx.repo, kind, subjectId, branchIds));
}

// §6 "one row per changed entity" (R-1): a `responsibility` / `update` row per branch whose active set the cascade
// changed; a branch that only lost rows at archived stations keeps its active set and gets none.
async function auditCascadedSets(ctx: DirectoryWriteCtx, before: Map<string, ResponsibilityWire[]>): Promise<void> {
  if (before.size === 0) return;
  const branchIds = [...before.keys()].sort();
  const after = setsByBranch(await selectResponsibilityRows(ctx.repo, branchIds));
  for (const branchId of branchIds) {
    const was = before.get(branchId)!;
    const now = after.get(branchId) ?? [];
    if (responsibilitySetVersion(branchId, was) === responsibilitySetVersion(branchId, now)) continue;
    await writeConfigAudit(
      ctx.repo,
      {
        actor: { kind: 'owner', ownerUserId: ctx.ownerUserId },
        entity: 'responsibility',
        entityId: branchId,
        branchId,
        action: 'update',
        before: was,
        after: now,
      },
      ctx.deps,
    );
  }
}

function setsByBranch(rows: (ResponsibilityRow & { branch_id: string })[]): Map<string, ResponsibilityWire[]> {
  const byBranch = new Map<string, ResponsibilityRow[]>();
  for (const r of rows) byBranch.set(r.branch_id, [...(byBranch.get(r.branch_id) ?? []), r]);
  return new Map([...byBranch].map(([branchId, branchRows]) => [branchId, toResponsibilitySet(branchId, branchRows)]));
}

function row(responsibility: ResponsibilityWire['responsibility'], stationId: string, kind: 'staff' | 'role', id: string): ResponsibilityRow {
  return { responsibility, station_id: stationId, subject_kind: kind, subject_id: id, station_archived_at: null };
}

// §3.6: one entry per station and kind (AD-19; B-4 adds the kind), stations of the branch and active, staff
// working there, roles active.
async function checkResponsibilities(repo: TenantLevelRepository, branchId: string, entries: ResponsibilityWire[]): Promise<void> {
  const seen = new Set<string>();
  entries.forEach((entry, i) => {
    const key = JSON.stringify([entry.station_id, entry.responsibility]);
    if (seen.has(key)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `responsibilities.${i}.station_id` });
    seen.add(key);
  });
  const stations = await selectStationStates(repo, entries.map((entry) => entry.station_id));
  entries.forEach((entry, i) => {
    const station = stations.get(entry.station_id);
    if (station === undefined) throw referenceInvalid(`responsibilities.${i}.station_id`, 'not_found');
    if (station.branch_id !== branchId) throw referenceInvalid(`responsibilities.${i}.station_id`, 'wrong_branch');
    if (station.archived) throw referenceInvalid(`responsibilities.${i}.station_id`, 'archived');
  });
  const staffIds = unique(entries.flatMap((entry) => entry.staff_ids));
  const working = staffIds.length === 0 ? new Set<string>() : await selectActiveAtBranch(repo, staffIds);
  entries.forEach((entry, i) => {
    entry.staff_ids.forEach((staffId, j) => {
      if (!working.has(pairKey(branchId, staffId))) throw referenceInvalid(`responsibilities.${i}.staff_ids.${j}`, 'not_at_branch');
    });
  });
  const roleIds = unique(entries.flatMap((entry) => entry.role_ids));
  const roles = roleIds.length === 0 ? new Map<string, { archived: boolean }>() : await selectRoleStates(repo, roleIds);
  entries.forEach((entry, i) => {
    entry.role_ids.forEach((roleId, j) => {
      const role = roles.get(roleId);
      if (role === undefined) throw referenceInvalid(`responsibilities.${i}.role_ids.${j}`, 'not_found');
      if (role.archived) throw referenceInvalid(`responsibilities.${i}.role_ids.${j}`, 'role_archived');
    });
  });
}

// §6.6 rules: one grant per permission; approvers non-empty iff requires_approval (AD-13: `field` only, as
// 01a's reason-less references); approvers active roles of the tenant; scope in the permission's row (§3.3).
// `selfId`: the role being written; it may approve its own grant (§3.3) and counts as active here.
// ⚠️ Changed by 04 (row B-2, G-19), 01b v1.9: an allowed-only permission with requires_approval → grants.N.grant_type,
// runs first, before the duplicate and approver checks, so the field does not depend on the approvers sent.
// ⚠️ Changed by 05 (row B-1), 01b v1.10 §6.6: a role granting close-shift-for-others without manage-own-shift →
// grants.N.permission (N = the close-shift-for-others grant), because the shift commands' registry permission is
// manage-own-shift.
const ALLOWED_ONLY: ReadonlySet<Permission> = new Set(ALLOWED_ONLY_PERMISSIONS);
async function checkGrants(repo: TenantLevelRepository, grants: RoleCreateInput['grants'], selfId?: string): Promise<GrantWire[]> {
  const seen = new Set<string>();
  const ownShift = grants.some((grant) => grant.permission === 'manage-own-shift');
  grants.forEach((grant, i) => {
    // ⚠️ 21 v0.6 R-23 (01b v1.28 CO-1): the device's screen gives it, no role
    if (SCREEN_ONLY_PERMISSIONS.includes(grant.permission)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `grants.${i}.permission` });
    if (grant.grant_type === 'requires_approval' && ALLOWED_ONLY.has(grant.permission)) {
      throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `grants.${i}.grant_type` });
    }
    if (seen.has(grant.permission)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `grants.${i}.permission` });
    seen.add(grant.permission);
    if (grant.permission === 'close-shift-for-others' && !ownShift) {
      throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `grants.${i}.permission` });
    }
    if ((grant.grant_type === 'requires_approval') !== (grant.approver_role_ids.length > 0)) {
      throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `grants.${i}.approver_role_ids` });
    }
    if (!PERMISSION_SCOPES[grant.permission].includes(grant.scope)) throw referenceInvalid(`grants.${i}.scope`, 'scope_not_allowed');
  });
  const approverIds = unique(grants.flatMap((grant) => grant.approver_role_ids));
  const states = approverIds.length === 0 ? new Map<string, { archived: boolean }>() : await selectRoleStates(repo, approverIds);
  grants.forEach((grant, i) => {
    grant.approver_role_ids.forEach((approver, j) => {
      const state = approver === selfId ? { archived: false } : states.get(approver);
      if (state === undefined) throw referenceInvalid(`grants.${i}.approver_role_ids.${j}`, 'not_found');
      if (state.archived) throw referenceInvalid(`grants.${i}.approver_role_ids.${j}`, 'role_archived');
    });
  });
  return grants.map((grant) => ({ ...grant, approver_role_ids: unique(grant.approver_role_ids) }));
}

// §3.2 rule 5, §3.5: one lead per branch, at one of the person's branches, active and working there, and
// no loop. A new person (`staffId` null) has no reports, so their line cannot loop.
async function checkReportsTo(
  repo: TenantLevelRepository,
  branchIds: string[],
  reportsTo: { branch_id: string; lead_staff_id: string }[],
  staffId: string | null,
): Promise<void> {
  const seen = new Set<string>();
  for (const entry of reportsTo) {
    if (seen.has(entry.branch_id)) throw referenceInvalid('reports_to', 'one_lead_per_branch');
    seen.add(entry.branch_id);
  }
  reportsTo.forEach((entry, i) => {
    if (!branchIds.includes(entry.branch_id)) throw referenceInvalid(`reports_to.${i}.branch_id`, 'wrong_branch');
  });
  if (reportsTo.length === 0) return;
  const working = await selectActiveAtBranch(repo, unique(reportsTo.map((entry) => entry.lead_staff_id)));
  reportsTo.forEach((entry, i) => {
    if (!working.has(pairKey(entry.branch_id, entry.lead_staff_id))) {
      throw referenceInvalid(`reports_to.${i}.lead_staff_id`, 'not_at_branch');
    }
  });
  if (staffId === null) return;
  for (const [i, entry] of reportsTo.entries()) {
    if (await leadLineReaches(repo, entry.branch_id, entry.lead_staff_id, staffId)) {
      throw referenceInvalid(`reports_to.${i}.lead_staff_id`, 'loop');
    }
  }
}

// §3.2 rule 6: floors of that branch, not archived at write time.
async function checkFloors(
  repo: TenantLevelRepository,
  branchIds: string[],
  floors: { branch_id: string; floor_ids: string[] }[],
): Promise<void> {
  floors.forEach((entry, i) => {
    if (!branchIds.includes(entry.branch_id)) throw referenceInvalid(`floors.${i}.branch_id`, 'wrong_branch');
  });
  const floorIds = unique(floors.flatMap((entry) => entry.floor_ids));
  if (floorIds.length === 0) return;
  const states = await selectFloorStates(repo, floorIds);
  floors.forEach((entry, i) => {
    entry.floor_ids.forEach((floorId, j) => {
      const floor = states.get(floorId);
      if (floor === undefined) throw referenceInvalid(`floors.${i}.floor_ids.${j}`, 'not_found');
      if (floor.branch_id !== entry.branch_id) throw referenceInvalid(`floors.${i}.floor_ids.${j}`, 'wrong_branch');
      if (floor.archived) throw referenceInvalid(`floors.${i}.floor_ids.${j}`, 'archived');
    });
  });
}

function versioned(row: StaffRow): StaffWire {
  const wire = toStaffWire(row);
  return withVersion(wire, staffVersion(wire));
}

// §6 script: audit rows carry the wire without version and staff_count.
function auditedRole(wire: Omit<RoleWire, 'version'>): Omit<RoleWire, 'version' | 'staff_count'> {
  const { staff_count, ...rest } = wire;
  void staff_count;
  return rest;
}

function versionedRole(row: RoleRow): RoleWire {
  const wire = toRoleWire(row);
  return withVersion(wire, roleVersion(wire));
}

function groupFloors(pairs: { branch_id: string; floor_id: string }[]): { branch_id: string; floor_ids: string[] }[] {
  const byBranch = new Map<string, string[]>();
  for (const pair of pairs) byBranch.set(pair.branch_id, [...(byBranch.get(pair.branch_id) ?? []), pair.floor_id]);
  return [...byBranch.entries()].map(([branch_id, floor_ids]) => ({ branch_id, floor_ids }));
}

function emptyChanged(): ChangedVersions {
  return { staff: [], roles: [], responsibilities: [] };
}

// 01b v1.6 B-2, §3.2 rule 7 (AD-26): per sent entry, the branch is one of the person's; each zone and table is of that
// branch (unknown id → not_found, another branch's → wrong_branch) and active (→ archived), except one the person
// already holds at that branch, which may be re-sent and is kept (AD-31); none is held by another active person in
// the stored rows (→ already_assigned with the holder's staff_id, AD-29). Field `assignments` throughout. The
// holder read runs after the tenant lock (B11), so no other directory write stores a holder before this one commits;
// the unique index staff_assignments_one_person is the backstop. Repeated ids are dropped (sets, C1).
async function checkAssignments(
  repo: TenantLevelRepository,
  branchIds: string[],
  entries: { branch_id: string; zone_ids: string[]; table_ids: string[] }[],
  staffId: string | null,
  held: StaffWire['assignments'],
): Promise<NewStaff['assignments']> {
  const holds = (row: NewStaff['assignments'][number]) =>
    held.some(
      (entry) =>
        entry.branch_id === row.branch_id && (row.subject_kind === 'zone' ? entry.zone_ids : entry.table_ids).includes(row.subject_id),
    );
  for (const entry of entries) {
    if (!branchIds.includes(entry.branch_id)) throw referenceInvalid('assignments', 'wrong_branch');
  }
  const rows: NewStaff['assignments'] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    for (const [kind, ids] of [['zone', entry.zone_ids], ['table', entry.table_ids]] as const) {
      for (const id of ids) {
        const key = JSON.stringify([entry.branch_id, kind, id]);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ branch_id: entry.branch_id, subject_kind: kind, subject_id: id });
      }
    }
  }
  if (rows.length === 0) return rows;
  const subjects = await selectAssignmentSubjects(
    repo,
    unique(rows.filter((row) => row.subject_kind === 'zone').map((row) => row.subject_id)),
    unique(rows.filter((row) => row.subject_kind === 'table').map((row) => row.subject_id)),
  );
  for (const row of rows) {
    const found = subjects.filter((subject) => subject.subject_kind === row.subject_kind && subject.subject_id === row.subject_id);
    if (found.length === 0) throw referenceInvalid('assignments', 'not_found');
    const here = found.find((subject) => subject.branch_id === row.branch_id);
    if (here === undefined) throw referenceInvalid('assignments', 'wrong_branch');
    if (here.archived && !holds(row)) throw referenceInvalid('assignments', 'archived');
  }
  const holders = await selectAssignmentHolders(repo, staffId, rows);
  for (const row of rows) {
    const holder = holders.find(
      (h) => h.branch_id === row.branch_id && h.subject_kind === row.subject_kind && h.subject_id === row.subject_id,
    );
    if (holder !== undefined) {
      throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'assignments', reason: 'already_assigned', staff_id: holder.staff_id });
    }
  }
  return rows;
}

function referenceInvalid(field: string, reason: string): DomainError {
  return new DomainError('CONFIG_REFERENCE_INVALID', { field, reason });
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

// AD-11: lists are sets, so one (branch, floor) pair even when a branch repeats across `floors` entries.
function uniquePairs(rows: { branch_id: string; floor_id: string }[]): { branch_id: string; floor_id: string }[] {
  return [...new Map(rows.map((row) => [pairKey(row.branch_id, row.floor_id), row])).values()];
}
