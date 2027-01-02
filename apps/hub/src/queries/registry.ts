/// <reference types="node" />
import { DomainError, type DeviceType } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z, type ZodError } from 'zod';
import { currentDirectory, type RequestDevice } from '../auth/guards.js';
import { activity, endSession, findSessionByToken, isIdleExpired, type SessionRow } from '../auth/session-store.js';
import { deviceProfile } from '../auth/device-profile.js';
import type { SessionDirectory } from '../auth/staff-directory.js';
import type { StateHolder } from '../engine-host/state-holder.js';
import type { Writer } from '../engine-host/writer.js';
import type { Clock } from '../lib/clock.js';
import { branchConfig } from '../sync/branch-config-holder.js';

export interface QueryCtx {
  db: Database.Database;
  page: { cursor: string | null; limit: number };
  /** 05a §3.3a: the request session's view (`forSession`); no session → nothing masked. */
  directory: SessionDirectory;
  device: RequestDevice | undefined;
  session: SessionRow | undefined;
  // 01a S16: read-only engine state and the in-memory branch config (S40 N9).
  state: Readonly<EngineState>;
  branchConfig: BranchConfig | null;
  // Branch time for queries that compare against it (§6.18a lockouts).
  now: number;
}

export interface QueryDef<Q extends z.ZodType = z.ZodType> {
  resource: string;
  /** 00 §3.7 (05a H-6): `'both'` is registered on `GET /queries/` and `GET /admin/queries/`. */
  sessionKind: 'device' | 'admin' | 'both';
  session: 'required' | 'none';
  allowStation?: boolean;
  deviceTypes?: DeviceType[];
  countsAsActivity?: boolean;
  querySchema: Q;
  handle(ctx: QueryCtx, q: z.infer<Q>): { data: unknown; meta?: unknown };
}

export function defineQuery<Q extends z.ZodType>(d: QueryDef<Q>): QueryDef<Q> {
  return d;
}

export function pageParams(input: { cursor?: string; limit?: number }): { cursor: string | null; limit: number } {
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new DomainError('VALIDATION_FAILED', {
      issues: [{ path: 'limit', message: 'limit must be at most 200' }],
    });
  }
  return { cursor: input.cursor ?? null, limit };
}

export function createQueryRegistry(): {
  register(d: QueryDef): void;
  byResource(resource: string): QueryDef | undefined;
  /** 12r v0.9 test R5: every registered resource */
  names(): string[];
} {
  const byResource = new Map<string, QueryDef>();
  return {
    register(d) {
      byResource.set(d.resource, d);
    },
    byResource(resource) {
      return byResource.get(resource);
    },
    names() {
      return [...byResource.keys()];
    },
  };
}

export interface QueryRouteDeps {
  db: Database.Database;
  readDb: Database.Database;
  writer: Writer;
  clock: Clock;
  state: StateHolder<EngineState>;
}

const queryRegistries = new WeakMap<FastifyInstance, ReturnType<typeof createQueryRegistry>>();

export function queryRegistry(app: FastifyInstance): ReturnType<typeof createQueryRegistry> {
  const registry = queryRegistries.get(app);
  if (registry === undefined) throw new Error('query routes are not registered');
  return registry;
}

export function registerQueryRoutes(app: FastifyInstance, deps: QueryRouteDeps): void {
  const registry = createQueryRegistry();
  queryRegistries.set(app, registry);
  registerTestQueries(registry);
  app.get('/queries/:resource', { config: { group: 'device' } }, async (request) =>
    runQuery(app, request, deps, registry, 'device'),
  );
  app.get('/admin/queries/:resource', { config: { group: 'admin' } }, async (request) =>
    runQuery(app, request, deps, registry, 'admin'),
  );
}

function runQuery(
  app: FastifyInstance,
  request: FastifyRequest,
  deps: QueryRouteDeps,
  registry: ReturnType<typeof createQueryRegistry>,
  routeKind: 'device' | 'admin',
): { data: unknown; meta?: unknown } {
  const params = request.params as { resource?: string };
  const def = registry.byResource(params.resource ?? '');
  if (def === undefined || (def.sessionKind !== routeKind && def.sessionKind !== 'both')) throw new DomainError('ROUTE_NOT_FOUND');
  if (routeKind === 'device' && def.session === 'required') requireDeviceSession(request, deps, def.allowStation === true);
  const deviceType = request.device?.device_type;
  if (def.deviceTypes !== undefined && (deviceType === undefined || !def.deviceTypes.includes(deviceType))) {
    throw new DomainError('DEVICE_TYPE_NOT_ALLOWED', { device_type: deviceType ?? null, allowed: def.deviceTypes });
  }
  const parsed = def.querySchema.safeParse(request.query);
  if (!parsed.success) throw new DomainError('VALIDATION_FAILED', { issues: zodIssues(parsed.error) });
  const page = pageParams(pagingOf(parsed.data));
  const body = def.handle(
    {
      db: deps.readDb,
      page,
      directory: currentDirectory(app).forSession(
        { staff_id: request.session?.staff_id ?? null, device_id: request.session?.device_id ?? null, kind: request.session?.kind } /* 05a v1.0.14 HA-2: admin unmasked */,
        deviceProfile,
      ),
      device: request.device,
      session: request.session,
      state: deps.state.get(),
      branchConfig: branchConfig(),
      now: deps.clock.branchNow(),
    },
    parsed.data,
  );
  if (def.countsAsActivity === true && request.session !== undefined) {
    activity.touch(request.session.session_id, deps.clock.branchNow());
  }
  return body;
}

export function requireDeviceSession(request: FastifyRequest, deps: Pick<QueryRouteDeps, 'db' | 'writer' | 'clock'>, allowStation: boolean): void {
  const token = headerValue(request, 'x-session-token');
  const session = token === undefined ? undefined : findSessionByToken(deps.db, token);
  if (session === undefined || session.device_id !== request.device?.device_id) throw new DomainError('SESSION_INVALID');
  if (session.kind !== 'staff' && !(session.kind === 'station' && allowStation)) throw new DomainError('SESSION_INVALID');
  if (session.ended_at !== null) throw new DomainError('SESSION_EXPIRED');
  if (isIdleExpired(session, deps.clock.branchNow(), deps.db)) {
    endIdle(deps, token!);
    throw new DomainError('SESSION_EXPIRED');
  }
  request.session = session;
}

function endIdle(deps: Pick<QueryRouteDeps, 'db' | 'writer' | 'clock'>, token: string): void {
  deps.writer.run((tx) => {
    const fresh = findSessionByToken(tx.db, token);
    if (fresh === undefined || fresh.ended_at !== null) return;
    endSession(tx, fresh, 'idle_timeout', null, null, fresh.device_id ?? 'hub');
  });
}

function pagingOf(value: unknown): { cursor?: string; limit?: number } {
  if (typeof value !== 'object' || value === null) return {};
  const record = value as Record<string, unknown>;
  return {
    cursor: typeof record.cursor === 'string' ? record.cursor : undefined,
    limit: typeof record.limit === 'number' ? record.limit : undefined,
  };
}

function headerValue(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  const first = Array.isArray(value) ? value[0] : value;
  if (first === undefined || first.length === 0) return undefined;
  return first;
}

function zodIssues(error: ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
}

function registerTestQueries(registry: ReturnType<typeof createQueryRegistry>): void {
  registry.register(
    defineQuery({
      resource: 'test-quiet',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({}),
      handle(ctx) {
        ctx.db.prepare('SELECT COUNT(*) FROM events').pluck().get();
        return {
          data: {
            ok: true,
            device_id: ctx.device?.device_id ?? null,
            session_id: ctx.session?.session_id ?? null,
            known_staff: ctx.directory.get('S_CASH') !== undefined,
          },
        };
      },
    }),
  );
  registry.register(
    defineQuery({
      resource: 'test-activity',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: true,
      querySchema: z.object({}),
      handle(ctx) {
        ctx.db.prepare('SELECT COUNT(*) FROM events').pluck().get();
        return { data: { ok: true } };
      },
    }),
  );
  registry.register(
    defineQuery({
      resource: 'test-page',
      sessionKind: 'device',
      session: 'none',
      querySchema: z.object({
        cursor: z.string().optional(),
        limit: z.coerce.number().int().optional(),
      }),
      handle(ctx) {
        return { data: { limit: ctx.page.limit } };
      },
    }),
  );
  registry.register(
    defineQuery({
      resource: 'test-tablet',
      sessionKind: 'device',
      session: 'none',
      deviceTypes: ['tablet'],
      querySchema: z.object({}),
      handle() {
        return { data: { ok: true } };
      },
    }),
  );
}
