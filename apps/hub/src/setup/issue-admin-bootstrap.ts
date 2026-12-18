/// <reference types="node" />
import { join } from 'node:path';
import { applyEvent, initialEngineState, type EngineState } from '@pos/engine';
import QRCode from 'qrcode';
import { issueAdminBootstrap } from '../auth/bootstrap-tokens.js';
import { loadHubConfig } from '../config/load.js';
import { isProvisioned } from '../config/schema.js';
import { openDb } from '../db/connection.js';
import type { Host } from '../host/types.js';
import { createAuthGeneration } from '../engine-host/auth-generation.js';
import { createStateHolder } from '../engine-host/state-holder.js';
import { createWriter } from '../engine-host/writer.js';
import { createBranchClock } from '../lib/clock.js';
import { ulidGen } from '../lib/ids.js';
import { cryptoSecrets } from '../lib/secrets.js';
import { registerAccessReconcile } from '../projections/access-reconcile.js';
import { createProjectionRegistry } from '../projections/registry.js';

export async function runIssueAdminBootstrap(o: {
  configPath: string;
  wallNow: () => number;
  monoNow: () => number;
  host: Host;
  out: NodeJS.WritableStream;
  /** 10 A24-S S8: `--reason restore` — issued_by 'restore'; the link with localhost and the restored advertised_host */
  reason?: 'cli' | 'restore';
}): Promise<{ url: string; expires_at: number }> {
  const config = loadHubConfig(o.configPath);
  if (!isProvisioned(config) || config.provisioned === undefined || config.advertised_host === undefined) {
    throw new Error('run setup instead');
  }
  // 10 A1, A6h (row H-2): Linux = the owner of data_dir; Windows = an elevated Administrator (or the service account)
  if (!(await o.host.isHubOperator('issue-admin-bootstrap', { dataDir: config.data_dir }))) {
    throw new Error('refusing to run: not the hub operator');
  }
  // 10 A3g: the live DB of a provisioned hub; missing or 0 bytes → db_missing, nothing created
  const db = openDb(join(config.data_dir, 'hub.sqlite'));
  try {
    const row = db
      .prepare('SELECT recorded_at FROM events WHERE branch_id = ? ORDER BY seq DESC LIMIT 1')
      .get(config.provisioned.branch_id) as { recorded_at: number } | undefined;
    const { clock } = createBranchClock({
      wallNow: o.wallNow,
      monoNow: o.monoNow,
      lastRecordedAt: row?.recorded_at ?? o.wallNow(),
    });
    const ids = ulidGen(clock);
    const projections = createProjectionRegistry();
    const state = createStateHolder<EngineState>(initialEngineState());
    state.setReducer((s, e) => applyEvent(s, e, { strict: false }));
    const writer = createWriter({
      db,
      clock,
      ids,
      tenantId: config.provisioned.tenant_id,
      branchId: config.provisioned.branch_id,
      projections,
      state,
      authGeneration: createAuthGeneration(),
      publish: () => undefined,
    });
    registerAccessReconcile({ projections, writer, clock });
    const reason = o.reason ?? 'cli';
    const issued = writer.run((tx) => issueAdminBootstrap(tx, reason, { clock, ids, secrets: cryptoSecrets })).result;
    const url = `http://${config.advertised_host}:${config.http_port}/admin/bootstrap#t=${issued.token}`;
    const qr = await QRCode.toString(url, { type: 'terminal', small: true });
    if (reason === 'restore') {
      // 10 A24-S S8: only the hosts the hub accepts (M45): localhost and the restored advertised_host
      o.out.write(`http://localhost:${config.http_port}/admin/bootstrap#t=${issued.token}\n`);
      if (!o.host.listOwnIPv4().includes(config.advertised_host)) {
        o.out.write(`${config.advertised_host} is not an address of this PC: use Admin → Change settings to choose one (A25)\n`);
      }
    }
    o.out.write(`${url}\n${new Date(issued.expires_at).toISOString()}\n${qr}`);
    return { url, expires_at: issued.expires_at };
  } finally {
    db.close();
  }
}

