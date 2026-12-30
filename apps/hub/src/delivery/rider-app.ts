import { DomainError } from '@pos/domain';
import { branchConfig } from '../sync/branch-config-holder.js';

// ⚠️ 12r v0.12 §3.1a (12-Q71): the rider app's own switch. Off, delivery is 12 v1.7's.

/** SW-1: `delivery.rider_app_enabled` of the branch snapshot; absent, or no config yet = off. */
export const riderAppOn = (): boolean => branchConfig()?.delivery?.rider_app_enabled === true;

/** SW-2 */
export function requireRiderApp(): void {
  if (!riderAppOn()) throw new DomainError('RIDER_APP_OFF');
}
