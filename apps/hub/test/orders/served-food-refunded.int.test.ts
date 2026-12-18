import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seatingHasServedFood } from '../../src/orders/commands/submit-order';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, appendOrder, openDay, openSeating, serveLines } from '../kds/fixtures';

// ⚠️ 02b v1.0.60 DN-B79 (02a v1.1.31 DN-96 (5), QA23-9; lead ruling 12 Dec): a refunded line never counts as served in
// the seating's "food served" check (`seatingHasServedFood`: the next round's `follow_up`, SubmitOrder and EtaPreview).

let hub: TestHub;
beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
  openDay(hub);
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

describe('[02b v1.0.60 DN-B79, QA23-9] seatingHasServedFood', () => {
  it('a line closed by a return (served_refunded) is not served food; a line really served is', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const o = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    expect(seatingHasServedFood(hub.deps.db, 'SEAT1')).toBe(false);
    // the return's close (02b DN-B78): served_at set with served_refunded = 1
    hub.deps.db.prepare('UPDATE order_lines SET served_at = ?, served_source = ?, served_refunded = 1 WHERE order_item_id = ?').run(hub.clock.branchNow(), 'estimated', 'A1');
    expect(seatingHasServedFood(hub.deps.db, 'SEAT1')).toBe(false);
    serveLines(hub, o, ['A2']);
    expect(seatingHasServedFood(hub.deps.db, 'SEAT1')).toBe(true);
  });
});
