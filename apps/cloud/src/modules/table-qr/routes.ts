import { DomainError } from '@pos/domain';
import { PutTableQrBody, TableQrResponse } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { getTableQr, putTableQr, type TableQrDeps } from './service.js';

// 02q §6.6: owner routes (JWT, tenant guard), as the delivery settings': the PUT carries the whole document.

const BranchIdParams = z.object({ branch_id: z.string().min(1) });
const URL = '/v1/admin/branches/:branch_id/table-qr';

export function registerTableQrRoutes(app: FastifyInstance, deps: TableQrDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const hook = (name: string) => deps.testHooks?.handlerStart?.(name);

  routes.get(URL, { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, response: { 200: TableQrResponse } } }, async (request, reply) => {
    hook(`GET ${URL}`);
    if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
    return reply.send({ data: { table_qr: await getTableQr(deps, request.tenant, request.params.branch_id) } });
  });
  routes.put(URL, { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, body: PutTableQrBody, response: { 200: TableQrResponse } } }, async (request, reply) => {
    hook(`PUT ${URL}`);
    const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
    if (request.tenant === undefined || token === undefined) throw new DomainError('JWT_INVALID');
    return reply.send({ data: { table_qr: await putTableQr(deps, { tenant: request.tenant, ownerUserId: app.jwt.verify(token).sub }, request.params.branch_id, request.body) } });
  });
}
