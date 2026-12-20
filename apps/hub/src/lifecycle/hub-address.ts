import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Resolution } from '../auth/staff-directory.js';
import { commandRegistry } from '../commands/route.js';
import { defineCommand } from '../commands/registry.js';
import { loadHubConfig } from '../config/load.js';
import { writeHubConfigAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import type { HubConfig } from '../config/schema.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../queries/registry.js';

// 10 A25 (HA16-7), row H-1: Admin → Change settings → hub address. Offers this PC's addresses that pass M58's check
// (`host.listOwnIPv4()` at request time, as A25a); choosing one writes `advertised_host` through A9a (the file is read
// again first, only that field changes) and the answer says every tablet and screen needs the new address. No event
// (§5 defines none for it). v0.22 BR-19 (replaces BR-12): no restart — the M45 Host allowlist reads the live
// `deps.config.advertised_host` that this command updates (`auth/guards.ts`, `lib/net.ts`), so the new address works at once
// and the address in use at start keeps working until the next start.

export interface HubAddressDeps {
  host: Host;
  config: HubConfig;
  /** the running hub's config file (boot sets it) */
  configPath?: string;
}

function requireManageDevices(ctx: Pick<QueryCtx, 'session' | 'directory'>): void {
  const staffId = ctx.session?.staff_id ?? null;
  const resolution: Resolution = staffId === null ? { grant: 'not_granted' } : ctx.directory.resolve(staffId, 'manage-devices');
  if (resolution.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'manage-devices', grant: resolution.grant });
}

const Payload = z.object({ advertised_host: z.string().min(1) });

export function registerHubAddress(app: FastifyInstance, deps: HubAddressDeps): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'hub-addresses',
      sessionKind: 'admin',
      session: 'none',
      countsAsActivity: false,
      querySchema: z.object({}),
      handle(ctx) {
        requireManageDevices(ctx);
        const addresses = deps.host.listOwnIPv4();
        const current = deps.config.advertised_host ?? null;
        return { data: { advertised_host: current, addresses, current_missing: current !== null && !addresses.includes(current) } };
      },
    }),
  );
  commandRegistry(app).register(
    defineCommand({
      commandType: 'SetHubAddress',
      payloadSchema: Payload,
      sessionKind: 'admin',
      permission: 'manage-devices',
      handle(_ctx, payload) {
        // M58's check, at request time (A25a)
        if (!deps.host.listOwnIPv4().includes(payload.advertised_host)) {
          throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'advertised_host', message: 'not an address of this host' }] });
        }
        if (deps.configPath === undefined) throw new DomainError('INTERNAL_ERROR');
        const fresh = loadHubConfig(deps.configPath);
        writeHubConfigAtomic(deps.configPath, { ...fresh, advertised_host: payload.advertised_host }, undefined, deps.host);
        deps.config.advertised_host = payload.advertised_host;
        return { events: [], result: { advertised_host: payload.advertised_host, devices_need_new_address: true } };
      },
    }),
  );
}
