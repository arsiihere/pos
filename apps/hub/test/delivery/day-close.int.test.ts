// ⚠️ 12 v1.4 §11 task 8: 03c v1.0.39 row P-1 (c) — at day close every unprinted rider slip is cancelled; §10 test 54
// (the `blacklisted_cod` part) — an open COD-for-a-blacklisted-customer request refuses the day close
// (`DAY_CLOSE_BLOCKED { reason: 'requests_open' }`, MANAGER_REQUEST_KINDS); withdrawn by its requester, the close passes.
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { currentDirectory } from '../../src/auth/guards';
import { billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import type { CommandCtx } from '../../src/commands/registry';
import { RIDER_SLIP_KIND_LABEL } from '../../src/delivery/commands/dispatch-trip';
import { purgeRiderSlips } from '../../src/delivery/day-close';
import { BLACKLISTED_COD } from '../../src/delivery/kinds';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer } from '../billing/fixtures';
import { startCustomers, type CustomersHub } from '../customers/fixtures';

let h: CustomersHub;
beforeEach(async () => {
  h = await startCustomers();
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

const db = () => h.hub.deps.db;

function job(job_id: string, kind_label: string, o: { acked?: boolean } = {}): void {
  db()
    .prepare("INSERT INTO print_jobs (job_id, kind, printer_id, order_id, payload, created_at, acked_at) VALUES (?, 'document', 'PR1', 'O1', ?, 1, ?)")
    .run(job_id, JSON.stringify({ doc: [], kind_label }), o.acked === true ? 2 : null);
}

describe('[12 task 8] delivery day close', () => {
  it('[03c P-1 (c)] unprinted rider slips are cancelled (day_closed); a printed slip and other documents stay', () => {
    job('J_SLIP', RIDER_SLIP_KIND_LABEL);
    job('J_SLIP_DONE', RIDER_SLIP_KIND_LABEL, { acked: true });
    job('J_RECEIPT', 'Receipt');
    h.hub.deps.writer.run((tx) => purgeRiderSlips({ tx, clock: tx.clock } as unknown as CommandCtx));
    const rows = db().prepare('SELECT job_id, cancelled_at IS NOT NULL AS cancelled, last_error FROM print_jobs ORDER BY job_id').all();
    expect(rows).toEqual([
      { job_id: 'J_RECEIPT', cancelled: 0, last_error: null },
      { job_id: 'J_SLIP', cancelled: 1, last_error: 'day_closed' },
      { job_id: 'J_SLIP_DONE', cancelled: 0, last_error: null },
    ]);
  });

  it('[54, blacklisted_cod] an open request refuses the close (requests_open); withdrawn by its requester, nothing blocks', async () => {
    const cashier = h.listed('S_C_CASH');
    const alert_id = h.hub.deps.writer.run((tx) => {
      const ctx = {
        tx,
        state: tx.state,
        clock: tx.clock,
        ids: tx.ids,
        secrets: h.hub.deps.secrets,
        actor: { kind: 'staff', staffId: cashier.staffId, stationId: null, sessionId: cashier.sessionId, deviceId: cashier.deviceId },
        permission: null,
        branch: { tenantId: 'tenant-a', branchId: 'branch-1' },
        directory: currentDirectory(h.hub.app),
        config: h.hub.deps.config,
      } as unknown as CommandCtx;
      const r = alerts.raise(ctx, {
        kind: BLACKLISTED_COD.kind,
        subject: { stream_type: 'customer', stream_id: 'CU1' },
        target: { kind: 'answerers' },
        display: { kind_label_key: 'alert.blacklisted_cod.lock' },
        requester_staff_id: cashier.staffId,
        values: { customer_id: 'CU1', requester_id: 'REQ1' },
        details: { identifier: 'A***', quantity: 1, reason: 'refused' },
        dedupe_key: 'blacklisted_cod:CU1',
        request: {},
      });
      tx.append(r.events);
      return r.alert_id;
    }).result;
    const guard = () => billingDayCloseGuard(db(), h.hub.deps.state.get() as EngineState);
    expect(guard()).toMatchObject({ code: 'DAY_CLOSE_BLOCKED', details: { reason: 'requests_open', requests: [expect.objectContaining({ alert_id, kind: 'blacklisted_cod' })], count: 1 } });
    const r = await answer(h.hub, cashier as never, alert_id, 'withdraw');
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const after = guard();
    expect(after === null || (after.details as { reason?: string }).reason !== 'requests_open').toBe(true);
  });
});
