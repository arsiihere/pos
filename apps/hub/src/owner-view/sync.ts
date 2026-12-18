// 07 v0.9.3 §6.2 (C-5, N-2, N-3, Y-2): the owner sync of one hub server — the FIFO mutex the worker's push and the reset
// share, the cloud client, and the reset itself. The reset is a dedicated admin route (`close-business-day`), not a 00
// command: command handlers are synchronous and can't await the cloud. No command route writes a generation (T26).
import { DomainError } from '@pos/domain';
import { draftOf, OwnerSyncReset } from '@pos/events';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { currentDirectory } from '../auth/guards.js';
import { deviceProfile } from '../auth/device-profile.js';
import type { Writer } from '../engine-host/writer.js';
import type { Clock } from '../lib/clock.js';
import type { OwnerSyncClient } from './cloud-client.js';
import { createFifoMutex, type FifoMutex } from './mutex.js';

/** §6.2 step 1: the reset waits at most 25 s for the mutex. */
export const RESET_WAIT_MS = 25_000;

const UPSERT_STATE = `INSERT INTO owner_sync_state (k, generation, status, status_at, last_ok_at) VALUES (1, @generation, 'ok', @at, NULL)
ON CONFLICT (k) DO UPDATE SET generation = excluded.generation, status = 'ok',
  status_at = CASE WHEN owner_sync_state.status = 'ok' THEN owner_sync_state.status_at ELSE excluded.status_at END`;
const CLEAR_PUSH = 'UPDATE owner_days SET pushed_hash = NULL, push_error = NULL, push_error_at = NULL';

export interface OwnerResetInput {
  reason: 'first_start' | 'admin';
  actor_id: string | null;
  device_id: string;
}

export interface OwnerSync {
  mutex: FifoMutex;
  /** Read on each call: `HubDeps.ownerSyncClient` (a test sets it on a running hub), else the HTTP client. */
  client(): OwnerSyncClient;
  /** §6.2: mutex (≤ 25 s) → cloud reset (≤ 20 s) → one writer.run. 503 SERVICE_UNAVAILABLE when either fails; nothing changes. */
  reset(o: OwnerResetInput): Promise<{ generation: number }>;
}

export function createOwnerSync(deps: { writer: Writer; clock: Clock; client: () => OwnerSyncClient }): OwnerSync {
  const mutex = createFifoMutex();
  return {
    mutex,
    client: deps.client,
    async reset(o) {
      const r = await mutex.run(RESET_WAIT_MS, async () => {
        const cloud = await deps.client().reset();
        if (cloud.kind !== 'ok') return null;
        const at = deps.clock.branchNow();
        deps.writer.run((tx) => {
          tx.append([
            draftOf(OwnerSyncReset, {
              stream_type: 'hub',
              stream_id: tx.branchId,
              payload: { generation: cloud.generation, reason: o.reason },
              occurred_at: at,
              actor_id: o.actor_id,
              device_id: o.device_id,
            }),
          ]);
          tx.db.prepare(UPSERT_STATE).run({ generation: cloud.generation, at });
          tx.db.prepare(CLEAR_PUSH).run();
        });
        return cloud.generation;
      });
      if (r.timed_out || r.value === null) throw new DomainError('SERVICE_UNAVAILABLE', { service: 'owner_sync' });
      return { generation: r.value };
    },
  };
}

const syncs = new WeakMap<FastifyInstance, OwnerSync>();

export function bindOwnerSync(app: FastifyInstance, sync: OwnerSync): void {
  syncs.set(app, sync);
}

export function ownerSync(app: FastifyInstance): OwnerSync {
  const s = syncs.get(app);
  if (s === undefined) throw new Error('owner sync is not bound');
  return s;
}

function requireCloseBusinessDay(app: FastifyInstance, request: FastifyRequest): string {
  const staffId = request.session?.staff_id ?? null;
  const view = currentDirectory(app).forSession({ staff_id: staffId, device_id: request.session?.device_id ?? null, kind: request.session?.kind } /* 05a v1.0.14 HA-2: admin unmasked */, deviceProfile);
  const resolution = staffId === null ? ({ grant: 'not_granted' } as const) : view.resolve(staffId, 'close-business-day');
  if (staffId === null || resolution.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'close-business-day', grant: resolution.grant });
  return staffId;
}

/** §6.2: POST /admin/owner-sync/reset — no body; responds { generation }. */
export function registerOwnerSyncRoutes(app: FastifyInstance): void {
  app.post('/admin/owner-sync/reset', { config: { group: 'admin' } }, async (request) => {
    const staffId = requireCloseBusinessDay(app, request);
    const result = await ownerSync(app).reset({ reason: 'admin', actor_id: staffId, device_id: request.session?.device_id ?? 'hub' });
    return { data: result };
  });
}
