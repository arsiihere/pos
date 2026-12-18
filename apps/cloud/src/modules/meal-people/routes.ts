import { DomainError } from '@pos/domain';
import { CreateMealPersonBody, MealPeopleListResponse, MealPersonResponse, PatchMealPersonBody } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sendIdempotent } from '../../lib/idempotency.js';
import type { OwnerRequest } from '../restaurant/service.js';
import { createMealPerson, listMealPeople, patchMealPerson, type MealPeopleDeps } from './service.js';

const MealPersonParams = z.object({ meal_person_id: z.string().min(1) });

// 08 v1.4 Part C §6.8 (C11a): owner routes (JWT, tenant guard). Each route has its ROUTE_CASES entry
// (apps/cloud/test/helpers/route-cases.ts) and is in the cross-tenant sweep (08 Part A AD-3).
export function registerMealPeopleRoutes(app: FastifyInstance, deps: MealPeopleDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/v1/admin/meal-people',
    { config: { tenantScope: 'jwt' }, schema: { response: { 200: MealPeopleListResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('GET /v1/admin/meal-people');
      return reply.send({ data: await listMealPeople(deps, tenantOf(request)) });
    },
  );

  routes.post(
    '/v1/admin/meal-people',
    { config: { tenantScope: 'jwt' }, schema: { body: CreateMealPersonBody, response: { 201: MealPersonResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('POST /v1/admin/meal-people');
      return sendIdempotent(reply, await createMealPerson(deps, ownerRequest(app, request), request.body));
    },
  );

  routes.patch(
    '/v1/admin/meal-people/:meal_person_id',
    { config: { tenantScope: 'jwt' }, schema: { params: MealPersonParams, body: PatchMealPersonBody, response: { 200: MealPersonResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('PATCH /v1/admin/meal-people/:meal_person_id');
      return sendIdempotent(reply, await patchMealPerson(deps, ownerRequest(app, request), request.params.meal_person_id, request.body));
    },
  );
}

function tenantOf(request: FastifyRequest) {
  if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
  return request.tenant;
}

// The tenant guard has verified the JWT; its `sub` is the audit actor (01a S26).
function ownerRequest(app: FastifyInstance, request: FastifyRequest): OwnerRequest {
  const token = bearer(request.headers.authorization);
  if (token === undefined) throw new DomainError('JWT_INVALID');
  const header = request.headers['idempotency-key'];
  return {
    tenant: tenantOf(request),
    ownerUserId: app.jwt.verify(token).sub,
    idempotencyKey: Array.isArray(header) ? header[0] : header,
    method: request.method,
    path: request.url.split('?')[0]!,
    log: request.log,
  };
}

function bearer(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  if (value === undefined) return undefined;
  return /^Bearer\s+(\S+)\s*$/i.exec(value)?.[1];
}
