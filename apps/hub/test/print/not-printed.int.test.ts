import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { notPrinted, notPrintedOn } from '../../src/print/not-printed';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, appendOrder, append as kdsAppend, fireLines, openDay } from '../kds/fixtures';

// ⚠️ 03c v1.0.20 PQ8-3 (05 v1.0.61 QA8-9, R8-9): the ONE rule for "this kitchen ticket did not print", read by the
// desk's bill view (`not_printed`) and the tablet's seating / token orders (`not_printed_on` per line). A ticket that
// is merely queued is not "not printed"; one that failed, or whose printer has an open problem, is — until acked.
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
const jobOf = (order_id: string) =>
  hub.deps.db.prepare(`SELECT job_id FROM print_jobs WHERE kind = 'kitchen' AND order_id = ?`).pluck().get(order_id) as string;

describe('[03c v1.0.20 PQ8-3 · 05 QA8-9 R8-9] a kitchen ticket that cannot print says so', () => {
  it('queued → nothing; failed once → "Kitchen printer" for its lines; acked → nothing again; one statement for many orders', () => {
    hubEvent('PrinterSaved', { printer_id: 'PR1', name: 'Kitchen printer', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false });
    hubEvent('StationOutputSet', { station_id: FX.station, mode: 'printer', printer_id: 'PR1', show_taker: true, show_order_id: true });
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'L1', item_id: FX.naan, quantity: 1 }] });
    fireLines(hub, FX.station, ['L1']);
    const job = jobOf(order_id);
    expect(job).toBeDefined();
    expect(notPrinted(hub.deps.db, [order_id])).toEqual([]); // just queued: not a problem yet

    hub.deps.db.prepare(`UPDATE print_jobs SET attempts = 1, last_error = 'connect_failed:ECONNREFUSED' WHERE job_id = ?`).run(job);
    const counter = statementCounter(hub.deps.db);
    const rows = notPrinted(hub.deps.db, [order_id, 'ORD_OTHER']);
    expect(counter.count).toBe(1);
    expect(rows).toEqual([{ printer_name: 'Kitchen printer', order_item_ids: ['L1'] }]);
    expect([...notPrintedOn(rows)]).toEqual([['L1', 'Kitchen printer']]);

    hub.deps.db.prepare(`UPDATE print_jobs SET acked_at = 1 WHERE job_id = ?`).run(job);
    expect(notPrinted(hub.deps.db, [order_id])).toEqual([]);
    expect(notPrinted(hub.deps.db, [])).toEqual([]);
  });
});
