import { DomainError } from '@pos/domain';
import type { CommandCtx } from '../commands/registry.js';

// ⚠️ 13 v1.1 §3.7 (V-1, V-2), A-6: who sees a customer's contact, and the mask shapes. Memory only (the directory).
// Commands use the branch rule: contact is visible only with `view-customer-contact` allowed at scope `branch`
// (A-6: no one overwrites what they cannot read). The below-branch "phones you typed" view is a read rule (Q1 – Q3).

type DirectoryCtx = Pick<CommandCtx, 'directory'> & { actor: { staffId: string | null } };

/** V-1 at `branch` scope: the full card. */
export function contactVisibleToCaller(ctx: DirectoryCtx): boolean {
  const staffId = ctx.actor.staffId;
  if (staffId === null) return false;
  const r = ctx.directory.resolve(staffId, 'view-customer-contact');
  return r !== null && r.grant === 'allowed' && r.scope === 'branch' && r.masked === undefined;
}

/** A-6, #2, #4, #5, #7, #8: refuse a change the caller could not read. */
export function requireContactVisible(ctx: DirectoryCtx): void {
  if (!contactVisibleToCaller(ctx)) throw new DomainError('PERMISSION_DENIED', { reason: 'contact_masked' });
}

// V-2 mask shapes: `maskName`, `maskPhone`, `maskCard` live in `@pos/domain` (customer-card.ts), shared with the client.
export { maskName, maskPhone } from '@pos/domain';
