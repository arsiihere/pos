import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import type { WriterTx } from '../engine-host/writer.js';
import { sha256hex } from '../lib/hash.js';
import type { SecretGen } from '../lib/secrets.js';
import type { HubDeps } from '../server.js';

// ⚠️ 05a v1.0.14 HA-6, 00 v1.21 HP-2 (QA28, owner ruling 16 (2)): the hub's own screen is a paired device, the
// "Hub console", made at setup, so there is always one screen where a manager opens hub admin with a PIN (HA-1).

export const HUB_CONSOLE = 'hub-console';
const HUB_CONSOLE_NAME = 'Hub console';

/** HP-2: the TCP peer is the hub machine itself (127.0.0.0/8, ::1, ::ffff:127.x). trustProxy is off. */
export function isLoopback(ip: string): boolean {
  return ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.');
}

/** HA-6: pair a new "Hub console" (cashier_kiosk, everyone, screens [manager]) in the caller's transaction. */
export function pairHubConsole(tx: WriterTx, deps: { secrets: SecretGen }): { device_id: string; device_token: string } {
  const now = tx.clock.branchNow();
  const deviceId = tx.ids.next();
  const token = deps.secrets.token256();
  tx.db
    .prepare(
      `INSERT INTO devices (
        device_id, branch_id, token_hash, device_name, device_type,
        station_id, owner_staff_id, paired_at, paired_by
      ) VALUES (?, ?, ?, ?, 'cashier_kiosk', NULL, NULL, ?, ?)`,
    )
    .run(deviceId, tx.branchId, sha256hex(token), HUB_CONSOLE_NAME, now, HUB_CONSOLE);
  tx.append([
    {
      stream_type: 'hub',
      stream_id: deviceId,
      event_type: 'DevicePaired',
      schema_version: 1,
      payload: {
        device_id: deviceId,
        device_name: HUB_CONSOLE_NAME,
        device_type: 'cashier_kiosk',
        station_id: null,
        owner_staff_id: null,
        pairing_token_id: null,
        pairing_request_id: HUB_CONSOLE,
      },
      occurred_at: now,
      actor_id: null,
      device_id: 'hub',
    },
    {
      stream_type: 'hub',
      stream_id: deviceId,
      event_type: 'DeviceProfileSet',
      schema_version: 1,
      payload: {
        device_id: deviceId,
        device_name: HUB_CONSOLE_NAME,
        access: 'everyone',
        staff_ids: [],
        screens: ['manager'],
        point_id: null,
        profile_version: 1,
        cause: 'approved',
        needs_review: false,
      },
      occurred_at: now,
      actor_id: null,
      device_id: 'hub',
    },
  ]);
  return { device_id: deviceId, device_token: token };
}

/** HA-6 at setup: one live Hub console (a retried provision after a crash makes no second one). */
export function ensureHubConsole(tx: WriterTx, deps: { secrets: SecretGen }): void {
  if (liveConsole(tx) === undefined) pairHubConsole(tx, deps);
}

function liveConsole(tx: WriterTx): string | undefined {
  return tx.db
    .prepare(`SELECT device_id FROM devices WHERE branch_id = ? AND paired_by = ? AND revoked_at IS NULL ORDER BY paired_at DESC LIMIT 1`)
    .pluck()
    .get(tx.branchId, HUB_CONSOLE) as string | undefined;
}

/** HP-2 (§6.30a): POST /pair/console — the hub's own browser claims the Hub console's token. */
export function registerHubConsoleRoute(app: FastifyInstance, deps: HubDeps): void {
  app.post('/pair/console', { config: { group: 'pair' } }, async (request) => {
    if (!isLoopback(request.ip)) throw new DomainError('DEVICE_ACCESS_DENIED', { reason: 'not_hub_console' });
    const claimed = deps.writer.run((tx) => {
      const deviceId = liveConsole(tx);
      if (deviceId === undefined) return pairHubConsole(tx, deps);
      const token = deps.secrets.token256();
      tx.db.prepare('UPDATE devices SET token_hash = ? WHERE device_id = ?').run(sha256hex(token), deviceId);
      // its sockets close 4401 (the WS publish of DeviceTokenRotated, M14)
      tx.append([
        {
          stream_type: 'hub',
          stream_id: deviceId,
          event_type: 'DeviceTokenRotated',
          schema_version: 1,
          payload: { device_id: deviceId, pair_request_id: HUB_CONSOLE },
          occurred_at: tx.clock.branchNow(),
          actor_id: null,
          device_id: 'hub',
        },
      ]);
      return { device_id: deviceId, device_token: token };
    }).result;
    return { data: { ...claimed, device_type: 'cashier_kiosk' } };
  });
}
