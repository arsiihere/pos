import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../lib/clock.js';
import { deviceProfile } from '../auth/device-profile.js';
import { defineQuery, queryRegistry } from './registry.js';

export function registerStaffRosterQuery(app: FastifyInstance, clock: Clock): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'staff-roster',
      sessionKind: 'device',
      session: 'none',
      deviceTypes: ['tablet', 'cashier_kiosk', 'phone', 'rider'], // 12r v0.9 RP-4: + rider, its own people only
      countsAsActivity: false,
      querySchema: z.object({}),
      handle(ctx) {
        const now = clock.branchNow();
        const locks = ctx.db
          .prepare(`SELECT subject_id, locked_until FROM auth_lockouts WHERE subject_type = 'staff' AND locked_until > ?`)
          .all(now) as Array<{ subject_id: string; locked_until: number }>;
        const lockedUntil = new Map(locks.map((row) => [row.subject_id, row.locked_until]));
        const active = ctx.db
          .prepare(
            `SELECT staff_id FROM staff_sessions
             WHERE device_id = ? AND ended_at IS NULL AND kind = 'staff'
             LIMIT 1`,
          )
          .get(ctx.device?.device_id ?? '') as { staff_id: string } | undefined;
        // 05a §6.6: a `listed` device shows only its people; `everyone` the whole directory. Memory, no statement. A
        // device with no profile (R-1) keeps the pre-05a rule: a phone shows only its owner.
        const profile = deviceProfile(ctx.device?.device_id ?? '');
        const personal = ctx.device?.device_type === 'phone' || ctx.device?.device_type === 'rider';
        const owner = profile === undefined && personal ? ctx.device?.owner_staff_id : undefined;
        const listed = profile?.access === 'listed' ? profile.staff_ids : undefined;
        const staff = ctx.directory
          .list()
          .filter((row) => owner === undefined || row.staff_id === owner)
          .filter((row) => listed === undefined || listed.has(row.staff_id))
          .map((row) => ({
            staff_id: row.staff_id,
            display_name: row.display_name,
            locked_until: lockedUntil.get(row.staff_id) ?? null,
            // 01b §4.3 row 9: from memory, no extra statement.
            responsibilities: ctx.directory.responsibilitiesOf(row.staff_id),
          }))
          .sort((a, b) => a.display_name.localeCompare(b.display_name) || a.staff_id.localeCompare(b.staff_id));
        // 08c G-3 (a) (08 C11, O-2): the no-PIN people for the "Who ate?" picker, ids and names only (never a phone,
        // never lead_staff_id). Not filtered by the 05a device profile or the phone-owner rule: those govern sign-in,
        // and no-PIN people never sign in. Memory, no statement. Never part of `staff`.
        // 12r v0.9 RP-4: a rider phone gets the roster of its own people only, so none of these names.
        const noPinStaff = (ctx.device?.device_type === 'rider' ? [] : ctx.directory.noPinStaff())
          .map((row) => ({ staff_id: row.staff_id, name: row.display_name }))
          .sort((a, b) => a.name.localeCompare(b.name) || a.staff_id.localeCompare(b.staff_id));
        const activeStaff = active === undefined ? undefined : ctx.directory.get(active.staff_id);
        return {
          data: {
            staff,
            active_session:
              active === undefined || activeStaff === undefined
                ? null
                : { staff_id: active.staff_id, display_name: activeStaff.display_name },
            no_pin_staff: noPinStaff,
          },
        };
      },
    }),
  );
}
