import { DomainError } from '@pos/domain';
import { PutTypePricesBody, PutTypePricesResponse, TypePricesResponse } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sendIdempotent } from '../../lib/idempotency.js';
import { putTypePrices, readTypePrices, type TypePriceDeps } from './service.js';

const URL = '/v1/admin/type-prices';

// 20 §4: owner routes (JWT, tenant guard; the branch is checked before any statement), the rights of an item's price at a
// branch (`PUT /v1/admin/menu-items/:item_id/routes/:branch_id`, P-17).
export function registerTypePriceRoutes(app: FastifyInstance, deps: TypePriceDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const config = { tenantScope: 'jwt' } as const;

  routes.get(URL, { config, schema: { querystring: z.object({ branch_id: z.string().min(1) }), response: { 200: TypePricesResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${URL}`);
    if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
    return reply.send({ data: await readTypePrices(deps, request.tenant, request.query.branch_id) });
  });
  routes.put(URL, { config, schema: { body: PutTypePricesBody, response: { 200: PutTypePricesResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`PUT ${URL}`);
    const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
    if (request.tenant === undefined || token === undefined) throw new DomainError('JWT_INVALID');
    const header = request.headers['idempotency-key'];
    const result = await putTypePrices(
      deps,
      {
        tenant: request.tenant,
        ownerUserId: app.jwt.verify(token).sub, // the guard has verified it; the audit's actor (01a S26)
        idempotencyKey: typeof header === 'string' ? header : undefined,
        method: request.method,
        path: URL,
        log: request.log,
      },
      request.body,
    );
    return sendIdempotent(reply, result);
  });
}
