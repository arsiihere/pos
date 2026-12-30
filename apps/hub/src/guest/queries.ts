import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry } from '../queries/registry.js';
import { callsAt } from './alerts.js';
import { shownName } from './names.js';
import type { GuestService } from './service.js';
import { choosingVisit, membersOf, pausedAt, visitAt } from './visits.js';

/** 02q §6.4 `GET /queries/table-guests?table_id=`: who chooses at a free table, for V-4's question; the phones there and whether they may order (V-11, V-12); what they asked for (B-14). Read when a sheet opens. */
export function registerGuestQueries(app: FastifyInstance, service: GuestService): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'table-guests',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({ table_id: z.string().min(1) }),
      handle(ctx, q) {
        const at = visitAt(ctx.db, q.table_id);
        const party = at === undefined ? null : { visit_id: at.visit_id, items: service.carts.unitsOf(at.visit_id), phones: service.phonesOf(at.visit_id) };
        const paused = pausedAt(ctx.db, q.table_id);
        const calls = callsAt(ctx.db, q.table_id);
        const visit = choosingVisit(ctx.db, q.table_id);
        const members = visit === undefined ? [] : membersOf(ctx.db, visit.visit_id);
        if (visit === undefined || members.length === 0) return { data: { choosing: null, party, paused, calls } };
        return { data: { party, paused, calls, choosing: { visit_id: visit.visit_id, phones: members.length, name: shownName(members[0]!), items: service.sends.of(visit.visit_id)?.lines.reduce((n, l) => n + (l.quantity ?? 1), 0) ?? service.carts.unitsOf(visit.visit_id), sending: service.carts.locked(visit.visit_id) } } };
      },
    }),
  );
}
