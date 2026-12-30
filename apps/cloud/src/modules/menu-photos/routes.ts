import { createHash } from 'node:crypto';
import { DomainError } from '@pos/domain';
import { MENU_PHOTO_MAX_BYTES, MENU_PHOTO_TYPES, MENU_VIDEO_MAX_BYTES, MENU_VIDEO_MAX_SECONDS, MENU_VIDEO_TYPE, MenuPhotoBody, MenuPhotoResponse, MenuVideoResponse, type MenuVideoWire } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type pg from 'pg';
import { z } from 'zod';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { assertTenantWide, bumpEveryBranch } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { matchesImageType } from '../billing-settings/service.js';
import { mp4Facts } from './mp4.js';

// 02q §5.4, §6.6 (B-17, B-32): the photo and the short video of a dish or a deal. The owner's PUT replaces it (safe to repeat, no key), the same one
// again writes nothing; the hub of each branch reads the names in its snapshot (`table_qr.media`) and gets each file once.

interface Deps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}
/** §5.4: all photos and videos of a tenant together */
export const TENANT_MEDIA_MAX_BYTES = 300 * 1024 * 1024;
const Target = z.object({ target_id: z.string().min(1).max(64) });
const URL = '/v1/admin/menu-photos/:target_id';
const VIDEO_URL = '/v1/admin/menu-videos/:target_id';
type Kind = 'photo' | 'video';
interface File {
  sha256: string;
  content_type: string;
  bytes: number;
  seconds?: number;
}

const bad = (message: string) => new DomainError('VALIDATION_FAILED', { field: 'data_base64', issues: [{ path: 'data_base64', message }] });

export function registerMenuPhotoRoutes(app: FastifyInstance, deps: Deps): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const tenantOf = (request: FastifyRequest, code: 'JWT_INVALID' | 'BRANCH_API_KEY_INVALID' = 'JWT_INVALID') => {
    if (request.tenant === undefined) throw new DomainError(code);
    return request.tenant;
  };
  const ownerOf = (request: FastifyRequest): string => {
    const token = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? '')?.[1];
    if (token === undefined) throw new DomainError('JWT_INVALID');
    return app.jwt.verify(token).sub;
  };
  /** in a transaction: may write for every branch, and the dish or deal is there (locked: one photo at a time) */
  const open = async (client: pg.PoolClient, request: FastifyRequest, target_id: string, kind: Kind) => {
    const repo = new TenantLevelRepository(tenantOf(request), client);
    const ownerUserId = ownerOf(request);
    await assertTenantWide(repo, ownerUserId);
    const item = await repo.query(`SELECT 1 FROM menu_items WHERE tenant_id = $1 AND item_id = $2 FOR UPDATE`, [target_id]);
    const deal = item.length > 0 ? item : await repo.query(`SELECT 1 FROM deals WHERE tenant_id = $1 AND deal_id = $2 FOR UPDATE`, [target_id]);
    if (deal.length === 0) throw new DomainError('MENU_ITEM_NOT_FOUND', { item_id: target_id });
    const [before] = await repo.query<{ sha256: string }>(`SELECT sha256 FROM menu_media WHERE tenant_id = $1 AND target_id = $2 AND kind = $3`, [target_id, kind]);
    const audit = (after: object | null) =>
      writeConfigAudit(repo, { actor: { kind: 'owner', ownerUserId }, entity: 'menu_photo', entityId: target_id, branchId: null, action: before === undefined ? 'create' : after === null ? 'archive' : 'update', before: before ?? null, after }, deps);
    return { repo, before, audit };
  };

  const keep = (request: FastifyRequest, target_id: string, kind: Kind, data: Buffer, file: File) =>
    inTransaction(deps.pool, async (client) => {
      const { repo, before, audit } = await open(client, request, target_id, kind);
      if (before?.sha256 === file.sha256) return;
      const [sum] = await repo.query<{ n: string }>(`SELECT COALESCE(SUM(octet_length(data)), 0) AS n FROM menu_media WHERE tenant_id = $1 AND (target_id <> $2 OR kind <> $3)`, [target_id, kind]);
      if (Number(sum!.n) + data.length > TENANT_MEDIA_MAX_BYTES) throw new DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: TENANT_MEDIA_MAX_BYTES });
      await repo.query(
        `INSERT INTO menu_media (tenant_id, target_id, kind, sha256, content_type, data, seconds, updated_at) SELECT tenant_id, $2, $3, $4, $5, $6, $7, $8 FROM tenants WHERE tenant_id = $1
         ON CONFLICT (tenant_id, target_id, kind) DO UPDATE SET sha256 = EXCLUDED.sha256, content_type = EXCLUDED.content_type, data = EXCLUDED.data, seconds = EXCLUDED.seconds, updated_at = EXCLUDED.updated_at`,
        [target_id, kind, file.sha256, file.content_type, data, file.seconds ?? null, deps.clock.branchNow()],
      );
      await audit(file);
      await bumpEveryBranch(repo);
    });
  const drop = (request: FastifyRequest, target_id: string, kind: Kind) =>
    inTransaction(deps.pool, async (client) => {
      const { repo, before, audit } = await open(client, request, target_id, kind);
      if (before === undefined) return;
      await repo.query(`DELETE FROM menu_media WHERE tenant_id = $1 AND target_id = $2 AND kind = $3`, [target_id, kind]);
      await audit(null);
      await bumpEveryBranch(repo);
    });
  const shaOf = (data: Buffer) => createHash('sha256').update(data).digest('hex');

  routes.put(URL, { config: { tenantScope: 'jwt' }, schema: { params: Target, body: MenuPhotoBody, response: { 200: MenuPhotoResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`PUT ${URL}`);
    const data = Buffer.from(request.body.data_base64, 'base64');
    if (data.length > MENU_PHOTO_MAX_BYTES) throw new DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: MENU_PHOTO_MAX_BYTES });
    if (!matchesImageType(data, request.body.content_type)) throw bad(`not a ${request.body.content_type} image`);
    const photo = { sha256: shaOf(data), content_type: request.body.content_type, bytes: data.length };
    await keep(request, request.params.target_id, 'photo', data, photo);
    return reply.send({ data: { photo } });
  });

  routes.delete(URL, { config: { tenantScope: 'jwt' }, schema: { params: Target, response: { 200: MenuPhotoResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`DELETE ${URL}`);
    await drop(request, request.params.target_id, 'photo');
    return reply.send({ data: { photo: null } });
  });

  // the file itself is the body: a scope of its own, as no other route takes one; who may not write is refused before it is read
  void app.register(async (scope) => {
    scope.addContentTypeParser(MENU_VIDEO_TYPE, { parseAs: 'buffer', bodyLimit: MENU_VIDEO_MAX_BYTES }, async (_request: FastifyRequest, raw: Buffer) => raw);
    scope.withTypeProvider<ZodTypeProvider>().put(VIDEO_URL, { config: { tenantScope: 'jwt', tenantGuardHook: 'onRequest' }, bodyLimit: MENU_VIDEO_MAX_BYTES, schema: { params: Target, response: { 200: MenuVideoResponse } } }, async (request, reply) => {
      deps.testHooks?.handlerStart?.(`PUT ${VIDEO_URL}`);
      const data = request.body;
      const facts = Buffer.isBuffer(data) ? mp4Facts(data) : null;
      const no = (reason: string) => new DomainError('VALIDATION_FAILED', { field: 'video', reason });
      if (!Buffer.isBuffer(data) || facts === null) throw no('not_mp4');
      if (!facts.h264) throw no('codec');
      if (facts.seconds > MENU_VIDEO_MAX_SECONDS + 0.5) throw no('too_long');
      const video = { sha256: shaOf(data), bytes: data.length, seconds: Math.max(1, Math.round(facts.seconds)) };
      await keep(request, request.params.target_id, 'video', data, { ...video, content_type: MENU_VIDEO_TYPE });
      return reply.send({ data: { video } });
    });
  });
  routes.delete(VIDEO_URL, { config: { tenantScope: 'jwt' }, schema: { params: Target, response: { 200: MenuVideoResponse } } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`DELETE ${VIDEO_URL}`);
    await drop(request, request.params.target_id, 'video');
    return reply.send({ data: { video: null } });
  });
  routes.get(VIDEO_URL, { config: { tenantScope: 'jwt' }, schema: { params: Target, response: { 200: MenuVideoResponse } } }, async (request) => {
    deps.testHooks?.handlerStart?.(`GET ${VIDEO_URL}`);
    const [video] = await new TenantLevelRepository(tenantOf(request), deps.pool).query<MenuVideoWire>(`SELECT sha256, octet_length(data) AS bytes, seconds FROM menu_media WHERE tenant_id = $1 AND target_id = $2 AND kind = 'video'`, [request.params.target_id]);
    return { data: { video: video ?? null } };
  });

  // 1 statement each: the owner's look at it, and the hub's one fetch
  type Row = { content_type: (typeof MENU_PHOTO_TYPES)[number] | typeof MENU_VIDEO_TYPE; data: Buffer };
  routes.get(URL, { config: { tenantScope: 'jwt' }, schema: { params: Target } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${URL}`);
    const [row] = await new TenantLevelRepository(tenantOf(request), deps.pool).query<Row>(`SELECT content_type, data FROM menu_media WHERE tenant_id = $1 AND target_id = $2 AND kind = 'photo'`, [request.params.target_id]);
    if (row === undefined) throw new DomainError('MENU_ITEM_NOT_FOUND', { item_id: request.params.target_id });
    return reply.header('content-type', row.content_type).header('cache-control', 'private, no-cache').header('x-content-type-options', 'nosniff').send(row.data);
  });
  const SYNC = '/v1/sync/media/:sha256';
  routes.get(SYNC, { config: { tenantScope: 'branch-key' }, schema: { params: z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }) } }, async (request, reply) => {
    deps.testHooks?.handlerStart?.(`GET ${SYNC}`);
    const [row] = await new TenantLevelRepository(tenantOf(request, 'BRANCH_API_KEY_INVALID'), deps.pool).query<Row>(`SELECT content_type, data FROM menu_media WHERE tenant_id = $1 AND sha256 = $2 LIMIT 1`, [request.params.sha256]);
    if (row === undefined) throw new DomainError('MENU_ITEM_NOT_FOUND', { sha256: request.params.sha256 });
    return reply.header('content-type', row.content_type).header('cache-control', 'private, max-age=31536000, immutable').send(row.data);
  });
}
