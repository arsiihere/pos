import { gunzipSync } from 'node:zlib';
import { DomainError } from '@pos/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import sjson from 'secure-json-parse';
import type pg from 'pg';
import type { Clock } from '../../lib/clock.js';
import type { CloudTestHooks } from '../../server.js';
import {
  OWNER_DAYS_BODY_LIMIT,
  OWNER_DAYS_CONTENT_TYPE,
  OWNER_DAYS_DECODED_LIMIT,
  OwnerDaysPushBody,
  type OwnerDaysPushResponse,
} from './schemas.js';

// 07 v0.9.2 §6.2, §7.3 (Y-1): POST /v1/sync/owner-days in its own plugin scope. The key guard runs in onRequest (a bad
// key is 401 before the body is buffered), the only parser is the gzip one, and it is async (it never throws
// synchronously). Bad gzip / bad JSON / __proto__ → VALIDATION_FAILED { field: 'body' }; decoded > 8 MiB → 413.

export function registerOwnerDaysIngest(app: FastifyInstance, deps: { pool: pg.Pool; clock: Clock; testHooks?: CloudTestHooks }): void {
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(OWNER_DAYS_CONTENT_TYPE, { parseAs: 'buffer', bodyLimit: OWNER_DAYS_BODY_LIMIT }, async (_request: FastifyRequest, raw: Buffer) =>
      decodeOwnerDays(raw),
    );
    scope.post(
      '/v1/sync/owner-days',
      { config: { tenantScope: 'branch-key', tenantGuardHook: 'onRequest' }, bodyLimit: OWNER_DAYS_BODY_LIMIT },
      async (request): Promise<OwnerDaysPushResponse> => {
        deps.testHooks?.handlerStart?.('POST /v1/sync/owner-days');
        if (request.tenant === undefined) throw new DomainError('BRANCH_API_KEY_INVALID');
        const parsed = OwnerDaysPushBody.safeParse(request.body);
        if (!parsed.success) throw new DomainError('VALIDATION_FAILED', { field: 'body' });
        return { data: { status: 'ok', results: [] } };
      },
    );
  });
}

export function decodeOwnerDays(raw: Buffer): unknown {
  let text: Buffer;
  try {
    text = gunzipSync(raw, { maxOutputLength: OWNER_DAYS_DECODED_LIMIT });
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ERR_BUFFER_TOO_LARGE') {
      throw new DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: OWNER_DAYS_DECODED_LIMIT });
    }
    throw new DomainError('VALIDATION_FAILED', { field: 'body' });
  }
  try {
    return sjson.parse(text, null, { protoAction: 'error', constructorAction: 'error' }) as unknown;
  } catch {
    throw new DomainError('VALIDATION_FAILED', { field: 'body' });
  }
}
