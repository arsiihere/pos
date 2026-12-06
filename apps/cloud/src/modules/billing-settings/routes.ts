import { DomainError } from '@pos/domain';
import { BillingSettingsResponse, JurisdictionsQuery, JurisdictionsResponse, PutBillingSettingsBodyShape } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  getBillingSettings,
  getQrImage,
  listJurisdictions,
  putBillingSettings,
  putQrImage,
  QR_IMAGE_TYPES,
  removeQrImage,
  type BillingSettingsDeps,
} from './service.js';

// 05 §4.5 row A-1 (4) (01a v2.6 §6.25, §6.26): owner routes (JWT, tenant guard, 00's password guard). The PUT is a
// branch-level write (bumps that branch, S8); it is not a creating POST, so no idempotency key (01b settings PATCH).

const BranchIdParams = z.object({ branch_id: z.string().min(1) });
// ⚠️ 05 v1.0.41 DB-1 / 01a v2.13 BD-2: the QR image routes
const QrParams = z.object({ branch_id: z.string().min(1), mode_id: z.string().min(1) });
const QrBody = z.object({ content_type: z.enum(QR_IMAGE_TYPES), data_base64: z.string().min(1) }).strict();
const QrResponse = z.object({
  data: z.object({ qr_image: z.object({ mode_id: z.string(), sha256: z.string(), content_type: z.enum(QR_IMAGE_TYPES), size_bytes: z.number().int() }) }),
});

export function registerBillingSettingsRoutes(app: FastifyInstance, deps: BillingSettingsDeps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/v1/admin/branches/:branch_id/billing',
    { config: { tenantScope: 'jwt' }, schema: { params: BranchIdParams, response: { 200: BillingSettingsResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('GET /v1/admin/branches/:branch_id/billing');
      return reply.send({ data: await getBillingSettings(deps, tenantOf(request), request.params.branch_id) });
    },
  );

  routes.put(
    '/v1/admin/branches/:branch_id/billing',
    {
      config: { tenantScope: 'jwt' },
      schema: { params: BranchIdParams, body: PutBillingSettingsBodyShape, response: { 200: BillingSettingsResponse } },
    },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('PUT /v1/admin/branches/:branch_id/billing');
      const data = await putBillingSettings(deps, ownerRequest(app, request), request.params.branch_id, request.body);
      return reply.send({ data });
    },
  );

  // ⚠️ 05 v1.0.41 DB-1 / 01a v2.13 BD-2 (owner 2026-11-29 DESK-BUILD): the static QR image of a payment mode (owner
  // session, as the billing page). PUT stores / replaces it, DELETE removes it (200 `{ removed }`: the owner app's
  // client reads a JSON body on every answer), GET returns the bytes (preview).
  const qrUrl = '/v1/admin/branches/:branch_id/payment-modes/:mode_id/qr-image';
  routes.put(qrUrl, { config: { tenantScope: 'jwt' }, schema: { params: QrParams, body: QrBody, response: { 200: QrResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`PUT ${qrUrl}`);
    const data = await putQrImage(deps, ownerRequest(app, request), request.params.branch_id, request.params.mode_id, request.body);
    return reply.send({ data });
  });
  routes.delete(qrUrl, { config: { tenantScope: 'jwt' }, schema: { params: QrParams } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`DELETE ${qrUrl}`);
    const removed = await removeQrImage(deps, ownerRequest(app, request), request.params.branch_id, request.params.mode_id);
    return reply.send({ data: { mode_id: request.params.mode_id, removed } });
  });
  routes.get(qrUrl, { config: { tenantScope: 'jwt' }, schema: { params: QrParams } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${qrUrl}`);
    const image = await getQrImage(deps, tenantOf(request), request.params.branch_id, request.params.mode_id);
    return reply.header('content-type', image.content_type).header('cache-control', 'private, no-cache').send(image.data);
  });

  routes.get(
    '/v1/admin/jurisdictions',
    { config: { tenantScope: 'jwt' }, schema: { querystring: JurisdictionsQuery, response: { 200: JurisdictionsResponse } } },
    async (request, reply) => {
      deps.testHooks?.handlerStart?.('GET /v1/admin/jurisdictions');
      tenantOf(request);
      return reply.send({ data: await listJurisdictions(deps, request.query.jurisdiction_id) });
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
