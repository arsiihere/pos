// 08 v1.4 Part C C§6.7; C§11 task 6 (08c plan P0.4): the `OrderCosted` writer of the read-side tests (q1, q2, t1). It
// only appends the event through the hub's writer (the payload parsed by the C§6.7 schema first); whatever folds
// `OrderCosted` (k1's `sale_line_costs`) runs inside that append, as for a real one.
import { OrderCosted, OrderCostedPayload, type PosEvent } from '@pos/events';
import type { TestHub } from '../../helpers/test-hub';

export function writeOrderCosted(hub: TestHub, payload: OrderCostedPayload, o: { actor_id?: string | null; device_id?: string } = {}): PosEvent {
  const parsed = OrderCostedPayload.parse(payload);
  const now = hub.clock.branchNow();
  return hub.deps.writer.run((tx) =>
    tx.append([
      {
        stream_type: 'order',
        stream_id: parsed.order_id,
        event_type: OrderCosted.eventType,
        schema_version: OrderCosted.version,
        payload: parsed as PosEvent['payload'],
        occurred_at: now,
        actor_id: o.actor_id ?? null,
        device_id: o.device_id ?? 'hub',
      },
    ]),
  ).appended[0]!;
}
