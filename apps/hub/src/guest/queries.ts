import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry } from '../queries/registry.js';
import { shownName } from './names.js';
import type { GuestService } from './service.js';
import { choosingVisit, membersOf } from './visits.js';

/** 02q §6.4 `GET /queries/table-guests?table_id=`: who chooses at a free table, for V-4's question. Read when the seat sheet opens. */
export function registerGuestQueries(app: FastifyInstance, service: GuestService): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'table-guests',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({ table_id: z.string().min(1) }),
      handle(ctx, q) {
        const visit = choosingVisit(ctx.db, q.table_id);
        const members = visit === undefined ? [] : membersOf(ctx.db, visit.visit_id);
        if (visit === undefined || members.length === 0) return { data: { choosing: null } };
        return { data: { choosing: { visit_id: visit.visit_id, phones: members.length, name: shownName(members[0]!), items: service.sends.of(visit.visit_id)?.lines.reduce((n, l) => n + (l.quantity ?? 1), 0) ?? service.carts.unitsOf(visit.visit_id), sending: service.carts.locked(visit.visit_id) } } };
      },
    }),
  );
}
