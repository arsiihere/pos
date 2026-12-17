import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DomainError } from '@pos/domain';
import { defineQuery, queryRegistry } from './registry.js';

// ⚠️ 00 v1.21 HP-6 (QA27 #43): the admin pages re-read who is signed in and what they may do with every list load,
// so a role change shows without a reload or a new sign-in. Memory only (the guard's session row + the directory).
export function registerAdminSessionQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'admin-session',
      sessionKind: 'admin',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({}),
      handle(ctx) {
        const staffId = ctx.session?.staff_id ?? null;
        const staff = staffId === null ? undefined : ctx.directory.get(staffId);
        if (staffId === null || staff === undefined) throw new DomainError('PERMISSION_DENIED', { permission: 'access-hub-admin' });
        return {
          data: {
            staff_id: staffId,
            display_name: staff.display_name,
            idle_ttl_ms: ctx.session?.idle_ttl_ms ?? null,
            permissions: ctx.directory.adminPermissions(staffId),
          },
        };
      },
    }),
  );
}
