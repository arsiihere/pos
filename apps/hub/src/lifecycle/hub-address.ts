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
// (§5 defines none for it). The M45 Host-header allowlist built at start keeps the old address until the next start, so
// (v0.21 BR-12) the hub restarts — exit 3 through `requestRestart` — at the next `quiet.ok` after a change.

/** BR-12: while a change waits for its restart, quiet.ok is asked this often */
export const ADDRESS_RESTART_CHECK_MS = 60_000;

const pendingRestart = new WeakMap<FastifyInstance, { pending: boolean }>();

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
  const restart = { pending: false };
  pendingRestart.set(app, restart);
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
        restart.pending = true; // BR-12
        return { events: [], result: { advertised_host: payload.advertised_host, devices_need_new_address: true } };
      },
    }),
  );
}

export interface AddressRestartOptions {
  /** A15 quiet.ok of the running hub */
  quietOk: () => boolean;
  /** A4 exit 3 (boot's requestRestart) */
  requestRestart: () => void;
  /** tests: no timer, call check() */
  timers?: boolean;
}

export interface AddressRestartWatch {
  /** a change is waiting and the hub is quiet → requestRestart, once */
  check(): void;
  stop(): void;
}

/** BR-12, boot step 8: restart at the next quiet.ok after a SetHubAddress (also one made before this started). */
export function startAddressRestart(app: FastifyInstance, o: AddressRestartOptions): AddressRestartWatch {
  const restart = pendingRestart.get(app);
  if (restart === undefined) throw new Error('hub address is not registered');
  let asked = false;
  const check = (): void => {
    if (asked || !restart.pending || !o.quietOk()) return;
    asked = true;
    app.log.warn({ msg: 'hub_address_restart' }, 'hub_address_restart');
    o.requestRestart();
  };
  const timer = o.timers === false ? null : setInterval(check, ADDRESS_RESTART_CHECK_MS);
  timer?.unref();
  return {
    check,
    stop() {
      if (timer !== null) clearInterval(timer);
    },
  };
}
