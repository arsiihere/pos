import { DomainError } from '@pos/domain';
import { PutStockOrderingBody, StockOrderingResponse } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import { putOrdering, readOrdering, type StockOrderingDeps } from './service.js';

const Params = z.object({ stock_item_id: z.string().min(1), branch_id: z.string().min(1) });
const URL = '/v1/admin/stock-items/:stock_item_id/branches/:branch_id/ordering';

// 15 v0.3 O-1, O-3: owner routes (JWT, tenant guard; the branch is checked before any statement). The PUT sends the whole
// row with its version, so it needs no Idempotency-Key (as 01c §6.9).
export function registerStockOrderingRoutes(app: FastifyInstance, deps: StockOrderingDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(URL, { config: { tenantScope: 'jwt' }, schema: { params: Params, response: { 200: StockOrderingResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${URL}`);
    const { stock_item_id, branch_id } = request.params;
    return reply.send({ data: { ordering: await readOrdering(deps, ownerRequest(app, request).tenant, stock_item_id, branch_id) } });
  });

  routes.put(URL, { config: { tenantScope: 'jwt' }, schema: { params: Params, body: PutStockOrderingBody, response: { 200: StockOrderingResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`PUT ${URL}`);
    const { stock_item_id, branch_id } = request.params;
    return reply.send({ data: { ordering: await putOrdering(deps, ownerRequest(app, request), stock_item_id, branch_id, request.body) } });
  });
}

// The tenant guard has verified the JWT; its `sub` is the audit actor (01a S26).
function ownerRequest(app: FastifyInstance, request: FastifyRequest): { tenant: TenantContext; ownerUserId: string } {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
  if (request.tenant === undefined || token === undefined) throw new DomainError('JWT_INVALID');
  return { tenant: request.tenant, ownerUserId: app.jwt.verify(token).sub };
}
