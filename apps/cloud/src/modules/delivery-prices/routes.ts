import { DomainError } from '@pos/domain';
import { DeliveryPricesQuery, DeliveryPricesResponse, KeepDeliveryPriceBody, KeepDeliveryPriceResponse } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import { keepDeliveryPrice, readDeliveryPrices, type DeliveryPriceDeps } from './service.js';

// 08 v1.4.9 §3.7: owner routes (JWT, tenant guard; the branch is checked before any statement).
export function registerDeliveryPriceRoutes(app: FastifyInstance, deps: DeliveryPriceDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/v1/admin/delivery-prices',
    { config: { tenantScope: 'jwt' }, schema: { querystring: DeliveryPricesQuery, response: { 200: DeliveryPricesResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('GET /v1/admin/delivery-prices');
      const { tenant, ownerUserId } = ownerRequest(app, request);
      return reply.send({ data: await readDeliveryPrices(deps, tenant, ownerUserId, request.query.branch_id) });
    },
  );

  routes.put(
    '/v1/admin/delivery-prices/keep',
    { config: { tenantScope: 'jwt' }, schema: { body: KeepDeliveryPriceBody, response: { 200: KeepDeliveryPriceResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('PUT /v1/admin/delivery-prices/keep');
      return reply.send({ data: await keepDeliveryPrice(deps, ownerRequest(app, request), request.body) });
    },
  );
}

// The tenant guard has verified the JWT; its `sub` is the owner (01a S26).
function ownerRequest(app: FastifyInstance, request: FastifyRequest): { tenant: TenantContext; ownerUserId: string } {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
  if (request.tenant === undefined || token === undefined) throw new DomainError('JWT_INVALID');
  return { tenant: request.tenant, ownerUserId: app.jwt.verify(token).sub };
}
