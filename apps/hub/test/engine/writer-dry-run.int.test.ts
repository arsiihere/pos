import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { appendOrder, FX, openDay } from '../orders/fixtures';

// 21 §4: what the preview of a change stands on. Nothing of a dry run may stay, on disk, in memory or on the wire.
let hub: TestHub;
beforeEach(async () => {
  hub = await createTestHub();
  openDay(hub);
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});
const note = (order_id: string, name: string) => ({
  stream_type: 'order' as const,
  stream_id: order_id,
  event_type: 'OrderContactSet',
  schema_version: 1,
  payload: { order_id, customer_name: name, phone: null },
  occurred_at: hub.clock.branchNow(),
  actor_id: null,
  device_id: 'hub',
});

describe('[21 §4] WriterTx.dryRun', () => {
  it('reads what it wrote, then everything is as before: rows, events, callbacks, engine state; what the transaction itself writes stays', () => {
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'L1', item_id: FX.naan }] });
    const nameOf = () => hub.deps.db.prepare('SELECT customer_name FROM orders WHERE order_id = ?').pluck().get(order_id);
    const count = () => hub.deps.db.prepare('SELECT COUNT(*) FROM events').pluck().get() as number;
    const before = { count: count(), state: hub.deps.state.get(), seq: hub.deps.writer.lastSeq() };
    const called: string[] = [];
    const alone = hub.deps.writer.run((tx) =>
      tx.dryRun(() => {
        tx.append([note(order_id, 'Trial')]);
        tx.onCommit(() => called.push('trial'));
        return nameOf();
      }),
    );
    expect(alone).toEqual({ result: 'Trial', appended: [] });
    expect({ count: count(), state: hub.deps.state.get(), seq: hub.deps.writer.lastSeq(), name: nameOf(), called }).toEqual({ ...before, name: null, called: [] });

    const mixed = hub.deps.writer.run((tx) => {
      tx.append([note(order_id, 'First')]);
      const seen = tx.dryRun(() => {
        tx.append([note(order_id, 'Trial')]);
        return nameOf();
      });
      return [seen, nameOf()];
    });
    expect(mixed.result).toEqual(['Trial', 'First']);
    expect(mixed.appended.map((e) => e.seq)).toEqual([before.seq + 1]);
    expect(count()).toBe(before.count + 1);
  });

  it('a throw inside takes back the same and reaches the caller, who may go on', () => {
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'L1', item_id: FX.naan }] });
    const { appended } = hub.deps.writer.run((tx) => {
      expect(() =>
        tx.dryRun(() => {
          tx.append([note(order_id, 'Trial')]);
          throw new Error('no');
        }),
      ).toThrow('no');
      tx.append([note(order_id, 'After')]);
    });
    expect(appended).toHaveLength(1);
    expect(hub.deps.db.prepare('SELECT customer_name FROM orders WHERE order_id = ?').pluck().get(order_id)).toBe('After');
  });
});
