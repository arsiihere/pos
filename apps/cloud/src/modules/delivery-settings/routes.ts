import { DomainError } from '@pos/domain';
import {
  DeliveryAreasBody,
  DeliveryAreasResponse,
  DeliveryChargeItemBody,
  DeliveryChargeItemResponse,
  DeliveryChargeRulesBody,
  DeliveryChargeRulesResponse,
  DeliverySettingsBody,
  DeliverySettingsResponse,
} from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  getDeliveryAreas,
  getDeliveryChargeItem,
  getDeliveryChargeRules,
  getDeliverySettings,
  putDeliveryAreas,
  putDeliveryChargeItem,
  putDeliveryChargeRules,
  putDeliverySettings,
  type DeliverySettingsDeps,
} from './service.js';

// ⚠️ 12 v1.3 row A-1 (01a v2.21), §11 task 2a: owner routes (JWT, tenant guard). Each route has its ROUTE_CASES entry
// (apps/cloud/test/helpers/route-cases.ts) and is in the cross-tenant sweep. PUTs carry the whole document (the 05
// billing PUT pattern: no idempotency key).

const BranchIdParams = z.object({ branch_id: z.string().min(1) });

export function registerDeliverySettingsRoutes(app: FastifyInstance, deps: DeliverySettingsDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const hook = (name: string) => deps.testHooks?.handlerStart?.(name);

  routes.get('/v1/admin/delivery/charge-item', { config: { tenantScope: 'jwt' }, schema: { response: { 200: DeliveryChargeItemResponse } } }, async (request, reply) => {
    hook('GET /v1/admin/delivery/charge-item');
    return reply.send({ data: await getDeliveryChargeItem(deps, tenantOf(request)) });
  });
  routes.put(
    '/v1/admin/delivery/charge-item',
    { config: { tenantScope: 'jwt' }, schema: { body: DeliveryChargeItemBody, response: { 200: DeliveryChargeItemResponse } } },
    async (request, reply) => {
      hook('PUT /v1/admin/delivery/charge-item');
      return reply.send({ data: await putDeliveryChargeItem(deps, ownerRequest(app, request), request.body) });
    },
  );

  const settingsUrl = '/v1/admin/branches/:branch_id/delivery-settings';
  routes.get(settingsUrl, { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, response: { 200: DeliverySettingsResponse } } }, async (request, reply) => {
    hook(`GET ${settingsUrl}`);
    return reply.send({ data: await getDeliverySettings(deps, tenantOf(request), request.params.branch_id) });
  });
  routes.put(
    settingsUrl,
    { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, body: DeliverySettingsBody, response: { 200: DeliverySettingsResponse } } },
    async (request, reply) => {
      hook(`PUT ${settingsUrl}`);
      return reply.send({ data: await putDeliverySettings(deps, ownerRequest(app, request), request.params.branch_id, request.body) });
    },
  );

  const areasUrl = '/v1/admin/branches/:branch_id/delivery-areas';
  routes.get(areasUrl, { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, response: { 200: DeliveryAreasResponse } } }, async (request, reply) => {
    hook(`GET ${areasUrl}`);
    return reply.send({ data: await getDeliveryAreas(deps, tenantOf(request), request.params.branch_id) });
  });
  routes.put(
    areasUrl,
    { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, body: DeliveryAreasBody, response: { 200: DeliveryAreasResponse } } },
    async (request, reply) => {
      hook(`PUT ${areasUrl}`);
      return reply.send({ data: await putDeliveryAreas(deps, ownerRequest(app, request), request.params.branch_id, request.body) });
    },
  );

  const rulesUrl = '/v1/admin/branches/:branch_id/delivery-charge-rules';
  routes.get(rulesUrl, { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, response: { 200: DeliveryChargeRulesResponse } } }, async (request, reply) => {
    hook(`GET ${rulesUrl}`);
    return reply.send({ data: await getDeliveryChargeRules(deps, tenantOf(request), request.params.branch_id) });
  });
  routes.put(
    rulesUrl,
    { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, body: DeliveryChargeRulesBody, response: { 200: DeliveryChargeRulesResponse } } },
    async (request, reply) => {
      hook(`PUT ${rulesUrl}`);
      return reply.send({ data: await putDeliveryChargeRules(deps, ownerRequest(app, request), request.params.branch_id, request.body) });
    },
  );
}

function tenantOf(request: FastifyRequest) {
  if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
  return request.tenant;
}

// The tenant guard has verified the JWT; its `sub` is the audit actor (01a S26).
function ownerRequest(app: FastifyInstance, request: FastifyRequest) {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
  if (token === undefined) throw new DomainError('JWT_INVALID');
  return { tenant: tenantOf(request), ownerUserId: app.jwt.verify(token).sub };
}
