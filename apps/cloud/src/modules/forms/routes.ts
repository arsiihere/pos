import { DomainError } from '@pos/domain';
import { BranchFormsResponse, FormDayResponse, FormDaysQuery, FormDaysResponse, PutBranchFormsBody } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import { readFormDay, readFormDays } from './days.js';
import { putForms, readForms, type FormsDeps } from './service.js';

const FORMS = '/v1/admin/branches/:branch_id/forms';
const DAYS = '/v1/admin/form-days';
const DAY = '/v1/admin/form-days/:business_day_id';
const Branch = z.object({ branch_id: z.string().min(1) });

// 17 v0.4 §6: owner routes (JWT, tenant guard; the branch is checked before any statement). The PUT sends all forms with
// their version, so it needs no Idempotency-Key (as 15 O-1).
export function registerFormRoutes(app: FastifyInstance, deps: FormsDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const config = { tenantScope: 'jwt' } as const;

  routes.get(FORMS, { config, schema: { params: Branch, response: { 200: BranchFormsResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${FORMS}`);
    return reply.send({ data: await readForms(deps, ownerRequest(app, request).tenant, request.params.branch_id) });
  });
  routes.put(FORMS, { config, schema: { params: Branch, body: PutBranchFormsBody, response: { 200: BranchFormsResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`PUT ${FORMS}`);
    return reply.send({ data: await putForms(deps, ownerRequest(app, request), request.params.branch_id, request.body) });
  });
  routes.get(DAYS, { config, schema: { querystring: FormDaysQuery, response: { 200: FormDaysResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${DAYS}`);
    return reply.send({ data: await readFormDays(deps, ownerRequest(app, request).tenant, request.query.branch_id) });
  });
  routes.get(DAY, { config, schema: { params: z.object({ business_day_id: z.string().min(1) }), querystring: FormDaysQuery, response: { 200: FormDayResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${DAY}`);
    return reply.send({ data: await readFormDay(deps, ownerRequest(app, request).tenant, request.query.branch_id, request.params.business_day_id) });
  });
}

// The tenant guard has verified the JWT; its `sub` is the audit actor (01a S26).
function ownerRequest(app: FastifyInstance, request: FastifyRequest): { tenant: TenantContext; ownerUserId: string } {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
  if (request.tenant === undefined || token === undefined) throw new DomainError('JWT_INVALID');
  return { tenant: request.tenant, ownerUserId: app.jwt.verify(token).sub };
}
