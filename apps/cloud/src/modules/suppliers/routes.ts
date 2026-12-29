import { DomainError } from '@pos/domain';
import {
  CreateOwnerSupplierBody,
  OwnerLoweredQuery,
  OwnerLoweredResponse,
  OwnerStatementQuery,
  OwnerStatementResponse,
  OwnerSupplierResponse,
  OwnerSuppliersQuery,
  OwnerSuppliersResponse,
  PatchOwnerSupplierBody,
} from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { sendIdempotent } from '../../lib/idempotency.js';
import type { OwnerRequest } from '../restaurant/service.js';
import { createSupplier, patchSupplier, readLowered, readStatement, readSuppliers, type SupplierDeps } from './service.js';

const SupplierParams = z.object({ supplier_id: z.string().min(1).max(64) });

// 14 v0.3 §3.8: owner routes (JWT, tenant guard; the branch is checked before any statement).
export function registerSupplierRoutes(app: FastifyInstance, deps: SupplierDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get('/v1/admin/suppliers', { config: { tenantScope: 'jwt' }, schema: { querystring: OwnerSuppliersQuery, response: { 200: OwnerSuppliersResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/suppliers');
    return reply.send({ data: await readSuppliers(deps, tenantOf(request), request.query.branch_id) });
  });
  routes.get('/v1/admin/suppliers/statement', { config: { tenantScope: 'jwt' }, schema: { querystring: OwnerStatementQuery, response: { 200: OwnerStatementResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/suppliers/statement');
    return reply.send({ data: await readStatement(deps, tenantOf(request), request.query) });
  });
  routes.get('/v1/admin/suppliers/lowered', { config: { tenantScope: 'jwt' }, schema: { querystring: OwnerLoweredQuery, response: { 200: OwnerLoweredResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.('GET /v1/admin/suppliers/lowered');
    return reply.send({ data: await readLowered(deps, tenantOf(request), request.query) });
  });
  routes.post('/v1/admin/suppliers', { config: { tenantScope: 'jwt' }, schema: { body: CreateOwnerSupplierBody, response: { 201: OwnerSupplierResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.('POST /v1/admin/suppliers');
    return sendIdempotent(reply, await createSupplier(deps, ownerRequest(app, request), request.body));
  });
  routes.patch(
    '/v1/admin/suppliers/:supplier_id',
    { config: { tenantScope: 'jwt' }, schema: { params: SupplierParams, body: PatchOwnerSupplierBody, response: { 200: OwnerSupplierResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('PATCH /v1/admin/suppliers/:supplier_id');
      return sendIdempotent(reply, await patchSupplier(deps, ownerRequest(app, request), request.params.supplier_id, request.body));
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
