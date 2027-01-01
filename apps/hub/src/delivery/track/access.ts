import { DomainError } from '@pos/domain';
import { showsScreen } from '../../alerts/targets.js';
import type { QueryCtx } from '../../queries/registry.js';

// 12r v0.10 §6.10, §6.11 (12-Q69): who may see where the riders are, and were.

/** `take-order` or `dispatch-delivery`, on a device that shows the Delivery screen. */
export function maySeeRiders(ctx: QueryCtx): boolean {
  const staff = ctx.session?.staff_id ?? null;
  if (staff === null || ctx.device === undefined || !showsScreen(ctx.device.device_id, 'delivery')) return false;
  return (['take-order', 'dispatch-delivery'] as const).some((p) => ctx.directory.resolve(staff, p).grant === 'allowed');
}

export function requireLive(ctx: QueryCtx): void {
  if (!maySeeRiders(ctx)) throw new DomainError('PERMISSION_DENIED', { permission: 'dispatch-delivery' });
}

/** The trails: the same, or `close-shift-for-others` on any staff device. */
export function requireTrail(ctx: QueryCtx): void {
  const staff = ctx.session?.staff_id ?? null;
  if (maySeeRiders(ctx) || (staff !== null && ctx.directory.resolve(staff, 'close-shift-for-others').grant === 'allowed')) return;
  throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others' });
}
