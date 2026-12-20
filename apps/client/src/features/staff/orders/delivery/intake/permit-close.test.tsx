import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { requestClosed } from '../../../../alerts/request-closes';
import { createLiveBus } from '../../../shell/live';
import type { CartDelivery } from '../shared/intake-model';
import { useCashPermit } from './use-intake';

// 12 v1.5 §8 "permit answer at once" (owner 2026-12-20): the permit wait reads my-requests on the 01d `alert_closed`
// frame of its own pending request (01d §6.2 step (10) sends it to the requester), not only on the 15 s poll.

const AL1 = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const row = (state: string, waiting_for: string[] = []) => ({ alert_id: AL1, kind: 'blacklisted_cod', state, close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: null, point_code: null, requester_name: null, device_name: null, kind_label_key: 'k' }, waiting_for });
const PENDING: CartDelivery = { pay_plan: 'prepaid', permit: { alert_id: AL1, state: 'pending', waiting_for: ['Bilal'] } } as unknown as CartDelivery;

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

function harness() {
  const reads: number[] = [];
  let rows: unknown[] = [row('pending', ['Bilal'])];
  const changes: CartDelivery[] = [];
  const shell = {
    api: {
      query: async () => {
        reads.push(Date.now());
        return { ok: true, data: { requests: rows } };
      },
      command: async () => ({ ok: true, data: {} }),
    },
    live: createLiveBus(),
    toasts: { show: () => {} },
    online: true,
  };
  function Probe() {
    useCashPermit(shell as never, PENDING, 'C1', (next) => changes.push(next));
    return null;
  }
  m = mount();
  m.render(<Probe />);
  return { reads, changes, approve: () => (rows = [row('approved')]) };
}

describe('[12 v1.5 §8, 01d §6.2 (10)] the permit wait hears its own request close', () => {
  it('reads my-requests at once on its own alert_closed, not on another request’s', async () => {
    const h = harness();
    await flush();
    expect(h.reads).toHaveLength(1);
    requestClosed('OTHER');
    await flush();
    expect(h.reads).toHaveLength(1);
    h.approve();
    requestClosed(AL1);
    await flush();
    expect(h.reads).toHaveLength(2);
    expect(h.changes.at(-1)).toMatchObject({ pay_plan: 'cod', permit: { alert_id: AL1, state: 'approved' } });
  });
});
