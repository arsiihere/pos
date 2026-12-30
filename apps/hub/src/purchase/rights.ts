import { DomainError, type Permission } from '@pos/domain';
import type { QueryCtx } from '../queries/registry.js';

/** O-36: any one of `permissions`, allowed; the first is named in the refusal. 0 statements. */
export function requirePurchase(ctx: QueryCtx, permissions: readonly Permission[]): string {
  const staff_id = ctx.session?.staff_id ?? null;
  const grants = permissions.map((p) => (staff_id === null ? 'not_granted' : ctx.directory.resolve(staff_id, p).grant));
  if (staff_id === null || !grants.includes('allowed')) throw new DomainError('PERMISSION_DENIED', { permission: permissions[0], grant: grants[0] });
  return staff_id;
}
