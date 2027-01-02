import { DomainError } from '@pos/domain';
import { PutRulesBody, PutRulesResponse, RulesQuery, RulesResponse } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { sendIdempotent } from '../../lib/idempotency.js';
import { putRules, readRulesOf, type RulesDeps } from './service.js';

const URL = '/v1/admin/rules';

// 23 v0.2 §3, E-9: owner routes (JWT, tenant guard). One branch needs that branch, "All branches" every branch.
export function registerRulesRoutes(app: FastifyInstance, deps: RulesDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const config = { tenantScope: 'jwt' } as const;

  routes.get(URL, { config, schema: { querystring: RulesQuery, response: { 200: RulesResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${URL}`);
    if (request.tenant === undefined) throw new DomainError('JWT_INVALID');
    return reply.send({ data: await readRulesOf(deps, request.tenant, request.query.branch_id ?? null) });
  });
  routes.put(URL, { config, schema: { body: PutRulesBody, response: { 200: PutRulesResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`PUT ${URL}`);
    const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
    if (request.tenant === undefined || token === undefined) throw new DomainError('JWT_INVALID');
    const header = request.headers['idempotency-key'];
    const result = await putRules(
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
