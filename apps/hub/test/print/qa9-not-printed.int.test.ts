import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { documentJobsStatus } from '../../src/print/document-jobs';
import { notPrinted } from '../../src/print/not-printed';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, appendOrder, append as kdsAppend, fireLines, openDay } from '../kds/fixtures';

// ⚠️ 03c v1.0.21 PQ9-1 (05 v1.0.62 QA9, R9-17 BLOCKER / R9-1): ONE not-printed rule for every job, kitchen and
// document — a print never fails silently. A job queued behind a failing head (attempts 0) on a printer whose last send
// failed is not printed at once (was "waiting" / "Receipt printing" for ever); "printed" only from an ack.
let hub: TestHub;
beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
  openDay(hub);
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

const branch = (): string => hub.deps.config.provisioned!.branch_id;
function hubEvent(event_type: 'PrinterSaved' | 'StationOutputSet', payload: Record<string, unknown>): void {
  kdsAppend(hub, [{ stream_type: 'hub', stream_id: branch(), event_type, payload }], { actor: null });
}
const doc = (job_id: string, printer_id: string) =>
  hub.deps.db.prepare(`INSERT INTO print_jobs (job_id, kind, printer_id, station_id, payload, created_at) VALUES (?, 'document', ?, NULL, '{}', 1)`).run(job_id, printer_id);
const failSend = (printer_id: string) =>
  hub.deps.db.prepare(`INSERT INTO printer_runtime (printer_id, last_error) VALUES (?, 'connect_failed:ECONNREFUSED') ON CONFLICT (printer_id) DO UPDATE SET last_error = excluded.last_error`).run(printer_id);
const stateOf = (job_id: string) => documentJobsStatus(hub.deps.db, [job_id])[0]!.state;

describe('[03c v1.0.21 PQ9-1 · 05 QA9 R9-17, R9-1] one not-printed rule for every job', () => {
  it('a document behind a failing head: waiting while the printer is fine; failed at once when its printer\'s last send failed (attempts 0); printed only when acked', () => {
    hubEvent('PrinterSaved', { printer_id: 'PRC', name: 'Counter printer', connection: 'lan', address: '192.168.1.51:9100', paper_width_mm: 80, archived: false });
    doc('HEAD', 'PRC');
    doc('RECEIPT', 'PRC');
    expect(stateOf('RECEIPT')).toBe('waiting');
    // the head fails (the worker: attempts + 1 on the head, the printer's last_error)
    hub.deps.db.prepare(`UPDATE print_jobs SET attempts = 1, last_error = 'connect_failed:ECONNREFUSED' WHERE job_id = 'HEAD'`).run();
    failSend('PRC');
    expect(stateOf('HEAD')).toBe('failed');
    expect(stateOf('RECEIPT'), 'queued behind the failing head: not printed').toBe('failed');
    // the printer is back: its ack clears last_error; the receipt is waiting again, then printed only on its own ack
    hub.deps.db.prepare(`UPDATE printer_runtime SET last_error = NULL WHERE printer_id = 'PRC'`).run();
    hub.deps.db.prepare(`UPDATE print_jobs SET acked_at = 2 WHERE job_id = 'HEAD'`).run();
    expect(stateOf('RECEIPT')).toBe('waiting');
    hub.deps.db.prepare(`UPDATE print_jobs SET acked_at = 3 WHERE job_id = 'RECEIPT'`).run();
    expect(stateOf('RECEIPT')).toBe('printed');
  });

  it('a kitchen ticket queued (attempts 0) on a kitchen printer whose last send failed is not printed', () => {
    hubEvent('PrinterSaved', { printer_id: 'PRK', name: 'Kitchen printer', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false });
    hubEvent('StationOutputSet', { station_id: FX.station, mode: 'both', printer_id: 'PRK', show_taker: true, show_order_id: true });
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'L1', item_id: FX.naan, quantity: 1 }] });
    fireLines(hub, FX.station, ['L1']);
    expect(notPrinted(hub.deps.db, [order_id])).toEqual([]);
    failSend('PRK');
    expect(notPrinted(hub.deps.db, [order_id])).toEqual([{ printer_name: 'Kitchen printer', order_item_ids: ['L1'] }]);
  });
});
