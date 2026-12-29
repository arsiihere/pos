import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Clock } from '../lib/clock.js';
import { hubTime } from '../lib/hub-time.js';
import { currentConfigEntry } from '../sync/branch-config-holder.js';
import { defineQuery, queryRegistry } from './registry.js';

// §6.23, S47: the current snapshot for staff and station clients, from memory (0 statements).
export function registerBranchConfigQuery(app: FastifyInstance, clock: Clock): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'branch-config',
      sessionKind: 'device',
      session: 'required',
      allowStation: true,
      countsAsActivity: false,
      querySchema: z.object({}),
      handle() {
        const entry = currentConfigEntry();
        if (entry === null) return { data: null };
        // ⚠️ 17 v0.4 §3 Snapshot: the forms go no further than the hub; only `forms` gives them, to those who may fill
        const snapshot = { ...entry.config };
        delete snapshot.forms;
        return {
          data: {
            config_version: entry.configVersion,
            snapshot_hash: entry.snapshotHash,
            snapshot,
            hub_time: hubTime(clock),
          },
        };
      },
    }),
  );
}
